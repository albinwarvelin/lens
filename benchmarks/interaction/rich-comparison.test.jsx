// @vitest-environment jsdom
import { expect, test, vi } from 'vitest';
import { makeRichNote, measureMathInput, setupComparison, startKeyboardBenchmark } from './rich-comparison.jsx';
import { createExperiment } from './math-experiment.js';

const bridge = vi.hoisted(() => ({ snapshot: '', corrupt: false }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: async (name, args) => {
  if (name === 'save') { bridge.snapshot = args.document; return; }
  if (name === 'reopen') return bridge.corrupt ? '{' : bridge.snapshot;
  throw new Error('Unexpected command');
} }));

test('seeded rich documents contain the requested words and unique equations', () => {
  for (const [words, count] of [[5000, 100], [50000, 500]]) {
    const doc = makeRichNote(words, count);
    const entries = doc.content.flatMap((paragraph) => paragraph.content);
    const text = entries.filter((entry) => entry.type === 'text').map((entry) => entry.text).join(' ');
    const equations = entries.filter((entry) => entry.type === 'equation');
    expect(text.trim().split(/\s+/)).toHaveLength(words);
    expect(new Set(equations.map((entry) => entry.attrs.id)).size).toBe(count);
    expect(doc).toEqual(makeRichNote(words, count));
  }
});

test('keyboard benchmark checks the edited text and excludes warm-up events', async () => {
  document.body.innerHTML = '<div id="fake-editor" contenteditable="true"></div><textarea id="output"></textarea>';
  const element = document.querySelector('#fake-editor');
  let text = 'initial';
  const chain = { focus() { return this; }, setTextSelection() { return this; }, run() {} };
  const editor = { view: { dom: element }, getText: () => text, chain: () => chain };
  element.addEventListener('keydown', (event) => { if (event.key === 'a') text = 'a' + text; });
  vi.stubGlobal('requestAnimationFrame', (callback) => setTimeout(() => callback(performance.now()), 0));
  try {
    await new Promise((resolve) => {
      startKeyboardBenchmark(editor, document.querySelector('#output'), resolve, { warmup: 1, samples: 2, acceptEvent: () => true });
      for (let i = 0; i < 3; i++) element.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    });
    const result = JSON.parse(document.querySelector('#output').value);
    expect(result.samplesMs).toHaveLength(2);
    expect(result.inputCount).toBe(3);
    expect(result.textMatches).toBe(true);
  } finally { vi.unstubAllGlobals(); }
});

test('math benchmark verifies Tab, caret and undo inside a fraction', async () => {
  document.body.innerHTML = '<div id="note"></div><div id="math"></div><p id="status"></p>';
  const experiment = createExperiment(document.querySelector('#note'), document.querySelector('#math'), document.querySelector('#status'));
  experiment.math.view.scrollToSelection = () => {}; // jsdom has no layout rectangles.
  vi.stubGlobal('requestAnimationFrame', (callback) => setTimeout(() => callback(performance.now()), 0));
  const previews = [];
  try {
    const result = await measureMathInput(experiment.math, document.querySelector('#status'), (source) => previews.push(source), { warmup: 1, samples: 3 });
    expect(result).toMatchObject({ menus: 3, accepted: 3, caretMatches: 3, undos: 3 });
    expect(result.samplesMs).toHaveLength(3);
    expect(previews).toContain('\\frac{a\\frac{}{}}{b}');
  } finally { experiment.note.destroy(); experiment.math.destroy(); vi.unstubAllGlobals(); }
});

test('both candidates render equations and apply a selected source edit', async () => {
  document.body.innerHTML = `<input type="radio" name="candidate" value="dom" checked><input type="radio" name="candidate" value="react">
    <input type="radio" name="size" value="ordinary" checked><button id="load-editor"></button><button id="run-editor"></button><button id="run-keyboard"></button><button id="run-hybrid"></button><button id="save-editor"></button><button id="record-editor"></button><input id="save-during-run" type="checkbox">
    <div id="candidate-editor"></div><textarea id="equation-source"></textarea><button id="apply-equation"></button><button id="open-visual"></button><button id="close-visual"></button><div id="visual-field"></div><textarea id="editor-result"></textarea><textarea id="keyboard-result"></textarea><textarea id="hybrid-result"></textarea>`;
  const comparison = setupComparison();
  for (const kind of ['dom', 'react']) {
    document.querySelector(`input[name="candidate"][value="${kind}"]`).checked = true;
    document.querySelector('#load-editor').click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const equations = document.querySelectorAll('#candidate-editor .equation-view');
    expect(equations.length).toBe(100);
    equations[0].click();
    const source = document.querySelector('#equation-source');
    expect(source.value).toBe('x_0 = \\frac{0+1}{2}');
    comparison.getEditor().commands.insertContentAt(1, 'prefix ');
    source.value = 'z^2';
    document.querySelector('#apply-equation').click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(document.querySelector('#candidate-editor .equation-view').textContent).toContain('z');
    const json = comparison.getEditor().getJSON();
    expect(json.content[0].content.find((entry) => entry.type === 'equation').attrs).toEqual({ id: 'eq-0', latex: 'z^2' });
  }
  document.querySelector('#candidate-editor .equation-view').click();
  const rawSource = document.querySelector('#equation-source');
  rawSource.value = '\\unknown{a}\n\\frac{x}{y}';
  document.querySelector('#apply-equation').click();
  expect(comparison.getEditor().getJSON().content[0].content.find((entry) => entry.type === 'equation').attrs.latex).toBe(rawSource.value);
  document.querySelector('#save-editor').click();
  await new Promise((resolve) => setTimeout(resolve, 0));
  const saved = JSON.parse(document.querySelector('#editor-result').value).snapshot;
  expect(saved.exactBytes).toBe(true);
  expect(saved.documentEqual).toBe(true);
  const before = comparison.getEditor().getJSON();
  bridge.corrupt = true;
  document.querySelector('#save-editor').click();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(JSON.parse(document.querySelector('#editor-result').value).error).toBeTruthy();
  expect(comparison.getEditor().getJSON()).toEqual(before);
  bridge.corrupt = false;
});
