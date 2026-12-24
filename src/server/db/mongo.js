import "server-only";
import { MongoClient } from "mongodb";

// One MongoClient per server process. In development Next.js re-evaluates modules on every
// change, so the client is parked on globalThis to avoid opening a new pool each reload.
const globalForMongo = globalThis;

function createClient() {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    throw new Error("MONGODB_URI is not set. Add it to .env.local (see .env.example).");
  }
  return new MongoClient(uri, { maxPoolSize: Number(process.env.MONGODB_POOL_SIZE) || 20 });
}

export function getMongoClient() {
  if (!globalForMongo.__hosMongo) {
    const client = createClient();
    globalForMongo.__hosMongo = { client, ready: client.connect() };
    // A failed first connect must not poison every later request.
    globalForMongo.__hosMongo.ready.catch(() => {
      globalForMongo.__hosMongo = undefined;
    });
  }
  return globalForMongo.__hosMongo;
}

// MONGODB_DB, else the database named in the URI path, else "hospitalos".
export function databaseName() {
  if (process.env.MONGODB_DB) return process.env.MONGODB_DB;
  const match = String(process.env.MONGODB_URI || "").match(/^mongodb(?:\+srv)?:\/\/[^/]+\/([^?]+)/);
  return match?.[1] ? decodeURIComponent(match[1]) : "hospitalos";
}

export async function getMongoDb() {
  const { client, ready } = getMongoClient();
  await ready;
  return client.db(databaseName());
}
