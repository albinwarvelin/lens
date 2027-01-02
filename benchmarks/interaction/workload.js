export function makeNote(seed, count) {
  const words = ['vector', 'study', 'graph', 'proof', 'sample', 'matrix', 'lesson', 'term', 'model', 'signal', 'curve', 'number'];
  let state = seed;
  return Array.from({ length: count }, () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return words[state % words.length];
  }).join(' ');
}

// Scheduling proxy: programmatic edits and synthetic input events, not physical keys or display paint.
export async function runWorkload(note, { warmup, samples }) {
  if (!Number.isInteger(warmup) || warmup < 0 || !Number.isInteger(samples) || samples < 1) throw new Error('Invalid sample counts');
  const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
  const durations = [], frameIntervals = [];
  for (let i = 0; i < warmup + samples; i++) {
    const priorFrame = await frame();
    note.setSelectionRange(0, 1);
    const start = performance.now();
    note.setRangeText(i % 2 ? 'v' : 's', 0, 1, 'end');
    note.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: i % 2 ? 'v' : 's' }));
    const nextFrame = await frame();
    if (i >= warmup) {
      durations.push(Math.max(0, nextFrame - start));
      frameIntervals.push(Math.max(0, nextFrame - priorFrame));
    }
  }
  return { schema: 1, workload: 'synthetic textarea v1', seed: 42, words: 5000, warmup, samplesMs: durations, frameIntervalsMs: frameIntervals, longFrameThresholdMs: 16.7, longFrames: frameIntervals.filter((v) => v > 16.7).length, definition: 'Programmatic textarea edit and synthetic input event to next requestAnimationFrame callback; scheduling proxy, not physical input or display paint.' };
}
