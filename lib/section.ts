/**
 * Street proportions: how a street's width (or area) is shared out, before and after the project.
 * Data comes from the Sheet tab "Section" (see README). The page, the Markdown and the JSON-LD all read from here.
 */
import { withUnits } from "./record";
import type { Grade, Place, SectionRow } from "./types";

/** Who a band is for. Groups set the colour and the "space for people" share. */
export type Group = "people" | "shared" | "green" | "bike" | "transit" | "car" | "other";

export const GROUPS: Record<Group, { label: string; color: string; forPeople: boolean }> = {
  people: { label: "Walking and staying", color: "#2f9e44", forPeople: true },
  shared: { label: "Shared, people first", color: "#94d3a2", forPeople: true },
  green: { label: "Planting", color: "#1b6b33", forPeople: true },
  bike: { label: "Cycling", color: "#2b7de9", forPeople: true },
  transit: { label: "Bus or tram", color: "#d9480f", forPeople: false },
  car: { label: "Cars: traffic, parking, loading", color: "#868e96", forPeople: false },
  other: { label: "Other", color: "#ced4da", forPeople: false },
};

/** Band types the Sheet can use in the "band" column, with their group and default name. */
export const BANDS: Record<string, { group: Group; label: string }> = {
  sidewalk: { group: "people", label: "Sidewalk" },
  plaza: { group: "people", label: "Pedestrian space" },
  waiting: { group: "people", label: "Waiting area" },
  seating: { group: "people", label: "Seating" },
  shared: { group: "shared", label: "Shared surface" },
  green: { group: "green", label: "Planting" },
  bike: { group: "bike", label: "Bike lane" },
  transit: { group: "transit", label: "Bus or tram lane" },
  traffic: { group: "car", label: "Traffic lane" },
  roadway: { group: "car", label: "Roadway" },
  parking: { group: "car", label: "Parking" },
  loading: { group: "car", label: "Loading" },
  car: { group: "car", label: "Car space" },
  median: { group: "other", label: "Median" },
};

/** Names for key figures (stage "key"). Anything else shows its own label. */
const KEY_LABELS: Record<string, string> = {
  length: "Length",
  area: "Street area",
  people_area: "Space given to people",
  green_share: "Planted share",
  lanes: "Traffic lanes",
  speed_limit: "Speed limit",
  blocks: "Blocks",
};

export const bandOf = (band: string) => BANDS[band] ?? { group: "other" as Group, label: band.replace(/_/g, " ") };
export const bandLabel = (r: SectionRow) => r.label || bandOf(r.band).label;
export const keyLabel = (r: SectionRow) => r.label || KEY_LABELS[r.band] || r.band.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

const num = (s: string) => {
  const n = Number(String(s).replace(/,/g, ""));
  return s !== "" && Number.isFinite(n) ? n : null;
};

export type Strip = {
  stage: "before" | "after";
  /** m for a cross-section in metres, m² for a split of street area */
  unit: string;
  total: number;
  bands: { row: SectionRow; value: number; group: Group; label: string }[];
  /** Share of the total for walking, cycling, planting and shared space, 0 to 1 */
  peopleShare: number;
};

function strip(rows: SectionRow[], stage: "before" | "after"): Strip | null {
  const bands = rows
    .filter((r) => r.stage === stage)
    .sort((a, b) => a.order - b.order)
    .map((row) => ({ row, value: num(row.value), group: bandOf(row.band).group, label: bandLabel(row) }))
    .filter((b): b is Strip["bands"][number] => b.value != null && b.value > 0);
  if (!bands.length) return null;
  const total = bands.reduce((s, b) => s + b.value, 0);
  const people = bands.filter((b) => GROUPS[b.group].forPeople).reduce((s, b) => s + b.value, 0);
  return { stage, unit: bands[0].row.unit || "m", total, bands, peopleShare: people / total };
}

export type Proportions = {
  before: Strip | null;
  after: Strip | null;
  /** The scale both strips share: metres across for a cross-section, 100% for an area split */
  scale: number;
  isArea: boolean;
  keys: SectionRow[];
  rows: SectionRow[];
  groups: Group[];
  unchecked: number;
};

/** Everything the page needs to draw the proportions block, or null when the street has no Section rows. */
export function proportions(p: Place): Proportions | null {
  const rows = p.section ?? [];
  if (!rows.length) return null;
  const before = strip(rows, "before");
  const after = strip(rows, "after");
  const isArea = (after ?? before)?.unit === "m²";
  const scale = isArea ? 1 : Math.max(before?.total ?? 0, after?.total ?? 0);
  const keys = rows.filter((r) => r.stage === "key").sort((a, b) => a.order - b.order);
  const groups = [...new Set([...(before?.bands ?? []), ...(after?.bands ?? [])].map((b) => b.group))].sort(
    (a, b) => Object.keys(GROUPS).indexOf(a) - Object.keys(GROUPS).indexOf(b),
  );
  if (!before && !after && !keys.length) return null;
  return { before, after, scale, isArea, keys, rows, groups, unchecked: rows.filter((r) => !r.checked).length };
}

export const pct = (x: number) => `${Math.round(x * 100)}%`;

/** A band's value as shown inside the strip: "5 m" or "38%" */
export const bandValue = (v: number, s: Strip) => (s.unit === "m²" ? pct(v / s.total) : `${Number(v.toFixed(1))} m`);

/** "20 m (66 ft)" or "11,930 m²" */
export const stripTotal = (s: Strip) =>
  s.unit === "m²" ? `${Math.round(s.total).toLocaleString("en-US")} m²` : withUnits(String(Number(s.total.toFixed(1))), s.unit);

/** A key figure: "2.8 km", or "1% → 12%" when the row has a before value */
export function keyValue(r: SectionRow): string {
  const one = (v: string) => (r.unit === "%" && num(v) != null ? `${v}%` : withUnits(v, r.unit));
  return r.before ? `${one(r.before)} → ${one(r.value)}` : one(r.value);
}

/** The headline numbers above the drawing: width, the people share, then the key figures from the Sheet. */
export function headline(pr: Proportions): { label: string; value: string; grade?: Grade; checked: boolean }[] {
  const out: { label: string; value: string; grade?: Grade; checked: boolean }[] = [];
  const main = pr.after ?? pr.before;
  const allChecked = (s: Strip | null) => !s || s.bands.every((b) => b.row.checked);
  if (main && !pr.isArea) out.push({ label: "Street width", value: stripTotal(main), checked: allChecked(main) });
  if (pr.before && pr.after)
    out.push({
      label: "Space where people come first",
      value: `${pct(pr.before.peopleShare)} → ${pct(pr.after.peopleShare)}`,
      checked: allChecked(pr.before) && allChecked(pr.after),
    });
  else if (main) out.push({ label: "Space where people come first", value: pct(main.peopleShare), checked: allChecked(main) });
  for (const k of pr.keys) out.push({ label: keyLabel(k), value: keyValue(k), grade: k.grade, checked: k.checked });
  return out;
}

/** Sources behind the block, each once, with the grades used. */
export function sectionSources(pr: Proportions) {
  const by = new Map<string, Set<Grade>>();
  for (const r of pr.rows) if (r.source) by.set(r.source, (by.get(r.source) ?? new Set()).add(r.grade));
  return [...by.entries()].map(([url, grades]) => ({ url, grades: [...grades] }));
}

/** Plain-text lines for the Markdown and JSON-LD versions. */
export function proportionLines(p: Place): string[] {
  const pr = proportions(p);
  if (!pr) return [];
  const line = (s: Strip) =>
    `${s.stage === "before" ? "Before" : "After"} (${stripTotal(s)}): ` +
    s.bands.map((b) => `${b.label} ${s.unit === "m²" ? `${b.value.toLocaleString("en-US")} m² (${bandValue(b.value, s)})` : bandValue(b.value, s)}`).join(", ");
  return [
    ...[pr.before, pr.after].filter((s): s is Strip => !!s).map(line),
    ...headline(pr).map((h) => `${h.label}: ${h.value}`),
  ];
}
