import type { StartupStage } from "../worker/postgres";

// Never forward driver messages, SQL, paths, connection details or arbitrary error codes.
const hints = new Map([
  ["28P01", "PostgreSQL rejected the password for this role."],
  ["28000", "PostgreSQL rejected access. Check the role and network access rules."],
  ["3D000", "The selected database does not exist on this branch."],
  ["42501", "The database role lacks permissions. Check schema and table permissions."],
  ["25006", "The database transaction is read-only. Select a writable endpoint."],
  ["53300", "The database connection limit was reached."],
  ["57P03", "The database is not ready to accept connections."],
  ["ENOTFOUND", "The database hostname could not be resolved."],
  ["EAI_AGAIN", "DNS lookup temporarily failed."],
  ["ECONNREFUSED", "The database endpoint refused the connection."],
  ["ENETUNREACH", "The database network is unreachable."],
  ["ECONNRESET", "The connection to the database was reset."],
  ["CONNECT_TIMEOUT", "The database connection timed out."],
  ["ETIMEDOUT", "The network request timed out."],
  ["CONNECTION_CLOSED", "The database connection closed unexpectedly."],
  ["CHANNEL_BINDING_REQUIRED", "The connection could not satisfy the required TLS channel binding."],
  ["ERR_TLS_CERT_ALTNAME_INVALID", "The TLS certificate does not match the database hostname."],
  ["UNABLE_TO_VERIFY_LEAF_SIGNATURE", "The database TLS certificate could not be verified."],
  ["CERT_HAS_EXPIRED", "A TLS certificate has expired."],
]);

const fallback: Record<StartupStage, string> = {
  configuration: "Check NEON_DATABASE_URL format. Use only the complete PostgreSQL URL.",
  connection: "Check database reachability, TLS and authentication.",
  schema: "Connected to PostgreSQL. Check the schema and role permissions.",
  "legacy import": "Check the attached volume, SQLite library identity and usage data. Keep the original files.",
  commit: "Could not confirm the startup transaction. Check database availability.",
};

export function databaseStartupError(stage: StartupStage, error: unknown) {
  const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
  const hint = typeof code === "string" && hints.get(code);
  return `Paperdesk could not initialize Neon [${stage}]` +
    (hint ? ` (${code}). ${hint}` : `. ${fallback[stage]}`);
}
