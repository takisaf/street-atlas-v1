export type AtlasRecord = {
  date: string;
  type: string;
  serves: string;
  result: string;
  link: string;
};

export type Photo = { url: string; credit: string; source: string };

/** How solid a figure is. Shown on every figure, on the page and in the data. */
export type Grade = "Measured" | "City data" | "Observed" | "Estimated" | "Not found";

/** One measured result (Sheet tab "Evidence"). A street can have several. */
export type Result = {
  metric: string;
  unit: string;
  before: string;
  after: string;
  change: string;
  period: string;
  method: string;
  measuredBy: string;
  grade: Grade;
  source: string;
  verified: string;
  notes: string;
};

/** One street fact (Sheet tab "Spec"): dimensions, curb, traffic, cost, process. */
export type Fact = {
  field: string;
  before: string;
  after: string;
  unit: string;
  grade: Grade;
  source: string;
  verified: string;
  notes: string;
};

/**
 * One row of the Sheet tab "Section": a band of the street (before or after) or one key figure.
 * Bands draw the cross-section; key figures sit beside it. Rows not yet checked never reach the live site.
 */
export type SectionRow = {
  /** before, after or key */
  stage: string;
  order: number;
  /** a band type (sidewalk, traffic, ...) or, for stage "key", a figure (length, area, green_share, ...) */
  band: string;
  label: string;
  /** Key figures only: the value before the project */
  before: string;
  value: string;
  unit: string;
  grade: Grade;
  source: string;
  verified: string;
  notes: string;
  /** Asaf has checked this figure (Sheet column "checked" = yes) */
  checked: boolean;
};

export type Place = {
  id: string;
  place: string;
  city: string;
  country: string;
  lat: number | null;
  lon: number | null;
  scope: string;
  family: string;
  /** One of planned, trial, permanent (removed streets never reach the site) */
  status: string;
  /** The date the status was last confirmed: status_checked in the register, else the newest date_found */
  statusAsOf?: string;
  evidence: string;
  /** One-line hook: what they did, no outcome. Shown in the map popup and above the street record. */
  hook?: string;
  records: AtlasRecord[];
  photo?: Photo;
  /** Measured results, from the Evidence tab */
  results?: Result[];
  /** Street facts, from the Spec tab */
  facts?: Fact[];
  /** Cross-section bands and key proportion figures, from the Section tab */
  section?: SectionRow[];
};
