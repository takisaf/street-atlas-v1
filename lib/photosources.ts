import { parse } from "node-html-parser";

/**
 * Finds photo candidates for a street, in order of preference:
 *   1. the source page itself, but only when it is a city or agency site (news photos belong to the publisher)
 *   2. Wikimedia Commons, by street name and city, then by kind of project and city, then by location
 *   3. Mapillary street-level photos taken at the street (only when MAPILLARY_TOKEN is set), CC BY-SA 4.0
 *   4. Flickr, the same way as Commons (only when FLICKR_API_KEY is set)
 * A photo from Commons or Flickr is kept only if its own words fit the project (see onTopic), and searches by
 * location run only where the row's coordinates mark the project, not just the city (see hasPreciseSpot).
 * Only licences that allow reuse on a public site are kept: CC0, public domain, CC BY, CC BY-SA.
 */

export type Candidate = {
  imageUrl: string; // what gets downloaded
  reviewUrl: string; // the link you open to review it; also what rejected.txt remembers (stable, unlike signed image links)
  pageUrl: string; // where a person can check the photo and its licence
  credit: string; // "Author / Site, Licence", shown under the photo
  from: "source" | "commons" | "mapillary" | "flickr";
};

export type Street = {
  street: string; // the register's name for the project, often not a real street name ("Smart Loading Zones")
  city: string;
  lat: string;
  lon: string;
  source_url: string;
  scope?: string; // "Street", "Citywide", "25 zones" ...
  layer?: string; // school, parklet, curb, calming, superblock, placemaking, furniture
};

/* ---------------- Is a photo about this street? ---------------- */

// What a photo of each kind of project shows. A photo is kept only if its title, description or
// categories mention one of these, so a search can't bring back a stock photo of beers or a museum.
const TOPIC: Record<string, string[]> = {
  school: ["school street", "school", "schulstrasse", "rue aux ecoles", "rues aux ecoles", "escola", "escuela", "colegio", "pupils"],
  parklet: ["parklet", "street seat", "streatery", "terrace", "patio"],
  curb: ["loading zone", "loading bay", "loading", "delivery", "curb", "kerb", "double parking", "parking"],
  calming: ["traffic calming", "crossing", "crosswalk", "zebra", "speed hump", "speed bump", "bump-out", "curb extension", "kerb extension", "raised", "wombat", "daylighting", "intersection", "bollard"],
  superblock: ["superblock", "superilla", "superilles", "kiezblock", "low traffic", "modal filter", "filter", "planter", "pedestrian"],
  placemaking: ["plaza", "piazza", "pedestrian", "square", "seating", "public space"],
  furniture: ["bench", "banc", "banco", "seating", "street furniture"],
};
// Words that show a photo is taken on a street, used for photos found by location.
const STREETISH = ["street", "avenue", "road", "boulevard", "lane", "rue", "calle", "carrer", "via ", "strasse", "crossing", "crosswalk", "sidewalk", "pavement", "intersection", "corner", "junction", "plaza", "square"];

const fold = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ß/g, "ss").toLowerCase();
const mentions = (text: string, words: string[]) => {
  const t = fold(text);
  return words.some((w) => t.includes(fold(w)));
};

/** True when the row's coordinates point at the project itself, not just the middle of the city. */
export function hasPreciseSpot(s: Street) {
  return /street|square|neighbou?rhood|^district$/i.test(s.scope ?? "Street");
}

/** Whether a photo's own words fit the project: its kind of project, or the street's own name. */
export function onTopic(text: string, s: Street, byLocation: boolean) {
  const topic = TOPIC[(s.layer ?? "").toLowerCase()] ?? [];
  if (mentions(text, topic)) return true;
  if (s.street && s.street.length > 4 && fold(text).includes(fold(s.street))) return true;
  return byLocation && hasPreciseSpot(s) && mentions(text, STREETISH);
}

const UA = "StreetAtlasBot/1.0 (https://github.com/takisaf/street-atlas-v1)";

async function get(url: string, headers: Record<string, string> = {}) {
  return fetch(url, { headers: { "user-agent": UA, accept: "*/*", ...headers }, redirect: "follow", signal: AbortSignal.timeout(15000) });
}

async function getJson(url: string, headers: Record<string, string> = {}): Promise<any> {
  const res = await get(url, headers);
  if (!res.ok) throw new Error(`${new URL(url).hostname} returned ${res.status}`);
  return res.json();
}

const strip = (html: string) => parse(html ?? "").text.replace(/\s+/g, " ").trim();
const cityName = (city: string) => city.replace(/\s*\(.*\)\s*$/, "").trim(); // "London (Hackney)" -> "London"

/* ---------------- 1. Source page (city and agency sites only) ---------------- */

const OFFICIAL =
  /(^|\.)(gov|gob|gouv|govt|gv|gub)(\.[a-z]{2,3})?$|\.mil$|\.gc\.ca$|\.gov\.[a-z]{2}$|(^|\.)(city|council|municipality|ajuntament|ayuntamiento|stadt|ville|comune|gemeente|kommune)[.-]|\.(city|council)\./i;

export function isOfficialHost(host: string) {
  const extra = (process.env.OFFICIAL_SOURCE_HOSTS ?? "")
    .split(",")
    .map((h) => h.trim().toLowerCase().replace(/^www\./, ""))
    .filter(Boolean);
  const h = host.toLowerCase().replace(/^www\./, "");
  return OFFICIAL.test(h) || extra.some((e) => h === e || h.endsWith(`.${e}`));
}

async function fromSourcePage(pageUrl: string): Promise<Candidate[]> {
  const host = new URL(pageUrl).hostname;
  if (!isOfficialHost(host)) return [];
  const res = await get(pageUrl);
  if (!res.ok || !(res.headers.get("content-type") ?? "").includes("html")) return [];
  const doc = parse(await res.text());
  const urls = new Set<string>();
  const meta = (sel: string) => doc.querySelector(sel)?.getAttribute("content");
  for (const m of [meta('meta[property="og:image:secure_url"]'), meta('meta[property="og:image"]'), meta('meta[name="twitter:image"]')]) {
    if (m) urls.add(new URL(m, res.url).toString());
  }
  for (const img of doc.querySelectorAll("article img, main img, img")) {
    const src = img.getAttribute("src") ?? "";
    const w = Number(img.getAttribute("width") ?? 0);
    if (src && !src.startsWith("data:") && !/logo|icon|sprite|avatar|banner|\.svg/i.test(src) && (w === 0 || w >= 600)) {
      urls.add(new URL(src, res.url).toString());
    }
    if (urls.size >= 6) break;
  }
  const site = host.replace(/^www\./, "");
  return [...urls].map((imageUrl) => ({ imageUrl, reviewUrl: imageUrl, pageUrl, credit: `${site} (source page)`, from: "source" as const }));
}

/* ---------------- 2. Wikimedia Commons ---------------- */

const COMMONS = "https://commons.wikimedia.org/w/api.php";

function licenceOk(name: string) {
  const n = name.toLowerCase();
  if (/\bnc\b|\bnd\b|non-?commercial|no ?deriv/.test(n)) return false;
  return /^cc0|public domain|^pd\b|^pdm|^cc[ -]by(-sa)?[ -]\d/.test(n);
}

async function commonsPages(params: Record<string, string>, keep: (text: string) => boolean): Promise<Candidate[]> {
  const q = new URLSearchParams({
    action: "query",
    format: "json",
    prop: "imageinfo",
    iiprop: "url|extmetadata|size|mime",
    iiurlwidth: "1600",
    ...params,
  });
  const data = await getJson(`${COMMONS}?${q}`);
  const pages = Object.values<any>(data?.query?.pages ?? {}).sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  const out: Candidate[] = [];
  for (const p of pages) {
    const info = p.imageinfo?.[0];
    if (!info || !/^image\/(jpeg|png|webp)$/.test(info.mime) || (info.width ?? 0) < 1000) continue;
    const md = info.extmetadata ?? {};
    const words = [p.title, md.ObjectName?.value, md.ImageDescription?.value, md.Categories?.value].map((v) => strip(String(v ?? ""))).join(" | ");
    if (!keep(words)) continue;
    const licence = strip(md.LicenseShortName?.value ?? "");
    if (!licenceOk(licence)) continue;
    const author = strip(md.Artist?.value ?? "") || "Unknown author";
    const imageUrl = info.thumburl || info.url;
    out.push({
      imageUrl,
      reviewUrl: imageUrl,
      pageUrl: info.descriptionurl,
      credit: `${author.slice(0, 80)} / Wikimedia Commons, ${licence}`,
      from: "commons",
    });
  }
  return out;
}

async function fromCommons(s: Street): Promise<Candidate[]> {
  const out: Candidate[] = [];
  const city = cityName(s.city);
  const search = (text: string) =>
    commonsPages({ generator: "search", gsrsearch: `${text} ${city} filetype:bitmap`, gsrnamespace: "6", gsrlimit: "15" }, (w) => onTopic(w, s, false));
  if (s.street) out.push(...(await search(`"${s.street}"`)));
  // The register's name is often the project's, not a street's, so also search by kind of project in the city.
  for (const word of (TOPIC[(s.layer ?? "").toLowerCase()] ?? []).slice(0, 2)) out.push(...(await search(`"${word}"`)));
  const lat = Number(s.lat), lon = Number(s.lon);
  // Search by location only where the coordinates mark the project itself; a city's centre point brings back
  // whatever was photographed downtown.
  if (hasPreciseSpot(s) && Number.isFinite(lat) && Number.isFinite(lon) && (lat || lon)) {
    out.push(
      ...(await commonsPages(
        { generator: "geosearch", ggscoord: `${lat}|${lon}`, ggsradius: "250", ggsnamespace: "6", ggslimit: "15" },
        (w) => onTopic(w, s, true),
      )),
    );
  }
  return out;
}

/* ---------------- 3. Mapillary ---------------- */

const BOX = 0.0015; // about 150 m each way

async function fromMapillary(s: Street): Promise<Candidate[]> {
  const token = process.env.MAPILLARY_TOKEN;
  const lat = Number(s.lat), lon = Number(s.lon);
  // Street-level photos are only worth it where the coordinates mark the project, not a city's centre.
  if (!token || !hasPreciseSpot(s) || !Number.isFinite(lat) || !Number.isFinite(lon) || (!lat && !lon)) return [];
  const q = new URLSearchParams({
    fields: "id,thumb_2048_url,captured_at,creator,is_pano,computed_geometry,geometry",
    bbox: [lon - BOX, lat - BOX, lon + BOX, lat + BOX].map((n) => n.toFixed(6)).join(","),
    limit: "200",
  });
  const data = await getJson(`https://graph.mapillary.com/images?${q}`, { authorization: `OAuth ${token}` });
  const dist = (img: any) => {
    const [x, y] = (img.computed_geometry ?? img.geometry)?.coordinates ?? [lon, lat];
    return Math.hypot((x - lon) * Math.cos((lat * Math.PI) / 180), y - lat);
  };
  return ((data?.data ?? []) as any[])
    .filter((img) => img.thumb_2048_url && !img.is_pano) // 360 photos look distorted as a flat cover
    .sort((a, b) => dist(a) - dist(b) || (b.captured_at ?? 0) - (a.captured_at ?? 0)) // closest first, then newest
    .slice(0, 5)
    .map((img) => {
      const pageUrl = `https://www.mapillary.com/app/?pKey=${img.id}`;
      return {
        imageUrl: img.thumb_2048_url,
        reviewUrl: pageUrl,
        pageUrl,
        credit: `${(img.creator?.username || "Unknown author").slice(0, 80)} / Mapillary, CC BY-SA 4.0`,
        from: "mapillary" as const,
      };
    });
}

/* ---------------- 4. Flickr ---------------- */

const FLICKR_LICENCES: Record<string, string> = {
  "4": "CC BY 2.0",
  "5": "CC BY-SA 2.0",
  "7": "No known copyright restrictions",
  "8": "United States Government Work",
  "9": "CC0 1.0",
  "10": "Public Domain Mark",
};

async function flickrSearch(key: string, params: Record<string, string>, keep: (text: string) => boolean): Promise<Candidate[]> {
  const q = new URLSearchParams({
    method: "flickr.photos.search",
    api_key: key,
    format: "json",
    nojsoncallback: "1",
    license: Object.keys(FLICKR_LICENCES).join(","),
    content_types: "0",
    media: "photos",
    extras: "url_b,url_l,owner_name,license,tags",
    per_page: "15",
    sort: "relevance",
    ...params,
  });
  const data = await getJson(`https://api.flickr.com/services/rest/?${q}`);
  return (data?.photos?.photo ?? [])
    .filter((p: any) => (p.url_l || p.url_b) && FLICKR_LICENCES[String(p.license)] && keep(`${p.title ?? ""} | ${p.tags ?? ""}`))
    .map((p: any) => ({
      imageUrl: p.url_l || p.url_b,
      reviewUrl: p.url_l || p.url_b,
      pageUrl: `https://www.flickr.com/photos/${p.owner}/${p.id}`,
      credit: `${(p.ownername || "Unknown author").slice(0, 80)} / Flickr, ${FLICKR_LICENCES[String(p.license)]}`,
      from: "flickr" as const,
    }));
}

async function fromFlickr(s: Street): Promise<Candidate[]> {
  const key = process.env.FLICKR_API_KEY;
  if (!key) return [];
  const out: Candidate[] = [];
  const city = cityName(s.city);
  const byText = (w: string) => onTopic(w, s, false);
  if (s.street) out.push(...(await flickrSearch(key, { text: `${s.street} ${city}` }, byText)));
  for (const word of (TOPIC[(s.layer ?? "").toLowerCase()] ?? []).slice(0, 2)) out.push(...(await flickrSearch(key, { text: `${word} ${city}` }, byText)));
  const lat = Number(s.lat), lon = Number(s.lon);
  if (hasPreciseSpot(s) && Number.isFinite(lat) && Number.isFinite(lon) && (lat || lon)) {
    out.push(...(await flickrSearch(key, { lat: String(lat), lon: String(lon), radius: "0.3", radius_units: "km" }, (w) => onTopic(w, s, true))));
  }
  return out;
}

/* ---------------- All sources ---------------- */

/** Candidates in order of preference, without duplicates and without any already rejected. */
export async function findCandidates(s: Street, rejected: Set<string>): Promise<Candidate[]> {
  const out: Candidate[] = [];
  const seen = new Set<string>();
  const tries: (() => Promise<Candidate[]>)[] = [
    () => (s.source_url ? fromSourcePage(s.source_url) : Promise.resolve([])),
    () => fromCommons(s),
    () => fromMapillary(s),
    () => fromFlickr(s),
  ];
  for (const t of tries) {
    let found: Candidate[] = [];
    try {
      found = await t();
    } catch {
      continue; // one source failing should not stop the others
    }
    for (const c of found) {
      if (seen.has(c.reviewUrl) || rejected.has(c.reviewUrl) || rejected.has(c.imageUrl)) continue;
      seen.add(c.reviewUrl);
      out.push(c);
    }
  }
  return out;
}

/** Downloads a candidate. Returns null for tiny placeholders, huge files and anything that isn't a photo. */
export async function download(c: Candidate): Promise<Buffer | null> {
  const res = await get(c.imageUrl);
  const mime = res.headers.get("content-type") ?? "";
  if (!res.ok || !mime.startsWith("image/") || mime.includes("svg")) return null;
  const data = Buffer.from(await res.arrayBuffer());
  if (data.length < 20000 || data.length > 15 * 1024 * 1024) return null;
  return data;
}
