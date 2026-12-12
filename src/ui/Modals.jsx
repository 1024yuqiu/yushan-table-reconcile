import React, { useEffect, useState } from 'react';
import { Download, ShieldCheck, Trash2 } from 'lucide-react';
import { Modal } from './Shell.jsx';
import { letter, CATEGORY_LABEL, STATUS_LABEL } from '../core/engine.js';
import { displayValue, formatCents } from '../core/normalize.js';
import { describeRow, amountDelta, PASS_LABEL } from '../core/export.js';
import { REVIEW_LABEL } from '../core/store.js';

export function DetailModal({ run, row, review, loadRows, onSave, onClose }) {
  const [records, setRecords] = useState(null);
  const [state, setState] = useState(review?.state ?? 'pending');
  const [note, setNote] = useState(review?.note ?? '');
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    const requests = row.entries.flatMap((e, t) => e ? e.components.map(c => ({ table: t, index: c.index })) : []);
    loadRows(requests).then(r => { if (alive) setRecords(r); }).catch(e => alive && setError(e.message));
    return () => { alive = false; };
  }, [row, loadRows]);
  const delta = amountDelta(run, row);
  const diffCols = new Map();
  for (const d of row.diffs) { const f = run.fields.find(x => x.id === d.fieldId); if (f) { diffCols.set(`${run.baseIndex}:${f.columns[run.baseIndex]}`, true); diffCols.set(`${d.table}:${f.columns[d.table]}`, true); } }
  const exception = row.status !== 'matched';
  return (
    <Modal title="核对明细" onClose={onClose} wide label={`${row.label} 核对明细`}>
      <div className="detail-heading"><strong>{row.label}</strong>
        {row.status === 'matched' ? <span className="status-badge matched"><span className="status-dot" />完全匹配</span> : row.categories.map(c => <span key={c} className="status-badge different"><span className="status-dot" />{CATEGORY_LABEL[c]}</span>)}
        <span className="muted small-text">{PASS_LABEL[row.pass]}</span>
      </div>
      {exception && <p className="detail-explain">{describeRow(run, row)}</p>}
      {error && <p className="error-message inline">{error}</p>}
      <div className={`detail-columns cols-${Math.min(run.tableNames.length, 3)}`}>
        {run.tableNames.map((name, t) => {
          const entry = row.entries[t];
          const mine = (records || []).filter(r => r.table === t);
          return (
            <section key={t}>
              <h3><span className={`file-letter${t % 2 ? ' b' : ''}`}>{letter(t)}</span>{t === run.baseIndex ? '基准表' : '比对表'}<small title={name}>{entry ? entry.components.length > 1 ? `${entry.components.length} 行 · ${entry.merged ? '已合并' : '重复'}` : `源表第 ${entry.row} 行` : '无记录'}</small></h3>
              {!entry && <p className="missing-record">{letter(t)} 表中没有这个编号。请核查是否漏记、编号写法不同，或在规则里开启相应的归一选项。</p>}
              {entry && !records && <p className="missing-record">正在读取源记录…</p>}
              {mine.map((rec, i) => (
                <dl key={i} className={mine.length > 1 ? 'multi' : ''}>
                  {mine.length > 1 && <div className="dl-head"><dt>第 {rec.row} 行</dt><dd /></div>}
                  {rec.headers.map(h => <div key={h} className={diffCols.has(`${t}:${h}`) ? 'diff-cell' : ''}><dt>{h}</dt><dd>{displayValue(rec.raw?.[h]) || '—'}</dd></div>)}
                </dl>
              ))}
            </section>
          );
        })}
      </div>
      {delta !== null && <div className="detail-bottom"><span>金额差额（{letter(run.baseIndex)} − 比对表，取绝对值最大的一张）</span><strong>{formatCents(delta, true)}<small> 元</small></strong></div>}
      {exception && (
        <div className="review-editor">
          <h3>差异处理</h3>
          <div className="review-states" role="radiogroup" aria-label="处理状态">
            {Object.entries(REVIEW_LABEL).map(([k, v]) => (
              <label key={k} className={`review-option ${state === k ? 'active' : ''}`}><input type="radio" name="review-state" value={k} checked={state === k} onChange={() => setState(k)} />{v}</label>
            ))}
          </div>
          <label className="field"><span>备注<small>例如：已与渠道核实为手续费；最多 500 字</small></span>
            <textarea className="text-input" rows={3} maxLength={500} value={note} onChange={e => setNote(e.target.value)} aria-label="备注" />
          </label>
          <div className="review-actions"><span className="muted small-text">保存在本机浏览器；金额、行数或规则变化后，这条标记会自动失效。</span>
            <button className="button primary" type="button" onClick={() => onSave(state, note)}>保存处理结果</button></div>
        </div>
      )}
      {!exception && <p className="muted small-text">状态：{STATUS_LABEL[row.status]}</p>}
    </Modal>
  );
}

export function HelpModal({ onClose, onDownloadSample, onClearLocal, onTrySample }) {
  return (
    <Modal title="使用指南" intro="从几份表格到一份对账报告，只需要四步。" onClose={onClose}>
      <ol className="help-steps">
        <li><span>1</span><div><h3>上传表格</h3><p>默认两份：订单与收款流水；最多 5 份，以其中一份为基准逐一比对。支持 Excel（.xlsx/.xls）和 CSV（UTF-8、GBK 自动识别），每张表最多 50,000 行、单文件 10 MB。表头不在第一行也能自动找到。</p></div></li>
        <li><span>2</span><div><h3>确认字段</h3><p>主键与金额、日期、客户等字段会按中英文同义词和样本自动对应，并标出把握高低。编号不唯一时可以用两列组成复合主键。</p></div></li>
        <li><span>3</span><div><h3>设置规则</h3><p>金额容差（元或百分比）、日期容差、编号与文本归一（空格、大小写、全角、前导零）、同号多行合并、金额组合匹配。设置好可以存成模板，下个月直接套用。</p></div></li>
        <li><span>4</span><div><h3>处理差异并导出</h3><p>按金额不符、字段不一致、单边缺失、重复编号筛选；每条差异可标「已确认 / 已忽略」并写备注。同名对账再跑一次，会告诉你哪些差异已修复。可导出 Excel 报告、差异 CSV 和可打印的对账报告。</p></div></li>
      </ol>
      <div className="help-callout"><ShieldCheck size={18} /><p>文件不会上传服务器，原始表格只在当前页面内存里，刷新即清空。处理状态、备注、模板和对账摘要保存在本机浏览器（localStorage），可随时清除。</p></div>
      <div className="sample-downloads">
        <h3>想用自己的节奏试一遍？</h3>
        <p>两表示例各约 500 行；三表示例（订单台账 / 银行收款 / 发票明细）各约 200 行，覆盖前导零、发票拆分、重复收款和分次付款。全部为虚构数据。</p>
        <div>
          <button className="button secondary" type="button" onClick={() => onDownloadSample('two', 0)}><Download size={14} />两表示例 A</button>
          <button className="button secondary" type="button" onClick={() => onDownloadSample('two', 1)}><Download size={14} />两表示例 B</button>
          <button className="button secondary" type="button" onClick={() => onDownloadSample('three', 0)}><Download size={14} />三表示例 A</button>
          <button className="button secondary" type="button" onClick={() => onDownloadSample('three', 1)}><Download size={14} />三表示例 B</button>
          <button className="button secondary" type="button" onClick={() => onDownloadSample('three', 2)}><Download size={14} />三表示例 C</button>
        </div>
        <div className="help-row"><button className="text-button" type="button" onClick={onTrySample}>直接用三表示例走一遍</button></div>
      </div>
      <div className="help-row danger-row"><button className="text-button" type="button" onClick={onClearLocal}><Trash2 size={14} />清除本机保存的模板、处理状态与记录</button></div>
    </Modal>
  );
}
