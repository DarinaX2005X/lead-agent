import { publicHomepage } from "@/lib/site/homepage";

export function auditRequest(value: string): string | null {
  const origin = publicHomepage(value);
  return origin ? "Audit " + origin : null;
}
