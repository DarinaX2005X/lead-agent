import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { scoreView } from "../public-score";
import type { AuditResult } from "../jobs";

const base: AuditResult = {
  kind: "audit",
  text: "",
  url: "https://example.com/",
  finalUrl: "https://example.com/",
  host: "example.com",
  reachable: true,
  score: 61,
  grade: "C",
  findings: [],
  strengths: [],
  facts: { https: true, copyrightYear: 2019, builtForPhones: true, booking: null, generator: "Wix", loadMs: 800 },
  image: "https://lead-agent-mu.vercel.app/api/agent/lead-shot?u=x",
  elapsedMs: 900,
};

describe("the landing's inline score", () => {
  it("keeps the auditor's reasons and facts as plain text and drops the picture", () => {
    const v = scoreView({
      ...base,
      text: "**example.com: 61/100 (C)**\n\nWhat a visitor's browser shows, worst first:\n- Footer says 2019.\n\nWhat it already does well:\n- It loads over HTTPS, so browsers show it as secure.\n\nThe server sent the page in 0.8 s, built with Site\\_Builder",
      strengths: ["It loads over HTTPS, so browsers show it as secure"],
      findings: [{ id: "stale_copyright", severity: 0.4, evidence: "The footer still says 2019", for: [] }],
    });
    assert.deepEqual(v, {
      host: "example.com",
      score: 61,
      grade: "C",
      reachable: true,
      reasons: ["The footer still says 2019."],
      note: null,
      strengths: ["It loads over HTTPS, so browsers show it as secure."],
      facts: "The server sent the page in 0.8 s, built with Site_Builder.",
    });
    assert.ok(!("image" in v!));
  });

  it("gives the note when the site did not load, and nothing for a refused address", () => {
    const down = scoreView({ ...base, reachable: false, score: 0, grade: "F", text: "**example.com: 0/100 (F)**\n\nThe site did not load for me (no answer)." });
    assert.equal(down?.note, "The site did not load for me (no answer).");
    assert.deepEqual(down?.reasons, []);
    assert.equal(scoreView({ ...base, kind: "clarify", score: null, grade: null }), null);
  });
});
