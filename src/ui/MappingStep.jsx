import React from 'react';
import { ArrowLeft, ArrowRight, Info, Plus, Sparkles, Trash2 } from 'lucide-react';
import { letter } from '../core/engine.js';
import { defaultField } from '../core/mapping.js';
import { displayValue } from '../core/normalize.js';

const CONF = { high: ['高', 'conf-high', '列名与样本都吻合'], medium: ['中', 'conf-medium', '列名相近，请核实'], low: ['需选择', 'conf-low', '没有把握，请手动选择'], base: ['基准', 'conf-base', '基准表的列'] };
const TYPE_LABEL = { amount: '金额', date: '日期', text: '文本', ignore: '不比较' };

function Confidence({ level }) {
  if (!level) return null;
  const [text, cls, title] = CONF[level] ?? CONF.low;
  return <span className={`conf ${cls}`} title={title}>{text}</span>;
}

function ColumnSelect({ meta, value, onChange, label, exclude = [] }) {
  return (
    <select aria-label={label} value={value || ''} onChange={e => onChange(e.target.value)}>
      <option value="">请选择对应列</option>
      {meta.headers.map(h => <option key={h} value={h} disabled={exclude.includes(h) && h !== value}>{h}</option>)}
    </select>
  );
}

export function MappingStep({ tables, config, confidence, composite, templates, onChange, onApplyTemplate, onBack, onNext, problems }) {
  const base = config.baseIndex;
  const setKeys = (t, i, v) => onChange({ ...config, keys: config.keys.map((ks, tt) => tt === t ? ks.map((k, ii) => ii === i ? v : k) : ks) });
  const addKey = () => onChange({ ...config, keys: config.keys.map(ks => [...ks, '']) });
  const removeKey = i => onChange({ ...config, keys: config.keys.map(ks => ks.filter((_, ii) => ii !== i)) });
  const setField = (id, patch) => onChange({ ...config, fields: config.fields.map(f => f.id === id ? { ...f, ...patch } : f) });
  const setColumn = (id, t, v) => onChange({ ...config, fields: config.fields.map(f => f.id === id ? { ...f, columns: f.columns.map((c, tt) => tt === t ? v : c) } : f) });
  const addField = () => onChange({ ...config, fields: [...config.fields, defaultField(`字段 ${config.fields.length + 1}`, 'text', tables.map(() => ''))] });
  const removeField = id => onChange({ ...config, fields: config.fields.filter(f => f.id !== id) });
  const keyCount = config.keys[base]?.length ?? 1;
  return (
    <section aria-labelledby="mapping-title">
      <div className="panel-heading">
        <div><h2 id="mapping-title">告诉屿杉，哪些字段是一回事</h2><p>已按列名同义词（中英文）和样本内容自动对应，请逐项确认。标「需选择」的格子必须手动选。</p></div>
        {templates.length > 0 && (
          <label className="template-pick">套用模板
            <select value="" onChange={e => e.target.value && onApplyTemplate(e.target.value)} aria-label="套用已保存的模板">
              <option value="">选择模板…</option>
              {templates.map(t => <option key={t.name} value={t.name}>{t.name}（{t.tableCount} 表）</option>)}
            </select>
          </label>
        )}
      </div>
      <div className="info-line"><Sparkles size={14} /><span>自动识别只是建议。金额按人民币元、两位小数核对；编号按文本比较，建议源文件把编号列存为文本。{composite ? ' 单列编号不唯一，已建议用两列组成复合主键。' : ''}</span></div>

      <div className="map-block">
        <div className="map-block-head"><h3>主键（用于找到同一笔记录）</h3>
          <span className="map-actions">{keyCount < 3 && <button className="text-button" type="button" onClick={addKey}><Plus size={14} />添加复合主键列</button>}</span>
        </div>
        {Array.from({ length: keyCount }, (_, i) => (
          <div className="map-row" key={`key-${i}`}>
            <div className="map-row-label"><strong>{keyCount > 1 ? `主键 ${i + 1}` : '订单编号 / 主键'}</strong>{i > 0 && <button className="icon-button" type="button" aria-label={`删除主键 ${i + 1}`} onClick={() => removeKey(i)}><Trash2 size={14} /></button>}</div>
            <div className="map-cells">
              {tables.map((meta, t) => (
                <label className="map-cell" key={t}>
                  <span><b className={`mini-letter${t % 2 ? ' b' : ''}`}>{letter(t)}</b>{t === base ? '基准' : ''}<Confidence level={confidence?.keys?.[t]?.[i] ?? (config.keys[t][i] ? null : 'low')} /></span>
                  <ColumnSelect meta={meta} value={config.keys[t][i]} label={`${letter(t)} 表主键 ${i + 1}`} onChange={v => setKeys(t, i, v)} exclude={config.keys[t]} />
                </label>
              ))}
            </div>
          </div>
        ))}
      </div>

      <div className="map-block">
        <div className="map-block-head"><h3>比较字段</h3><span className="map-actions"><button className="text-button" type="button" onClick={addField}><Plus size={14} />添加字段</button></span></div>
        {!config.fields.length && <p className="hint pad">还没有比较字段。不加字段时只核对编号是否两边都有。</p>}
        {config.fields.map(f => (
          <div className="map-row" key={f.id}>
            <div className="map-row-label">
              <input className="field-name" aria-label="字段名称" value={f.name} maxLength={20} onChange={e => setField(f.id, { name: e.target.value })} />
              <select className="field-type" aria-label={`${f.name} 的类型`} value={f.type} onChange={e => setField(f.id, { type: e.target.value })}>
                {Object.entries(TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
              <button className="icon-button" type="button" aria-label={`删除字段 ${f.name}`} onClick={() => removeField(f.id)}><Trash2 size={14} /></button>
            </div>
            <div className="map-cells">
              {tables.map((meta, t) => (
                <label className="map-cell" key={t}>
                  <span><b className={`mini-letter${t % 2 ? ' b' : ''}`}>{letter(t)}</b>{t === base ? '基准' : ''}<Confidence level={f.columns[t] ? confidence?.fields?.[f.id]?.[t] : (f.type === 'ignore' ? null : 'low')} /></span>
                  <ColumnSelect meta={meta} value={f.columns[t]} label={`${letter(t)} 表 ${f.name}`} onChange={v => setColumn(f.id, t, v)} exclude={config.keys[t]} />
                </label>
              ))}
            </div>
          </div>
        ))}
      </div>

      {problems.length > 0 && <div className="error-message inline" role="alert"><Info size={15} /><span>{problems[0]}</span></div>}

      <div className="source-preview">
        <h3>数据预览<span>每表前 3 行，仅显示在本机</span></h3>
        <div className={`preview-grid cols-${Math.min(tables.length, 3)}`}>
          {tables.map((meta, t) => (
            <div key={t} className="preview-item">
              <p className="preview-name"><b className={`mini-letter${t % 2 ? ' b' : ''}`}>{letter(t)}</b>{meta.name}</p>
              <div className="table-scroll"><table><thead><tr>{meta.headers.map(h => <th key={h}>{h}</th>)}</tr></thead>
                <tbody>{meta.preview.slice(0, 3).map((row, i) => <tr key={i}>{meta.headers.map(h => <td key={h}>{displayValue(row[h])}</td>)}</tr>)}</tbody></table></div>
            </div>
          ))}
        </div>
      </div>
      <div className="panel-footer">
        <button className="button secondary" type="button" onClick={onBack}><ArrowLeft size={16} />返回上传</button>
        <button className="button primary" type="button" disabled={problems.length > 0} onClick={onNext}>下一步：设置规则<ArrowRight size={16} /></button>
      </div>
    </section>
  );
}

export function mappingProblems(tables, config) {
  const out = [];
  const base = config.baseIndex;
  config.keys.forEach((ks, t) => { if (ks.some(k => !k)) out.push(`请为 ${letter(t)} 表选择主键列。`); if (new Set(ks).size !== ks.length) out.push(`${letter(t)} 表的复合主键列不能重复。`); });
  for (const f of config.fields) {
    if (f.type === 'ignore') continue;
    if (!String(f.name).trim()) out.push('字段名称不能为空。');
    f.columns.forEach((c, t) => { if (!c) out.push(`请为 ${letter(t)} 表选择「${f.name}」对应的列，或把类型改为「不比较」。`); });
  }
  tables.forEach((_, t) => {
    const used = config.fields.filter(f => f.type !== 'ignore').map(f => f.columns[t]).filter(Boolean);
    const dup = used.find((c, i) => used.indexOf(c) !== i);
    if (dup) out.push(`${letter(t)} 表的「${dup}」被映射到多个字段，同一列不能重复映射。`);
  });
  if (!config.keys[base]?.length) out.push('至少需要一个主键列。');
  return out;
}
