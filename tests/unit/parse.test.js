import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';
import { readFileBytes, findHeaderRow, matrixToFile, FileError } from '../../src/core/parse.js';

const enc = text => new TextEncoder().encode(text);

describe('CSV', () => {
  it('UTF-8（带 BOM）保留前导零与文本', async () => {
    const f = await readFileBytes(enc('\uFEFF订单号,金额\n001001,"1,280.00"\n'), 'a.csv');
    expect(f.headers).toEqual(['订单号', '金额']);
    expect(f.rows[0]).toEqual({ 订单号: '001001', 金额: '1,280.00' });
    expect(f.encoding).toBe('UTF-8');
  });
  it('GBK 自动识别', async () => {
    // 「订单号,金额\nA1,5」的 GBK 编码
    const gbk = new Uint8Array([0xB6, 0xA9, 0xB5, 0xA5, 0xBA, 0xC5, 0x2C, 0xBD, 0xF0, 0xB6, 0xEE, 0x0A, 0x41, 0x31, 0x2C, 0x35]);
    const f = await readFileBytes(gbk, 'gbk.csv');
    expect(f.encoding).toBe('GBK/GB18030');
    expect(f.headers).toEqual(['订单号', '金额']);
    expect(f.rows).toEqual([{ 订单号: 'A1', 金额: '5' }]);
  });
  it('跳过标题行，自动找到列名行，空行忽略并保留源行号', async () => {
    const f = await readFileBytes(enc('十月订单导出（虚构）\n导出时间 2026-11-01\n\n订单号,金额,日期\nA1,5,2026-10-01\n\nA2,6,2026-10-02\n'), 'a.csv');
    expect(f.headerRow).toBe(4);
    expect(f.rowNumbers).toEqual([5, 7]);
  });
  it('列名重复、空列名、额外列、空文件、超大文件给出中文错误', async () => {
    await expect(readFileBytes(enc('a,a\n1,2\n'), 'x.csv')).rejects.toThrow('重复');
    await expect(readFileBytes(enc('订单号,,金额\n1,2,3\n'), 'x.csv')).rejects.toThrow('为空');
    await expect(readFileBytes(enc('订单号,金额\n1,2,3\n'), 'x.csv')).rejects.toThrow('额外列');
    await expect(readFileBytes(new Uint8Array(), 'x.csv')).rejects.toThrow(FileError);
    await expect(readFileBytes(new Uint8Array(10 * 1024 * 1024 + 1), 'x.csv')).rejects.toThrow('10 MB');
    await expect(readFileBytes(enc('x'), 'x.pdf')).rejects.toThrow('.xlsx');
  });
});

describe('Excel', () => {
  function book(sheets) {
    const wb = XLSX.utils.book_new();
    for (const [name, aoa, opts] of sheets) {
      const ws = XLSX.utils.aoa_to_sheet(aoa, opts);
      XLSX.utils.book_append_sheet(wb, ws, name);
    }
    return wb;
  }
  it('xlsx：日期单元格转 YYYY-MM-DD，数字保持精度，文本保留前导零', async () => {
    const wb = book([['订单', [['订单号', '金额', '日期'], ['001', 370.51, new Date(Date.UTC(2026, 9, 6))]], { cellDates: true }]]);
    const bytes = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
    const f = await readFileBytes(new Uint8Array(bytes), 'a.xlsx');
    expect(f.rows[0]).toEqual({ 订单号: '001', 金额: 370.51, 日期: '2026-10-06' });
    expect(f.sheets).toEqual(['订单']);
  });
  it('xls 与多工作表切换', async () => {
    const wb = book([['说明', [['只是说明']]], ['数据', [['编号', '金额'], ['K1', 5]]]]);
    const bytes = XLSX.write(wb, { type: 'array', bookType: 'biff8' });
    const f = await readFileBytes(new Uint8Array(bytes), 'a.xls');
    expect(f.sheet).toBe('数据');
    expect(f.sheets).toEqual(['说明', '数据']);
    await expect(readFileBytes(new Uint8Array(bytes), 'a.xls', '说明')).rejects.toThrow(FileError);
  });
  it('损坏的 xlsx', async () => {
    await expect(readFileBytes(enc('PK not really'), 'bad.xlsx')).rejects.toThrow();
  });
});

describe('表头识别', () => {
  it('偏好带业务词的行', () => {
    expect(findHeaderRow([['报表'], ['x', 'y'], ['订单号', '金额'], ['1', '2']])).toBe(2);
  });
  it('没有数据行时报错', () => {
    expect(() => matrixToFile([['订单号', '金额']], 'a')).toThrow('列名');
  });
});
