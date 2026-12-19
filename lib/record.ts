/**
 * One street record, written three ways from the same data: the page (React), Markdown (/street/<id>.md)
 * and JSON-LD (in the page head). Keep all three reading from here so they never disagree.
 */
import { cityName, keyDef, LENSES, type Lenses } from "./taxonomy";
import type { Fact, Grade, Place, Result } from "./types";
import { proportionLines } from "./section";

/** The site's public address. Set SITE_URL in Vercel when the custom domain is connected. */
export const SITE_URL = (
  process.env.SITE_URL ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "https://street-atlas-v1-nov26.vercel.app")
).replace(/\/$/, "");

export const LICENSE = {
  name: "CC BY 4.0",
  url: "https://creativecommons.org/licenses/by/4.0/",
  attribution: "Source: Street Atlas",
  scope:
    "Street Atlas records are licensed CC BY 4.0, except fields marked as OpenStreetMap (ODbL) and photos, which keep their own licences.",
};

export const GRADE_HELP: Record<Grade, string> = {
  Measured: "From the project's own evaluation or a survey",
  "City data": "From an official city or state source",
  Observed: "Seen in a dated street-level image",
  Estimated: "Derived, for example from OpenStreetMap lanes or imagery",
  "Not found": "Not published in any source we found",
};

/** Words planners use for each layer, in the languages of the cities in the atlas. Used for matching searches. */
export const LAYER_TERMS: Record<string, string[]> = {
  school: ["school street", "rue aux écoles", "Schulstraße", "calle escolar", "entorno escolar", "strada scolastica", "rua da escola", "rehov beit sefer (רחוב בית ספר)"],
  calming: ["traffic calming", "apaisement de la circulation", "Verkehrsberuhigung", "pacificación del tráfico", "moderazione del traffico", "raised crossing", "speed hump", "kerb extension", "wombat crossing"],
  parklet: ["parklet", "street seats", "placette", "Parklet", "terraza en calzada", "parklet (dehors)"],
  superblock: ["superblock", "superilla", "supermanzana", "Kiezblock", "low traffic neighbourhood", "LTN", "modal filter", "îlot apaisé"],
  furniture: ["street furniture", "public benches", "mobilier urbain", "Stadtmöblierung", "mobiliario urbano", "arredo urbano"],
  curb: ["curb management", "kerbside", "loading zone", "aire de livraison", "Ladezone", "carga y descarga", "short-term parking"],
  placemaking: ["placemaking", "pedestrian plaza", "pocket plaza", "piazza aperta", "urbanisme tactique", "pedestrianisation", "Fußgängerzone"],
};

const FIELD_LABELS: Record<string, string> = {
  right_of_way_width: "Right-of-way width",
  curb_to_curb_width: "Curb-to-curb width",
  lanes: "Traffic lanes",
  lane_width: "Lane width",
  sidewalk_width: "Sidewalk width",
  parking_spaces: "Parking spaces",
  parking_spaces_removed: "Parking spaces removed",
  parking_area: "Parking area",
  public_space_area: "Public space",
  daily_traffic: "Daily traffic",
  speed_limit: "Speed limit",
  measured_speed: "Measured speed",
  street_type: "Street type",
  start_date: "Started",
  opened: "Opened",
  made_permanent: "Made permanent",
  build_time: "Build time",
  cost: "Cost",
  legal_instrument: "Legal basis",
  approval: "Approval",
  consultation: "Consultation",
  process: "Process",
  hours: "Hours",
  design: "Design",
  scale: "Scale",
  extent: "Extent",
  streets: "Streets",
  enforcement: "Enforcement",
  partner: "Partner",
};
export const fieldLabel = (f: string) => FIELD_LABELS[f] ?? f.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

/** Order facts so dimensions come first, then curb and traffic, then delivery and process. */
const FIELD_ORDER = Object.keys(FIELD_LABELS);
export const sortFacts = (facts: Fact[]) =>
  [...facts].sort((a, b) => (FIELD_ORDER.indexOf(a.field) + 1 || 99) - (FIELD_ORDER.indexOf(b.field) + 1 || 99));

const num = (s: string) => (s !== "" && !isNaN(Number(s.replace(/,/g, ""))) ? Number(s.replace(/,/g, "")) : null);
const fmt = (n: number, d = 0) => n.toLocaleString("en-US", { maximumFractionDigits: d });

/** A value with its unit, plus the imperial (or metric) equivalent where that helps. */
export function withUnits(value: string, unit: string): string {
  const n = num(value);
  if (n == null) return value;
  switch (unit) {
    case "m": return `${fmt(n, 1)} m (${fmt(n * 3.28084, 0)} ft)`;
    case "m²": return `${fmt(n)} m² (${fmt(n * 10.7639)} sq ft)`;
    case "km/h": return `${fmt(n)} km/h (${fmt(n * 0.621371)} mph)`;
    case "mph": return `${fmt(n)} mph (${fmt(n * 1.60934)} km/h)`;
    case "ft": return `${fmt(n)} ft (${fmt(n / 3.28084, 1)} m)`;
    case "USD/year": return `$${fmt(n)} a year`;
    case "vehicles/day": return `${fmt(n)} vehicles a day`;
    case "%": case "": case "text": case "year": case "date": case "month": return value;
    default: {
      // Keep the precision the source gave: 37.5 stays 37.5, 1071 becomes 1,071.
      const decimals = (value.split(".")[1] ?? "").length;
      return `${n.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })} ${unit}`;
    }
  }
}

/** "1,071 → 434" or the single value, with units. */
export function span(before: string, after: string, unit: string): string {
  if (before && after) return `${withUnits(before, unit)} → ${withUnits(after, unit)}`;
  return withUnits(after || before, unit);
}

export const resultLine = (r: Result) =>
  [span(r.before, r.after, r.unit), r.change].filter(Boolean).join(", ") || "Not stated";

export const verifiedDate = (p: Place) =>
  [...(p.results ?? []).map((r) => r.verified), ...(p.facts ?? []).map((f) => f.verified)].filter(Boolean).sort().at(-1) ?? "";

export const streetUrl = (p: Place) => `${SITE_URL}/street/${p.id}`;

/* ------------------------------------------------------------------ Markdown */

const esc = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");

export function toMarkdown(p: Place, lenses: Lenses = LENSES): string {
  const layer = keyDef("family", p.family, lenses).label;
  const status = keyDef("status", p.status, lenses).label;
  const evidence = keyDef("evidence", p.evidence, lenses).label;
  const lines: string[] = [];
  lines.push(`# ${p.place}, ${cityName(p.city)}`, "");
  if (p.hook) lines.push(p.hook, "");
  lines.push(
    `- City: ${p.city}, ${p.country}`,
    `- Layer: ${layer}`,
    `- Status: ${status}`,
    p.statusAsOf ? `- Status as of: ${p.statusAsOf}` : "",
    `- Evidence: ${evidence}`,
    `- Scope: ${p.scope}`,
    p.lat != null ? `- Location: ${p.lat}, ${p.lon}` : "- Location: no single pin",
    `- Also known as: ${(LAYER_TERMS[p.family] ?? []).join(", ")}`,
    `- Page: ${streetUrl(p)}`,
    verifiedDate(p) ? `- Last verified: ${verifiedDate(p)}` : "",
    "",
  );
  const proportions = proportionLines(p);
  if (proportions.length) lines.push("## Street proportions", "", ...proportions.map((l) => `- ${l}`), "");
  const results = p.results ?? [];
  lines.push("## Results", "");
  if (results.length) {
    lines.push("| Metric | Result | Period | Measured by | Grade | Source |", "| --- | --- | --- | --- | --- | --- |");
    for (const r of results)
      lines.push(`| ${esc(r.metric)} | ${esc(resultLine(r))} | ${esc(r.period)} | ${esc(r.measuredBy)} | ${r.grade} | ${r.source} |`);
    const notes = results.filter((r) => r.notes);
    if (notes.length) lines.push("", ...notes.map((r) => `- ${r.metric}: ${r.notes}`));
  } else lines.push("No sourced results in the atlas yet.");
  lines.push("");
  const facts = sortFacts(p.facts ?? []);
  if (facts.length) {
    lines.push("## Street facts", "", "| Fact | Value | Grade | Source |", "| --- | --- | --- | --- |");
    for (const f of facts)
      lines.push(`| ${fieldLabel(f.field)} | ${f.grade === "Not found" ? "Not found" : esc(span(f.before, f.after, f.unit))} | ${f.grade} | ${f.source || ""} |`);
    lines.push("");
  }
  lines.push("## Street record", "");
  for (const r of [...p.records].reverse()) lines.push(`- ${r.date}, ${r.type}: ${r.result} (${r.link})`);
  lines.push(
    "",
    "## Grades",
    "",
    ...(Object.entries(GRADE_HELP) as [Grade, string][]).map(([g, h]) => `- ${g}: ${h}`),
    "",
    "## Licence",
    "",
    `${LICENSE.scope} ${LICENSE.url}. Attribution: "${LICENSE.attribution}" with a link to ${streetUrl(p)}.`,
    "",
  );
  return lines.filter((l, i, a) => !(l === "" && a[i - 1] === "")).join("\n");
}

/* ------------------------------------------------------------------ JSON-LD */

export function toJsonLd(p: Place, lenses: Lenses = LENSES) {
  const layer = keyDef("family", p.family, lenses).label;
  const prop = (name: string, value: string, extra: Record<string, unknown> = {}) => ({ "@type": "PropertyValue", name, value, ...extra });
  const results = (p.results ?? []).map((r) =>
    prop(r.metric, resultLine(r), {
      unitText: r.unit || undefined,
      description: [r.period, r.method, r.measuredBy && `measured by ${r.measuredBy}`, `grade: ${r.grade}`, r.notes].filter(Boolean).join("; "),
      url: r.source || undefined,
    }),
  );
  const facts = sortFacts(p.facts ?? []).map((f) =>
    prop(fieldLabel(f.field), f.grade === "Not found" ? "Not found" : span(f.before, f.after, f.unit), {
      unitText: f.unit && !["text", "date", "year", "month"].includes(f.unit) ? f.unit : undefined,
      description: [`grade: ${f.grade}`, f.notes].filter(Boolean).join("; "),
      url: f.source || undefined,
    }),
  );
  const sources = [...new Set([...p.records.map((r) => r.link), ...(p.results ?? []).map((r) => r.source)].filter(Boolean))];
  return {
    "@context": "https://schema.org",
    "@type": "Place",
    "@id": streetUrl(p),
    url: streetUrl(p),
    name: `${p.place}, ${cityName(p.city)}`,
    description: p.hook ?? p.records.at(-1)?.result,
    alternateName: LAYER_TERMS[p.family],
    keywords: [layer, ...(LAYER_TERMS[p.family] ?? [])].join(", "),
    address: { "@type": "PostalAddress", addressLocality: p.city, addressCountry: p.country },
    ...(p.lat != null ? { geo: { "@type": "GeoCoordinates", latitude: p.lat, longitude: p.lon } } : {}),
    ...(p.photo ? { image: { "@type": "ImageObject", contentUrl: p.photo.url, creditText: p.photo.credit } } : {}),
    additionalProperty: [
      prop("Layer", layer),
      prop("Status", keyDef("status", p.status, lenses).label, p.statusAsOf ? { description: `as of ${p.statusAsOf}` } : {}),
      prop("Evidence", keyDef("evidence", p.evidence, lenses).label),
      ...proportionLines(p).map((l) => {
        const i = l.indexOf(": ");
        return prop(`Street proportions, ${l.slice(0, i)}`, l.slice(i + 2));
      }),
      ...results,
      ...facts,
    ],
    citation: sources,
    subjectOf: { "@type": "CreativeWork", encodingFormat: "text/markdown", url: `${streetUrl(p)}.md` },
    isPartOf: { "@type": "Dataset", name: "Street Atlas", url: SITE_URL, license: LICENSE.url },
    license: LICENSE.url,
    ...(verifiedDate(p) ? { dateModified: verifiedDate(p) } : {}),
  };
}
