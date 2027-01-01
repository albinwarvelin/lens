import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

// Review aid only: matching files are not evidence that a package contains
// no other licensed material, and never create or change an approval.
const metadata = JSON.parse(execFileSync('cargo', ['metadata', '--locked', '--format-version', '1'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }));
const groups = new Map();
for (const pkg of metadata.packages.filter(p => p.source)) {
  const dir = dirname(pkg.manifest_path);
  const files = readdirSync(dir, { withFileTypes: true })
    .filter(f => f.isFile() && /^(licen[cs]e|copying|notice)([._-]|$)/i.test(f.name));
  for (const file of files) {
    const hash = createHash('sha256').update(readFileSync(join(dir, file.name))).digest('hex');
    const group = groups.get(hash) ?? [];
    group.push({ package: `${pkg.name}@${pkg.version}`, file: file.name });
    groups.set(hash, group);
  }
}
console.log(JSON.stringify([...groups].filter(([, entries]) => entries.length > 1)
  .map(([sha256, entries]) => ({ sha256, entries })), null, 2));
