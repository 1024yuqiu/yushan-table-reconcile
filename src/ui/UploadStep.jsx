import React, { useRef, useState } from 'react';
import { ArrowRight, CircleHelp, FileSpreadsheet, FileText, Files, Lock, Plus, Upload } from 'lucide-react';
import { letter } from '../core/engine.js';
import { ROLE_LABEL } from '../core/mapping.js';
import { SLOT_INFO, fmtInt } from './util.js';

const ACCEPT = '.xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv';

function SlotCard({ index, slot, isBase, canRemove, busy, onFile, onSheet, onRemoveFile, onRemoveSlot, onBase }) {
  const input = useRef(null);
  const [dragging, setDragging] = useState(false);
  const info = SLOT_INFO[index];
  const title = slot?.meta?.role ? ROLE_LABEL[slot.meta.role] : info.title;
  const meta = slot?.meta;
  return (
    <div className={`upload-card${dragging ? ' dragging' : ''}`}
      onDragOver={e => { e.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)}
      onDrop={e => { e.preventDefault(); setDragging(false); const f = e.dataTransfer.files?.[0]; if (f) onFile(f); }}>
      <div className="upload-card-heading">
        <span className={`file-letter${index % 2 ? ' b' : ''}`}>{letter(index)}</span>
        <div><h3>{title}</h3><p>{isBase ? '基准表 · ' : ''}{info.desc}</p></div>
        <span className="source-label">表格 {letter(index)}</span>
      </div>
      <input ref={input} type="file" accept={ACCEPT} hidden aria-label={`上传 ${letter(index)} 表`} onChange={e => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ''; }} />
      {meta ? (
        <div className="uploaded-content">
          <span className="uploaded-file-icon"><FileSpreadsheet size={34} /></span>
          <strong title={meta.name}>{meta.name}</strong>
          <p>{fmtInt(meta.rowCount)} 行数据<span className="dot">·</span>{meta.headers.length} 个字段{meta.headerRow > 1 ? <><span className="dot">·</span>列名在第 {meta.headerRow} 行</> : null}{meta.encoding && meta.encoding !== 'UTF-8' && meta.encoding !== undefined ? <><span className="dot">·</span>{meta.encoding}</> : null}</p>
          {meta.sheets?.length > 1 && (
            <label className="sheet-select">工作表
              <select value={meta.sheet} disabled={busy} onChange={e => onSheet(e.target.value)}>{meta.sheets.map(s => <option key={s} value={s}>{s}</option>)}</select>
            </label>
          )}
          <div className="file-actions">
            <button className="text-button" type="button" disabled={busy} onClick={() => input.current?.click()}>更换文件</button>
            <button className="text-button" type="button" disabled={busy} onClick={onRemoveFile}>移除</button>
          </div>
        </div>
      ) : (
        <button className="dropzone" type="button" disabled={busy} onClick={() => input.current?.click()}>
          <span className="upload-icon"><Upload size={24} /></span>
          <strong>点击选择，或拖拽文件到这里</strong>
          <span>Excel / CSV，单个文件不超过 10 MB</span>
          <span className="choose-file">选择文件<Plus size={14} /></span>
        </button>
      )}
      <div className="upload-card-foot slot-foot">
        <span><FileText size={13} />{info.example}</span>
        <span className="slot-actions">
          <label className="base-radio"><input type="radio" name="base-table" checked={isBase} disabled={busy} onChange={onBase} />设为基准</label>
          {canRemove && <button className="text-button" type="button" disabled={busy} onClick={onRemoveSlot}>删除此表</button>}
        </span>
      </div>
    </div>
  );
}

export function UploadStep({ slots, baseIndex, busy, onFile, onFiles, onSheet, onRemoveFile, onAddSlot, onRemoveSlot, onBase, onNext }) {
  const multi = useRef(null);
  const filled = slots.filter(s => s?.meta).length;
  return (
    <section aria-labelledby="upload-title">
      <div className="panel-heading">
        <div><h2 id="upload-title">先放入需要核对的表格</h2><p>默认两份：订单与收款流水。最多可加到 5 份，例如再加发票明细，统一和基准表比对。</p></div>
        <span className="subtle-label"><Lock size={13} />仅本地读取</span>
      </div>
      <div className={`upload-grid slots-${slots.length}`}>
        {slots.map((slot, i) => (
          <SlotCard key={i} index={i} slot={slot} isBase={i === baseIndex} canRemove={slots.length > 2} busy={busy}
            onFile={f => onFile(i, f)} onSheet={s => onSheet(i, s)} onRemoveFile={() => onRemoveFile(i)} onRemoveSlot={() => onRemoveSlot(i)} onBase={() => onBase(i)} />
        ))}
      </div>
      <div className="slot-tools">
        {slots.length < 5 && <button className="button secondary" type="button" disabled={busy} onClick={onAddSlot}><Plus size={15} />添加第 {slots.length + 1} 份表格</button>}
        <button className="button secondary" type="button" disabled={busy} onClick={() => multi.current?.click()}><Files size={15} />一次选择多份文件</button>
        <input ref={multi} type="file" accept={ACCEPT} multiple hidden aria-label="一次选择多份文件" onChange={e => { const list = [...(e.target.files || [])]; if (list.length) onFiles(list); e.target.value = ''; }} />
        <span className="hint">多选时按文件名自动排序：订单/台账 → 收款/流水 → 发票。</span>
      </div>
      <div className="panel-footer">
        <span><CircleHelp size={14} />支持 .xlsx、.xls、.csv，每张表最多 50,000 行；已放入 {filled} 份</span>
        <button className="button primary" type="button" disabled={busy || filled < 2} onClick={onNext}>下一步：字段映射<ArrowRight size={16} /></button>
      </div>
    </section>
  );
}
