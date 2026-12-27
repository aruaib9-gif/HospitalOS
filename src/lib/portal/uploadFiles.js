import { uploadPrivateFile } from "@/lib/files";
import { MAX_UPLOAD_BYTES, UPLOAD_TYPES } from "@/lib/portal/documentCore";

// Private uploads. The server reads each file again before keeping it.
export async function uploadFiles(files) {
  for (const file of files) {
    if (!UPLOAD_TYPES.includes(file.type)) throw new Error("Only PDF, JPG and PNG files can be sent.");
    if (file.size > MAX_UPLOAD_BYTES) throw new Error(`${file.name} is larger than 10 MB.`);
  }
  return Promise.all(files.map(async (file) => ({ uri: (await uploadPrivateFile(file)).file_uri, name: file.name.slice(-200) })));
}
