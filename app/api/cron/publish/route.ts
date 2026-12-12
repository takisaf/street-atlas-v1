import { NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { put, del } from "@vercel/blob";
import sharp from "sharp";
import { readRows, writeCells, listFolder, downloadFile, type CellUpdate } from "@/lib/google";
import { authorized, firstPerId } from "@/lib/cron";
import { clearSheetCache } from "@/lib/places";

export const runtime = "nodejs";
export const maxDuration = 60;
const PER_RUN = 25;

/**
 * Step 4 of the flow. For approved streets: take the photo you chose from the Drive folder, resize to web size,
 * copy to Vercel Blob, write the URL back to the Sheet, then refresh the site.
 * The photo is cover.* if you dropped one in, otherwise candidate.jpg once you set photo_review to "approved".
 * Nothing unreviewed is published. Setting photo_review to "rejected" takes a live photo down.
 * Rejected streets lose their published photo. Only new or changed photos are uploaded.
 */
const isBlob = (url: string) => /\.blob\.vercel-storage\.com\//.test(url);

export async function GET(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const groups = firstPerId(await readRows());
  const updates: CellUpdate[] = [];
  const report: Record<string, string> = {};
  let uploads = 0;

  // Finished streets' cells are written as the run goes (at most every 5 seconds, to stay well inside
  // Google's write limit) and at the end, so a run cut off by the time limit keeps what it finished.
  let lastFlush = Date.now();
  const flush = async (force = false) => {
    if (!updates.length || (!force && Date.now() - lastFlush < 5_000)) return;
    lastFlush = Date.now();
    const batch = updates.splice(0);
    await writeCells(batch).catch((e) => console.error("sheet write failed", e));
  };

  for (const [id, group] of groups) {
    await flush();
    const setAll = (column: CellUpdate["column"], value: string) => group.forEach((r) => updates.push({ row: r._row, column, value }));
    const published = group.find((r) => r.photo_url)?.photo_url;

    if (group.every((r) => r.review === "rejected")) {
      if (published) {
        if (isBlob(published)) await del(published.split("?")[0]);
        setAll("photo_url", "");
        setAll("photo_drive_file", "");
        report[id] = "unpublished";
      }
      continue;
    }
    if (!group.some((r) => r.review === "approved")) continue;

    const photoReview = (group.find((r) => r.photo_review)?.photo_review ?? "").toLowerCase();
    const folderId = group.find((r) => r.drive_folder_id)?.drive_folder_id;
    const files = folderId ? await listFolder(folderId) : [];
    const images = files.filter((f) => f.mimeType.startsWith("image/") && !f.mimeType.includes("svg"));
    const cover = images.find((f) => /^cover\./i.test(f.name));
    const candidate = images.find((f) => f.name === "candidate.jpg");

    if (!cover && photoReview === "rejected") {
      if (published) {
        if (isBlob(published)) await del(published.split("?")[0]);
        setAll("photo_url", "");
        setAll("photo_credit", "");
        setAll("photo_drive_file", "");
        setAll("photo_status", "photo rejected: a new candidate comes with the next photo run");
        report[id] = "photo rejected, unpublished";
      }
      continue;
    }

    const pick = cover ?? (photoReview === "approved" ? candidate : undefined);
    if (!pick) {
      if (photoReview === "approved" && !published) {
        setAll("photo_status", "missing_photo: photo approved but candidate.jpg is not in the Drive folder");
        report[id] = "blocked, no photo";
      }
      continue; // nothing chosen yet: leave any live photo as it is
    }
    const stamp = `${pick.id}:${pick.modifiedTime}`;
    if (published && group.some((r) => r.photo_drive_file === stamp)) continue; // unchanged
    if (uploads >= PER_RUN) { report[id] = "queued for next run"; continue; }

    const raw = await downloadFile(pick.id);
    const web = await sharp(raw).rotate().resize({ width: 1600, withoutEnlargement: true }).webp({ quality: 80 }).toBuffer();
    const blob = await put(`photos/${id}.webp`, web, { access: "public", contentType: "image/webp", addRandomSuffix: false, allowOverwrite: true });
    uploads++;

    const creditFile = (pick === cover && files.find((f) => f.name === "cover-credit.txt")) || files.find((f) => f.name === "credit.txt");
    const credit = creditFile ? (await downloadFile(creditFile.id)).toString("utf8").split("\n")[0].trim() : "";
    // cache-busting query so a replaced cover shows up immediately
    setAll("photo_url", `${blob.url}?v=${Date.parse(pick.modifiedTime) || Date.now()}`);
    setAll("photo_credit", credit);
    setAll("photo_drive_file", stamp);
    setAll("photo_status", "published");
    report[id] = "published";
  }

  await flush(true);
  clearSheetCache();
  revalidatePath("/", "layout");
  return NextResponse.json({ uploads, report });
}
