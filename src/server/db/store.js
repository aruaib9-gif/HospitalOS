import "server-only";
import { randomUUID } from "node:crypto";
import { getMongoDb } from "@/server/db/mongo";

// A small repository over one MongoDB collection per entity (Patient, Invoice, ...).
//
// Records are plain JSON documents. Each carries a string `id` (also stored as `_id`) and
// `created_date` / `updated_date` ISO timestamps; `_id` is never returned to callers.
// Queries are ordinary MongoDB filters, so `{ tenant_id, status: { $in: [...] } }` works as is.

const SYSTEM_FIELDS = new Set(["_id", "id", "created_date", "updated_date"]);

export class RecordNotFoundError extends Error {
  constructor(entity, id) {
    super(`${entity} not found.`);
    this.status = 404;
    this.code = "NOT_FOUND";
    this.entity = entity;
    this.recordId = id;
  }
}

const nowIso = () => new Date().toISOString();

function toRecord(doc) {
  if (!doc) return null;
  const { _id, ...rest } = doc;
  return { id: rest.id ?? String(_id), ...rest };
}

function withoutSystemFields(data = {}) {
  const out = {};
  for (const [key, value] of Object.entries(data)) {
    if (SYSTEM_FIELDS.has(key) || value === undefined) continue;
    out[key] = value;
  }
  return out;
}

// "-created_date" -> { created_date: -1 }; "name" -> { name: 1 }; also accepts arrays and objects.
function toSort(sort) {
  if (!sort) return undefined;
  if (typeof sort === "object" && !Array.isArray(sort)) return sort;
  const parts = Array.isArray(sort) ? sort : String(sort).split(",");
  const spec = {};
  for (const raw of parts) {
    const key = String(raw).trim();
    if (!key) continue;
    if (key.startsWith("-")) spec[key.slice(1)] = -1;
    else spec[key.replace(/^\+/, "")] = 1;
  }
  return Object.keys(spec).length ? spec : undefined;
}

// `filter(query, { sort, limit, skip })`; the positional form `filter(query, sort, limit, skip)` also works.
function readOptions(optsOrSort, limitArg, skipArg) {
  if (optsOrSort && typeof optsOrSort === "object" && !Array.isArray(optsOrSort)) {
    const { sort, limit, skip } = optsOrSort;
    return { sort: toSort(sort), limit: Number(limit) || 0, skip: Number(skip) || 0 };
  }
  return { sort: toSort(optsOrSort), limit: Number(limitArg) || 0, skip: Number(skipArg) || 0 };
}

const isOperatorUpdate = (patch) => Object.keys(patch || {}).some((key) => key.startsWith("$"));

function toUpdate(patch) {
  if (isOperatorUpdate(patch)) {
    return { ...patch, $set: { ...(patch.$set || {}), updated_date: nowIso() } };
  }
  return { $set: { ...withoutSystemFields(patch), updated_date: nowIso() } };
}

const indexed = new Set();

export class EntityStore {
  constructor(name) {
    this.name = name;
  }

  async collection() {
    const db = await getMongoDb();
    const col = db.collection(this.name);
    if (!indexed.has(this.name)) {
      indexed.add(this.name);
      // Best effort: tenant-scoped queries filter on tenant_id, and lookups by list use `id`.
      Promise.all([
        col.createIndex({ id: 1 }, { unique: true, sparse: true }),
        col.createIndex({ tenant_id: 1, created_date: -1 }),
      ]).catch(() => indexed.delete(this.name));
    }
    return col;
  }

  async filter(query = {}, optsOrSort, limitArg, skipArg) {
    const { sort, limit, skip } = readOptions(optsOrSort, limitArg, skipArg);
    const col = await this.collection();
    let cursor = col.find(query || {});
    if (sort) cursor = cursor.sort(sort);
    if (skip) cursor = cursor.skip(skip);
    if (limit) cursor = cursor.limit(limit);
    const docs = await cursor.toArray();
    return docs.map(toRecord);
  }

  list(optsOrSort, limitArg, skipArg) {
    return this.filter({}, optsOrSort, limitArg, skipArg);
  }

  async findOne(query = {}, opts = {}) {
    const [first] = await this.filter(query, { ...opts, limit: 1 });
    return first || null;
  }

  async get(id) {
    if (!id) throw new RecordNotFoundError(this.name, id);
    const col = await this.collection();
    const doc = await col.findOne({ _id: String(id) });
    if (!doc) throw new RecordNotFoundError(this.name, id);
    return toRecord(doc);
  }

  async create(data = {}) {
    const col = await this.collection();
    const id = randomUUID();
    const at = nowIso();
    const doc = { ...withoutSystemFields(data), _id: id, id, created_date: at, updated_date: at };
    await col.insertOne(doc);
    return toRecord(doc);
  }

  async bulkCreate(rows = []) {
    if (!rows.length) return [];
    const col = await this.collection();
    const at = nowIso();
    const docs = rows.map((data) => {
      const id = randomUUID();
      return { ...withoutSystemFields(data), _id: id, id, created_date: at, updated_date: at };
    });
    await col.insertMany(docs, { ordered: true });
    return docs.map(toRecord);
  }

  async update(id, patch = {}) {
    const col = await this.collection();
    const doc = await col.findOneAndUpdate({ _id: String(id) }, toUpdate(patch), {
      returnDocument: "after",
    });
    if (!doc) throw new RecordNotFoundError(this.name, id);
    return toRecord(doc);
  }

  async updateMany(query = {}, patch = {}) {
    const col = await this.collection();
    const result = await col.updateMany(query, toUpdate(patch));
    return { matched: result.matchedCount, modified: result.modifiedCount };
  }

  async delete(id) {
    const col = await this.collection();
    const result = await col.deleteOne({ _id: String(id) });
    if (!result.deletedCount) throw new RecordNotFoundError(this.name, id);
    return { id: String(id), deleted: true };
  }

  async deleteMany(query = {}) {
    const col = await this.collection();
    const result = await col.deleteMany(query);
    return { deleted: result.deletedCount };
  }

  async count(query = {}) {
    const col = await this.collection();
    return col.countDocuments(query || {});
  }

  // `aggregate({ groupBy: "tenant_id", query })` -> { rows: [{ tenant_id, count }] }.
  // An array is run as a MongoDB aggregation pipeline.
  async aggregate(spec = {}) {
    const col = await this.collection();
    if (Array.isArray(spec)) return col.aggregate(spec).toArray();
    const { groupBy, query = {} } = spec;
    if (!groupBy) return { rows: [{ count: await col.countDocuments(query) }] };
    const rows = await col
      .aggregate([{ $match: query }, { $group: { _id: `$${groupBy}`, count: { $sum: 1 } } }])
      .toArray();
    return { rows: rows.map((row) => ({ [groupBy]: row._id, count: row.count })) };
  }
}

const stores = new Map();

export function entity(name) {
  if (!stores.has(name)) stores.set(name, new EntityStore(name));
  return stores.get(name);
}

// `db.Patient`, `db.Invoice`, ...: any capitalised property is that entity's store.
// Other properties (notably `then`) are undefined, so the object is never mistaken for a promise.
const db = new Proxy(
  {},
  {
    get(_target, prop) {
      if (typeof prop !== "string" || !/^[A-Z]/.test(prop)) return undefined;
      return entity(prop);
    },
  },
);

export function getDb() {
  return db;
}
