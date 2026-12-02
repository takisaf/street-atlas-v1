/**
 * Policy context for pilot cities: the rules that cover a street.
 * Files live in public/policy/<city>.json and are built by scripts/policy/build.py.
 * Policy never draws on the map; it shows on street pages and in cluster popups.
 */
import { contains } from "./fabric";

export type PolicyType = "speed" | "scheme";

export const POLICY_TYPES: Record<PolicyType, string> = {
  speed: "Speed limits and slow zones",
  scheme: "Neighbourhood schemes",
};

export type PolicyProps = {
  type: PolicyType;
  /** Short tag shown to readers, e.g. "20 mph", "Neighborhood Slow Zone", "Kiezblock" */
  label: string;
  /** One line on what the rule does, optional */
  detail?: string;
  /** "in force", "trial", "planned" */
  status?: string;
  source: string;
  source_url: string;
};

export type PolicyFile = {
  city: string;
  updated: string;
  features: { properties: PolicyProps; geometry: { type: string; coordinates: any } }[];
  /** Per cluster id: the rules covering most of that cluster, worked out at build time */
  clusters: Record<string, { label: string; type: PolicyType; share: number }[]>;
};

/** Per-city cluster summaries, read by the map's cluster popups (the full files are server-only). */
export const POLICY_CLUSTER_FILES: Record<string, string> = {
  berlin: "/policy/berlin.clusters.json",
  "new-york": "/policy/new-york.clusters.json",
};

/** How close a street must be to a policy line (a street segment with a speed limit) to count as on it. */
const LINE_REACH_M = 25;

const metres = (lat: number) => ({ x: 111320 * Math.cos((lat * Math.PI) / 180), y: 110540 });
function nearLine(lon: number, lat: number, line: number[][]) {
  const k = metres(lat);
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1], [bx, by] = line[i];
    const px = (lon - ax) * k.x, py = (lat - ay) * k.y, dx = (bx - ax) * k.x, dy = (by - ay) * k.y;
    const t = Math.max(0, Math.min(1, (px * dx + py * dy) / (dx * dx + dy * dy || 1)));
    if (Math.hypot(px - t * dx, py - t * dy) <= LINE_REACH_M) return true;
  }
  return false;
}

/** True when the rule's area or line covers [lon, lat]. */
export function covers(geom: { type: string; coordinates: any }, lon: number, lat: number) {
  if (geom.type === "Polygon" || geom.type === "MultiPolygon") return contains(geom, lon, lat);
  if (geom.type === "LineString") return nearLine(lon, lat, geom.coordinates);
  if (geom.type === "MultiLineString") return geom.coordinates.some((l: number[][]) => nearLine(lon, lat, l));
  return false;
}

/** The rules covering a point, one per label, speed first. */
export function rulesAt(file: PolicyFile, lon: number, lat: number): PolicyProps[] {
  const seen = new Map<string, PolicyProps>();
  for (const f of file.features) if (!seen.has(f.properties.label) && covers(f.geometry, lon, lat)) seen.set(f.properties.label, f.properties);
  return [...seen.values()].sort((a, b) => (a.type === b.type ? 0 : a.type === "speed" ? -1 : 1));
}
