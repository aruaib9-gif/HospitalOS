import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { ZodError } from "zod";
import { getDb } from "@/server/db/store";
import { getSessionUser, publicUser } from "@/server/auth/session";
import { hasCardNumber } from "@/lib/hospital/accountCore";

// Server actions of the hospital API. Each module in src/server/hospital/ exports actions built as
//
//   export const listPatients = defineAction({ method: "GET" })
//     .middleware([requireUser])
//     .validator(z.object({ query: z.string().max(80).optional() }))
//     .handler(async ({ data, context }) => { ... context.db.Patient.filter(...) ... });
//
// and src/app/api/hospital/[module]/[action]/route.js serves each one at
// POST /api/hospital/<module>/<action> with a JSON body `{ data }`.
//
// Every action is a public HTTP endpoint: add requireUser for anything that needs a signed-in
// caller, validate input with zod, and check the caller may touch the records involved.

const requestStore = new AsyncLocalStorage();

// The incoming Request of the action being run (for audit metadata such as IP and user agent).
export function getRequest() {
  return requestStore.getStore()?.request ?? null;
}

export function defineAction({ method = "POST" } = {}) {
  const def = { method: String(method).toUpperCase(), middleware: [], validator: null, handler: null };
  const builder = {
    middleware(list = []) {
      def.middleware.push(...list);
      return builder;
    },
    validator(schema) {
      def.validator = schema;
      return builder;
    },
    handler(fn) {
      def.handler = fn;
      return Object.freeze({ __action: def });
    },
  };
  return builder;
}

export const isAction = (value) => !!value?.__action?.handler;

// Middleware: rejects anonymous callers with 401 and sets context.user ({ id, email, full_name, ... }).
export async function requireUser(context) {
  const user = await getSessionUser();
  if (!user) throw Object.assign(new Error("Unauthorized"), { status: 401, code: "UNAUTHORIZED" });
  return { user: publicUser(user) };
}

export class ValidationError extends Error {
  constructor(issues) {
    super(issues?.[0]?.message ? `Invalid input: ${issues[0].path?.join(".") || "value"} — ${issues[0].message}` : "Invalid input");
    this.status = 400;
    this.code = "VALIDATION_ERROR";
    this.issues = issues;
  }
}

export async function runAction(action, { data, request }) {
  const def = action.__action;
  return requestStore.run({ request }, async () => {
    let context = { db: getDb(), request };
    for (const mw of def.middleware) {
      const extra = await mw(context);
      if (extra) context = { ...context, ...extra };
    }
    let input = data;
    if (def.validator) {
      try {
        input = typeof def.validator === "function" ? def.validator(data) : def.validator.parse(data);
      } catch (err) {
        if (err instanceof ZodError) throw new ValidationError(err.issues);
        throw err;
      }
    }
    // Card numbers are never kept, whatever box they were typed into.
    if (def.method !== "GET" && hasCardNumber(input)) {
      throw Object.assign(new Error("That looks like a card number. Please remove it. Card numbers are never written here."), { status: 400, code: "CARD_NUMBER" });
    }
    return def.handler({ data: input, context });
  });
}

// The JSON error body the browser client turns back into an Error (src/lib/rpc.js).
export function errorResponse(err) {
  const status = Number(err?.status) >= 400 && Number(err?.status) < 600 ? Number(err.status) : 500;
  if (status >= 500) console.error(err);
  const message = status >= 500 && process.env.NODE_ENV === "production" ? "Something went wrong." : err?.message || "Something went wrong.";
  return Response.json(
    { error: { message, code: err?.code || (status >= 500 ? "INTERNAL" : "ERROR"), status, issues: err?.issues } },
    { status, headers: err?.retryAfter ? { "retry-after": String(err.retryAfter) } : undefined },
  );
}
