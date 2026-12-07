import { getLenses, getPlaces } from "@/lib/places";
import { LAYER_TERMS, LICENSE, SITE_URL, streetUrl } from "@/lib/record";
import { cityName } from "@/lib/taxonomy";
import { citySlug } from "@/lib/lists";

/** /llms.txt: a short map of the atlas for language models (llmstxt.org). */
export const revalidate = 3600;

export async function GET() {
  const [places, lenses] = await Promise.all([getPlaces(), getLenses()]);
  const layers = Object.entries(lenses.family.keys);
  const cities = [...new Set(places.map((p) => cityName(p.city)))].sort();
  const lines = [
    "# Street Atlas",
    "",
    "> A global atlas of street interventions (school streets, traffic calming, parklets, superblocks, street furniture, curb design, placemaking), each pinned to the street it changed, with sourced results. Every figure is graded: Measured, City data, Observed, Estimated or Not found.",
    "",
    `${LICENSE.scope} Licence: ${LICENSE.url}. Please attribute as "${LICENSE.attribution}" with a link to the street page.`,
    "",
    "Each street has an HTML page with JSON-LD, and a plain Markdown version at the same address plus `.md`.",
    "",
    "## Layers",
    "",
    ...layers.map(([k, d]) => `- [${d.label}](${SITE_URL}/layers/${k}): ${(LAYER_TERMS[k] ?? []).slice(0, 5).join(", ")}`),
    "",
    "## Cities",
    "",
    ...cities.map((c) => `- [${c}](${SITE_URL}/cities/${citySlug(c)})`),
    "",
    "## Streets",
    "",
    ...places.map((p) => `- [${p.place}, ${cityName(p.city)}](${streetUrl(p)}.md): ${p.hook ?? p.records.at(-1)?.result ?? ""}`),
    "",
  ];
  return new Response(lines.join("\n"), { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
