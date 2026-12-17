import { MeetingSummary } from "../types/meeting";

export interface SampleInputPreset {
  id: string;
  label: string;
  titleHint: string;
  sourceType: "Transcript" | "Notes";
  durationNote: string;
  content: string;
}

export const SAMPLE_PRESETS: SampleInputPreset[] = [
  {
    id: "roadmap-sync",
    label: "Q1 Product Roadmap Sync",
    titleHint: "Q1 Product Roadmap & Pricing Sync",
    sourceType: "Transcript",
    durationNote: "34 min transcript",
    content: `Date: December 16, 2026
Attendees: Elena Vance (VP Product), Marcus Chen (Engineering Lead), Priya Nair (Head of Design), David Ortiz (Revenue Operations)

Elena: Thanks everyone for joining. Our main goal today is finalizing the Q1 release scope and resolving the self-serve team tier pricing before Friday's board deck.

Marcus: On the engineering side, the new permissions engine and SSO SAML integration are both feature-complete in staging. However, the real-time collaborative notes sync still has an edge-case conflict resolution bug when two users edit the same action item offline. Fixing that cleanly will take about 6 engineering days.

Priya: From design, we completed usability testing with 12 enterprise admins on Monday. Ten out of twelve asked for a simpler CSV and Markdown export workflow directly from the meeting header rather than burying it under Settings. I can hand off final component specs by Wednesday afternoon.

David: Regarding pricing, our pilot cohort data shows teams under 15 seats convert 2.4x faster at $19 per user per month billed annually, compared to our current $29 entry tier. If we lock $19 for the Starter Team tier and keep Enterprise at $42 with SSO included, finance projects Q1 net-new ARR will beat target by 14%.

Elena: That data is compelling. Let's make a call here: we will launch the Starter Team tier at $19/seat/month annual ($24 monthly) on January 15, and keep SSO gated to the $42 Enterprise tier. David, can you update the billing SKUs and financial model by December 22?

David: Yes, I'll coordinate with Stripe ops and circulate the updated model by next Tuesday, December 22.

Elena: For the offline collaborative sync conflict bug, let's defer real-time multi-cursor editing on action items to February's 2.1 point release rather than delaying the January 15 launch. Marcus, let's ship single-owner locking for Q1 and prioritize the conflict resolver right after launch.

Marcus: Agreed—that removes our biggest schedule risk. I'll also run a full load test on the webhook pipeline by January 5 and share results in #eng-release.

Priya: I'll deliver the updated header export specs to Marcus's team by Wednesday, December 18, and schedule a quick design QA pass on January 8.

Elena: One open question we didn't get to: do we need SOC2 Type II report links embedded directly on the public security page before the January 15 launch, or can legal review that next week? David, please ping legal before EOD tomorrow so we don't get blocked.`,
  },
  {
    id: "incident-postmortem",
    label: "Checkout Latency Postmortem",
    titleHint: "Checkout Latency Incident Postmortem",
    sourceType: "Transcript",
    durationNote: "25 min transcript",
    content: `Incident Review — December 14, 2026
Participants: Hannah Kim (Site Reliability), Omar Farooq (Backend Staff Eng), Rachel Brooks (Payments PM)

Hannah: Let's walk through Tuesday's 18-minute checkout latency spike between 14:12 and 14:30 UTC. P99 latency jumped from 240ms to 4.8 seconds, affecting roughly 6% of EU checkout sessions.

Omar: Root cause was an unindexed lookup on the promo_redemptions table introduced in Monday's deploy. Under peak afternoon traffic, Postgres CPU saturated at 98%, causing connection pool exhaustion in the checkout-api service.

Rachel: Did any customers experience double charges?

Omar: No double charges occurred because idempotency keys held, though about 180 requests timed out at the gateway and required users to retry.

Hannah: We mitigated it at 14:28 UTC by applying the hotfix composite index CONCURRENTLY and scaling the read replica pool. Going forward, we need two structural safeguards. First, mandatory query plan checks in CI for any migration touching tables over 500k rows. Second, separating promo validation into an isolated circuit-broken microservice or cached read path with a 150ms timeout.

Rachel: I approve prioritizing the CI migration linter and timeout circuit breaker in this sprint even if it pushes the gift-card split feature out by one week. Reliability at checkout comes first.

Omar: I will add the automated EXPLAIN ANALYZE check to GitHub Actions by Friday, December 18. I'll also implement the 150ms circuit breaker around promo validation by December 23.

Hannah: I'll update our PagerDuty alert thresholds to fire at 70% DB connection pool utilization instead of 90%, and publish the customer-facing status summary by tomorrow morning. Open question: should we extend automated chaos load testing to the EU staging cluster before the holiday sale? Let's confirm budget with Infrastructure on Monday.`,
  },
  {
    id: "client-notes",
    label: "Customer Discovery Notes",
    titleHint: "Northstar Logistics Onboarding & Discovery",
    sourceType: "Notes",
    durationNote: "Raw meeting notes",
    content: `Call w/ Northstar Logistics - Dec 15
Their team: Carla Mendez (Director Ops), Liam O'Connor (IT Lead)
Our side: Samira Patel (Solutions Architect), Ben Taylor (AE)

- Northstar has 340 dispatchers across 4 regional hubs (Chicago, Dallas, Rotterdam, Singapore).
- Current pain: weekly shift handoff calls take 45 mins each and nobody reads the messy Google Docs afterward; tasks fall through the cracks.
- Liam asked about Okta SAML + data residency in EU for Rotterdam hub. Samira confirmed EU Frankfurt cluster supports SAML 2.0 out of the box.
- Decision: Start with a 4-week pilot for 50 dispatchers in Chicago and Rotterdam beginning Jan 6. Success criteria: cut handoff recap prep time by at least 50% and achieve 80% weekly active usage.
- Action items:
  - Samira: send security architecture whitepaper + DPA redlines to Liam by Dec 19.
  - Ben: draft pilot order form with 50 seats + opt-out clause at day 30, send to Carla by Dec 20.
  - Liam: provision sandbox Okta app and share metadata XML by Jan 2.
  - Carla: nominate 50 pilot dispatchers and share roster before Jan 3.
- Unresolved: need clarity on whether their legacy ERP webhook can push shift schedules automatically or requires manual CSV import in phase 1.`,
  },
];

export const INITIAL_SAVED_SUMMARIES: MeetingSummary[] = [
  {
    id: "sample-saved-1",
    meetingTitle: "Q1 Product Roadmap & Pricing Sync",
    meetingDate: "Dec 16, 2026",
    durationEstimate: "34 min",
    sourceType: "Transcript",
    sourceName: "q1-roadmap-sync.txt",
    summaryDepth: "standard",
    participants: [
      { name: "Elena Vance", role: "VP Product" },
      { name: "Marcus Chen", role: "Engineering Lead" },
      { name: "Priya Nair", role: "Head of Design" },
      { name: "David Ortiz", role: "Revenue Operations" },
    ],
    executiveSummary:
      "The leadership team aligned on final Q1 release scope and self-serve team pricing ahead of Friday's board deck. To protect the January 15 launch date, multi-user offline conflict resolution for action items was deferred to the February 2.1 release while launching with single-owner locking. Finance and Product approved a $19/seat/month annual Starter Team tier while keeping SAML SSO gated to the $42 Enterprise tier.",
    discussionPoints: [
      {
        topic: "Q1 Engineering Readiness & Sync Conflict Risk",
        summary:
          "Permissions engine and SAML SSO integration are feature-complete in staging. Real-time collaborative editing on action items has an offline conflict resolution edge case requiring ~6 engineering days, posing a schedule risk to January 15.",
        participantsInvolved: ["Marcus Chen", "Elena Vance"],
      },
      {
        topic: "Enterprise Admin Export UX Research",
        summary:
          "Usability testing with 12 enterprise admins showed 10 of 12 expect direct CSV and Markdown export buttons in the meeting header instead of nested inside Settings.",
        participantsInvolved: ["Priya Nair"],
      },
      {
        topic: "Self-Serve Team Tier Pricing Elasticity",
        summary:
          "Pilot cohort data demonstrated 2.4x faster conversion at $19/user/month (annual) versus the $29 entry tier, projecting a 14% beat over Q1 net-new ARR target.",
        participantsInvolved: ["David Ortiz", "Elena Vance"],
      },
    ],
    keyDecisions: [
      {
        decision: "Launch Starter Team tier at $19/seat/month billed annually ($24 monthly) on January 15.",
        rationale: "Pilot cohorts converted 2.4x faster at $19, projecting +14% over Q1 net-new ARR plan.",
        owner: "David Ortiz",
        impact: "Self-serve conversion funnel and Q1 billing SKUs",
      },
      {
        decision: "Keep SAML SSO gated to the $42/seat/month Enterprise plan.",
        rationale: "Preserves clear enterprise upgrade differentiation while lowering entry friction.",
        owner: "Elena Vance",
        impact: "Enterprise packaging and upgrade path",
      },
      {
        decision: "Ship Q1 with single-owner locking and defer offline conflict resolution to v2.1 in February.",
        rationale: "Eliminates a 6-day engineering bottleneck and secures the January 15 release date.",
        owner: "Marcus Chen",
        impact: "Q1 release timeline and collaborative editing roadmap",
      },
    ],
    actionItems: [
      {
        id: "act-1",
        task: "Deliver updated header CSV and Markdown export component specs to Engineering",
        assignee: "Priya Nair",
        dueDate: "Dec 18, 2026",
        priority: "High",
        status: "In Progress",
      },
      {
        id: "act-2",
        task: "Confirm with Legal whether SOC2 Type II report links are required on the public security page pre-launch",
        assignee: "David Ortiz",
        dueDate: "Dec 17, 2026",
        priority: "High",
        status: "Open",
      },
      {
        id: "act-3",
        task: "Update Stripe billing SKUs and circulate revised Q1 ARR financial model",
        assignee: "David Ortiz",
        dueDate: "Dec 22, 2026",
        priority: "Medium",
        status: "Open",
      },
      {
        id: "act-4",
        task: "Run full webhook pipeline load test and publish metrics in #eng-release",
        assignee: "Marcus Chen",
        dueDate: "Jan 5, 2027",
        priority: "Medium",
        status: "Open",
      },
      {
        id: "act-5",
        task: "Conduct final design QA pass on header export workflow",
        assignee: "Priya Nair",
        dueDate: "Jan 8, 2027",
        priority: "Low",
        status: "Open",
      },
    ],
    openQuestions: [
      {
        question: "Do SOC2 Type II report links need to be embedded on the public security page prior to the January 15 launch?",
        raisedBy: "Elena Vance",
      },
    ],
    followUpEmailDraft:
      "Subject: Recap & Next Steps — Q1 Product Roadmap & Pricing Sync\n\nHi team,\n\nThanks for a focused session today. Here is a quick recap of what we aligned on for our January 15 launch:\n\n• Pricing: Launching the Starter Team tier at $19/seat/month (annual) and keeping SAML SSO in the $42 Enterprise tier.\n• Release Scope: Shipping with single-owner task locking on Jan 15 and scheduling offline conflict resolution for v2.1 in February.\n• UX Update: Moving CSV and Markdown export actions directly into the meeting header.\n\nNext steps:\n- Priya: Share header export specs by Dec 18 and lead design QA on Jan 8.\n- David: Check with Legal on SOC2 public links by Dec 17; update billing SKUs and financial model by Dec 22.\n- Marcus: Complete webhook pipeline load testing by Jan 5.\n\nBest,\nElena",
    rawSourceText: SAMPLE_PRESETS[0].content,
    createdAt: "2026-12-16T18:30:00.000Z",
  },
];
