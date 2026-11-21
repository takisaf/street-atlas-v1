import { NextResponse, type NextRequest } from "next/server";
import { readRows, writeCells, ensureFolder, uploadFile, type CellUpdate } from "@/lib/google";
import { fetchPreviewImage } from "@/lib/ogimage";
import { authorized, firstPerId } from "@/lib/cron";

export const runtime = "nodejs";
export const maxDuration = 60;
const PER_RUN = 20;

/**
 * Step 2 of the flow. For pending projects without a photo yet:
 * make the project's Drive folder, grab the source page's preview image, save it there with credit.txt.
 */
export async function GET(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const rows = await readRows();
  const todo = [...firstPerId(rows).entries()]
    .filter(([, g]) => g.every((r) => r.review !== "rejected") && !g.some((r) => r.photo_status))
    .slice(0, PER_RUN);

  const updates: CellUpdate[] = [];
  const report: Record<string, string> = {};

  for (const [id, group] of todo) {
    const first = group[0];
    const setAll = (column: CellUpdate["column"], value: string) => group.forEach((r) => updates.push({ row: r._row, column, value }));
    try {
      const folderId = first.drive_folder_id || (await ensureFolder(id));
      setAll("drive_folder_id", folderId);
      const src = group.find((r) => r.source_url)?.source_url;
      const found = src ? await fetchPreviewImage(src) : null;
      if (!found) {
        setAll("photo_status", "no_image: add one to the Drive folder");
        report[id] = "no image found";
        continue;
      }
      const ext = found.mime.split("/")[1].replace("jpeg", "jpg").split(";")[0];
      await uploadFile(folderId, `source.${ext}`, found.mime, found.data);
      const publisher = new URL(src!).hostname.replace(/^www\./, "");
      await uploadFile(folderId, "credit.txt", "text/plain", Buffer.from(`${publisher}\n${src}\n${found.imageUrl}\n`));
      setAll("photo_status", "fetched");
      report[id] = "fetched";
    } catch (e) {
      setAll("photo_status", `error: ${(e as Error).message.slice(0, 80)}`);
      report[id] = "error";
    }
  }

  await writeCells(updates);
  return NextResponse.json({ processed: todo.length, report });
}
