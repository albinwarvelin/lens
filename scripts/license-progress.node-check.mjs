import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createProgress } from './license-progress.mjs';

test('progress reports the active package and a completed stage without flooding redirected output', () => {
  let output = '';
  let clock = 20000;
  const progress = createProgress({ isTTY: false, write: chunk => { output += chunk; } }, () => clock);
  progress.message('Starting');
  progress.update('Checking', 0, 100, 'first');
  progress.update('Checking', 1, 100, 'second');
  progress.update('Checking', 10, 100, 'eleventh');
  clock += 11000;
  progress.update('Checking', 11, 100, 'slow');
  progress.update('Checking', 100, 100);
  assert.match(output, /0% 0\/100 first/);
  assert.doesNotMatch(output, /second/);
  assert.match(output, /10% 10\/100 eleventh/);
  assert.match(output, /11% 11\/100 slow/);
  assert.match(output, /100% 100\/100/);
});

test('terminal progress updates in place and terminates the completed line', () => {
  let output = '';
  const progress = createProgress({ isTTY: true, columns: 120, write: chunk => { output += chunk; } }, () => 20000);
  progress.update('Scan', 0, 1, 'example');
  progress.update('Scan', 1, 1);
  assert.match(output, /\rScan \[/);
  assert.match(output, /100% 1\/1\x1b\[K\n$/);
});

test('does not pass package-controlled terminal control characters through', () => {
  let output = '';
  const progress = createProgress({ isTTY: false, write: chunk => { output += chunk; } }, () => 20000);
  progress.update('Scan', 0, 1, 'name\x1b[2J\nnext');
  assert.doesNotMatch(output, /\x1b|\nnext/);
  assert.match(output, /name\?\[2J\?next/);
});
