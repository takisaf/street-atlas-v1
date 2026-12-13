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
};
