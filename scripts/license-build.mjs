import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { key } from './license-release.mjs';

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const hash = path => sha256(readFileSync(path));
const portable = path => path.replaceAll(sep, '/');

// Use the compiler's exact archive names to disambiguate multiple versions of
// a crate. A missing symbol is not evidence that a crate was excluded.
export function linkedCrates(map, artifacts) {
  const linked = new Set();
  const unmatched = new Set();
  for (const match of map.matchAll(/\b(lib[\w]+-[a-f0-9]{16})(?:\.rlib[:(]|:)/g)) {
    const archive = match[1];
    if (artifacts.has(archive)) linked.add(artifacts.get(archive));
    else unmatched.add(archive);
  }
  if (!linked.size) throw new Error('No Cargo archives matched the linker map');
  return { linked, unmatched };
}

export function frontendInputs(output, entries) {
  const packages = new Map(entries.filter(entry => entry.ecosystem === 'npm').map(entry => [entry.path, key(entry)]));
  const modules = new Map();
  const generated = new Set();
  for (const chunk of output) {
    if (chunk.type !== 'chunk') continue;
    for (const [id, module] of Object.entries(chunk.modules)) {
      if (module.renderedLength === 0) continue;
      if (id.startsWith('\0')) {
        generated.add(id.slice(1));
        continue;
      }
      const path = portable(relative('.', id.split('?')[0]));
      if (!path.includes('node_modules/')) continue;
      let dir = dirname(path);
      while (dir !== '.' && dir !== dirname(dir) && !packages.has(portable(dir))) dir = dirname(dir);
      const name = packages.get(portable(dir));
      if (!name) throw new Error(`Frontend module outside locked inventory: ${path}`);
      modules.set(path, name);
    }
  }
  if (!modules.size) throw new Error('No npm modules matched the frontend build');
  return { modules, generated };
}

function loaderEvidence(map, entry, outDir) {
  if (!entry || !outDir || !/libwebview2_com_sys-[a-f0-9]+:loader_impl\.obj/.test(map)) {
    return 'WebView2 loader inclusion unresolved';
  }
  const name = 'x64/WebView2LoaderStatic.lib';
  const loader = hash(join(dirname(entry.manifest), name));
  if (hash(join(outDir, name)) !== loader) throw new Error('WebView2 loader differs from the build-script copy');
  const sdk = 'target/webview2-1.0.3800.47.nupkg';
  const evidence = `WebView2 loader_impl.obj linked; crate and build copy match SHA-256 ${loader}`;
  if (!existsSync(sdk)) return `${evidence}\nSDK archive unavailable; upstream match unresolved`;
  if (hash(sdk) !== '56c9f26bdd07916a2d1949fb58a5c7e434dfa1173577dca879206050c4e718db') {
    throw new Error('Unexpected WebView2 SDK archive hash');
  }
  const bytes = execFileSync('tar', ['-xOf', sdk, `build/native/${name}`], { maxBuffer: 16 * 1024 * 1024 });
  if (sha256(bytes) !== loader) throw new Error('WebView2 loader differs from the SDK');
  return `${evidence}\nMatches the verified Microsoft.Web.WebView2 1.0.3800.47 SDK archive`;
}

export async function inspectBuild(dir, entries, approved) {
  const host = execFileSync('rustc', ['-vV'], { encoding: 'utf8' }).match(/^host: (.+)$/m)?.[1];
  const windows = host === 'x86_64-pc-windows-msvc';
  if (!windows && !/^(aarch64|x86_64)-apple-darwin$/.test(host)) throw new Error(`Unsupported build host: ${host}`);
  const stage = mkdtempSync(join(dir, 'build-'));
  const frontend = resolve(stage, 'frontend');
  const mapPath = resolve(stage, 'lens.map');
  const { build } = await import('vite');
  const bundle = await build({ logLevel: 'warn', build: { outDir: frontend, emptyOutDir: false } });
  const output = [bundle].flatMap(result => result.output);
  const { modules, generated } = frontendInputs(output, entries);
  const config = JSON.stringify({ build: { frontendDist: portable(relative('src-tauri', frontend)) } });
  const linkArg = windows ? `/MAP:${mapPath}` : `-Wl,-map,${mapPath}`;
  const messages = execFileSync('cargo', ['rustc', '--locked', '--offline', '--release', '-p', 'lens-desktop',
    '--features', 'tauri/custom-protocol', '--target-dir', join(dir, 'native'), '--message-format=json',
    '--', '-C', `link-arg=${linkArg}`], {
    env: { ...process.env, TAURI_CONFIG: config }, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const crates = new Map(entries.filter(e => e.ecosystem === 'cargo').map(e => [resolve(e.manifest), e]));
  const artifacts = new Map();
  const compiled = new Set();
  let executable;
  let loader;
  const buildOutputs = new Map();
  const features = new Map();
  for (const line of messages.trim().split('\n')) {
    const item = JSON.parse(line);
    if (item.reason === 'build-script-executed') buildOutputs.set(item.package_id, item.out_dir);
    if (item.reason !== 'compiler-artifact') continue;
    if (item.target.name === 'lens-desktop') executable = item.executable;
    const entry = crates.get(resolve(item.manifest_path));
    if (!entry) continue;
    compiled.add(key(entry));
    if (entry.name === 'webview2-com-sys') loader = { entry, outDir: buildOutputs.get(item.package_id) };
    if (item.target.kind.includes('lib')) features.set(key(entry), item.features);
    for (const file of item.filenames.filter(file => file.endsWith('.rlib'))) {
      artifacts.set(basename(file, '.rlib'), key(entry));
    }
  }
  if (!executable) throw new Error('No Lens executable reported by Cargo');
  const dependencies = portable(readFileSync(executable.replace(/(?:\.exe)?$/, '.d'), 'utf8'));
  for (const file of output) {
    if (!dependencies.includes(portable(join(frontend, file.fileName)).replaceAll(' ', '\\ '))) {
      throw new Error(`Cargo did not report the generated frontend file: ${file.fileName}`);
    }
  }
  const map = readFileSync(mapPath, 'utf8');
  const { linked, unmatched } = linkedCrates(map, artifacts);
  const emitted = new Set(modules.values());
  const contributors = new Set([...linked, ...emitted]);
  const pending = [...contributors].filter(id => !approved.has(id)).sort();
  const lines = [`## Diagnostic build — ${host}`, `Build directory: ${stage}`,
    `Executable SHA-256 ${hash(executable)}`, `Link map SHA-256 ${sha256(map)}`,
    `${linked.size} linked crates | ${emitted.size} npm contributors | ${pending.length} without approval`,
    'Only positive matches are evidence of inclusion. Other compiled packages may contribute indirectly.',
    ...pending.map(id => `  Needs review: ${id}`), '',
    '## Frontend files and rendered modules',
    ...output.map(file => `  ${file.fileName} | SHA-256 ${hash(join(frontend, file.fileName))}`),
    ...[...modules].map(([path, id]) => `  ${id} | ${path}`),
    ...[...generated].map(id => `  Generated code, check attribution: ${id}`), '',
    '## Native evidence', ...[...linked].sort().map(id => `  ${id} | features: ${features.get(id)?.join(', ') || 'none'}`),
    ...[...unmatched].sort().map(id => `  Unmatched archive: ${id}`),
    ...(windows ? [loaderEvidence(map, loader?.entry, loader?.outDir)] : []),
    '## Compiled without a matched linker symbol',
    ...[...compiled].filter(id => !linked.has(id)).sort(), ''];
  return { lines, contributors, pending };
}
