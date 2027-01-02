import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

// Only fixed GitHub revisions from the package's own Cargo VCS metadata are
// eligible. Moving branches, dirty packages and arbitrary hosts are excluded.
export function upstreamCandidates(entry, vcs) {
  const repo = /^https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/.exec(entry.source ?? '');
  const revision = vcs?.git?.sha1;
  if (!repo || !/^[0-9a-f]{40}$/i.test(revision ?? '') || vcs.git.dirty) return [];
  const path = vcs.path_in_vcs || '';
  if (typeof path !== 'string' || path.startsWith('/') || path.split('/').some(part => part === '..' || part === '.') || /[^A-Za-z0-9_./-]/.test(path)) return [];
  const folders = [...new Set([path.replace(/\/$/, ''), ''])];
  return folders.flatMap(folder => ['LICENSE', 'LICENSE.txt', 'LICENSE.md', 'LICENSE-MIT', 'LICENSE-MIT.txt', 'LICENSE-APACHE', 'COPYING', 'NOTICE', 'COPYRIGHT'].map(name =>
    `https://raw.githubusercontent.com/${repo[1]}/${repo[2]}/${revision}/${folder ? `${folder}/` : ''}${name}`));
}

export async function inspectUpstream(entries, held, { offline = false, fetcher = fetch, progress = () => {} } = {}) {
  const byKey = new Map(entries.map(entry => [`${entry.ecosystem}:${entry.name}@${entry.version}`, entry]));
  const cache = new Map();
  const texts = new Map();
  let connectionFailures = 0;
  for (const [position, result] of held.entries()) {
    progress(position, held.length, result.key);
    const entry = entries[result.inventoryIndex] ?? byKey.get(result.key);
    if (entry?.ecosystem !== 'cargo' || !result.evidence.issues.includes('No license or notice file found')) continue;
    let vcs;
    try { vcs = JSON.parse(readFileSync(join(dirname(entry.manifest), '.cargo_vcs_info.json'), 'utf8')); }
    catch { result.upstream = { status: 'No usable packaged VCS metadata' }; continue; }
    const urls = upstreamCandidates(entry, vcs);
    if (!urls.length) { result.upstream = { status: 'No clean pinned GitHub revision' }; continue; }
    const found = [];
    for (const url of urls) {
      if (offline || connectionFailures >= 3) break;
      progress(position, held.length, `${result.key} ${url.slice(url.lastIndexOf('/') + 1)}`);
      if (!cache.has(url)) {
        try {
          const response = await fetcher(url, { redirect: 'error', signal: AbortSignal.timeout(10000) });
          connectionFailures = 0;
          if (response.status === 404) cache.set(url, null);
          else if (!response.ok) cache.set(url, { error: `HTTP ${response.status}` });
          else {
            const chunks = [];
            let size = 0;
            for await (const chunk of response.body) {
              size += chunk.length;
              if (size > 1024 * 1024) throw new Error('Upstream text too large');
              chunks.push(chunk);
            }
            const body = Buffer.concat(chunks);
            const hash = createHash('sha256').update(body).digest('hex');
            texts.set(hash, body);
            cache.set(url, { url, sha256: hash });
          }
        } catch { connectionFailures++; break; }
      }
      const item = cache.get(url);
      if (item) found.push(item);
    }
    result.upstream = { revision: vcs.git.sha1, status: offline ? 'Offline' : connectionFailures >= 3 ? 'Network unavailable after repeated failures' : connectionFailures ? 'Connection failed before all paths were examined' : 'Examined pinned paths', files: found,
      note: 'Discovery only: packaged VCS metadata and upstream terms do not by themselves establish that the package matches this revision.' };
  }
  progress(held.length, held.length);
  return texts;
}
