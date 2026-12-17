import { useEffect, useMemo, useState } from "react";
import { Plus, Search, Menu, X } from "lucide-react";
import { MeetingSummary, SummaryDepth } from "./types/meeting";
import { INITIAL_SAVED_SUMMARIES } from "./data/samples";
import { InputStudio } from "./components/InputStudio";
import { SummaryView } from "./components/SummaryView";

const STORAGE_KEY = "cadence_meeting_summaries_v1";

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      resolve(result);
    };
    reader.onerror = () => reject(new Error("Failed to read audio recording."));
    reader.readAsDataURL(blob);
  });
}

function loadSavedSummaries(): MeetingSummary[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return INITIAL_SAVED_SUMMARIES;
    }
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed;
    }
    return INITIAL_SAVED_SUMMARIES;
  } catch {
    return INITIAL_SAVED_SUMMARIES;
  }
}

export default function App() {
  const [summaries, setSummaries] = useState<MeetingSummary[]>(loadSavedSummaries);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [summaryTab, setSummaryTab] = useState<"brief" | "actions" | "source">("brief");
  const [sidebarSearch, setSidebarSearch] = useState("");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [isProcessing, setIsProcessing] = useState(false);
  const [processingStage, setProcessingStage] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(summaries));
    } catch {
      // Ignore quota errors in private browsing
    }
  }, [summaries]);

  const activeSummary = useMemo(
    () => summaries.find((s) => s.id === selectedId) ?? null,
    [summaries, selectedId]
  );

  const filteredSummaries = useMemo(() => {
    const q = sidebarSearch.trim().toLowerCase();
    if (!q) return summaries;
    return summaries.filter(
      (s) =>
        s.meetingTitle.toLowerCase().includes(q) ||
        s.executiveSummary.toLowerCase().includes(q) ||
        s.participants.some((p) => p.name.toLowerCase().includes(q))
    );
  }, [summaries, sidebarSearch]);

  const readJsonSafe = async (response: Response) => {
    const rawText = await response.text();
    const contentType = response.headers.get("content-type") || "";
    if (!contentType.includes("application/json")) {
      throw new Error(
        response.status >= 500
          ? `Server returned HTTP ${response.status}. Please try again in a moment.`
          : `Unexpected server response (HTTP ${response.status}).`
      );
    }
    try {
      return JSON.parse(rawText);
    } catch {
      throw new Error("Received an invalid JSON response from the server.");
    }
  };

  const runSummarization = async (params: {
    content: string;
    titleHint?: string;
    sourceType: "Transcript" | "Notes" | "Recording";
    sourceName?: string;
    summaryDepth: SummaryDepth;
    customFocus: string;
  }) => {
    setIsProcessing(true);
    setProcessingStage("Analyzing transcript and extracting decisions & tasks...");
    setErrorMessage(null);

    try {
      const response = await fetch("/api/summarize-stream", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          content: params.content,
          titleHint: params.titleHint,
          summaryDepth: params.summaryDepth,
          customFocus: params.customFocus,
          fallbackDate: new Date().toLocaleDateString("en-US", {
            month: "short",
            day: "numeric",
            year: "numeric",
          }),
        }),
      });

      const contentType = response.headers.get("content-type") || "";
      if (!response.ok && !contentType.includes("text/event-stream")) {
        if (contentType.includes("application/json")) {
          const errData = await response.json();
          throw new Error(errData.error || "Failed to generate meeting summary.");
        }
        throw new Error(`Server returned HTTP ${response.status}. Please try again.`);
      }

      if (!response.body) {
        throw new Error("Streaming response was not available.");
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let summaryPayload: Record<string, unknown> | null = null;

      const processFrame = (frame: string) => {
        const lines = frame.split("\n").filter((l) => !l.startsWith(":"));
        if (lines.length === 0) return;

        let eventName = "message";
        const dataLines: string[] = [];
        for (const line of lines) {
          if (line.startsWith("event:")) {
            eventName = line.slice(6).trim();
          } else if (line.startsWith("data:")) {
            dataLines.push(line.slice(5).trim());
          }
        }

        if (dataLines.length === 0) return;
        const payload = JSON.parse(dataLines.join("\n"));

        if (eventName === "status" && payload.stage) {
          setProcessingStage(payload.stage);
        } else if (eventName === "error") {
          throw new Error(payload.error || "Failed to generate meeting summary.");
        } else if (eventName === "result") {
          summaryPayload = payload.summary;
        }
      };

      while (true) {
        const { value, done } = await reader.read();
        if (done) {
          buffer += decoder.decode();
          if (buffer.trim()) {
            processFrame(buffer);
          }
          break;
        }
        buffer += decoder.decode(value, { stream: true });

        const frames = buffer.split("\n\n");
        buffer = frames.pop() ?? "";

        for (const frame of frames) {
          processFrame(frame);
        }
      }

      if (!summaryPayload) {
        throw new Error("No summary was returned by the server. Please try again.");
      }

      const raw = summaryPayload as {
        meetingTitle?: string;
        meetingDate?: string;
        durationEstimate?: string;
        participants?: Array<{ name: string; role: string }>;
        executiveSummary?: string;
        discussionPoints?: Array<{
          topic: string;
          summary: string;
          participantsInvolved: string[];
        }>;
        keyDecisions?: Array<{
          decision: string;
          rationale: string;
          owner: string;
          impact: string;
        }>;
        actionItems?: Array<Record<string, string>>;
        openQuestions?: Array<{ question: string; raisedBy: string }>;
        followUpEmailDraft?: string;
      };

      const newSummary: MeetingSummary = {
        id: `mtg-${Date.now()}`,
        meetingTitle: raw.meetingTitle || params.titleHint || "Untitled Meeting",
        meetingDate: raw.meetingDate || "Today",
        durationEstimate: raw.durationEstimate || "Not specified",
        sourceType: params.sourceType,
        sourceName: params.sourceName,
        summaryDepth: params.summaryDepth,
        participants: Array.isArray(raw.participants) ? raw.participants : [],
        executiveSummary: raw.executiveSummary || "",
        discussionPoints: Array.isArray(raw.discussionPoints) ? raw.discussionPoints : [],
        keyDecisions: Array.isArray(raw.keyDecisions) ? raw.keyDecisions : [],
        actionItems: Array.isArray(raw.actionItems)
          ? raw.actionItems.map((item: Record<string, string>, idx: number) => ({
              id: `act-${Date.now()}-${idx}`,
              task: item.task || "",
              assignee: item.assignee || "Unassigned",
              dueDate: item.dueDate || "TBD",
              priority:
                item.priority === "High" || item.priority === "Low" ? item.priority : "Medium",
              status: "Open",
            }))
          : [],
        openQuestions: Array.isArray(raw.openQuestions) ? raw.openQuestions : [],
        followUpEmailDraft: raw.followUpEmailDraft || "",
        rawSourceText: params.content,
        createdAt: new Date().toISOString(),
      };

      setSummaries((prev) => [newSummary, ...prev]);
      setSelectedId(newSummary.id);
      setSummaryTab("brief");
      setMobileMenuOpen(false);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Failed to summarize meeting.");
    } finally {
      setIsProcessing(false);
      setProcessingStage("");
    }
  };

  const handleGenerateFromAudio = async (params: {
    fileOrBlob: Blob;
    mimeType: string;
    sourceName: string;
    summaryDepth: SummaryDepth;
    customFocus: string;
  }) => {
    setIsProcessing(true);
    setProcessingStage("Transcribing meeting audio...");
    setErrorMessage(null);

    try {
      const audioBase64 = await blobToBase64(params.fileOrBlob);
      const transcribeResp = await fetch("/api/transcribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          audioBase64,
          mimeType: params.mimeType,
        }),
      });

      const transcribeData = await readJsonSafe(transcribeResp);
      if (!transcribeResp.ok) {
        throw new Error(transcribeData.error || "Audio transcription failed.");
      }

      const transcript = transcribeData.transcript as string;
      await runSummarization({
        content: transcript,
        titleHint: params.sourceName.replace(/\.[^.]+$/, "").replace(/[-_]/g, " "),
        sourceType: "Recording",
        sourceName: params.sourceName,
        summaryDepth: params.summaryDepth,
        customFocus: params.customFocus,
      });
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Audio processing failed.");
      setIsProcessing(false);
      setProcessingStage("");
    }
  };

  const handleUpdateSummary = (updated: MeetingSummary) => {
    setSummaries((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
  };

  const handleDeleteSummary = (id: string) => {
    setSummaries((prev) => prev.filter((item) => item.id !== id));
    if (selectedId === id) {
      setSelectedId(null);
    }
  };

  const handleSelectSummary = (id: string) => {
    setSelectedId(id);
    setSummaryTab("brief");
    setMobileMenuOpen(false);
  };

  const handleNewSummary = () => {
    setSelectedId(null);
    setErrorMessage(null);
    setMobileMenuOpen(false);
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Top Bar Contract: Brand wordmark — Concise nav links — 1 primary action */}
      <header className="sticky top-0 z-30 h-14 bg-white border-b border-slate-200 px-4 lg:px-6 flex items-center justify-between gap-8">
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            aria-label="Toggle meeting history sidebar"
            className="lg:hidden p-1.5 text-slate-600 hover:text-slate-900 rounded-md cursor-pointer"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              handleNewSummary();
            }}
            className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            Meetingly
          </a>
        </div>

        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
          <button
            type="button"
            onClick={handleNewSummary}
            className={`transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              !activeSummary
                ? "text-slate-900 underline underline-offset-8 decoration-blue-700 decoration-2"
                : "hover:text-slate-900"
            }`}
          >
            Input Studio
          </button>
          {activeSummary && (
            <>
              <button
                type="button"
                onClick={() => setSummaryTab("brief")}
                className={`transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  summaryTab === "brief"
                    ? "text-slate-900 underline underline-offset-8 decoration-blue-700 decoration-2"
                    : "hover:text-slate-900"
                }`}
              >
                Summary Brief
              </button>
              <button
                type="button"
                onClick={() => setSummaryTab("actions")}
                className={`transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  summaryTab === "actions"
                    ? "text-slate-900 underline underline-offset-8 decoration-blue-700 decoration-2"
                    : "hover:text-slate-900"
                }`}
              >
                Action Tracker
              </button>
              <button
                type="button"
                onClick={() => setSummaryTab("source")}
                className={`transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  summaryTab === "source"
                    ? "text-slate-900 underline underline-offset-8 decoration-blue-700 decoration-2"
                    : "hover:text-slate-900"
                }`}
              >
                Source Text
              </button>
            </>
          )}
        </nav>

        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={handleNewSummary}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            New Summary
          </button>
        </div>
      </header>

      {/* Main Workspace Layout: 264px Sidebar + Main Viewport */}
      <div className="flex-1 flex relative">
        {/* Sidebar */}
        <aside
          className={`${
            mobileMenuOpen ? "fixed inset-y-14 left-0 z-20 flex" : "hidden"
          } lg:flex flex-col w-68 shrink-0 bg-white border-r border-slate-200`}
        >
          <div className="p-4 border-b border-slate-100">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={sidebarSearch}
                onChange={(e) => setSidebarSearch(e.target.value)}
                placeholder="Search meetings..."
                aria-label="Search saved meetings"
                className="w-full pl-8 pr-3 py-2 text-xs text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-3">
            <div className="px-2 pb-2 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500">Meeting History</span>
              <span className="text-xs text-slate-400 tabular-nums">{filteredSummaries.length}</span>
            </div>

            {filteredSummaries.length === 0 ? (
              <div className="px-2 py-8 text-center">
                <p className="text-xs text-slate-500">
                  {summaries.length === 0
                    ? "No saved summaries yet."
                    : "No meetings match your search."}
                </p>
                {summaries.length === 0 && (
                  <button
                    type="button"
                    onClick={handleNewSummary}
                    className="mt-3 px-3 py-1.5 text-xs font-medium text-blue-700 hover:underline cursor-pointer"
                  >
                    Create your first summary
                  </button>
                )}
              </div>
            ) : (
              <ul className="space-y-1">
                {filteredSummaries.map((item) => {
                  const isSelected = item.id === selectedId;
                  const openTasks = item.actionItems.filter((a) => a.status !== "Done").length;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => handleSelectSummary(item.id)}
                        className={`w-full text-left px-3 py-2.5 rounded-lg transition-colors cursor-pointer ${
                          isSelected
                            ? "bg-blue-50/80 text-slate-900 border border-blue-200/70"
                            : "text-slate-700 hover:bg-slate-50 border border-transparent"
                        }`}
                      >
                        <p className="text-sm font-medium text-slate-900 truncate">
                          {item.meetingTitle}
                        </p>
                        <div className="mt-1 flex items-center gap-1.5 text-xs text-slate-500 tabular-nums">
                          <span>{item.meetingDate}</span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {openTasks} open {openTasks === 1 ? "task" : "tasks"}
                          </span>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </aside>

        {/* Main Content Viewport */}
        <main className="flex-1 min-w-0 overflow-y-auto">
          {activeSummary ? (
            <SummaryView
              summary={activeSummary}
              onUpdateSummary={handleUpdateSummary}
              onDeleteSummary={handleDeleteSummary}
              activeTab={summaryTab}
              onChangeTab={setSummaryTab}
            />
          ) : (
            <InputStudio
              onGenerateFromText={runSummarization}
              onGenerateFromAudio={handleGenerateFromAudio}
              isProcessing={isProcessing}
              processingStage={processingStage}
              errorMessage={errorMessage}
              onDismissError={() => setErrorMessage(null)}
            />
          )}
        </main>
      </div>
    </div>
  );
}
