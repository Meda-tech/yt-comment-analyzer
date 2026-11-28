/**
 * The AI models the user can pick for an analysis. Safe to import on the
 * client: it holds names only, never keys. Which ones are usable depends on
 * which API keys are set; GET /api/models reports that.
 */

export type Provider = "gemini" | "claude";

export interface ModelOption {
  id: string;
  provider: Provider;
  label: string;
  /** One short line shown next to the name. */
  description: string;
}

export const PROVIDER_LABELS: Record<Provider, string> = {
  gemini: "Google Gemini",
  claude: "Anthropic Claude",
};

export const MODEL_OPTIONS: ModelOption[] = [
  { id: "gemini-3.5-flash", provider: "gemini", label: "Gemini 3.5 Flash", description: "Fast; free tier available" },
  { id: "gemini-3.5-flash-lite", provider: "gemini", label: "Gemini 3.5 Flash-Lite", description: "Fastest Gemini" },
  { id: "gemini-3.8-flash", provider: "gemini", label: "Gemini 3.8 Flash", description: "Newest Gemini; often busy" },
  { id: "claude-opus-5-5", provider: "claude", label: "Claude Opus 5.5", description: "Most thorough" },
  { id: "claude-sonnet-5-5", provider: "claude", label: "Claude Sonnet 5.5", description: "Fast and capable" },
  { id: "claude-haiku-5-5", provider: "claude", label: "Claude Haiku 5.5", description: "Fastest, lowest cost" },
];

/** Accepted model IDs: a known prefix plus a plain name, so nothing odd reaches an API. */
export const MODEL_ID_RE = /^(gemini|claude)-[a-z0-9.-]{1,60}$/;

export function providerOf(modelId: string): Provider | null {
  if (modelId.startsWith("gemini-")) return "gemini";
  if (modelId.startsWith("claude-")) return "claude";
  return null;
}

export function modelLabel(modelId: string): string {
  return MODEL_OPTIONS.find((m) => m.id === modelId)?.label ?? modelId;
}

/** What GET /api/models returns. */
export interface ModelsResponse {
  options: (ModelOption & { available: boolean })[];
  defaultModel: string;
}
