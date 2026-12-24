// Runs once when the Next.js server starts: checks the configuration and creates the
// MongoDB indexes, so a misconfigured deploy fails loudly at boot instead of on first use.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;

  const problems = [];
  if (!process.env.MONGODB_URI) problems.push("MONGODB_URI is not set");
  if (process.env.NODE_ENV === "production") {
    if (!process.env.AUTH_SECRET || process.env.AUTH_SECRET.length < 32) {
      problems.push("AUTH_SECRET must be set to at least 32 characters (openssl rand -base64 48)");
    }
    if (!process.env.APP_URL && !process.env.VERCEL_PROJECT_PRODUCTION_URL) problems.push("APP_URL is not set (used in emails and payment callbacks)");
    if (!process.env.RESEND_API_KEY && !process.env.SMTP_HOST) {
      console.warn("[boot] Neither RESEND_API_KEY nor SMTP_HOST is set: emails will only be written to the log.");
    }
  }
  if (problems.length) {
    const message = `[boot] Configuration problems:\n  - ${problems.join("\n  - ")}`;
    if (process.env.NODE_ENV === "production") throw new Error(message);
    console.warn(message);
    return;
  }

  try {
    const [{ getMongoDb }, { ensureIndexes }] = await Promise.all([
      import("@/server/db/mongo"),
      import("@/server/db/indexes"),
    ]);
    await ensureIndexes(await getMongoDb());
    console.info("[boot] MongoDB connected, indexes ready.");
  } catch (err) {
    console.error("[boot] MongoDB index setup failed:", err?.message || err);
  }
}
