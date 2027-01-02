import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const binaryAsset = /\.(?:png|svg|jpe?g|gif|webp|ico|icns|otf|ttf|woff2?|tex|sty|cls|bib|dll|so|dylib|exe|lib|a|wasm|node|jar|zip|tgz)$/i;
const sourceFile = /\.(?:rs|js|jsx|mjs|cjs|ts|tsx|css|html|py|c|h|cpp)$/i;
const provenance = /\b(?:copied|adapted|derived|ported|borrowed|vendored|forked)\s+(?:from|by)\b|\b(?:third[- ]party|spdx-license-identifier|copyright|licensed under)\b|©/i;
const defaultDirs = ['src-tauri/icons', 'docs/design/reference', 'src', 'src-tauri/src', 'public', 'docs', 'vendor', 'third-party'];

// Discovery only: neither a filename nor a copyright clue establishes origin.
// Existing review records are deliberately not consulted.
export function scanProjectMaterial(root = '.', directories = defaultDirs) {
  const found = new Map();
  const clues = [];
  const skippedLinks = [];
  const visited = new Set();
  for (const directory of directories) {
    const start = join(root, directory);
    if (!existsSync(start)) continue;
    const pending = [start];
    while (pending.length) {
      const current = pending.pop();
      const path = relative(root, current).split(sep).join('/');
      if (visited.has(path)) continue;
      visited.add(path);
      const info = lstatSync(current);
      if (info.isSymbolicLink()) { skippedLinks.push(path); continue; }
      if (info.isDirectory()) {
        for (const item of readdirSync(current)) pending.push(join(current, item));
        continue;
      }
      if (!info.isFile()) continue;
      if (binaryAsset.test(path)) {
        const bytes = readFileSync(current);
        found.set(path, { path, sha256: createHash('sha256').update(bytes).digest('hex'), outcome: 'unreviewed', reason: 'Identify origin, terms and release use' });
      } else if (sourceFile.test(path)) {
        const lines = readFileSync(current, 'utf8').split(/\r?\n/);
        for (let i = 0; i < lines.length; i++) {
          if (provenance.test(lines[i])) clues.push({ path, line: i + 1, excerpt: lines[i].trim().slice(0, 250) });
        }
      }
    }
  }
  return { assets: [...found.values()].sort((a, b) => a.path.localeCompare(b.path)),
    sourceClues: clues.sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line), skippedLinks: skippedLinks.sort() };
}
