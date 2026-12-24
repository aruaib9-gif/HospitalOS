import { cookies } from "next/headers";
import {
  createSession,
  issueMfaToken,
  setPendingMfaCookie,
  signToken,
  verifyToken,
} from "@/server/auth/session";
import { authorizationUrl, exchangeCode, googleConfigured, newAuthRequest, userFromGoogle } from "@/server/auth/google";
import { mfaMethods } from "@/server/auth/mfa";
import { appUrl } from "@/server/mail";
import { clientIp, rateLimit } from "@/server/security";

// GET /api/auth/google/start?returnTo=/patients  -> redirect to Google
// GET /api/auth/google/callback?code=…&state=…    -> session cookie, redirect back into the app

export const dynamic = "force-dynamic";

const HOME = "/dashboard";

const OAUTH_COOKIE = "hos_oauth";
const cookieOptions = {
  httpOnly: true,
  sameSite: "lax", // sent on Google's top-level redirect back to us
  secure: process.env.NODE_ENV === "production",
  path: "/api/auth/google",
  maxAge: 600,
};

// Same-origin path only (no "//host" or backslash tricks); auth pages are never a destination.
function safePath(raw) {
  const value = String(raw || HOME);
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return HOME;
  if (value === "/" || /^\/(login|register|forgot-password|reset-password)(\/|\?|$)/.test(value)) return HOME;
  return value.slice(0, 500);
}

const redirect = (path) => Response.redirect(appUrl(path), 302);

async function start(request) {
  if (!googleConfigured()) return redirect("/login?error=google_unavailable");
  await rateLimit(`google:start:${clientIp(request)}`, { limit: 30, windowSeconds: 300 });
  const returnTo = safePath(new URL(request.url).searchParams.get("returnTo"));
  const req = newAuthRequest();
  const jar = await cookies();
  jar.set(OAUTH_COOKIE, await signToken({ purpose: "oauth", state: req.state, nonce: req.nonce, verifier: req.verifier, returnTo }, "10m"), cookieOptions);
  return Response.redirect(authorizationUrl(req), 302);
}

async function callback(request) {
  const url = new URL(request.url);
  const jar = await cookies();
  const pending = await verifyToken(jar.get(OAUTH_COOKIE)?.value || "", "oauth");
  jar.delete({ name: OAUTH_COOKIE, path: cookieOptions.path });

  if (url.searchParams.get("error")) return redirect("/login?error=google_cancelled");
  const code = url.searchParams.get("code");
  if (!pending || !code || url.searchParams.get("state") !== pending.state) {
    return redirect("/login?error=google_state");
  }

  try {
    const claims = await exchangeCode({ code, verifier: pending.verifier, nonce: pending.nonce });
    const user = await userFromGoogle(claims);
    if (user.disabled) return redirect("/login?error=account_disabled");

    const returnTo = safePath(pending.returnTo);
    if (mfaMethods(user).length) {
      await setPendingMfaCookie(await issueMfaToken(user));
      return redirect(`/login?mfa=1&returnTo=${encodeURIComponent(returnTo)}`);
    }
    await createSession(user);
    return redirect(returnTo);
  } catch (err) {
    console.error("[google] sign-in failed:", err?.code || err?.message);
    return redirect(`/login?error=${encodeURIComponent(err?.code || "google_failed")}`);
  }
}

export async function GET(request, { params }) {
  const { step } = await params;
  try {
    if (step === "start") return await start(request);
    if (step === "callback") return await callback(request);
  } catch (err) {
    if (err?.status === 429) return redirect("/login?error=rate_limited");
    console.error("[google]", err);
    return redirect("/login?error=google_failed");
  }
  return Response.json({ error: { message: "Not found", status: 404 } }, { status: 404 });
}
