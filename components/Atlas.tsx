"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { Map as MapboxMap, GeoJSONSource, Popup } from "mapbox-gl";
import type { Point } from "geojson";

type Hit = { properties: Record<string, any>; geometry: Point };
import { keyDef as baseKeyDef, cityName, type Lens, type Lenses } from "@/lib/taxonomy";
import type { Place } from "@/lib/types";
import { FABRIC_CITIES, FABRIC_MIN_ZOOM, FABRIC_SHOW, contains, type FabricCity } from "@/lib/fabric";
import { isDark, onThemeChange } from "@/lib/theme";
import { POLICY_CLUSTER_FILES, type PolicyFile } from "@/lib/policy";

/** The ways to colour pins on the map. Evidence stays in the data and on street pages, but is not a map option. */
const MAP_LENSES: Lens[] = ["family", "status"];

const STYLE = { light: "mapbox://styles/mapbox/light-v11", dark: "mapbox://styles/mapbox/dark-v11" };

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
  /** The one category shown on the map, or null to show them all. */
  const [only, setOnly] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MapboxMap | null>(null);
  const popup = useRef<Popup | null>(null);
  const [ready, setReady] = useState(false);
  const [zoom, setZoom] = useState(1.4);
  const placesRef = useRef(places);
  placesRef.current = places;

  const visible = useMemo(() => {
    return only ? places.filter((p) => (p as Record<string, any>)[lens] === only) : places;
  }, [places, lens, only]);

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
            properties: { id: p.id, place: p.place, city: p.city, country: p.country, color: d.color, hollow: d.hollow ? 1 : 0, result: p.hook ?? p.records.at(-1)?.result ?? "" },
          };
        }),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [visible, lens, LENSES],
  );
  const geojsonRef = useRef(geojson);
  geojsonRef.current = geojson;

  /* create the map once */
  useEffect(() => {
    if (!token || !box.current) return;
    let cancelled = false;
    let stopWatching = () => {};
    (async () => {
      const mapboxgl = (await import("mapbox-gl")).default;
      if (cancelled || !box.current) return;
      mapboxgl.accessToken = token;
      let dark = isDark();
      const m = new mapboxgl.Map({
        container: box.current,
        style: dark ? STYLE.dark : STYLE.light,
        center: [10, 30],
        zoom: 1.4,
        projection: "globe",
        customAttribution: "Fabric: BBBike (GPL-2)",
      });
      m.addControl(new mapboxgl.NavigationControl({ showCompass: false }), "top-right");
      popup.current = new mapboxgl.Popup({ closeButton: true, offset: 10, maxWidth: "300px" });

      const fabricData: Record<string, any> = {};
      const policyData: Record<string, Pick<PolicyFile, "clusters">> = {};
      const ink = () => (dark ? "#eef0f1" : "#17191b");
      const paper = () => (dark ? "#141618" : "#ffffff");

      /* Pins and pin groups. Re-added after every style change. */
      const addPins = () => {
        m.addSource("places", { type: "geojson", data: geojsonRef.current, cluster: true, clusterRadius: 36, clusterMaxZoom: 10 });
        m.addLayer({
          id: "clusters", type: "circle", source: "places", filter: ["has", "point_count"],
          paint: { "circle-color": ink(), "circle-radius": ["step", ["get", "point_count"], 14, 5, 18, 15, 24], "circle-stroke-width": 3, "circle-stroke-color": "#f5c400" },
        });
        m.addLayer({
          id: "cluster-count", type: "symbol", source: "places", filter: ["has", "point_count"],
          layout: { "text-field": ["get", "point_count_abbreviated"], "text-size": 13, "text-font": ["DIN Pro Bold", "Arial Unicode MS Bold"] },
          paint: { "text-color": paper() },
        });
        m.addLayer({
          id: "pins", type: "circle", source: "places", filter: ["!", ["has", "point_count"]],
          paint: {
            "circle-radius": ["interpolate", ["linear"], ["zoom"], 1, 6, 12, 9],
            "circle-color": ["case", ["==", ["get", "hollow"], 1], paper(), ["get", "color"]],
            "circle-stroke-color": ["case", ["==", ["get", "hollow"], 1], ["get", "color"], paper()],
            "circle-stroke-width": ["case", ["==", ["get", "hollow"], 1], 3, 2],
          },
        });
        // Invisible, larger target over every pin so small pins are easy to tap.
        m.addLayer({
          id: "pins-hit", type: "circle", source: "places", filter: ["!", ["has", "point_count"]],
          paint: { "circle-radius": 18, "circle-opacity": 0, "circle-stroke-width": 0 },
        });
      };

      /* Urban fabric: quiet background context under the pins, hidden on the globe. */
      const addFabricLayers = (city: FabricCity) => {
        const data = fabricData[city.key];
        if (!data || m.getSource(`fab-${city.key}`)) return;
        const k = city.key, src = `fab-${k}`;
        const boundary = data.features.find((f: any) => f.properties.kind === "boundary")?.geometry;
        const within = boundary ? [["within", boundary]] : [];
        const z = FABRIC_MIN_ZOOM;
        const show = (on: boolean) => (on ? "visible" : "none") as "visible" | "none";
        const water = dark ? "#5b8fd6" : "#7fa9e0";
        m.addSource(src, { type: "geojson", data, promoteId: "cid" });
        const before = "clusters";
        m.addLayer({ id: `${k}-open`, type: "fill", source: src, minzoom: z, filter: ["==", ["get", "kind"], "open"], layout: { visibility: show(FABRIC_SHOW.clusters) },
          paint: { "fill-color": "#6f9e5e", "fill-opacity": 0.07 } }, before);
        m.addLayer({ id: `${k}-cluster-fill`, type: "fill", source: src, minzoom: z, filter: ["==", ["get", "kind"], "cluster"], layout: { visibility: show(FABRIC_SHOW.clusters) },
          paint: {
            "fill-color": "#f5c400",
            "fill-opacity": ["case", ["boolean", ["feature-state", "selected"], false], 0.16, ["boolean", ["feature-state", "hover"], false], 0.07, 0],
          } }, before);
        m.addLayer({ id: `${k}-cluster-line`, type: "line", source: src, minzoom: z, filter: ["==", ["get", "kind"], "cluster"], layout: { visibility: show(FABRIC_SHOW.clusters), "line-join": "round" },
          paint: { "line-color": ink(), "line-opacity": 0.12, "line-width": ["interpolate", ["linear"], ["zoom"], z, 0.4, 14, 0.9] } }, before);
        m.addLayer({ id: `${k}-motorway`, type: "line", source: "composite", "source-layer": "road", minzoom: z,
          filter: ["all", ["match", ["get", "class"], ["motorway", "trunk"], true, false], ...within] as any,
          layout: { visibility: show(FABRIC_SHOW.edges), "line-join": "round", "line-cap": "round" },
          paint: { "line-color": ink(), "line-opacity": 0.14, "line-width": ["interpolate", ["linear"], ["zoom"], z, 1, 12, 2, 16, 4] } }, before);
        m.addLayer({ id: `${k}-barrier`, type: "line", source: src, minzoom: z, filter: ["==", ["get", "kind"], "barrier"],
          layout: { visibility: show(FABRIC_SHOW.edges), "line-join": "round", "line-cap": "round" },
          paint: {
            "line-color": ["match", ["get", "barrier"], "water", water, ink()],
            "line-opacity": 0.28,
            "line-width": ["interpolate", ["linear"], ["zoom"], z, 0.8, 12, 1.6, 16, 2.6],
          } }, before);
        m.addLayer({ id: `${k}-crossing`, type: "circle", source: src, minzoom: 14, filter: ["==", ["get", "kind"], "crossing"], layout: { visibility: show(FABRIC_SHOW.edges) },
          paint: { "circle-radius": 2.5, "circle-color": paper(), "circle-stroke-color": ink(), "circle-stroke-width": 1, "circle-opacity": 0.5, "circle-stroke-opacity": 0.35 } }, before);
        // Rail, metro, light rail and tram stops (no buses). Separate from edges; off for now (FABRIC_SHOW.stops).
        m.addLayer({ id: `${k}-stops`, type: "circle", source: "composite", "source-layer": "transit_stop_label", minzoom: 12,
          filter: ["all", ["match", ["get", "mode"], ["rail", "metro_rail", "light_rail", "tram"], true, false], ...within] as any,
          layout: { visibility: show(FABRIC_SHOW.stops) },
          paint: { "circle-radius": 2.5, "circle-color": ink(), "circle-opacity": 0.3 } }, before);
        m.addLayer({ id: `${k}-label`, type: "symbol", source: src, minzoom: 12, filter: ["==", ["get", "kind"], "label"],
          layout: { visibility: show(FABRIC_SHOW.clusters), "text-field": ["get", "name"], "text-size": ["interpolate", ["linear"], ["zoom"], 12, 10, 15, 12],
            "text-font": ["DIN Pro Medium", "Arial Unicode MS Regular"], "text-letter-spacing": 0.06, "text-transform": "uppercase", "text-max-width": 8 },
          paint: { "text-color": ink(), "text-opacity": 0.28, "text-halo-color": paper(), "text-halo-width": 1 } }, before);
      };

      /* Click and hover handlers are bound once; Mapbox keeps them across style changes. */
      /* Touch screens (phones, tablets): clusters are look-only background, so every tap goes to pins.
         Desktop with a mouse keeps hover and click on clusters. */
      const touchOnly = window.matchMedia("(hover: none), (pointer: coarse)").matches;

      const bindFabricHandlers = (city: FabricCity) => {
        if (touchOnly) return;
        const k = city.key, src = `fab-${k}`, fill = `${k}-cluster-fill`;
        let hovered: string | number | undefined;
        let selected: string | number | undefined;
        m.on("mousemove", fill, (e) => {
          const id = e.features?.[0]?.id;
          if (id === hovered) return;
          if (hovered != null) m.setFeatureState({ source: src, id: hovered }, { hover: false });
          hovered = id;
          if (id != null) m.setFeatureState({ source: src, id }, { hover: true });
        });
        m.on("mouseleave", fill, () => {
          if (hovered != null && m.getSource(src)) m.setFeatureState({ source: src, id: hovered }, { hover: false });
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
          const geom = (fabricData[k].features as any[]).find((x) => x.properties.kind === "cluster" && x.properties.cid === f.id)?.geometry;
          const inside = geom ? placesRef.current.filter((p) => p.lat != null && p.lon != null && contains(geom, p.lon, p.lat)) : [];
          const props = f.properties as Record<string, any>;
          const rules = policyData[k]?.clusters?.[String(f.id)] ?? [];
          const ptags = rules.length ? `<div class="ptags">${rules.map((r) => `<span class="ptag ptag-${esc(r.type)}">${esc(r.label)}</span>`).join("")}</div>` : "";
          const list = inside.length
            ? `<ul class="pick">${inside.map((p) => `<li><a href="/street/${encodeURIComponent(p.id)}"><i style="background:${esc(keyDef("family", p.family).color)}"></i>${esc(p.place)}</a></li>`).join("")}</ul>`
            : `<p>No atlas streets in this cluster yet.</p>`;
          popup.current!
            .setLngLat(e.lngLat)
            .setHTML(`<div class="meta">${esc(city.name)} · cluster · ${props.area_km2} km²</div><h3>${esc(props.name)}</h3><div class="meta">Working name · ${inside.length} ${inside.length === 1 ? "street" : "streets"}</div>${ptags}${list}<button class="open zoomto" type="button">Zoom to cluster</button>`)
            .addTo(m);
          const btn = popup.current!.getElement()?.querySelector<HTMLButtonElement>(".zoomto");
          if (btn && geom) btn.onclick = () => { popup.current!.remove(); m.fitBounds(bboxOf(geom), { padding: 60, duration: 800 }); };
          popup.current!.once("close", () => {
            if (selected != null && m.getSource(src)) m.setFeatureState({ source: src, id: selected }, { selected: false });
            selected = undefined;
          });
        });
        m.on("mouseenter", fill, () => { if (!m.getCanvas().style.cursor) m.getCanvas().style.cursor = "pointer"; });
        m.on("mouseleave", fill, () => (m.getCanvas().style.cursor = ""));
      };

      const drawAll = () => {
        addPins();
        FABRIC_CITIES.forEach(addFabricLayers);
      };

      m.on("load", () => {
        drawAll();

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

        FABRIC_CITIES.forEach((c) =>
          fetch(c.file)
            .then((r) => r.json())
            .then((data) => {
              if (cancelled) return;
              fabricData[c.key] = data;
              if (m.isStyleLoaded()) addFabricLayers(c);
              bindFabricHandlers(c);
            })
            .catch((err) => console.warn("fabric", c.key, err)),
        );

        // Policy is read for cluster popups only; it never draws on the map.
        for (const [key, file] of Object.entries(POLICY_CLUSTER_FILES))
          fetch(file).then((r) => r.json()).then((d) => { policyData[key] = d; }).catch(() => {});

        m.on("moveend", () => setZoom(m.getZoom()));

        // Light by default; the header switch flips to dark and the map redraws in the new style.
        stopWatching = onThemeChange((d) => {
          if (d === dark) return;
          dark = d;
          popup.current?.remove();
          m.setStyle(dark ? STYLE.dark : STYLE.light);
          m.once("style.load", drawAll);
        });

        map.current = m;
        setReady(true);
      });
    })();
    return () => {
      cancelled = true;
      stopWatching();
      map.current?.remove();
      map.current = null;
    };
  }, [token]);

  /* push filtered data whenever lens, filters or search change */
  useEffect(() => {
    const src = map.current?.getSource("places") as GeoJSONSource | undefined;
    if (ready && src) src.setData(geojson);
  }, [geojson, ready]);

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

  /** Cities that have at least one pinned street, for the search box. */
  const cities = useMemo(() => {
    const g = new Map<string, { city: string; country: string; n: number }>();
    for (const p of places) {
      if (p.lat == null) continue;
      const c = cityName(p.city);
      const e = g.get(c) ?? { city: c, country: p.country, n: 0 };
      e.n++;
      g.set(c, e);
    }
    return [...g.values()].sort((x, y) => y.n - x.n || x.city.localeCompare(y.city));
  }, [places]);

  const switchLens = (l: Lens) => { setLens(l); setOnly(null); };
  /** Tap a category to show only it; tap it again to show all. */
  const pick = (k: string) => setOnly((cur) => (cur === k ? null : k));

  /** Legend rows with their street counts. Categories with streets come first; empty ones stay listed, faded. */
  const rows = useMemo(() => {
    const all = Object.entries(LENSES[lens].keys).map(([k, d]) => ({
      k, d, n: places.filter((p) => (p as Record<string, any>)[lens] === k).length,
    }));
    return [...all.filter((r) => r.n), ...all.filter((r) => !r.n)];
  }, [places, lens, LENSES]);
  const picked = only ? rows.find((r) => r.k === only) : undefined;

  return (
    <main className="atlas">
      <section className="plate" aria-label="Map">
        <div className="map" ref={box} />
        {token && <CitySearch cities={cities} onPick={flyToCity} />}
        {!token && <div className="notoken">Add NEXT_PUBLIC_MAPBOX_TOKEN to show the map.</div>}
        {zoom >= 5 && <div className="tools">
          <div className="seg" role="group" aria-label="Colour pins by">
            <span>Colour by</span>
            {MAP_LENSES.map((l) => (
              <button key={l} aria-pressed={lens === l} onClick={() => switchLens(l)}>{LENSES[l].label}</button>
            ))}
          </div>
        </div>}
        {zoom >= 5 && <div className={`legend${picked ? " is-filtered" : ""}`} role="group" aria-label={`Show one ${LENSES[lens].label.toLowerCase()}`}>
          {!picked && <p className="legend-hint">Tap one to show only it</p>}
          {rows.map(({ k, d, n }) => (
            <button key={k} aria-pressed={only === k} disabled={!n} title={d.about || undefined} onClick={() => pick(k)}>
              <i className={`dot ${d.hollow ? "" : "fill"}`} style={{ "--c": d.color } as React.CSSProperties} />
              {d.label}
              <small>{n}</small>
            </button>
          ))}
          {picked && (
            <div className="legend-about">
              {picked.d.about && <p>{picked.d.about}</p>}
              {lens === "family" && <a href={`/layers/${encodeURIComponent(picked.k)}`}>Open the {picked.d.label} page →</a>}
              <button type="button" className="showall" onClick={() => setOnly(null)}>Show all</button>
            </div>
          )}
        </div>}
      </section>
    </main>
  );
}

/** Accent- and case-insensitive, so "munchen" finds München. */
const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/**
 * City search over the map: only cities in the atlas, so every pick lands on streets.
 * On phones it starts as an icon and opens on tap.
 */
function CitySearch({ cities, onPick }: { cities: { city: string; country: string; n: number }[]; onPick: (city: string) => void }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const wrap = useRef<HTMLDivElement>(null);

  const term = fold(q.trim());
  const matches = term
    ? cities.filter((c) => fold(c.city).startsWith(term) || fold(c.city).includes(" " + term) || fold(c.country).startsWith(term)).slice(0, 6)
    : [];

  useEffect(() => {
    const close = (e: PointerEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, []);

  const pick = (c: { city: string }) => {
    onPick(c.city);
    setQ("");
    setOpen(false);
    input.current?.blur();
  };

  return (
    <div className={`citysearch${open ? " is-open" : ""}`} ref={wrap}>
      <button className="cs-icon" type="button" aria-label="Search a city" onClick={() => { setOpen(true); setTimeout(() => input.current?.focus(), 0); }}>
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" strokeWidth="2.2" /><path d="M15.5 15.5 21 21" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>
      </button>
      <input
        ref={input}
        type="search"
        placeholder="Search a city"
        aria-label="Search a city in the atlas"
        role="combobox"
        aria-expanded={open && term.length > 0}
        aria-controls="cs-list"
        autoComplete="off"
        value={q}
        onFocus={() => setOpen(true)}
        onChange={(e) => { setQ(e.target.value); setActive(0); setOpen(true); }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, matches.length - 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
          else if (e.key === "Enter" && matches[active]) { e.preventDefault(); pick(matches[active]); }
          else if (e.key === "Escape") { setQ(""); setOpen(false); input.current?.blur(); }
        }}
      />
      {open && term && (
        <ul id="cs-list" role="listbox" className="cs-list">
          {matches.length ? matches.map((c, i) => (
            <li key={c.city} role="option" aria-selected={i === active}>
              <button type="button" onPointerDown={(e) => e.preventDefault()} onClick={() => pick(c)} onMouseEnter={() => setActive(i)}>
                <b>{c.city}</b><span>{`${c.country} · ${c.n} ${c.n === 1 ? "street" : "streets"}`}</span>
              </button>
            </li>
          )) : <li className="cs-none">Not in the atlas yet</li>}
        </ul>
      )}
    </div>
  );
}
