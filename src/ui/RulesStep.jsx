import React, { useRef, useState } from 'react';
import { ArrowLeft, FileDown, FileUp, ListChecks, Save, Scale, Trash2 } from 'lucide-react';
import { letter } from '../core/engine.js';
import { fmtInt } from './util.js';

function Check({ checked, onChange, title, desc, suggested, disabled }) {
  return (
    <label className="checkbox-field">
      <input type="checkbox" checked={Boolean(checked)} disabled={disabled} onChange={e => onChange(e.target.checked)} />
      <span><strong>{title}{suggested && <em className="suggest-tag">建议开启</em>}</strong>{desc && <small>{desc}</small>}</span>
    </label>
  );
}

function NumberBox({ label, value, unit, onChange, step = '0.01', min = '0', max, inputMode = 'decimal' }) {
  return (
    <div className="number-input"><input aria-label={label} type="number" inputMode={inputMode} step={step} min={min} max={max} value={value} onChange={e => onChange(e.target.value)} /><span>{unit}</span></div>
  );
}

export function RulesStep({ tables, config, evidence, task, templates, totalRows, busy, onChange, onTask, onRun, onBack, onSaveTemplate, onDeleteTemplate, onExportTemplates, onImportTemplates, error }) {
  const [templateName, setTemplateName] = useState(task && !task.startsWith('示例') ? task : '');
  const importRef = useRef(null);
  const setField = (id, patch) => onChange({ ...config, fields: config.fields.map(f => f.id === id ? { ...f, ...patch } : f) });
  const setKeyRule = (k, v) => onChange({ ...config, keyRules: { ...config.keyRules, [k]: v } });
  const setTextRule = (k, v) => onChange({ ...config, textRules: { ...config.textRules, [k]: v } });
  const amounts = config.fields.filter(f => f.type === 'amount');
  const dates = config.fields.filter(f => f.type === 'date');
  const texts = config.fields.filter(f => f.type === 'text');
  return (
    <section aria-labelledby="rules-title">
      <div className="panel-heading">
        <div><h2 id="rules-title">按你的业务习惯，设定核对规则</h2><p>编号对上之后，再按容差比较金额、日期和文本字段。</p></div>
      </div>
      <div className="rules-layout">
        <div className="rules-fields">
          <label className="field"><span>对账名称<small>同名对账会和上一次结果比较，看哪些差异已修复</small></span>
            <input className="text-input" value={task} maxLength={40} onChange={e => onTask(e.target.value)} aria-label="对账名称" />
          </label>
          {amounts.map(f => (
            <div className="field" key={f.id}>
              <span>{f.name} 容差<small>两边差额不超过任一条件即视为一致</small></span>
              <div className="pair-inputs">
                <NumberBox label={`${f.name} 金额容差（元）`} value={f.abs} unit="元" onChange={v => setField(f.id, { abs: v })} />
                <NumberBox label={`${f.name} 百分比容差`} value={f.percent} unit="%" step="0.1" max="100" onChange={v => setField(f.id, { percent: v })} />
              </div>
            </div>
          ))}
          {dates.map(f => (
            <div className="field" key={f.id}>
              <span>{f.name} 容差<small>相差不超过此天数视为一致；0 代表必须同一天</small></span>
              <NumberBox label={`${f.name} 日期容差（天）`} value={f.days} unit="天" step="1" max="365" inputMode="numeric" onChange={v => setField(f.id, { days: v === '' ? '' : Number(v) })} />
            </div>
          ))}
          {!dates.length && <p className="hint">没有映射日期字段，本次不核对日期。</p>}
          <fieldset className="rule-group"><legend>编号归一（两边写法不同也能对上）</legend>
            <Check checked={config.keyRules.trim} onChange={v => setKeyRule('trim', v)} title="忽略首尾空格" />
            <Check checked={config.keyRules.caseFold} onChange={v => setKeyRule('caseFold', v)} title="忽略大小写" desc="cs2026… 与 CS2026… 视为同一编号" />
            <Check checked={config.keyRules.fullWidth} onChange={v => setKeyRule('fullWidth', v)} title="全角转半角" desc="ＣＳ２０２６ 与 CS2026 视为同一编号" />
            <Check checked={config.keyRules.ignorePunctuation} onChange={v => setKeyRule('ignorePunctuation', v)} title="忽略标点和空格" desc="CS-2026 001 与 CS2026001 视为同一编号" />
            <Check checked={config.keyRules.leadingZeros} onChange={v => setKeyRule('leadingZeros', v)} title="忽略编号前导零" suggested={evidence.leadingZeros} desc={evidence.leadingZeros ? '检测到：去掉前导零后能多对上记录，且同表内不会合并不同编号' : '001001 与 1001 视为同一编号'} />
          </fieldset>
          {texts.length > 0 && (
            <fieldset className="rule-group"><legend>文本归一（{texts.map(f => f.name).join('、')}）</legend>
              <Check checked={config.textRules.trim && config.textRules.collapseSpace} onChange={v => onChange({ ...config, textRules: { ...config.textRules, trim: v, collapseSpace: v } })} title="忽略多余空格" />
              <Check checked={config.textRules.caseFold} onChange={v => setTextRule('caseFold', v)} title="忽略大小写" />
              <Check checked={config.textRules.fullWidth} onChange={v => setTextRule('fullWidth', v)} title="全角转半角" />
            </fieldset>
          )}
          <fieldset className="rule-group"><legend>同号多行</legend>
            {tables.map((m, t) => (
              <Check key={t} checked={config.aggregate[t]} suggested={evidence.aggregate[t]} onChange={v => onChange({ ...config, aggregate: config.aggregate.map((a, i) => i === t ? v : a) })}
                title={`${letter(t)} 表同一编号多行时合并金额后比较`} desc={evidence.aggregate[t] ? '检测到：该表每组同号多行的金额合计都与另一表一致' : '不勾选时，同号多行标为「重复编号」'} />
            ))}
            <Check checked={config.combinationMatch} onChange={v => onChange({ ...config, combinationMatch: v })} title="尝试金额组合匹配" desc="单边缺失的一笔，若恰好等于另一表 2–4 笔单边记录之和，且组合唯一，则配成一组。有搜索上限。" />
          </fieldset>
        </div>
        <aside className="rule-explainer">
          <div className="explainer-icon"><Scale size={22} /></div>
          <h3>每一条记录，都有去处</h3>
          <p>以 {letter(config.baseIndex)} 表为基准，其余每张表逐一与基准比对。同一编号可能同时属于多类。</p>
          <ul>
            <li><span className="status-dot matched" /><strong>完全匹配</strong><span>各表都有，字段都在容差内</span></li>
            <li><span className="status-dot different" /><strong>金额不符</strong><span>编号对上，金额超出容差</span></li>
            <li><span className="status-dot different" /><strong>字段不一致</strong><span>日期超出容差或文本不同</span></li>
            <li><span className="status-dot different" /><strong>单边缺失</strong><span>某张表找不到这个编号</span></li>
            <li><span className="status-dot different" /><strong>重复编号</strong><span>同表同号多行且未合并</span></li>
          </ul>
          <p className="rule-note">单边记录之间编号只差 1–2 个字符，或金额和日期都一致时，会列为「可能匹配」，由你决定是否接受。</p>
          <div className="template-box">
            <h3><ListChecks size={15} />规则模板</h3>
            <p>保存当前映射与规则，下个月放入同样格式的表格时一键套用。模板只存在本机浏览器。</p>
            <div className="template-save">
              <input className="text-input" aria-label="模板名称" placeholder="例如：月结 · 订单对收款" maxLength={40} value={templateName} onChange={e => setTemplateName(e.target.value)} />
              <button className="button secondary" type="button" disabled={!templateName.trim()} onClick={() => onSaveTemplate(templateName.trim())}><Save size={14} />保存</button>
            </div>
            {templates.length > 0 && <ul className="template-list">{templates.map(t => (
              <li key={t.name}><span title={t.tableNames?.join('、')}>{t.name}<small>{t.tableCount} 表 · {new Date(t.savedAt).toLocaleDateString('zh-CN')}</small></span>
                <button className="icon-button" type="button" aria-label={`删除模板 ${t.name}`} onClick={() => onDeleteTemplate(t.name)}><Trash2 size={14} /></button></li>
            ))}</ul>}
            <div className="template-io">
              <button className="text-button" type="button" disabled={!templates.length} onClick={onExportTemplates}><FileDown size={14} />导出模板文件</button>
              <button className="text-button" type="button" onClick={() => importRef.current?.click()}><FileUp size={14} />导入模板文件</button>
              <input ref={importRef} type="file" accept=".json,application/json" hidden aria-label="导入模板文件" onChange={e => { const f = e.target.files?.[0]; if (f) onImportTemplates(f); e.target.value = ''; }} />
            </div>
          </div>
        </aside>
      </div>
      {error && <div className="error-message inline" role="alert"><span>{error}</span></div>}
      <div className="panel-footer">
        <button className="button secondary" type="button" disabled={busy} onClick={onBack}><ArrowLeft size={16} />返回字段映射</button>
        <div className="run-action"><span>共核对 {fmtInt(totalRows)} 行原始记录</span>
          <button className="button primary" type="button" disabled={busy} onClick={onRun}>{busy ? '正在核对…' : '开始对账'}</button></div>
      </div>
    </section>
  );
}
