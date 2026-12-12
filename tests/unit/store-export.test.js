import { describe, it, expect } from 'vitest';
import ExcelJS from 'exceljs';
import { createStore, verifyAgainst, templateFromState, applyTemplate, parseTemplateFile, LIMITS } from '../../src/core/store.js';
import { csvCell, toCsv, resultTable, reportHtml, exportWorkbook } from '../../src/core/export.js';
import { reconcileTables, defaultConfig } from '../../src/core/engine.js';

function memoryStorage() {
  const m = new Map();
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), m };
}
const file = (name, headers, rows) => ({ name, headers, rows: rows.map(r => Object.fromEntries(headers.map((h, i) => [h, r[i]]))) });
const field = (id, type, columns) => ({ id, name: id === 'amt' ? '金额' : id, type, columns, abs: '0.01', percent: 0, days: 1 });
const A = file('订单.csv', ['编号', '金额', '备注'], [['K1', 10, '<b>x</b>'], ['K2', 20, ''], ['K3', 30, '']]);
const B1 = file('收款.csv', ['编号', '金额', '备注'], [['K1', 10, '<b>x</b>'], ['K2', 25, ''], ['=HYPERLINK("x")', 5, '']]);
const B2 = file('收款.csv', ['编号', '金额', '备注'], [['K1', 10, '<b>x</b>'], ['K2', 20, ''], ['K3', 30, '']]);
const config = files => ({ ...defaultConfig(2), keys: [['编号'], ['编号']], fields: [field('amt', 'amount', ['金额', '金额'])] });

describe('本地存储', () => {
  it('处理状态按签名保存，待处理且无备注时删除，并写入处理记录', () => {
    const s = createStore(memoryStorage());
    s.setReview('sig1', { state: 'confirmed', note: '手续费' }, { task: 'T', label: 'K2' });
    expect(s.review('sig1')).toMatchObject({ state: 'confirmed', note: '手续费', key: 'K2' });
    s.setReview('sig1', { state: 'pending', note: '' });
    expect(s.review('sig1')).toBeNull();
    s.setReview('sig2', { state: 'bogus', note: 'n' });
    expect(s.review('sig2').state).toBe('pending');
    expect(s.audit('T')[0].detail).toContain('已确认');
  });
  it('模板：保存、同名覆盖、上限、删除；按列名套用并报告缺失列', () => {
    const s = createStore(memoryStorage());
    const t = templateFromState({ name: '月结', files: [A, B1], config: config() });
    s.saveTemplate(t); s.saveTemplate(t);
    expect(s.templates()).toHaveLength(1);
    for (let i = 1; i < LIMITS.templates; i++) s.saveTemplate({ ...t, name: `t${i}` });
    expect(() => s.saveTemplate({ ...t, name: 'overflow' })).toThrow('最多');
    s.deleteTemplate('月结');
    expect(s.templates()).toHaveLength(LIMITS.templates - 1);
    const other = file('x', ['编号', '实收'], [['K1', 1]]);
    const { config: applied, missing } = applyTemplate(t, [A, other]);
    expect(applied.keys).toEqual([['编号'], ['编号']]);
    expect(applied.fields[0].columns).toEqual(['金额', '']);
    expect(missing).toEqual(['B 表「金额」(金额)']);
    expect(() => applyTemplate(t, [A, B1, B2])).toThrow('2 张表');
    expect(parseTemplateFile(JSON.stringify({ templates: [t] }))[0].name).toBe('月结');
    expect(() => parseTemplateFile('{oops')).toThrow('JSON');
    expect(() => parseTemplateFile('{"name":"x"}')).toThrow('缺少');
  });
  it('对账记录每个任务最多保留 20 条；复核能识别已修复、仍存在、新增与可结账', () => {
    const s = createStore(memoryStorage());
    const first = reconcileTables([A, B1], config());
    for (let i = 0; i < 22; i++) s.saveRun('T', first);
    expect(s.runs('T')).toHaveLength(LIMITS.runs);
    const second = reconcileTables([A, B2], config());
    const v = verifyAgainst(s.runs('T')[0], second, () => null);
    expect(v.fixed.map(e => e.label).sort()).toEqual(['K2', 'K3']);
    expect(v.gone.map(e => e.label)).toEqual(['=HYPERLINK("x")']);
    expect(v.readyToClose).toBe(true);
    const v2 = verifyAgainst(s.runs('T')[0], first, () => null);
    expect(v2.still).toHaveLength(3);
    expect(v2.readyToClose).toBe(false);
    expect(verifyAgainst(s.runs('T')[0], first, () => ({ state: 'ignored' })).readyToClose).toBe(true);
    expect(verifyAgainst(null, first, () => null)).toBeNull();
  });
  it('存储写满时不抛错', () => {
    const s = createStore({ getItem: () => null, setItem: () => { throw new Error('QuotaExceeded'); }, removeItem: () => {} });
    expect(() => s.setReview('x', { state: 'confirmed', note: '' })).not.toThrow();
  });
});

describe('导出', () => {
  const run = reconcileTables([A, B1], config());
  it('CSV 带 BOM，防公式注入但保留负数', () => {
    expect(csvCell('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(csvCell('@x')).toBe("'@x");
    expect(csvCell('-5.00')).toBe('-5.00');
    expect(csvCell('-cmd')).toBe("'-cmd");
    expect(csvCell('a,"b"')).toBe('"a,""b"""');
    const csv = toCsv(resultTable(run, run.results));
    expect(csv.startsWith('\uFEFF编号,核对状态')).toBe(true);
    expect(csv).toContain("'=HYPERLINK");
    expect(csv.split('\r\n').filter(Boolean)).toHaveLength(1 + run.exceptionCount);
  });
  it('报告 HTML 转义用户数据，含结论、余额调节与处理进度', () => {
    const html = reportHtml(run, { task: '<script>alert(1)</script>', reviewOf: r => r.label === 'K2' ? { state: 'confirmed', note: '<i>ok</i>' } : null });
    expect(html).not.toContain('<script>alert');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('&lt;i&gt;ok&lt;/i&gt;');
    expect(html).toContain('余额调节');
    expect(html).toContain('已确认 1');
    expect(html).toContain('作品集演示');
  });
  it('Excel 报告包含各工作表，差异单元格标色', async () => {
    const buffer = await exportWorkbook(run, [A, B1], { task: '测试' });
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(buffer);
    expect(book.worksheets.map(w => w.name)).toEqual(['概览', '全部结果', '差异明细', '重复与合并', '处理记录', 'A 原表', 'B 原表']);
    const sheet = book.getWorksheet('B 原表');
    const k2 = sheet.getRow(3);
    expect(k2.getCell(2).value).toBe('K2');
    expect(k2.getCell(3).fill.fgColor.argb).toBe('FFFFE08A');
    expect(book.getWorksheet('差异明细').rowCount).toBe(1 + run.exceptionCount);
  });
});
