import React, { useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, ChevronLeft, ChevronRight, CircleCheck, Download, FileSpreadsheet, FileText, History, Info, Link2, Printer, Search, SlidersHorizontal, X } from 'lucide-react';
import { letter, conclusion, CATEGORY_LABEL } from '../core/engine.js';
import { formatCents } from '../core/normalize.js';
import { amountDelta } from '../core/export.js';
import { REVIEW_LABEL } from '../core/store.js';
import { fmtInt } from './util.js';

const PAGE = 12;
const FILTERS = [
  ['all', '全部'], ['exceptions', '有差异'], ['matched', '完全匹配'], ['amount', '金额不符'], ['field', '字段不一致'], ['missing', '单边缺失'], ['duplicate', '重复编号']
];
const STAT_CARDS = [
  ['matched', '完全匹配', '各表编号与字段均在规则内'],
  ['amount', '金额不符', ''],
  ['field', '字段不一致', '日期超容差或文本不同'],
  ['missing', '单边缺失', '某张表找不到该编号'],
  ['duplicate', '重复编号', '同表同号多行，需核实']
];

function filterRows(run, filter, review, query, reviewOf) {
  const q = query.trim().toLowerCase();
  return run.results.filter(r => {
    if (filter === 'exceptions' && r.status === 'matched') return false;
    if (filter === 'matched' && r.status !== 'matched') return false;
    if (['amount', 'field', 'missing', 'duplicate'].includes(filter) && !r.categories.includes(filter)) return false;
    if (review !== 'all') { if (r.status === 'matched') return false; if ((reviewOf(r)?.state ?? 'pending') !== review) return false; }
    if (q && !r.label.toLowerCase().includes(q)) return false;
    return true;
  });
}

export function ResultsStep({ run, demo, task, reviews, verification, audit, onAdjust, onExportXlsx, onExportCsv, onReport, onDetail, onBulkReview, onAccept, busy }) {
  const [filter, setFilter] = useState('all');
  const [review, setReview] = useState('all');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  // 选择按编号记，重新对账后行号会变；结果一换就清空选择。
  const [selected, setSelected] = useState(() => new Set());
  useEffect(() => { setSelected(new Set()); }, [run]);
  const reviewOf = r => (r.signature && reviews[r.signature]) || null;
  const amountField = run.fields.find(f => f.type === 'amount');
  const counts = useMemo(() => {
    const c = { all: run.results.length, exceptions: run.exceptionCount, matched: run.summary.matched, ...run.categoryCount };
    return c;
  }, [run]);
  const progress = useMemo(() => {
    const p = { pending: 0, confirmed: 0, ignored: 0 };
    for (const r of run.results) if (r.status !== 'matched') p[reviewOf(r)?.state ?? 'pending']++;
    return p;
  }, [run, reviews]);
  const rows = useMemo(() => filterRows(run, filter, review, query, reviewOf), [run, filter, review, query, reviews]);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const current = Math.min(page, pages - 1);
  const shown = rows.slice(current * PAGE, current * PAGE + PAGE);
  const amountDiff = useMemo(() => run.results.reduce((s, r) => s + (r.categories.includes('amount') ? Math.abs(amountDelta(run, r) ?? 0) : 0), 0), [run]);
  const pick = v => { setFilter(v); setPage(0); };
  const toggle = id => setSelected(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const pageSelectable = shown.filter(r => r.status !== 'matched');
  const allOnPage = pageSelectable.length > 0 && pageSelectable.every(r => selected.has(r.key));
  const selectedRows = run.results.filter(r => r.status !== 'matched' && selected.has(r.key));
  const base = run.baseIndex;
  const n = run.tableNames.length;

  return (
    <section aria-labelledby="result-title">
      <div className="result-overview">
        <div className="result-heading">
          <div>
            <div className="completed"><CircleCheck size={14} />对账已完成 · 用时 {(run.ms / 1000).toFixed(2)} 秒</div>
            <h2 id="result-title">{n === 2 ? '两份表格' : `${n} 份表格`}，{fmtInt(run.results.length)} 条核对结果{demo && <span className="demo-label">演示数据</span>}</h2>
            <p>{run.inputRows.map((rows, t) => `${letter(t)} 表 ${fmtInt(rows)} 行`).join(' / ')}<span className="dot">·</span>基准 {letter(base)} 表{run.fields.filter(f => f.type === 'amount').map(f => <React.Fragment key={f.id}><span className="dot">·</span>{f.name}容差 ¥{f.abs}{Number(f.percent) ? ` 或 ${f.percent}%` : ''}</React.Fragment>)}{run.fields.filter(f => f.type === 'date').map(f => <React.Fragment key={f.id}><span className="dot">·</span>{f.name}容差 {f.days} 天</React.Fragment>)}</p>
          </div>
          <div className="result-actions">
            <button className="button secondary" type="button" onClick={onAdjust}><SlidersHorizontal size={15} />调整规则</button>
            <button className="button secondary" type="button" disabled={busy} onClick={() => onExportCsv(null)}><FileText size={15} />差异 CSV</button>
            <button className="button secondary" type="button" onClick={onReport}><Printer size={15} />对账报告</button>
            <button className="button primary" type="button" disabled={busy} onClick={onExportXlsx}><Download size={15} />导出 Excel 报告</button>
          </div>
        </div>

        <p className="conclusion" aria-label="对账结论">{conclusion(run)}</p>

        {verification && (
          <div className={`verify-banner${verification.readyToClose ? ' ready' : ''}`} role="status">
            <History size={16} />
            <div>
              <strong>{verification.readyToClose ? '所有差异均已确认或忽略，可以结账。' : `与「${task}」上次对账相比：`}</strong>
              <span>已修复 {verification.fixed.length} 条 · 仍存在 {verification.still.length} 条 · 新出现 {verification.fresh.length} 条{verification.gone.length ? ` · 本次表中已无 ${verification.gone.length} 条` : ''}（上次：{new Date(verification.previousAt).toLocaleString('zh-CN')}）</span>
              {verification.fixed.length > 0 && <small>已修复：{verification.fixed.slice(0, 8).map(e => e.label).join('、')}{verification.fixed.length > 8 ? ' 等' : ''}</small>}
            </div>
          </div>
        )}

        <div className="stats-grid stats-5">
          {STAT_CARDS.map(([key, label, desc]) => (
            <button type="button" key={key} className={`stat-card ${key === 'matched' ? 'matched' : 'different'}${filter === key ? ' selected' : ''}`} onClick={() => pick(filter === key ? 'all' : key)} aria-pressed={filter === key}>
              <span className="stat-label"><span className="status-dot" />{label}<ArrowUpRight size={14} /></span>
              <span className="stat-value"><strong>{fmtInt(counts[key])}<small>条</small></strong></span>
              <span className="stat-description">{key === 'amount' ? `差额绝对值合计 ¥${formatCents(amountDiff)}` : desc}</span>
            </button>
          ))}
        </div>

        <div className="review-progress" aria-label="差异处理进度">
          <span>差异处理进度</span>
          <div className="progress-bar" aria-hidden="true"><i style={{ width: `${run.exceptionCount ? (progress.confirmed + progress.ignored) / run.exceptionCount * 100 : 100}%` }} /></div>
          <span>待处理 <b>{progress.pending}</b></span><span>已确认 <b>{progress.confirmed}</b></span><span>已忽略 <b>{progress.ignored}</b></span>
          {progress.pending === 0 && <span className="ready-note">{run.exceptionCount ? '全部差异已处理，可以结账' : '没有差异，可以结账'}</span>}
        </div>

        {run.statements.length > 0 && (
          <div className="statements">
            <h3>余额调节<small>基准合计 − 仅基准有 + 仅比对表有 = 调整后基准；与比对表合计之差即未解释差额{run.emptyKeyRows > 0 ? `。另有 ${run.emptyKeyRows} 行编号为空，未计入` : ''}</small></h3>
            <div className="table-scroll"><table>
              <thead><tr><th>比对</th><th className="numeric">基准合计</th><th className="numeric">减：仅基准有</th><th className="numeric">加：仅比对表有</th><th className="numeric">调整后基准</th><th className="numeric">比对表合计</th><th className="numeric">未解释差额</th></tr></thead>
              <tbody>{run.statements.map(s => (
                <tr key={s.table}><td>{letter(base)} vs {letter(s.table)}</td><td className="numeric">{formatCents(s.baseTotal)}</td><td className="numeric">{formatCents(s.baseOnly)}</td><td className="numeric">{formatCents(s.otherOnly)}</td><td className="numeric">{formatCents(s.adjusted)}</td><td className="numeric">{formatCents(s.otherTotal)}</td>
                  <td className={`numeric ${s.balances ? 'ok' : 'delta-value'}`}>{s.balances ? '平衡' : formatCents(s.residual, true)}</td></tr>
              ))}</tbody>
            </table></div>
          </div>
        )}

        {run.suggestions.pairs.length > 0 && (
          <div className="suggestions">
            <h3><Link2 size={15} />可能匹配 {run.suggestions.pairs.length} 组<small>单边记录里疑似同一笔的组合，接受后会重新对账</small></h3>
            <ul>{run.suggestions.pairs.slice(0, 10).map(p => (
              <li key={`${p.table}-${p.from}`}><span><b>{letter(base)}</b> {p.baseLabel}<span className="dot">↔</span><b>{letter(p.table)}</b> {p.otherLabel}<small>{p.reason}</small></span>
                <button className="button secondary small" type="button" disabled={busy} onClick={() => onAccept(p)}>接受</button></li>
            ))}</ul>
          </div>
        )}

        {(run.issueCount > 0 || run.combination.bounded || run.acceptedPairs?.dropped > 0) && (
          <div className="info-line warn-line"><Info size={14} /><span>
            {run.issueCount > 0 && `有 ${run.issueCount} 处值无法识别（如编号为空、金额或日期格式不对），${run.issues.slice(0, 3).map(i => `${letter(i.table)} 表第 ${i.row} 行${i.kind === 'empty-key' ? '编号为空' : `「${i.field}」值「${i.value}」`}`).join('；')}。编号为空的行未参与核对。`}
            {run.combination.bounded && ' 金额组合匹配达到搜索上限，部分记录未尝试组合。'}
            {run.acceptedPairs?.dropped > 0 && ` 有 ${run.acceptedPairs.dropped} 组之前接受的可能匹配因规则或编号变化已失效，未采用。`}
          </span></div>
        )}
        <div className="balance-strip"><FileSpreadsheet size={13} />{run.tableNames.map((name, t) => <React.Fragment key={t}>{t > 0 && <span className="balance-divider" />}<span title={name}>{letter(t)}：{name}</span></React.Fragment>)}<span className="export-note">导出包含全部结果及原始数据</span></div>
      </div>

      <div className="results-table-section">
        <div className="table-heading">
          <h2>对账明细<span>{fmtInt(rows.length)} 条</span></h2>
          <label className="search-field"><Search size={15} /><input type="search" placeholder="搜索编号" value={query} onChange={e => { setQuery(e.target.value); setPage(0); }} aria-label="搜索编号" />{query && <button className="icon-button" type="button" aria-label="清空搜索" onClick={() => setQuery('')}><X size={14} /></button>}</label>
        </div>
        <div className="table-filters">
          <div className="filter-tabs" role="group" aria-label="筛选核对结果">
            {FILTERS.map(([k, label]) => <button key={k} type="button" className={filter === k ? 'active' : ''} aria-pressed={filter === k} onClick={() => pick(k)}>{label}<span>{fmtInt(counts[k])}</span></button>)}
          </div>
          <label className="review-filter">处理状态
            <select value={review} onChange={e => { setReview(e.target.value); setPage(0); }} aria-label="按处理状态筛选">
              <option value="all">全部</option>{Object.entries(REVIEW_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
        </div>
        {selectedRows.length > 0 && (
          <div className="bulk-bar" role="region" aria-label="批量处理">
            <span>已选 {selectedRows.length} 条</span>
            <button className="button secondary small" type="button" onClick={() => onBulkReview(selectedRows, 'confirmed')}>标为已确认</button>
            <button className="button secondary small" type="button" onClick={() => onBulkReview(selectedRows, 'ignored')}>标为已忽略</button>
            <button className="button secondary small" type="button" onClick={() => onBulkReview(selectedRows, 'pending')}>改回待处理</button>
            <button className="button secondary small" type="button" onClick={() => onExportCsv(selectedRows)}>导出为核查单</button>
            <button className="text-button" type="button" onClick={() => setSelected(new Set())}>取消选择</button>
          </div>
        )}
        <div className="rtable-wrap table-scroll">
          <table className={`rtable tables-${n}`}>
            <thead><tr>
              <th className="col-check"><input type="checkbox" aria-label="选择本页差异" checked={allOnPage} disabled={!pageSelectable.length} onChange={e => setSelected(s => { const nn = new Set(s); for (const r of pageSelectable) e.target.checked ? nn.add(r.key) : nn.delete(r.key); return nn; })} /></th>
              <th>编号</th><th>核对状态</th>
              {amountField && run.tableNames.map((_, t) => <th key={t} className="numeric">{letter(t)} {amountField.name}（元）</th>)}
              {amountField && <th className="numeric">差额（元）</th>}
              <th>处理状态</th><th className="col-op">操作</th>
            </tr></thead>
            <tbody>
              {shown.map(r => {
                const rv = reviewOf(r);
                const delta = amountDelta(run, r);
                return (
                  <tr key={r.id} className={r.status === 'matched' ? '' : 'is-exception'}>
                    <td className="col-check">{r.status !== 'matched' && <input type="checkbox" aria-label={`选择 ${r.label}`} checked={selected.has(r.key)} onChange={() => toggle(r.key)} />}</td>
                    <td className="order-id" title={r.label}>{r.label}</td>
                    <td className="col-status">{r.status === 'matched' ? <span className="status-badge matched"><span className="status-dot" />完全匹配</span> : r.categories.map(c => <span key={c} className="status-badge different"><span className="status-dot" />{c === 'missing' ? `缺 ${r.missingTables.map(letter).join('')}` : CATEGORY_LABEL[c]}</span>)}</td>
                    {amountField && r.entries.map((e, t) => <td key={t} className="numeric col-amount" data-label={`${letter(t)} 表`}>{e && e.values[amountField.id] !== null ? formatCents(e.values[amountField.id]) : '—'}</td>)}
                    {amountField && <td className={`numeric col-delta${delta ? ' delta-value' : ''}`} data-label="差额">{delta === null ? '—' : delta === 0 ? '0.00' : formatCents(delta, true)}</td>}
                    <td className="col-review">{r.status === 'matched' ? <span className="muted">—</span> : <span className={`review-badge ${rv?.state ?? 'pending'}`} title={rv?.note || ''}>{REVIEW_LABEL[rv?.state ?? 'pending']}{rv?.note ? ' · 有备注' : ''}</span>}</td>
                    <td className="col-op"><button className="detail-button" type="button" aria-label={`查看 ${r.label} 明细`} onClick={() => onDetail(r)}>明细<ChevronRight size={14} /></button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!shown.length && <div className="empty-results"><Search size={22} /><h3>没有找到符合条件的记录</h3><p>试试其他编号，或清除筛选条件。</p><button className="button secondary" type="button" onClick={() => { setFilter('all'); setReview('all'); setQuery(''); }}>清除筛选</button></div>}
        </div>
        <div className="table-pagination">
          <span>显示 {rows.length ? current * PAGE + 1 : 0}–{Math.min(rows.length, (current + 1) * PAGE)} 条，共 {fmtInt(rows.length)} 条</span>
          <div>
            <button className="page-arrow" type="button" aria-label="上一页" disabled={current === 0} onClick={() => setPage(current - 1)}><ChevronLeft size={15} /></button>
            <span>第 {current + 1} / {pages} 页</span>
            <button className="page-arrow" type="button" aria-label="下一页" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}><ChevronRight size={15} /></button>
          </div>
        </div>
      </div>

      {audit.length > 0 && (
        <details className="audit-log">
          <summary><History size={14} />处理记录（{audit.length}）<small>本机保存，最近 300 条</small></summary>
          <ul>{audit.slice(0, 50).map((e, i) => <li key={i}><time>{new Date(e.at).toLocaleString('zh-CN')}</time><span>{e.detail}</span></li>)}</ul>
        </details>
      )}
    </section>
  );
}
