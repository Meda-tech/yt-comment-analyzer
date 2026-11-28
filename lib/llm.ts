import "server-only";
import type { z } from "zod";
import { AiError } from "./ai-error";
import { generateClaudeJson } from "./claude";
import { defaultGeminiModel, generateGeminiJson } from "./gemini";
import { MODEL_OPTIONS, providerOf, type ModelsResponse } from "./models";

/**
 * Provider switch: every analysis stage calls `generateJson` with the model
 * the user picked, and this sends it to Gemini or Claude.
 */

export interface LlmArgs<T extends z.ZodType> {
  model: string;
  schema: T;
  system: string;
  prompt: string;
  signal?: AbortSignal;
  /** Gemini only; current Claude models don't accept sampling parameters. */
  temperature?: number;
}

export function generateJson<T extends z.ZodType>(args: LlmArgs<T>): Promise<z.infer<T>> {
  switch (providerOf(args.model)) {
    case "gemini":
      return generateGeminiJson(args);
    case "claude":
      return generateClaudeJson(args);
    default:
      throw new AiError(`Unknown model "${args.model}".`, 400, false);
  }
}

/** Which models can run, based on which keys are set. Never returns key values. */
export function availableModels(): ModelsResponse {
  const hasGemini = !!process.env.GEMINI_API_KEY?.trim();
  const hasClaude = !!process.env.ANTHROPIC_API_KEY?.trim();
  const geminiDefault = defaultGeminiModel();

  const options = MODEL_OPTIONS.map((m) => ({ ...m, available: m.provider === "gemini" ? hasGemini : hasClaude }));
  // A custom GEMINI_MODEL from .env.local shows up as its own choice.
  if (!options.some((o) => o.id === geminiDefault) && providerOf(geminiDefault) === "gemini") {
    options.unshift({
      id: geminiDefault,
      provider: "gemini",
      label: geminiDefault,
      description: "From GEMINI_MODEL in .env.local",
      available: hasGemini,
    });
  }

  const defaultModel = hasGemini ? geminiDefault : hasClaude ? "claude-opus-5-5" : geminiDefault;
  return { options, defaultModel };
}
