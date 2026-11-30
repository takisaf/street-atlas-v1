import "server-only";
import berlin from "@/public/policy/berlin.json";
import newYork from "@/public/policy/new-york.json";
import { rulesAt, type PolicyFile, type PolicyProps } from "./policy";
import type { Place } from "./types";

const FILES: PolicyFile[] = [berlin as unknown as PolicyFile, newYork as unknown as PolicyFile];

/** The policy rules that cover a street, across all pilot-city policy files. */
export function policyFor(p: Place): PolicyProps[] {
  if (p.lat == null || p.lon == null) return [];
  return FILES.flatMap((f) => (f.features.length ? rulesAt(f, p.lon!, p.lat!) : []));
}
