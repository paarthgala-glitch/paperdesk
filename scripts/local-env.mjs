import { loadEnv } from 'vite';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
export const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const localEnv = () => ({ ...loadEnv('development', root, ''), ...Object.fromEntries(Object.entries(process.env).filter(([, value]) => value !== undefined)) });
