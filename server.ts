import "dotenv/config";
import express from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { GoogleGenAI } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

function getGeminiClients() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured in environment variables.");
  }
  return { apiKey };
}

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { "User-Agent": "aistudio-build" } },
});

const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: "v1beta",
  httpOptions: { headers: { "User-Agent": "aistudio-build" } },
});

function extractApiError(err: unknown): { status: number; message: string; code: string } {
  const fallbackMessage = err instanceof Error ? err.message : "An unexpected AI service error occurred.";
  const raw = JSON.stringify(err ?? {});
  const lower = `${fallbackMessage} ${raw}`.toLowerCase();

  if (lower.includes("api_key_invalid") || lower.includes("api key not valid") || lower.includes("401")) {
    return {
      status: 400,
      code: "API_KEY_INVALID",
      message: "The Gemini API key is invalid or missing. Please verify it in Settings > Secrets.",
    };
  }
  if (lower.includes("permission_denied") || lower.includes("403")) {
    return {
      status: 403,
      code: "PERMISSION_DENIED",
      message: "Permission denied for the Gemini API. Please check your API key in Settings > Secrets.",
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

async function withRetry<T>(fn: () => Promise<T>, maxAttempts = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const parsed = extractApiError(err);
      if (parsed.code === "API_KEY_INVALID" || parsed.code === "PERMISSION_DENIED" || parsed.code === "NOT_FOUND") {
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

async function summarizeWithFallback(prompt: string): Promise<string> {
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

async function summarizeStreamWithFallback(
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

const ALLOWED_AUDIO_MIME_PREFIXES = [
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

function normalizeAudioMimeType(rawMime: string): string {
  const base = rawMime.split(";")[0].trim().toLowerCase();
  if (base === "audio/x-m4a" || base === "audio/m4a") return "audio/mp4";
  if (base === "audio/x-wav" || base === "audio/wave") return "audio/wav";
  if (base === "audio/mpeg") return "audio/mp3";
  if (base === "video/webm") return "audio/webm";
  return base || "audio/webm";
}

const SUMMARY_RESPONSE_SCHEMA = {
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

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "40mb" }));

  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  app.post("/api/transcribe", async (req, res) => {
    try {
      getGeminiClients();
      const { audioBase64, mimeType } = req.body as {
        audioBase64?: string;
        mimeType?: string;
      };

      if (!audioBase64 || typeof audioBase64 !== "string") {
        res.status(400).json({ error: "Missing audio payload for transcription." });
        return;
      }

      const cleanBase64 = audioBase64.includes(",") ? audioBase64.split(",")[1] : audioBase64;
      if (!cleanBase64 || cleanBase64.length < 16) {
        res.status(400).json({ error: "Audio recording appears to be empty." });
        return;
      }

      const baseMime = (mimeType || "audio/webm").split(";")[0].trim().toLowerCase();
      const isAllowed = ALLOWED_AUDIO_MIME_PREFIXES.some((prefix) => baseMime.startsWith(prefix));
      if (!isAllowed) {
        res.status(400).json({ error: `Unsupported audio format: ${baseMime}. Please upload MP3, WAV, M4A, WebM, OGG, or FLAC.` });
        return;
      }

      const normalizedMime = normalizeAudioMimeType(baseMime);

      const interaction = await withRetry(() =>
        audioAi.interactions.create({
          model: "gemini-3.5-transcribe",
          input: [
            {
              type: "audio",
              data: cleanBase64,
              mime_type: normalizedMime,
            },
            {
              type: "text",
              text: "Transcribe this meeting recording verbatim and clearly. Label distinct speakers (e.g., Speaker 1, Speaker 2, or their spoken names if stated) on separate lines, and preserve numbers, dates, technical terms, decisions, and assigned tasks accurately.",
            },
          ],
          store: false,
        })
      );

      const transcript = interaction.output_text?.trim();
      if (!transcript) {
        res.status(422).json({ error: "No speech was detected in this audio recording." });
        return;
      }

      res.json({ transcript });
    } catch (err) {
      const parsed = extractApiError(err);
      res.status(parsed.status).json({ error: parsed.message, code: parsed.code });
    }
  });

  app.post("/api/summarize", async (req, res) => {
    try {
      getGeminiClients();
      const {
        content,
        titleHint,
        summaryDepth = "standard",
        customFocus = "",
        fallbackDate,
      } = req.body as {
        content?: string;
        titleHint?: string;
        summaryDepth?: "concise" | "standard" | "detailed";
        customFocus?: string;
        fallbackDate?: string;
      };

      if (!content || typeof content !== "string" || content.trim().length < 20) {
        res.status(400).json({
          error: "Please provide at least a few sentences of meeting notes or transcript to summarize.",
        });
        return;
      }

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
      const dateFallback = fallbackDate || new Date().toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      });

      const prompt = `Analyze the following meeting transcript or notes and produce a structured, accurate executive meeting summary.

Guidance:
- ${depthGuidance}
- Only state facts, decisions, participants, and commitments grounded in the provided text. Never invent attendees, deadlines, or decisions that are not supported by the source.
- If a date is not stated in the source, use "${dateFallback}".
- Ensure every action item begins with a clear action verb and identifies the assignee (or "Unassigned" if none is mentioned).${titleSection}${focusSection}

Meeting Source Text:
"""
${content.trim().slice(0, 120000)}
"""`;

      const rawJson = await summarizeWithFallback(prompt);
      if (!rawJson) {
        res.status(502).json({ error: "The model returned an empty response. Please try again." });
        return;
      }

      const parsed = JSON.parse(rawJson);
      res.json({ summary: parsed });
    } catch (err) {
      const parsed = extractApiError(err);
      res.status(parsed.status).json({ error: parsed.message, code: parsed.code });
    }
  });

  app.post("/api/summarize-stream", async (req, res) => {
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders?.();

    const sendEvent = (eventName: string, payload: unknown) => {
      if (!res.writableEnded) {
        res.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`);
      }
    };

    const heartbeat = setInterval(() => {
      if (!res.writableEnded) {
        res.write(": keepalive\n\n");
      }
    }, 3000);

    try {
      getGeminiClients();
      const {
        content,
        titleHint,
        summaryDepth = "standard",
        customFocus = "",
        fallbackDate,
      } = req.body as {
        content?: string;
        titleHint?: string;
        summaryDepth?: "concise" | "standard" | "detailed";
        customFocus?: string;
        fallbackDate?: string;
      };

      if (!content || typeof content !== "string" || content.trim().length < 20) {
        sendEvent("error", {
          error: "Please provide at least a few sentences of meeting notes or transcript to summarize.",
        });
        clearInterval(heartbeat);
        res.end();
        return;
      }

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

      const prompt = `Analyze the following meeting transcript or notes and produce a structured, accurate executive meeting summary.

Guidance:
- ${depthGuidance}
- Only state facts, decisions, participants, and commitments grounded in the provided text. Never invent attendees, deadlines, or decisions that are not supported by the source.
- If a date is not stated in the source, use "${dateFallback}".
- Ensure every action item begins with a clear action verb and identifies the assignee (or "Unassigned" if none is mentioned).${titleSection}${focusSection}

Meeting Source Text:
"""
${content.trim().slice(0, 120000)}
"""`;

      sendEvent("status", { stage: "Extracting decisions, discussion points, and action items..." });

      const trimmed = await summarizeStreamWithFallback(prompt, () => {
        sendEvent("status", { stage: "Switching to fast-quota model for summarization..." });
      });
      if (!trimmed) {
        sendEvent("error", { error: "The model returned an empty response. Please try again." });
        clearInterval(heartbeat);
        res.end();
        return;
      }

      const parsed = JSON.parse(trimmed);
      sendEvent("result", { summary: parsed });
    } catch (err) {
      const parsed = extractApiError(err);
      sendEvent("error", { error: parsed.message, code: parsed.code });
    } finally {
      clearInterval(heartbeat);
      if (!res.writableEnded) {
        res.end();
      }
    }
  });

  app.post("/api/audio-briefing", async (req, res) => {
    try {
      getGeminiClients();
      const { meetingTitle, executiveSummary, keyDecisions, actionItems } = req.body as {
        meetingTitle?: string;
        executiveSummary?: string;
        keyDecisions?: Array<{ decision: string }>;
        actionItems?: Array<{ task: string; assignee: string; dueDate: string }>;
      };

      if (!executiveSummary) {
        res.status(400).json({ error: "Missing summary content for audio briefing." });
        return;
      }

      const decisionsText =
        keyDecisions && keyDecisions.length > 0
          ? `Key decisions: ${keyDecisions
              .slice(0, 3)
              .map((d) => d.decision)
              .join(" ")}`
          : "";

      const tasksText =
        actionItems && actionItems.length > 0
          ? `Top action items: ${actionItems
              .slice(0, 4)
              .map((a) => `${a.assignee} will ${a.task}${a.dueDate && a.dueDate !== "TBD" ? ` by ${a.dueDate}` : ""}`)
              .join(". ")}.`
          : "";

      const script = `Meeting briefing for ${meetingTitle || "your meeting"}. ${executiveSummary} ${decisionsText} ${tasksText}`.trim();

      const interaction = await withRetry(() =>
        audioAi.interactions.create({
          model: "gemini-3.8-flash-lite-tts",
          input: [
            {
              type: "text",
              text: script.slice(0, 3000),
              annotations: [
                {
                  type: "speech_metadata",
                  style: "Clear, calm, articulate executive briefing narrator",
                },
              ],
            },
          ],
          response_format: { type: "audio" },
          generation_config: {
            speech_config: [
              {
                language: "en-US",
                voice: "Kore",
              },
            ],
          },
          store: false,
        })
      );

      const audio = interaction.output_audio;
      if (!audio?.data) {
        res.status(502).json({ error: "Audio briefing could not be generated." });
        return;
      }

      res.json({
        audioBase64: audio.data,
        mimeType: audio.mime_type || "audio/wav",
      });
    } catch (err) {
      const parsed = extractApiError(err);
      res.status(parsed.status).json({ error: parsed.message, code: parsed.code });
    }
  });

  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    app.use(express.static(distDir));
    app.get("*path", (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Meetingly server listening on http://localhost:${PORT}`);
  });
}

startServer();
