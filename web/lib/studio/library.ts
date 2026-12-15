// The studio's design library, read at runtime from private storage (table studio_library): reference
// sheets the art director looks at, and the design knowledge each model step is given. Nothing of it
// lives in this repository; a private script fills the table. Kept in memory per instance for an hour.
import "server-only";
import { db } from "@/lib/db";

type Library = { sheets: { name: string; jpeg: string }[]; texts: Map<string, string> };

let cache: { at: number; value: Promise<Library> } | null = null;

async function load(): Promise<Library> {
  const rows = (await db()`select name, kind, bytes, body from studio_library where kind in ('sheet', 'knowledge') order by name`) as { name: string; kind: string; bytes: Buffer | Uint8Array | string | null; body: string | null }[];
  const bytesOf = (b: Buffer | Uint8Array | string | null) => (!b ? null : typeof b === "string" ? Buffer.from(b.replace(/^\\x/, ""), "hex") : Buffer.from(b));
  const sheets: Library["sheets"] = [];
  const texts = new Map<string, string>();
  for (const r of rows) {
    if (r.kind === "sheet") {
      const b = bytesOf(r.bytes);
      if (b) sheets.push({ name: r.name, jpeg: b.toString("base64") });
    } else if (r.body) {
      // links between the texts read as plain words
      texts.set(r.name, r.body.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1"));
    }
  }
  return { sheets, texts };
}

export function library(): Promise<Library> {
  if (!cache || Date.now() - cache.at > 3_600_000) {
    const value = load().catch(() => ({ sheets: [], texts: new Map<string, string>() }));
    cache = { at: Date.now(), value };
  }
  return cache.value;
}

// Parts of one knowledge text by their headings ("## Colour", "### Text over a picture"), or the whole
// text when no heading is named; capped in length.
export async function knowledge(name: string, headings: string[] = [], max = 14000): Promise<string> {
  const text = (await library()).texts.get(name);
  if (!text) return "";
  if (!headings.length) return text.slice(0, max);
  const parts: string[] = [];
  const lines = text.split(/\r?\n/);
  for (const h of headings) {
    const start = lines.findIndex((l) => /^#{2,3}\s/.test(l) && l.toLowerCase().includes(h.toLowerCase()));
    if (start < 0) continue;
    const level = (lines[start].match(/^#+/) ?? ["##"])[0].length;
    let end = lines.findIndex((l, i) => i > start && new RegExp(`^#{1,${level}}\\s`).test(l));
    if (end < 0) end = lines.length;
    parts.push(lines.slice(start, end).join("\n"));
  }
  return parts.join("\n\n").slice(0, max);
}

// The knowledge one studio step reads: the library's "recipe" names, per step, which texts and which
// of their parts; each part is capped so a step's prompt stays a sensible size.
export async function knowledgeFor(step: string, maxPart = 9000): Promise<string[]> {
  const recipe = (await library()).texts.get("recipe");
  if (!recipe) return [];
  let parts: [string, string[]?][] = [];
  try {
    parts = (JSON.parse(recipe) as Record<string, [string, string[]?][]>)[step] ?? [];
  } catch {
    return [];
  }
  return (await Promise.all(parts.map(([name, heads]) => knowledge(name, heads ?? [], maxPart)))).filter(Boolean);
}

export async function sheets(): Promise<{ name: string; jpeg: string }[]> {
  return (await library()).sheets;
}
