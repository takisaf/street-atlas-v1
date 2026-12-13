import { NextResponse, type NextRequest } from "next/server";
import sharp from "sharp";
import { readRows, writeCells, ensureColumns, ensureFolder, listFolder, downloadFile, upsertFile, type CellUpdate } from "@/lib/google";
import { resolvePick, download } from "@/lib/photosources";
import { projectPagePhoto } from "@/lib/projectpage";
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
 *
 * Approved streets with no pick and no live photo get a suggestion instead, once per project page link: the main
 * photo of the project's own page (lib/projectpage.ts), framed the same way, saved as suggestion.jpg with
 * suggestion.txt, and linked in `photo_candidate` for you to approve or reject in `photo_review`. A city or agency
 * page's photo goes live once approved; a news or other site's also needs your credit in `photo_pick_credit`.
 * A pick always wins over a suggestion.
 */
export async function GET(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const started = Date.now();

  // One-time: move the old job's 51 extra photo copies to Drive's trash (see lib/duplicate-cleanup.ts).
  const cleanup = await trashExtraCopies().catch((e) => ({ trashed: 0, alreadyGone: 0, skipped: [`cleanup failed: ${(e as Error).message}`] }));
  if (cleanup.trashed || cleanup.skipped.length) console.log("duplicate cleanup", cleanup);

  await ensureColumns(["photo_pick", "photo_pick_credit", "photo_candidate", "photo_review"]);
  const rows = await readRows();
  const todo = [...firstPerId(rows).entries()].filter(
    ([, g]) =>
      g.some((r) => r.review === "approved") &&
      !g.some((r) => r.review === "rejected") &&
      (g.some((r) => r.photo_pick.trim()) || !g.some((r) => r.photo_url)),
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
      const readLines = async (name: string) => {
        const f = files.find((x) => x.name === name);
        return f ? (await downloadFile(f.id)).toString("utf8").split("\n").map((l) => l.trim()) : [];
      };

      if (!pick) {
        // No pick yet: suggest the photo on the project's own page, once per page link, for your approval.
        if (files.some((f) => /^cover\./i.test(f.name) && f.mimeType.startsWith("image/"))) {
          report[id] = "has your cover photo, publish will use it";
          continue;
        }
        const sourceUrl = value("source_url");
        const [forPage = "", , state = ""] = await readLines("suggestion.txt");
        if (forPage === sourceUrl) {
          if (state !== "none" && value("photo_review").toLowerCase() === "rejected") {
            setAll("photo_status", "you rejected the project page photo: paste a photo link in photo_pick");
          }
          report[id] = state === "none" ? "no project page photo" : "suggestion waiting for your review";
          continue;
        }
        if (done >= PER_RUN || Date.now() - started > TIME_BUDGET_MS) {
          report[id] = "queued for next run";
          continue;
        }
        done++;

        const page = await projectPagePhoto(sourceUrl).catch((e) => ({ ok: false as const, problem: `the project page couldn't be read (${(e as Error).message.slice(0, 40)})` }));
        const raw = page.ok ? await download(page.imageUrl).catch(() => null) : null;
        const framed = raw ? await frame(raw).catch(() => null) : null;
        const problem = !page.ok
          ? page.problem
          : !framed
            ? "the project page's photo couldn't be downloaded"
            : framed.width < 800
              ? "the project page's photo is too small"
              : framed.height > framed.width
                ? "the project page's image is upright, like a report cover"
                : "";
        if (problem || !page.ok || !framed) {
          await upsertFile(folderId, "suggestion.txt", "text/plain", Buffer.from(`${sourceUrl}\n\nnone\n${problem}\n`), files);
          setAll("photo_status", `no project page photo: ${problem}; paste a photo link in photo_pick`.slice(0, 200));
          report[id] = `no project page photo: ${problem}`;
          continue;
        }
        const credit = withCropNote(page.credit, framed.cropped);
        const fileId = await upsertFile(folderId, "suggestion.jpg", "image/jpeg", framed.jpg, files);
        await upsertFile(folderId, "suggestion.txt", "text/plain", Buffer.from(`${sourceUrl}\n${page.imageUrl}\n${page.official ? "cleared" : "needs_credit"}\n${credit}\n`), files);
        setAll("photo_candidate", `https://drive.google.com/file/d/${fileId}/view`);
        setAll("photo_review", "");
        setAll(
          "photo_status",
          page.official
            ? "suggested from the city's project page: open photo_candidate, then type approved or rejected in photo_review"
            : "suggested from a news or other site, which owns the photo: to use it, add a credit in photo_pick_credit once you have permission, then type approved in photo_review",
        );
        report[id] = `suggested (${page.official ? "city page" : "needs permission"})`;
        continue;
      }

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

/** Upright, framed on street level (see lib/framing.ts), at most 2000 px wide, as JPEG. Width and height are the original's. */
async function frame(raw: Buffer): Promise<{ jpg: Buffer; cropped: boolean; width: number; height: number }> {
  const upright = await sharp(raw).rotate().toBuffer({ resolveWithObject: true });
  const box = streetCrop(upright.info.width, upright.info.height);
  let img = sharp(upright.data);
  if (box) img = img.extract(box);
  const jpg = await img.resize({ width: 2000, withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer();
  return { jpg, cropped: !!box, width: upright.info.width, height: upright.info.height };
}
