import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

// Stable across Node versions: unsigned 32-bit LCG, with a fixed vocabulary.
export async function generate(root, seed) {
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new Error('Seed must be an unsigned 32-bit integer');
  await mkdir(root); // Refuse to overwrite any existing directory or user data.
  let state = seed;
  const words = ['vector', 'study', 'graph', 'proof', 'sample', 'matrix', 'lesson', 'term', 'model', 'signal', 'curve', 'number'];
  const sentence = (n) => Array.from({ length: n }, () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return words[state % words.length];
  }).join(' ');
  const put = async (path, data) => writeFile(join(root, path), data, { flag: 'wx' });
  const json = (value) => JSON.stringify(value, null, 2) + '\n';
  await mkdir(join(root, 'notes'));
  await put('notes/ordinary.txt', sentence(5000) + '\n');
  await put('notes/large.txt', sentence(50000) + '\n' + Array.from({ length: 500 }, (_, i) => `\\(x_${i} = ${i} + y\\)`).join('\n') + '\n');
  await put('notes/math-heavy.txt', Array.from({ length: 1000 }, (_, i) => `${sentence(12)}\n\\[ x_${i} = \\frac{${i}+1}{2} \\]`).join('\n') + '\n');
  await put('embeds.json', json(Array.from({ length: 50 }, (_, i) => ({ id: `embed-${i}`, kind: 'synthetic-chart', values: [i, i + 1, i + 2] }))));
  await put('questions.json', json(Array.from({ length: 500 }, (_, i) => ({ id: `question-${i}`, prompt: `Question ${i}: ${sentence(8)}?`, answer: `Answer ${i}` }))));
  await put('messages.json', json(Array.from({ length: 2000 }, (_, i) => ({ id: `message-${i}`, role: i % 2 ? 'assistant' : 'user', text: sentence(20) }))));
  await mkdir(join(root, 'tree'));
  for (let d = 0; d < 50; d++) {
    const dir = `tree/folder-${String(d).padStart(2, '0')}`;
    await mkdir(join(root, dir));
    for (let f = 0; f < 100; f++) await put(`${dir}/note-${String(f).padStart(3, '0')}.txt`, sentence(12) + '\n');
  }
  await mkdir(join(root, 'tex'));
  for (const [name, sections] of [['short', 2], ['long', 100]]) {
    await mkdir(join(root, `tex/${name}`));
    const body = Array.from({ length: sections }, (_, i) => `\\section{Synthetic ${i}}\n${sentence(50)}.\n\\[x=${i}+1\\]`).join('\n');
    await put(`tex/${name}/main.tex`, `\\documentclass{article}\n\\begin{document}\n${body}\n\\end{document}\n`);
  }
  await put('pages.pdf', makePdf(300));
  await put('manifest.json', json({ format: 'lens-synthetic-fixtures-v1', seed, counts: { ordinaryWords: 5000, largeWords: 50000, largeEquations: 500, mathEquations: 1000, embeds: 50, treeFiles: 5000, pdfPages: 300, questions: 500, messages: 2000, texSections: { short: 2, long: 100 } }, note: 'Synthetic benchmark inputs; not a Lens project format.' }));
}

function makePdf(pages) {
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Count ${pages} /Kids [${Array.from({ length: pages }, (_, i) => `${3 + i * 2} 0 R`).join(' ')}] >>`];
  for (let i = 0; i < pages; i++) {
    const content = `BT /F1 12 Tf 72 720 Td (Synthetic study page ${i + 1}) Tj ET\n`;
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> >> /Contents ${4 + i * 2} 0 R >>`);
    objects.push(`<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}endstream`);
  }
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const [i, object] of objects.entries()) { offsets.push(Buffer.byteLength(pdf)); pdf += `${i + 1} 0 obj\n${object}\nendobj\n`; }
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${offsets.length}\n0000000000 65535 f \n` + offsets.slice(1).map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('');
  return pdf + `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , root, seed] = process.argv;
  if (!root || !/^(0|[1-9]\d*)$/.test(seed ?? '')) { console.error('Usage: node scripts/study-fixtures.mjs <new-directory> <uint32-seed>'); process.exitCode = 1; }
  else generate(root, Number(seed)).catch((error) => { console.error(error.message); process.exitCode = 1; });
}
