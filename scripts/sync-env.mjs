import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// The private setup file connects localhost to the hosted library. Only the local Node
// process reads it. The browser must still explicitly enable sync.
/** @returns {Record<string, string>} */
export function localSyncEnv(root) {
  const read = name => readFileSync(resolve(root, '.reader-data', name), 'utf8').trim();
  try {
    let address;
    try { address = read('sync-origin.txt'); }
    catch (error) {
      if (error.code !== 'ENOENT') return {};
      // Keep existing localhost installations working without generating new password links.
      const legacy = new URL(read('private-setup-link.txt'));
      const key = /^#\/connect\?key=([A-Za-z0-9_-]{32,128})$/.exec(legacy.hash)?.[1];
      if (key && legacy.protocol === 'https:' && !legacy.username && !legacy.password && legacy.pathname === '/' && !legacy.search)
        return { READER_SYNC_ORIGIN: legacy.origin, READER_ACCESS_KEY: key };
      return {};
    }
    const url = new URL(address);
    const key = /^READER_ACCESS_KEY=([A-Za-z0-9_-]{32,128})$/m.exec(read('hosted-access.env'))?.[1];
    if (key && url.protocol === 'https:' && url.origin === address)
      return { READER_SYNC_ORIGIN: url.origin, READER_ACCESS_KEY: key };
  } catch { /* Ignore missing or invalid settings without logging credentials. */ }
  return {};
}
