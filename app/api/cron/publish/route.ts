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
 * Step 4 of the flow. For approved projects: take cover.* (or the newest image) from the Drive folder,
 * resize to web size, copy to Vercel Blob, write the URL back to the Sheet, then refresh the site.
 * Rejected projects lose their published photo. Only new or changed photos are uploaded.
 */
export async function GET(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const groups = firstPerId(await readRows());
  const updates: CellUpdate[] = [];
  const report: Record<string, string> = {};
  let uploads = 0;

  for (const [id, group] of groups) {
    const setAll = (column: CellUpdate["column"], value: string) => group.forEach((r) => updates.push({ row: r._row, column, value }));
    const published = group.find((r) => r.photo_url)?.photo_url;

    if (group.every((r) => r.review === "rejected")) {
      if (published) {
        await del(published.split("?")[0]);
        setAll("photo_url", "");
        setAll("photo_drive_file", "");
        report[id] = "unpublished";
      }
      continue;
    }
    if (!group.some((r) => r.review === "approved")) continue;

    const folderId = group.find((r) => r.drive_folder_id)?.drive_folder_id;
    const files = folderId ? await listFolder(folderId) : [];
    const images = files.filter((f) => f.mimeType.startsWith("image/") && !f.mimeType.includes("svg"));
    const pick = images.find((f) => /^cover\./i.test(f.name)) ?? images.sort((a, b) => b.modifiedTime.localeCompare(a.modifiedTime))[0];

    if (!pick) {
      setAll("photo_status", "missing_photo: approved but the Drive folder has no image");
      report[id] = "blocked, no photo";
      continue;
    }
    const stamp = `${pick.id}:${pick.modifiedTime}`;
    if (published && group.some((r) => r.photo_drive_file === stamp)) continue; // unchanged
    if (uploads >= PER_RUN) { report[id] = "queued for next run"; continue; }

    const raw = await downloadFile(pick.id);
    const web = await sharp(raw).rotate().resize({ width: 1600, withoutEnlargement: true }).webp({ quality: 80 }).toBuffer();
    const blob = await put(`photos/${id}.webp`, web, { access: "public", contentType: "image/webp", addRandomSuffix: false, allowOverwrite: true });
    uploads++;

    const creditFile = files.find((f) => f.name === "credit.txt");
    const credit = creditFile ? (await downloadFile(creditFile.id)).toString("utf8").split("\n")[0].trim() : "";
    // cache-busting query so a replaced cover shows up immediately
    setAll("photo_url", `${blob.url}?v=${Date.parse(pick.modifiedTime) || Date.now()}`);
    setAll("photo_credit", credit);
    setAll("photo_drive_file", stamp);
    setAll("photo_status", "published");
    report[id] = "published";
  }

  await writeCells(updates);
  clearSheetCache();
  revalidatePath("/", "layout");
  return NextResponse.json({ uploads, report });
}
