import Atlas from "@/components/Atlas";
import { getPlaces } from "@/lib/places";

export const revalidate = 3600;

export default async function Home() {
  const places = await getPlaces();
  return <Atlas places={places} token={process.env.NEXT_PUBLIC_MAPBOX_TOKEN ?? ""} />;
}
