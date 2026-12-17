import React, { useMemo, useState } from "react";
import {
  Check,
  Copy,
  Download,
  FileText,
  Volume2,
  Plus,
  Trash2,
  Search,
  CheckSquare,
  Square,
} from "lucide-react";
import { ActionItem, ActionPriority, ActionStatus, MeetingSummary } from "../types/meeting";
import {
  formatActionItemsAsCsv,
  formatSummaryAsMarkdown,
  triggerFileDownload,
} from "../utils/exportMarkdown";

interface SummaryViewProps {
  summary: MeetingSummary;
  onUpdateSummary: (updated: MeetingSummary) => void;
  onDeleteSummary: (id: string) => void;
  activeTab: "brief" | "actions" | "source";
  onChangeTab: (tab: "brief" | "actions" | "source") => void;
}

function getPriorityStyle(priority: ActionPriority): string {
  if (priority === "High") return "text-red-700 font-medium";
  if (priority === "Medium") return "text-amber-700 font-medium";
  return "text-slate-600 font-medium";
}

function getStatusStyle(status: ActionStatus): string {
  if (status === "Done") return "text-emerald-700 font-medium";
  if (status === "In Progress") return "text-amber-700 font-medium";
  return "text-slate-700 font-medium";
}

export const SummaryView: React.FC<SummaryViewProps> = ({
  summary,
  onUpdateSummary,
  onDeleteSummary,
  activeTab,
  onChangeTab,
}) => {
  const [copiedMarkdown, setCopiedMarkdown] = useState(false);
  const [copiedEmail, setCopiedEmail] = useState(false);
  const [taskSearch, setTaskSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"All" | "Open" | "Done">("All");
  const [assigneeFilter, setAssigneeFilter] = useState<string>("All");

  // Add Task inline state
  const [showAddTask, setShowAddTask] = useState(false);
  const [newTaskText, setNewTaskText] = useState("");
  const [newTaskAssignee, setNewTaskAssignee] = useState("");
  const [newTaskDue, setNewTaskDue] = useState("");
  const [newTaskPriority, setNewTaskPriority] = useState<ActionPriority>("Medium");

  // Audio Briefing state
  const [audioLoading, setAudioLoading] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [audioSrc, setAudioSrc] = useState<string | null>(null);

  const assignees = useMemo(() => {
    const names = Array.from(new Set(summary.actionItems.map((a) => a.assignee).filter(Boolean)));
    return ["All", ...names];
  }, [summary.actionItems]);

  const filteredTasks = useMemo(() => {
    return summary.actionItems.filter((item) => {
      const matchesSearch =
        !taskSearch.trim() ||
        item.task.toLowerCase().includes(taskSearch.toLowerCase()) ||
        item.assignee.toLowerCase().includes(taskSearch.toLowerCase());
      const matchesStatus =
        statusFilter === "All"
          ? true
          : statusFilter === "Done"
            ? item.status === "Done"
            : item.status !== "Done";
      const matchesAssignee = assigneeFilter === "All" || item.assignee === assigneeFilter;
      return matchesSearch && matchesStatus && matchesAssignee;
    });
  }, [summary.actionItems, taskSearch, statusFilter, assigneeFilter]);

  const completedCount = summary.actionItems.filter((i) => i.status === "Done").length;

  const handleCopyMarkdown = async () => {
    const md = formatSummaryAsMarkdown(summary);
    await navigator.clipboard.writeText(md);
    setCopiedMarkdown(true);
    window.setTimeout(() => setCopiedMarkdown(false), 2000);
  };

  const handleCopyEmail = async () => {
    await navigator.clipboard.writeText(summary.followUpEmailDraft);
    setCopiedEmail(true);
    window.setTimeout(() => setCopiedEmail(false), 2000);
  };

  const handleDownloadMarkdown = () => {
    const slug = summary.meetingTitle
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    triggerFileDownload(
      `${slug || "meeting-summary"}.md`,
      formatSummaryAsMarkdown(summary),
      "text/markdown;charset=utf-8"
    );
  };

  const handleExportCsv = () => {
    const slug = summary.meetingTitle
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    triggerFileDownload(
      `${slug || "action-items"}-tasks.csv`,
      formatActionItemsAsCsv(summary),
      "text/csv;charset=utf-8"
    );
  };

  const handleToggleTaskDone = (taskId: string) => {
    const updatedItems = summary.actionItems.map((item) => {
      if (item.id !== taskId) return item;
      const nextStatus: ActionStatus = item.status === "Done" ? "Open" : "Done";
      return { ...item, status: nextStatus };
    });
    onUpdateSummary({ ...summary, actionItems: updatedItems });
  };

  const handleCycleStatus = (taskId: string) => {
    const order: ActionStatus[] = ["Open", "In Progress", "Done"];
    const updatedItems = summary.actionItems.map((item) => {
      if (item.id !== taskId) return item;
      const next = order[(order.indexOf(item.status) + 1) % order.length];
      return { ...item, status: next };
    });
    onUpdateSummary({ ...summary, actionItems: updatedItems });
  };

  const handleRemoveTask = (taskId: string) => {
    onUpdateSummary({
      ...summary,
      actionItems: summary.actionItems.filter((item) => item.id !== taskId),
    });
  };

  const handleAddTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTaskText.trim()) return;
    const newItem: ActionItem = {
      id: `task-${Date.now()}`,
      task: newTaskText.trim(),
      assignee: newTaskAssignee.trim() || "Unassigned",
      dueDate: newTaskDue.trim() || "TBD",
      priority: newTaskPriority,
      status: "Open",
    };
    onUpdateSummary({
      ...summary,
      actionItems: [...summary.actionItems, newItem],
    });
    setNewTaskText("");
    setNewTaskAssignee("");
    setNewTaskDue("");
    setNewTaskPriority("Medium");
    setShowAddTask(false);
  };

  const handleGenerateAudioBriefing = async () => {
    setAudioLoading(true);
    setAudioError(null);
    try {
      const response = await fetch("/api/audio-briefing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          meetingTitle: summary.meetingTitle,
          executiveSummary: summary.executiveSummary,
          keyDecisions: summary.keyDecisions,
          actionItems: summary.actionItems,
        }),
      });
      const rawText = await response.text();
      const contentType = response.headers.get("content-type") || "";
      if (!contentType.includes("application/json")) {
        throw new Error(`Audio briefing failed (HTTP ${response.status}). Please try again.`);
      }
      const data = JSON.parse(rawText);
      if (!response.ok) {
        throw new Error(data.error || "Could not generate audio briefing.");
      }
      setAudioSrc(`data:${data.mimeType || "audio/wav"};base64,${data.audioBase64}`);
    } catch (err) {
      setAudioError(err instanceof Error ? err.message : "Failed to generate audio briefing.");
    } finally {
      setAudioLoading(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-6 py-8">
      {/* Meeting Document Header */}
      <div className="pb-6 border-b border-slate-200">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 text-balance">
              {summary.meetingTitle}
            </h1>
            <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-500 tabular-nums">
              <span>{summary.meetingDate}</span>
              <span aria-hidden="true">·</span>
              <span>{summary.durationEstimate}</span>
              <span aria-hidden="true">·</span>
              <span>{summary.sourceType}</span>
              <span aria-hidden="true">·</span>
              <span>
                {summary.participants.length}{" "}
                {summary.participants.length === 1 ? "participant" : "participants"}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {completedCount}/{summary.actionItems.length} tasks done
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={audioLoading}
              onClick={handleGenerateAudioBriefing}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Volume2 className="w-3.5 h-3.5" />
              {audioLoading ? "Synthesizing..." : "Listen to Briefing"}
            </button>

            <button
              type="button"
              onClick={handleCopyMarkdown}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copiedMarkdown ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedMarkdown ? "Copied" : "Copy Markdown"}
            </button>

            <button
              type="button"
              onClick={handleDownloadMarkdown}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Download .md
            </button>

            <button
              type="button"
              onClick={() => onDeleteSummary(summary.id)}
              title="Delete summary"
              aria-label="Delete summary"
              className="inline-flex items-center justify-center p-2 text-slate-400 hover:text-red-600 bg-white border border-slate-200 rounded-lg hover:border-red-200 transition-colors shrink-0 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Audio Briefing Player */}
        {(audioSrc || audioError) && (
          <div className="mt-4 p-4 bg-slate-50 border border-slate-200 rounded-lg">
            {audioError ? (
              <p className="text-sm text-red-700">{audioError}</p>
            ) : (
              audioSrc && (
                <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                  <span className="text-xs font-medium text-slate-700 whitespace-nowrap shrink-0">
                    Audio Briefing
                  </span>
                  <audio controls autoPlay src={audioSrc} className="w-full h-9" />
                </div>
              )
            )}
          </div>
        )}

        {/* Workspace View Switcher */}
        <div className="mt-5 flex items-center justify-between gap-4">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-lg">
            <button
              type="button"
              onClick={() => onChangeTab("brief")}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === "brief"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Summary Brief
            </button>
            <button
              type="button"
              onClick={() => onChangeTab("actions")}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                activeTab === "actions"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Action Items ({summary.actionItems.length})
            </button>
            <button
              type="button"
              onClick={() => onChangeTab("source")}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === "source"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              Source Transcript
            </button>
          </div>
        </div>
      </div>

      {/* Tab Content */}
      {activeTab === "source" && (
        <div className="mt-8 bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-100">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Original Source Material</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {summary.sourceName ? `${summary.sourceName} · ` : ""}
                {summary.sourceType}
              </p>
            </div>
          </div>
          <pre className="mt-4 whitespace-pre-wrap font-sans text-sm leading-relaxed text-slate-700 max-h-[600px] overflow-y-auto">
            {summary.rawSourceText}
          </pre>
        </div>
      )}

      {activeTab === "brief" && (
        <div className="mt-8 space-y-8">
          {/* 1. Executive Summary + Participants */}
          <section className="bg-white border border-slate-200 rounded-xl p-6">
            <h2 className="text-base font-semibold text-slate-900">Executive Summary</h2>
            <p className="mt-3 text-[15px] leading-relaxed text-slate-700 max-w-3xl">
              {summary.executiveSummary}
            </p>

            {summary.participants.length > 0 && (
              <div className="mt-6 pt-5 border-t border-slate-100">
                <h3 className="text-xs font-semibold text-slate-500 mb-3">Participants</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-2">
                  {summary.participants.map((person, idx) => (
                    <div key={`${person.name}-${idx}`} className="text-sm">
                      <span className="font-medium text-slate-900">{person.name}</span>
                      {person.role && person.role !== "Participant" && (
                        <span className="text-slate-500"> · {person.role}</span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* 2. Key Decisions */}
          <section className="bg-white border border-slate-200 rounded-xl p-6">
            <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-100">
              <h2 className="text-base font-semibold text-slate-900">Key Decisions</h2>
              <span className="text-xs text-slate-500 tabular-nums">
                {summary.keyDecisions.length}{" "}
                {summary.keyDecisions.length === 1 ? "decision" : "decisions"}
              </span>
            </div>

            {summary.keyDecisions.length === 0 ? (
              <p className="mt-4 text-sm text-slate-500">
                No explicit decisions were recorded in this meeting.
              </p>
            ) : (
              <div className="divide-y divide-slate-200">
                {summary.keyDecisions.map((item, idx) => (
                  <div key={idx} className="py-4 first:pt-4 last:pb-0">
                    <div className="flex items-start gap-3">
                      <span className="font-mono text-xs font-medium text-slate-400 tabular-nums pt-0.5">
                        {String(idx + 1).padStart(2, "0")}.
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-slate-900">{item.decision}</p>
                        <p className="mt-1 text-sm text-slate-600 leading-relaxed">{item.rationale}</p>
                        <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                          <span>Owner: {item.owner}</span>
                          <span aria-hidden="true">·</span>
                          <span>Impact: {item.impact}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* 3. Action Items Preview + Full Interactive Table */}
          <ActionItemsSection
            summary={summary}
            filteredTasks={filteredTasks}
            assignees={assignees}
            taskSearch={taskSearch}
            setTaskSearch={setTaskSearch}
            statusFilter={statusFilter}
            setStatusFilter={setStatusFilter}
            assigneeFilter={assigneeFilter}
            setAssigneeFilter={setAssigneeFilter}
            showAddTask={showAddTask}
            setShowAddTask={setShowAddTask}
            newTaskText={newTaskText}
            setNewTaskText={setNewTaskText}
            newTaskAssignee={newTaskAssignee}
            setNewTaskAssignee={setNewTaskAssignee}
            newTaskDue={newTaskDue}
            setNewTaskDue={setNewTaskDue}
            newTaskPriority={newTaskPriority}
            setNewTaskPriority={setNewTaskPriority}
            onToggleTaskDone={handleToggleTaskDone}
            onCycleStatus={handleCycleStatus}
            onRemoveTask={handleRemoveTask}
            onAddTask={handleAddTask}
            onExportCsv={handleExportCsv}
          />

          {/* 4. Important Discussion Points */}
          <section className="bg-white border border-slate-200 rounded-xl p-6">
            <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-100">
              <h2 className="text-base font-semibold text-slate-900">Important Discussion Points</h2>
              <span className="text-xs text-slate-500 tabular-nums">
                {summary.discussionPoints.length}{" "}
                {summary.discussionPoints.length === 1 ? "topic" : "topics"}
              </span>
            </div>

            {summary.discussionPoints.length === 0 ? (
              <p className="mt-4 text-sm text-slate-500">No major discussion topics extracted.</p>
            ) : (
              <div className="divide-y divide-slate-200">
                {summary.discussionPoints.map((point, idx) => (
                  <div key={idx} className="py-4 last:pb-0">
                    <h3 className="text-sm font-semibold text-slate-900">{point.topic}</h3>
                    <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{point.summary}</p>
                    {point.participantsInvolved.length > 0 && (
                      <p className="mt-2 text-xs text-slate-500">
                        Contributors: {point.participantsInvolved.join(", ")}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* 5. Open Questions & Follow-Up Email */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
            <section className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col">
              <h2 className="text-base font-semibold text-slate-900 pb-3 border-b border-slate-100">
                Open Questions &amp; Parking Lot
              </h2>
              {summary.openQuestions.length === 0 ? (
                <p className="mt-4 text-sm text-slate-500">
                  No unresolved questions were left open at the end of the session.
                </p>
              ) : (
                <ul className="mt-4 divide-y divide-slate-100">
                  {summary.openQuestions.map((q, idx) => (
                    <li key={idx} className="py-3 first:pt-0 last:pb-0">
                      <p className="text-sm text-slate-800 leading-relaxed">{q.question}</p>
                      <p className="mt-1 text-xs text-slate-500">Raised by {q.raisedBy}</p>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col">
              <div className="flex items-center justify-between gap-4 pb-3 border-b border-slate-100">
                <h2 className="text-base font-semibold text-slate-900">Follow-Up Email Draft</h2>
                <button
                  type="button"
                  onClick={handleCopyEmail}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {copiedEmail ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedEmail ? "Copied" : "Copy Email"}
                </button>
              </div>
              <pre className="mt-4 whitespace-pre-wrap font-sans text-xs leading-relaxed text-slate-700 flex-1">
                {summary.followUpEmailDraft}
              </pre>
            </section>
          </div>
        </div>
      )}

      {activeTab === "actions" && (
        <div className="mt-8">
          <ActionItemsSection
            summary={summary}
            filteredTasks={filteredTasks}
            assignees={assignees}
            taskSearch={taskSearch}
            setTaskSearch={setTaskSearch}
            statusFilter={statusFilter}
            setStatusFilter={setStatusFilter}
            assigneeFilter={assigneeFilter}
            setAssigneeFilter={setAssigneeFilter}
            showAddTask={showAddTask}
            setShowAddTask={setShowAddTask}
            newTaskText={newTaskText}
            setNewTaskText={setNewTaskText}
            newTaskAssignee={newTaskAssignee}
            setNewTaskAssignee={setNewTaskAssignee}
            newTaskDue={newTaskDue}
            setNewTaskDue={setNewTaskDue}
            newTaskPriority={newTaskPriority}
            setNewTaskPriority={setNewTaskPriority}
            onToggleTaskDone={handleToggleTaskDone}
            onCycleStatus={handleCycleStatus}
            onRemoveTask={handleRemoveTask}
            onAddTask={handleAddTask}
            onExportCsv={handleExportCsv}
          />
        </div>
      )}
    </div>
  );
};

interface ActionItemsSectionProps {
  summary: MeetingSummary;
  filteredTasks: ActionItem[];
  assignees: string[];
  taskSearch: string;
  setTaskSearch: (val: string) => void;
  statusFilter: "All" | "Open" | "Done";
  setStatusFilter: (val: "All" | "Open" | "Done") => void;
  assigneeFilter: string;
  setAssigneeFilter: (val: string) => void;
  showAddTask: boolean;
  setShowAddTask: (val: boolean) => void;
  newTaskText: string;
  setNewTaskText: (val: string) => void;
  newTaskAssignee: string;
  setNewTaskAssignee: (val: string) => void;
  newTaskDue: string;
  setNewTaskDue: (val: string) => void;
  newTaskPriority: ActionPriority;
  setNewTaskPriority: (val: ActionPriority) => void;
  onToggleTaskDone: (id: string) => void;
  onCycleStatus: (id: string) => void;
  onRemoveTask: (id: string) => void;
  onAddTask: (e: React.FormEvent) => void;
  onExportCsv: () => void;
}

const ActionItemsSection: React.FC<ActionItemsSectionProps> = ({
  summary,
  filteredTasks,
  assignees,
  taskSearch,
  setTaskSearch,
  statusFilter,
  setStatusFilter,
  assigneeFilter,
  setAssigneeFilter,
  showAddTask,
  setShowAddTask,
  newTaskText,
  setNewTaskText,
  newTaskAssignee,
  setNewTaskAssignee,
  newTaskDue,
  setNewTaskDue,
  newTaskPriority,
  setNewTaskPriority,
  onToggleTaskDone,
  onCycleStatus,
  onRemoveTask,
  onAddTask,
  onExportCsv,
}) => {
  return (
    <section className="bg-white border border-slate-200 rounded-xl p-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Action Items &amp; Assigned Tasks</h2>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            {summary.actionItems.filter((a) => a.status !== "Done").length} open ·{" "}
            {summary.actionItems.filter((a) => a.status === "Done").length} completed
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowAddTask(!showAddTask)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Task
          </button>
          <button
            type="button"
            onClick={onExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="mt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-1 max-w-sm">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={taskSearch}
              onChange={(e) => setTaskSearch(e.target.value)}
              placeholder="Filter tasks or assignees..."
              className="w-full pl-8 pr-3 py-1.5 text-xs text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
          </div>

          <select
            value={assigneeFilter}
            onChange={(e) => setAssigneeFilter(e.target.value)}
            aria-label="Filter by assignee"
            className="px-2.5 py-1.5 text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
          >
            {assignees.map((name) => (
              <option key={name} value={name}>
                {name === "All" ? "All Assignees" : name}
              </option>
            ))}
          </select>
        </div>

        <div className="inline-flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg self-start">
          {(["All", "Open", "Done"] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setStatusFilter(tab)}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                statusFilter === tab
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
      </div>

      {/* Add Task Inline Form */}
      {showAddTask && (
        <form
          onSubmit={onAddTask}
          className="mt-4 p-4 bg-slate-50 border border-slate-200 rounded-lg grid grid-cols-1 sm:grid-cols-12 gap-3 items-end"
        >
          <div className="sm:col-span-5">
            <label className="block text-xs font-medium text-slate-600 mb-1">Task</label>
            <input
              type="text"
              required
              value={newTaskText}
              onChange={(e) => setNewTaskText(e.target.value)}
              placeholder="Describe the action item..."
              className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
            />
          </div>
          <div className="sm:col-span-3">
            <label className="block text-xs font-medium text-slate-600 mb-1">Assignee</label>
            <input
              type="text"
              value={newTaskAssignee}
              onChange={(e) => setNewTaskAssignee(e.target.value)}
              placeholder="Owner name"
              className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-600 mb-1">Due Date</label>
            <input
              type="text"
              value={newTaskDue}
              onChange={(e) => setNewTaskDue(e.target.value)}
              placeholder="e.g. Dec 22"
              className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
            />
          </div>
          <div className="sm:col-span-2 flex items-center gap-2">
            <select
              value={newTaskPriority}
              onChange={(e) => setNewTaskPriority(e.target.value as ActionPriority)}
              aria-label="Priority"
              className="w-full px-2 py-1.5 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
            >
              <option value="High">High</option>
              <option value="Medium">Medium</option>
              <option value="Low">Low</option>
            </select>
            <button
              type="submit"
              className="px-3 py-1.5 text-xs font-medium text-white bg-blue-700 rounded-md hover:bg-blue-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Save
            </button>
          </div>
        </form>
      )}

      {/* High-density Table */}
      <div className="mt-4 overflow-x-auto">
        {filteredTasks.length === 0 ? (
          <div className="py-8 text-center text-sm text-slate-500">
            {summary.actionItems.length === 0
              ? "No action items were extracted from this meeting."
              : "No tasks match your current filters."}
          </div>
        ) : (
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                <th className="py-2.5 pr-3 w-8">Done</th>
                <th className="py-2.5 px-3">Task</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Assignee</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Due Date</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Priority</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Status</th>
                <th className="py-2.5 pl-3 w-8 text-right">
                  <span className="sr-only">Remove</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filteredTasks.map((item) => (
                <tr key={item.id} className="hover:bg-slate-50/80 transition-colors">
                  <td className="py-2.5 pr-3 align-top">
                    <button
                      type="button"
                      onClick={() => onToggleTaskDone(item.id)}
                      aria-label={`Mark "${item.task}" as ${item.status === "Done" ? "open" : "done"}`}
                      className="mt-0.5 text-slate-400 hover:text-blue-700 transition-colors cursor-pointer"
                    >
                      {item.status === "Done" ? (
                        <CheckSquare className="w-4 h-4 text-emerald-600" />
                      ) : (
                        <Square className="w-4 h-4" />
                      )}
                    </button>
                  </td>
                  <td className="py-2.5 px-3 align-top">
                    <span
                      className={
                        item.status === "Done"
                          ? "line-through text-slate-400"
                          : "text-slate-900"
                      }
                    >
                      {item.task}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 align-top whitespace-nowrap text-slate-700">
                    {item.assignee}
                  </td>
                  <td className="py-2.5 px-3 align-top whitespace-nowrap font-mono text-xs text-slate-600 tabular-nums">
                    {item.dueDate}
                  </td>
                  <td className={`py-2.5 px-3 align-top whitespace-nowrap text-xs ${getPriorityStyle(item.priority)}`}>
                    {item.priority}
                  </td>
                  <td className="py-2.5 px-3 align-top whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => onCycleStatus(item.id)}
                      title="Click to cycle status"
                      className={`text-xs hover:underline cursor-pointer ${getStatusStyle(item.status)}`}
                    >
                      {item.status}
                    </button>
                  </td>
                  <td className="py-2.5 pl-3 align-top text-right">
                    <button
                      type="button"
                      onClick={() => onRemoveTask(item.id)}
                      aria-label="Delete task"
                      className="text-slate-400 hover:text-red-600 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
};
