// Liveness and configuration check (no secrets): which integrations are configured.
import { connection } from "next/server";
import { env } from "@/lib/env";

export async function GET() {
  await connection(); // answer at request time, never prerendered
  return Response.json({
    ok: true,
    configured: {
      places: Boolean(env.googleMapsKey),
      asi: Boolean(env.asiKey),
      database: Boolean(env.databaseUrl),
      agentToken: Boolean(env.agentToken),
      luxor: Boolean(env.luxorKey && env.captureUrl && env.captureToken),
    },
    time: new Date().toISOString(),
  });
}
