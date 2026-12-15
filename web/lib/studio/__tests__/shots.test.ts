// The could-be pictures: the published draft is often not the last one rendered (a later revision can
// measure worse), and its pictures must be the ones shown. Run from app/web:
// `npx tsx --conditions=react-server --test lib/studio/__tests__/shots.test.ts`
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { shotFor } from "../store";

const rows = [1, 2, 3].flatMap((draft) => [390, 768, 1440].map((width) => ({ draft, width })));

describe("shotFor", () => {
  it("shows the published draft when it is not the last one", () => {
    assert.deepEqual(shotFor(rows, 2, 390), { draft: 2, width: 390 });
    assert.deepEqual(shotFor(rows, 2, 1440), { draft: 2, width: 1440 });
  });
  it("shows the latest draft while nothing is published", () => {
    assert.deepEqual(shotFor(rows, null, 768), { draft: 3, width: 768 });
  });
  it("falls back to the phone picture, and to nothing when the draft has none", () => {
    assert.deepEqual(shotFor([{ draft: 2, width: 390 }], 2, 1440), { draft: 2, width: 390 });
    assert.equal(shotFor([{ draft: 3, width: 390 }], 2, 390), null);
  });
});
