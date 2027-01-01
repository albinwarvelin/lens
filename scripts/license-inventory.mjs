import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// Metadata describes all locked targets; a runtime candidate is not proof that
// its code is actually shipped. Build dependencies stay visible in the report.
export function inventory(metadata, lock) {
  const nodes = new Map(metadata.resolve.nodes.map(node => [node.id, node]));
  const runtime = new Set();
  function visit(id) {
    if (runtime.has(id)) return;
    runtime.add(id);
    for (const dep of nodes.get(id)?.deps ?? []) {
      if (dep.dep_kinds.some(kind => kind.kind === null)) visit(dep.pkg);
    }
  }
  const app = metadata.packages.find(pkg => pkg.name === 'lens-desktop' && pkg.source === null);
  if (!app) throw new Error('Cargo workspace application not found');
  visit(app.id);
  const cargo = metadata.packages.filter(pkg => pkg.source !== null).map(pkg => ({
    ecosystem: 'cargo', name: pkg.name, version: pkg.version,
    license: pkg.license || null, usage: runtime.has(pkg.id) ? 'runtime candidate' : 'build or other target',
    source: pkg.repository || pkg.source, manifest: pkg.manifest_path,
  }));
  const npm = Object.entries(lock.packages).filter(([path]) => path).map(([path, pkg]) => ({
    ecosystem: 'npm', name: pkg.name || path.split('node_modules/').pop(), version: pkg.version,
    license: pkg.license || null, usage: pkg.dev ? 'development' : 'runtime candidate',
    source: pkg.resolved || null, path,
  }));
  return [...cargo, ...npm].sort((a, b) => `${a.ecosystem}:${a.name}@${a.version}`.localeCompare(`${b.ecosystem}:${b.name}@${b.version}`));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const metadata = JSON.parse(execFileSync('cargo', ['metadata', '--locked', '--format-version', '1'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }));
    const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
    const entries = inventory(metadata, lock);
    console.log(JSON.stringify(entries, null, 2));
    const missing = entries.filter(entry => !entry.license);
    console.error(`${entries.length} entries; ${missing.length} without a license expression. All entries require individual review.`);
    if (missing.length) process.exitCode = 1;
  } catch (error) {
    console.error(`Inventory failed: ${error.message}`);
    process.exitCode = 1;
  }
}
