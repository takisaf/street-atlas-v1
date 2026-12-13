import { google } from "googleapis";
import { Readable } from "node:stream";

/**
 * Google access runs as YOU (OAuth refresh token), not a service account:
 * service accounts have no Drive storage of their own and cannot upload into a personal Drive.
 */
function auth() {
  const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN } = process.env;
  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET || !GOOGLE_REFRESH_TOKEN) {
    throw new Error("Google credentials are missing. See .env.example.");
  }
  const client = new google.auth.OAuth2(GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET);
  client.setCredentials({ refresh_token: GOOGLE_REFRESH_TOKEN });
  return client;
}

export const sheetConfigured = () => Boolean(process.env.GOOGLE_SHEET_ID && process.env.GOOGLE_REFRESH_TOKEN);

/** Columns of the "Street Atlas register" sheet, one row per record (a street can have several rows). */
export const COLUMNS = [
  "id", "street", "city", "country", "lat", "lon", "scope", "layer", "status", "status_checked", "evidence",
  "type", "serves", "result", "source_url", "date_found", "review", "photo_status",
  "drive_folder_id", "photo_url", "photo_credit", "photo_drive_file", "notes", "hook",
  "photo_pick", "photo_pick_credit", "photo_candidate", "photo_review",
] as const;
export type Column = (typeof COLUMNS)[number];
export type Row = Record<Column, string> & { _row: number };

const tab = () => process.env.GOOGLE_SHEET_TAB || "Register";
const colLetter = (i: number) => {
  let s = "";
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
};

export async function readRows(): Promise<Row[]> {
  const sheets = google.sheets({ version: "v4", auth: auth() });
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: process.env.GOOGLE_SHEET_ID!,
    range: `${tab()}!A1:AZ`,
  });
  const [header = [], ...body] = (res.data.values ?? []) as string[][];
  const idx = header.map((h) => String(h).trim().toLowerCase());
  return body
    .map((cells, i) => {
      const row = { _row: i + 2 } as Row;
      for (const c of COLUMNS) {
        let j = idx.indexOf(c);
        if (j < 0 && c === "street") j = idx.indexOf("place"); // older header
        row[c] = j >= 0 ? String(cells[j] ?? "").trim() : "";
      }
      return row;
    })
    .filter((r) => r.id);
}

export type CellUpdate = { row: number; column: Column; value: string };

/** Adds any of the given columns that the header row lacks, at the end of row 1. Existing columns are left alone. */
export async function ensureColumns(columns: Column[]) {
  const sheets = google.sheets({ version: "v4", auth: auth() });
  const header = await readHeader(true);
  const missing = columns.filter((c) => !header.includes(c));
  if (!missing.length) return;
  await sheets.spreadsheets.values.update({
    spreadsheetId: process.env.GOOGLE_SHEET_ID!,
    range: `${tab()}!${colLetter(header.length)}1`,
    valueInputOption: "RAW",
    requestBody: { values: [missing] },
  });
  headerCache = null;
}

let headerCache: { at: number; header: string[] } | null = null;

/** Row 1, lower-cased. Kept for a minute: the crons write after every street, and each read counts
 * toward Google's limit of 60 read requests a minute. `fresh` skips the kept copy. */
async function readHeader(fresh = false): Promise<string[]> {
  if (fresh || !headerCache || Date.now() - headerCache.at > 60_000) {
    const sheets = google.sheets({ version: "v4", auth: auth() });
    const head = await sheets.spreadsheets.values.get({ spreadsheetId: process.env.GOOGLE_SHEET_ID!, range: `${tab()}!1:1` });
    headerCache = { at: Date.now(), header: ((head.data.values?.[0] ?? []) as string[]).map((h) => String(h).trim().toLowerCase()) };
  }
  return headerCache.header;
}

export async function writeCells(updates: CellUpdate[]) {
  if (!updates.length) return;
  const sheets = google.sheets({ version: "v4", auth: auth() });
  const header = await readHeader();
  const data = updates.flatMap((u) => {
    const j = header.indexOf(u.column);
    return j < 0 ? [] : [{ range: `${tab()}!${colLetter(j)}${u.row}`, values: [[u.value]] }];
  });
  await sheets.spreadsheets.values.batchUpdate({
    spreadsheetId: process.env.GOOGLE_SHEET_ID!,
    requestBody: { valueInputOption: "RAW", data },
  });
}

/* ---------------- Drive ---------------- */

export const drive = () => google.drive({ version: "v3", auth: auth() });

export async function ensureFolder(name: string): Promise<string> {
  const d = drive();
  const parent = process.env.DRIVE_ROOT_FOLDER_ID!;
  const q = `'${parent}' in parents and name = '${name.replace(/'/g, "\\'")}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
  const found = await d.files.list({ q, fields: "files(id)", pageSize: 1 });
  if (found.data.files?.[0]?.id) return found.data.files[0].id;
  const made = await d.files.create({
    requestBody: { name, parents: [parent], mimeType: "application/vnd.google-apps.folder" },
    fields: "id",
  });
  return made.data.id!;
}

export async function uploadFile(folderId: string, name: string, mimeType: string, body: Buffer): Promise<string> {
  const made = await drive().files.create({
    requestBody: { name, parents: [folderId] },
    media: { mimeType, body: Readable.from(body) },
    fields: "id",
  });
  return made.data.id!;
}

/** Writes a file by name into the folder, replacing the one already there instead of adding a copy. Returns its id. */
export async function upsertFile(folderId: string, name: string, mimeType: string, body: Buffer, existing?: DriveFile[]): Promise<string> {
  const files = existing ?? (await listFolder(folderId));
  const same = files.find((f) => f.name === name); // the newest of that name (listFolder sorts newest first)
  if (!same) return uploadFile(folderId, name, mimeType, body);
  await drive().files.update({ fileId: same.id, media: { mimeType, body: Readable.from(body) }, fields: "id" });
  return same.id;
}

export type DriveFile = { id: string; name: string; mimeType: string; modifiedTime: string };

export async function listFolder(folderId: string): Promise<DriveFile[]> {
  const res = await drive().files.list({
    q: `'${folderId}' in parents and trashed = false`,
    fields: "files(id,name,mimeType,modifiedTime)",
    // Newest first: some folders hold more than one file with the same name (copies from the old job),
    // so every lookup by name, and every replace, must pick the same one, the newest.
    orderBy: "modifiedTime desc",
    pageSize: 100,
  });
  return (res.data.files ?? []) as DriveFile[];
}

export async function downloadFile(fileId: string): Promise<Buffer> {
  const res = await drive().files.get({ fileId, alt: "media" }, { responseType: "arraybuffer" });
  return Buffer.from(res.data as ArrayBuffer);
}

/** Categories tab: Group | Key | Current name | Your name | Definition | Map colour | Pin style | ... */
export async function readCategories(): Promise<{ group: string; key: string; name: string; color: string; hollow: boolean; about: string }[]> {
  const sheets = google.sheets({ version: "v4", auth: auth() });
  const res = await sheets.spreadsheets.values.get({ spreadsheetId: process.env.GOOGLE_SHEET_ID!, range: "Categories!A2:G" });
  return ((res.data.values ?? []) as string[][])
    .filter((r) => r[0] && r[1])
    .map((r) => ({
      group: r[0].trim().toLowerCase(),
      key: r[1].trim(),
      name: (r[3] || r[2] || r[1]).trim(),
      color: /^#[0-9a-f]{6}$/i.test((r[5] ?? "").trim()) ? r[5].trim() : "#9aa2a9",
      hollow: (r[6] ?? "").trim().toLowerCase() === "hollow",
      about: (r[4] ?? "").trim(),
    }));
}

/**
 * Read any tab as records keyed by its header row (lower-cased). Used for the Evidence and Spec tabs.
 * A missing tab returns [] so the site still builds before the tab exists.
 */
export async function readTab(name: string): Promise<Record<string, string>[]> {
  const sheets = google.sheets({ version: "v4", auth: auth() });
  try {
    const res = await sheets.spreadsheets.values.get({ spreadsheetId: process.env.GOOGLE_SHEET_ID!, range: `${name}!A1:Z` });
    const [header = [], ...body] = (res.data.values ?? []) as string[][];
    const keys = header.map((h) => String(h).trim().toLowerCase());
    return body
      .map((cells) => Object.fromEntries(keys.map((k, j) => [k, String(cells[j] ?? "").trim()])))
      .filter((r) => r.id);
  } catch (e: any) {
    if (String(e?.message ?? "").includes("Unable to parse range")) return [];
    throw e;
  }
}
