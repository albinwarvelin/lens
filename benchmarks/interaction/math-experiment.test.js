// @vitest-environment jsdom
import { afterEach, expect, test } from 'vitest';
import { createExperiment } from './math-experiment.js';

let editors;
afterEach(() => {
  editors?.note.destroy();
  editors?.math.destroy();
  document.body.innerHTML = '';
});

test('slash stays literal while typing and Tab replaces it in one undoable step', () => {
  document.body.innerHTML = '<div id="note"></div><div id="math"></div><p id="status"></p>';
  editors = createExperiment(document.querySelector('#note'), document.querySelector('#math'), document.querySelector('#status'));
  const { math } = editors;
  math.commands.setContent('<p>a/</p>');
  math.commands.setTextSelection(3);
  expect(document.querySelector('#status').textContent).toContain('Tab');
  math.commands.insertContent('b');
  expect(math.getText()).toBe('a/b');
  expect(document.querySelector('#status').textContent).toBe('');
  math.commands.setContent('<p>a/</p>');
  math.commands.setTextSelection(3);
  const event = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
  math.view.dom.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(true);
  expect(math.getText()).toBe('a\\frac{}{}');
  expect(math.state.selection.from).toBe(8);
  math.commands.undo();
  expect(math.getText()).toBe('a/');
});

test('composition does not accept a suggestion and ordinary note Tab is not intercepted', () => {
  document.body.innerHTML = '<div id="note"></div><div id="math"></div><p id="status"></p>';
  editors = createExperiment(document.querySelector('#note'), document.querySelector('#math'), document.querySelector('#status'));
  const { note, math } = editors;
  math.commands.setContent('<p>/</p>');
  math.commands.setTextSelection(2);
  math.view.dom.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
  const composingTab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true, isComposing: true });
  math.view.dom.dispatchEvent(composingTab);
  expect(composingTab.defaultPrevented).toBe(false);
  expect(math.getText()).toBe('/');
  note.commands.setContent('<p>/</p>');
  note.commands.setTextSelection(2);
  const noteTab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
  note.view.dom.dispatchEvent(noteTab);
  expect(noteTab.defaultPrevented).toBe(false);
  expect(note.getText()).toBe('/');
});
