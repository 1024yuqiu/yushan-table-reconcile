// 内置示例数据：全部虚构，按固定种子生成，每次结果一致。覆盖金额不符、日期超容差、客户名不一致、
// 单边缺失、重复编号、编号格式差异（大小写/全角/空格）、前导零、发票拆分（同号多行合并）、编号笔误（可能匹配）。

function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
const pad = (n, w) => String(n).padStart(w, '0');
const iso = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1, 2)}-${pad(d.getUTCDate(), 2)}`;
const slash = (d) => `${d.getUTCFullYear()}/${pad(d.getUTCMonth() + 1, 2)}/${pad(d.getUTCDate(), 2)}`;
const addDays = (d, n) => new Date(d.getTime() + n * 86400000);
const CUSTOMERS = ['虚构客户 01 · 家居样本', '虚构客户 02 · 日用样本', '虚构客户 03 · 服饰样本', '虚构客户 04 · 食品样本', '虚构客户 05 · 办公样本', '虚构客户 06 · 数码样本'];
const CHANNELS = ['收款渠道 A（虚构）', '收款渠道 B（虚构）', '银行流水（示例）'];

function asFile(name, headers, rows) {
  return { name, headers, rows, rowNumbers: rows.map((_, i) => i + 2), headerRow: 1, sheet: 'Sheet1', sheets: ['Sheet1'], demo: true };
}

// 两表示例：平台订单（A）vs 收款流水（B），各约 500 行。
export function twoTableSample() {
  const rand = rng(20261211);
  const start = new Date(Date.UTC(2026, 9, 1));
  const orders = [], payments = [];
  const expect = { amount: [], date: [], customer: [], onlyA: [], onlyB: [], duplicate: [], typo: [], formatted: [] };
  for (let i = 1; i <= 500; i++) {
    const id = `CS2026${pad(1000000 + i, 7)}`;
    const amount = Math.round((30 + rand() * 1500) * 100) / 100;
    const day = addDays(start, Math.floor(rand() * 30));
    const customer = CUSTOMERS[i % CUSTOMERS.length];
    orders.push({ 订单编号: id, 订单金额: amount, 下单日期: iso(day), 客户名称: customer, 数据标记: '演示数据' });
    if (i % 41 === 7) { expect.onlyA.push(id); continue; } // 未收款
    let paid = amount, payDay = addDays(day, rand() < 0.3 ? 1 : 0), payer = customer, payId = id;
    if (i % 17 === 3) { const delta = [0.5, 12.3, -7.8, 285, 0.99, -45][i % 6]; paid = Math.round((amount - delta) * 100) / 100; expect.amount.push(id); }
    else if (i % 53 === 11) { paid = Math.round((amount - 0.01) * 100) / 100; } // 容差内
    if (i % 67 === 20) { payDay = addDays(day, 4); expect.date.push(id); }
    if (i % 71 === 30) { payer = '虚构客户 99 · 代付样本'; expect.customer.push(id); }
    else if (i % 29 === 5) payer = '  ' + customer.replace('01', '０１') + ' '; // 全角与空格，归一后一致
    if (i % 37 === 13) { payId = id.toLowerCase(); expect.formatted.push(id); }
    else if (i % 43 === 21) { payId = id.replace('CS', 'ＣＳ'); expect.formatted.push(id); }
    else if (i % 97 === 50) { payId = id + '9'; expect.typo.push(id); } // 多打一位
    const record = { 交易订单号: payId, 实收金额: paid, 收款日期: slash(payDay), 付款方: payer, 收款渠道: CHANNELS[i % 3] };
    payments.push(record);
    if (i % 113 === 40) { payments.push({ ...record, 收款渠道: CHANNELS[(i + 1) % 3] }); expect.duplicate.push(id); }
  }
  for (let j = 1; j <= 12; j++) {
    const id = `CS2026${pad(1000500 + j * 7, 7)}`;
    payments.push({ 交易订单号: id, 实收金额: Math.round((80 + j * 37.5) * 100) / 100, 收款日期: slash(addDays(start, j * 2)), 付款方: CUSTOMERS[j % 6], 收款渠道: CHANNELS[j % 3] });
    expect.onlyB.push(id);
  }
  for (let i = payments.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [payments[i], payments[j]] = [payments[j], payments[i]]; }
  return {
    files: [
      asFile('屿杉_虚构样本-R8_平台订单.xlsx', ['订单编号', '订单金额', '下单日期', '客户名称', '数据标记'], orders),
      asFile('屿杉_虚构样本-R8_收款流水.xlsx', ['交易订单号', '实收金额', '收款日期', '付款方', '收款渠道'], payments)
    ],
    expect
  };
}

// 三表示例：订单台账（A，基准）/ 银行收款（B）/ 发票明细（C），各约 200 行。
export function threeTableSample() {
  const rand = rng(20261023);
  const start = new Date(Date.UTC(2026, 9, 1));
  const ledger = [], bank = [], invoices = [];
  const expect = { amount: [], date: [], missingC: [], onlyB: [], duplicateB: [], split: [], combo: [] };
  for (let i = 1; i <= 200; i++) {
    const n = 1000 + i;
    const amount = Math.round((100 + rand() * 4000) * 100) / 100;
    const day = addDays(start, Math.floor(rand() * 28));
    ledger.push({ 单据号: pad(n, 6), 金额: amount, 记账日期: iso(day), 客户: CUSTOMERS[i % 6] });
    let paid = amount, payDay = day;
    if (i % 23 === 4) { paid = Math.round((amount + 5.01) * 100) / 100; expect.amount.push(n); }
    if (i % 31 === 9) { payDay = addDays(day, 3); expect.date.push(n); }
    if (i === 150) {
      // 一笔订单分两次付款，编号带后缀，开启「金额组合匹配」后能对上
      const first = Math.round(amount * 0.4 * 100) / 100;
      bank.push({ 'Reference': `${n}-P1`, 'Amount': first, 'Payment date': slash(payDay), 'Payer': CUSTOMERS[i % 6] });
      bank.push({ 'Reference': `${n}-P2`, 'Amount': Math.round((amount - first) * 100) / 100, 'Payment date': slash(payDay), 'Payer': CUSTOMERS[i % 6] });
      expect.combo.push(n);
    } else {
      bank.push({ 'Reference': String(n), 'Amount': paid, 'Payment date': slash(payDay), 'Payer': CUSTOMERS[i % 6] });
      if (i % 67 === 12) { bank.push({ 'Reference': String(n), 'Amount': paid, 'Payment date': slash(payDay), 'Payer': CUSTOMERS[i % 6] }); expect.duplicateB.push(n); }
    }
    if (i % 47 === 5) { expect.missingC.push(n); continue; }
    if (i % 19 === 7) {
      const part = Math.round(amount * 0.3 * 100) / 100;
      invoices.push({ 发票号: String(n), 价税合计: part, 开票日期: iso(day), 购方名称: CUSTOMERS[i % 6] });
      invoices.push({ 发票号: String(n), 价税合计: Math.round((amount - part) * 100) / 100, 开票日期: iso(day), 购方名称: CUSTOMERS[i % 6] });
      expect.split.push(n);
    } else invoices.push({ 发票号: String(n), 价税合计: amount, 开票日期: iso(day), 购方名称: CUSTOMERS[i % 6] });
  }
  for (const n of [1301, 1302, 1303]) { bank.push({ 'Reference': String(n), 'Amount': 199 + n % 7, 'Payment date': slash(addDays(start, n % 20)), 'Payer': CUSTOMERS[n % 6] }); expect.onlyB.push(n); }
  const preface = { title: '十月月结 · 订单台账（虚构样本）' };
  return {
    files: [
      asFile('十月_订单台账.xlsx', ['单据号', '金额', '记账日期', '客户'], ledger),
      asFile('十月_银行收款.xlsx', ['Reference', 'Amount', 'Payment date', 'Payer'], bank),
      asFile('十月_发票明细.xlsx', ['发票号', '价税合计', '开票日期', '购方名称'], invoices)
    ],
    expect, preface
  };
}

// 性能测试用：N 张表 × rows 行的窄表。
export function syntheticTables(tables = 5, rows = 10000, seed = 7) {
  const rand = rng(seed);
  const base = Array.from({ length: rows }, (_, i) => ({ id: `K${pad(i + 1, 6)}`, amount: Math.round(rand() * 1e6) / 100, date: `2026-10-${pad(1 + (i % 28), 2)}`, name: `客户${i % 97}` }));
  return Array.from({ length: tables }, (_, t) => {
    const list = base.map((r, i) => ({ 编号: r.id, 金额: t && i % (50 + t) === 0 ? r.amount + 1 : r.amount, 日期: r.date, 客户: r.name }));
    if (t) list.splice(t * 13, 5);
    return asFile(`表${t + 1}.csv`, ['编号', '金额', '日期', '客户'], list);
  });
}
