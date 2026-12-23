/** Codes the AI routes answer with (the app's AiError codes that can come from the server). */
export type AiServerCode = "off" | "not-set-up" | "limit" | "unauthorized" | "network" | "too-long" | "server" | "bad-request";

const STATUS: Record<AiServerCode, number> = {
  off: 409,
  "not-set-up": 503,
  limit: 429,
  unauthorized: 401,
  network: 502,
  "too-long": 413,
  server: 502,
  "bad-request": 400,
};

/** A problem to show the person, in plain English. Never carries OpenAI's own message (it can echo key fragments). */
export class AiHttpError extends Error {
  code: AiServerCode;
  status: number;
  constructor(code: AiServerCode, message: string, status = STATUS[code]) {
    super(message);
    this.name = "AiHttpError";
    this.code = code;
    this.status = status;
  }
}

export const NOT_SET_UP =
  "AI isn't set up on this copy of Paperdesk yet. The owner adds the OpenAI key as OPENAI_API_KEY: in app/.env.local " +
  "for the local app (then restart it), or in the Railway backend service's Variables for the hosted app (see DEPLOYMENT.md).";

/** Plain-English meaning of an OpenAI error reply. `type`/`code` come from its JSON body; its message is never used. */
export function openAiError(status: number, type = "", code = ""): AiHttpError {
  const t = `${type} ${code}`.toLowerCase();
  if (status === 401) {
    return new AiHttpError("not-set-up", "OpenAI refused Paperdesk's key (it may have expired or been revoked). The owner needs to make a new key and set OPENAI_API_KEY again (in app/.env.local, or in Railway Variables).");
  }
  if (status === 403) {
    return new AiHttpError("server", "OpenAI didn't allow this request for the Paperdesk project. Check that gpt-6-luna and gpt-6.1-terra are allowed in the project's Limits.");
  }
  if (status === 404) {
    return new AiHttpError("server", "OpenAI doesn't offer this model to the Paperdesk project. Check worker/models.ts and the project's allowed models.");
  }
  if (status === 429) {
    if (/insufficient_quota|billing|quota/.test(t)) {
      return new AiHttpError("server", "The Paperdesk project's OpenAI credits or monthly spending limit have run out. The owner can check Billing and Limits on platform.openai.com.");
    }
    return new AiHttpError("server", "OpenAI says to slow down (too many requests). Wait a minute and try again.");
  }
  if (status === 400 || status === 413 || status === 422) {
    if (/context_length|too_long|too large|string_above_max_length/.test(t)) {
      return new AiHttpError("too-long", "That's too much text for the AI in one go. Try a shorter selection.");
    }
    return new AiHttpError("server", "OpenAI couldn't handle that request. Try again, or try a shorter question.");
  }
  if (status >= 500) {
    return new AiHttpError("server", "OpenAI is busy or having problems right now. Try again in a few minutes.");
  }
  return new AiHttpError("server", `OpenAI answered with error ${status}. Try again later.`);
}
