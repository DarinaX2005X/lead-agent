import type { PageTemplate, SlotData } from "@/lib/couldbe/html";

// The renderer measures .ft-cb__headline. Generated pages may put the wordmark in
// the header's h1 and the actual proposition in a following h2. Mark the first
// content heading, including when a long string is supplied by an inventory slot.
export function prepareOpening(tpl: PageTemplate, slots: SlotData): PageTemplate {
  const headerEnd = tpl.body.indexOf("</header>");
  const start = headerEnd < 0 ? 0 : headerEnd + "</header>".length;
  const candidates = [...tpl.body.slice(0, 12000).matchAll(/<h([12])\b([^>]*)>([\s\S]*?)<\/h\1>/gi)];
  const heading = candidates.find((m) => m.index! >= start && m[1] === "1") ??
    candidates.find((m) => m.index! >= start && m.index! - start < 2200) ?? candidates[0];
  if (!heading) return tpl;
  const title = heading[3].replace(/<[^>]+>/g, "").replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, id) => slots[id] ?? "").trim();
  const attrs = heading[2];
  const marker = "ft-cb__headline";
  const marked = attrs.includes(marker) ? attrs : /\sclass="/.test(attrs)
    ? attrs.replace(/\sclass="/, ' class="' + marker + ' ')
    : attrs + ' class="' + marker + '"';
  let body = tpl.body.slice(0, heading.index) + "<h" + heading[1] + marked +
    tpl.body.slice(heading.index! + 3 + attrs.length);
  // A repeated navigation shortcut can hide the actual start of the task
  // below the fold. Keep both links, but measure the one in the opening.
  if (start && !tpl.css.includes("[data-primary")) {
    const primary = /<a\s[^>]*\bdata-primary=""[^>]*>/g;
    const opening = body.slice(start, start + 4000).split("</section>", 1)[0];
    const action = opening.match(primary)?.[0]?.match(/\shref="([^"]+)"/)?.[1];
    if (action) {
      body = body.slice(0, start).replace(primary, (link) =>
        link.includes(' href="' + action + '"') ? link.replace(' data-primary=""', "") : link
      ) + body.slice(start);
    }
  }
  // Give a long headline room before measuring it. Never truncate copy
  // or insert a line break. The browser then measures the actual result.
  const key = "body.ft-cb .ft-cb__headline";
  let css = title.length < 64 || tpl.css.includes(key) ? tpl.css : tpl.css +
    "\n" + key + "{max-width:100%;text-wrap:balance;overflow-wrap:normal;word-break:normal;" +
    "font-size:clamp(30px,3.35vw,48px);line-height:1.08}\n";
  // Let a responsive width resize the height attribute too. Authored
  // sizing for a deliberate crop still wins over this default.
  if (/<img\b[^>]*\sheight=/.test(body) && !css.startsWith("img{height:auto}"))
    css = "img{height:auto}\n" + css;
  return { ...tpl, body, css };
}
