import { parse } from "node-html-parser";

/**
 * Reads the main photo of a project's own web page (the register's `source_url`), to suggest it for your approval.
 *
 *  - A city or agency site (see isOfficialHost) is credited to that site, and can go live once you approve it.
 *    The photo is usually still the city's copyright, so your approval of each one is the check.
 *  - Any other site (a news site, a blog) is held after your approval until `photo_pick_credit` says who took it
 *    and that you have permission to use it.
 *  - PDFs, pages with no main photo, and images that look like a logo, diagram, map or report cover are skipped.
 */

const UA = "StreetAtlasBot/1.0 (https://github.com/takisaf/street-atlas-v1)";

const OFFICIAL =
  /(^|\.)(gov|gob|gouv|govt|gv|gub)(\.[a-z]{2,3})?$|\.mil$|\.gc\.ca$|\.gov\.[a-z]{2}$|(^|\.)(city|council|municipality|ajuntament|ayuntamiento|stadt|ville|comune|gemeente|kommune)[.-]|\.(city|council)\./i;

/** City and agency sites the pattern above misses. OFFICIAL_SOURCE_HOSTS adds more, comma separated. */
const KNOWN_OFFICIAL = ["sfmta.com", "valencia.es", "paris.fr", "barcelona.cat", "vancouver.ca", "hackney.gov.uk", "walthamforest.gov.uk", "portland.gov", "cityofmadison.com", "berlin.de", "madrid.es", "laval.fr", "strasbourg.eu", "bogota.gov.co", "hel.fi", "dortmund.de", "wien.gv.at", "donostia.eus", "cabq.gov", "oaklandca.gov", "mib.sk", "mississauga.ca", "coventry.gov.uk", "manchester.gov.uk", "walldorf.de", "cityofadelaide.com.au", "yarracity.vic.gov.au", "npsp.sa.gov.au", "transport.vic.gov.au", "at.govt.nz", "pmnf.rj.gov.br", "wiesbaden.de", "tmr.qld.gov.au", "seoul.go.kr"];

export function isOfficialHost(host: string) {
  const extra = (process.env.OFFICIAL_SOURCE_HOSTS ?? "").split(",");
  const h = host.toLowerCase().replace(/^www\./, "");
  return OFFICIAL.test(h) || [...KNOWN_OFFICIAL, ...extra].map((e) => e.trim().toLowerCase().replace(/^www\./, "")).filter(Boolean).some((e) => h === e || h.endsWith(`.${e}`));
}

/** Words in an image's address or description that mean it isn't a street photo. */
const NOT_A_PHOTO =
  /(^|[^a-z])(logos?|icons?|favicon|sprite|avatar|placeholder|diagrams?|charts?|graphs?|infographics?|maps?|plans?|covers?|reports?|brochure|flyer|poster|banner|share-?image|og-default)([^a-z]|$)/i;

export type PagePhoto =
  | { ok: true; imageUrl: string; pageUrl: string; official: boolean; credit: string }
  | { ok: false; problem: string };

export async function projectPagePhoto(sourceUrl: string): Promise<PagePhoto> {
  let link: URL;
  try {
    link = new URL(sourceUrl.trim());
  } catch {
    return { ok: false, problem: "the project page link isn't a web link" };
  }
  if (/\.pdf($|\?)/i.test(link.pathname)) return { ok: false, problem: "the project page is a PDF" };

  const res = await fetch(link, { headers: { "user-agent": UA, accept: "text/html" }, redirect: "follow", signal: AbortSignal.timeout(15000) });
  if (!res.ok) return { ok: false, problem: `the project page returned ${res.status}` };
  const type = res.headers.get("content-type") ?? "";
  if (type.includes("pdf")) return { ok: false, problem: "the project page is a PDF" };
  if (!type.includes("html")) return { ok: false, problem: "the project page isn't a web page" };

  const doc = parse(await res.text());
  const meta = (sel: string) => doc.querySelector(sel)?.getAttribute("content")?.trim();
  const og = meta('meta[property="og:image:secure_url"]') || meta('meta[property="og:image"]') || meta('meta[name="twitter:image"]');
  if (!og) return { ok: false, problem: "the project page has no main photo" };
  const imageUrl = new URL(og, res.url).toString();
  const alt = meta('meta[property="og:image:alt"]') ?? "";
  if (/\.(svg|gif)($|\?)/i.test(imageUrl) || NOT_A_PHOTO.test(new URL(imageUrl).pathname) || NOT_A_PHOTO.test(alt)) {
    return { ok: false, problem: "the project page's main image looks like a logo, map or cover, not a street photo" };
  }

  const host = new URL(res.url).hostname.replace(/^www\./, "");
  const site = (meta('meta[property="og:site_name"]') || host).slice(0, 60);
  return { ok: true, imageUrl, pageUrl: res.url, official: isOfficialHost(host), credit: `${site} (project page)` };
}
