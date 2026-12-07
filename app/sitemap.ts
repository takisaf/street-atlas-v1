import type { MetadataRoute } from "next";
import { getLenses, getPlaces } from "@/lib/places";
import { SITE_URL, streetUrl, verifiedDate } from "@/lib/record";
import { cityName } from "@/lib/taxonomy";
import { citySlug } from "@/lib/lists";

export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [places, lenses] = await Promise.all([getPlaces(), getLenses()]);
  const latest = places.map(verifiedDate).filter(Boolean).sort().at(-1);
  return [
    { url: SITE_URL, lastModified: latest },
    { url: `${SITE_URL}/llms.txt`, lastModified: latest },
    ...Object.keys(lenses.family.keys).map((k) => ({ url: `${SITE_URL}/layers/${k}`, lastModified: latest })),
    ...[...new Set(places.map((p) => cityName(p.city)))].map((c) => ({ url: `${SITE_URL}/cities/${citySlug(c)}`, lastModified: latest })),
    ...places.map((p) => ({ url: streetUrl(p), lastModified: verifiedDate(p) || p.records.at(-1)?.date || undefined })),
  ];
}
