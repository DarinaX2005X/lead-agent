// The gallery's records: the landing's showcase pitches (HERO_SLUG, then PROOF_SLUGS), each with its
// site as Chrome captured it and the redesign the studio built. Read live on every request, never cached,
// because the Google photo URLs inside the redesign data expire; one broken pitch drops only its own item.
//
// Built with Shelled (app.shelled.ai, project "Public Gallery Page At Work", signed-in session): Shelled
// wrote this loader from the data contract I gave it and typechecked it against typed stand-ins of these
// modules. Imported unchanged except for this header, line breaks and an unused PitchRow type import
// that lint rejects.
import "server-only";
import { HERO_SLUG, PROOF_SLUGS } from "@/components/landing/config";
import { getPitch, viewWidths } from "@/lib/pitch/store";
import { placeDetails } from "@/lib/pitch/place";
import { businessName, pageDataFor } from "@/lib/studio/data";
import { baseUrl } from "@/lib/pitch/run";
import { hostOf } from "@/lib/pitch/readings";
import { parseCouldBeSpec, type CouldBeSpec } from "@/lib/couldbe";
import { responsive, type CouldBeData } from "@/components/ui/CouldBe";
import type { Snag, CaptureState } from "@/components/ui/Capture";

export type WorkItem = {
  slug: string;
  name: string;
  host: string;
  kind: "site" | "no_site";
  finding: { title: string; fact: string } | null;
  snags: Snag[];
  today: CaptureState;
  todayWide: { tablet: string | null; desktop: string | null };
  couldBe: CouldBeData;
  spec: CouldBeSpec;
  devices: boolean;
};

const slugs = [HERO_SLUG, ...PROOF_SLUGS] as const;

async function loadOne(slug: string): Promise<WorkItem | null> {
  const row = await getPitch(slug).catch(() => null);
  if (!row || row.removed_at || row.couldbe_status !== "ready") return null;
  const spec = parseCouldBeSpec(row.couldbe);
  if (!spec) return null;
  const place = await placeDetails(row.place_id, 4000).catch(() => null);
  const name = businessName(row, place);
  const widths: number[] = await viewWidths(slug).catch(() => [] as number[]);
  const couldBe = await pageDataFor(row, place, null, baseUrl()).catch(() => null);
  if (!couldBe) return null;
  if (row.kind === "site" && row.status !== "ready") return null;
  const readings = row.readings ?? [];
  const readyCapture = row.kind === "site" && row.status === "ready";
  const host = hostOf(row.site_url);
  const snags = readings.map((reading, index) => ({ n: index + 1, title: reading.title, detail: `${reading.fact} ${reading.meaning}`, at: readyCapture ? (reading.at ?? null) : null }));
  const today: CaptureState = readyCapture
    ? { kind: "ready", src: `/p/${slug}/shot.jpg`, alt: `${host} on a phone today, as Chrome captured it` }
    : { kind: "none", title: "No website", reason: `Searching for ${name} on a phone finds only its Google listing.` };
  return {
    slug,
    name,
    host,
    kind: row.kind,
    finding: readings[0] ? { title: readings[0].title, fact: readings[0].fact } : null,
    snags,
    today,
    todayWide: { tablet: widths.includes(768) ? `/p/${slug}/shot.jpg?w=768` : null, desktop: widths.includes(1440) ? `/p/${slug}/shot.jpg?w=1440` : null },
    couldBe,
    spec,
    devices: responsive(spec),
  };
}

export async function loadWork(): Promise<WorkItem[]> {
  return (await Promise.all(slugs.map(loadOne))).filter((item): item is WorkItem => item !== null);
}
