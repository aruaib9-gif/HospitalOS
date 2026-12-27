import "server-only";
// Files patients send. The browser's word for size and type is not taken: the
// file is read here. These checks are not a virus scan, and staff are told so.
import { AccessError } from "@/server/hospital/access";
import { fileIdFromUri, findFile, readFileBytes, shareFileWithTenant, signedFileUrl } from "@/server/files";
import { MAX_UPLOAD_BYTES, hasActiveContent, sniffType } from "@/lib/portal/documentCore";

const refuse = (message) => {
  throw new AccessError(message, "REFUSED", 400);
};

// `from` is { userId, tenantId }: only a file this person uploaded themself is
// taken, and once it passes, the hospital it was sent to may open it.
export async function checkUpload(fileUri, from) {
  const fileId = fileIdFromUri(fileUri);
  const stored = fileId ? await findFile(fileId) : null;
  if (!stored || stored.metadata?.uploaded_by !== from.userId) refuse("The file did not arrive. Please try again.");
  if (stored.length > MAX_UPLOAD_BYTES) refuse("That file is larger than 10 MB.");
  const bytes = await readFileBytes(fileId);
  const mime = sniffType(bytes);
  if (!mime) refuse("Only PDF, JPG and PNG files can be sent.");
  if (mime === "application/pdf" && hasActiveContent(bytes)) refuse("This PDF has active content, so we cannot take it. Please send a photo or a scan.");
  await shareFileWithTenant(fileId, from.tenantId);
  return { mime, size: bytes.length };
}

// Checked one after another so three large files are never in memory together.
export async function checkUploads(files, from) {
  const kept = [];
  for (const file of files) kept.push({ uri: file.uri, name: file.name, ...(await checkUpload(file.uri, from)) });
  return kept;
}

export const openLink = async (file) => ({ url: await signedFileUrl(file.uri) });
