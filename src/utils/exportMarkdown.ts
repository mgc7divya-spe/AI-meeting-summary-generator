import { MeetingSummary } from "../types/meeting";

export function formatSummaryAsMarkdown(summary: MeetingSummary): string {
  const lines: string[] = [];

  lines.push(`# ${summary.meetingTitle}`);
  lines.push("");
  lines.push(
    `**Date:** ${summary.meetingDate} | **Duration:** ${summary.durationEstimate} | **Source:** ${summary.sourceType}`
  );
  if (summary.participants.length > 0) {
    lines.push(
      `**Participants:** ${summary.participants
        .map((p) => (p.role && p.role !== "Participant" ? `${p.name} (${p.role})` : p.name))
        .join(", ")}`
    );
  }
  lines.push("");

  lines.push("## Executive Summary");
  lines.push(summary.executiveSummary);
  lines.push("");

  if (summary.keyDecisions.length > 0) {
    lines.push("## Key Decisions");
    summary.keyDecisions.forEach((d, idx) => {
      lines.push(`${idx + 1}. **${d.decision}**`);
      lines.push(`   - Rationale: ${d.rationale}`);
      lines.push(`   - Owner: ${d.owner} | Impact: ${d.impact}`);
    });
    lines.push("");
  }

  if (summary.actionItems.length > 0) {
    lines.push("## Action Items & Assigned Tasks");
    lines.push("| Status | Task | Assignee | Due Date | Priority |");
    lines.push("| :--- | :--- | :--- | :--- | :--- |");
    summary.actionItems.forEach((a) => {
      const check = a.status === "Done" ? "[x]" : "[ ]";
      lines.push(
        `| ${check} ${a.status} | ${a.task.replace(/\|/g, "\\|")} | ${a.assignee} | ${a.dueDate} | ${a.priority} |`
      );
    });
    lines.push("");
  }

  if (summary.discussionPoints.length > 0) {
    lines.push("## Important Discussion Points");
    summary.discussionPoints.forEach((pt) => {
      lines.push(`### ${pt.topic}`);
      lines.push(pt.summary);
      if (pt.participantsInvolved.length > 0) {
        lines.push(`*Contributors: ${pt.participantsInvolved.join(", ")}*`);
      }
      lines.push("");
    });
  }

  if (summary.openQuestions.length > 0) {
    lines.push("## Open Questions");
    summary.openQuestions.forEach((q) => {
      lines.push(`- ${q.question} *(Raised by ${q.raisedBy})*`);
    });
    lines.push("");
  }

  if (summary.followUpEmailDraft) {
    lines.push("## Follow-Up Email Draft");
    lines.push("```text");
    lines.push(summary.followUpEmailDraft);
    lines.push("```");
  }

  return lines.join("\n");
}

export function formatActionItemsAsCsv(summary: MeetingSummary): string {
  const escape = (val: string) => `"${val.replace(/"/g, '""')}"`;
  const headers = ["Task", "Assignee", "Due Date", "Priority", "Status"];
  const rows = summary.actionItems.map((item) =>
    [
      escape(item.task),
      escape(item.assignee),
      escape(item.dueDate),
      escape(item.priority),
      escape(item.status),
    ].join(",")
  );
  return [headers.join(","), ...rows].join("\n");
}

export function triggerFileDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
