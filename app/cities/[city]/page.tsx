import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getLenses, getPlaces } from "@/lib/places";
import { SITE_URL } from "@/lib/record";
import { cityName } from "@/lib/taxonomy";
import { citySlug } from "@/lib/lists";
import StreetTable from "@/components/StreetTable";

export const revalidate = 3600;
export const dynamicParams = true;
type Props = { params: Promise<{ city: string }> };

export async function generateStaticParams() {
  return [...new Set((await getPlaces()).map((p) => citySlug(p.city)))].map((city) => ({ city }));
}

async function cityData(slug: string) {
  const places = (await getPlaces()).filter((p) => citySlug(p.city) === slug);
  return { places, name: places[0] ? cityName(places[0].city) : "", country: places[0]?.country ?? "" };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { city } = await params;
  const { places, name, country } = await cityData(city);
  if (!places.length) return {};
  return {
    title: `Street changes in ${name}`,
    description: `${places.length} street interventions in ${name}, ${country}, with sourced, graded results.`,
    alternates: { canonical: `${SITE_URL}/cities/${city}` },
  };
}

export default async function CityPage({ params }: Props) {
  const { city } = await params;
  const [{ places, name, country }, lenses] = await Promise.all([cityData(city), getLenses()]);
  if (!places.length) notFound();
  return (
    <main className="listpage">
      <div className="crumb"><a href="/">Atlas</a><span>/</span><span>Cities</span></div>
      <h1>{name}</h1>
      <p className="lede">{places.length} {places.length === 1 ? "street" : "streets"} in {name}, {country}.</p>
      <StreetTable places={places} lenses={lenses} showCity={false} />
    </main>
  );
}
