// 后台线程：读取文件、自动映射、对账、导出都在这里做，主线程不卡。原始表格只留在这个线程的内存里。
import { readFileBytes } from './core/parse.js';
import { suggestMapping, suggestOptions, roleOf } from './core/mapping.js';
import { reconcileTables } from './core/engine.js';
import { exportWorkbook } from './core/export.js';
import { twoTableSample, threeTableSample } from './core/sample.js';

const files = new Map();

function meta(id, file) {
  return { id, name: file.name, headers: file.headers, rowCount: file.rows.length, sheet: file.sheet, sheets: file.sheets, headerRow: file.headerRow, encoding: file.encoding, preview: file.rows.slice(0, 5), role: roleOf(file.name), demo: Boolean(file.demo) };
}
const pick = ids => ids.map(id => { const f = files.get(id); if (!f) throw new Error('表格已失效，请重新选择文件。'); return f; });

const ops = {
  async parse({ id, bytes, name, sheet }) {
    const t = performance.now();
    const file = await readFileBytes(bytes, name, sheet);
    files.set(id, file);
    return { ...meta(id, file), ms: Math.round(performance.now() - t) };
  },
  sample({ kind }) {
    const { files: list } = kind === 'three' ? threeTableSample() : twoTableSample();
    return list.map((file, i) => { const id = `sample-${kind}-${i}`; files.set(id, file); return meta(id, file); });
  },
  remove({ id }) { files.delete(id); return true; },
  suggest({ ids, baseIndex }) {
    const list = pick(ids);
    return suggestMapping(list, baseIndex);
  },
  options({ ids, config }) { return suggestOptions(pick(ids), config); },
  run({ ids, config }) {
    const t = performance.now();
    const run = reconcileTables(pick(ids), config);
    run.ms = Math.round(performance.now() - t);
    return run;
  },
  rows({ ids, requests }) {
    const list = pick(ids);
    return requests.map(({ table, index }) => ({ table, index, row: list[table]?.rowNumbers?.[index], raw: list[table]?.rows[index] ?? null, headers: list[table]?.headers ?? [] }));
  },
  async export({ ids, run, reviews, meta: info }) {
    const buffer = await exportWorkbook(run, pick(ids), { ...info, reviewOf: r => (r.signature && reviews[r.signature]) || null });
    return buffer;
  }
};

self.onmessage = async ({ data }) => {
  const { id, op, payload } = data;
  try {
    const result = await ops[op](payload);
    const transfer = result instanceof ArrayBuffer ? [result] : [];
    self.postMessage({ id, result }, transfer);
  } catch (error) {
    self.postMessage({ id, error: error?.message || String(error) });
  }
};
