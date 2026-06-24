import crypto from "node:crypto";

// the admin secret used by the authoring tools (/admin art uploader, /admin/holo
// editor). an explicit ADMIN_PASSWORD env var wins everywhere; if it's unset we
// fall back to a convenience password in LOCAL DEV only, so the tools work with
// zero setup. production (NODE_ENV === "production") has NO fallback - set
// ADMIN_PASSWORD on the server there or the tools stay disabled.
//
// server-only: only ever import this from route handlers, never a client
// component, so the dev password never ships to the browser bundle.
export function adminSecret(): string | undefined {
  const env = process.env.ADMIN_PASSWORD;
  if (env) return env;
  return process.env.NODE_ENV === "production" ? undefined : "4513";
}

// constant-time compare so the password check doesn't leak length/branch timing.
export function passwordOk(input: string, secret: string): boolean {
  const a = Buffer.from(input);
  const b = Buffer.from(secret);
  if (a.length !== b.length) {
    // still burn a compare to keep timing flat, then fail.
    crypto.timingSafeEqual(b, b);
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}
