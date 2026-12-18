import type { IncomingMessage, ServerResponse } from "http";
import {
  ALLOWED_AUDIO_MIME_PREFIXES,
  createGeminiClients,
  extractApiError,
  normalizeAudioMimeType,
  readJsonBody,
  withRetry,
} from "./_lib/meetingAi.js";

function sendJson(res: ServerResponse, status: number, payload: unknown) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(payload));
}

export default async function handler(
  req: IncomingMessage & { body?: unknown },
  res: ServerResponse
) {
  if (req.method !== "POST") {
    sendJson(res, 405, { error: "Method not allowed." });
    return;
  }

  try {
    const { audioAi } = createGeminiClients();
    const { audioBase64, mimeType } = await readJsonBody<{
      audioBase64?: string;
      mimeType?: string;
    }>(req);

    if (!audioBase64 || typeof audioBase64 !== "string") {
      sendJson(res, 400, { error: "Missing audio payload for transcription." });
      return;
    }

    const cleanBase64 = audioBase64.includes(",") ? audioBase64.split(",")[1] : audioBase64;
    if (!cleanBase64 || cleanBase64.length < 16) {
      sendJson(res, 400, { error: "Audio recording appears to be empty." });
      return;
    }

    const baseMime = (mimeType || "audio/webm").split(";")[0].trim().toLowerCase();
    const isAllowed = ALLOWED_AUDIO_MIME_PREFIXES.some((prefix) => baseMime.startsWith(prefix));
    if (!isAllowed) {
      sendJson(res, 400, {
        error: `Unsupported audio format: ${baseMime}. Please upload MP3, WAV, M4A, WebM, OGG, or FLAC.`,
      });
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
      sendJson(res, 422, { error: "No speech was detected in this audio recording." });
      return;
    }

    sendJson(res, 200, { transcript });
  } catch (err) {
    const parsed = extractApiError(err);
    sendJson(res, parsed.status, { error: parsed.message, code: parsed.code });
  }
}
