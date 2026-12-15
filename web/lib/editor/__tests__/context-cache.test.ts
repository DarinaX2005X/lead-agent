// Access is decided on every request; only the expensive context is reused while the pitch row is unchanged.
// Run from app/web: `npx tsx --test lib/editor/__tests__/context-cache.test.ts`
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { makeContextLoader } from "../context-cache";

type Row = { removed: boolean; ready: boolean; updated: string };

function setup() {
  const row: Row = { removed: false, ready: true, updated: "t1" };
  let builds = 0;
  let reads = 0;
  const loader = makeContextLoader<Row, { built: number }>({
    read: async () => {
      reads++;
      return { ...row };
    },
    open: (p) => !p.removed && p.ready,
    version: (p) => p.updated,
    build: async () => ({ built: ++builds }),
  });
  return { row, loader, builds: () => builds, reads: () => reads };
}

describe("editor context cache", () => {
  it("reuses the expensive part while the row is unchanged, and reads the row every time", async () => {
    const t = setup();
    assert.deepEqual(await t.loader.load("s"), { built: 1 });
    assert.deepEqual(await t.loader.load("s"), { built: 1 });
    assert.equal(t.builds(), 1);
    assert.equal(t.reads(), 2);
  });

  it("a pitch removed while its context is cached is no longer editable", async () => {
    const t = setup();
    assert.ok(await t.loader.load("s"));
    t.row.removed = true;
    assert.equal(await t.loader.load("s"), null);
    t.row.removed = false; // even back again, the old entry is gone and it is rebuilt
    assert.deepEqual(await t.loader.load("s"), { built: 2 });
  });

  it("a page taken back to building is not editable", async () => {
    const t = setup();
    assert.ok(await t.loader.load("s"));
    t.row.ready = false;
    assert.equal(await t.loader.load("s"), null);
  });

  it("a changed row (republished page) and fresh loads rebuild", async () => {
    const t = setup();
    await t.loader.load("s");
    t.row.updated = "t2";
    assert.deepEqual(await t.loader.load("s"), { built: 2 });
    assert.deepEqual(await t.loader.load("s", { fresh: true }), { built: 3 });
  });
});
