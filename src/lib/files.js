import { ApiError, postJson } from "@/lib/rpc";

// Private file storage (src/app/api/files): upload returns a file_uri to keep on a record;
// a signed URL opens the file for a few minutes.

export async function uploadPrivateFile(file) {
  const form = new FormData();
  form.append("file", file);
  const response = await fetch("/api/files", { method: "POST", credentials: "same-origin", body: form });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new ApiError(payload?.error?.message || "That upload did not work.", { status: response.status });
  }
  return payload; // { file_uri }
}

export async function createFileSignedUrl({ file_uri, expires_in } = {}) {
  return postJson("/api/files/sign", { file_uri, expires_in }); // { signed_url }
}
