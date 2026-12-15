// The studio never publishes a draft the browser did not check. Run from app/web:
// `npx tsx --conditions=react-server --test lib/studio/__tests__/checked.test.ts`
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { nextCheck, publishable } from "../checked";
import { shotFor } from "../store";

const page = { body: "<h1>x</h1>", css: "", fonts: [] };
const draft = (rendered: boolean, withPage = true) => ({ rendered, spec: { page: withPage ? page : undefined } as never });

describe("only checked drafts are published", () => {
  it("publishes a rendered draft, holds back drafts none of which was checked", () => {
    assert.equal(publishable([draft(false), draft(true)]), "rendered");
    assert.equal(publishable([draft(false), draft(false)]), "unchecked");
    assert.equal(publishable([draft(false, false)]), "fallback");
    assert.equal(publishable([]), "fallback");
  });
  it("tries the browser again later, waiting longer each time, and says so plainly", () => {
    const now = Date.parse("2026-12-15T12:00:00Z");
    const a = nextCheck(0, now);
    assert.equal(a.tries, 1);
    assert.equal(a.nextAt, "2026-12-15T12:01:00.000Z");
    assert.match(a.label, /not been checked in the browser yet, so it is not shown/);
    assert.equal(nextCheck(3, now).nextAt, "2026-12-15T12:08:00.000Z");
    assert.equal(nextCheck(20, now).nextAt, "2026-12-15T12:30:00.000Z");
  });
  it("keeps showing the previous published page's pictures while a rerun is not yet checked", () => {
    const rows = [{ draft: 3, width: 390 }, { draft: 3, width: 1440 }, { draft: 4, width: 390 }];
    assert.deepEqual(shotFor(rows, 3, 1440), { draft: 3, width: 1440 });
  });
});
