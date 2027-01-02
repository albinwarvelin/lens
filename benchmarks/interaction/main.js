import { makeNote, runWorkload } from './workload.js';

const note = document.querySelector('#note');
const result = document.querySelector('#result');
const button = document.querySelector('#run');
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
