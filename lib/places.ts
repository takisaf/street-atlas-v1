import "server-only";
import seed from "@/data/seed.json";
import { readRows, readCategories, sheetConfigured, type Row } from "./google";
import { LENSES, type Lens, type Lenses } from "./taxonomy";
import type { Place } from "./types";

/**
 * The photo rule: on the live site a place appears only when it is approved AND has a photo.
 * Locally, on preview deployments, and before the Sheet is connected, everything shows with a "photo pending" placeholder.
 */
export const isLive = () => process.env.VERCEL_ENV === "production";

function fromRows(rows: Row[]): Place[] {
  const byId = new Map<string, Row[]>();
  for (const r of rows) byId.set(r.id, [...(byId.get(r.id) ?? []), r]);
  return [...byId.values()].map((group) => {
    const first = group[0];
    const withPhoto = group.find((r) => r.photo_url);
    const num = (s: string) => (s === "" || isNaN(Number(s)) ? null : Number(s));
    return {
      id: first.id,
      place: first.street,
      city: first.city,
      country: first.country,
      lat: num(first.lat),
      lon: num(first.lon),
      scope: first.scope,
      family: first.layer,
      status: first.status,
      evidence: first.evidence,
      review: group.some((r) => r.review === "approved") ? "approved" : first.review,
      hook: group.map((r) => (r.hook ?? "").trim()).find(Boolean) || undefined,
      records: group
        .filter((r) => r.review !== "rejected")
        .map((r) => ({ date: r.date_found, type: r.type, serves: r.serves, result: r.result, link: r.source_url }))
        .sort((a, b) => a.date.localeCompare(b.date)),
      photo: withPhoto ? { url: withPhoto.photo_url, credit: withPhoto.photo_credit, source: withPhoto.source_url } : undefined,
    } as Place & { review: string };
  });
}

export async function getPlaces(): Promise<Place[]> {
  let places: (Place & { review?: string })[];
  if (sheetConfigured()) {
    places = fromRows(await readRows());
  } else {
    places = seed as Place[];
  }
  // The photo rule needs the register. With only the built-in starter data (no Sheet connected yet),
  // everything shows with "photo pending" so a first deploy is not an empty map.
  if (isLive() && sheetConfigured()) {
    places = places.filter((p) => (p.review ?? "approved") === "approved" && p.photo);
  } else {
    places = places.filter((p) => p.review !== "rejected");
  }
  return places.sort((a, b) => a.city.localeCompare(b.city) || a.place.localeCompare(b.place));
}

export async function getPlace(id: string) {
  return (await getPlaces()).find((p) => p.id === id);
}

const GROUP_TO_LENS: Record<string, Lens> = { layer: "family", evidence: "evidence", status: "status" };

/** Category names and colours: the Sheet's "Your name" wins, then "Current name", then the code defaults. */
export async function getLenses(): Promise<Lenses> {
  const lenses: Lenses = JSON.parse(JSON.stringify(LENSES));
  if (!sheetConfigured()) return lenses;
  try {
    for (const c of await readCategories()) {
      const lens = GROUP_TO_LENS[c.group];
      if (lens) lenses[lens].keys[c.key] = { label: c.name, color: c.color, hollow: c.hollow };
    }
  } catch {
    /* keep defaults if the tab is missing */
  }
  return lenses;
}
