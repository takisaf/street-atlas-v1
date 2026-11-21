import { parse } from "node-html-parser";

const UA = "Mozilla/5.0 (compatible; StreetAtlasBot/1.0; +https://github.com/)";
const MAX_BYTES = 15 * 1024 * 1024;

async function get(url: string) {
  return fetch(url, { headers: { "user-agent": UA, accept: "*/*" }, redirect: "follow", signal: AbortSignal.timeout(15000) });
}

/**
 * Finds the image a page offers for link previews (og:image / twitter:image),
 * falling back to the first large-looking <img>. Returns null for PDFs and pages without one.
 */
export async function fetchPreviewImage(pageUrl: string): Promise<{ data: Buffer; mime: string; imageUrl: string } | null> {
  const res = await get(pageUrl);
  if (!res.ok) throw new Error(`Source returned ${res.status}`);
  const type = res.headers.get("content-type") ?? "";
  if (!type.includes("html")) return null; // PDFs and documents: add the photo by hand

  const doc = parse(await res.text());
  const meta = (sel: string) => doc.querySelector(sel)?.getAttribute("content");
  let candidate =
    meta('meta[property="og:image:secure_url"]') ||
    meta('meta[property="og:image"]') ||
    meta('meta[name="twitter:image"]') ||
    meta('meta[name="twitter:image:src"]');
  if (!candidate) {
    const img = doc.querySelectorAll("article img, main img, img").find((i) => {
      const w = Number(i.getAttribute("width") ?? 0);
      const src = i.getAttribute("src") ?? "";
      return src && !/logo|icon|sprite|avatar|\.svg/i.test(src) && (w === 0 || w >= 600);
    });
    candidate = img?.getAttribute("src");
  }
  if (!candidate) return null;

  const imageUrl = new URL(candidate, res.url).toString();
  const img = await get(imageUrl);
  const mime = img.headers.get("content-type") ?? "";
  if (!img.ok || !mime.startsWith("image/") || mime.includes("svg")) return null;
  const data = Buffer.from(await img.arrayBuffer());
  if (data.length > MAX_BYTES || data.length < 8000) return null; // skip huge files and tiny placeholders
  return { data, mime, imageUrl };
}
