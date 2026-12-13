import { parse } from "node-html-parser";

/**
 * Turns the photo link you put in `photo_pick` into something the photo run can download and credit.
 *
 *  - Wikimedia Commons (a File: page, a Wikipedia media viewer link, or an upload.wikimedia.org image):
 *    author and licence are read from Commons itself.
 *  - Flickr photo pages (when FLICKR_API_KEY is set): owner and licence are read from Flickr.
 *  - Mapillary (a link with pKey=, when MAPILLARY_TOKEN is set): CC BY-SA 4.0, credited to the uploader.
 *  - A Google Drive file link: the file is read through the Drive account the site already uses.
 *  - Any other image or web page (its og:image): the licence can't be checked, so `photo_pick_credit` must say
 *    who took it and on what terms, or the photo is held.
 *
 * Licences that don't allow reuse on this site (non-commercial, no-derivatives) are refused. `photo_pick_credit`,
 * when filled, always replaces the credit read from the source.
 */

export type Resolved =
  | { ok: true; imageUrl?: string; driveFileId?: string; pageUrl: string; credit: string; from: string }
  | { ok: false; problem: string };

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

export function licenceOk(name: string) {
  const n = name.toLowerCase();
  if (/\bnc\b|\bnd\b|non-?commercial|no ?deriv/.test(n)) return false;
  return /^cc0|public domain|^pd\b|^pdm|^cc[ -]by(-sa)?[ -]\d|no known copyright|government work/.test(n);
}

/* ---------------- Which kind of link is it? ---------------- */

/** The Commons file title ("File:Name.jpg") a link points at, or null. */
export function commonsTitle(link: URL): string | null {
  const media = decodeURIComponent(link.hash).match(/#\/media\/(File:.+)$/);
  if (media) return media[1].replace(/_/g, " ");
  if (/(^|\.)(wikimedia|wikipedia)\.org$/.test(link.hostname)) {
    const wiki = decodeURIComponent(link.pathname).match(/^\/wiki\/(File:.+)$/);
    if (wiki) return wiki[1].replace(/_/g, " ");
  }
  if (link.hostname === "upload.wikimedia.org") {
    // /wikipedia/commons/a/ab/Name.jpg  or  /wikipedia/commons/thumb/a/ab/Name.jpg/1920px-Name.jpg
    const m = decodeURIComponent(link.pathname).match(/^\/wikipedia\/commons\/(?:thumb\/)?[0-9a-f]\/[0-9a-f]{2}\/([^/]+)/);
    if (m) return `File:${m[1].replace(/_/g, " ")}`;
  }
  return null;
}

export function flickrPhotoId(link: URL): string | null {
  if (!/(^|\.)flickr\.com$/.test(link.hostname)) return null;
  return link.pathname.match(/^\/photos\/[^/]+\/(\d+)/)?.[1] ?? null;
}

export function mapillaryId(link: URL): string | null {
  if (!/(^|\.)mapillary\.com$/.test(link.hostname)) return null;
  return link.searchParams.get("pKey") ?? link.pathname.match(/^\/(?:app\/)?(?:image\/)?(\d{6,})$/)?.[1] ?? null;
}

export function driveFileId(link: URL): string | null {
  if (link.hostname !== "drive.google.com" && link.hostname !== "docs.google.com") return null;
  return link.pathname.match(/\/file\/d\/([\w-]{10,})/)?.[1] ?? link.searchParams.get("id");
}

/* ---------------- Sources ---------------- */

async function fromCommons(title: string): Promise<Resolved> {
  const q = new URLSearchParams({
    action: "query",
    format: "json",
    titles: title,
    prop: "imageinfo",
    iiprop: "url|extmetadata|size|mime",
    iiurlwidth: "2400",
  });
  const data = await getJson(`https://commons.wikimedia.org/w/api.php?${q}`);
  const page = Object.values<any>(data?.query?.pages ?? {})[0];
  const info = page?.imageinfo?.[0];
  if (!info) return { ok: false, problem: "Commons has no file by that name" };
  const md = info.extmetadata ?? {};
  const licence = strip(md.LicenseShortName?.value ?? "");
  if (!licenceOk(licence)) return { ok: false, problem: `licence "${licence || "unknown"}" doesn't allow use on the site` };
  const author = strip(md.Artist?.value ?? "") || "Unknown author";
  return { ok: true, imageUrl: info.thumburl || info.url, pageUrl: info.descriptionurl, credit: `${author.slice(0, 80)} / Wikimedia Commons, ${licence}`, from: "Commons" };
}

const FLICKR_LICENCES: Record<string, string> = {
  "4": "CC BY 2.0",
  "5": "CC BY-SA 2.0",
  "7": "No known copyright restrictions",
  "8": "United States Government Work",
  "9": "CC0 1.0",
  "10": "Public Domain Mark",
};

async function fromFlickr(id: string, key: string, pageUrl: string): Promise<Resolved> {
  const call = (method: string) =>
    getJson(`https://api.flickr.com/services/rest/?${new URLSearchParams({ method, api_key: key, photo_id: id, format: "json", nojsoncallback: "1" })}`);
  const info = await call("flickr.photos.getInfo");
  if (info.stat !== "ok") return { ok: false, problem: "Flickr can't find that photo, or it is private" };
  const licence = FLICKR_LICENCES[String(info.photo.license)];
  if (!licence) return { ok: false, problem: "the Flickr licence doesn't allow use on the site (all rights reserved, non-commercial or no-derivatives)" };
  const sizes = (await call("flickr.photos.getSizes"))?.sizes?.size ?? [];
  const best = [...sizes].filter((s: any) => Number(s.width) <= 2400).sort((a: any, b: any) => Number(b.width) - Number(a.width))[0];
  if (!best) return { ok: false, problem: "Flickr offers no download of that photo" };
  const owner = info.photo.owner?.realname || info.photo.owner?.username || "Unknown author";
  return { ok: true, imageUrl: best.source, pageUrl, credit: `${owner.slice(0, 80)} / Flickr, ${licence}`, from: "Flickr" };
}

async function fromMapillary(id: string, token: string): Promise<Resolved> {
  const img = await getJson(`https://graph.mapillary.com/${id}?fields=thumb_2048_url,creator`, { authorization: `OAuth ${token}` });
  if (!img?.thumb_2048_url) return { ok: false, problem: "Mapillary has no image with that key" };
  const pageUrl = `https://www.mapillary.com/app/?pKey=${id}`;
  return { ok: true, imageUrl: img.thumb_2048_url, pageUrl, credit: `${(img.creator?.username || "Unknown author").slice(0, 80)} / Mapillary, CC BY-SA 4.0`, from: "Mapillary" };
}

/** Any other link: the image itself, or the og:image of a web page. */
async function fromOtherSite(link: URL): Promise<{ imageUrl: string } | { problem: string }> {
  const res = await get(link.toString());
  if (!res.ok) return { problem: `the link returned ${res.status}` };
  const type = res.headers.get("content-type") ?? "";
  if (type.startsWith("image/")) return { imageUrl: res.url };
  if (!type.includes("html")) return { problem: "the link is neither an image nor a web page" };
  const doc = parse(await res.text());
  const meta = (sel: string) => doc.querySelector(sel)?.getAttribute("content");
  const og = meta('meta[property="og:image:secure_url"]') || meta('meta[property="og:image"]') || meta('meta[name="twitter:image"]');
  if (!og) return { problem: "the page has no main photo; paste the link of the image itself" };
  return { imageUrl: new URL(og, res.url).toString() };
}

/* ---------------- The pick ---------------- */

export async function resolvePick(pick: string, manualCredit: string): Promise<Resolved> {
  let link: URL;
  try {
    link = new URL(pick.trim());
    if (!/^https?:$/.test(link.protocol)) throw new Error();
  } catch {
    return { ok: false, problem: "photo_pick is not a web link" };
  }
  const credit = manualCredit.trim();
  const withCredit = (r: Resolved): Resolved => (r.ok && credit ? { ...r, credit } : r);

  const title = commonsTitle(link);
  if (title) return withCredit(await fromCommons(title));

  const flickrId = flickrPhotoId(link);
  if (flickrId && process.env.FLICKR_API_KEY) return withCredit(await fromFlickr(flickrId, process.env.FLICKR_API_KEY, link.toString()));

  const mlyId = mapillaryId(link);
  if (mlyId && process.env.MAPILLARY_TOKEN) return withCredit(await fromMapillary(mlyId, process.env.MAPILLARY_TOKEN));

  const needCredit = { ok: false as const, problem: "add who took the photo and its licence in photo_pick_credit; it can't be read from this site" };
  const driveId = driveFileId(link);
  if (driveId) return credit ? { ok: true, driveFileId: driveId, pageUrl: link.toString(), credit, from: "Drive" } : needCredit;

  if (!credit) return needCredit;
  const other = await fromOtherSite(link);
  if ("problem" in other) return { ok: false, problem: other.problem };
  return { ok: true, imageUrl: other.imageUrl, pageUrl: link.toString(), credit, from: link.hostname.replace(/^www\./, "") };
}

/** Downloads an image. Returns null for tiny placeholders, huge files and anything that isn't a photo. */
export async function download(imageUrl: string): Promise<Buffer | null> {
  const res = await get(imageUrl);
  const mime = res.headers.get("content-type") ?? "";
  if (!res.ok || !mime.startsWith("image/") || mime.includes("svg")) return null;
  const data = Buffer.from(await res.arrayBuffer());
  if (data.length < 20000 || data.length > 15 * 1024 * 1024) return null;
  return data;
}
