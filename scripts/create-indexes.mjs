// Creates the MongoDB indexes the app relies on. Safe to run repeatedly.
// The server also does this at start-up; this is for running it ahead of a deploy.
//
//   npm run db:indexes        (reads MONGODB_URI / MONGODB_DB from .env.local or the environment)
import { MongoClient } from "mongodb";
import { ensureIndexes } from "../src/server/db/indexes.js";

try {
  process.loadEnvFile?.(".env.local");
} catch {
  // no .env.local: use the environment as is
}

const uri = process.env.MONGODB_URI;
if (!uri) {
  console.error("Set MONGODB_URI first.");
  process.exit(1);
}

const name =
  process.env.MONGODB_DB ||
  decodeURIComponent(uri.match(/^mongodb(?:\+srv)?:\/\/[^/]+\/([^?]+)/)?.[1] || "") ||
  "hospitalos";

const client = new MongoClient(uri);
await client.connect();
await ensureIndexes(client.db(name), (c) => console.log(`✓ ${c}`));
await client.close();
console.log(`Indexes ready in database "${name}".`);
