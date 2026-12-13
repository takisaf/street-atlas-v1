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
 * Step 4 of the flow. For approved streets: take the chosen photo from the Drive folder, resize to web size,
 * copy to Vercel Blob, write the URL back to the Sheet, then refresh the site.
 * The chosen photo is pick.jpg, made by the photo run from the link in `photo_pick`, but only while its pick.txt
 * names that same link (so a photo made from an older link is never published). Without a pick, a cover.* you
 * dropped into the folder is used. Its credit comes only from the file made with it: pick.txt or cover-credit.txt.
 * Without a pick or cover, the photo suggested from the project page (suggestion.jpg) once `photo_review` says
 * approved: right away for a city or agency page, and for any other site only once `photo_pick_credit` has a credit.
 * Setting `photo_review` to rejected takes a live suggested photo down.
 * Clearing `photo_pick` leaves a live photo as it is. Rejected streets lose their published photo.
 * Only new or changed photos are uploaded.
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

    const pickLink = (group.find((r) => r.photo_pick.trim())?.photo_pick ?? "").trim();
    const folderId = group.find((r) => r.drive_folder_id)?.drive_folder_id;
    const files = folderId ? await listFolder(folderId) : [];
    const images = files.filter((f) => f.mimeType.startsWith("image/") && !f.mimeType.includes("svg"));
    const read = async (name: string) => {
      const f = files.find((x) => x.name === name);
      return f ? (await downloadFile(f.id)).toString("utf8").split("\n").map((l) => l.trim()) : null;
    };

    let pick: (typeof files)[number] | undefined;
    let credit = "";
    const pickNote = pickLink ? await read("pick.txt") : null;
    const pickFile = images.find((f) => f.name === "pick.jpg");
    if (pickLink && pickNote && pickNote[0] === pickLink && pickFile) {
      pick = pickFile;
      credit = pickNote[2] ?? "";
    } else if (!pickLink) {
      pick = images.find((f) => /^cover\./i.test(f.name));
      if (pick) credit = (await read("cover-credit.txt"))?.[0] ?? "";
    }

    // No pick and no cover: the photo suggested from the project page, once you approve it in photo_review.
    if (!pick && !pickLink) {
      const value = (c: CellUpdate["column"]) => group.find((r) => r[c]?.trim())?.[c].trim() ?? "";
      const review = value("photo_review").toLowerCase();
      const suggestion = images.find((f) => f.name === "suggestion.jpg");
      const note = suggestion ? await read("suggestion.txt") : null;
      const current = !!note && note[0] === value("source_url") && note[2] !== "none";
      if (suggestion && review === "rejected" && published && group.some((r) => r.photo_drive_file.startsWith(`${suggestion.id}:`))) {
        if (isBlob(published)) await del(published.split("?")[0]);
        setAll("photo_url", "");
        setAll("photo_credit", "");
        setAll("photo_drive_file", "");
        setAll("photo_status", "you rejected the project page photo: paste a photo link in photo_pick");
        report[id] = "suggestion rejected, unpublished";
        continue;
      }
      if (suggestion && note && current && review === "approved") {
        const manualCredit = value("photo_pick_credit");
        if (note[2] === "cleared" || manualCredit) {
          pick = suggestion;
          credit = manualCredit || note[3] || "";
        } else if (!published) {
          setAll("photo_status", "approved, but the photo belongs to a news or other site: add a credit in photo_pick_credit once you have permission");
          report[id] = "suggestion waiting for your credit";
        }
      }
    }
    if (!pick) continue; // no photo ready yet (or your pick is held): leave any live photo as it is

    const stamp = `${pick.id}:${pick.modifiedTime}`;
    if (published && group.some((r) => r.photo_drive_file === stamp)) continue; // unchanged
    if (uploads >= PER_RUN) { report[id] = "queued for next run"; continue; }

    const raw = await downloadFile(pick.id);
    const web = await sharp(raw).rotate().resize({ width: 1600, withoutEnlargement: true }).webp({ quality: 80 }).toBuffer();
    const blob = await put(`photos/${id}.webp`, web, { access: "public", contentType: "image/webp", addRandomSuffix: false, allowOverwrite: true });
    uploads++;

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
