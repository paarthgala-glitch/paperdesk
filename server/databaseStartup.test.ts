import { expect, it } from "vitest";
import { databaseStartupError } from "./databaseStartup";

it.each([
  ["ENOTFOUND", "hostname"],
  ["CHANNEL_BINDING_REQUIRED", "TLS"],
  ["28P01", "password"],
  ["42501", "permissions"],
  ["CONNECT_TIMEOUT", "timed out"],
])("only emits a fixed hint and an allowlisted code for %s", (code, hint) => {
  const result = databaseStartupError("connection", { code, message: "private message", detail: "private detail" });
  expect(result).toContain(code);
  expect(result).toContain(hint);
  expect(result).not.toContain("private");
});

it("keeps stage information without exposing unknown errors or fields", () => {
  for (const error of [null, "private", new Error("private"), { code: "private", query: "private" }]) {
    const result = databaseStartupError("schema", error);
    expect(result).toContain("[schema]");
    expect(result).not.toContain("private");
  }
});
