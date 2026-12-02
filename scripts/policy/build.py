"""Build a pilot city's policy file: speed limits, slow zones and neighbourhood schemes.

    python3 scripts/policy/build.py berlin
    python3 scripts/policy/build.py new-york

Needs Python 3 with shapely (pip install shapely). Reads downloaded source files from
scripts/policy/input/<city>/ (not committed) and writes public/policy/<city>.json.

Each entry in SOURCES says which file to read and how to turn a feature into a policy
tag. Every tag keeps its source name and link, so street pages can point to it.

Speed: only limits below the city default are kept (the point is what a street was
calmed to, not that a road is 50 km/h). Schemes: kept as areas, or as the street
lines they cover.
"""

import json
import sys
from datetime import date
from pathlib import Path

from shapely.geometry import mapping, shape
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parents[2]
SIMPLIFY_DEG = 0.00002  # about 2 m; keeps files small without moving lines off their street
CLUSTER_SHARE = 0.25    # a rule is listed for a cluster when it covers at least this share of it


def nyc_speed(p):
    mph = int(float(p.get("postvz_sl") or p.get("speed_limit") or 0))
    if not mph or mph >= 25:  # 25 mph is New York's default
        return None
    return {"type": "speed", "label": f"{mph} mph", "status": "in force"}


def nyc_slow_zone(p):
    name = (p.get("name") or p.get("zone_name") or "").strip()
    year = str(p.get("year") or "").strip()
    detail = " · ".join(x for x in [name, f"since {year}" if year else ""] if x)
    return {"type": "scheme", "label": "Neighborhood Slow Zone", "detail": detail or None, "status": "in force"}


def osm_speed(p):
    v = str(p.get("maxspeed", "")).strip()
    if v in ("30", "DE:zone30", "DE:zone:30"):
        return {"type": "speed", "label": "30 km/h zone" if "zone" in v else "30 km/h", "status": "in force"}
    if v in ("20", "10", "walk", "DE:living_street"):
        return {"type": "speed", "label": "Walking speed or 20 km/h", "status": "in force"}
    return None


def osm_living_street(p):
    return {"type": "scheme", "label": "Living street (Spielstraße)", "status": "in force"}


def scheme_area(p):
    """Hand-drawn or district-published scheme areas: needs label, status, and optional detail."""
    return {"type": "scheme", "label": p["label"], "detail": p.get("detail"), "status": p.get("status", "in force")}


SOURCES = {
    "new-york": {
        "name": "New York",
        "inputs": [
            ("speed_limits.geojson", nyc_speed, "NYC DOT, VZV Speed Limits", "https://catalog.data.gov/dataset/vzv-speed-limits"),
            ("slow_zones.geojson", nyc_slow_zone, "NYC DOT, VZV Neighborhood Slow Zones", "https://catalog.data.gov/dataset/vzv_neighborhood-slow-zones"),
            ("schemes.geojson", scheme_area, "See each scheme", ""),
        ],
    },
    "berlin": {
        "name": "Berlin",
        "inputs": [
            ("osm_speed.geojson", osm_speed, "OpenStreetMap contributors (ODbL)", "https://www.openstreetmap.org/copyright"),
            ("osm_living_streets.geojson", osm_living_street, "OpenStreetMap contributors (ODbL)", "https://www.openstreetmap.org/copyright"),
            ("schemes.geojson", scheme_area, "See each scheme", ""),
        ],
    },
}


def main(city):
    cfg = SOURCES[city]
    folder = ROOT / "scripts/policy/input" / city
    feats, missing = [], []
    for fname, convert, source, url in cfg["inputs"]:
        path = folder / fname
        if not path.exists():
            missing.append(fname)
            continue
        for f in json.loads(path.read_text())["features"]:
            props = convert(f.get("properties") or {})
            if not props or not f.get("geometry"):
                continue
            src = f["properties"].get("source") or source
            link = f["properties"].get("source_url") or url
            props = {k: v for k, v in {**props, "source": src, "source_url": link}.items() if v}
            feats.append({"props": props, "geom": shape(f["geometry"]).simplify(SIMPLIFY_DEG)})

    # Merge pieces that share a label and source, so one zone is one feature.
    groups = {}
    for f in feats:
        groups.setdefault(json.dumps(f["props"], sort_keys=True), []).append(f["geom"])
    out = [{"type": "Feature", "properties": json.loads(k), "geometry": mapping(unary_union(g))} for k, g in groups.items()]

    clusters = cluster_summary(city, out)
    data = {"city": cfg["name"], "updated": date.today().isoformat(), "features": out, "clusters": clusters}
    dest = ROOT / "public/policy" / f"{city}.json"
    dest.write_text(json.dumps(data, separators=(",", ":")))
    # Small file for the map's cluster popups, so the browser never loads the full street data.
    (ROOT / "public/policy" / f"{city}.clusters.json").write_text(json.dumps({"city": cfg["name"], "clusters": clusters}, separators=(",", ":")))
    print(f"{cfg['name']}: {len(out)} policy features, {len(clusters)} clusters tagged, {dest.stat().st_size / 1024:.0f} KB")
    if missing:
        print("Not found (skipped):", ", ".join(missing))


def cluster_summary(city, policy):
    fabric = ROOT / "public/fabric" / f"{city}.json"
    if not fabric.exists():
        return {}
    clusters = [f for f in json.loads(fabric.read_text())["features"] if f["properties"]["kind"] == "cluster"]
    result = {}
    for c in clusters:
        cg = shape(c["geometry"])
        tags = []
        for f in policy:
            g = shape(f["geometry"])
            # Areas count by covered share; lines (street segments) by share of the cluster's street length they make up is
            # not known here, so a line rule counts when it runs through the cluster for at least 300 m.
            if g.geom_type in ("Polygon", "MultiPolygon"):
                share = cg.intersection(g).area / cg.area if cg.area else 0
                ok = share >= CLUSTER_SHARE
            else:
                inside = cg.intersection(g).length * 111000 * 0.65  # degrees to metres, rough at 40-52°N
                share, ok = 0, inside >= 300
            if ok:
                tags.append({"label": f["properties"]["label"], "type": f["properties"]["type"], "share": round(share, 2)})
        if tags:
            result[c["properties"]["cid"]] = sorted({t["label"]: t for t in tags}.values(), key=lambda t: (t["type"] != "speed", -t["share"]))
    return result


if __name__ == "__main__":
    if len(sys.argv) != 2 or sys.argv[1] not in SOURCES:
        sys.exit(f"usage: build.py {'|'.join(SOURCES)}")
    main(sys.argv[1])
