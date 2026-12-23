import { createHash } from "node:crypto";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));

/** Include lazy chunks as well as the initial bundle, so a first visit installs a complete offline app. */
export async function buildServiceWorker(dist = resolve(HERE, "../dist")) {
  async function files(dir, prefix = "") {
    const entries = await readdir(dir, { withFileTypes: true });
    const nested = await Promise.all(entries.map((entry) => entry.isDirectory()
      ? files(join(dir, entry.name), `${prefix}${entry.name}/`)
      : [`${prefix}${entry.name}`]));
    return nested.flat();
  }
  const paths = (await files(dist)).filter((path) => path !== "sw.js" && !path.endsWith(".map")).sort();
  const template = await readFile(resolve(HERE, "../public/sw.js"), "utf8");
  const hash = createHash("sha256").update(template);
  for (const path of paths) hash.update(path).update("\0").update(await readFile(join(dist, path))).update("\0");
  const version = hash.digest("hex").slice(0, 16);
  const shell = ["/", ...paths.map((path) => `/${path}`)];
  const source = template
    .replace(/const VERSION = .*?;/, `const VERSION = ${JSON.stringify(version)};`)
    .replace(/const SHELL = .*?;/, `const SHELL = ${JSON.stringify(shell)};`);
  await writeFile(join(dist, "sw.js"), source);
  return { version, shell };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = await buildServiceWorker();
  console.log(`Offline app: ${result.shell.length} files, version ${result.version}`);
}
