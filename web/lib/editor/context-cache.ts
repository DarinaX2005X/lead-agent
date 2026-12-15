// The editor's context cache, kept apart from the data it caches so it can be tested without a database.
// Access is decided on every request from a fresh read of the pitch row (cheap: one indexed select), so a
// pitch that is removed or stops being ready stops being editable at once, even on a warm instance.
// Only the expensive parts (the Google listing, the studio run, the slot data) are reused, and only while
// the row is unchanged: the key includes the row's version (updated_at), so a republished page is reread.
export type ContextLoader<C> = {
  load: (slug: string, opts?: { fresh?: boolean }) => Promise<C | null>;
  forget: (slug: string) => void;
};

export function makeContextLoader<P, C>(deps: {
  read: (slug: string) => Promise<P | null>; // the pitch row, every time
  open: (p: P) => boolean; // may this pitch be edited right now
  version: (p: P) => string; // changes whenever the row changes
  build: (slug: string, p: P) => Promise<C | null>; // the expensive part
  ttlMs?: number;
  max?: number;
  now?: () => number;
}): ContextLoader<C> {
  const ttl = deps.ttlMs ?? 10 * 60_000;
  const max = deps.max ?? 200;
  const now = deps.now ?? Date.now;
  const memo = new Map<string, { at: number; version: string; ctx: Promise<C | null> }>();
  return {
    async load(slug, opts = {}) {
      const p = await deps.read(slug).catch(() => null);
      if (!p || !deps.open(p)) {
        memo.delete(slug);
        return null;
      }
      const version = deps.version(p);
      const hit = memo.get(slug);
      if (!opts.fresh && hit && hit.version === version && now() - hit.at < ttl) return hit.ctx;
      const ctx = deps.build(slug, p).catch(() => null);
      memo.set(slug, { at: now(), version, ctx });
      ctx.then((c) => {
        if (!c && memo.get(slug)?.ctx === ctx) memo.delete(slug);
      });
      if (memo.size > max) memo.delete(memo.keys().next().value as string);
      return ctx;
    },
    forget(slug) {
      memo.delete(slug);
    },
  };
}
