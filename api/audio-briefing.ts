import type { IncomingMessage, ServerResponse } from "http";
import {
  createGeminiClients,
  extractApiError,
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
    const { meetingTitle, executiveSummary, keyDecisions, actionItems } = await readJsonBody<{
      meetingTitle?: string;
      executiveSummary?: string;
      keyDecisions?: Array<{ decision: string }>;
      actionItems?: Array<{ task: string; assignee: string; dueDate: string }>;
    }>(req);

    if (!executiveSummary) {
      sendJson(res, 400, { error: "Missing summary content for audio briefing." });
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
            .map(
              (a) =>
                `${a.assignee} will ${a.task}${a.dueDate && a.dueDate !== "TBD" ? ` by ${a.dueDate}` : ""}`
            )
            .join(". ")}.`
        : "";

    const script =
      `Meeting briefing for ${meetingTitle || "your meeting"}. ${executiveSummary} ${decisionsText} ${tasksText}`.trim();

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
      sendJson(res, 502, { error: "Audio briefing could not be generated." });
      return;
    }

    sendJson(res, 200, {
      audioBase64: audio.data,
      mimeType: audio.mime_type || "audio/wav",
    });
  } catch (err) {
    const parsed = extractApiError(err);
    sendJson(res, parsed.status, { error: parsed.message, code: parsed.code });
  }
}
