export type InputMode = "paste" | "upload" | "record";

export type SummaryDepth = "concise" | "standard" | "detailed";

export type ActionPriority = "High" | "Medium" | "Low";

export type ActionStatus = "Open" | "In Progress" | "Done";

export interface MeetingParticipant {
  name: string;
  role: string;
}

export interface DiscussionPoint {
  topic: string;
  summary: string;
  participantsInvolved: string[];
}

export interface KeyDecision {
  decision: string;
  rationale: string;
  owner: string;
  impact: string;
}

export interface ActionItem {
  id: string;
  task: string;
  assignee: string;
  dueDate: string;
  priority: ActionPriority;
  status: ActionStatus;
}

export interface OpenQuestion {
  question: string;
  raisedBy: string;
}

export interface MeetingSummary {
  id: string;
  meetingTitle: string;
  meetingDate: string;
  durationEstimate: string;
  sourceType: "Transcript" | "Notes" | "Recording";
  sourceName?: string;
  summaryDepth: SummaryDepth;
  participants: MeetingParticipant[];
  executiveSummary: string;
  discussionPoints: DiscussionPoint[];
  keyDecisions: KeyDecision[];
  actionItems: ActionItem[];
  openQuestions: OpenQuestion[];
  followUpEmailDraft: string;
  rawSourceText: string;
  createdAt: string;
}
