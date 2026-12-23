import { createHash, timingSafeEqual } from "node:crypto";
import { FetchError } from "./errors";
import { requireLocalRequest } from "./localAccess";

export interface AuthEnv {
  LOCAL_ONLY?: string;
  NEON_DATABASE_URL?: string;
  READER_USAGE_FILE?: string;
  READER_ACCESS_KEY?: string;
  REQUIRE_AUTH?: string;
}

export function checkAuthConfig(env: AuthEnv): void {
  if (env.LOCAL_ONLY === "true") return;
  const key = env.READER_ACCESS_KEY?.trim();
  if ((key && !/^[A-Za-z0-9_-]{32,128}$/.test(key)) || (env.REQUIRE_AUTH === "true" && !key)) {
    throw new FetchError("unauthorized", "The private library access key isn't configured on the server.", 503);
  }
}

export async function requireUser(request: Request, env: AuthEnv): Promise<void> {
  checkAuthConfig(env);
  if (env.LOCAL_ONLY === "true") { requireLocalRequest(request); return; }
  const expected = env.READER_ACCESS_KEY?.trim();
  if (!expected) return; // Local development only. Deployed adapters require a private key.
  const supplied = /^Bearer\s+(\S+)\s*$/i.exec(request.headers.get("authorization") || "")?.[1] || "";
  const hash = (value: string) => createHash("sha256").update(value).digest();
  if (!timingSafeEqual(hash(expected), hash(supplied))) throw new FetchError("unauthorized", "Connect this device using your library's private setup link.");
}

export const resetAuthCache = () => {}; // Device keys are checked on every request.
