import { Readable } from "node:stream";
import { verifyToken } from "@/server/auth/session";
import { findFile, openDownload } from "@/server/files";

// GET /api/files/<id>?token=<signed token from /api/files/sign>

export const dynamic = "force-dynamic";

export async function GET(request, { params }) {
  const { id } = await params;
  const token = new URL(request.url).searchParams.get("token") || "";
  const payload = token ? await verifyToken(token, "file") : null;
  if (!payload || payload.sub !== id) {
    return Response.json({ error: { message: "This link has expired.", status: 401 } }, { status: 401 });
  }

  const file = await findFile(id);
  if (!file) return Response.json({ error: { message: "File not found.", status: 404 } }, { status: 404 });

  const type = file.metadata?.content_type || "application/octet-stream";
  const name = String(file.filename || "file").replace(/["\r\n]/g, "");
  // Images and PDFs open in the browser; anything else downloads.
  const inline = /^(image\/(png|jpeg|gif|webp)|application\/pdf)$/.test(type);
  return new Response(Readable.toWeb(await openDownload(id)), {
    headers: {
      "content-type": type,
      "content-length": String(file.length),
      "content-disposition": `${inline ? "inline" : "attachment"}; filename="${name}"`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
