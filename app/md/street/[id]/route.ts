import { getLenses, getPlace } from "@/lib/places";
import { toMarkdown } from "@/lib/record";

/** Served at /street/<id>.md (rewrite in next.config.ts): the whole street record as plain Markdown for agents. */
export const revalidate = 3600;

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const p = await getPlace((await params).id);
  if (!p) return new Response("Not found\n", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  return new Response(toMarkdown(p, await getLenses()), {
    headers: { "Content-Type": "text/markdown; charset=utf-8", "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400" },
  });
}
