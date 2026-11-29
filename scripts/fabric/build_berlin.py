"""Build the Berlin urban-fabric file: barriers, clusters, open land and crossings.

    python3 scripts/fabric/build_berlin.py            # downloads BBBike data, writes public/fabric/berlin.json
    python3 scripts/fabric/build_berlin.py --raw DIR  # use files already downloaded into DIR

Interim source: the BBBike data set (https://github.com/eserte/bbbike, GPL-2), which has
Berlin's rail, water, parks, district outlines and streets in one metric grid. It has no
motorways (they are closed to bikes), so the A100/A111/A113/A114/A115 do not cut clusters
yet. The site draws motorways live from Mapbox Streets instead. Swap in an OpenStreetMap
loader (same core below) when the pipeline can reach Overpass.

Needs: pip install shapely numpy
"""

from __future__ import annotations

import argparse
import math
import json
import pathlib
import urllib.request
from collections import defaultdict

import numpy as np
import shapely
from shapely import STRtree
from shapely.geometry import LineString, MultiPolygon, Point, Polygon, mapping
from shapely.ops import unary_union

ROOT = pathlib.Path(__file__).resolve().parents[2]
OUT = ROOT / "public" / "fabric" / "berlin.json"
BBBIKE = "https://raw.githubusercontent.com/eserte/bbbike/master/data/"
FILES = ["berlin", "berlin_ortsteile", "sbahn", "rbahn", "wasserstrassen", "flaechen", "strassen"]

# Tuning, all in metres or square kilometres.
LINE_BUFFER = 12        # half-width given to rail and canal lines when cutting
MIN_PIECE_KM2 = 0.03    # pieces smaller than this are dropped (track beds, embankments)
MERGE_BELOW_KM2 = 0.35  # clusters smaller than this join the neighbour they share most border with
OPEN_LAND_KM2 = 1.0     # parks, forest, airfields, large industry bigger than this are open land, not clusters
CROSSING_MERGE = 70     # crossings closer than this count once
SIMPLIFY = 6            # output simplification tolerance
GAP_CLOSE = 25          # gaps narrower than about twice this are closed before cutting
DANGLE_REACH = 450      # a rail or canal line that stops short (tunnel portal) is extended this far to meet the next barrier

# BBBike "standard" grid -> WGS84 (affine from BBBike's Karte/Polar.pm).
_X0, _X1, _X2 = -780761.760862528, 67978.2421158527, -2285.59137120724
_Y0, _Y1, _Y2 = -5844741.03397902, 1214.24447469596, 111217.945663725
_INV = np.linalg.inv(np.array([[_X1, _X2], [_Y1, _Y2]]))


def to_wgs84(x, y, z=None):
    xs, ys = np.asarray(x, dtype=float), np.asarray(y, dtype=float)
    lon, lat = _INV @ np.vstack([xs - _X0, ys - _Y0])
    return lon, lat


def fetch(raw: pathlib.Path) -> None:
    raw.mkdir(parents=True, exist_ok=True)
    for name in FILES:
        dest = raw / name
        if not dest.exists():
            urllib.request.urlretrieve(BBBIKE + name, dest)


def records(path: pathlib.Path):
    """Yield (name, category, [(x, y), ...]) from a BBBike data file."""
    for line in path.read_text(encoding="latin-1").splitlines():
        if not line or line.startswith("#") or "\t" not in line:
            continue
        name, rest = line.split("\t", 1)
        parts = rest.split(" ")
        cat, coords = parts[0], []
        for c in parts[1:]:
            if "," in c:
                x, y = c.split(",")[:2]
                coords.append((float(x), float(y)))
        yield name, cat, coords


def tunnel(cat: str) -> bool:
    return "Tu" in cat.split("::", 1)[1] if "::" in cat else False


def polygon(coords):
    if len(coords) < 3:
        return None
    p = Polygon(coords)
    return p if p.is_valid else p.buffer(0)


def load(raw: pathlib.Path):
    city = unary_union([polygon(c) for n, cat, c in records(raw / "berlin") if cat.startswith("Z") and polygon(c)])
    districts = [(n, polygon(c)) for n, cat, c in records(raw / "berlin_ortsteile") if polygon(c)]

    lines = []  # (kind, name, LineString)
    for n, cat, c in records(raw / "sbahn"):
        base = cat.split("::")[0]
        if base in {"SA", "SB", "SC"} and not tunnel(cat) and len(c) > 1:
            lines.append(("rail", n, LineString(c)))
    for n, cat, c in records(raw / "rbahn"):
        base = cat.split("::")[0].rstrip(";")
        if base in {"R", "RA", "RB", "RC", "RG"} and not tunnel(cat) and len(c) > 1:
            lines.append(("rail", n, LineString(c)))
    for n, cat, c in records(raw / "wasserstrassen"):
        if cat.split("::")[0] in {"W1", "W2"} and not tunnel(cat) and len(c) > 1:
            lines.append(("water", n, LineString(c)))

    # Rivers, canals and lakes come as polygons (F:W*) in wasserstrassen; parks and land use in flaechen.
    water, open_parts = [], []
    for fname in ("wasserstrassen", "flaechen"):
        for n, cat, c in records(raw / fname):
            base = cat.split("|")[0].split("::")[0]
            p = polygon(c)
            if p is None:
                continue
            if base in {"F:W1", "F:W2"} or (base == "F:W" and p.area > 200_000):
                water.append((n, p))
            elif base in {"F:P", "F:Forest", "F:ex-Ae", "F:Ae", "F:Industrial"}:
                open_parts.append((base, n, p))

    streets = [(n, LineString(c)) for n, cat, c in records(raw / "strassen")
               if cat.split("::")[0] in {"HH", "H", "NH"} and len(c) > 1]
    return city, districts, lines, water, open_parts, streets


def open_land(open_parts, city):
    """Join touching park/forest/airfield/industry pieces; keep the large ones."""
    # Pieces with the same name (Tempelhofer Feld comes in several) are joined first, then near neighbours.
    by_name = defaultdict(list)
    for i, (_, name, p) in enumerate(open_parts):
        by_name[name or f"_{i}"].append(p)
    named = [unary_union([p.buffer(60) for p in ps]).buffer(-60) if len(ps) > 1 else ps[0] for ps in by_name.values()]
    merged = unary_union([p.buffer(15) for p in named]).buffer(-15)
    geoms = merged.geoms if isinstance(merged, MultiPolygon) else [merged]
    tree = STRtree([p for _, _, p in open_parts])
    out = []
    for g in geoms:
        g = g.intersection(city)
        if g.is_empty or g.area / 1e6 < OPEN_LAND_KM2:
            continue
        kinds = defaultdict(float)
        names = defaultdict(float)
        for i in tree.query(g):
            base, name, p = open_parts[i]
            a = p.intersection(g).area
            kinds[base] += a
            if name and not name.startswith("("):
                names[name] += a
        kind = max(kinds, key=kinds.get).split(":")[1].lower()
        kind = {"p": "park", "ex-ae": "airfield", "ae": "airport"}.get(kind, kind)
        name = max(names, key=names.get) if names else ""
        out.append({"kind": kind, "name": name, "geom": g})
    return out


def pieces(geom):
    return [g for g in (geom.geoms if hasattr(geom, "geoms") else [geom]) if isinstance(g, Polygon)]


def dangle_links(lines, other):
    """Extend loose line ends straight ahead until they meet another barrier, if that is close.

    Rail lines stop at tunnel portals (Yorckstrasse, Anhalter Bahnhof), which would leave
    the neighbourhoods on either side joined around the end of the line.
    """
    geoms = [l for _, _, l in lines]
    tree = STRtree(geoms)
    links = []
    for i, line in enumerate(geoms):
        for seg in getattr(line, "geoms", [line]):
            coords = list(seg.coords)
            if len(coords) < 2 or seg.length < 60:
                continue
            for end, back in ((coords[-1], seg.interpolate(seg.length - 40)), (coords[0], seg.interpolate(40))):
                pt = Point(end)
                if any(j != i and geoms[j].distance(pt) < 3 for j in tree.query(pt.buffer(3))):
                    continue  # joined to another line
                dx, dy = end[0] - back.x, end[1] - back.y
                norm = math.hypot(dx, dy) or 1
                ray = LineString([end, (end[0] + dx / norm * DANGLE_REACH, end[1] + dy / norm * DANGLE_REACH)])
                targets = other.difference(seg.buffer(LINE_BUFFER + 2))
                hit = ray.intersection(targets)
                if hit.is_empty:
                    continue
                d = min(pt.distance(g) for g in getattr(hit, "geoms", [hit]))
                if d > 1:
                    links.append(LineString([end, (end[0] + dx / norm * d, end[1] + dy / norm * d)]))
    return links


def clusters(city, lines, water, open_areas):
    base = unary_union(
        [l.buffer(LINE_BUFFER, cap_style="flat") for _, _, l in lines]
        + [p for _, p in water]
        + [o["geom"] for o in open_areas]
    )
    links = dangle_links(lines, base)
    print(f"linked {len(links)} loose line ends")
    cut = unary_union([base] + [l.buffer(LINE_BUFFER, cap_style="flat") for l in links])
    cut = cut.buffer(GAP_CLOSE).buffer(-GAP_CLOSE)  # close gaps at bridges and where data sets meet
    parts = [p for p in pieces(city.difference(cut)) if p.area / 1e6 >= MIN_PIECE_KM2]

    # Merge small pieces into the neighbour they share the longest edge with (gap-tolerant).
    changed = True
    while changed:
        changed = False
        parts.sort(key=lambda p: p.area)
        for i, small in enumerate(parts):
            if small.area / 1e6 >= MERGE_BELOW_KM2:
                break
            grown = small.buffer(LINE_BUFFER * 2 + 4)
            best, best_len = None, 0.0
            for j, other in enumerate(parts):
                if j == i:
                    continue
                shared = grown.intersection(other.boundary).length
                if shared > best_len:
                    best, best_len = j, shared
            if best is None:
                continue
            bridge = grown.intersection(parts[best].buffer(LINE_BUFFER * 2 + 4)).difference(cut)
            parts[best] = unary_union([parts[best], small, bridge]).buffer(0)
            if isinstance(parts[best], MultiPolygon):
                parts[best] = max(parts[best].geoms, key=lambda g: g.area)
            del parts[i]
            changed = True
            break
    return parts


def name_clusters(parts, districts):
    """Working name from the districts (Ortsteile) it covers; two names when a second covers 25% or more; numbered when repeated."""
    labelled = []
    for p in parts:
        shares = sorted(((p.intersection(d).area / p.area, n) for n, d in districts if p.intersects(d)), reverse=True)
        if not shares:
            name = "Berlin"
        elif len(shares) > 1 and shares[1][0] >= 0.25:  # two districts of real weight: name both
            name = f"{shares[0][1]} / {shares[1][1]}"
        else:
            name = shares[0][1]
        labelled.append([name, p])
    counts = defaultdict(int)
    for lab in labelled:
        counts[lab[0]] += 1
    seen = defaultdict(int)
    labelled.sort(key=lambda lp: (lp[0], -lp[1].centroid.y, lp[1].centroid.x))  # north to south
    for lab in labelled:
        if counts[lab[0]] > 1:
            seen[lab[0]] += 1
            lab[0] = f"{lab[0]} {seen[lab[0]]}"
    return labelled


def crossings(streets, lines, water):
    """Points where a main street passes a rail line or a canal or river (bridge or underpass)."""
    barrier_lines = [(k, n, l) for k, n, l in lines] + [("water", n, p.boundary) for n, p in water]
    tree = STRtree([l for _, _, l in barrier_lines])
    pts = []
    for sname, s in streets:
        for i in tree.query(s):
            kind, bname, l = barrier_lines[i]
            x = s.intersection(l)
            for g in getattr(x, "geoms", [x]):
                if isinstance(g, Point):
                    pts.append((g, sname, kind, bname))
    kept = []
    for pt, sname, kind, bname in pts:
        if all(pt.distance(k[0]) > CROSSING_MERGE for k in kept):
            kept.append((pt, sname, kind, bname))
    return kept


def wgs(geom):
    return shapely.transform(geom.simplify(SIMPLIFY, preserve_topology=True), lambda a: np.column_stack(to_wgs84(a[:, 0], a[:, 1])))


def rounded(obj):
    if isinstance(obj, float):
        return round(obj, 5)
    if isinstance(obj, (list, tuple)):
        return [rounded(o) for o in obj]
    if isinstance(obj, dict):
        return {k: rounded(v) for k, v in obj.items()}
    return obj


def feature(geom, props):
    return {"type": "Feature", "properties": props, "geometry": rounded(mapping(wgs(geom)))}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--raw", default=str(ROOT / ".cache" / "bbbike"))
    args = ap.parse_args()
    raw = pathlib.Path(args.raw)
    fetch(raw)

    city, districts, lines, water, open_parts, streets = load(raw)
    near = city.buffer(1500)  # BBBike rail runs far into Brandenburg; keep what touches the city
    lines = [(k, n, l.intersection(near)) for k, n, l in lines if l.intersects(near)]
    lines = [(k, n, l) for k, n, l in lines if not l.is_empty and l.length > 0]
    water = [(n, p.intersection(near)) for n, p in water if p.intersects(near)]
    open_areas = open_land(open_parts, city)
    parts = clusters(city, lines, water, open_areas)
    named = name_clusters(parts, districts)
    cross = crossings(streets, lines, water)

    feats = [feature(city.buffer(0).simplify(40), {"kind": "boundary", "name": "Berlin"})]
    for o in open_areas:
        feats.append(feature(o["geom"], {"kind": "open", "open": o["kind"], "name": o["name"],
                                         "area_km2": round(o["geom"].area / 1e6, 2)}))
    for n, p in water:
        if p.area > 20000:
            feats.append(feature(p, {"kind": "water", "name": n}))
    merged = defaultdict(list)
    for k, n, l in lines:
        merged[(k, n if k == "water" else "")].append(l)
    for (k, n), ls in merged.items():
        feats.append(feature(unary_union(ls), {"kind": "barrier", "barrier": k, "name": n}))
    for i, (name, p) in enumerate(sorted(named, key=lambda lp: (-lp[1].centroid.y, lp[1].centroid.x)), 1):
        cid = f"berlin-{i:03d}"
        feats.append(feature(p, {"kind": "cluster", "cid": cid, "name": name,
                                 "area_km2": round(p.area / 1e6, 2), "review": "pending"}))
        feats.append(feature(p.representative_point(), {"kind": "label", "cid": cid, "name": name,
                                                        "area_km2": round(p.area / 1e6, 2)}))
    for pt, sname, kind, bname in cross:
        feats.append(feature(pt, {"kind": "crossing", "street": sname, "barrier": kind, "over": bname}))

    out = {
        "type": "FeatureCollection",
        "properties": {
            "city": "Berlin",
            "built": __import__("datetime").date.today().isoformat(),
            "source": "BBBike data (github.com/eserte/bbbike), GPL-2. Motorways not yet included.",
            "params": {"line_buffer_m": LINE_BUFFER, "merge_below_km2": MERGE_BELOW_KM2, "open_land_km2": OPEN_LAND_KM2},
        },
        "features": feats,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")))
    kinds = defaultdict(int)
    for f in feats:
        kinds[f["properties"]["kind"]] += 1
    print(dict(kinds), f"{OUT.stat().st_size / 1024:.0f} KB")


if __name__ == "__main__":
    main()
