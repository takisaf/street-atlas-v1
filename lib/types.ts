export type AtlasRecord = {
  date: string;
  type: string;
  serves: string;
  result: string;
  link: string;
};

export type Photo = { url: string; credit: string; source: string };

export type Place = {
  id: string;
  place: string;
  city: string;
  country: string;
  lat: number | null;
  lon: number | null;
  scope: string;
  family: string;
  status: string;
  evidence: string;
  /** One-line hook: what they did, no outcome. Shown in the map popup and above the street record. */
  hook?: string;
  records: AtlasRecord[];
  photo?: Photo;
};
