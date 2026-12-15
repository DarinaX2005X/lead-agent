/**
 * app/e/[slug]/page.tsx
 * Server component: verify the token, load the context and the saved versions, hand off to EditorClient.
 *
 * URL: /e/:slug?k=TOKEN
 *
 * - A wrong or missing token is a 404 (changed on import: Shelled redirected to /).
 * - loadContext; 404 when the pitch has no finished design.
 * - The latest saved state (or the design itself), the version history for undo and redo,
 *   and which version the owner's page shows.
 */

import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { checkEditToken } from "@/lib/editor/token";
import { getPitch } from "@/lib/pitch/store";
import { loadContext } from "@/lib/editor/context";
import { listVersions, loadState, type VersionMeta } from "@/lib/editor/store";
import { initialState } from "@/lib/editor/doc";
import { PAGE_SANDBOX } from "@/lib/couldbe/html";
import EditorClient, { type History } from "./EditorClient";
import type { EditorState } from "@/lib/editor/doc";

// Private: never indexed, no referrer leaves the page (the token is in the address).
export const metadata: Metadata = {
  title: "Edit the redesign",
  robots: { index: false, follow: false, nocache: true },
  referrer: "no-referrer",
};

interface Props {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ k?: string }>;
}

// A private tool with no useful static shell: the route renders per request and may block, so the checks
// below run before anything streams.
export const instant = false;

// The token and the pitch are checked before any Suspense boundary, so a wrong key or a page that is not
// editable answers a real 404 instead of a streamed not-found page; the rest loads inside Suspense.
export default async function EditorPage(props: Props) {
  const { slug } = await props.params;
  const { k } = await props.searchParams;
  if (!checkEditToken(slug, k)) notFound();
  const p = await getPitch(slug).catch(() => null);
  if (!p || p.removed_at || p.couldbe_status !== "ready") notFound();
  return (
    <Suspense fallback={null}>
      <Editor {...props} />
    </Suspense>
  );
}

// The undo chain from the saved rows. An edit row's parent is the state it was applied to (the row
// before it); a "restore:N" row is version N again. Rows of the redo-section cap counter hold no state.
function historyOf(rows: VersionMeta[]): { history: History; saved: number; published: number | null } {
  const asc = rows.filter((r) => !r.note.startsWith("redo-cap:")).sort((a, b) => a.n - b.n);
  const parent = new Map<number, number>();
  const alias = new Map<number, number>();
  let cur = 0;
  for (const r of asc) {
    const m = /^restore:(\d+)$/.exec(r.note);
    if (m) {
      const target = Number(m[1]);
      cur = alias.get(target) ?? target;
      alias.set(r.n, cur);
    } else {
      parent.set(r.n, cur);
      cur = r.n;
    }
  }
  const past: number[] = [];
  for (let p = cur, guard = 0; p !== 0 && guard < 500; guard++) {
    p = parent.get(p) ?? 0;
    past.unshift(p);
  }
  const published = rows.filter((r) => r.published).sort((a, b) => b.n - a.n)[0]?.n ?? null;
  return { history: { cur, past, future: [] }, saved: asc.at(-1)?.n ?? 0, published };
}

async function Editor({ params, searchParams }: Props) {
  const { slug } = await params;
  const { k } = await searchParams;

  if (!checkEditToken(slug, k)) notFound();

  const ctx = await loadContext(slug, { fresh: true });
  if (!ctx) notFound();

  const [saved, rows] = await Promise.all([loadState(slug), listVersions(slug).catch(() => [] as VersionMeta[])]);
  const state: EditorState = saved ?? initialState(ctx.published);
  const h = historyOf(rows);

  return (
    <EditorClient
      slug={slug}
      k={k ?? ""}
      name={ctx.name}
      initialState={state}
      initialHistory={h.history}
      savedVersion={h.saved}
      publishedVersion={h.published}
      slots={ctx.slots}
      images={ctx.images}
      concepts={ctx.concepts}
      pageSandbox={PAGE_SANDBOX}
    />
  );
}
