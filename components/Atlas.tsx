"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { Map as MapboxMap, GeoJSONSource, Popup } from "mapbox-gl";
import type { Point } from "geojson";

type Hit = { properties: Record<string, any>; geometry: Point };
import { keyDef as baseKeyDef, cityName, type Lens, type Lenses } from "@/lib/taxonomy";
import type { Place } from "@/lib/types";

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

  const flyToCity = (city: string) => {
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
        <div className="tools">
          <div className="seg" role="group" aria-label="Colour pins by">
            <span>Colour by</span>
            {(Object.keys(LENSES) as Lens[]).map((l) => (
              <button key={l} aria-pressed={lens === l} onClick={() => switchLens(l)}>{LENSES[l].label}</button>
            ))}
          </div>
        </div>
        <div className="legend">
          {Object.entries(LENSES[lens].keys).map(([k, d]) => (
            <button key={k} aria-pressed={!off.has(k)} onClick={() => toggle(k)}>
              <i className={`dot ${d.hollow ? "" : "fill"}`} style={{ "--c": d.color } as React.CSSProperties} />
              {d.label}
              <small>{places.filter((p) => (p as Record<string, any>)[lens] === k).length}</small>
            </button>
          ))}
        </div>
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
