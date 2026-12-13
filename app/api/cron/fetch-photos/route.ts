import { NextResponse, type NextRequest } from "next/server";
import sharp from "sharp";
import { readRows, writeCells, ensureColumns, ensureFolder, listFolder, downloadFile, upsertFile, type CellUpdate } from "@/lib/google";
import { resolvePick, download } from "@/lib/photosources";
import { authorized, firstPerId } from "@/lib/cron";
import { streetCrop, withCropNote } from "@/lib/framing";
import { trashExtraCopies } from "@/lib/duplicate-cleanup";

export const runtime = "nodejs";
export const maxDuration = 60;
const PER_RUN = 8;
const TIME_BUDGET_MS = 45_000; // stop starting new streets well before the 60 s limit

/**
 * Step 3 of the flow, for APPROVED streets that have a link in `photo_pick` (the photo you chose).
 * Nothing is searched for: the photo is always the one you picked.
 *
 * For each pick that is new or changed since the last run:
 *  - the link is read (lib/photosources.ts): Commons, Flickr and Mapillary give their own author and licence,
 *    any other site needs `photo_pick_credit`, or the photo is held and photo_status says why;
 *  - the photo is downloaded and framed on street level (lib/framing.ts);
 *  - it is saved as pick.jpg in the street's Drive folder, with pick.txt (the link, your credit, the credit used,
 *    the page) next to it. Both are replaced, never copied. Publish uses pick.jpg only while pick.txt still
 *    names the link that is in `photo_pick`, so an older photo is never published by mistake.
 * A pick counts as your approval of the photo: the 20:00 publish puts it live.
 */
export async function GET(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const started = Date.now();

  // One-time: move the old job's 51 extra photo copies to Drive's trash (see lib/duplicate-cleanup.ts).
  const cleanup = await trashExtraCopies().catch((e) => ({ trashed: 0, alreadyGone: 0, skipped: [`cleanup failed: ${(e as Error).message}`] }));
  if (cleanup.trashed || cleanup.skipped.length) console.log("duplicate cleanup", cleanup);

  await ensureColumns(["photo_pick", "photo_pick_credit"]);
  const rows = await readRows();
  const todo = [...firstPerId(rows).entries()].filter(
    ([, g]) => g.some((r) => r.review === "approved") && !g.some((r) => r.review === "rejected") && g.some((r) => r.photo_pick.trim()),
  );

  const updates: CellUpdate[] = [];
  const report: Record<string, string> = {};
  let done = 0;

  // Finished streets' cells are written as the run goes (at most every 5 seconds, to stay well inside
  // Google's write limit) and at the end, so a run cut off by the time limit keeps what it finished.
  let lastFlush = Date.now();
  const flush = async (force = false) => {
    if (!updates.length || (!force && Date.now() - lastFlush < 5_000)) return;
    lastFlush = Date.now();
    const batch = updates.splice(0);
    await writeCells(batch).catch((e) => console.error("sheet write failed", e));
  };

  for (const [id, group] of todo) {
    await flush();
    const setAll = (column: CellUpdate["column"], value: string) => group.forEach((r) => updates.push({ row: r._row, column, value }));
    const value = (c: CellUpdate["column"]) => group.find((r) => r[c].trim())?.[c].trim() ?? "";
    const pick = value("photo_pick");
    const manualCredit = value("photo_pick_credit");

    try {
      const folderId = value("drive_folder_id") || (await ensureFolder(id));
      setAll("drive_folder_id", folderId);
      const files = await listFolder(folderId);

      const note = files.find((f) => f.name === "pick.txt");
      const [doneLink = "", doneCredit = ""] = note ? (await downloadFile(note.id)).toString("utf8").split("\n").map((l) => l.trim()) : [];
      if (doneLink === pick && doneCredit === manualCredit && files.some((f) => f.name === "pick.jpg")) {
        report[id] = "already done";
        continue;
      }
      if (done >= PER_RUN || Date.now() - started > TIME_BUDGET_MS) {
        report[id] = "queued for next run";
        continue;
      }
      done++;

      const found = await resolvePick(pick, manualCredit);
      if (!found.ok) {
        setAll("photo_status", `held: ${found.problem}`.slice(0, 200));
        report[id] = `held: ${found.problem}`;
        continue;
      }
      const raw = found.driveFileId ? await downloadFile(found.driveFileId) : await download(found.imageUrl!);
      if (!raw) {
        setAll("photo_status", "held: the link didn't give a usable photo; paste the link of the image itself");
        report[id] = "held: no usable photo";
        continue;
      }
      const framed = await frame(raw);
      const credit = withCropNote(found.credit, framed.cropped);

      await upsertFile(folderId, "pick.jpg", "image/jpeg", framed.jpg, files);
      await upsertFile(folderId, "pick.txt", "text/plain", Buffer.from(`${pick}\n${manualCredit}\n${credit}\n${found.pageUrl}\n`), files);
      setAll("photo_status", `ready, publishes at 20:00 · ${credit}`.slice(0, 200));
      report[id] = `ready (${found.from}${framed.cropped ? ", cropped" : ""})`;
    } catch (e) {
      setAll("photo_status", `error: ${(e as Error).message.slice(0, 80)}`);
      report[id] = "error";
    }
  }

  await flush(true);
  return NextResponse.json({ done, report, cleanup });
}

/** Upright, framed on street level (see lib/framing.ts), at most 2000 px wide, as JPEG. */
async function frame(raw: Buffer): Promise<{ jpg: Buffer; cropped: boolean }> {
  const upright = await sharp(raw).rotate().toBuffer({ resolveWithObject: true });
  const box = streetCrop(upright.info.width, upright.info.height);
  let img = sharp(upright.data);
  if (box) img = img.extract(box);
  const jpg = await img.resize({ width: 2000, withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer();
  return { jpg, cropped: !!box };
}
