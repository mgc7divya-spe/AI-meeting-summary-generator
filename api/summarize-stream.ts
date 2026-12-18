import type { IncomingMessage, ServerResponse } from "http";
import {
  buildSummaryPrompt,
  createGeminiClients,
  extractApiError,
  readJsonBody,
  summarizeStreamWithFallback,
} from "./_lib/meetingAi.js";

export default async function handler(
  req: IncomingMessage & { body?: unknown },
  res: ServerResponse
) {
  if (req.method !== "POST") {
    res.statusCode = 405;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ error: "Method not allowed." }));
    return;
  }

  res.statusCode = 200;
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");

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
      sendEvent("error", {
        error: "Please provide at least a few sentences of meeting notes or transcript to summarize.",
      });
      clearInterval(heartbeat);
      res.end();
      return;
    }

    const prompt = buildSummaryPrompt({
      content,
      titleHint,
      summaryDepth,
      customFocus,
      fallbackDate,
    });

    sendEvent("status", { stage: "Extracting decisions, discussion points, and action items..." });

    const trimmed = await summarizeStreamWithFallback(ai, prompt, () => {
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
}
