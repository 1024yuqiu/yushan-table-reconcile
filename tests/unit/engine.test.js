import { describe, it, expect } from 'vitest';
import { reconcileTables, defaultConfig, validateConfig, conclusion, ConfigError } from '../../src/core/engine.js';
import { suggestMapping, suggestOptions, semantic, suggestKeys, orderByRole } from '../../src/core/mapping.js';
import { twoTableSample, threeTableSample, syntheticTables } from '../../src/core/sample.js';

const file = (name, headers, rows) => ({ name, headers, rows: rows.map(r => Object.fromEntries(headers.map((h, i) => [h, r[i]]))) });
const field = (id, type, columns, extra = {}) => ({ id, name: id, type, columns, abs: '0.01', percent: 0, days: 1, ...extra });
const cfg = (files, keys, fields, extra = {}) => ({ ...defaultConfig(files.length), keys, fields, ...extra });
const byLabel = (run, label) => run.results.find(r => r.label === label);

describe('列名识别', () => {
  it('中英文同义词', () => {
    expect(semantic('交易订单号')).toBe('key');
    expect(semantic('订单金额')).toBe('amount');
    expect(semantic('收款日期')).toBe('date');
    expect(semantic('Payment date')).toBe('date');
    expect(semantic('Order ID')).toBe('key');
    expect(semantic('付款方')).toBe('customer');
    expect(semantic('Note')).toBe('memo');
    expect(semantic('数据标记')).toBeNull();
  });
  it('单列不唯一时建议复合主键', () => {
    const f = file('a.csv', ['订单号', '行号', '金额'], [['A1', '1', '10'], ['A1', '2', '20'], ['A2', '1', '5']]);
    expect(suggestKeys(f)).toMatchObject({ keys: ['订单号', '行号'], composite: true });
  });
  it('文件名排序：订单 → 收款 → 发票', () => {
    expect(orderByRole(['十月发票.xlsx', '银行流水.csv', '平台订单.xlsx'])).toEqual([2, 1, 0]);
    expect(orderByRole(['甲.xlsx', '乙.xlsx'])).toEqual([0, 1]);
  });
});

describe('两表核对', () => {
  const a = file('订单.csv', ['订单号', '金额', '日期', '客户'], [
    ['A1', '100.00', '2026-10-01', '甲公司'], ['A2', '200.00', '2026-10-02', '乙公司'], ['A3', '300', '2026-10-03', '丙公司'],
    ['A4', '400', '2026-10-04', '丁公司'], ['A5', '500', '2026-10-05', '戊公司'], ['A6', '600', '2026-10-06', '己公司']
  ]);
  const b = file('收款.csv', ['交易订单号', '实收金额', '收款日期', '付款方'], [
    ['a1', '100.01', '2026/10/02', ' 甲公司 '], ['Ａ2', '205.00', '2026/10/02', '乙公司'], ['A3', '300', '2026/10/09', '丙公司'],
    ['A4', '400', '2026/10/04', '别的公司'], ['A6', '600', '2026/10/06', '己公司'], ['A6', '600', '2026/10/06', '己公司'], ['B9', '90', '2026/10/09', '庚公司']
  ]);
  const fields = [field('amt', 'amount', ['金额', '实收金额']), field('day', 'date', ['日期', '收款日期']), field('cus', 'text', ['客户', '付款方'])];
  const run = reconcileTables([a, b], cfg([a, b], [['订单号'], ['交易订单号']], fields));

  it('容差内与归一后视为匹配', () => {
    const r = byLabel(run, 'A1');
    expect(r.status).toBe('matched');
    expect(r.pass).toBe('tolerance');
  });
  it('金额不符：差额 = 基准 − 比对表', () => {
    const r = byLabel(run, 'A2');
    expect(r.categories).toEqual(['amount']);
    expect(r.diffs[0]).toMatchObject({ type: 'amount', a: 20000, b: 20500, delta: -500 });
  });
  it('日期超容差与文本不同归为字段不一致', () => {
    expect(byLabel(run, 'A3').categories).toEqual(['field']);
    expect(byLabel(run, 'A3').diffs[0].delta).toBe(-6);
    expect(byLabel(run, 'A4').diffs[0]).toMatchObject({ type: 'text', a: '丁公司', b: '别的公司' });
  });
  it('单边缺失与重复编号', () => {
    expect(byLabel(run, 'A5')).toMatchObject({ status: 'missing', missingTables: [1] });
    expect(byLabel(run, 'B9')).toMatchObject({ status: 'missing', missingTables: [0] });
    expect(byLabel(run, 'A6')).toMatchObject({ status: 'duplicate', counts: [1, 2] });
  });
  it('汇总与余额调节', () => {
    expect(run.summary).toEqual({ matched: 1, mismatch: 3, missing: 2, duplicate: 1 });
    expect(run.categoryCount).toEqual({ amount: 1, field: 2, missing: 2, duplicate: 1 });
    const s = run.statements[0];
    expect(s.baseTotal).toBe(210000);
    expect(s.otherTotal).toBe(229501);
    expect(s.adjusted).toBe(210000 - 50000 + 9000);
    expect(s.residual).toBe(s.adjusted - s.otherTotal);
    expect(s.balances).toBe(false);
    expect(conclusion(run)).toContain('金额不符 1');
  });
  it('异常排在前面、签名稳定且与证据绑定', () => {
    expect(run.results[0].status).toBe('duplicate');
    expect(run.results.at(-1).status).toBe('matched');
    const again = reconcileTables([a, b], cfg([a, b], [['订单号'], ['交易订单号']], fields));
    expect(byLabel(again, 'A2').signature).toBe(byLabel(run, 'A2').signature);
    const b2 = { ...b, rows: b.rows.map(r => r['交易订单号'] === 'Ａ2' ? { ...r, 实收金额: '206.00' } : r) };
    const changed = reconcileTables([a, b2], cfg([a, b2], [['订单号'], ['交易订单号']], fields));
    expect(byLabel(changed, 'A2').signature).not.toBe(byLabel(run, 'A2').signature);
    expect(byLabel(run, 'A1').signature).toBeNull();
    const renamed = fields.map((f, i) => ({ ...f, id: `other-${i}` }));
    const again2 = reconcileTables([a, b], cfg([a, b], [['订单号'], ['交易订单号']], renamed));
    expect(byLabel(again2, 'A2').signature).toBe(byLabel(run, 'A2').signature);
  });
  it('百分比容差', () => {
    const f2 = [field('amt', 'amount', ['金额', '实收金额'], { abs: '0', percent: 3 })];
    const r = reconcileTables([a, b], cfg([a, b], [['订单号'], ['交易订单号']], f2));
    expect(byLabel(r, 'A2').status).toBe('matched');
  });
  it('关闭归一后编号写法不同就对不上', () => {
    const r = reconcileTables([a, b], cfg([a, b], [['订单号'], ['交易订单号']], fields, { keyRules: { trim: true, caseFold: false, fullWidth: false } }));
    expect(byLabel(r, 'A1').status).toBe('missing');
    expect(byLabel(r, 'A2').status).toBe('missing');
  });
});

describe('多表与选项', () => {
  it('三表示例：自动映射、前导零与同号合并建议、计数与示例设计一致', () => {
    const { files, expect: e } = threeTableSample();
    const m = suggestMapping(files, 0);
    expect(m.keys).toEqual([['单据号'], ['Reference'], ['发票号']]);
    expect(m.fields.map(f => f.type)).toEqual(['amount', 'date', 'text']);
    expect(m.fields[0].columns).toEqual(['金额', 'Amount', '价税合计']);
    const config = cfg(files, m.keys, m.fields);
    const opt = suggestOptions(files, config);
    expect(opt).toEqual({ leadingZeros: true, aggregate: [false, false, true] });
    const run = reconcileTables(files, { ...config, keyRules: { ...config.keyRules, leadingZeros: true }, aggregate: opt.aggregate });
    expect(run.categoryCount.amount).toBe(e.amount.length);
    expect(run.categoryCount.duplicate).toBe(e.duplicateB.length);
    expect(run.results.filter(r => r.pass === 'aggregated').length).toBe(e.split.length);
    expect(run.statements[1].balances).toBe(true);
    const combo = reconcileTables(files, { ...config, keyRules: { ...config.keyRules, leadingZeros: true }, aggregate: opt.aggregate, combinationMatch: true });
    expect(combo.combination.matched).toBe(1);
    const hit = combo.results.find(r => r.pass === 'combination');
    expect(hit.label).toBe(String(e.combo[0]).padStart(6, '0'));
    expect(hit.entries[1].components.map(c => c.key)).toEqual(['["1150-p1"]', '["1150-p2"]']);
    expect(combo.summary.missing).toBe(run.summary.missing - 3);
  });

  it('前导零：会在同表内合并不同编号时不建议', () => {
    const a = file('a', ['编号', '金额'], [['01', 1], ['1', 2]]);
    const b = file('b', ['编号', '金额'], [['1', 2]]);
    const opt = suggestOptions([a, b], cfg([a, b], [['编号'], ['编号']], [field('m', 'amount', ['金额', '金额'])]));
    expect(opt.leadingZeros).toBe(false);
  });

  it('两表示例：计数与示例设计一致，编号笔误出现在可能匹配', () => {
    const { files, expect: e } = twoTableSample();
    const m = suggestMapping(files, 0);
    expect(m.fields.map(f => f.columns)).toEqual([['订单金额', '实收金额'], ['下单日期', '收款日期'], ['客户名称', '付款方']]);
    const run = reconcileTables(files, cfg(files, m.keys, m.fields));
    expect(run.categoryCount.amount).toBe(e.amount.length);
    expect(run.categoryCount.field).toBe(e.date.length + e.customer.length);
    expect(run.categoryCount.duplicate).toBe(e.duplicate.length);
    expect(run.categoryCount.missing).toBe(e.onlyA.length + e.onlyB.length + e.typo.length * 2);
    for (const id of e.formatted) expect(byLabel(run, id).status).not.toBe('missing');
    expect(run.suggestions.pairs.map(p => p.baseLabel).sort()).toEqual([...e.typo].sort());
    const p = run.suggestions.pairs[0];
    const accepted = reconcileTables(files, cfg(files, m.keys, m.fields, { acceptedPairs: [{ table: p.table, from: p.from, to: p.to }] }));
    expect(byLabel(accepted, p.baseLabel)).toMatchObject({ status: 'matched', pass: 'accepted' });
    expect(accepted.categoryCount.missing).toBe(run.categoryCount.missing - 2);
  });

  it('5 张表 × 10,000 行在 3 秒内完成', () => {
    const files = syntheticTables(5, 10000);
    const m = suggestMapping(files, 0);
    const t = Date.now();
    const run = reconcileTables(files, cfg(files, m.keys, m.fields));
    expect(Date.now() - t).toBeLessThan(3000);
    expect(run.inputRows).toEqual([10000, 9995, 9995, 9995, 9995]);
    expect(run.summary.missing).toBeGreaterThan(0);
    expect(run.statements).toHaveLength(4);
  });

  it('同号多行合并后有文本冲突仍标重复', () => {
    const a = file('a', ['编号', '金额', '客户'], [['K1', 30, '甲']]);
    const b = file('b', ['编号', '金额', '客户'], [['K1', 10, '甲'], ['K1', 20, '乙']]);
    const fields = [field('m', 'amount', ['金额', '金额']), field('c', 'text', ['客户', '客户'])];
    const run = reconcileTables([a, b], cfg([a, b], [['编号'], ['编号']], fields, { aggregate: [false, true] }));
    expect(run.results[0].status).toBe('duplicate');
  });

  it('复合主键', () => {
    const a = file('a', ['单号', '行', '金额'], [['X', 1, 5], ['X', 2, 6]]);
    const b = file('b', ['单号', '行', '金额'], [['X', 2, 6], ['X', 1, 5]]);
    const run = reconcileTables([a, b], cfg([a, b], [['单号', '行'], ['单号', '行']], [field('m', 'amount', ['金额', '金额'])]));
    expect(run.summary.matched).toBe(2);
    expect(run.results[0].label).toBe('X / 1');
  });

  it('无法识别的值与空编号记录为问题，不抛错', () => {
    const a = file('a', ['编号', '金额'], [['K1', 'abc'], ['', 5], ['K2', 3]]);
    const b = file('b', ['编号', '金额'], [['K1', 1], ['K2', 3]]);
    const run = reconcileTables([a, b], cfg([a, b], [['编号'], ['编号']], [field('m', 'amount', ['金额', '金额'])]));
    expect(run.issueCount).toBe(2);
    expect(run.issues.map(i => i.kind).sort()).toEqual(['amount', 'empty-key']);
    expect(byLabel(run, 'K1').status).toBe('mismatch');
  });
});

describe('配置校验', () => {
  const a = file('a', ['编号', '金额'], [['K1', 1]]);
  it.each([
    [[a], {}, '2–5'],
    [[a, a], { keys: [['编号'], ['']] }, '主键'],
    [[a, a], { keys: [['编号'], ['编号']], fields: [field('m', 'amount', ['金额', '不存在'])] }, '对应的列'],
    [[a, a], { keys: [['编号'], ['编号']], fields: [field('m', 'amount', ['金额', '金额'], { abs: '-1' })] }, '容差'],
    [[a, a], { keys: [['编号'], ['编号']], fields: [field('d', 'date', ['金额', '金额'], { days: 1.5 })] }, '0–365'],
    [[a, a], { keys: [['编号'], ['编号']], fields: [field('m', 'amount', ['编号', '金额'])] }, '同一列']
  ])('拒绝无效配置 %#', (files, input, message) => {
    expect(() => validateConfig(files, { ...defaultConfig(files.length), ...input })).toThrow(ConfigError);
    expect(() => validateConfig(files, { ...defaultConfig(files.length), ...input })).toThrow(message);
  });
});
