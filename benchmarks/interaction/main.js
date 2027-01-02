import { makeNote, runWorkload } from './workload.js';
import { createExperiment } from './math-experiment.js';
import { setupComparison } from './rich-comparison.jsx';

const note = document.querySelector('#note');
const result = document.querySelector('#result');
const button = document.querySelector('#run');
const experiment = createExperiment(document.querySelector('#rich-note'), document.querySelector('#math-source'), document.querySelector('#suggestion'));
setupComparison(experiment);
note.value = makeNote(42, 5000);

button.addEventListener('click', async () => {
  button.disabled = true;
  result.value = 'Running';
  try {
    note.value = makeNote(42, 5000);
    const data = await runWorkload(note, { warmup: 10, samples: 100 });
    result.value = JSON.stringify(data);
    result.dispatchEvent(new Event('input', { bubbles: true }));
  } catch (error) {
    result.value = JSON.stringify({ error: String(error) });
  } finally { button.disabled = false; }
});
