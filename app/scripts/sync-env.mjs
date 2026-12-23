import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Localhost can use the same link generated for the phone. Only the local Node
// process reads it. The browser must still explicitly enable sync.
/** @returns {Record<string, string>} */
export function localSyncEnv(root) {
  let text;
  try { text = readFileSync(resolve(root, '.reader-data/private-setup-link.txt'), 'utf8').trim(); }
  catch { return {}; }
  try {
    const url = new URL(text);
    const key = /^#\/connect\?key=([A-Za-z0-9_-]{32,128})$/.exec(url.hash)?.[1];
    if (key && url.protocol === 'https:' && !url.username && !url.password && url.pathname === '/' && !url.search)
      return { READER_SYNC_ORIGIN: url.origin, READER_ACCESS_KEY: key };
  } catch { /* Ignore invalid setup files without printing any part of the link. */ }
  return {};
}
