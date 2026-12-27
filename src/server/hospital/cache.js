import "server-only";
// Holds the result of a read for a few seconds. The platform limits how many
// list reads the server may make each minute for everybody combined, so screens
// that reload at about the same moment must not each repeat the same query.
//
// Only finished values are shared: on Cloudflare Workers one request may not
// wait on another request's I/O. A failed read is never kept, nor one that
// `keep` turns down. Age is counted from the start of the read.
const entries = new Map();

export async function cached(key, seconds, load, keep = () => true) {
  const hit = entries.get(key);
  if (hit && hit.until > Date.now()) return hit.value;
  const until = Date.now() + seconds * 1000;
  const value = await load();
  if (keep(value)) entries.set(key, { value, until });
  // Keeps memory flat on a long-lived server.
  if (entries.size > 500) for (const [k, e] of entries) if (e.until < Date.now()) entries.delete(k);
  return value;
}

export const forget = (key) => entries.delete(key);
