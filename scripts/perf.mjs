// 引擎基准：Node 里直接跑对账核心（不含文件解析与页面渲染）。浏览器端到端耗时见 tests/e2e 的性能用例。
import { syntheticTables } from '../src/core/sample.js';
import { suggestMapping, suggestOptions } from '../src/core/mapping.js';
import { reconcileTables, defaultConfig } from '../src/core/engine.js';

for (const [tables, rows] of [[2, 10000], [5, 10000], [5, 50000]]) {
  const files = syntheticTables(tables, rows);
  let t = performance.now();
  const m = suggestMapping(files, 0);
  const suggest = performance.now() - t;
  const config = { ...defaultConfig(tables), keys: m.keys, fields: m.fields };
  t = performance.now();
  suggestOptions(files, config);
  const options = performance.now() - t;
  t = performance.now();
  const run = reconcileTables(files, config);
  const recon = performance.now() - t;
  console.log(`${tables} 表 × ${rows.toLocaleString('en-US')} 行：映射建议 ${suggest.toFixed(0)} ms，选项检测 ${options.toFixed(0)} ms，对账 ${recon.toFixed(0)} ms，结果 ${run.results.length} 个编号，异常 ${run.exceptionCount}`);
}
