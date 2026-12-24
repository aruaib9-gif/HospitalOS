import { z } from "zod";
import { errorResponse, ValidationError } from "@/server/action";
import { getSessionUser, signToken } from "@/server/auth/session";
import { canRead, fileIdFromUri, findFile } from "@/server/files";
import { assertSameOrigin } from "@/server/security";

// POST /api/files/sign { file_uri, expires_in? } -> { signed_url }
// A link that opens one private file for a few minutes, for staff of the uploader's facility.

export const dynamic = "force-dynamic";

const schema = z.object({
  file_uri: z.string().max(200),
  expires_in: z.number().int().min(30).max(3600).optional(),
});

export async function POST(request) {
  try {
    assertSameOrigin(request);
    const user = await getSessionUser();
    if (!user) return Response.json({ error: { message: "Unauthorized", status: 401 } }, { status: 401 });

    const parsed = schema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) throw new ValidationError(parsed.error.issues);

    const id = fileIdFromUri(parsed.data.file_uri);
    const file = id ? await findFile(id) : null;
    if (!file || !(await canRead(file, user))) {
      return Response.json({ error: { message: "File not found.", status: 404 } }, { status: 404 });
    }

    const seconds = parsed.data.expires_in || 300;
    const token = await signToken({ sub: id, purpose: "file" }, `${seconds}s`);
    return Response.json({ signed_url: `/api/files/${id}?token=${encodeURIComponent(token)}` });
  } catch (err) {
    return errorResponse(err);
  }
}
