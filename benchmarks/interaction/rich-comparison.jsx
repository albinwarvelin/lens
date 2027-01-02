import React from 'react';
import { Editor, Node, mergeAttributes } from '@tiptap/core';
import { EditorContent, ReactNodeViewRenderer, NodeViewWrapper } from '@tiptap/react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { invoke } from '@tauri-apps/api/core';
import StarterKit from '@tiptap/starter-kit';
import katex from 'katex';
import 'katex/dist/katex.min.css';
import 'mathlive/fonts.css';
import { makeNote } from './workload.js';

export function makeRichNote(words, equations, seed = 42) {
  const allWords = makeNote(seed, words).split(' ');
  const content = [];
  let inserted = 0;
  for (let offset = 0; offset < words; offset += 50) {
    const text = allWords.slice(offset, offset + 50).join(' ');
    const paragraph = [{ type: 'text', text }];
    const desired = Math.floor(Math.min(offset + 50, words) * equations / words);
    while (inserted < desired) {
      paragraph.push({ type: 'text', text: ' ' }, { type: 'equation', attrs: { id: `eq-${inserted}`, latex: `x_${inserted} = \\frac{${inserted}+1}{2}` } });
      inserted++;
    }
    content.push({ type: 'paragraph', content: paragraph });
  }
  return { type: 'doc', content };
}

function renderLatex(latex) {
  return katex.renderToString(latex, { throwOnError: false, trust: false });
}

function EquationReact({ node }) {
  return <NodeViewWrapper as="span" className="equation-view" contentEditable={false} dangerouslySetInnerHTML={{ __html: renderLatex(node.attrs.latex) }} />;
}

function equationExtension(kind, selectEquation) {
  return Node.create({
    name: 'equation', group: 'inline', inline: true, atom: true, selectable: true,
    addAttributes: () => ({ id: { default: null }, latex: { default: '' } }),
    parseHTML: () => [{ tag: 'span[data-equation]' }],
    renderHTML: ({ HTMLAttributes }) => ['span', mergeAttributes(HTMLAttributes, { 'data-equation': '' })],
    addNodeView() {
      if (kind === 'react') {
        const view = ReactNodeViewRenderer(EquationReact);
        return (props) => {
          const rendered = view(props);
          rendered.dom.addEventListener('click', () => selectEquation(props.getPos()));
          return rendered;
        };
      }
      return ({ node, getPos }) => {
        const dom = document.createElement('span');
        dom.className = 'equation-view';
        dom.contentEditable = 'false';
        const render = (current) => { dom.innerHTML = renderLatex(current.attrs.latex); };
        render(node);
        dom.addEventListener('click', () => selectEquation(getPos()));
        return { dom, update: (next) => { if (next.type.name !== 'equation') return false; render(next); return true; } };
      };
    },
  });
}

export async function measureEditor(editor, { warmup = 10, samples = 100, isSaving = () => false, onMeasuredStart = () => {} } = {}) {
  const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
  const samplesMs = [], frameIntervalsMs = [], savingSamplesMs = [];
  for (let i = 0; i < warmup + samples; i++) {
    const prior = await frame();
    if (i === warmup) onMeasuredStart();
    const saving = isSaving();
    const start = performance.now();
    editor.commands.insertContentAt({ from: 1, to: 2 }, i % 2 ? 'v' : 's');
    const next = await frame();
    if (i >= warmup) { const duration = Math.max(0, next - start); samplesMs.push(duration); frameIntervalsMs.push(Math.max(0, next - prior)); if (saving) savingSamplesMs.push(duration); }
  }
  return { samplesMs, frameIntervalsMs, savingSamplesMs, longFrames: frameIntervalsMs.filter((value) => value > 16.7).length,
    definition: 'Programmatic ProseMirror transaction to next requestAnimationFrame callback; scheduling proxy, not physical input or display paint.' };
}

// Used by the Windows runner, which sends keys through the OS input path.
// requestAnimationFrame precedes painting; it is not a display-presentation timestamp.
export function startKeyboardBenchmark(editor, output, done, { warmup = 10, samples = 100, acceptEvent = (event) => event.isTrusted } = {}) {
  const initialState = editor.state, initial = editor.getText(), durations = [], eventEntries = [];
  let count = 0, pending = 0, lastMeasuredTime = null, firstMeasuredTime = null, finished = false;
  let observer = null;
  try {
    if (typeof PerformanceObserver !== 'undefined' && PerformanceObserver.supportedEntryTypes?.includes('event')) {
      observer = new PerformanceObserver((list) => eventEntries.push(...list.getEntries().filter((entry) => entry.name === 'keydown')));
      observer.observe({ type: 'event', durationThreshold: 16 });
    }
  } catch { observer = null; }
  output.value = 'Typing';
  const cleanup = () => { document.removeEventListener('keydown', onKey, true); observer?.disconnect(); };
  const timer = setTimeout(() => {
    if (finished) return;
    finished = true; cleanup();
    if (editor.getText() === 'a'.repeat(count) + initial && initialState) editor.view.updateState(initialState);
    output.value = JSON.stringify({ error: `Timed out after ${count} keyboard events.` }); done();
  }, 30000);
  const onKey = (event) => {
    if (finished || !acceptEvent(event) || event.key !== 'a' || !editor.view.dom.contains(event.target) || count >= warmup + samples) return;
    count++;
    const observed = count > warmup;
    if (observed) { firstMeasuredTime ??= event.timeStamp; lastMeasuredTime = event.timeStamp; pending++; }
    const start = performance.now();
    requestAnimationFrame((next) => {
      if (finished || !observed) return;
      durations.push(Math.max(0, next - start)); pending--;
      if (count === warmup + samples && pending === 0) {
        // Event Timing entries arrive asynchronously after rendering.
        setTimeout(() => {
          if (finished) return;
          finished = true; clearTimeout(timer);
          if (observer) eventEntries.push(...observer.takeRecords().filter((entry) => entry.name === 'keydown'));
          cleanup();
          const events = eventEntries.filter((entry) => entry.startTime >= firstMeasuredTime && entry.startTime <= lastMeasuredTime)
            .map((entry) => ({ duration: entry.duration, startTime: entry.startTime, interactionId: entry.interactionId }));
          const textMatches = editor.getText() === 'a'.repeat(warmup + samples) + initial;
          if (textMatches && initialState) editor.view.updateState(initialState);
          output.value = JSON.stringify({ samplesMs: durations, warmup, inputCount: count, textMatches,
            eventTiming: { supported: Boolean(observer), thresholdMs: 16, entries: events, definition: 'Trusted keydown Event Timing entries at or above the browser threshold; durations are coarsened and shorter events are omitted.' },
            definition: 'Windows-generated trusted keydown to next requestAnimationFrame callback; input-to-frame proxy, not physical key-to-display latency.' });
          done();
        }, 1000);
      }
    });
  };
  document.addEventListener('keydown', onKey, true);
  editor.chain().focus().setTextSelection(1).run();
  return cleanup;
}

export function recordInteractions(editor, isSaving = () => false) {
  const entries = [];
  let listening = true, composing = false, compositionStarts = 0, compositionEnds = 0, dropped = 0;
  const scopeFor = (target) => editor.view.dom.contains(target) ? 'rich-note' :
    document.getElementById('math-source')?.contains(target) ? 'raw-math-experiment' :
    document.getElementById('visual-field')?.contains(target) ? 'visual-math' : null;
  const collect = (kind, scope) => {
    const start = performance.now(), wasComposing = composing, wasSaving = isSaving();
    const suggestionVisible = Boolean(document.getElementById('suggestion')?.textContent);
    requestAnimationFrame(() => requestAnimationFrame((end) => { if (entries.length < 10000) entries.push({ kind, scope, durationMs: Math.max(0, end - start), composing: wasComposing, saving: wasSaving, suggestionVisible }); else dropped++; }));
  };
  const beforeInput = (event) => { const scope = scopeFor(event.target); if (listening && event.isTrusted && scope) collect(event.inputType || 'beforeinput', scope); };
  const keydown = (event) => {
    const scope = scopeFor(event.target);
    if (!listening || !event.isTrusted || !scope) return;
    if (event.key === 'Tab') collect('keydown:Tab', scope);
    else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) collect('keydown:character', scope);
  };
  const selection = (event) => { if (listening && event.isTrusted && editor.isFocused) collect('selectionchange', 'rich-note'); };
  const compositionStart = (event) => { if (event.isTrusted && scopeFor(event.target)) { composing = true; compositionStarts++; } };
  const compositionEnd = (event) => { if (event.isTrusted && scopeFor(event.target)) { composing = false; compositionEnds++; } };
  document.addEventListener('beforeinput', beforeInput, true);
  document.addEventListener('keydown', keydown, true);
  document.addEventListener('compositionstart', compositionStart, true);
  document.addEventListener('compositionend', compositionEnd, true);
  document.addEventListener('selectionchange', selection);
  return async () => {
    listening = false;
    document.removeEventListener('beforeinput', beforeInput, true);
    document.removeEventListener('keydown', keydown, true);
    document.removeEventListener('compositionstart', compositionStart, true);
    document.removeEventListener('compositionend', compositionEnd, true);
    document.removeEventListener('selectionchange', selection);
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return { entries, dropped, compositionStarts, compositionEnds, compositionActiveAtStop: composing, definition: 'Trusted beforeinput, character or Tab keydown, or focused selectionchange to second requestAnimationFrame callback; scheduling proxy, not physical key-to-display latency.' };
  };
}

export async function measureMathInput(math, suggestion, updatePreview, { warmup = 10, samples = 100 } = {}) {
  const source = '\\frac{a/}{b}', expected = '\\frac{a\\frac{}{}}{b}';
  const cursor = source.indexOf('/') + 2;
  const samplesMs = [];
  let menus = 0, accepted = 0, undos = 0, caretMatches = 0;
  const update = () => updatePreview(math.getText());
  math.on('update', update);
  try {
    math.commands.setContent({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: source }] }] });
    update();
    for (let i = 0; i < warmup + samples; i++) {
      math.commands.setTextSelection(cursor);
      const offered = Boolean(suggestion.textContent);
      const event = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
      const start = performance.now();
      math.view.dom.dispatchEvent(event);
      const next = await new Promise((resolve) => requestAnimationFrame(resolve));
      const changed = math.getText() === expected;
      const caret = math.state.selection.from === cursor + 5;
      math.commands.undo();
      const restored = math.getText() === source;
      if (i >= warmup) {
        samplesMs.push(Math.max(0, next - start));
        if (offered) menus++;
        if (event.defaultPrevented && changed) accepted++;
        if (caret) caretMatches++;
        if (restored) undos++;
      }
      if (!offered || !changed || !restored || !caret) throw new Error('Math suggestion, caret or undo verification failed');
    }
    return { samplesMs, menus, accepted, caretMatches, undos, warmup };
  } finally { math.off('update', update); }
}

export function setupComparison(experiment = null) {
  const byId = (id) => document.getElementById(id);
  const source = byId('equation-source'), apply = byId('apply-equation'), result = byId('editor-result');
  const root = createRoot(byId('candidate-editor'));
  let editor, selectedId = null, selectedBase = null, loadedCandidate, loadedSize;
  let stopRecording = null, manualSnapshot = null;
  let saving = false;
  const saveSnapshot = async () => {
    const snapshot = JSON.stringify(editor.getJSON());
    saving = true;
    try {
      await invoke('save', { document: snapshot });
      const readBack = await invoke('reopen');
      const parsed = editor.schema.nodeFromJSON(JSON.parse(readBack));
      parsed.check();
      return { bytes: new TextEncoder().encode(snapshot).length, exactBytes: readBack === snapshot,
        documentEqual: JSON.stringify(parsed.toJSON()) === snapshot, scope: 'temporary file, reopened within the same process' };
    } finally { saving = false; }
  };
  let generation = 0;
  const closeVisual = () => { generation++; byId('visual-field').replaceChildren(); byId('close-visual').disabled = true; };
  byId('load-editor').addEventListener('click', () => {
    closeVisual(); editor?.destroy(); selectedId = null; source.value = ''; source.disabled = true; apply.disabled = true; byId('open-visual').disabled = true;
    const kind = document.querySelector('input[name="candidate"]:checked').value;
    const large = document.querySelector('input[name="size"]:checked').value === 'large';
    loadedCandidate = kind; loadedSize = large ? 'large' : 'ordinary';
    editor = new Editor({ editorProps: { attributes: { 'aria-label': 'Benchmark rich note', role: 'textbox', 'aria-multiline': 'true' } }, extensions: [StarterKit, equationExtension(kind, (position) => {
      const selected = typeof position === 'number' ? editor.state.doc.nodeAt(position) : null;
      if (!selected || selected.type.name !== 'equation') return;
      closeVisual(); selectedId = selected.attrs.id; selectedBase = selected.attrs.latex; source.value = selectedBase; source.disabled = false; apply.disabled = false; byId('open-visual').disabled = false;
    })], content: makeRichNote(large ? 50000 : 5000, large ? 500 : 100) });
    flushSync(() => root.render(<EditorContent editor={editor} />));
    result.value = `Loaded ${kind}: ${large ? '50000 words, 500 equations' : '5000 words, 100 equations'}.`;
    byId('run-editor').disabled = false; byId('run-keyboard').disabled = false; byId('run-hybrid').disabled = !experiment; byId('record-editor').disabled = false;
    byId('save-editor').disabled = false;
  });
  byId('run-hybrid').addEventListener('click', async () => {
    const output = byId('hybrid-result'), host = byId('visual-field');
    if (host.childNodes.length) { output.value = JSON.stringify({ error: 'Close the active visual field before running this benchmark.' }); return; }
    const savedMathState = experiment.math.state, savedSuggestion = byId('suggestion').textContent;
    const controls = ['run-hybrid', 'run-keyboard', 'run-editor', 'load-editor', 'save-editor', 'record-editor'];
    controls.forEach((id) => { byId(id).disabled = true; });
    output.value = 'Running'; closeVisual();
    try {
      const suggestion = byId('suggestion');
      const preview = document.createElement('span'); host.append(preview);
      const rendered = await measureMathInput(experiment.math, suggestion, (latex) => { preview.innerHTML = renderLatex(latex); });
      host.replaceChildren();
      const { MathfieldElement } = await import('mathlive');
      MathfieldElement.fontsDirectory = null; MathfieldElement.soundsDirectory = null;
      const field = new MathfieldElement(); field.mathVirtualKeyboardPolicy = 'manual'; host.append(field);
      let conversions = 0; const examples = [];
      const visual = await measureMathInput(experiment.math, suggestion, (latex) => {
        field.value = latex;
        if (field.value !== latex) { conversions++; if (examples.length < 2) examples.push({ source: latex, visual: field.value }); }
      });
      output.value = JSON.stringify({ rendered, visual, conversions, examples, definition: 'Synthetic Tab event in raw math input with suggestion open inside a fraction; synchronized KaTeX preview or one MathLive field to next requestAnimationFrame. The suggestion is in the raw input, not inside the visual field; not physical input or display paint.' });
    } catch (error) { output.value = JSON.stringify({ error: String(error) }); }
    finally { host.replaceChildren(); experiment.math.view.updateState(savedMathState); byId('suggestion').textContent = savedSuggestion; controls.forEach((id) => { byId(id).disabled = false; }); }
  });
  byId('run-keyboard').addEventListener('click', () => {
    const controls = ['run-keyboard', 'run-hybrid', 'run-editor', 'load-editor', 'save-editor', 'record-editor'];
    controls.forEach((id) => { byId(id).disabled = true; });
    startKeyboardBenchmark(editor, byId('keyboard-result'), () => controls.forEach((id) => { byId(id).disabled = false; }));
  });
  byId('close-visual').addEventListener('click', closeVisual);
  source.addEventListener('input', closeVisual);
  byId('open-visual').addEventListener('click', async () => {
    closeVisual(); const current = generation;
    try {
      const { MathfieldElement } = await import('mathlive');
      if (current !== generation || !selectedId) return;
      MathfieldElement.fontsDirectory = null;
      MathfieldElement.soundsDirectory = null;
      const field = new MathfieldElement();
      field.mathVirtualKeyboardPolicy = 'manual';
      field.value = source.value;
      field.addEventListener('input', () => { source.value = field.value; });
      byId('visual-field').append(field); byId('close-visual').disabled = false; field.focus();
    } catch (error) { result.value = `Visual field failed: ${String(error)}`; }
  });
  apply.addEventListener('click', () => {
    let found = null;
    editor?.state.doc.descendants((node, position) => { if (node.type.name === 'equation' && node.attrs.id === selectedId) found = { node, position }; });
    if (!found || found.node.attrs.latex !== selectedBase) { result.value = 'Equation changed or disappeared; select it again before applying.'; source.disabled = true; apply.disabled = true; return; }
    editor.view.dispatch(editor.state.tr.setNodeMarkup(found.position, undefined, { ...found.node.attrs, latex: source.value }));
    selectedBase = source.value;
  });
  byId('run-editor').addEventListener('click', async () => {
    const button = byId('run-editor'); button.disabled = true; byId('run-keyboard').disabled = true; byId('run-hybrid').disabled = true; byId('load-editor').disabled = true; byId('save-editor').disabled = true; byId('record-editor').disabled = true;
    try {
      result.value = 'Running';
      let saveResult = null;
      const data = await measureEditor(editor, { isSaving: () => saving, onMeasuredStart: () => {
        if (byId('save-during-run').checked) saveResult = saveSnapshot().then((value) => ({ value }), (error) => ({ error: String(error) }));
      } });
      result.value = JSON.stringify({ ...data, candidate: loadedCandidate, workload: loadedSize, seed: 42, warmup: 10, snapshot: saveResult ? await saveResult : null });
    }
    catch (error) { result.value = JSON.stringify({ error: String(error) }); }
    finally { button.disabled = false; byId('run-keyboard').disabled = false; byId('run-hybrid').disabled = !experiment; byId('load-editor').disabled = false; byId('save-editor').disabled = false; byId('record-editor').disabled = false; }
  });
  byId('save-editor').addEventListener('click', async () => {
    byId('save-editor').disabled = true; byId('load-editor').disabled = true; byId('run-editor').disabled = true; byId('run-keyboard').disabled = true; byId('run-hybrid').disabled = true;
    try { manualSnapshot = await saveSnapshot(); result.value = JSON.stringify({ snapshot: manualSnapshot }); }
    catch (error) { result.value = JSON.stringify({ error: String(error) }); }
    finally { byId('save-editor').disabled = false; byId('load-editor').disabled = Boolean(stopRecording); byId('run-editor').disabled = Boolean(stopRecording); byId('run-keyboard').disabled = Boolean(stopRecording); byId('run-hybrid').disabled = !experiment || Boolean(stopRecording); }
  });
  byId('record-editor').addEventListener('click', async () => {
    const button = byId('record-editor');
    if (!stopRecording) {
      stopRecording = recordInteractions(editor, () => saving);
      manualSnapshot = null;
      button.textContent = 'Stop manual interaction recording';
      byId('load-editor').disabled = true; byId('run-editor').disabled = true; byId('run-keyboard').disabled = true; byId('run-hybrid').disabled = true;
      result.value = 'Recording trusted input and selection events; interact with the note, then stop.';
    } else {
      button.disabled = true;
      const finish = stopRecording; stopRecording = null;
      result.value = JSON.stringify({ candidate: loadedCandidate, workload: loadedSize, snapshot: manualSnapshot, ...await finish() });
      button.textContent = 'Start manual interaction recording'; button.disabled = false;
      byId('load-editor').disabled = saving; byId('run-editor').disabled = saving; byId('run-keyboard').disabled = saving; byId('run-hybrid').disabled = !experiment || saving;
    }
  });
  return { getEditor: () => editor };
}
