/**
 * Urban fabric: edges (barriers), clusters and crossings for pilot cities.
 * Files live in public/fabric/<key>.json and are built by scripts/fabric/.
 */

export type FabricCity = {
  key: string;
  name: string;
  file: string;
  /** [[west, south], [east, north]] */
  bounds: [[number, number], [number, number]];
  source: string;
};

export const FABRIC_CITIES: FabricCity[] = [
  {
    key: "berlin",
    name: "Berlin",
    file: "/fabric/berlin.json",
    bounds: [[13.088, 52.338], [13.761, 52.675]],
    source: "Rail, water and open land: BBBike data (GPL-2). Motorways: Mapbox Streets.",
  },
];

/** Zoom at which the fabric appears. Below it the globe stays clean. */
export const FABRIC_MIN_ZOOM = 8.5;

/**
 * What the background fabric draws. There is no on-screen switch: the fabric is
 * quiet context under the street pins, not something to browse.
 * - edges: rail, canals, rivers and motorways that split the city (formerly "barriers")
 * - clusters: the areas those edges cut the city into
 * - stops: rail, metro, light rail and tram stops (no buses). Not part of edges. Off for now.
 */
export const FABRIC_SHOW = { edges: true, clusters: true, stops: false } as const;

export const cityAt = (lon: number, lat: number) =>
  FABRIC_CITIES.find(({ bounds: [[w, s], [e, n]] }) => lon >= w && lon <= e && lat >= s && lat <= n);

type Ring = number[][];
const inRing = (x: number, y: number, ring: Ring) => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};
const inPolygon = (x: number, y: number, rings: Ring[]) => inRing(x, y, rings[0]) && !rings.slice(1).some((h) => inRing(x, y, h));

/** True when [lon, lat] falls inside a GeoJSON Polygon or MultiPolygon geometry. */
export function contains(geom: { type: string; coordinates: any }, lon: number, lat: number) {
  if (geom.type === "Polygon") return inPolygon(lon, lat, geom.coordinates);
  if (geom.type === "MultiPolygon") return geom.coordinates.some((p: Ring[]) => inPolygon(lon, lat, p));
  return false;
}
