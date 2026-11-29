import "server-only";
import berlin from "@/public/fabric/berlin.json";
import { contains, FABRIC_CITIES } from "./fabric";
import type { Place } from "./types";

type Fabric = { features: { properties: Record<string, any>; geometry: { type: string; coordinates: any } }[] };
const DATA: Record<string, Fabric> = { berlin: berlin as unknown as Fabric };

export type ClusterInfo = { city: string; cid: string; name: string; area_km2: number; neighbours: Place[] };

/** The cluster a street sits in, and the other atlas streets in the same cluster. */
export function clusterFor(p: Place, all: Place[]): ClusterInfo | null {
  if (p.lat == null || p.lon == null) return null;
  for (const city of FABRIC_CITIES) {
    const data = DATA[city.key];
    if (!data) continue;
    const hit = data.features.find((f) => f.properties.kind === "cluster" && contains(f.geometry, p.lon!, p.lat!));
    if (!hit) continue;
    const neighbours = all.filter((q) => q.id !== p.id && q.lat != null && q.lon != null && contains(hit.geometry, q.lon, q.lat));
    return { city: city.name, cid: hit.properties.cid, name: hit.properties.name, area_km2: hit.properties.area_km2, neighbours };
  }
  return null;
}
