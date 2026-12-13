export type Lens = "family" | "evidence" | "status";

/** about: the category's one-line definition, from the Categories tab of the Sheet. */
export type KeyDef = { label: string; color: string; hollow?: boolean; about?: string };
export type Lenses = Record<Lens, { label: string; keys: Record<string, KeyDef> }>;

/** Defaults. The Categories tab of the Sheet overrides names, colours and definitions (see getLenses). */
export const LENSES: Lenses = {
  family: {
    label: "Layer",
    keys: {
      school: { label: "School streets", color: "#e8590c", about: "Streets outside schools closed, timed or calmed for the journey to school" },
      calming: { label: "Traffic calming", color: "#d9a400", about: "Physical speed and crossing measures: humps, raised and wombat crossings, kerb extensions, daylighting, quick-build safety" },
      parklet: { label: "Parklets", color: "#2f9e44", about: "Kerbside parking spaces turned into seating or greenery, run by a business or the community" },
      superblock: { label: "Superblocks", color: "#9c36b5", about: "Area-wide traffic filtering: superblocks, low-traffic neighbourhoods, Kiezblocks" },
      furniture: { label: "Street furniture", color: "#8d5a3b", about: "Benches, seating and other fixed street furniture" },
      curb: { label: "Curb design", color: "#2b7de9", about: "How the kerbside is allocated and managed: loading bays, short-stay parking, pricing, enforcement and monitoring technology" },
      placemaking: { label: "Placemaking", color: "#d6336c", about: "Road space turned into places to stay: pocket plazas, open squares, pedestrianised streets, seasonal street seating" },
    },
  },
  evidence: {
    label: "Evidence",
    keys: {
      measured: { label: "Outcome measured", color: "#0b7a52" },
      survey: { label: "Survey or opinion", color: "#e0a106" },
      outputs: { label: "Outputs only", color: "#7b8794" },
      none: { label: "No result yet", color: "#9aa2a9", hollow: true },
    },
  },
  status: {
    label: "Status",
    keys: {
      pilot: { label: "Pilot", color: "#2b7de9" },
      permanent: { label: "Permanent", color: "#17191b" },
      program: { label: "Citywide programme", color: "#7048e8" },
      proposed: { label: "Proposed or baseline", color: "#9aa2a9", hollow: true },
      contested: { label: "Contested", color: "#f08c00" },
      reversed: { label: "Reversed or refused", color: "#e4002b" },
    },
  },
};

export const keyDef = (lens: Lens, key: string, lenses: Lenses = LENSES): KeyDef =>
  lenses[lens].keys[key] ?? { label: key || "Unknown", color: "#9aa2a9", hollow: true };

/** Strip a borough in brackets: "London (Hackney)" -> "London" */
export const cityName = (city: string) => city.replace(/\s*\(.*\)$/, "");
