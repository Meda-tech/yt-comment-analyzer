import "server-only";
import { ApiError, GoogleGenAI, ThinkingLevel, type GenerateContentConfig } from "@google/genai";
import { z } from "zod";
import { AiError } from "./ai-error";

/**
 * Gemini wrapper: one call that returns zod-validated JSON, with retry and
 * exponential backoff for rate limits and overload. Server-only.
 */

/**
 * Default Gemini model when GEMINI_MODEL is empty. Picked on 2026-11-28: fast
 * and reliable with structured output. (gemini-3.8-flash was often 503 "high
 * demand"; gemini-2.5-flash is closed to new API users.)
 */
export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash";

export function defaultGeminiModel(): string {
  return process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
}

// Kept as an alias so existing imports read naturally.
const GeminiError = AiError;

/**
 * A 429 is either a per-minute limit (wait a bit) or a daily quota (wait
 * hours). Gemini says which via the quota ID and its suggested retry delay.
 */
function dailyQuotaError(message: string, model: string): AiError | null {
  const delayMs = retryDelayFrom(message) ?? 0;
  if (!/PerDay/i.test(message) && delayMs < 10 * 60_000) return null;
  const hours = delayMs > 0 ? Math.max(1, Math.round(delayMs / 3_600_000)) : null;
  return new GeminiError(
    `The Gemini daily quota for ${model} is used up on this API key${hours ? ` (resets in about ${hours} hour${hours === 1 ? "" : "s"})` : ""}. ` +
      "Pick another model and run the analysis again (each Gemini model has its own daily quota), or enable billing on the key's Google Cloud project.",
    429,
    false,
  );
}

let client: GoogleGenAI | null = null;
function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new GeminiError("GEMINI_API_KEY is not set. Add it to .env.local, or pick a Claude model.", 500, false);
  // v1beta lists every current model and supports responseJsonSchema.
  client ??= new GoogleGenAI({ apiKey, apiVersion: "v1beta" });
  return client;
}

/** Converts a zod schema into the JSON Schema subset Gemini accepts. */
function toGeminiSchema(schema: z.ZodType): unknown {
  const json = z.toJSONSchema(schema, { target: "draft-7" }) as Record<string, unknown>;
  delete json.$schema;
  return json;
}

/** Gemini 3+ models take a thinking level; low keeps extraction fast. */
function thinkingFor(model: string): GenerateContentConfig["thinkingConfig"] {
  return /^gemini-([3-9]|\d{2,})/.test(model) ? { thinkingLevel: ThinkingLevel.LOW } : undefined;
}

const RETRYABLE = new Set([408, 429, 500, 502, 503, 504]);
const MAX_ATTEMPTS = 4;
/** One Gemini attempt is abandoned after this long (a stuck call once took 7 minutes). */
const ATTEMPT_TIMEOUT_MS = 75_000;
/**
 * Stop retrying on the server once a request has run this long, so it ends
 * well inside the route's maxDuration. The client then waits and retries the
 * whole stage itself (see lib/client/run-analysis.ts).
 */
const SERVER_BUDGET_MS = 100_000;

/** Gemini's 429 errors say how long to wait, e.g. "retryDelay": "37s". */
function retryDelayFrom(message: string): number | null {
  const m = message.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/);
  return m ? Math.ceil(Number(m[1]) * 1000) : null;
}

function sleep(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const t = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(t);
        reject(signal.reason);
      },
      { once: true },
    );
  });
}

function friendly(status: number, raw: string, model: string): string {
  if (status === 429) return "Gemini's rate limit was hit and retries ran out. Wait a minute and try again.";
  if (status === 503) return "Gemini is overloaded right now. Try again in a few minutes, or pick another model.";
  if (status === 400 && /API key/i.test(raw)) return "The Gemini API key is not valid. Check GEMINI_API_KEY in .env.local.";
  if (status === 403) return "The Gemini API key doesn't have access to this model. Check GEMINI_API_KEY and GEMINI_MODEL.";
  if (status === 404) return `The Gemini model "${model}" was not found or isn't available to this API key.`;
  return `Gemini returned an error (${status}).`;
}

export interface GenerateJsonArgs<T extends z.ZodType> {
  model: string;
  schema: T;
  system: string;
  prompt: string;
  signal?: AbortSignal;
  temperature?: number;
}

/**
 * Calls Gemini with `responseMimeType: application/json` and a response
 * schema, then validates the reply with zod. Retries with backoff on rate
 * limits, overload and invalid JSON.
 */
export async function generateGeminiJson<T extends z.ZodType>({
  model,
  schema,
  system,
  prompt,
  signal,
  temperature = 0.2,
}: GenerateJsonArgs<T>): Promise<z.infer<T>> {
  const ai = getClient();
  const responseJsonSchema = toGeminiSchema(schema);
  const startedAt = Date.now();
  let lastError: AiError | null = null;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    // Each attempt gets its own deadline, on top of the caller's cancel signal.
    const timeout = AbortSignal.timeout(ATTEMPT_TIMEOUT_MS);
    const attemptSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
    let suggestedDelay: number | null = null;
    try {
      const res = await ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          systemInstruction: system,
          responseMimeType: "application/json",
          responseJsonSchema,
          temperature,
          thinkingConfig: thinkingFor(model),
          abortSignal: attemptSignal,
        },
      });

      const text = res.text ?? "";
      let data: unknown;
      try {
        data = JSON.parse(text);
      } catch {
        throw new GeminiError("Gemini returned text that isn't valid JSON.", 422);
      }
      const parsed = schema.safeParse(data);
      if (!parsed.success) {
        throw new GeminiError(`Gemini's reply didn't match the expected shape: ${parsed.error.issues[0]?.message}`, 422);
      }
      return parsed.data;
    } catch (err) {
      if (signal?.aborted) throw err;

      let status = 0;
      if (err instanceof GeminiError) {
        status = err.status;
        lastError = err;
      } else if (err instanceof ApiError) {
        status = err.status;
        lastError = new GeminiError(friendly(err.status, err.message, model), err.status, ![400, 401, 403, 404].includes(err.status));
        if (status === 429) {
          const daily = dailyQuotaError(err.message, model);
          if (daily) throw daily; // hours away: fail now instead of retrying
          suggestedDelay = retryDelayFrom(err.message);
        }
      } else if (timeout.aborted) {
        status = 504;
        lastError = new GeminiError("Gemini took too long to respond.", 504);
      } else {
        // Network hiccup or timeout: worth a retry.
        status = 503;
        lastError = new GeminiError("Couldn't reach Gemini. Check your internet connection.", 503);
        console.error("[gemini]", err);
      }

      const retryable = RETRYABLE.has(status) || status === 422;
      if (!retryable || attempt === MAX_ATTEMPTS) break;

      // 2s, 4s, 8s (+ up to 1s jitter), or longer if Gemini asked for it. Invalid JSON retries quickly.
      const backoff = 2000 * 2 ** (attempt - 1) + Math.random() * 1000;
      const delay = status === 422 ? 500 : Math.max(backoff, (suggestedDelay ?? 0) + Math.random() * 1000);
      if (Date.now() - startedAt + delay > SERVER_BUDGET_MS) break; // let the client wait instead
      console.warn(`[gemini] attempt ${attempt} failed (${status}); retrying in ${Math.round(delay)}ms`);
      await sleep(delay, signal);
    }
  }

  throw lastError ?? new GeminiError("Gemini call failed.", 500);
}
