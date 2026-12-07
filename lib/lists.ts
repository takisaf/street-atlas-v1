import { cityName } from "./taxonomy";
import type { Place } from "./types";

export const citySlug = (city: string) =>
  cityName(city).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** The single strongest result to show in a list: a Measured one first. */
export const headline = (p: Place) =>
  (p.results ?? []).find((r) => r.grade === "Measured") ?? (p.results ?? [])[0];
