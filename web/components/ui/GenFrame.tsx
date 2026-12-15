"use client";
// A studio-built page with its first screen shown at once: the picture the studio's Chrome took of the
// published page stands in its place while the live page and its photos load, then gives way to it.
// The live frame is mounted after hydration so its load is always seen; the picture never takes clicks.
import { useEffect, useState, useSyncExternalStore } from "react";

const noop = () => () => {};

export function GenFrame({ title, srcDoc, sandbox, width, height, scrolling, poster }: { title: string; srcDoc: string; sandbox: string; width: number; height: number; scrolling?: "no"; poster: string }) {
  // false on the server and while hydrating, true after: the live frame is created only then
  const mounted = useSyncExternalStore(noop, () => true, () => false);
  const [loaded, setLoaded] = useState(false);
  const [posterOk, setPosterOk] = useState(true);
  useEffect(() => {
    // a frame that never reports its load still takes over after a while
    const t = setTimeout(() => setLoaded(true), 9000);
    return () => clearTimeout(t);
  }, []);
  return (
    <>
      {mounted ? <iframe className="ft-cb__genframe" title={title} srcDoc={srcDoc} sandbox={sandbox} referrerPolicy="no-referrer" style={{ height, width }} scrolling={scrolling} onLoad={() => setLoaded(true)} /> : <div className="ft-cb__genframe" style={{ height, width }} aria-hidden="true" />}
      {posterOk ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img className="ft-cb__poster" src={poster} alt="" aria-hidden="true" fetchPriority="high" decoding="async" data-gone={loaded ? "" : undefined} onError={() => setPosterOk(false)} style={{ width }} />
      ) : null}
    </>
  );
}
