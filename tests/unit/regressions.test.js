// 独立审查发现的问题，逐条写成回归用例。
import { describe, it, expect } from 'vitest';
import { reconcileTables, defaultConfig } from '../../src/core/engine.js';
import { amountInCents } from '../../src/core/normalize.js';
import { sampleType } from '../../src/core/mapping.js';
import { csvCell } from '../../src/core/export.js';
import { createStore, parseTemplateFile, sanitizeTemplate } from '../../src/core/store.js';

const file = (name, headers, rows) => ({ name, headers, rows: rows.map(r => Object.fromEntries(headers.map((h, i) => [h, r[i]]))) });
const field = (id, type, columns, extra = {}) => ({ id, name: id, type, columns, abs: '0.01', percent: 0, days: 1, ...extra });
const cfg = (files, keys, fields, extra = {}) => ({ ...defaultConfig(files.length), keys, fields, ...extra });
const byLabel = (run, label) => run.results.find(r => r.label === label);
function memoryStorage() { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; }

describe('金额组合匹配', () => {
  it('三表时不会把基准编号挪走，影响其他表', () => {
    const a = file('a', ['编号', '金额'], [['K1', 40], ['K2', 60]]);
    const b = file('b', ['编号', '金额'], [['P', 100]]);
    const c = file('c', ['编号', '金额'], [['K1', 40], ['K2', 60]]);
    const run = reconcileTables([a, b, c], cfg([a, b, c], [['编号'], ['编号'], ['编号']], [field('m', 'amount', ['金额', '金额', '金额'])], { combinationMatch: true }));
    for (const k of ['K1', 'K2']) expect(byLabel(run, k).pairs.find(p => p.table === 2).status).toBe('matched');
  });
  it('组合只在来源表合并，其他表的同号多行仍标重复', () => {
    const a = file('a', ['编号', '金额'], [['P', 100]]);
    const b = file('b', ['编号', '金额'], [['K1', 40], ['K2', 60]]);
    const c = file('c', ['编号', '金额'], [['P', 50], ['P', 50]]);
    const run = reconcileTables([a, b, c], cfg([a, b, c], [['编号'], ['编号'], ['编号']], [field('m', 'amount', ['金额', '金额', '金额'])], { combinationMatch: true }));
    const p = byLabel(run, 'P');
    expect(p.pass).toBe('combination');
    expect(p.status).toBe('duplicate');
    expect(p.pairs.find(x => x.table === 1).status).toBe('matched');
  });
  it('日期超出容差的记录不参与组合', () => {
    const a = file('a', ['编号', '金额', '日期'], [['P', 100, '2026-10-01']]);
    const b = file('b', ['编号', '金额', '日期'], [['K1', 40, '2026-10-01'], ['K2', 60, '2026-10-20']]);
    const run = reconcileTables([a, b], cfg([a, b], [['编号'], ['编号']], [field('m', 'amount', ['金额', '金额']), field('d', 'date', ['日期', '日期'])], { combinationMatch: true }));
    expect(run.combination.matched).toBe(0);
    expect(byLabel(run, 'P').status).toBe('missing');
  });
});

describe('可能匹配与接受', () => {
  it('一条基准记录只会被建议一次', () => {
    const a = file('a', ['编号', '金额'], [['INV-001', 100]]);
    const b = file('b', ['编号', '金额'], [['INV-01', 100], ['INV-0001', 100]]);
    const run = reconcileTables([a, b], cfg([a, b], [['编号'], ['编号']], [field('m', 'amount', ['金额', '金额'])]));
    expect(run.suggestions.pairs).toHaveLength(1);
  });
  it('没有金额字段时不给编号相近的建议', () => {
    const a = file('a', ['编号'], [['INV-001']]);
    const b = file('b', ['编号'], [['INV-002']]);
    const run = reconcileTables([a, b], cfg([a, b], [['编号'], ['编号']], []));
    expect(run.suggestions.pairs).toHaveLength(0);
  });
  it('规则变化后失效的接受记录被丢弃而不是报错', () => {
    const a = file('a', ['编号', '金额'], [['A1', 1]]);
    const b = file('b', ['编号', '金额'], [['A1x', 1]]);
    const config = cfg([a, b], [['编号'], ['编号']], [field('m', 'amount', ['金额', '金额'])], { acceptedPairs: [{ table: 1, from: '["a1x"]', to: '["a1"]' }] });
    expect(reconcileTables([a, b], config).summary.matched).toBe(1);
    const changed = reconcileTables([a, b], { ...config, keyRules: { ...config.keyRules, caseFold: false } });
    expect(changed.acceptedPairs).toEqual({ used: 0, dropped: 1 });
    expect(changed.summary.missing).toBe(2);
  });
});

describe('值与容差', () => {
  it('两边都是无法识别的金额，不算匹配', () => {
    const a = file('a', ['编号', '金额'], [['K', 'abc']]);
    const b = file('b', ['编号', '金额'], [['K', 'xyz']]);
    expect(reconcileTables([a, b], cfg([a, b], [['编号'], ['编号']], [field('m', 'amount', ['金额', '金额'])])).results[0].status).toBe('mismatch');
  });
  it('两边都留空的金额算一致', () => {
    const a = file('a', ['编号', '金额'], [['K', '']]);
    const b = file('b', ['编号', '金额'], [['K', '']]);
    expect(reconcileTables([a, b], cfg([a, b], [['编号'], ['编号']], [field('m', 'amount', ['金额', '金额'])])).results[0].status).toBe('matched');
  });
  it('百分比容差两个方向一致', () => {
    const f = [field('m', 'amount', ['金额', '金额'], { abs: '0', percent: 3 })];
    const x = file('x', ['编号', '金额'], [['K', 100]]), y = file('y', ['编号', '金额'], [['K', 97]]);
    expect(reconcileTables([x, y], cfg([x, y], [['编号'], ['编号']], f)).results[0].status).toBe('matched');
    expect(reconcileTables([y, x], cfg([y, x], [['编号'], ['编号']], f)).results[0].status).toBe('matched');
  });
  it('三位小数按十进制四舍五入', () => {
    expect(amountInCents('1.005')).toBe(101);
    expect(amountInCents('-1.004')).toBe(-100);
    expect(amountInCents(1.005)).toBe(101);
  });
  it('5 位数字编号不当作日期', () => {
    expect(sampleType(['10001', '10002', '10003'])).toBe('amount');
    expect(sampleType(['2026-10-01', '2026/10/02'])).toBe('date');
  });
  it('CSV 正数差额保持数字', () => {
    expect(csvCell('+12.34')).toBe('+12.34');
    expect(csvCell('+cmd')).toBe("'+cmd");
  });
});

describe('本地存储', () => {
  it('批量处理只写一条处理记录；每个任务的记录互不挤占', () => {
    const s = createStore(memoryStorage());
    s.setReviews(Array.from({ length: 50 }, (_, i) => ({ signature: `s${i}`, label: `K${i}`, state: 'ignored' })), { task: 'A' });
    expect(Object.keys(s.reviews())).toHaveLength(50);
    expect(s.audit('A')).toHaveLength(1);
    expect(s.audit('A')[0].detail).toContain('50 条差异');
    for (let i = 0; i < 320; i++) s.log('B', 'run', `x${i}`);
    expect(s.audit('A')).toHaveLength(1);
    expect(s.audit('B')).toHaveLength(300);
  });
  it('格式不对的模板被拒绝或清洗，存储里的坏模板不会让列表出错', () => {
    expect(() => parseTemplateFile(JSON.stringify({ name: 'x', tableCount: 2, keys: [['a'], ['b']], fields: [{ type: 'evil', columns: [] }] }))).toThrow('字段');
    const clean = sanitizeTemplate({ name: 'x', tableCount: 2, keys: [['a'], ['b']], fields: [{ name: { a: 1 }, type: 'amount', columns: ['m'] }], tableNames: 'oops' });
    expect(clean.tableNames).toEqual([]);
    expect(clean.fields[0]).toMatchObject({ name: '字段 1', columns: ['m', ''] });
    const storage = memoryStorage();
    storage.setItem('chengsun.v2.templates', JSON.stringify([{ name: 'bad' }, { name: 'ok', tableCount: 2, keys: [['a'], ['b']], fields: [] }]));
    expect(createStore(storage).templates().map(t => t.name)).toEqual(['ok']);
  });
});
