import { errorResponse } from "@/server/action";
import { getSessionUser } from "@/server/auth/session";
import { MAX_UPLOAD_BYTES, saveUpload } from "@/server/files";
import { assertSameOrigin, rateLimit } from "@/server/security";

// POST /api/files (multipart/form-data, field "file") -> { file_uri }
// Stores a private file for the signed-in user. Records (documents, key images) then keep the
// file_uri; the file is opened through POST /api/files/sign.

export const dynamic = "force-dynamic";

export async function POST(request) {
  try {
    assertSameOrigin(request);
    const user = await getSessionUser();
    if (!user) return Response.json({ error: { message: "Unauthorized", status: 401 } }, { status: 401 });
    await rateLimit(`upload:user:${user.id}`, { limit: 120, windowSeconds: 3600 });

    const length = Number(request.headers.get("content-length") || 0);
    if (length > MAX_UPLOAD_BYTES + 64 * 1024) {
      return Response.json({ error: { message: "That file is too large.", status: 413 } }, { status: 413 });
    }

    const form = await request.formData();
    const file = form.get("file");
    if (!file || typeof file === "string") {
      return Response.json({ error: { message: "Send the file in a 'file' field.", status: 400 } }, { status: 400 });
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      return Response.json({ error: { message: "That file is too large.", status: 413 } }, { status: 413 });
    }

    const { file_uri } = await saveUpload(file, user);
    return Response.json({ file_uri });
  } catch (err) {
    return errorResponse(err);
  }
}
