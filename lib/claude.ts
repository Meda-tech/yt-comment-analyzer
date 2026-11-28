import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";
import { AiError } from "./ai-error";

/**
 * Claude provider: one call that returns zod-validated JSON through the
 * Messages API's structured outputs. Server-only; the key never leaves the
 * server.
 *
 * Notes on the request shape (current Claude models):
 * - Thinking is adaptive and always on for Opus 5.5; depth is set with
 *   `output_config.effort`. "medium" suits extraction and grouping here.
 * - `temperature` is not sent: current models reject sampling parameters.
 * - Opus/Sonnet requests opt into server-side refusal fallbacks, so a rare
 *   safety decline on one batch is retried on a fallback model automatically.
 */

let client: Anthropic | null = null;
function getClient(): Anthropic {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    throw new AiError("ANTHROPIC_API_KEY is not set. Add it to .env.local, or pick a Gemini model.", 500, false);
  }
  client ??= new Anthropic({
    apiKey,
    // The SDK retries 408/409/429/5xx itself (honouring retry-after); the browser
    // waits and retries whole stages on top of this (lib/client/run-analysis.ts).
    maxRetries: 1,
    timeout: 180_000,
  });
  return client;
}

/** Server-side refusal fallbacks are available on these model families (not Haiku). */
const supportsFallbacks = (model: string) => /^claude-(opus|sonnet|fable)-/.test(model);

export interface ClaudeJsonArgs<T extends z.ZodType> {
  model: string;
  schema: T;
  system: string;
  prompt: string;
  signal?: AbortSignal;
}

export async function generateClaudeJson<T extends z.ZodType>({
  model,
  schema,
  system,
  prompt,
  signal,
}: ClaudeJsonArgs<T>): Promise<z.infer<T>> {
  const anthropic = getClient();
  const fallbacks = supportsFallbacks(model);

  try {
    // Two attempts at most for a cut-off or unparseable reply; API errors are retried by the SDK.
    for (let attempt = 1; ; attempt++) {
      const response = await anthropic.beta.messages.parse(
        {
          model,
          max_tokens: 16000,
          system,
          messages: [{ role: "user", content: prompt }],
          output_config: { effort: "medium", format: betaZodOutputFormat(schema) },
          ...(fallbacks ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
        },
        { signal },
      );

      if (response.stop_reason === "refusal") {
        const category = response.stop_details?.category;
        throw new AiError(
          `Claude declined to analyse part of these comments${category ? ` (${category})` : ""}. Try another model.`,
          422,
          false,
        );
      }
      if (response.stop_reason === "max_tokens") {
        if (attempt < 2) continue;
        throw new AiError("Claude's reply was cut off before it finished. Try again or pick another model.", 422);
      }
      if (response.parsed_output == null) {
        if (attempt < 2) continue;
        throw new AiError("Claude's reply didn't match the expected shape.", 422);
      }
      return response.parsed_output as z.infer<T>;
    }
  } catch (err) {
    throw toAiError(err, model);
  }
}

/** Maps SDK errors (most specific first) to messages the user can act on. */
function toAiError(err: unknown, model: string): unknown {
  if (err instanceof AiError || err instanceof Anthropic.APIUserAbortError) return err;
  if (err instanceof Anthropic.AuthenticationError) {
    return new AiError("The Anthropic API key is not valid. Check ANTHROPIC_API_KEY in .env.local.", 401, false);
  }
  if (err instanceof Anthropic.PermissionDeniedError) {
    return new AiError(`This Anthropic API key can't use ${model}.`, 403, false);
  }
  if (err instanceof Anthropic.NotFoundError) {
    return new AiError(`The Claude model "${model}" was not found.`, 404, false);
  }
  if (err instanceof Anthropic.RateLimitError) {
    return new AiError("Claude's rate limit was reached. Waiting a moment usually fixes this.", 429);
  }
  if (err instanceof Anthropic.BadRequestError) {
    if (/credit balance/i.test(err.message)) {
      return new AiError(
        "Your Anthropic account has no API credits. Add credits under Billing at platform.claude.com, then try again.",
        402,
        false,
      );
    }
    return new AiError(`Claude rejected the request: ${err.message}`, 400, false);
  }
  if (err instanceof Anthropic.InternalServerError) {
    // Includes 529 "overloaded".
    return new AiError("Claude is overloaded or had a server error. Try again in a minute.", 503);
  }
  if (err instanceof Anthropic.APIConnectionTimeoutError) {
    return new AiError("Claude took too long to respond.", 504);
  }
  if (err instanceof Anthropic.APIConnectionError) {
    return new AiError("Couldn't reach Claude. Check your internet connection.", 503);
  }
  if (err instanceof Anthropic.APIError) {
    return new AiError(`Claude returned an error (${err.status}).`, err.status ?? 500);
  }
  console.error("[claude]", err);
  return new AiError("The Claude call failed unexpectedly.", 500);
}
