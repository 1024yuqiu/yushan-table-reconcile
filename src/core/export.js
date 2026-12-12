// 导出：差异明细 CSV、完整 Excel 报告（含原表并标色差异单元格）、可打印的 HTML 对账报告。
// 对应 Reconcile files.js 的 exportMultiWorkbook 与 Confluence 报告页，换成本地下载。
import { formatCents, daysToISO } from './normalize.js';
import { letter, STATUS_LABEL, CATEGORY_LABEL, conclusion } from './engine.js';
import { REVIEW_LABEL } from './store.js';

export const PASS_LABEL = { exact: '编号精确匹配', tolerance: '容差内匹配', aggregated: '同号多行合并', combination: '金额组合匹配', accepted: '人工接受的可能匹配' };

export function fieldText(field, entry) {
  if (!entry) return '';
  if (field.type === 'amount') { const v = entry.values[field.id]; return v === null || v === undefined ? '' : formatCents(v); }
  if (field.type === 'date') return daysToISO(entry.values[field.id]);
  return entry.texts?.[field.id] ?? '';
}

export function diffText(run, d) {
  const t = letter(d.table), b = letter(run.baseIndex);
  if (d.type === 'amount') return `${d.field}：${b} ${formatCents(d.a)} / ${t} ${formatCents(d.b)}，差 ${formatCents(d.delta, true)}`;
  if (d.type === 'date') return `${d.field}：${b} ${daysToISO(d.a) || '空'} / ${t} ${daysToISO(d.b) || '空'}${d.delta !== null ? `，差 ${Math.abs(d.delta)} 天` : ''}`;
  return `${d.field}：${b}「${d.a || '空'}」/ ${t}「${d.b || '空'}」`;
}

export function describeRow(run, r) {
  const parts = r.diffs.map(d => diffText(run, d));
  if (r.missingTables.length) parts.push(`${r.missingTables.map(letter).join('、')} 表没有该编号`);
  if (r.status === 'duplicate') parts.push(`编号重复：${r.counts.map((n, t) => n > 1 ? `${letter(t)} 表 ${n} 行` : '').filter(Boolean).join('，')}`);
  return parts.join('；');
}

export function amountDelta(run, r) {
  const f = run.fields.find(x => x.type === 'amount');
  if (!f) return null;
  const base = r.entries[run.baseIndex]?.values[f.id];
  let worst = null;
  r.entries.forEach((e, t) => {
    if (t === run.baseIndex || !e || base === null || base === undefined || e.values[f.id] === null) return;
    const d = base - e.values[f.id];
    if (worst === null || Math.abs(d) > Math.abs(worst)) worst = d;
  });
  return worst;
}

export function resultTable(run, rows, reviewOf = () => null, { includeMatched = false } = {}) {
  const t = run.tableNames.length;
  const header = ['编号', '核对状态', '差异类型', ...Array.from({ length: t }, (_, i) => `${letter(i)} 表行号`)];
  for (const f of run.fields) for (let i = 0; i < t; i++) header.push(`${letter(i)} ${f.name}`);
  header.push(`金额差额（${letter(run.baseIndex)} − 他表，元）`, '差异说明', '匹配方式', '处理状态', '备注');
  const body = rows.filter(r => includeMatched || r.status !== 'matched').map(r => {
    const review = reviewOf(r);
    const line = [r.label, STATUS_LABEL[r.status], r.categories.map(c => CATEGORY_LABEL[c]).join('、'), ...r.entries.map(e => e ? e.components.map(c => c.row).join('、') : '')];
    for (const f of run.fields) for (let i = 0; i < t; i++) line.push(fieldText(f, r.entries[i]));
    const delta = amountDelta(run, r);
    line.push(delta === null ? '' : formatCents(delta, true), describeRow(run, r), PASS_LABEL[r.pass] ?? '', r.status === 'matched' ? '' : REVIEW_LABEL[review?.state ?? 'pending'], review?.note ?? '');
    return line;
  });
  return [header, ...body];
}

// 防止 CSV 打开时被当成公式执行。纯数字（含负数）不处理。
export function csvCell(value) {
  let text = String(value ?? '');
  if (/^[=+@\t\r-]/.test(text) && !/^[+-][\d.,]+$/.test(text)) text = "'" + text;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}
export function toCsv(matrix) {
  return '\uFEFF' + matrix.map(line => line.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function rulesText(run, config) {
  const lines = [];
  lines.push(`基准表：${letter(run.baseIndex)} 表（${run.tableNames[run.baseIndex]}）`);
  lines.push(`主键：${run.keys.map((k, t) => `${letter(t)}「${k.join(' + ')}」`).join('，')}`);
  for (const f of run.fields) {
    const cols = f.columns.map((c, t) => `${letter(t)}「${c}」`).join('，');
    const tol = f.type === 'amount' ? `容差 ${f.abs} 元${Number(f.percent) ? ` 或 ${f.percent}%` : ''}` : f.type === 'date' ? `容差 ${f.days} 天` : '文本归一后比较';
    lines.push(`${f.name}（${{ amount: '金额', date: '日期', text: '文本' }[f.type]}）：${cols}；${tol}`);
  }
  if (config) {
    const k = config.keyRules ?? {};
    lines.push(`编号归一：${[k.trim && '去首尾空格', k.caseFold && '忽略大小写', k.fullWidth && '全角转半角', k.ignorePunctuation && '忽略标点', k.leadingZeros && '忽略前导零'].filter(Boolean).join('、') || '不处理'}`);
    const agg = (config.aggregate ?? []).map((v, t) => v ? letter(t) : '').filter(Boolean);
    lines.push(`同号多行：${agg.length ? `${agg.join('、')} 表合并后比较` : '标为重复编号'}；金额组合匹配：${config.combinationMatch ? '开启' : '关闭'}`);
  }
  return lines;
}

export function reportHtml(run, { task = '未命名对账', reviewOf = () => null, verification = null, config = null, audit = [], generatedAt = new Date(), demo = false } = {}) {
  const exceptions = run.results.filter(r => r.status !== 'matched');
  const counts = { pending: 0, confirmed: 0, ignored: 0 };
  for (const r of exceptions) counts[reviewOf(r)?.state ?? 'pending']++;
  const stat = (label, value) => `<div class="stat"><span>${esc(label)}</span><b>${esc(value)}</b></div>`;
  const statementRows = run.statements.map(s => `<tr><td>${letter(run.baseIndex)} vs ${letter(s.table)}（${esc(s.name)}）</td><td>${formatCents(s.baseTotal)}</td><td>${formatCents(s.baseOnly)}</td><td>${formatCents(s.otherOnly)}</td><td>${formatCents(s.adjusted)}</td><td>${formatCents(s.otherTotal)}</td><td class="${s.balances ? 'ok' : 'warn'}">${s.balances ? '平衡' : formatCents(s.residual, true)}</td></tr>`).join('');
  const shown = exceptions.slice(0, 500);
  const rows = shown.map(r => { const rv = reviewOf(r); return `<tr><td>${esc(r.label)}</td><td>${esc(r.categories.map(c => CATEGORY_LABEL[c]).join('、'))}</td><td>${esc(describeRow(run, r))}</td><td>${esc(REVIEW_LABEL[rv?.state ?? 'pending'])}</td><td>${esc(rv?.note ?? '')}</td></tr>`; }).join('');
  const verify = verification ? `<h2>与上次对账比较</h2><p>上次记录 ${esc(verification.previousId)}（${esc(new Date(verification.previousAt).toLocaleString('zh-CN'))}）：已修复 ${verification.fixed.length} 条，仍存在 ${verification.still.length} 条，新增 ${verification.fresh.length} 条。${verification.readyToClose ? '<b class="ok">所有差异均已确认或忽略，可以结账。</b>' : `<b class="warn">仍有 ${verification.open} 条待处理。</b>`}</p>` : '';
  const log = audit.slice(0, 30).map(e => `<li>${esc(new Date(e.at).toLocaleString('zh-CN'))} · ${esc(e.detail)}</li>`).join('');
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>屿杉 · 对账报告 · ${esc(task)}</title><style>
body{font-family:"PingFang SC","HarmonyOS Sans SC","Microsoft YaHei",sans-serif;color:#203a40;margin:0;background:#f4f7f8;-webkit-text-size-adjust:100%;text-size-adjust:100%}
.page{max-width:960px;margin:24px auto;background:#fff;border:1px solid #dfe8e8;border-radius:12px;padding:32px 36px}
header{display:flex;justify-content:space-between;align-items:flex-start;gap:16px;border-bottom:2px solid #136f63;padding-bottom:16px;flex-wrap:wrap}
h1{font-size:22px;margin:0;color:#1d4b43}h2{font-size:15px;margin:26px 0 10px;color:#1d4b43}
.meta{font-size:12px;color:#65777c;line-height:1.9}.brand{color:#136f63;font-weight:700;letter-spacing:1px}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:10px;margin-top:18px}.stat{background:#f3f6f5;border-radius:8px;padding:12px}.stat span{display:block;font-size:12px;color:#65777c}.stat b{font-size:22px}
p,li{font-size:13px;line-height:1.9}table{border-collapse:collapse;width:100%;font-size:12px;font-variant-numeric:tabular-nums}th,td{border:1px solid #e2e9e9;padding:6px 8px;text-align:left;vertical-align:top;overflow-wrap:anywhere}th{background:#f7f9f9;color:#4c6267}
.ok{color:#367d61}.warn{color:#946426}.scroll{overflow-x:auto}.foot{font-size:11px;color:#7e928a;margin-top:28px;border-top:1px solid #e2e9e9;padding-top:12px;text-align:center}
.print{position:fixed;right:20px;bottom:calc(20px + env(safe-area-inset-bottom));background:#136f63;color:#fff;border:0;border-radius:7px;padding:10px 16px;font-size:14px;cursor:pointer}
@media(max-width:650px){.page{margin:0;border-radius:0;padding:20px 16px}}
@media print{body{background:#fff}.page{margin:0;border:0;padding:0;max-width:none}.print{display:none}tr{break-inside:avoid}}
</style></head><body><div class="page">
<header><div><div class="brand">屿杉 · 对账报告</div><h1>${esc(task)}</h1></div><div class="meta">生成时间：${esc(generatedAt.toLocaleString('zh-CN'))}<br>数据性质：${demo ? '演示数据（虚构样本）' : '用户选择的文件，仅在本机浏览器处理'}</div></header>
<h2>结论</h2><p>${esc(conclusion(run))}</p>
<div class="stats">${stat('核对编号', run.results.length.toLocaleString('en-US'))}${stat('完全匹配', run.summary.matched.toLocaleString('en-US'))}${stat('金额不符', run.categoryCount.amount)}${stat('字段不一致', run.categoryCount.field)}${stat('单边缺失', run.categoryCount.missing)}${stat('重复编号', run.categoryCount.duplicate)}</div>
<h2>参与对账的表格</h2><ul>${run.tableNames.map((n, t) => `<li>${letter(t)} 表${t === run.baseIndex ? '（基准）' : ''}：${esc(n)}，${run.inputRows[t].toLocaleString('en-US')} 行</li>`).join('')}</ul>
<h2>核对规则</h2><ul>${rulesText(run, config).map(l => `<li>${esc(l)}</li>`).join('')}</ul>
${statementRows ? `<h2>余额调节</h2><div class="scroll"><table><thead><tr><th>比对</th><th>基准合计</th><th>减：仅基准有</th><th>加：仅比对表有</th><th>调整后基准</th><th>比对表合计</th><th>未解释差额</th></tr></thead><tbody>${statementRows}</tbody></table></div>` : ''}
${verify}
<h2>差异处理进度</h2><p>共 ${exceptions.length} 条差异：待处理 ${counts.pending}，已确认 ${counts.confirmed}，已忽略 ${counts.ignored}。</p>
${rows ? `<div class="scroll"><table><thead><tr><th>编号</th><th>类型</th><th>说明</th><th>处理状态</th><th>备注</th></tr></thead><tbody>${rows}</tbody></table></div>${exceptions.length > shown.length ? `<p>仅列出前 ${shown.length} 条，完整明细见 Excel 报告。</p>` : ''}` : '<p class="ok">没有差异。</p>'}
${log ? `<h2>处理记录</h2><ul>${log}</ul>` : ''}
<div class="foot">本报告由屿杉在浏览器本地生成，文件未上传服务器。本站为作品集演示，品牌、产品与数据均为虚构，与任何真实企业无关。</div>
</div><button class="print" onclick="window.print()">打印 / 存为 PDF</button></body></html>`;
}

// 完整 Excel 报告：概览、全部结果、差异明细、重复记录、处理记录、各原表（差异单元格标色）。
export async function exportWorkbook(run, files, { reviewOf = () => null, task = '未命名对账', config = null, audit = [], demo = false } = {}) {
  const ExcelJS = (await import('exceljs')).default ?? (await import('exceljs'));
  const book = new ExcelJS.Workbook();
  book.creator = '屿杉';
  const head = sheet => {
    const row = sheet.getRow(1);
    row.font = { bold: true, color: { argb: 'FF203A40' } };
    row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8F4EF' } };
    row.height = 24;
    sheet.views = [{ state: 'frozen', ySplit: 1 }];
  };
  const overview = book.addWorksheet('概览');
  overview.columns = [{ width: 28 }, { width: 80 }];
  overview.addRows([
    ['屿杉 · 对账报告', task], ['数据性质', demo ? '演示数据（虚构样本）' : '用户选择的文件；请自行确认数据来源和使用权限。'], ['导出时间', new Date().toLocaleString('zh-CN')],
    ['结论', conclusion(run)], [],
    ...run.tableNames.map((n, t) => [`${letter(t)} 表${t === run.baseIndex ? '（基准）' : ''}`, `${n}，${run.inputRows[t]} 行`]), [],
    ['核对编号', run.results.length], ['完全匹配', run.summary.matched], ['金额不符', run.categoryCount.amount], ['字段不一致', run.categoryCount.field], ['单边缺失', run.categoryCount.missing], ['重复编号', run.categoryCount.duplicate], [],
    ...rulesText(run, config).map(l => ['规则', l]), []
  ]);
  for (const s of run.statements) overview.addRows([[`余额调节 ${letter(run.baseIndex)} vs ${letter(s.table)}`, s.balances ? '平衡' : '不平衡'], ['基准合计', s.baseTotal / 100], ['减：仅基准有', s.baseOnly / 100], ['加：仅比对表有', s.otherOnly / 100], ['调整后基准', s.adjusted / 100], ['比对表合计', s.otherTotal / 100], ['未解释差额', s.residual / 100], []]);
  overview.addRow(['说明', '导出包含本次完整结果，不受页面筛选影响。金额差额 = 基准 − 比对表。']);
  overview.getRow(1).font = { bold: true, size: 14, color: { argb: 'FF136F63' } };
  overview.getColumn(1).font = { bold: true };

  const all = book.addWorksheet('全部结果');
  all.addRows(resultTable(run, run.results, reviewOf, { includeMatched: true }));
  const exc = book.addWorksheet('差异明细');
  exc.addRows(resultTable(run, run.results, reviewOf));
  for (const sheet of [all, exc]) {
    head(sheet);
    sheet.columns.forEach((c, i) => { c.width = i === 0 ? 22 : 14; });
    sheet.eachRow((row, n) => {
      if (n === 1) return;
      const status = row.getCell(2).value;
      if (status && status !== STATUS_LABEL.matched) row.getCell(2).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF7F2E9' } };
    });
  }

  const dup = book.addWorksheet('重复与合并');
  dup.addRow(['编号', '表', '源表行号', '处理方式']);
  for (const r of run.results) r.entries.forEach((e, t) => { if (e && e.components.length > 1) for (const c of e.components) dup.addRow([r.label, `${letter(t)} 表`, c.row, e.merged ? (r.pass === 'combination' ? '金额组合匹配' : '合并后比较') : '重复编号']); });
  head(dup);

  const log = book.addWorksheet('处理记录');
  log.addRow(['时间', '事件', '内容']);
  for (const e of audit) log.addRow([new Date(e.at).toLocaleString('zh-CN'), { run: '对账', review: '处理差异', export: '导出', template: '模板' }[e.event] ?? e.event, e.detail]);
  head(log);

  // 原表：保留列与行，状态列标出核对结果，差异单元格标黄。
  const byRow = files.map(() => new Map());
  for (const r of run.results) r.entries.forEach((e, t) => { if (e) for (const c of e.components) byRow[t].set(c.index, r); });
  files.forEach((file, t) => {
    const sheet = book.addWorksheet(`${letter(t)} 原表`.slice(0, 31));
    sheet.addRow(['核对状态', ...file.headers]);
    file.rows.forEach((raw, i) => {
      const r = byRow[t].get(i);
      const row = sheet.addRow([r ? STATUS_LABEL[r.status] : '编号为空，未参与', ...file.headers.map(h => raw[h])]);
      if (!r || r.status === 'matched') return;
      row.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF7F2E9' } };
      for (const d of r.diffs) {
        const f = run.fields.find(x => x.id === d.fieldId);
        for (const tt of [run.baseIndex, d.table]) if (tt === t) {
          const col = file.headers.indexOf(f.columns[t]);
          if (col >= 0) row.getCell(col + 2).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFE08A' } };
        }
      }
    });
    head(sheet);
    sheet.columns.forEach(c => { c.width = 16; });
  });
  return book.xlsx.writeBuffer();
}
