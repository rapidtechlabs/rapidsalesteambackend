import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import { env } from "../../config/env";
import { logger } from "../../config/logger";

let singletonClient: GoogleGenAI | null = null;

export function isGeminiConfigured(): boolean {
  return Boolean(env.GEMINI_API_KEY);
}

export function getGeminiClient(): GoogleGenAI {
  if (!env.GEMINI_API_KEY) {
    throw new Error(
      "GEMINI_API_KEY is not configured. Set it in .env to enable AI research, localization, and closing."
    );
  }
  if (!singletonClient) {
    singletonClient = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
  }
  return singletonClient;
}

/**
 * Extracts and validates structured JSON from a Gemini model response.
 * Strips accidental markdown fences before parsing.
 */
export function parseJsonWithSchema<T>(rawText: string, schema: z.ZodSchema<T>): T {
  const trimmed = rawText.trim();
  const unfenced = trimmed
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  let parsed: unknown;
  try {
    parsed = JSON.parse(unfenced);
  } catch (err) {
    logger.error({ rawSample: unfenced.slice(0, 400) }, "Gemini returned invalid JSON");
    throw new Error(
      `Failed to parse Gemini JSON output: ${err instanceof Error ? err.message : String(err)}`
    );
  }

  const validated = schema.safeParse(parsed);
  if (!validated.success) {
    logger.error(
      { issues: validated.error.flatten(), rawSample: unfenced.slice(0, 400) },
      "Gemini JSON failed schema validation"
    );
    throw new Error("Gemini output did not match expected schema");
  }

  return validated.data;
}

export async function generateStructuredJson<T>(params: {
  model?: string;
  systemInstruction: string;
  prompt: string;
  schema: z.ZodSchema<T>;
  temperature?: number;
}): Promise<{ data: T; model: string }> {
  const ai = getGeminiClient();
  const model = params.model ?? env.GEMINI_MODEL_RESEARCH;

  const response = await ai.models.generateContent({
    model,
    contents: params.prompt,
    config: {
      systemInstruction: params.systemInstruction,
      responseMimeType: "application/json",
      temperature: params.temperature ?? 0.35,
    },
  });

  const text = response.text;
  if (!text) {
    throw new Error(`Gemini returned empty response for model ${model}`);
  }

  const data = parseJsonWithSchema(text, params.schema);
  return { data, model };
}
