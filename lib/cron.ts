import type { NextRequest } from "next/server";

/** Vercel cron sends `Authorization: Bearer $CRON_SECRET`. The Sheet button sends ?key=... instead. */
export function authorized(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  return req.headers.get("authorization") === `Bearer ${secret}` || req.nextUrl.searchParams.get("key") === secret;
}

export const firstPerId = <T extends { id: string }>(rows: T[]) => {
  const seen = new Map<string, T[]>();
  for (const r of rows) seen.set(r.id, [...(seen.get(r.id) ?? []), r]);
  return seen;
};
