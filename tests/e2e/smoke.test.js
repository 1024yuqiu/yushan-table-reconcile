// 页面冒烟：真实浏览器（无头 Chrome）走完上传 → 映射 → 规则 → 结果 → 处理 → 导出。
import { describe, it, expect, beforeAll, afterAll, inject } from 'vitest';
import { chromium } from 'playwright';
import ExcelJS from 'exceljs';
import * as XLSX from 'xlsx';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { syntheticTables } from '../../src/core/sample.js';

const BASE = inject('baseURL');
const LIVE = Boolean(process.env.CHENGSUN_URL);
let browser, dir;

beforeAll(async () => {
  browser = await chromium.launch({ channel: process.env.PW_CHANNEL || 'chrome', headless: true });
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chengsun-e2e-'));
});
afterAll(async () => {
  await browser?.close();
  if (dir && dir.startsWith(os.tmpdir())) fs.rmSync(dir, { recursive: true, force: true });
});

async function open(width = 1440, height = 900) {
  const context = await browser.newContext({ viewport: { width, height }, acceptDownloads: true, locale: 'zh-CN' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(BASE, { waitUntil: 'networkidle' });
  return { context, page, errors };
}
const overflow = page => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const statValue = (page, label) => page.locator('.stat-card', { hasText: label }).locator('strong').innerText().then(t => Number(t.replace(/[^\d]/g, '')));
async function runSample(page, kind = 'two') {
  await page.getByRole('button', { name: kind === 'two' ? /用示例数据试试/ : /^三表示例$/ }).click();
  await page.getByText('对账已完成').waitFor({ timeout: 30000 });
}

describe('首页与适配', () => {
  it.each([1440, 390, 320])('%ipx 无横向溢出、保留虚构声明与备案号', async width => {
    const { context, page, errors } = await open(width);
    expect(await overflow(page)).toBe(0);
    await expect(page.getByText('本站为作品集演示，品牌、产品与数据均为虚构').count()).resolves.toBe(1);
    await expect(page.getByRole('link', { name: /ICP备/ }).count()).resolves.toBe(1);
    const meta = await page.evaluate(() => ({
      viewport: document.querySelector('meta[name=viewport]').content,
      adjust: getComputedStyle(document.documentElement).webkitTextSizeAdjust || getComputedStyle(document.documentElement).textSizeAdjust,
      title: document.title
    }));
    expect(meta.viewport).toContain('viewport-fit=cover');
    expect(meta.adjust).toBe('100%');
    expect(meta.title).toContain('屿杉');
    expect(errors).toEqual([]);
    await context.close();
  });
});

describe('两表示例全流程', () => {
  it('计数、筛选、明细、处理状态、可能匹配、复核、导出', async () => {
    const { context, page, errors } = await open(1440);
    await page.evaluate(() => localStorage.clear());
    await runSample(page);
    expect(await statValue(page, '完全匹配')).toBe(434);
    expect(await statValue(page, '金额不符')).toBe(30);
    expect(await statValue(page, '字段不一致')).toBe(15);
    expect(await statValue(page, '单边缺失')).toBe(33);
    expect(await statValue(page, '重复编号')).toBe(5);
    await expect(page.locator('.conclusion').innerText()).resolves.toContain('完全匹配 434');

    // 筛选与搜索
    await page.getByRole('group', { name: '筛选核对结果' }).getByRole('button', { name: /^金额不符/ }).click();
    await expect(page.locator('.table-heading h2').innerText()).resolves.toContain('30 条');
    await page.getByLabel('搜索编号').fill('CS20261000003');
    await expect(page.locator('.rtable tbody tr').count()).resolves.toBe(1);
    await page.getByLabel('清空搜索').click();

    // 明细与处理
    await page.getByLabel('搜索编号').fill('CS20261000003');
    await page.getByRole('button', { name: '查看 CS20261000003 明细' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByText('源表第').first().waitFor();
    await dialog.locator('.diff-cell').first().waitFor(); // 源记录由后台线程异步读回
    await expect(dialog.locator('.diff-cell').count()).resolves.toBeGreaterThan(1);
    await dialog.getByLabel('已确认').check();
    await dialog.getByLabel('备注').fill('渠道手续费，已核实');
    await dialog.getByRole('button', { name: '保存处理结果' }).click();
    await page.getByLabel('搜索编号').fill('CS20261000003');
    await expect(page.locator('.review-badge').first().innerText()).resolves.toContain('已确认 · 有备注');
    await page.getByLabel('清空搜索').click();

    // 批量处理
    await page.getByRole('group', { name: '筛选核对结果' }).getByRole('button', { name: /^重复编号/ }).click();
    await page.getByLabel('选择本页差异').check();
    await page.getByRole('button', { name: '标为已忽略' }).click();
    await expect(page.locator('.review-progress').innerText()).resolves.toMatch(/已确认\s*1[\s\S]*已忽略\s*5/);

    // 导出：CSV、核查单、Excel、报告
    const [csv] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /差异 CSV/ }).click()]);
    const csvText = fs.readFileSync(await csv.path(), 'utf8');
    expect(csvText.charCodeAt(0)).toBe(0xFEFF);
    expect(csvText.trim().split('\r\n')).toHaveLength(1 + 82);
    expect(csvText).toContain('渠道手续费，已核实');
    const [xlsx] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /导出 Excel 报告/ }).click()]);
    const book = new ExcelJS.Workbook();
    await book.xlsx.readFile(await xlsx.path());
    expect(book.worksheets.map(w => w.name)).toEqual(['概览', '全部结果', '差异明细', '重复与合并', '处理记录', 'A 原表', 'B 原表']);
    expect(book.getWorksheet('全部结果').rowCount).toBe(517);
    const [popup] = await Promise.all([page.waitForEvent('popup'), page.getByRole('button', { name: /对账报告/ }).click()]);
    await popup.waitForLoadState();
    await expect(popup.locator('h2', { hasText: '余额调节' }).count()).resolves.toBe(1);
    await expect(popup.locator('body').innerText()).resolves.toContain('已确认 1，已忽略 5');
    await popup.close();

    // 接受可能匹配：单边缺失减少 2
    await page.locator('.suggestions li').first().getByRole('button', { name: '接受' }).click();
    await page.getByText('对账已完成').waitFor();
    await expect.poll(() => statValue(page, '单边缺失')).toBe(31);

    // 刷新后再跑同名对账：处理状态还在，并提示与上次比较
    await page.reload({ waitUntil: 'networkidle' });
    await runSample(page);
    await expect(page.locator('.review-progress').innerText()).resolves.toMatch(/已确认\s*1/);
    await expect(page.locator('.verify-banner').innerText()).resolves.toContain('仍存在');
    await expect(page.locator('.audit-log summary').innerText()).resolves.toContain('处理记录');
    expect(errors).toEqual([]);
    await context.close();
  });
});

describe('上传真实文件：三表、多选自动排序、映射、规则建议、模板', () => {
  it('从文件走完四步，并能套用保存的模板', async () => {
    const files = {
      '十月发票.csv': '\uFEFF发票号,价税合计,开票日期\n1001,100.00,2026-10-01\n1002,80.00,2026-10-02\n1002,120.00,2026-10-02\n1003,300.00,2026-10-03\n',
      '十月订单.csv': '\uFEFF订单号,订单金额,下单日期,备注\n001001,100.00,2026-10-01,\n001002,200.00,2026-10-02,\n001003,300.00,2026-10-03,\n001004,400.00,2026-10-04,\n'
    };
    for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), text);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['银行流水（虚构）'], [], ['Reference', 'Amount', 'Payment date'], ['1001', 100, '2026/10/01'], ['1002', 200, '2026/10/02'], ['1003', 305.01, '2026/10/03'], ['1004', 400, '2026/10/08']]), '流水');
    fs.writeFileSync(path.join(dir, '十月银行流水.xlsx'), XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));

    const { context, page, errors } = await open(1440);
    await page.evaluate(() => localStorage.clear());
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByLabel('一次选择多份文件').setInputFiles(['十月发票.csv', '十月银行流水.xlsx', '十月订单.csv'].map(n => path.join(dir, n)));
    await page.getByText('已读取 3 份表格').waitFor();
    const titles = await page.locator('.upload-card-heading h3').allInnerTexts();
    expect(titles).toEqual(['平台订单', '收款流水', '发票明细']);
    await expect(page.locator('.uploaded-content p').nth(1).innerText()).resolves.toContain('列名在第 3 行');
    await page.getByRole('button', { name: '下一步：字段映射' }).click();

    await page.getByRole('heading', { name: '告诉屿杉，哪些字段是一回事' }).waitFor();
    await expect(page.getByLabel('B 表主键 1').inputValue()).resolves.toBe('Reference');
    await expect(page.getByLabel('C 表 金额').inputValue()).resolves.toBe('价税合计');
    await expect(page.getByLabel('B 表 日期').inputValue()).resolves.toBe('Payment date');
    await page.getByRole('button', { name: '下一步：设置规则' }).click();

    await page.getByRole('heading', { name: /设定核对规则/ }).waitFor();
    const zeros = page.locator('.checkbox-field', { hasText: '忽略编号前导零' });
    await expect(zeros.getByText('建议开启').count()).resolves.toBe(1);
    await expect(zeros.locator('input').isChecked()).resolves.toBe(true);
    await expect(page.locator('.checkbox-field', { hasText: 'C 表同一编号' }).locator('input').isChecked()).resolves.toBe(true);
    await page.getByLabel('对账名称').fill('十月月结');
    await page.getByLabel('模板名称').fill('月结三表');
    await page.getByRole('button', { name: '保存' }).click();
    await page.getByText('模板「月结三表」已保存').waitFor();
    await page.getByRole('button', { name: '开始对账' }).click();
    await page.getByText('对账已完成').waitFor();
    expect(await statValue(page, '完全匹配')).toBe(2);
    expect(await statValue(page, '金额不符')).toBe(1);
    expect(await statValue(page, '字段不一致')).toBe(1);
    expect(await statValue(page, '单边缺失')).toBe(1);
    await expect(page.locator('.statements tbody tr').count()).resolves.toBe(2);

    // 新建对账后重新放入文件，套用模板
    await page.getByRole('button', { name: '新建对账' }).click();
    await page.getByLabel('一次选择多份文件').setInputFiles(['十月订单.csv', '十月银行流水.xlsx', '十月发票.csv'].map(n => path.join(dir, n)));
    await page.getByText('已读取 3 份表格').waitFor();
    await page.getByRole('button', { name: '下一步：字段映射' }).click();
    await page.getByLabel('套用已保存的模板').selectOption('月结三表');
    await page.getByText('已套用模板「月结三表」').waitFor();
    await page.getByRole('button', { name: '下一步：设置规则' }).click();
    await page.getByRole('button', { name: '开始对账' }).click();
    await page.getByText('对账已完成').waitFor();
    expect(await statValue(page, '完全匹配')).toBe(2);
    expect(errors).toEqual([]);
    await context.close();
  });
});

describe('手机窄屏', () => {
  it.each([390, 320])('%ipx 各步骤无横向溢出，输入框字号 ≥16px', async width => {
    const { context, page, errors } = await open(width, 800);
    await runSample(page, 'three');
    expect(await overflow(page)).toBe(0);
    await page.locator('.rtable .detail-button').first().click();
    await page.getByRole('dialog').getByText('差异处理').waitFor();
    expect(await overflow(page)).toBe(0);
    const noteSize = await page.getByLabel('备注').evaluate(el => parseFloat(getComputedStyle(el).fontSize));
    expect(noteSize).toBeGreaterThanOrEqual(16);
    await page.getByLabel('关闭弹窗').click();
    await page.getByRole('button', { name: /字段映射/ }).click();
    await page.getByRole('heading', { name: '告诉屿杉，哪些字段是一回事' }).waitFor();
    expect(await overflow(page)).toBe(0);
    await page.getByRole('button', { name: '下一步：设置规则' }).click();
    await page.getByRole('heading', { name: /设定核对规则/ }).waitFor();
    expect(await overflow(page)).toBe(0);
    const sizes = await page.evaluate(() => [...document.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=file]), select, textarea')]
      .filter(el => el.offsetParent).map(el => parseFloat(getComputedStyle(el).fontSize)));
    expect(sizes.length).toBeGreaterThan(3);
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(16);
    await page.getByRole('button', { name: /返回字段映射/ }).click();
    await page.getByRole('button', { name: '返回上传' }).click();
    expect(await overflow(page)).toBe(0);
    expect(errors).toEqual([]);
    await context.close();
  });
});

describe('性能：5 张表 × 10,000 行', () => {
  (LIVE && !process.env.PERF ? it.skip : it)('上传 xlsx 并对账，页面不卡死', async () => {
    const tables = syntheticTables(5, 10000);
    const paths = tables.map((t, i) => {
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(t.rows, { header: t.headers }), 'Sheet1');
      const p = path.join(dir, `性能表${i + 1}.xlsx`);
      fs.writeFileSync(p, XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
      return p;
    });
    const { context, page, errors } = await open(1440);
    // 主线程卡顿探针：记录相邻两帧的最大间隔
    await page.evaluate(() => { window.__gap = 0; let last = performance.now(); const tick = t => { window.__gap = Math.max(window.__gap, t - last); last = t; requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
    const t0 = Date.now();
    await page.getByLabel('一次选择多份文件').setInputFiles(paths);
    await page.getByText('已读取 5 份表格').waitFor({ timeout: 60000 });
    const parseMs = Date.now() - t0;
    const t1 = Date.now();
    await page.getByRole('button', { name: '下一步：字段映射' }).click();
    await page.getByRole('heading', { name: '告诉屿杉，哪些字段是一回事' }).waitFor({ timeout: 60000 });
    const mapMs = Date.now() - t1;
    await page.getByRole('button', { name: '下一步：设置规则' }).click();
    await page.getByRole('button', { name: '开始对账' }).waitFor();
    await page.evaluate(() => { window.__gap = 0; });
    const t2 = Date.now();
    await page.getByRole('button', { name: '开始对账' }).click();
    await page.getByText('对账已完成').waitFor({ timeout: 60000 });
    const runMs = Date.now() - t2;
    const gap = await page.evaluate(() => window.__gap);
    const engineMs = await page.locator('.completed').innerText();
    const t3 = Date.now();
    const [download] = await Promise.all([page.waitForEvent('download', { timeout: 120000 }), page.getByRole('button', { name: /导出 Excel 报告/ }).click()]);
    await download.path();
    const exportMs = Date.now() - t3;
    console.log(JSON.stringify({ rows: '5×10000', parseMs, mapMs, runMs, engine: engineMs, maxFrameGapMs: Math.round(gap), exportMs }));
    expect(await page.locator('.result-heading h2').innerText()).toContain('5 份表格');
    expect(await page.locator('.result-heading p').innerText()).toContain('A 表 10,000 行 / B 表 9,995 行 / C 表 9,995 行 / D 表 9,995 行 / E 表 9,995 行');
    expect(runMs).toBeLessThan(30000);
    expect(errors).toEqual([]);
    await context.close();
  });
});
