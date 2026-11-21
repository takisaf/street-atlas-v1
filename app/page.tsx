import Atlas from "@/components/Atlas";
import { getLenses, getPlaces } from "@/lib/places";

export const revalidate = 3600;

export default async function Home() {
  const [places, lenses] = await Promise.all([getPlaces(), getLenses()]);
  return <Atlas places={places} lenses={lenses} token={process.env.NEXT_PUBLIC_MAPBOX_TOKEN ?? ""} />;
}
