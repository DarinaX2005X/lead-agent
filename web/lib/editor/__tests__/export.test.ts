/**
 * lib/editor/__tests__/export.test.ts
 * Tests for lib/editor/export.ts (exportZip, zipFilename).
 * Uses node:test (not vitest).
 *
 * Note: fflate must be installed for exportZip to work.
 * If fflate is absent this test file will throw at import time.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { zipFilename } from "../export";

// ---------------------------------------------------------------------------
// zipFilename
// ---------------------------------------------------------------------------

describe("zipFilename", () => {
  it("prefixes with frontage-", () => {
    const name = zipFilename("sunrise-bakery");
    assert.ok(name.startsWith("frontage-"));
  });

  it("ends with .zip", () => {
    const name = zipFilename("sunrise-bakery");
    assert.ok(name.endsWith(".zip"));
  });

  it("replaces unsafe characters with underscore", () => {
    const name = zipFilename("hello world/test");
    assert.ok(!name.includes(" "), "no spaces");
    assert.ok(!name.includes("/"), "no slashes");
  });

  it("truncates long slugs to ≤60+9 chars", () => {
    const long = "a".repeat(100);
    const name = zipFilename(long);
    // "frontage-" (9) + slug (≤60) + ".zip" (4) = ≤73
    assert.ok(name.length <= 73, `name too long: ${name.length}`);
  });

  it("handles empty slug", () => {
    const name = zipFilename("");
    assert.ok(name.startsWith("frontage-"));
    assert.ok(name.endsWith(".zip"));
  });
});

// ---------------------------------------------------------------------------
// exportZip (requires fflate)
// ---------------------------------------------------------------------------

describe("exportZip", () => {
  it("produces a non-empty Uint8Array", async () => {
    // Dynamic import so if fflate is absent the error message is clear
    let exportZip: (typeof import("../export"))["exportZip"];
    try {
      ({ exportZip } = await import("../export"));
    } catch (err) {
      // fflate not installed; skip this test with a helpful message
      console.warn("exportZip test skipped: fflate not available.", err);
      return;
    }

    const { FIXTURE_CTX, makeState } = await import("./fixture");
    const state = makeState();
    const bytes = exportZip(state, FIXTURE_CTX);
    assert.ok(bytes instanceof Uint8Array);
    assert.ok(bytes.length > 0, "zip is non-empty");
  });

  it("zip starts with PK magic bytes (0x50 0x4b)", async () => {
    let exportZip: (typeof import("../export"))["exportZip"];
    try {
      ({ exportZip } = await import("../export"));
    } catch {
      return; // skip if fflate absent
    }

    const { FIXTURE_CTX, makeState } = await import("./fixture");
    const state = makeState();
    const bytes = exportZip(state, FIXTURE_CTX);
    assert.equal(bytes[0], 0x50, "first byte is 0x50 (P)");
    assert.equal(bytes[1], 0x4b, "second byte is 0x4b (K)");
  });

  it("zip contains index.html and style.css entries", async () => {
    let exportZip: (typeof import("../export"))["exportZip"];
    try {
      ({ exportZip } = await import("../export"));
    } catch {
      return; // skip
    }

    const { FIXTURE_CTX, makeState } = await import("./fixture");
    const state = makeState();
    const bytes = exportZip(state, FIXTURE_CTX);

    // Convert to string to find file name entries in the local file headers
    const asStr = Buffer.from(bytes).toString("binary");
    assert.ok(asStr.includes("index.html"), "index.html in zip");
    assert.ok(asStr.includes("style.css"), "style.css in zip");
    assert.ok(asStr.includes("README.txt"), "README.txt in zip");
  });
});
