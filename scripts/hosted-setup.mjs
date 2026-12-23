import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const folder = resolve(root, '.reader-data');
const file = resolve(folder, 'hosted-access.env');
await mkdir(folder, { recursive: true, mode: 0o700 });
try { await writeFile(file, `READER_ACCESS_KEY=${randomBytes(32).toString('base64url')}\n`, { flag: 'wx', mode: 0o600 }); }
catch (e) { if (e.code !== 'EEXIST') throw e; }
console.log('Private access key saved in .reader-data/hosted-access.env. Copy it into Railway Variables; never add it to Vercel or Git. Existing keys are kept.');
if (process.argv[2]) {
  const url = new URL(process.argv[2]);
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error('Supply only your deployed Paperdesk HTTPS origin.');
  const key = /^READER_ACCESS_KEY=([A-Za-z0-9_-]{32,128})$/m.exec(await readFile(file, 'utf8'))?.[1];
  if (!key) throw new Error('The saved hosted access key is invalid.');
  await writeFile(resolve(folder, 'private-setup-link.txt'), `${url.origin}/#/connect?key=${key}\n`, { mode: 0o600 });
  console.log('Private setup link saved in .reader-data/private-setup-link.txt. Open it on your phone. Restart local Paperdesk on your Mac or open the same link there. Turn on sync in Settings on each device.');
}
