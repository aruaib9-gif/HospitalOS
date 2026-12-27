import "server-only";
import { randomUUID } from "node:crypto";
import { DEFAULTS } from "@/server/db/defaults";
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

// A new record's fields: its type's defaults, then what the caller gave.
const withDefaults = (name, data) => ({ ...structuredClone(DEFAULTS[name] || {}), ...withoutSystemFields(data) });

// Cursors go out to browsers and come back, so what returns is checked: a plain value and an id.
function readCursor(cursor) {
  try {
    const { v, id } = JSON.parse(Buffer.from(String(cursor), "base64url").toString("utf8"));
    if (typeof id === "string" && (v === null || ["string", "number", "boolean"].includes(typeof v))) return { v, id };
  } catch {
    // falls through to the error below
  }
  throw Object.assign(new Error("That page link is not valid. Refresh and try again."), { status: 400, code: "BAD_CURSOR" });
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

  // One page of a longer list: `{ items, has_more, next_cursor }`. Pass next_cursor back as
  // `cursor` for the next page. Works from the last row seen, so rows added or removed in
  // between never make it skip or repeat any. Sorts by one field.
  async page(query = {}, { sort = "created_date", limit = 50, cursor } = {}) {
    const [[field, direction]] = Object.entries(toSort(sort));
    const col = await this.collection();
    let where = query || {};
    if (cursor) {
      const { v, id } = readCursor(cursor);
      const tie = { [field]: v, _id: { $gt: id } };
      // Rows without a value sort first going up and last going down.
      const after = direction > 0 ? (v === null ? { [field]: { $ne: null } } : { [field]: { $gt: v } }) : v === null ? null : { $or: [{ [field]: { $lt: v } }, { [field]: null }] };
      where = { $and: [where, { $or: [tie, ...(after ? [after] : [])] }] };
    }
    const docs = await col.find(where).sort({ [field]: direction, _id: 1 }).limit(limit + 1).toArray();
    const items = docs.slice(0, limit).map(toRecord);
    const has_more = docs.length > limit;
    const last = items.at(-1);
    const next_cursor = has_more ? Buffer.from(JSON.stringify({ v: last[field] ?? null, id: last.id })).toString("base64url") : null;
    return { items, has_more, next_cursor };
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
    const doc = { ...withDefaults(this.name, data), _id: id, id, created_date: at, updated_date: at };
    await col.insertOne(doc);
    return toRecord(doc);
  }

  async bulkCreate(rows = []) {
    if (!rows.length) return [];
    const col = await this.collection();
    const at = nowIso();
    const docs = rows.map((data) => {
      const id = randomUUID();
      return { ...withDefaults(this.name, data), _id: id, id, created_date: at, updated_date: at };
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
    // `updated` is how many rows the change was applied to: callers that claim a row with a
    // conditional update ("only if still open") check it to learn whether they won.
    return { matched: result.matchedCount, modified: result.modifiedCount, updated: result.matchedCount };
  }

  // Applies a different patch to each row: `[{ id, ...fields }]`.
  async bulkUpdate(rows = []) {
    if (!rows.length) return { updated: 0 };
    const col = await this.collection();
    const result = await col.bulkWrite(
      rows.map(({ id, ...patch }) => ({ updateOne: { filter: { _id: String(id) }, update: toUpdate(patch) } })),
      { ordered: false },
    );
    return { updated: result.matchedCount };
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
  // `sum: ["rating"]` and `avg: ["rating"]` add `sum_rating` and `avg_rating` to each row.
  // An array is run as a MongoDB aggregation pipeline.
  async aggregate(spec = {}) {
    const col = await this.collection();
    if (Array.isArray(spec)) return col.aggregate(spec).toArray();
    const { groupBy, query = {}, sum = [], avg = [] } = spec;
    const totals = [...sum.map((f) => [`sum_${f}`, { $sum: `$${f}` }]), ...avg.map((f) => [`avg_${f}`, { $avg: `$${f}` }])];
    if (!groupBy) return { rows: [{ count: await col.countDocuments(query) }] };
    const rows = await col
      .aggregate([{ $match: query }, { $group: { _id: `$${groupBy}`, count: { $sum: 1 }, ...Object.fromEntries(totals) } }])
      .toArray();
    return { rows: rows.map(({ _id, ...row }) => ({ ...row, [groupBy]: _id })) };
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
