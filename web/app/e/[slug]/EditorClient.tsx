"use client";
/**
 * app/e/[slug]/EditorClient.tsx
 * The designer's editor: the page large in a phone, tablet or desktop frame in the middle, a top bar with
 * the version status, undo, redo, the zip download and Publish, and an inspector on the right (below the
 * page on a narrow screen) with the sections, the selected section's texts and photos, and the studio's
 * colour and type directions.
 *
 * Every change is an Op (lib/editor/doc.ts). Ops wait in an outbox that is applied locally at once, so the
 * preview follows every keystroke, and is sent to the server in one request: text 600 ms after typing
 * stops, everything else right away. One request is one saved version. The preview is rendered here from
 * the same bake() the server, the export and Publish use, in a sandboxed srcdoc frame without scripts.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { applyOps, bake, describe, imageSlotsOf, textSlotsOf, type EditorState, type Op, type SectionDesc } from "@/lib/editor/doc";
import { familyName } from "@/lib/editor/palette";
import { pageDocument, type SlotData } from "@/lib/couldbe/html";
import type { Concept, EditorImage } from "@/lib/editor/context";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Phone, Screen, DEVICES, type Device } from "@/components/ui/Phone";
import { Logo, BRAND_HEX } from "@/components/ui/Mark";
import { restoreVersion } from "./actions";
import "./editor.css";

export type History = { cur: number; past: number[]; future: number[] };

interface EditorClientProps {
  slug: string;
  k: string;
  name: string;
  initialState: EditorState;
  initialHistory: History;
  savedVersion: number;
  publishedVersion: number | null;
  slots: SlotData;
  images: EditorImage[];
  concepts: Concept[];
  pageSandbox: string;
}

type Retry = "save" | "undo" | "redo" | "publish";
type Status =
  | { kind: "idle" }
  | { kind: "saving" }
  | { kind: "saved"; n: number }
  | { kind: "error"; retry: Retry }
  | { kind: "back"; dir: "undo" | "redo"; n: number; same: number }
  | { kind: "publishing"; n: number }
  | { kind: "published"; n: number };

type Studio = { id: string; text: string; state: "open" | "running" | "refused"; msg?: string };

class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !j) throw new ApiError(j?.error ?? res.statusText, res.status);
  return j;
}

// ---------------------------------------------------------------------------
// Names shown to the designer
// ---------------------------------------------------------------------------

const TAG_NAMES: Record<string, string> = { header: "Header", footer: "Footer", nav: "Navigation" };
function sectionName(s: SectionDesc): string {
  if (TAG_NAMES[s.tag]) return TAG_NAMES[s.tag];
  const l = s.label.trim();
  return l ? l[0].toUpperCase() + l.slice(1) : `Section ${s.index + 1}`;
}

// Addresses, images and Google's own facts (rating, reviews, hours) are not text the designer rewrites.
const NOT_TEXT = /^(tel|maps|booking|mailto|photo|photo_credit|l\d+|g\d+|m\d+|i\d+|rating|stars|reviews_count|review\d+|open|open_word|hours)$|^review\d+\.|\.(img|href|credit|stars)$/;
const NAMED: Record<string, string> = { phone: "Phone", address: "Address", street: "Street", name: "Business name", email: "Email" };
const ROLE: Record<string, string> = {
  h1: "Main heading",
  h2: "Heading",
  h3: "Heading",
  h4: "Heading",
  h5: "Heading",
  h6: "Heading",
  p: "Paragraph",
  a: "Button or link",
  button: "Button or link",
  li: "List item",
  figcaption: "Caption",
  blockquote: "Quote",
  small: "Small print",
  dt: "Term",
  dd: "Description",
  th: "Table heading",
  td: "Table cell",
};
function fieldLabel(key: string, tags: string[], value: string): string {
  if (NAMED[key]) return NAMED[key];
  if (/^l\d+\.label$/.test(key)) return "Link text";
  // the nearest element around it that says what it is (a span inside a heading is part of the heading)
  for (let i = tags.length - 1; i >= 0; i--) if (ROLE[tags[i]]) return ROLE[tags[i]];
  // a line in a plain box: name it by its first words when it is long, else just Text
  const words = value.trim().split(/\s+/);
  return words.length > 5 ? `${words.slice(0, 4).join(" ")}…` : "Text";
}

// The studio's concept notes are prose; the list shows the first clause, at most about 40 characters.
function shortLabel(s: string): string {
  const first = s.split(/\s+[—–-]\s+|[,;:.(]/)[0].trim() || s.trim();
  if (first.length <= 40) return first;
  const cut = first.slice(0, 41);
  const sp = cut.lastIndexOf(" ");
  return `${(sp > 20 ? cut.slice(0, sp) : cut.slice(0, 40)).replace(/[\s,]+$/, "")}…`;
}

// ---------------------------------------------------------------------------
// Which colour and type direction the page wears now, read from its own CSS and fonts
// ---------------------------------------------------------------------------

function rootHex(css: string, name: string): string | null {
  const m = css.match(new RegExp(`${name}\\s*:\\s*(#[0-9a-fA-F]{6}|#[0-9a-fA-F]{3})\\b`));
  return m ? m[1] : null;
}
function rgbOf(hex: string): [number, number, number] {
  const h = hex.length === 4 ? hex.slice(1).split("").map((c) => c + c).join("") : hex.slice(1, 7);
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
}
function hexDist(a: string, b: string): number {
  const x = rgbOf(a);
  const y = rgbOf(b);
  return Math.abs(x[0] - y[0]) + Math.abs(x[1] - y[1]) + Math.abs(x[2] - y[2]);
}
function currentPalette(css: string, concepts: Concept[]): number {
  const field = rootHex(css, "--field");
  const ink = rootHex(css, "--ink");
  const accent = rootHex(css, "--accent");
  if (!field || !ink || !accent) return -1;
  let best = -1;
  let bestD = 120;
  concepts.forEach((c, i) => {
    const d = hexDist(field, c.gamut.field) + hexDist(ink, c.gamut.ink) + hexDist(accent, c.gamut.accent);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
}
function fontFamilies(fonts: string[]): string[] {
  const out: string[] = [];
  for (const url of fonts) {
    for (const m of url.matchAll(/family=([^&:]+)/g)) out.push(decodeURIComponent(m[1].replace(/\+/g, " ")).trim().toLowerCase());
  }
  return out;
}

// ---------------------------------------------------------------------------
// The preview frame
// ---------------------------------------------------------------------------

const SECTION_SELECTOR = "section,header,footer,nav,main,article,aside,div";

function previewDoc(state: EditorState, slots: SlotData, width: number, screenH: number, outline: number | null): { doc: string; height: number } {
  const tpl = bake(state);
  const measured = state.page.heights?.[String(width)] ?? (width === 390 ? state.page.height : undefined);
  const height = measured && measured >= 600 ? Math.min(measured, 20000) : screenH;
  let doc = pageDocument(tpl, slots, measured ? { screenH } : {});
  if (outline) {
    // The selected section, by its place among the body's top-level sections; CSS only, the frame runs no script.
    const css = `body > :nth-child(${outline} of ${SECTION_SELECTOR}){outline:3px solid ${BRAND_HEX.yellow}!important;outline-offset:-3px!important}`;
    doc = doc.replace("</head>", `<style>${css}</style></head>`);
  }
  return { doc, height };
}

function DeviceGlyph({ device }: { device: Device }) {
  const r = device === "phone" ? { x: 7, y: 2, w: 10, h: 20 } : device === "tablet" ? { x: 4, y: 2, w: 16, h: 20 } : { x: 2, y: 4, w: 20, h: 13 };
  return (
    <svg className="ft-devices__glyph" viewBox="0 0 24 24" aria-hidden="true">
      <rect x={r.x} y={r.y} width={r.w} height={r.h} rx={device === "desktop" ? 1.5 : 2.5} fill="none" stroke="currentColor" strokeWidth="1.8" />
      {device === "desktop" ? <path d="M9 21h6M12 17v4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /> : <path d={`M${r.x + r.w / 2 - 1.5} ${r.y + r.h - 3}h3`} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />}
    </svg>
  );
}

const DEVICE_ORDER: Device[] = ["phone", "tablet", "desktop"];
const CROP = 44; // the crop corners stand 22 px outside a lit frame
const BEZEL = 18;
const SCREEN_BAR = 30;

// ---------------------------------------------------------------------------
// The editor
// ---------------------------------------------------------------------------

export default function EditorClient({ slug, k, name, initialState, initialHistory, savedVersion, publishedVersion, slots, images, concepts, pageSandbox }: EditorClientProps) {
  const base = `/api/editor/${encodeURIComponent(slug)}`;
  const q = `?k=${encodeURIComponent(k)}`;

  // What the server holds, the ops not yet saved, and the undo chain (version numbers; 0 is the first design).
  const [confirmed, setConfirmedState] = useState<EditorState>(initialState);
  const [outbox, setOutboxState] = useState<Op[]>([]);
  const [history, setHistoryState] = useState<History>(initialHistory);
  const [saved, setSaved] = useState(savedVersion);
  const [published, setPublished] = useState(publishedVersion);
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const [busy, setBusy] = useState(0);

  const confirmedRef = useRef(confirmed);
  const outboxRef = useRef(outbox);
  const historyRef = useRef(history);
  const savedRef = useRef(saved);
  const inflight = useRef(0);
  const chain = useRef<Promise<void>>(Promise.resolve());
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const setConfirmed = (s: EditorState) => {
    confirmedRef.current = s;
    setConfirmedState(s);
  };
  const setOutbox = (o: Op[]) => {
    outboxRef.current = o;
    setOutboxState(o);
  };
  const setHistory = (h: History) => {
    historyRef.current = h;
    setHistoryState(h);
  };
  const setSavedN = (n: number) => {
    savedRef.current = n;
    setSaved(n);
  };
  // a new version made by an edit: the old one goes on the undo chain, redo is gone
  const advance = (n: number) => {
    const h = historyRef.current;
    setHistory({ cur: n, past: [...h.past, h.cur], future: [] });
    setSavedN(n);
  };

  // One request at a time, in order.
  const enqueue = useCallback((job: () => Promise<void>) => {
    setBusy((b) => b + 1);
    chain.current = chain.current
      .then(job)
      .catch(() => {})
      .finally(() => setBusy((b) => b - 1));
    return chain.current;
  }, []);

  const flush = useCallback(() => {
    clearTimeout(timer.current);
    return enqueue(async () => {
      const ops = outboxRef.current;
      if (!ops.length) return;
      inflight.current = ops.length;
      setStatus({ kind: "saving" });
      try {
        const note = [...new Set(ops.map((o) => o.op))].join(",");
        const res = await post<{ state: EditorState; n: number }>(`${base}${q}`, { ops, note });
        setConfirmed(res.state);
        setOutbox(outboxRef.current.slice(ops.length));
        advance(res.n);
        setStatus({ kind: "saved", n: res.n });
      } catch {
        setStatus({ kind: "error", retry: "save" });
      } finally {
        inflight.current = 0;
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, q, enqueue]);

  // Text waits for a pause in typing; every other op is sent at once.
  const push = useCallback(
    (op: Op) => {
      let next = outboxRef.current;
      if (op.op === "setText") {
        const i = next.findIndex((o, idx) => idx >= inflight.current && o.op === "setText" && o.key === op.key);
        next = i >= 0 ? next.map((o, idx) => (idx === i ? op : o)) : [...next, op];
      } else {
        next = [...next, op];
      }
      setOutbox(next);
      clearTimeout(timer.current);
      if (op.op === "setText") timer.current = setTimeout(() => void flush(), 600);
      else void flush();
    },
    [flush]
  );

  const goTo = useCallback(
    (dir: "undo" | "redo") => {
      void flush();
      return enqueue(async () => {
        if (outboxRef.current.length) return; // the save before it failed; its error stays on screen
        const h = historyRef.current;
        const target = dir === "undo" ? h.past.at(-1) : h.future.at(-1);
        if (target === undefined) return;
        setStatus({ kind: "saving" });
        try {
          const r = await restoreVersion(slug, k, target);
          if (!r.ok) throw new Error(r.error);
          setConfirmed(r.state);
          setHistory(
            dir === "undo"
              ? { cur: target, past: h.past.slice(0, -1), future: [...h.future, h.cur] }
              : { cur: target, past: [...h.past, h.cur], future: h.future.slice(0, -1) }
          );
          setSavedN(r.n);
          setStatus({ kind: "back", dir, n: r.n, same: target });
        } catch {
          setStatus({ kind: "error", retry: dir });
        }
      });
    },
    [enqueue, flush, slug, k]
  );

  const [confirmOpen, setConfirmOpen] = useState(false);
  const publish = useCallback(() => {
    setConfirmOpen(false);
    void flush();
    return enqueue(async () => {
      if (outboxRef.current.length) return;
      const n = savedRef.current;
      setStatus({ kind: "publishing", n });
      try {
        const r = await post<{ n: number }>(`${base}/publish${q}`, n > 0 ? { n } : {});
        setPublished(r.n);
        if (n === 0) advance(r.n);
        setStatus({ kind: "published", n: r.n });
      } catch {
        setStatus({ kind: "error", retry: "publish" });
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, q, enqueue, flush]);

  const retry = (r: Retry) => {
    if (r === "save") void flush();
    else if (r === "publish") void publish();
    else void goTo(r);
  };

  // Ctrl/Cmd+Z and Shift+Ctrl/Cmd+Z outside the text fields (inside them the browser undoes typing).
  const goToRef = useRef(goTo);
  useEffect(() => {
    goToRef.current = goTo;
  }, [goTo]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "z") return;
      const t = e.target as HTMLElement | null;
      if (t && (t.closest("input, textarea, select") || t.isContentEditable)) return;
      e.preventDefault();
      void goToRef.current(e.shiftKey ? "redo" : "undo");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // ---------------------------------------------------------------------------
  // The page as it stands, its sections in page order, and the selection
  // ---------------------------------------------------------------------------

  const view = useMemo(() => (outbox.length ? applyOps(confirmed, outbox, concepts) : confirmed), [confirmed, outbox, concepts]);
  const sections = useMemo(() => {
    const all = describe(view);
    const byId = new Map(all.map((s) => [s.id, s]));
    const ids = [...view.sectionOrder.filter((id) => byId.has(id)), ...all.map((s) => s.id).filter((id) => !view.sectionOrder.includes(id))];
    return ids.map((id) => byId.get(id) as SectionDesc);
  }, [view]);
  const [selId, setSelId] = useState<string | null>(() => sections.find((s) => !s.hidden)?.id ?? sections[0]?.id ?? null);
  const selected = sections.find((s) => s.id === selId) ?? null;

  // The frame reloads on every change, so it follows typing after a short pause.
  const [shown, setShown] = useState(view);
  useEffect(() => {
    if (shown === view) return;
    const t = setTimeout(() => setShown(view), 250);
    return () => clearTimeout(t);
  }, [view, shown]);

  const [device, setDevice] = useState<Device>("phone");
  const dev = DEVICES[device];
  const outlineAt = useMemo(() => {
    if (!selId) return null;
    const visible = describe(shown);
    const byId = new Map(visible.map((s) => [s.id, s]));
    const ids = [...shown.sectionOrder.filter((id) => byId.has(id)), ...visible.map((s) => s.id).filter((id) => !shown.sectionOrder.includes(id))].filter((id) => !shown.hiddenSections.includes(id));
    const at = ids.indexOf(selId);
    return at >= 0 ? at + 1 : null;
  }, [shown, selId]);
  const frame = useMemo(() => previewDoc(shown, slots, dev.w, dev.h, outlineAt), [shown, slots, dev.w, dev.h, outlineAt]);

  // The frame's size: a phone scaled to fit the stage's height, a tablet or desktop to its width and height.
  const well = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    const el = well.current;
    if (!el) return;
    const narrow = window.matchMedia("(max-width: 899px)");
    const measure = () => setRoom({ w: el.clientWidth, h: narrow.matches ? Infinity : el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    narrow.addEventListener("change", measure);
    return () => {
      ro.disconnect();
      narrow.removeEventListener("change", measure);
    };
  }, []);
  const phoneScale = room ? Math.max(0.3, Math.min(1, (room.h - CROP - BEZEL) / 844, (room.w - CROP - BEZEL) / 390)) : 0.74;
  const screenW = room ? Math.max(240, Math.min(room.w - CROP, ((room.h - CROP - BEZEL - (device === "desktop" ? SCREEN_BAR : 0)) * dev.w) / dev.h)) : undefined;

  const iframe = (
    <iframe
      key={device}
      className="ed-frame"
      title={`${name}, the page you are editing, on a ${device}`}
      srcDoc={frame.doc}
      sandbox={pageSandbox}
      referrerPolicy="no-referrer"
      style={{ width: dev.w, height: frame.height }}
    />
  );

  // ---------------------------------------------------------------------------
  // Studio redo for one section
  // ---------------------------------------------------------------------------

  const [studio, setStudio] = useState<Studio | null>(null);
  const sendStudio = (id: string, instruction: string) => {
    setStudio({ id, text: instruction, state: "running" });
    void flush();
    void enqueue(async () => {
      if (outboxRef.current.length) {
        setStudio({ id, text: instruction, state: "refused", msg: "Your last edit is not saved yet, so Studio did not start. Save it with Try again at the top, then send this again." });
        return;
      }
      setStatus({ kind: "saving" });
      try {
        const res = await post<{ state: EditorState; n: number }>(`${base}/redo-section${q}`, { section: id, instruction });
        setConfirmed(res.state);
        advance(res.n);
        setStatus({ kind: "saved", n: res.n });
        setStudio(null);
      } catch (e) {
        const raw = e instanceof ApiError ? e.message : "";
        const msg =
          e instanceof ApiError && e.status === 422
            ? /^Studio call failed/.test(raw)
              ? "Studio could not answer this time. Try again in a minute."
              : raw
            : "Could not reach Studio. Your page has not changed. Try again.";
        setStudio({ id, text: instruction, state: "refused", msg });
        setStatus(savedRef.current ? { kind: "saved", n: savedRef.current } : { kind: "idle" });
      }
    });
  };

  // ---------------------------------------------------------------------------
  // Look: the studio's directions
  // ---------------------------------------------------------------------------

  const palettes = useMemo(() => {
    const seen = new Set<string>();
    return concepts
      .map((c, i) => ({ c, i }))
      .filter(({ c }) => {
        const key = [c.gamut.field, c.gamut.surface, c.gamut.ink, c.gamut.accent].join();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
  }, [concepts]);
  const types = useMemo(() => {
    const seen = new Set<string>();
    return concepts
      .map((c, i) => ({ i, display: familyName(c.type.display), body: familyName(c.type.body) }))
      .filter((t) => {
        const key = `${t.display}|${t.body}`.toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
  }, [concepts]);
  const palNow = currentPalette(view.page.css, concepts);
  const palNowKey = palNow >= 0 ? [concepts[palNow].gamut.field, concepts[palNow].gamut.surface, concepts[palNow].gamut.ink, concepts[palNow].gamut.accent].join() : "";
  const fams = fontFamilies(view.page.fonts);
  const typeNow = (t: { display: string; body: string }) => fams.includes(t.display.toLowerCase()) && (t.body === t.display || fams.includes(t.body.toLowerCase()));

  // ---------------------------------------------------------------------------
  // Status line
  // ---------------------------------------------------------------------------

  const statusText = (() => {
    switch (status.kind) {
      case "idle":
        return saved > 0 ? `Saved as version ${saved}` : "No edits yet";
      case "saving":
        return "Saving";
      case "saved":
        return `Saved as version ${status.n}`;
      case "back":
        return `${status.dir === "undo" ? "Undone" : "Redone"}. Saved as version ${status.n}, the same as ${status.same === 0 ? "the first design" : `version ${status.same}`}`;
      case "publishing":
        return status.n > 0 ? `Publishing version ${status.n}` : "Publishing";
      case "published":
        return `Published. The owner's page now shows version ${status.n}`;
      case "error":
        return status.retry === "save"
          ? "Could not save. Your edit is still here."
          : status.retry === "publish"
            ? "Could not publish. The owner's page has not changed."
            : `Could not ${status.retry}. The page has not changed.`;
    }
  })();

  // Close the publish question with Escape or a click elsewhere.
  const publishBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!confirmOpen) return;
    publishBox.current?.querySelector<HTMLButtonElement>(".ed-publish__q .ft-btn")?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setConfirmOpen(false);
    const onDown = (e: PointerEvent) => {
      if (publishBox.current && !publishBox.current.contains(e.target as Node)) setConfirmOpen(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
    };
  }, [confirmOpen]);

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  return (
    <div className="ed">
      <header className="ed-bar">
        <div className="ed-bar__who">
          <Logo size={22} />
          <h1 className="ed-bar__name ft-sign-s">{name}</h1>
        </div>
        <div className="ed-bar__status ft-small" data-error={status.kind === "error" ? "" : undefined}>
          <p role="status" aria-live="polite">
            {statusText}
          </p>
          {status.kind === "error" ? (
            <Button variant="quiet" size="s" onClick={() => retry(status.retry)}>
              Try again
            </Button>
          ) : null}
        </div>
        <div className="ed-bar__actions">
          <Button variant="quiet" size="s" onClick={() => void goTo("undo")} disabled={history.past.length === 0 || busy > 0} aria-keyshortcuts="Control+Z">
            Undo
          </Button>
          <Button variant="quiet" size="s" onClick={() => void goTo("redo")} disabled={history.future.length === 0 || busy > 0} aria-keyshortcuts="Control+Shift+Z">
            Redo
          </Button>
          <ButtonLink variant="plain" size="s" href={`${base}/export${q}`} download onClick={() => void flush()}>
            Download site
          </ButtonLink>
          <div className="ed-publish" ref={publishBox}>
            <Button size="s" onClick={() => setConfirmOpen((o) => !o)} aria-expanded={confirmOpen} aria-controls="ed-publish-q" pending={status.kind === "publishing"}>
              Publish
            </Button>
            {confirmOpen ? (
              <div className="ed-publish__q" id="ed-publish-q" role="dialog" aria-labelledby="ed-publish-title">
                <p className="ft-body" id="ed-publish-title">
                  {saved > 0 ? `Publish version ${saved} to ${name}'s page?` : `Publish this page to ${name}'s page?`}
                </p>
                <p className="ft-small ft-quiet">
                  {published ? `Their page shows version ${published} now.` : "Their page shows the first design now."} The owner sees the new one the next time they open their link.
                </p>
                <div className="ed-publish__acts">
                  <Button size="s" wide onClick={() => void publish()}>
                    {saved > 0 ? `Publish version ${saved}` : "Publish"}
                  </Button>
                  <Button variant="quiet" size="s" onClick={() => setConfirmOpen(false)}>
                    Cancel
                  </Button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </header>

      <main className="ed-stage">
        <div className="ft-devices ed-devices" role="group" aria-label="Which screen to preview on" data-value={DEVICE_ORDER.indexOf(device)}>
          <span className="ft-devices__plate" aria-hidden="true" />
          {DEVICE_ORDER.map((d) => (
            <button key={d} type="button" aria-pressed={device === d} onClick={() => setDevice(d)}>
              <DeviceGlyph device={d} />
              {DEVICES[d].label}
            </button>
          ))}
        </div>
        <div className="ed-well" ref={well}>
          {device === "phone" ? (
            <Phone light="lit" scale={phoneScale} scroll label={`${name}, the page you are editing, on a phone`}>
              {iframe}
            </Phone>
          ) : (
            <div className="ed-screen" style={{ width: screenW } as CSSProperties}>
              <Screen device={device} light="lit" scroll label={`${name}, the page you are editing, on a ${device}`}>
                {iframe}
              </Screen>
            </div>
          )}
        </div>
      </main>

      <aside className="ed-inspector" aria-label="Edit the page">
        <section className="ed-group" aria-labelledby="ed-sections">
          <h2 className="ft-sign-s" id="ed-sections">
            Sections
          </h2>
          <ol className="ed-rows">
            {sections.map((s, i) => {
              const label = sectionName(s);
              const isSel = s.id === selId;
              const st = studio?.id === s.id ? studio : null;
              return (
                <li
                  key={s.id}
                  className="ed-row"
                  data-selected={isSel ? "" : undefined}
                  data-hidden={s.hidden ? "" : undefined}
                  onClick={(e) => {
                    if ((e.target as HTMLElement).closest("button, a, input, textarea, form")) return;
                    setSelId(s.id);
                  }}
                >
                  <div className="ed-row__head">
                    <button type="button" className="ed-row__name" aria-pressed={isSel} onClick={() => setSelId(isSel ? null : s.id)}>
                      <span className="ed-row__label">{label}</span>
                      {s.hidden ? <span className="ed-row__state">Hidden</span> : null}
                    </button>
                    <Button variant="quiet" size="s" onClick={() => push({ op: "move", sectionId: s.id, direction: "up" })} disabled={i === 0} aria-label={`Move ${label} up`}>
                      Up
                    </Button>
                    <Button variant="quiet" size="s" onClick={() => push({ op: "move", sectionId: s.id, direction: "down" })} disabled={i === sections.length - 1} aria-label={`Move ${label} down`}>
                      Down
                    </Button>
                  </div>
                  <div className="ed-row__acts">
                    <Button variant="quiet" size="s" onClick={() => push(s.hidden ? { op: "show", sectionId: s.id } : { op: "hide", sectionId: s.id })} aria-label={`${s.hidden ? "Show" : "Hide"} ${label}`}>
                      {s.hidden ? "Show" : "Hide"}
                    </Button>
                    <Button
                      variant="quiet"
                      size="s"
                      aria-expanded={Boolean(st)}
                      aria-controls={`ed-studio-${s.id}`}
                      onClick={() => setStudio(st ? (st.state === "running" ? st : null) : { id: s.id, text: "", state: "open" })}
                    >
                      Redo with Studio
                    </Button>
                  </div>
                  {st ? (
                    <form
                      className="ed-studio"
                      id={`ed-studio-${s.id}`}
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (st.text.trim() && st.state !== "running") sendStudio(s.id, st.text.trim());
                      }}
                      onKeyDown={(e) => e.key === "Escape" && st.state !== "running" && setStudio(null)}
                    >
                      <div className="ft-field">
                        <label htmlFor={`ed-studio-text-${s.id}`}>What should Studio change in {label}?</label>
                        <textarea
                          id={`ed-studio-text-${s.id}`}
                          rows={3}
                          maxLength={300}
                          autoFocus
                          value={st.text}
                          disabled={st.state === "running"}
                          placeholder="Put the phone number first and make the call button larger"
                          onChange={(e) => setStudio({ ...st, text: e.target.value, state: "open", msg: undefined })}
                        />
                      </div>
                      {st.state === "running" ? (
                        <p className="ed-studio__now ft-small" role="status">
                          Studio is rebuilding this section. This can take up to a minute.
                        </p>
                      ) : st.state === "refused" ? (
                        <p className="ed-fail ft-small" role="alert">
                          {st.msg}
                        </p>
                      ) : null}
                      <div className="ed-studio__acts">
                        <Button variant="plain" size="s" type="submit" pending={st.state === "running"} disabled={!st.text.trim()}>
                          Send
                        </Button>
                        {st.state !== "running" ? (
                          <Button variant="quiet" size="s" onClick={() => setStudio(null)}>
                            Cancel
                          </Button>
                        ) : null}
                      </div>
                    </form>
                  ) : null}
                </li>
              );
            })}
          </ol>
        </section>

        {selected ? (
          <SectionFields
            key={selected.id}
            section={selected}
            label={sectionName(selected)}
            sections={sections}
            view={view}
            slots={slots}
            images={images}
            onText={(key, value) => push({ op: "setText", key, value })}
            onImage={(key, to) => push({ op: "setImage", key, to })}
          />
        ) : null}

        {palettes.length ? (
          <section className="ed-group" aria-labelledby="ed-colours">
            <h2 className="ft-sign-s" id="ed-colours">
              Colours
            </h2>
            <ul className="ed-looks">
              {palettes.map(({ c, i }) => {
                const on = [c.gamut.field, c.gamut.surface, c.gamut.ink, c.gamut.accent].join() === palNowKey;
                return (
                  <li key={i}>
                    <button type="button" className="ed-look" aria-pressed={on} title={c.label} onClick={() => !on && push({ op: "setPalette", concept: i })}>
                      <span className="ed-swatches" aria-hidden="true">
                        {[c.gamut.field, c.gamut.surface, c.gamut.ink, c.gamut.accent].map((hex, j) => (
                          <i key={j} style={{ background: hex }} />
                        ))}
                      </span>
                      <span className="ed-look__name">{shortLabel(c.label)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null}

        {types.length ? (
          <section className="ed-group" aria-labelledby="ed-type">
            <h2 className="ft-sign-s" id="ed-type">
              Type
            </h2>
            <ul className="ed-looks">
              {types.map((t) => {
                const on = typeNow(t);
                return (
                  <li key={t.i}>
                    <button type="button" className="ed-look" aria-pressed={on} onClick={() => !on && push({ op: "setType", concept: t.i })}>
                      <span className="ed-look__name">
                        {t.display}
                        {t.body && t.body !== t.display ? <span className="ft-quiet"> with {t.body}</span> : null}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null}
      </aside>
    </div>
  );
}

// ---------------------------------------------------------------------------
// The selected section: its texts and photos
// ---------------------------------------------------------------------------

function SectionFields({
  section,
  label,
  sections,
  view,
  slots,
  images,
  onText,
  onImage,
}: {
  section: SectionDesc;
  label: string;
  sections: SectionDesc[];
  view: EditorState;
  slots: SlotData;
  images: EditorImage[];
  onText: (key: string, value: string) => void;
  onImage: (key: string, to: string) => void;
}) {
  const texts = textSlotsOf(section.html)
    .filter(({ key }) => !NOT_TEXT.test(key))
    .map(({ key, tag, tags }) => ({ key, tag, tags, value: view.texts[key] ?? slots[key] ?? "", original: slots[key] ?? "" }))
    .filter((t) => t.original || view.texts[t.key] !== undefined);
  const photos = imageSlotsOf(section.html).filter((key) => slots[key] || view.imageSwaps[key]);
  const elsewhere = (key: string) =>
    sections
      .filter((s) => s.id !== section.id && s.slots.includes(key))
      .map(sectionName)
      .join(" and ");

  return (
    <section className="ed-group" aria-labelledby="ed-selected">
      <h2 className="ft-sign-s" id="ed-selected">
        {label}
      </h2>
      {texts.length === 0 && photos.length === 0 ? <p className="ft-small ft-quiet">This section has no text or photos of the business to change. Redo it with Studio to change its layout.</p> : null}
      {texts.length ? (
        <div className="ed-fields">
          {texts.map((t) => {
            const id = `ed-text-${t.key}`;
            const also = elsewhere(t.key);
            const long = t.value.length > 44 || t.tag === "p";
            const changed = view.texts[t.key] !== undefined && view.texts[t.key] !== t.original;
            return (
              <div className="ft-field ed-field" key={t.key}>
                <label htmlFor={id}>{fieldLabel(t.key, t.tags, t.value)}</label>
                {long ? (
                  <textarea id={id} rows={Math.min(8, Math.max(2, Math.ceil(t.value.length / 34)))} value={t.value} onChange={(e) => onText(t.key, e.target.value)} />
                ) : (
                  <input id={id} type="text" value={t.value} onChange={(e) => onText(t.key, e.target.value)} />
                )}
                {also || changed ? (
                  <div className="ed-field__foot ft-small ft-quiet">
                    {also ? <span>Also shown in {also}</span> : <span />}
                    {changed ? (
                      <Button variant="quiet" size="s" onClick={() => onText(t.key, t.original)}>
                        Use their original
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : null}
      {photos.length ? (
        <div className="ed-photos">
          {photos.map((key, n) => {
            const now = view.imageSwaps[key] ?? key;
            const nowImg = images.find((im) => im.key === now);
            const name = photos.length > 1 ? `Photo ${n + 1}` : "Photo";
            return (
              <div className="ed-photo" key={key} role="group" aria-labelledby={`ed-photo-${key}`}>
                <p className="ed-photo__label ft-label" id={`ed-photo-${key}`}>
                  {name}
                </p>
                <div className="ed-thumbs">
                  {images.map((im) => (
                    <button key={im.key} type="button" className="ed-thumb" aria-pressed={im.key === now} aria-label={`${name}: ${im.alt}`} onClick={() => im.key !== now && onImage(key, im.key)}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={im.src} alt="" loading="lazy" referrerPolicy="no-referrer" />
                    </button>
                  ))}
                </div>
                {nowImg ? <p className="ft-small ft-quiet">{nowImg.alt}</p> : null}
              </div>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}
