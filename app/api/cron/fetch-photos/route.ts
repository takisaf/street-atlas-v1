import { NextResponse, type NextRequest } from "next/server";
import sharp from "sharp";
import { readRows, writeCells, ensureColumns, ensureFolder, listFolder, downloadFile, upsertFile, type CellUpdate } from "@/lib/google";
import { findCandidates, download } from "@/lib/photosources";
import { authorized, firstPerId } from "@/lib/cron";
import { streetCrop, withCropNote } from "@/lib/framing";

export const runtime = "nodejs";
export const maxDuration = 60;
const PER_RUN = 8;
const TIME_BUDGET_MS = 45_000; // stop starting new streets well before the 60 s limit

/**
 * Step 2 of the flow, for APPROVED streets only. For each one without a live photo:
 *  - a cover.* you dropped into the Drive folder wins: nothing is searched, publish uses it;
 *  - a candidate waiting for your photo_review is left alone;
 *  - photo_review = rejected puts that candidate on the folder's rejected.txt and finds the next one;
 *  - otherwise the best photo is found (source page if it's a city or agency site, then Commons, Mapillary and Flickr),
 *    framed on street level (lib/framing.ts), saved as candidate.jpg with credit.txt in the street's Drive folder (replacing, never adding copies),
 *    and a link to it goes in photo_candidate for you to look at.
 */
export async function GET(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const started = Date.now();

  await ensureColumns(["photo_candidate", "photo_review"]);
  const rows = await readRows();
  const todo = [...firstPerId(rows).entries()].filter(
    ([, g]) =>
      g.some((r) => r.review === "approved") &&
      !g.some((r) => r.review === "rejected") &&
      !g.some((r) => r.photo_url) &&
      !g.some((r) => r.photo_review.toLowerCase() === "approved"),
  );

  const updates: CellUpdate[] = [];
  const report: Record<string, string> = {};
  let searched = 0;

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
    if (searched >= PER_RUN || Date.now() - started > TIME_BUDGET_MS) {
      report[id] = "queued for next run";
      continue;
    }
    const setAll = (column: CellUpdate["column"], value: string) => group.forEach((r) => updates.push({ row: r._row, column, value }));
    const value = (c: CellUpdate["column"]) => group.find((r) => r[c])?.[c] ?? "";
    const review = value("photo_review").toLowerCase();
    const waiting = value("photo_candidate");

    try {
      const folderId = value("drive_folder_id") || (await ensureFolder(id));
      setAll("drive_folder_id", folderId);
      const files = await listFolder(folderId);

      if (files.some((f) => /^cover\./i.test(f.name) && f.mimeType.startsWith("image/"))) {
        report[id] = "has your cover photo, publish will use it";
        continue;
      }
      if (waiting && review !== "rejected") {
        report[id] = "waiting for your review";
        continue;
      }
      searched++;

      const rejectedFile = files.find((f) => f.name === "rejected.txt");
      const rejectedText = rejectedFile ? (await downloadFile(rejectedFile.id)).toString("utf8") : "";
      const rejected = new Set(rejectedText.split("\n").map((l) => l.trim()).filter(Boolean));
      if (review === "rejected" && waiting) {
        rejected.add(waiting);
        await upsertFile(folderId, "rejected.txt", "text/plain", Buffer.from([...rejected].join("\n") + "\n"), files);
      }

      const first = group[0];
      const candidates = await findCandidates(
        { street: value("street"), city: first.city, lat: first.lat, lon: first.lon, source_url: value("source_url"), scope: first.scope, layer: first.layer },
        rejected,
      );

      let saved = false;
      for (const c of candidates.slice(0, 6)) {
        const raw = await download(c).catch(() => null);
        if (!raw) continue;
        const framed = await frame(raw).catch(() => null);
        if (!framed) continue;
        const credit = withCropNote(c.credit, framed.cropped);
        await upsertFile(folderId, "candidate.jpg", "image/jpeg", framed.jpg, files);
        await upsertFile(folderId, "credit.txt", "text/plain", Buffer.from(`${credit}\n${c.pageUrl}\n${c.imageUrl}\n`), files);
        setAll("photo_candidate", c.reviewUrl);
        setAll("photo_review", "");
        setAll("photo_status", `candidate: ${credit}`.slice(0, 200));
        report[id] = `candidate from ${c.from}`;
        saved = true;
        break;
      }
      if (!saved) {
        setAll("photo_candidate", "");
        setAll("photo_review", "");
        setAll("photo_status", "no_candidate: add cover.jpg to the Drive folder, or wait for the next run");
        report[id] = "no usable photo found";
      }
    } catch (e) {
      setAll("photo_status", `error: ${(e as Error).message.slice(0, 80)}`);
      report[id] = "error";
    }
  }

  await flush(true);
  return NextResponse.json({ searched, report });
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
