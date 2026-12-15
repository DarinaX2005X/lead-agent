/**
 * lib/editor/__tests__/token.test.ts
 * Tests for lib/editor/token.ts
 * Uses node:test (not vitest).
 */

import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { editToken, checkEditToken, editLink, exportLink } from "../token";

// ---------------------------------------------------------------------------
// Set up a known secret for tests
// ---------------------------------------------------------------------------

const TEST_SECRET = "abcdefghijklmnopqrstuvwxyz123456"; // 32 chars

before(() => {
  process.env.EDITOR_SECRET = TEST_SECRET;
});

after(() => {
  delete process.env.EDITOR_SECRET;
});

// ---------------------------------------------------------------------------
// editToken
// ---------------------------------------------------------------------------

describe("editToken", () => {
  it("returns a 32-char base64url string", () => {
    const tok = editToken("test-slug");
    assert.equal(typeof tok, "string");
    assert.equal(tok.length, 32);
    assert.match(tok, /^[A-Za-z0-9_-]{32}$/);
  });

  it("is deterministic for the same slug", () => {
    assert.equal(editToken("my-slug"), editToken("my-slug"));
  });

  it("differs for different slugs", () => {
    assert.notEqual(editToken("slug-a"), editToken("slug-b"));
  });

  it("throws when EDITOR_SECRET is unset", () => {
    const saved = process.env.EDITOR_SECRET;
    delete process.env.EDITOR_SECRET;
    assert.throws(() => editToken("x"), /EDITOR_SECRET/);
    process.env.EDITOR_SECRET = saved;
  });

  it("throws when EDITOR_SECRET is too short", () => {
    const saved = process.env.EDITOR_SECRET;
    process.env.EDITOR_SECRET = "short";
    assert.throws(() => editToken("x"), /EDITOR_SECRET/);
    process.env.EDITOR_SECRET = saved;
  });
});

// ---------------------------------------------------------------------------
// checkEditToken
// ---------------------------------------------------------------------------

describe("checkEditToken", () => {
  it("returns true for the correct token", () => {
    const slug = "sunshine-plumbing";
    const tok = editToken(slug);
    assert.equal(checkEditToken(slug, tok), true);
  });

  it("returns false for a wrong token", () => {
    const slug = "sunshine-plumbing";
    const tok = editToken(slug);
    const wrong = tok.slice(0, 31) + (tok[31] === "a" ? "b" : "a");
    assert.equal(checkEditToken(slug, wrong), false);
  });

  it("returns false for a different slug with same token", () => {
    const tok = editToken("slug-a");
    assert.equal(checkEditToken("slug-b", tok), false);
  });

  it("returns false for null / undefined / number", () => {
    const slug = "test";
    assert.equal(checkEditToken(slug, null), false);
    assert.equal(checkEditToken(slug, undefined), false);
    assert.equal(checkEditToken(slug, 42), false);
  });

  it("returns false for wrong-length token", () => {
    assert.equal(checkEditToken("test", "tooshort"), false);
    assert.equal(checkEditToken("test", "a".repeat(64)), false);
  });

  it("returns false when EDITOR_SECRET is unset", () => {
    const saved = process.env.EDITOR_SECRET;
    delete process.env.EDITOR_SECRET;
    assert.equal(checkEditToken("test", "a".repeat(32)), false);
    process.env.EDITOR_SECRET = saved;
  });
});

// ---------------------------------------------------------------------------
// editLink / exportLink
// ---------------------------------------------------------------------------

describe("editLink", () => {
  it("contains /e/ and the slug", () => {
    const link = editLink("my-business");
    assert.ok(link.includes("/e/my-business"));
  });

  it("contains ?k= with the token", () => {
    const link = editLink("my-business");
    const tok = editToken("my-business");
    assert.ok(link.includes(`?k=${tok}`));
  });
});

describe("exportLink", () => {
  it("contains /api/editor/ and /export", () => {
    const link = exportLink("my-business");
    assert.ok(link.includes("/api/editor/my-business/export"));
  });

  it("contains ?k= with the token", () => {
    const link = exportLink("my-business");
    const tok = editToken("my-business");
    assert.ok(link.includes(`?k=${tok}`));
  });
});
