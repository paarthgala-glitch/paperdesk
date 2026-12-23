import { lookup } from "node:dns/promises";
import type { LookupFunction } from "node:net";
import { Agent, fetch as undiciFetch } from "undici";
import { FetchError, MESSAGES } from "./errors";
import { checkUrl, hostProblem } from "./urlCheck";

/** Validate the actual socket lookup, rather than resolving once and letting fetch resolve again.
 * The connector dials only these checked addresses, closing the DNS rebinding window. */
export const publicLookup: LookupFunction = (hostname, options, callback) => {
  lookup(hostname, { all: true, verbatim: true }).then((addresses) => {
    if (!addresses.length || addresses.some(({ address, family }) => hostProblem(family === 6 ? `[${address}]` : address))) {
      callback(new FetchError("not-public", MESSAGES.notPublic), "");
      return;
    }
    const family = Number(options.family) || 0;
    const selected = addresses.filter((a) => !family || a.family === family);
    if (!selected.length) {
      callback(Object.assign(new Error("No address for the requested family"), { code: "ENOTFOUND" }), "");
    } else if (options.all) callback(null, selected);
    else callback(null, selected[0].address, selected[0].family);
  }, (error: NodeJS.ErrnoException) => callback(error, ""));
};

const dispatcher = new Agent({
  connect: { lookup: publicLookup, timeout: 4000 },
  connections: 2,
  maxOrigins: 100,
});

/** The global fetch is undici bundled inside Node (7.x on Node 24, 8.x on Node 26). A dispatcher built by the
 * separately installed undici 8 only works with a matching fetch: on Node 24 the global one rejects it with
 * "invalid onRequestStart method", which surfaced as a generic "network" error for every URL. So production
 * always uses the fetch exported by the same undici package as the Agent. If something has replaced
 * globalThis.fetch (test doubles), that replacement is honoured instead. */
const nativeFetch = globalThis.fetch;
const transport = (): typeof fetch => (globalThis.fetch !== nativeFetch ? globalThis.fetch : (undiciFetch as unknown as typeof fetch));

/** Redirects are followed by fetchPage, with the same URL and DNS checks on every hop. */
export async function publicFetch(url: string, init: RequestInit): Promise<Response> {
  const checked = checkUrl(url);
  try {
    return await transport()(checked.href, { ...init, redirect: "manual", dispatcher } as RequestInit);
  } catch (error) {
    // Node fetch wraps connector errors in TypeError; preserve our actionable refusal.
    const cause = (error as { cause?: unknown })?.cause;
    if (cause instanceof FetchError) throw cause;
    throw error;
  }
}
