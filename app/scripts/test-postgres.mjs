// Use a disposable loopback cluster. Never accept a developer's database URL.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import postgres from 'postgres';

export async function startTestPostgres() {
  const bin = execFileSync('pg_config', ['--bindir'], { encoding: 'utf8' }).trim();
  const probe = createServer();
  await new Promise((resolve, reject) => {
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', resolve);
  });
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  const root = await mkdtemp(join(tmpdir(), 'reader-pg-'));
  const data = join(root, 'data');
  const pwfile = join(root, 'password');
  const password = randomBytes(20).toString('hex');
  const url = 'postgresql://reader:' + password + '@127.0.0.1:' + port + '/';
  const ctl = (...args) => execFileSync(join(bin, 'pg_ctl'), ['-D', data, '-w', ...args], { timeout: 30000 });
  try {
    await writeFile(pwfile, password, { mode: 0o600 });
    execFileSync(join(bin, 'initdb'), ['-D', data, '-U', 'reader', '-A', 'scram-sha-256', '--pwfile', pwfile, '--no-locale', '-E', 'UTF8']);
    ctl('-l', join(root, 'server.log'), '-o', "-h 127.0.0.1 -p " + port + " -c unix_socket_directories='' -F", 'start');
  } catch (error) {
    await rm(root, { recursive: true, force: true });
    throw error;
  }
  const admin = postgres(url + 'postgres', { max: 1 });
  return {
    async createDatabase() {
      const name = 'reader_' + randomBytes(8).toString('hex');
      await admin`CREATE DATABASE ${admin(name)}`;
      return url + name;
    },
    async stop() {
      await admin.end({ timeout: 2 });
      ctl('-m', 'fast', 'stop');
      await rm(root, { recursive: true, force: true });
    },
  };
}
