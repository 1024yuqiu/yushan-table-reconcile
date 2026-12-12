let worker, seq = 0;
const pending = new Map();

function ensure() {
  if (worker) return worker;
  worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }) => {
    const p = pending.get(data.id);
    if (!p) return;
    pending.delete(data.id);
    if (data.error) p.reject(new Error(data.error)); else p.resolve(data.result);
  };
  worker.onerror = event => {
    for (const p of pending.values()) p.reject(new Error('本地处理未完成，请刷新后重试，或减少表格行数。'));
    pending.clear();
    event.preventDefault?.();
  };
  return worker;
}

export function call(op, payload, transfer = []) {
  const w = ensure();
  const id = ++seq;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    w.postMessage({ id, op, payload }, transfer);
  });
}
