import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { cachedArchive } from './license-candidates.mjs';

const maxArchive = 64 * 1024 * 1024;
const maxFile = 64 * 1024 * 1024;

export function verifyNpmArchive(bytes, integrity) {
  if (!/^sha512-[A-Za-z0-9+/]{86}==$/.test(integrity ?? '')) throw new Error('Unsupported npm integrity');
  if (bytes.length > maxArchive || createHash('sha512').update(bytes).digest('base64') !== integrity.slice(7)) throw new Error('npm archive integrity mismatch or size limit exceeded');
}

// Enumerate and check the archive before writing anything. Reject links,
// unusual tar entries and names that are unsafe on either Windows or macOS.
export function materializeArchive(bytes, root) {
  const tar = args => execFileSync('tar', args, { input: bytes, maxBuffer: maxArchive, stdio: ['pipe', 'pipe', 'pipe'] });
  const names = tar(['-tf', '-']).toString('utf8').split(/\r?\n/).filter(Boolean);
  const details = tar(['-tvf', '-']).toString('utf8').split(/\r?\n/).filter(Boolean);
  if (names.length !== details.length || names.length > 2000) throw new Error('Unsupported npm archive listing');
  const files = [];
  const seen = new Set();
  for (let i = 0; i < names.length; i++) {
    const name = names[i];
    const type = details[i][0];
    if (!name.startsWith('package/') || /[\\:\x00-\x1f<>"|?*]/.test(name) || name.split('/').some(part =>
      part === '..' || part === '.' || /[. ]$/.test(part) || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part))) throw new Error('Unsafe npm archive path');
    if (type !== '-' && type !== 'd') throw new Error('Unsupported npm archive entry type');
    if (type === 'd') continue;
    const relative = name.slice('package/'.length);
    if (!relative || seen.has(relative.toLowerCase())) throw new Error('Duplicate npm archive path');
    seen.add(relative.toLowerCase());
    files.push({ name, relative });
  }
  let total = 0;
  for (const file of files) {
    const dest = resolve(root, file.relative);
    if (!dest.startsWith(resolve(root) + sep)) throw new Error('Unsafe npm archive path');
    const content = tar(['-xOf', '-', '--', file.name]);
    total += content.length;
    if (content.length > maxFile || total > 128 * 1024 * 1024) throw new Error('npm archive expansion limit exceeded');
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, content, { flag: 'wx' });
  }
}

async function download(url, integrity) {
  if (!/^sha512-[A-Za-z0-9+/]{86}==$/.test(integrity ?? '')) throw new Error('Unsupported npm integrity');
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' || parsed.hostname !== 'registry.npmjs.org' || parsed.username || parsed.password || parsed.port) throw new Error('Unsupported npm archive host');
  const response = await fetch(parsed, { redirect: 'error', signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error(`npm registry returned HTTP ${response.status}`);
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > maxArchive) throw new Error('npm archive exceeds size limit');
    chunks.push(chunk);
  }
  const bytes = Buffer.concat(chunks);
  verifyNpmArchive(bytes, integrity);
  return bytes;
}

// Sources are materialized only from integrity-verified registry archives.
// Network failures are recorded per package; they never become approvals.
export async function acquireNpmSources(entries, lock, workDir, { offline = false, progress = () => {}, fetchArchive = download } = {}) {
  const failures = new Map();
  let connectionFailures = 0;
  let index = 0;
  const packages = entries.filter(item => item.ecosystem === 'npm');
  for (const [position, entry] of packages.entries()) {
    progress(position, packages.length, `${entry.name}@${entry.version}`);
    const pkg = lock.packages[entry.path];
    if (!pkg) { failures.set(entry.path, 'Missing npm lock entry'); continue; }
    let bytes;
    let fetched = false;
    try { bytes = cachedArchive(entry, lock, new Map()); }
    catch (error) {
      if (offline || connectionFailures >= 3) {
        failures.set(entry.path, offline ? error.message : 'Registry unavailable after three connection failures');
        continue;
      }
      try {
        bytes = await fetchArchive(pkg.resolved, pkg.integrity);
        verifyNpmArchive(bytes, pkg.integrity);
        fetched = true;
        connectionFailures = 0;
      }
      catch (fetchError) {
        failures.set(entry.path, `Archive fetch failed: ${fetchError.message}`);
        if (fetchError.cause || fetchError.name === 'TimeoutError') connectionFailures++;
        continue;
      }
    }
    if (fetched || !existsSync(entry.path)) entry.auditArchive = bytes;
    if (!existsSync(entry.path)) {
      try {
        const root = join(workDir, String(index++));
        materializeArchive(bytes, root);
        entry.auditRoot = root;
      } catch (error) { failures.set(entry.path, `Archive inspection failed: ${error.message}`); }
    }
  }
  progress(packages.length, packages.length);
  return failures;
}
