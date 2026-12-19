import "server-only";
import { cache } from "react";
import seed from "@/data/seed.json";
import { readRows, readCategories, readTab, sheetConfigured, type Row } from "./google";
import { LENSES, normalizeStatus, SITE_STATUSES, type Lens, type Lenses } from "./taxonomy";
import type { Fact, Grade, Place, Result, SectionRow } from "./types";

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
      status: normalizeStatus(first.status),
      statusAsOf: group.map((r) => r.status_checked || r.date_found).filter(Boolean).sort().at(-1),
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

const GRADES: Grade[] = ["Measured", "City data", "Observed", "Estimated", "Not found"];
const grade = (s: string): Grade => GRADES.find((g) => g.toLowerCase() === s.trim().toLowerCase()) ?? "Not found";

function attach(places: Place[], evidence: Record<string, string>[], spec: Record<string, string>[], section: Record<string, string>[]) {
  const results = new Map<string, Result[]>();
  for (const r of evidence) {
    if (!r.metric) continue;
    results.set(r.id, [...(results.get(r.id) ?? []), {
      metric: r.metric, unit: r.unit, before: r.before, after: r.after, change: r.change, period: r.period,
      method: r.method, measuredBy: r.measured_by, grade: grade(r.grade), source: r.source_url, verified: r.verified_date, notes: r.notes,
    }]);
  }
  const facts = new Map<string, Fact[]>();
  for (const r of spec) {
    if (!r.field) continue;
    facts.set(r.id, [...(facts.get(r.id) ?? []), {
      field: r.field, before: r.before, after: r.after, unit: r.unit, grade: grade(r.grade), source: r.source_url, verified: r.verified_date, notes: r.notes,
    }]);
  }
  // Section rows: the live site shows only figures marked checked; previews show all, marked as not yet checked.
  const sections = new Map<string, SectionRow[]>();
  for (const r of section) {
    const stage = (r.stage ?? "").toLowerCase();
    if (!r.band || !["before", "after", "key"].includes(stage)) continue;
    const checked = ["yes", "y", "true", "checked", "✓"].includes((r.checked ?? "").toLowerCase());
    if (isLive() && !checked) continue;
    sections.set(r.id, [...(sections.get(r.id) ?? []), {
      stage, order: Number(r.order) || 0, band: r.band.toLowerCase(), label: r.label ?? "", before: r.before ?? "", value: r.value ?? "",
      unit: r.unit ?? "", grade: grade(r.grade ?? ""), source: r.source_url ?? "", verified: r.verified_date ?? "", notes: r.notes ?? "", checked,
    }]);
  }
  for (const p of places) {
    p.results = results.get(p.id) ?? [];
    p.facts = facts.get(p.id) ?? [];
    p.section = sections.get(p.id) ?? [];
  }
}

type Snapshot = {
  rows: Row[];
  evidence: Record<string, string>[];
  spec: Record<string, string>[];
  section: Record<string, string>[];
  categories: Awaited<ReturnType<typeof readCategories>> | null;
};

/**
 * One read of the Sheet, shared by every page in this process for a short while.
 * `next build` renders every street, city and layer page, and each of them used to read the Sheet
 * on its own (four requests a page). That went past Google's limit of 60 read requests a minute
 * and failed production builds. Now a build reads the Sheet a handful of times in total.
 * A failed read is not kept, so the next page tries again.
 */
const SHEET_TTL_MS = 30_000;
let snapshot: { at: number; data: Promise<Snapshot> } | null = null;

function readSheet(): Promise<Snapshot> {
  if (snapshot && Date.now() - snapshot.at <= SHEET_TTL_MS) return snapshot.data;
  const data = Promise.all([
    readRows(),
    readTab("Evidence"),
    readTab("Spec"),
    readTab("Section").catch(() => []), // street proportions; the page simply leaves the block out without it
    readCategories().catch(() => null), // keep the default names and colours if the tab is missing
  ]).then(([rows, evidence, spec, section, categories]) => ({ rows, evidence, spec, section, categories }));
  const entry = { at: Date.now(), data };
  snapshot = entry;
  data.catch(() => {
    if (snapshot === entry) snapshot = null;
  });
  return data;
}

/** Call after writing to the Sheet, so the pages it refreshes read the new values. */
export function clearSheetCache() {
  snapshot = null;
}

/** Cached per request: the page, its metadata and its JSON-LD all read the Sheet once. */
export const getPlaces = cache(async (): Promise<Place[]> => {
  let places: (Place & { review?: string })[];
  if (sheetConfigured()) {
    const { rows, evidence, spec, section } = await readSheet();
    places = fromRows(rows);
    attach(places, evidence, spec, section);
  } else {
    places = (seed as Place[]).map((p) => ({ ...p, status: normalizeStatus(p.status) }));
  }
  // The photo rule needs the register. With only the built-in starter data (no Sheet connected yet),
  // everything shows with "photo pending" so a first deploy is not an empty map.
  if (isLive() && sheetConfigured()) {
    places = places.filter((p) => (p.review ?? "approved") === "approved" && p.photo);
  } else {
    places = places.filter((p) => p.review !== "rejected");
  }
  // Removed streets stay in the register but are not shown anywhere on the site.
  places = places.filter((p) => p.status !== "removed");
  return places.sort((a, b) => a.city.localeCompare(b.city) || a.place.localeCompare(b.place));
});

export async function getPlace(id: string) {
  return (await getPlaces()).find((p) => p.id === id);
}

const GROUP_TO_LENS: Record<string, Lens> = { layer: "family", evidence: "evidence", status: "status" };

/** Category names, colours and definitions: the Sheet's "Your name" wins, then "Current name", then the code defaults. */
export async function getLenses(): Promise<Lenses> {
  const lenses: Lenses = JSON.parse(JSON.stringify(LENSES));
  if (!sheetConfigured()) return lenses;
  try {
    for (const c of (await readSheet()).categories ?? []) {
      const lens = GROUP_TO_LENS[c.group];
      if (lens) lenses[lens].keys[c.key] = { label: c.name, color: c.color, hollow: c.hollow, about: c.about || lenses[lens].keys[c.key]?.about };
    }
  } catch {
    /* keep defaults if the Sheet can't be read */
  }
  // Only the stages shown on the site; old status rows in the Categories tab are dropped.
  for (const k of Object.keys(lenses.status.keys)) if (!SITE_STATUSES.includes(k)) delete lenses.status.keys[k];
  return lenses;
}
