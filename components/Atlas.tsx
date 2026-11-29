"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { Map as MapboxMap, GeoJSONSource, Popup } from "mapbox-gl";
import type { Point } from "geojson";

type Hit = { properties: Record<string, any>; geometry: Point };
import { keyDef as baseKeyDef, cityName, type Lens, type Lenses } from "@/lib/taxonomy";
import type { Place } from "@/lib/types";
import { FABRIC_CITIES, FABRIC_MIN_ZOOM, FABRIC_TOGGLES, cityAt, contains, type FabricCity, type FabricToggle } from "@/lib/fabric";

/** Layers each fabric toggle shows or hides. */
const TOGGLE_LAYERS: Record<FabricToggle, (k: string) => string[]> = {
  barriers: (k) => [`${k}-barrier`, `${k}-motorway`, `${k}-crossing`],
  clusters: (k) => [`${k}-open`, `${k}-cluster-fill`, `${k}-cluster-line`, `${k}-label`],
  landuse: (k) => [`${k}-landuse`],
  transit: (k) => [`${k}-transit`, `${k}-transit-label`],
};

const LANDUSE_COLORS = [
  "residential", "#e9d8a6", "commercial_area", "#f4a3a3", "industrial", "#b8b3c9", "school", "#ffc078",
  "hospital", "#ffa8a8", "park", "#b2dfb0", "grass", "#cfe8c8", "wood", "#9cc79a", "cemetery", "#c9d9c3",
  "pitch", "#a9e0c0", "parking", "#dcdcdc", "airport", "#d0d4d8", "#eeeeee",
];

const bboxOf = (g: { type: string; coordinates: any }): [[number, number], [number, number]] => {
  let w = 180, s = 90, e = -180, n = -90;
  const walk = (c: any) => {
    if (typeof c[0] === "number") { w = Math.min(w, c[0]); e = Math.max(e, c[0]); s = Math.min(s, c[1]); n = Math.max(n, c[1]); }
    else c.forEach(walk);
  };
  walk(g.coordinates);
  return [[w, s], [e, n]];
};

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export default function Atlas({ places, lenses: LENSES, token }: { places: Place[]; lenses: Lenses; token: string }) {
  const keyDef = (l: Lens, k: string) => baseKeyDef(l, k, LENSES);
  const [lens, setLens] = useState<Lens>("family");
  const [off, setOff] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MapboxMap | null>(null);
  const popup = useRef<Popup | null>(null);
  const [ready, setReady] = useState(false);
  const [zoom, setZoom] = useState(1.4);
  const [fabricCity, setFabricCity] = useState<FabricCity | null>(null);
  const [toggles, setToggles] = useState<Record<FabricToggle, boolean>>(
    Object.fromEntries(FABRIC_TOGGLES.map((t) => [t.key, t.on])) as Record<FabricToggle, boolean>,
  );
  const togglesRef = useRef(toggles);
  togglesRef.current = toggles;
  const placesRef = useRef(places);
  placesRef.current = places;

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return places.filter(
      (p) =>
        !off.has((p as Record<string, any>)[lens]) &&
        (!q || [p.place, p.city, p.country, ...p.records.map((r) => r.result + " " + r.type)].join(" ").toLowerCase().includes(q)),
    );
  }, [places, lens, off, query]);

  const geojson = useMemo(
    () => ({
      type: "FeatureCollection" as const,
      features: visible
        .filter((p) => p.lat != null && p.lon != null)
        .map((p) => {
          const d = keyDef(lens, (p as Record<string, any>)[lens]);
          return {
            type: "Feature" as const,
            geometry: { type: "Point" as const, coordinates: [p.lon!, p.lat!] },
            properties: { id: p.id, place: p.place, city: p.city, country: p.country, color: d.color, hollow: d.hollow ? 1 : 0, result: p.records.at(-1)?.result ?? "" },
          };
        }),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [visible, lens, LENSES],
  );

  /* create the map once */
  useEffect(() => {
    if (!token || !box.current) return;
    let cancelled = false;
    (async () => {
      const mapboxgl = (await import("mapbox-gl")).default;
      if (cancelled || !box.current) return;
      mapboxgl.accessToken = token;
      const dark = window.matchMedia("(prefers-color-scheme: dark)").matches;
      const m = new mapboxgl.Map({
        container: box.current,
        style: dark ? "mapbox://styles/mapbox/dark-v11" : "mapbox://styles/mapbox/light-v11",
        center: [10, 30],
        zoom: 1.4,
        projection: "globe",
        customAttribution: "Fabric: BBBike (GPL-2)",
      });
      m.addControl(new mapboxgl.NavigationControl({ showCompass: false }), "top-right");
      popup.current = new mapboxgl.Popup({ closeButton: true, offset: 10, maxWidth: "300px" });
      m.on("load", () => {
        m.addSource("places", { type: "geojson", data: { type: "FeatureCollection", features: [] }, cluster: true, clusterRadius: 36, clusterMaxZoom: 10 });
        m.addLayer({
          id: "clusters", type: "circle", source: "places", filter: ["has", "point_count"],
          paint: { "circle-color": dark ? "#eef0f1" : "#17191b", "circle-radius": ["step", ["get", "point_count"], 14, 5, 18, 15, 24], "circle-stroke-width": 3, "circle-stroke-color": "#f5c400" },
        });
        m.addLayer({
          id: "cluster-count", type: "symbol", source: "places", filter: ["has", "point_count"],
          layout: { "text-field": ["get", "point_count_abbreviated"], "text-size": 13, "text-font": ["DIN Pro Bold", "Arial Unicode MS Bold"] },
          paint: { "text-color": dark ? "#17191b" : "#ffffff" },
        });
        m.addLayer({
          id: "pins", type: "circle", source: "places", filter: ["!", ["has", "point_count"]],
          paint: {
            "circle-radius": ["interpolate", ["linear"], ["zoom"], 1, 6, 12, 9],
            "circle-color": ["case", ["==", ["get", "hollow"], 1], dark ? "#141618" : "#ffffff", ["get", "color"]],
            "circle-stroke-color": ["case", ["==", ["get", "hollow"], 1], ["get", "color"], dark ? "#141618" : "#ffffff"],
            "circle-stroke-width": ["case", ["==", ["get", "hollow"], 1], 3, 2],
          },
        });
        // Invisible, larger target over every pin so small pins are easy to tap.
        m.addLayer({
          id: "pins-hit", type: "circle", source: "places", filter: ["!", ["has", "point_count"]],
          paint: { "circle-radius": 18, "circle-opacity": 0, "circle-stroke-width": 0 },
        });

        const one = (p: Record<string, string>) =>
          `<div class="meta">${esc(p.city)}, ${esc(p.country)}</div><h3>${esc(p.place)}</h3><p>${esc(p.result)}</p><a class="open" href="/street/${encodeURIComponent(p.id)}">Open street page →</a>`;
        const many = (ps: Record<string, string>[]) =>
          `<div class="meta">${ps.length} streets here</div><ul class="pick">${ps
            .map((p) => `<li><a href="/street/${encodeURIComponent(p.id)}"><i style="background:${esc(p.color)}"></i>${esc(p.place)}<span>${esc(p.city)}</span></a></li>`)
            .join("")}</ul>`;
        const show = (at: [number, number], ps: Record<string, string>[]) => {
          const uniq = [...new Map(ps.map((p) => [p.id, p])).values()];
          if (uniq.length) popup.current!.setLngLat(at).setHTML(uniq.length === 1 ? one(uniq[0]) : many(uniq)).addTo(m);
        };

        // Clusters zoom in; once zooming can't split them (same spot, or already close in), list every street instead.
        m.on("click", "clusters", (e) => {
          const f = e.features?.[0] as unknown as Hit | undefined;
          if (!f) return;
          const at = f.geometry.coordinates as [number, number];
          const src = m.getSource("places") as GeoJSONSource;
          src.getClusterExpansionZoom(f.properties.cluster_id, (err, zoom) => {
            if (!err && zoom != null && zoom <= 10 && m.getZoom() < 9) {
              m.easeTo({ center: at, zoom });
              return;
            }
            src.getClusterLeaves(f.properties.cluster_id, 50, 0, (err2, leaves) => {
              if (!err2 && leaves) show(at, leaves.map((l) => l.properties as Record<string, string>));
            });
          });
        });

        // Pins: pick up every pin under the finger, so overlapping streets are all reachable.
        m.on("click", "pins-hit", (e) => {
          const { x, y } = e.point;
          const hits = m.queryRenderedFeatures([[x - 14, y - 14], [x + 14, y + 14]], { layers: ["pins-hit"] });
          if (!hits.length) return;
          const first = hits[0] as unknown as Hit;
          show(first.geometry.coordinates as [number, number], hits.map((h) => h.properties as Record<string, string>));
        });
        for (const l of ["clusters", "pins-hit"]) {
          m.on("mouseenter", l, () => (m.getCanvas().style.cursor = "pointer"));
          m.on("mouseleave", l, () => (m.getCanvas().style.cursor = ""));
        }
        /* Urban fabric for pilot cities, drawn under the pins and hidden on the globe. */
        const addFabric = async (city: FabricCity) => {
          const data = await fetch(city.file).then((r) => r.json());
          if (cancelled) return;
          const k = city.key, src = `fab-${k}`;
          const boundary = data.features.find((f: any) => f.properties.kind === "boundary")?.geometry;
          const within = boundary ? [["within", boundary]] : [];
          const vis = (t: FabricToggle) => (togglesRef.current[t] ? "visible" : "none");
          const z = FABRIC_MIN_ZOOM;
          m.addSource(src, { type: "geojson", data, promoteId: "cid" });
          const before = "clusters";
          m.addLayer({ id: `${k}-landuse`, type: "fill", source: "composite", "source-layer": "landuse", minzoom: z,
            filter: ["all", ...within] as any, layout: { visibility: vis("landuse") },
            paint: { "fill-color": ["match", ["get", "class"], ...LANDUSE_COLORS] as any, "fill-opacity": 0.55 } }, before);
          m.addLayer({ id: `${k}-open`, type: "fill", source: src, minzoom: z, filter: ["==", ["get", "kind"], "open"], layout: { visibility: vis("clusters") },
            paint: { "fill-color": "#6f9e5e", "fill-opacity": ["interpolate", ["linear"], ["zoom"], z, 0.22, 14, 0.1] } }, before);
          m.addLayer({ id: `${k}-cluster-fill`, type: "fill", source: src, minzoom: z, filter: ["==", ["get", "kind"], "cluster"], layout: { visibility: vis("clusters") },
            paint: {
              "fill-color": "#f5c400",
              "fill-opacity": ["case", ["boolean", ["feature-state", "selected"], false], 0.34, ["boolean", ["feature-state", "hover"], false], 0.22,
                ["interpolate", ["linear"], ["zoom"], z, 0.07, 14, 0.02]],
            } }, before);
          m.addLayer({ id: `${k}-cluster-line`, type: "line", source: src, minzoom: z, filter: ["==", ["get", "kind"], "cluster"], layout: { visibility: vis("clusters"), "line-join": "round" },
            paint: { "line-color": dark ? "#eef0f1" : "#17191b", "line-opacity": 0.45, "line-width": ["interpolate", ["linear"], ["zoom"], z, 0.5, 14, 1.4] } }, before);
          m.addLayer({ id: `${k}-motorway`, type: "line", source: "composite", "source-layer": "road", minzoom: z,
            filter: ["all", ["match", ["get", "class"], ["motorway", "trunk"], true, false], ...within] as any,
            layout: { visibility: vis("barriers"), "line-join": "round", "line-cap": "round" },
            paint: { "line-color": dark ? "#eef0f1" : "#17191b", "line-opacity": 0.55, "line-width": ["interpolate", ["linear"], ["zoom"], z, 2, 12, 4, 16, 9] } }, before);
          m.addLayer({ id: `${k}-barrier`, type: "line", source: src, minzoom: z, filter: ["==", ["get", "kind"], "barrier"],
            layout: { visibility: vis("barriers"), "line-join": "round", "line-cap": "round" },
            paint: {
              "line-color": ["match", ["get", "barrier"], "water", "#2b7de9", dark ? "#eef0f1" : "#17191b"],
              "line-opacity": 0.85,
              "line-width": ["interpolate", ["linear"], ["zoom"], z, 1.2, 12, 2.6, 16, 4.5],
            } }, before);
          m.addLayer({ id: `${k}-crossing`, type: "circle", source: src, minzoom: 12.5, filter: ["==", ["get", "kind"], "crossing"], layout: { visibility: vis("barriers") },
            paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 12.5, 2.5, 16, 5], "circle-color": dark ? "#141618" : "#ffffff", "circle-stroke-color": dark ? "#eef0f1" : "#17191b", "circle-stroke-width": 1.5 } }, before);
          m.addLayer({ id: `${k}-transit`, type: "circle", source: "composite", "source-layer": "transit_stop_label", minzoom: 11,
            filter: ["all", ["match", ["get", "mode"], ["rail", "metro_rail", "light_rail", "tram"], true, false], ...within] as any,
            layout: { visibility: vis("transit") },
            paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 11, 3, 16, 6], "circle-color": "#7048e8", "circle-stroke-color": "#ffffff", "circle-stroke-width": 1.5 } }, before);
          m.addLayer({ id: `${k}-transit-label`, type: "symbol", source: "composite", "source-layer": "transit_stop_label", minzoom: 13,
            filter: ["all", ["match", ["get", "mode"], ["rail", "metro_rail", "light_rail", "tram"], true, false], ...within] as any,
            layout: { visibility: vis("transit"), "text-field": ["get", "name"], "text-size": 11, "text-offset": [0, 1.1], "text-anchor": "top", "text-font": ["DIN Pro Medium", "Arial Unicode MS Regular"] },
            paint: { "text-color": "#7048e8", "text-halo-color": dark ? "#141618" : "#ffffff", "text-halo-width": 1.2 } }, before);
          m.addLayer({ id: `${k}-label`, type: "symbol", source: src, minzoom: 11, filter: ["==", ["get", "kind"], "label"],
            layout: { visibility: vis("clusters"), "text-field": ["get", "name"], "text-size": ["interpolate", ["linear"], ["zoom"], 11, 11, 15, 14],
              "text-font": ["DIN Pro Bold", "Arial Unicode MS Bold"], "text-letter-spacing": 0.04, "text-transform": "uppercase", "text-max-width": 8 },
            paint: { "text-color": dark ? "#eef0f1" : "#17191b", "text-opacity": 0.6, "text-halo-color": dark ? "#141618" : "#ffffff", "text-halo-width": 1.4 } }, before);

          let hovered: string | number | undefined;
          let selected: string | number | undefined;
          const fill = `${k}-cluster-fill`;
          m.on("mousemove", fill, (e) => {
            const id = e.features?.[0]?.id;
            if (id === hovered) return;
            if (hovered != null) m.setFeatureState({ source: src, id: hovered }, { hover: false });
            hovered = id;
            if (id != null) m.setFeatureState({ source: src, id }, { hover: true });
          });
          m.on("mouseleave", fill, () => {
            if (hovered != null) m.setFeatureState({ source: src, id: hovered }, { hover: false });
            hovered = undefined;
          });
          m.on("click", fill, (e) => {
            // Pins and pin groups win over the cluster underneath them.
            const pinHits = m.queryRenderedFeatures(e.point, { layers: ["pins-hit", "clusters"] });
            if (pinHits.length) return;
            const f = e.features?.[0];
            if (!f || f.id == null) return;
            if (selected != null) m.setFeatureState({ source: src, id: selected }, { selected: false });
            selected = f.id;
            m.setFeatureState({ source: src, id: f.id }, { selected: true });
            const geom = (data.features as any[]).find((x) => x.properties.kind === "cluster" && x.properties.cid === f.id)?.geometry;
            const inside = geom ? placesRef.current.filter((p) => p.lat != null && p.lon != null && contains(geom, p.lon, p.lat)) : [];
            const props = f.properties as Record<string, any>;
            const list = inside.length
              ? `<ul class="pick">${inside.map((p) => `<li><a href="/street/${encodeURIComponent(p.id)}"><i style="background:${esc(keyDef("family", p.family).color)}"></i>${esc(p.place)}</a></li>`).join("")}</ul>`
              : `<p>No atlas streets in this cluster yet.</p>`;
            popup.current!
              .setLngLat(e.lngLat)
              .setHTML(`<div class="meta">${esc(city.name)} · cluster · ${props.area_km2} km²</div><h3>${esc(props.name)}</h3><div class="meta">Working name · ${inside.length} ${inside.length === 1 ? "street" : "streets"}</div>${list}<button class="open zoomto" type="button">Zoom to cluster</button>`)
              .addTo(m);
            const btn = popup.current!.getElement()?.querySelector<HTMLButtonElement>(".zoomto");
            if (btn && geom) btn.onclick = () => { popup.current!.remove(); m.fitBounds(bboxOf(geom), { padding: 60, duration: 800 }); };
            popup.current!.once("close", () => {
              if (selected != null) m.setFeatureState({ source: src, id: selected }, { selected: false });
              selected = undefined;
            });
          });
          m.on("mouseenter", fill, () => { if (!m.getCanvas().style.cursor) m.getCanvas().style.cursor = "pointer"; });
          m.on("mouseleave", fill, () => (m.getCanvas().style.cursor = ""));
        };
        FABRIC_CITIES.forEach((c) => addFabric(c).catch((err) => console.warn("fabric", c.key, err)));

        const track = () => {
          setZoom(m.getZoom());
          const c = m.getCenter();
          setFabricCity(m.getZoom() >= FABRIC_MIN_ZOOM - 0.5 ? cityAt(c.lng, c.lat) ?? null : null);
        };
        m.on("moveend", track);

        map.current = m;
        setReady(true);
      });
    })();
    return () => {
      cancelled = true;
      map.current?.remove();
      map.current = null;
    };
  }, [token]);

  /* push filtered data whenever lens, filters or search change */
  useEffect(() => {
    if (!ready || !map.current) return;
    (map.current.getSource("places") as GeoJSONSource).setData(geojson);
  }, [geojson, ready]);

  /* show or hide fabric layers when a toggle changes */
  useEffect(() => {
    const m = map.current;
    if (!ready || !m) return;
    for (const c of FABRIC_CITIES)
      for (const t of Object.keys(TOGGLE_LAYERS) as FabricToggle[])
        for (const id of TOGGLE_LAYERS[t](c.key)) if (m.getLayer(id)) m.setLayoutProperty(id, "visibility", toggles[t] ? "visible" : "none");
  }, [toggles, ready]);

  const flyToCity = (city: string) => {
    const fab = FABRIC_CITIES.find((c) => c.name === city);
    if (fab && map.current) {
      map.current.fitBounds(fab.bounds, { padding: 30, duration: 1100 });
      return;
    }
    const pts = places.filter((p) => cityName(p.city) === city && p.lat != null);
    if (!pts.length || !map.current) return;
    const lons = pts.map((p) => p.lon!), lats = pts.map((p) => p.lat!);
    map.current.fitBounds([[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]], { padding: 80, maxZoom: 13, duration: 900 });
  };

  const groups = useMemo(() => {
    const g = new Map<string, Place[]>();
    for (const p of visible) g.set(cityName(p.city), [...(g.get(cityName(p.city)) ?? []), p]);
    return [...g.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [visible]);

  const switchLens = (l: Lens) => { setLens(l); setOff(new Set()); };
  const toggle = (k: string) => setOff((s) => { const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); return n; });

  return (
    <main className="atlas">
      <section className="plate" aria-label="Map">
        <div className="map" ref={box} />
        {!token && <div className="notoken">Add NEXT_PUBLIC_MAPBOX_TOKEN to show the map. The index on the right works without it.</div>}
        {zoom >= 5 && <div className="tools">
          <div className="seg" role="group" aria-label="Colour pins by">
            <span>Colour by</span>
            {(Object.keys(LENSES) as Lens[]).map((l) => (
              <button key={l} aria-pressed={lens === l} onClick={() => switchLens(l)}>{LENSES[l].label}</button>
            ))}
          </div>
        </div>}
        {fabricCity && (
          <div className="fabric" role="group" aria-label={`${fabricCity.name} urban fabric layers`}>
            <div className="fabric-h"><b>{fabricCity.name}</b><span>Pilot city · urban fabric</span></div>
            {FABRIC_TOGGLES.map((t) => (
              <button key={t.key} aria-pressed={toggles[t.key]} onClick={() => setToggles((s) => ({ ...s, [t.key]: !s[t.key] }))}>
                <i className={`sw sw-${t.key}`} />{t.label}
              </button>
            ))}
            <p>Clusters are areas cut apart by rail, water and large open land. Names are working names. Motorways show but don&apos;t cut clusters yet.</p>
          </div>
        )}
        {zoom >= 5 && <div className="legend">
          {Object.entries(LENSES[lens].keys).map(([k, d]) => (
            <button key={k} aria-pressed={!off.has(k)} onClick={() => toggle(k)}>
              <i className={`dot ${d.hollow ? "" : "fill"}`} style={{ "--c": d.color } as React.CSSProperties} />
              {d.label}
              <small>{places.filter((p) => (p as Record<string, any>)[lens] === k).length}</small>
            </button>
          ))}
        </div>}
      </section>
      <aside className="side" aria-label="Index by city">
        <div className="search">
          <input type="search" placeholder="Search a city, street or result" aria-label="Search the index" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <div className="index">
          {groups.length === 0 && <p className="empty">Nothing matches. Clear the search or switch layers back on.</p>}
          {groups.map(([city, ps]) => (
            <div className="city" key={city}>
              <button onClick={() => flyToCity(city)}>{city} <span>{ps[0].country} · {ps.length}</span></button>
              <ul>
                {ps.map((p) => {
                  const d = keyDef(lens, (p as Record<string, any>)[lens]);
                  return (
                    <li key={p.id}>
                      <a href={`/street/${p.id}`}>
                        <i className={`dot ${d.hollow ? "" : "fill"}`} style={{ "--c": d.color } as React.CSSProperties} />
                        <span className="t">{p.place}</span>
                        <span className="s">{p.lat == null ? "no pin" : p.scope}</span>
                      </a>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      </aside>
    </main>
  );
}
