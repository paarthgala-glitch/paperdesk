import { createServer } from 'node:http';
import { setDefaultAutoSelectFamilyAttemptTimeout } from 'node:net';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
// A distant database can take longer than Node's short default per address, which
// fails the whole connection with ETIMEDOUT when the other addresses are unreachable.
setDefaultAutoSelectFamilyAttemptTimeout(2000);
// Railway injects runtime secrets. Never load local .env files in the hosted process.
const port = Number(process.env.PORT || 8080);
const key = process.env.READER_ACCESS_KEY?.trim() || '';
const dataDir = process.env.RAILWAY_VOLUME_MOUNT_PATH || process.env.READER_DATA_DIR;
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be between 1 and 65535.');
if (!/^[A-Za-z0-9_-]{32,128}$/.test(key)) throw new Error('Set READER_ACCESS_KEY to a random private key (npm run setup:hosted).');
const connection = process.env.NEON_DATABASE_URL?.trim();
if (!connection) throw new Error('Set NEON_DATABASE_URL to your private Neon Postgres connection string.');
process.env.NEON_DATABASE_URL = connection;
process.env.NODE_ENV = 'production';
process.env.LOCAL_ONLY = 'false';
delete process.env.READER_USAGE_FILE;
const { GET, initializeDatabase, closeDatabases, databaseStartupError } = await import('../.server/index.js');
let stage = 'configuration';
try {
  await initializeDatabase(connection, dataDir, current => { stage = current; });
} catch (error) {
  await closeDatabases().catch(() => {});
  throw new Error(databaseStartupError(stage, error));
}

const server = createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  try {
    // A fixed base prevents arbitrary Host headers influencing API routing.
    if (!req.url?.startsWith('/') || req.url.startsWith('//')) { res.writeHead(400); res.end(); return; }
    const url = new URL(req.url, 'http://paperdesk-backend.internal');
    if (url.pathname !== '/api' && !url.pathname.startsWith('/api/')) { res.writeHead(404); res.end(); return; }
    const headers = new Headers();
    for (const [name, value] of Object.entries(req.headers)) if (typeof value === 'string') headers.set(name, value);
    const controller = new AbortController();
    res.on('close', () => { if (!res.writableEnded) controller.abort(); });
    const hasBody = !['GET', 'HEAD'].includes(req.method);
    const request = new Request(url, { method: req.method, headers, signal: controller.signal,
      ...(hasBody ? { body: Readable.toWeb(req), duplex: 'half' } : {}) });
    const response = await GET(request);
    res.statusCode = response.status;
    response.headers.forEach((value, name) => res.setHeader(name, value));
    if (!response.body || req.method === 'HEAD') { res.end(); return; }
    // pipeline destroys the source when the client goes away, which cancels the stream (and the paid OpenAI request behind it).
    pipeline(Readable.fromWeb(response.body), res).catch(() => res.destroy());
  } catch {
    if (res.headersSent) res.destroy();
    else { res.writeHead(500, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ code: 'server', error: 'The backend could not complete this request.' })); }
  }
});
// Longer than the proxy in front keeps idle connections, so it never reuses one this server has just closed.
server.keepAliveTimeout = 75_000;
server.headersTimeout = 15_000;
server.requestTimeout = 120_000;
server.on('error', error => { console.error(`Backend could not start (${error.code || 'unknown error'}).`); process.exitCode = 1; });
server.listen(port, '0.0.0.0', () => console.log(`Paperdesk backend listening on port ${port}; private API access required.`));
// Stop accepting requests, give in-flight ones time to finish, and close the database pool.
async function stop() {
  const force = setTimeout(() => { server.closeAllConnections(); }, 25_000);
  force.unref();
  await new Promise(resolve => { server.close(resolve); });
  clearTimeout(force);
  await closeDatabases().catch(() => {});
  process.exit(0);
}
process.once('SIGTERM', stop); process.once('SIGINT', stop);
