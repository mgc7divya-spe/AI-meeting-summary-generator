import { GoogleGenAI } from "@google/genai";
import type { IncomingMessage } from "http";

export function createGeminiClients() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      "GEMINI_API_KEY is not configured. Add GEMINI_API_KEY in your deployment Environment Variables (or Settings > Secrets)."
    );
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } },
  });

  const audioAi = new GoogleGenAI({
    apiKey,
    apiVersion: "v1beta",
    httpOptions: { headers: { "User-Agent": "aistudio-build" } },
  });

  return { ai, audioAi };
}

export function extractApiError(err: unknown): { status: number; message: string; code: string } {
  const fallbackMessage = err instanceof Error ? err.message : "An unexpected AI service error occurred.";
  const raw = JSON.stringify(err ?? {});
  const lower = `${fallbackMessage} ${raw}`.toLowerCase();

  if (lower.includes("gemini_api_key is not configured")) {
    return {
      status: 500,
      code: "MISSING_API_KEY",
      message: fallbackMessage,
    };
  }
  if (lower.includes("api_key_invalid") || lower.includes("api key not valid") || lower.includes("401")) {
    return {
      status: 400,
      code: "API_KEY_INVALID",
      message: "The Gemini API key is invalid or missing. Please verify GEMINI_API_KEY.",
    };
  }
  if (lower.includes("permission_denied") || lower.includes("403")) {
    return {
      status: 403,
      code: "PERMISSION_DENIED",
      message: "Permission denied for the Gemini API. Please check your GEMINI_API_KEY.",
    };
  }
  if (lower.includes("resource_exhausted") || lower.includes("429") || lower.includes("quota")) {
    return {
      status: 429,
      code: "RESOURCE_EXHAUSTED",
      message:
        "Gemini API rate limit or free-tier quota exceeded. Wait a moment and retry, or use a billing-enabled API key in your environment variables / Settings > Secrets.",
    };
  }
  if (lower.includes("not_found") || lower.includes("404")) {
    return {
      status: 404,
      code: "NOT_FOUND",
      message: "Requested Gemini model or endpoint was not found.",
    };
  }
  return {
    status: 500,
    code: "INTERNAL_ERROR",
    message: fallbackMessage,
  };
}

export async function withRetry<T>(fn: () => Promise<T>, maxAttempts = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const parsed = extractApiError(err);
      if (
        parsed.code === "MISSING_API_KEY" ||
        parsed.code === "API_KEY_INVALID" ||
        parsed.code === "PERMISSION_DENIED" ||
        parsed.code === "NOT_FOUND"
      ) {
        throw err;
      }
      if (attempt < maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
      }
    }
  }
  throw lastError;
}

const SUMMARY_SYSTEM_INSTRUCTION =
  "You are an expert executive chief-of-staff and NLP meeting analyst. Extract crisp, objective, well-structured meeting summaries, key decisions, discussion points, open questions, and assigned action items strictly from the provided source text.";

export async function summarizeWithFallback(
  ai: GoogleGenAI,
  prompt: string
): Promise<string> {
  const candidates: Array<{ model: string; thinking_level: "low" | "minimal" }> = [
    { model: "gemini-4-hydrogen", thinking_level: "low" },
    { model: "gemini-3.5-flash-lite", thinking_level: "minimal" },
  ];

  let lastError: unknown;
  for (const candidate of candidates) {
    try {
      const interaction = await withRetry(
        () =>
          ai.interactions.create({
            model: candidate.model,
            system_instruction: SUMMARY_SYSTEM_INSTRUCTION,
            input: prompt,
            generation_config: {
              thinking_level: candidate.thinking_level,
            },
            response_format: {
              type: "text",
              mime_type: "application/json",
              schema: SUMMARY_RESPONSE_SCHEMA,
            },
            store: false,
          }),
        candidate.model === "gemini-3.5-flash-lite" ? 2 : 1
      );
      const text = interaction.output_text?.trim();
      if (text) return text;
    } catch (err) {
      lastError = err;
      const parsed = extractApiError(err);
      if (parsed.code !== "RESOURCE_EXHAUSTED" && parsed.code !== "NOT_FOUND") {
        throw err;
      }
    }
  }
  throw lastError;
}

export async function summarizeStreamWithFallback(
  ai: GoogleGenAI,
  prompt: string,
  onFallback?: () => void
): Promise<string> {
  const candidates: Array<{ model: string; thinking_level: "low" | "minimal" }> = [
    { model: "gemini-4-hydrogen", thinking_level: "low" },
    { model: "gemini-3.5-flash-lite", thinking_level: "minimal" },
  ];

  let lastError: unknown;
  for (let i = 0; i < candidates.length; i++) {
    const candidate = candidates[i];
    if (i > 0 && onFallback) {
      onFallback();
    }
    try {
      const text = await withRetry(
        async () => {
          const stream = await ai.interactions.create({
            model: candidate.model,
            system_instruction: SUMMARY_SYSTEM_INSTRUCTION,
            input: prompt,
            generation_config: {
              thinking_level: candidate.thinking_level,
            },
            response_format: {
              type: "text",
              mime_type: "application/json",
              schema: SUMMARY_RESPONSE_SCHEMA,
            },
            stream: true,
            store: false,
          });
          let fullJson = "";
          for await (const event of stream) {
            if (event.event_type === "step.delta" && event.delta.type === "text" && event.delta.text) {
              fullJson += event.delta.text;
            }
          }
          return fullJson.trim();
        },
        candidate.model === "gemini-3.5-flash-lite" ? 2 : 1
      );
      if (text) return text;
    } catch (err) {
      lastError = err;
      const parsed = extractApiError(err);
      if (parsed.code !== "RESOURCE_EXHAUSTED" && parsed.code !== "NOT_FOUND") {
        throw err;
      }
    }
  }
  throw lastError;
}

export const ALLOWED_AUDIO_MIME_PREFIXES = [
  "audio/mpeg",
  "audio/mp3",
  "audio/wav",
  "audio/x-wav",
  "audio/wave",
  "audio/webm",
  "audio/ogg",
  "audio/mp4",
  "audio/m4a",
  "audio/x-m4a",
  "audio/aac",
  "audio/flac",
  "video/webm",
];

export function normalizeAudioMimeType(rawMime: string): string {
  const base = rawMime.split(";")[0].trim().toLowerCase();
  if (base === "audio/x-m4a" || base === "audio/m4a") return "audio/mp4";
  if (base === "audio/x-wav" || base === "audio/wave") return "audio/wav";
  if (base === "audio/mpeg") return "audio/mp3";
  if (base === "video/webm") return "audio/webm";
  return base || "audio/webm";
}

export const SUMMARY_RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    meetingTitle: {
      type: "string",
      description: "A concise, clear, professional title for the meeting (max 8 words).",
    },
    meetingDate: {
      type: "string",
      description: "Date mentioned in the meeting (e.g. 'Dec 16, 2026'), or the provided fallback date if none is stated.",
    },
    durationEstimate: {
      type: "string",
      description: "Estimated meeting duration if timestamps or length cues exist (e.g. '35 min'), otherwise 'Not specified'.",
    },
    participants: {
      type: "array",
      description: "List of meeting participants identified from the transcript or notes.",
      items: {
        type: "object",
        properties: {
          name: { type: "string", description: "Full name or speaker identifier." },
          role: { type: "string", description: "Role, team, or context if mentioned; otherwise 'Participant'." },
        },
        required: ["name", "role"],
      },
    },
    executiveSummary: {
      type: "string",
      description: "Clear, concise executive summary explaining the meeting purpose, core themes, and main outcomes.",
    },
    discussionPoints: {
      type: "array",
      description: "Important discussion topics covered in the meeting.",
      items: {
        type: "object",
        properties: {
          topic: { type: "string", description: "Short topic heading." },
          summary: { type: "string", description: "Concise synthesis of what was discussed, viewpoints, and nuances." },
          participantsInvolved: {
            type: "array",
            items: { type: "string" },
            description: "Names of speakers who contributed to this topic.",
          },
        },
        required: ["topic", "summary", "participantsInvolved"],
      },
    },
    keyDecisions: {
      type: "array",
      description: "Concrete decisions agreed upon during the meeting.",
      items: {
        type: "object",
        properties: {
          decision: { type: "string", description: "Clear statement of what was decided." },
          rationale: { type: "string", description: "Brief explanation of why this choice was made." },
          owner: { type: "string", description: "Person or team accountable for the decision, or 'Team'." },
          impact: { type: "string", description: "Affected area, timeline, or downstream effect." },
        },
        required: ["decision", "rationale", "owner", "impact"],
      },
    },
    actionItems: {
      type: "array",
      description: "Specific tasks and follow-up items assigned to team members.",
      items: {
        type: "object",
        properties: {
          task: { type: "string", description: "Concrete, actionable task description starting with a verb." },
          assignee: { type: "string", description: "Person or team responsible; 'Unassigned' if unclear." },
          dueDate: { type: "string", description: "Target deadline or timeframe mentioned (e.g. 'Dec 20, 2026' or 'Next Friday'), or 'TBD'." },
          priority: {
            type: "string",
            enum: ["High", "Medium", "Low"],
            description: "Urgency/importance inferred from the discussion.",
          },
        },
        required: ["task", "assignee", "dueDate", "priority"],
      },
    },
    openQuestions: {
      type: "array",
      description: "Unresolved questions, blockers, or topics deferred to future sessions.",
      items: {
        type: "object",
        properties: {
          question: { type: "string", description: "The open question or unresolved dependency." },
          raisedBy: { type: "string", description: "Who raised it, or 'Team'." },
        },
        required: ["question", "raisedBy"],
      },
    },
    followUpEmailDraft: {
      type: "string",
      description: "A polished, ready-to-send follow-up email recap addressed to participants summarizing outcomes and next steps.",
    },
  },
  required: [
    "meetingTitle",
    "meetingDate",
    "durationEstimate",
    "participants",
    "executiveSummary",
    "discussionPoints",
    "keyDecisions",
    "actionItems",
    "openQuestions",
    "followUpEmailDraft",
  ],
};

export function buildSummaryPrompt(params: {
  content: string;
  titleHint?: string;
  summaryDepth?: "concise" | "standard" | "detailed";
  customFocus?: string;
  fallbackDate?: string;
}): string {
  const {
    content,
    titleHint,
    summaryDepth = "standard",
    customFocus = "",
    fallbackDate,
  } = params;

  const depthGuidance =
    summaryDepth === "concise"
      ? "Keep the executive summary to 2 crisp sentences, group discussion points into 2-4 high-level themes, and surface only the highest-signal decisions and tasks."
      : summaryDepth === "detailed"
        ? "Provide a comprehensive 4-5 sentence executive summary, capture nuanced trade-offs across all discussion topics, and extract granular action items with clear context."
        : "Provide a balanced 3-sentence executive summary, clear topic-by-topic discussion takeaways, and well-scoped decisions and action items.";

  const focusSection = customFocus.trim()
    ? `\nUser's special focus instruction: ${customFocus.trim()}`
    : "";
  const titleSection = titleHint?.trim() ? `\nSuggested meeting title context: ${titleHint.trim()}` : "";
  const dateFallback =
    fallbackDate ||
    new Date().toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });

  return `Analyze the following meeting transcript or notes and produce a structured, accurate executive meeting summary.

Guidance:
- ${depthGuidance}
- Only state facts, decisions, participants, and commitments grounded in the provided text. Never invent attendees, deadlines, or decisions that are not supported by the source.
- If a date is not stated in the source, use "${dateFallback}".
- Ensure every action item begins with a clear action verb and identifies the assignee (or "Unassigned" if none is mentioned).${titleSection}${focusSection}

Meeting Source Text:
"""
${content.trim().slice(0, 120000)}
"""`;
}

export async function readJsonBody<T = Record<string, unknown>>(
  req: IncomingMessage & { body?: unknown }
): Promise<T> {
  if (req.body && typeof req.body === "object") {
    return req.body as T;
  }
  if (typeof req.body === "string" && req.body.trim()) {
    return JSON.parse(req.body) as T;
  }
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return {} as T;
  return JSON.parse(raw) as T;
}
