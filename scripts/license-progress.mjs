// Keep progress on stderr so machine-readable output on stdout stays usable.
export function createProgress(stream = process.stderr, now = () => Date.now()) {
  let lastTime = 0;
  let lastPercent = -1;
  let active = false;
  return {
    update(stage, done, total, label = '') {
      const percent = total ? Math.min(100, Math.floor(done * 100 / total)) : 100;
      const time = now();
      const complete = done >= total;
      if (stream.isTTY && !complete && active && time - lastTime < 100) return;
      if (!stream.isTTY && !complete && percent < lastPercent + 10 && time - lastTime < 10000) return;
      const width = 24;
      const filled = Math.floor(width * percent / 100);
      const safeLabel = String(label).replace(/[\x00-\x1f\x7f-\x9f]/g, '?');
      let line = `${stage} [${'='.repeat(filled)}${' '.repeat(width - filled)}] ${percent}% ${done}/${total}${safeLabel ? ` ${safeLabel}` : ''}`;
      if (stream.isTTY) {
        const columns = stream.columns || 100;
        line = line.slice(0, Math.max(1, columns - 1));
        stream.write(`\r${line}\x1b[K${complete ? '\n' : ''}`);
      } else stream.write(`${line}\n`);
      lastTime = time;
      lastPercent = complete ? -1 : percent;
      active = !complete;
    },
    message(text) {
      if (active && stream.isTTY) stream.write('\n');
      stream.write(`${text}\n`);
      active = false;
      lastPercent = -1;
      lastTime = 0;
    },
  };
}
