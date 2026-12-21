// The landing's inline score: what the visitor sees of a Site Auditor result, without the agent's chat
// Markdown and without the picture (the landing never asks for a screenshot). Pure, so it is testable.
import type { AuditResult } from "@/lib/agent/jobs";

export type ScoreView = {
  host: string;
  score: number;
  grade: string;
  reachable: boolean;
  reasons: string[]; // worst first, the same sentences the auditor sends in chat
  note: string | null; // when there is no list: the site did not load, or nothing clear was found
  facts: string | null; // load time, builder, booking
};

// "\\_" and friends come from the chat's Markdown escaping (lib/agent/format.ts md); the page shows plain text
const plain = (s: string) => s.replace(/\*\*/g, "").replace(/\\([\\`*_{}[\]()#+!<>|~])/g, "$1").trim();

export function scoreView(a: AuditResult): ScoreView | null {
  if (a.kind !== "audit" || a.score === null || !a.grade || !a.host) return null;
  // the chat text is: headline, then the list or a note, then the facts line when there is one
  const parts = a.text.split("\n\n");
  const listed = a.reachable && a.findings.length > 0;
  const facts = parts[2] ? plain(parts[2]) : null;
  return {
    host: a.host,
    score: a.score,
    grade: a.grade,
    reachable: a.reachable,
    reasons: listed ? a.findings.map((f) => f.evidence.replace(/[.\s]*$/, ".")) : [],
    note: listed ? null : plain(parts[1] ?? ""),
    facts: facts ? facts.replace(/ in 0\.0 s\b/, " in under 0.1 s").replace(/[.\s]*$/, ".") : null,
  };
}
