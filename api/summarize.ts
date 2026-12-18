import type { IncomingMessage, ServerResponse } from "http";
import {
  buildSummaryPrompt,
  createGeminiClients,
  extractApiError,
  readJsonBody,
  summarizeWithFallback,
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
    const { ai } = createGeminiClients();
    const body = await readJsonBody<{
      content?: string;
      titleHint?: string;
      summaryDepth?: "concise" | "standard" | "detailed";
      customFocus?: string;
      fallbackDate?: string;
    }>(req);

    const { content, titleHint, summaryDepth, customFocus, fallbackDate } = body;

    if (!content || typeof content !== "string" || content.trim().length < 20) {
      sendJson(res, 400, {
        error: "Please provide at least a few sentences of meeting notes or transcript to summarize.",
      });
      return;
    }

    const prompt = buildSummaryPrompt({
      content,
      titleHint,
      summaryDepth,
      customFocus,
      fallbackDate,
    });

    const rawJson = await summarizeWithFallback(ai, prompt);
    if (!rawJson) {
      sendJson(res, 502, { error: "The model returned an empty response. Please try again." });
      return;
    }

    const parsed = JSON.parse(rawJson);
    sendJson(res, 200, { summary: parsed });
  } catch (err) {
    const parsed = extractApiError(err);
    sendJson(res, parsed.status, { error: parsed.message, code: parsed.code });
  }
}
