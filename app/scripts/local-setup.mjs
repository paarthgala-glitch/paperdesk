import { readFile, writeFile, chmod } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const path = resolve(root, '.env.local');
let existing;
try { existing = await readFile(path, 'utf8'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
if (existing !== undefined) {
  console.log('app/.env.local already exists. Kept its settings unchanged.');
} else {
  const text = `# Optional OpenAI settings. Never commit or share this file.
OPENAI_API_KEY=
OPENAI_TRANSCRIPTION_MODEL=gpt-transcribe
VOICE_LIMIT=20
AI_LIMITS=80,5,4
`;
  await writeFile(path, text, { flag: 'wx', mode: 0o600 });
  await chmod(path, 0o600);
  console.log('Created app/.env.local. Add an OpenAI key only if you want AI or dictation.');
}
console.log('Next: npm run build, then npm start. Open http://localhost:5173. Notes work without any API key.');
