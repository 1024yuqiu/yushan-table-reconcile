import { describe, it, expect } from 'vitest';
import { amountInCents, dateInDays, daysToISO, normalizeText, formatCents, editDistance, stableStringify, toHalfWidth } from '../../src/core/normalize.js';

describe('金额解析（整数分）', () => {
  it.each([
    ['1,280.00', 128000], ['¥1,280.5', 128050], ['￥99', 9900], ['12.3元', 1230], ['(45.00)', -4500], ['-0.5', -50],
    ['１２３．４５', 12345], [' 7 ', 700], [370.51, 37051], [0.1 + 0.2, 30], ['RMB 10', 1000]
  ])('%s → %s', (input, cents) => expect(amountInCents(input)).toBe(cents));
  it.each(['', 'abc', '1.2.3', '12,34', null, undefined, NaN])('无效值 %s → null', input => expect(amountInCents(input)).toBeNull());
});

describe('日期解析（天）', () => {
  const d = dateInDays('2026-10-06');
  it('多种写法得到同一天', () => {
    for (const v of ['2026/10/06', '2026.10.6', '2026年10月6日', '20261006', '10/6/2026', '10/6/26', '2026-10-06 13:45:00', '2026-10-06T08:00:00Z', 46301]) expect(dateInDays(v)).toBe(d);
  });
  it('ISO 往返', () => expect(daysToISO(d)).toBe('2026-10-06'));
  it('非法日期返回 null', () => {
    for (const v of ['2026-02-30', '2026-13-01', '下周一', '', 12]) expect(dateInDays(v)).toBeNull();
  });
});

describe('文本归一', () => {
  it('全角、空格、大小写', () => {
    expect(toHalfWidth('ＣＳ２０２６\u3000')).toBe('CS2026 ');
    expect(normalizeText('  ＣＳ  2026 Ab ')).toBe('cs 2026 ab');
    expect(normalizeText('Ab', { caseFold: false, trim: true })).toBe('Ab');
  });
  it('标点与前导零', () => {
    expect(normalizeText('CS-2026 001', { ignorePunctuation: true, caseFold: true })).toBe('cs2026001');
    expect(normalizeText('001001', { leadingZeros: true })).toBe('1001');
    expect(normalizeText('0', { leadingZeros: true })).toBe('0');
  });
});

describe('辅助函数', () => {
  it('formatCents', () => {
    expect(formatCents(128000)).toBe('1,280.00');
    expect(formatCents(-50)).toBe('-0.50');
    expect(formatCents(1230, true)).toBe('+12.30');
    expect(formatCents(null)).toBe('—');
  });
  it('editDistance 有上限', () => {
    expect(editDistance('abc', 'abd')).toBe(1);
    expect(editDistance('abc', 'abcde')).toBe(2);
    expect(editDistance('abc', 'xyzuvw')).toBe(3);
  });
  it('stableStringify 与属性顺序无关', () => {
    expect(stableStringify({ b: 1, a: [{ d: 2, c: 3 }] })).toBe(stableStringify({ a: [{ c: 3, d: 2 }], b: 1 }));
  });
});
