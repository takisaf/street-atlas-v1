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
      planned: { label: "Planned", color: "#9aa2a9", hollow: true },
      trial: { label: "Trial", color: "#2b7de9" },
      permanent: { label: "Permanent", color: "#17191b" },
    },
  },
};

/**
 * Statuses: four stages a project moves through. Only the first three show on the site;
 * a removed street stays in the register (with its date and the reason in its result) but is hidden.
 */
export const STATUSES = ["planned", "trial", "permanent", "removed"] as const;
export type Status = (typeof STATUSES)[number];
export const SITE_STATUSES: readonly string[] = ["planned", "trial", "permanent"];

/** Older register values, still written by older rows and tools, mapped to the four stages. */
const OLD_STATUS: Record<string, Status> = {
  proposed: "planned",
  baseline: "planned",
  pilot: "trial",
  temporary: "trial",
  contested: "trial", // contested can happen at any stage; without more to go on, treat it as a trial
  program: "permanent",
  programme: "permanent",
  reversed: "removed",
  refused: "removed",
};

/** Any register value to one of the four stages. An empty or unknown value is kept as it is. */
export function normalizeStatus(raw: string): string {
  const s = (raw ?? "").trim().toLowerCase();
  return (STATUSES as readonly string[]).includes(s) ? s : OLD_STATUS[s] ?? s;
}

export const keyDef = (lens: Lens, key: string, lenses: Lenses = LENSES): KeyDef =>
  lenses[lens].keys[key] ?? { label: key || "Unknown", color: "#9aa2a9", hollow: true };

/** Strip a borough in brackets: "London (Hackney)" -> "London" */
export const cityName = (city: string) => city.replace(/\s*\(.*\)$/, "");
