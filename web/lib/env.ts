// Server-only configuration. Missing optional values disable only the feature that needs them.
import "server-only";

function read(name: string): string | undefined {
  const v = process.env[name];
  return v && v.trim() ? v.trim() : undefined;
}

export const env = {
  googleMapsKey: read("GOOGLE_MAPS_API_KEY"),
  asiKey: read("ASI_ONE_API_KEY"),
  asiModel: read("ASI_ONE_MODEL") ?? "asi1-mini",
  agentToken: read("AGENT_API_TOKEN"),
  databaseUrl: read("DATABASE_URL"),
  luxorKey: read("LUXOR_API_KEY"),
  luxorSessionId: read("LUXOR_SESSION_ID"),
  luxorSnapshotId: read("LUXOR_SNAPSHOT_ID"),
  captureUrl: read("CAPTURE_URL"),
  captureToken: read("CAPTURE_TOKEN"),
  // Cost guards for Google Places: total Text Search calls per UTC day, and per ASI:One user per day.
  placesDailyCap: Number(read("PLACES_DAILY_CAP") ?? 200),
  placesDailyCapPerSender: Number(read("PLACES_DAILY_CAP_PER_SENDER") ?? 25),
  publicBaseUrl: read("PUBLIC_BASE_URL") ?? "https://lead-agent.vercel.app",
};
