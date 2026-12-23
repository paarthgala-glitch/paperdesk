import { FetchError } from "./errors";

/** Loopback binding plus Host/Origin checks keep other websites away from paid APIs. */
export function requireLocalRequest(request: Request): void {
  const url = new URL(request.url);
  const deny = () => { throw new FetchError("unauthorized", "Open Paperdesk at its localhost address to use this feature.", 403); };
  if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) deny();
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") deny();
  for (const header of ["origin", "referer"]) {
    const value = request.headers.get(header);
    if (!value) continue;
    try { if (new URL(value).origin !== url.origin) deny(); } catch { deny(); }
  }
}
