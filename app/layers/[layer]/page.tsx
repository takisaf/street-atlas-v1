import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getLenses, getPlaces } from "@/lib/places";
import { LAYER_TERMS, SITE_URL } from "@/lib/record";
import StreetTable from "@/components/StreetTable";

export const revalidate = 3600;
export const dynamicParams = true;
type Props = { params: Promise<{ layer: string }> };

export async function generateStaticParams() {
  return Object.keys((await getLenses()).family.keys).map((layer) => ({ layer }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { layer } = await params;
  const d = (await getLenses()).family.keys[layer];
  if (!d) return {};
  return {
    title: `${d.label}: examples from cities worldwide`,
    description: `${d.label} from the Street Atlas, each with sourced, graded results. Also known as ${(LAYER_TERMS[layer] ?? []).slice(1, 5).join(", ")}.`,
    alternates: { canonical: `${SITE_URL}/layers/${layer}` },
  };
}

export default async function LayerPage({ params }: Props) {
  const { layer } = await params;
  const [places, lenses] = await Promise.all([getPlaces(), getLenses()]);
  const d = lenses.family.keys[layer];
  if (!d) notFound();
  const list = places.filter((p) => p.family === layer).sort((a, b) => (b.results?.length ?? 0) - (a.results?.length ?? 0));
  return (
    <main className="listpage">
      <div className="crumb"><a href="/">Atlas</a><span>/</span><span>Layers</span></div>
      <h1>{d.label}</h1>
      <p className="lede">{list.length} {list.length === 1 ? "street" : "streets"} in the atlas, strongest evidence first.</p>
      <p className="sub">Also known as: {(LAYER_TERMS[layer] ?? []).join(", ")}</p>
      {list.length ? <StreetTable places={list} lenses={lenses} showLayer={false} /> : <p>No streets in this layer yet.</p>}
    </main>
  );
}
