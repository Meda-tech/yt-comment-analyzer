import { connection } from "next/server";
import { availableModels } from "@/lib/llm";

/**
 * GET /api/models: the AI models the picker can offer, each marked available
 * or not depending on which API keys are set. Key values are never returned.
 */
export async function GET() {
  // Read env at request time (not at build time), so adding a key takes effect without a rebuild.
  await connection();
  return Response.json(availableModels(), { headers: { "Cache-Control": "no-store" } });
}
