import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Check, CircleAlert, FolderOpen, LoaderCircle, Plus, ShieldCheck, X, ArrowUpRight, Files } from 'lucide-react';
import { Sidebar, Topbar, Footer, ReceiptArt, Toast } from './ui/Shell.jsx';
import { UploadStep } from './ui/UploadStep.jsx';
import { MappingStep, mappingProblems } from './ui/MappingStep.jsx';
import { RulesStep } from './ui/RulesStep.jsx';
import { ResultsStep } from './ui/ResultsStep.jsx';
import { DetailModal, HelpModal } from './ui/Modals.jsx';
import { call } from './workerClient.js';
import { defaultConfig, letter } from './core/engine.js';
import { orderByRole } from './core/mapping.js';
import { createStore, verifyAgainst, templateFromState, applyTemplate, parseTemplateFile, REVIEW_LABEL } from './core/store.js';
import { resultTable, toCsv, reportHtml } from './core/export.js';
import { twoTableSample, threeTableSample } from './core/sample.js';
import { download, today, safeName, XLSX_TYPE } from './ui/util.js';

const store = createStore(typeof localStorage !== 'undefined' ? localStorage : undefined);
const STEPS = ['上传表格', '字段映射', '设置规则', '查看结果'];
let fileSeq = 0;

function Stepper({ step, maxStep, onStep, busy }) {
  return (
    <ol className="steps" aria-label="对账步骤">
      {STEPS.map((label, i) => {
        const state = i === step ? 'current' : i < step || i <= maxStep ? 'done' : '';
        return (
          <li key={label} className={state}>
            <button type="button" disabled={busy || i > maxStep || i === step} onClick={() => onStep(i)} aria-current={i === step ? 'step' : undefined}
              aria-label={`${label}${i === step ? '，当前步骤' : i < step ? '，已完成' : ''}`}>
              <span className="step-number">{i < step ? <Check size={13} /> : i + 1}</span><span>{label}</span>
            </button>
            {i < STEPS.length - 1 && <span className="step-connector" />}
          </li>
        );
      })}
    </ol>
  );
}

export default function App() {
  const [slots, setSlots] = useState([null, null]);
  const [baseSlot, setBaseSlot] = useState(0);
  const [tables, setTables] = useState([]);
  const [config, setConfig] = useState(null);
  const [confidence, setConfidence] = useState(null);
  const [composite, setComposite] = useState(false);
  const [evidence, setEvidence] = useState({ leadingZeros: false, aggregate: [] });
  const [task, setTask] = useState('未命名对账');
  const [run, setRun] = useState(null);
  const [previousRun, setPreviousRun] = useState(null);
  const [reviews, setReviews] = useState(() => store.reviews());
  const [templates, setTemplates] = useState(() => store.templates());
  const [audit, setAudit] = useState([]);
  const [step, setStep] = useState(0);
  const [maxStep, setMaxStep] = useState(0);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [help, setHelp] = useState(false);
  const [detail, setDetail] = useState(null);
  const appliedFor = useRef('');
  const panel = useRef(null);

  const ids = useMemo(() => tables.map(t => t.id), [tables]);
  const demo = tables.length > 0 && tables.every(t => t.demo);
  const reviewOf = useCallback(r => (r?.signature && reviews[r.signature]) || null, [reviews]);
  const closeToast = useCallback(() => setToast(''), []);
  const verification = useMemo(() => (run ? verifyAgainst(previousRun, run, reviewOf) : null), [previousRun, run, reviewOf]);
  const go = useCallback(n => { setStep(n); setMaxStep(m => Math.max(m, n)); requestAnimationFrame(() => panel.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' })); }, []);

  async function work(label, fn) {
    setBusy(label); setError('');
    try { return await fn(); }
    catch (e) { setError(e.message || '本地处理未完成，请刷新后重试。'); return undefined; }
    finally { setBusy(''); }
  }

  function resetDownstream() { setRun(null); setConfig(null); setPreviousRun(null); setMaxStep(0); appliedFor.current = ''; }

  async function parseInto(index, file, sheet) {
    const id = `file-${++fileSeq}`;
    const bytes = await file.arrayBuffer();
    const meta = await call('parse', { id, bytes, name: file.name, sheet }, [bytes]);
    return { meta, file };
  }

  const onFile = (index, file) => work(`正在读取 ${letter(index)} 表…`, async () => {
    const slot = await parseInto(index, file);
    const old = slots[index]?.meta?.id;
    if (old) call('remove', { id: old });
    setSlots(s => s.map((x, i) => i === index ? slot : x));
    resetDownstream();
    setToast(`${letter(index)} 表已读取，共 ${slot.meta.rowCount.toLocaleString('en-US')} 行。`);
  });

  const onFiles = list => work('正在读取多份表格…', async () => {
    const chosen = list.slice(0, 5);
    const order = orderByRole(chosen.map(f => f.name));
    const parsed = [];
    for (const i of order) parsed.push(await parseInto(parsed.length, chosen[i]));
    for (const s of slots) if (s?.meta?.id) call('remove', { id: s.meta.id });
    const next = parsed.length >= 2 ? parsed : [...parsed, null];
    setSlots(next); setBaseSlot(0); resetDownstream();
    setToast(`已读取 ${parsed.length} 份表格${list.length > 5 ? '（只取前 5 份）' : ''}。`);
  });

  const onSheet = (index, sheet) => work(`正在切换 ${letter(index)} 表工作表…`, async () => {
    const slot = await parseInto(index, slots[index].file, sheet);
    call('remove', { id: slots[index].meta.id });
    setSlots(s => s.map((x, i) => i === index ? slot : x));
    resetDownstream();
  });

  function onRemoveFile(index) {
    const id = slots[index]?.meta?.id;
    if (id) call('remove', { id });
    setSlots(s => s.map((x, i) => i === index ? null : x));
    resetDownstream();
  }
  function onRemoveSlot(index) {
    onRemoveFile(index);
    setSlots(s => s.filter((_, i) => i !== index));
    setBaseSlot(b => b === index ? 0 : b > index ? b - 1 : b);
  }

  async function prepareMapping(metas, base) {
    const suggestion = await call('suggest', { ids: metas.map(m => m.id), baseIndex: base });
    const next = { ...defaultConfig(metas.length), baseIndex: base, keys: suggestion.keys, fields: suggestion.fields };
    setTables(metas); setConfidence(suggestion.confidence); setComposite(suggestion.composite);
    return next;
  }

  async function applyEvidence(cfg, metas) {
    // 每组表格只自动套用一次建议；之后用户关掉的选项不会被改回去。
    const signature = metas.map(m => m.id).join('|');
    const found = await call('options', { ids: metas.map(m => m.id), config: { ...cfg, keyRules: { ...cfg.keyRules, leadingZeros: false } } });
    setEvidence(found);
    if (appliedFor.current === signature) return cfg;
    appliedFor.current = signature;
    return { ...cfg, keyRules: { ...cfg.keyRules, leadingZeros: cfg.keyRules.leadingZeros || found.leadingZeros }, aggregate: cfg.aggregate.map((a, t) => a || found.aggregate[t]) };
  }

  const toMapping = () => work('正在识别字段…', async () => {
    const filled = slots.map((s, i) => ({ s, i })).filter(x => x.s?.meta);
    const metas = filled.map(x => x.s.meta);
    const base = Math.max(0, filled.findIndex(x => x.i === baseSlot));
    if (config && tables.length === metas.length && tables.every((t, i) => t.id === metas[i].id) && config.baseIndex === base) { go(1); return; }
    const next = await prepareMapping(metas, base);
    setSlots(filled.map(x => x.s).concat(filled.length < 2 ? [null] : []));
    setBaseSlot(base);
    setConfig(next); setRun(null); setMaxStep(1);
    go(1);
  });

  const toRules = () => work('正在检查规则建议…', async () => {
    setConfig(await applyEvidence(config, tables));
    go(2);
  });

  async function execute(cfg, metas, taskName, { save = true } = {}) {
    const result = await call('run', { ids: metas.map(m => m.id), config: cfg });
    const currentReviews = store.reviews();
    if (save) {
      setPreviousRun(store.runs(taskName)[0] ?? null);
      store.saveRun(taskName, result);
    }
    setAudit(store.audit(taskName));
    setRun(result);
    setReviews(currentReviews);
    go(3);
    setToast('对账完成，可以筛选差异、标记处理状态或导出报告。');
    return result;
  }

  const taskName = () => task.trim() || '未命名对账';
  const onRun = () => work('正在核对各表记录…', () => { const name = taskName(); setTask(name); return execute(config, tables, name); });

  const loadSample = kind => {
    const own = slots.some(s => s?.meta && !s.meta.demo);
    if (own && !window.confirm('载入示例会清除当前工作区里的表格，确定继续吗？')) return undefined;
    return loadSampleNow(kind);
  };
  const loadSampleNow = kind => work('正在准备示例数据…', async () => {
    for (const s of slots) if (s?.meta?.id && !s.meta.demo) call('remove', { id: s.meta.id });
    const metas = await call('sample', { kind });
    setSlots(metas.map(meta => ({ meta, file: null })));
    setBaseSlot(0); appliedFor.current = '';
    const name = kind === 'three' ? '示例 · 十月月结（三表）' : '示例 · 订单对收款';
    setTask(name);
    let cfg = await prepareMapping(metas, 0);
    cfg = await applyEvidence(cfg, metas);
    setConfig(cfg);
    setMaxStep(3);
    await execute(cfg, metas, name);
  });

  function newReconciliation() {
    for (const s of slots) if (s?.meta?.id) call('remove', { id: s.meta.id });
    setSlots([null, null]); setBaseSlot(0); setTables([]); resetDownstream(); setTask('未命名对账'); setStep(0); setError('');
    setToast('已新建对账，原表格已从当前工作区清除。');
  }

  function saveReview(rows, state, note) {
    store.setReviews(rows.map(r => ({ signature: r.signature, label: r.label, state, note: note ?? reviews[r.signature]?.note ?? '' })), { task });
    const next = store.reviews();
    setReviews(next);
    setAudit(store.audit(task));
    setToast(rows.length > 1 ? `已将 ${rows.length} 条差异标为「${REVIEW_LABEL[state]}」。` : '处理结果已保存在本机。');
  }

  const exportXlsx = () => work('正在生成 Excel 报告…', async () => {
    const subset = Object.fromEntries(run.results.filter(r => r.signature && reviews[r.signature]).map(r => [r.signature, reviews[r.signature]]));
    const buffer = await call('export', { ids, run, reviews: subset, meta: { task, config, audit: store.audit(task), demo } });
    download(buffer, `屿杉_对账报告_${safeName(task)}_${today()}.xlsx`, XLSX_TYPE);
    store.log(task, 'export', '导出 Excel 报告'); setAudit(store.audit(task));
    setToast('完整 Excel 报告已生成，请查看浏览器下载。');
  });

  function exportCsv(rows) {
    const list = rows ?? run.results;
    download(toCsv(resultTable(run, list, reviewOf)), `屿杉_${rows ? '核查单' : '差异明细'}_${safeName(task)}_${today()}.csv`, 'text/csv;charset=utf-8');
    store.log(task, 'export', rows ? `导出核查单 ${rows.length} 条` : '导出差异明细 CSV'); setAudit(store.audit(task));
    setToast(rows ? `已导出 ${rows.length} 条差异的核查单。` : '差异明细 CSV 已导出。');
  }

  function openReport() {
    const html = reportHtml(run, { task, reviewOf, verification, config, audit: store.audit(task), demo });
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
    const win = window.open(url, '_blank');
    if (win) win.opener = null;
    else download(html, `屿杉_对账报告_${safeName(task)}_${today()}.html`, 'text/html;charset=utf-8');
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    store.log(task, 'export', '生成对账报告'); setAudit(store.audit(task));
  }

  const acceptPair = pair => work('正在按接受的匹配重新对账…', async () => {
    const cfg = { ...config, acceptedPairs: [...(config.acceptedPairs || []), { table: pair.table, from: pair.from, to: pair.to }] };
    setConfig(cfg);
    store.log(task, 'review', `接受可能匹配：${pair.otherLabel} → ${pair.baseLabel}`);
    await execute(cfg, tables, task, { save: false });
  });

  function saveTemplate(name) {
    try {
      store.saveTemplate(templateFromState({ name, files: tables, config }));
      setTemplates(store.templates());
      store.log(task, 'template', `保存模板「${name}」`);
      setToast(`模板「${name}」已保存在本机。`);
    } catch (e) { setError(e.message); }
  }
  function useTemplate(name) {
    const t = templates.find(x => x.name === name);
    try {
      const { config: next, missing } = applyTemplate(t, tables);
      setConfig(next); appliedFor.current = tables.map(m => m.id).join('|');
      setRun(null); setMaxStep(1); setBaseSlot(next.baseIndex);
      if (!task || task === '未命名对账') setTask(name);
      setToast(missing.length ? `已套用模板，有 ${missing.length} 处列名没找到，请补选：${missing.slice(0, 3).join('、')}` : `已套用模板「${name}」。`);
      setConfidence(null);
    } catch (e) { setError(e.message); }
  }
  async function importTemplates(file) {
    try {
      const list = parseTemplateFile(await file.text());
      for (const t of list) store.saveTemplate(t);
      setTemplates(store.templates());
      setToast(`已导入 ${list.length} 个模板。`);
    } catch (e) { setError(e.message); }
  }

  function downloadSample(kind, index) {
    const { files } = kind === 'three' ? threeTableSample() : twoTableSample();
    const f = files[index];
    const matrix = [f.headers, ...f.rows.map(r => f.headers.map(h => r[h]))];
    download(toCsv(matrix), f.name.replace(/\.xlsx$/, '.csv'), 'text/csv;charset=utf-8');
  }

  function clearLocal() {
    if (!window.confirm('确定清除本机保存的模板、处理状态与对账记录吗？此操作不可撤销。')) return;
    store.clearAll(); setReviews({}); setTemplates([]); setAudit([]); setPreviousRun(null);
    setToast('已清除本机保存的数据。');
  }

  const loadRows = useCallback(requests => call('rows', { ids, requests }), [ids]);
  const problems = config ? mappingProblems(tables, config) : [];
  const totalRows = tables.reduce((s, t) => s + t.rowCount, 0);

  return (
    <div className="app-shell">
      <Sidebar onHelp={() => setHelp(true)} />
      <div className="main-shell">
        <Topbar title={step === 3 ? '对账结果' : '表格对账'} onHelp={() => setHelp(true)} />
        <main>
          <div className="page-heading">
            <div><h1>{step === 3 ? '对账结果' : '表格对账'}</h1><p>{step === 3 ? '核对已完成，请结合源记录确认差异。' : '把繁琐的逐行核对，交给屿杉。'}</p></div>
            <button className="button secondary new-task" type="button" disabled={Boolean(busy)} onClick={newReconciliation}><Plus size={16} />新建对账</button>
          </div>
          {step === 0 && (
            <section className="welcome" aria-label="欢迎">
              <div className="welcome-copy">
                <span className="welcome-kicker"><i className="green-dot" />你的本地多表对账工作台</span>
                <h2>核对几份表，<br className="mobile-break" />看清每处差异。</h2>
                <p>屿杉帮你把 2–5 份表对成一本账：订单、收款流水、发票放在一起比，金额不符、漏记和重复编号一次标出来。</p>
                <ul className="welcome-points">
                  <li>选一张表当基准，其余表逐张比对</li>
                  <li>列名不一样也不怕，字段自动对应，你只要确认</li>
                  <li>疑似同一笔的记录自动配成「可能匹配」，差异可标记已确认或忽略</li>
                  <li>文件不上传，在浏览器里算完，可导出 Excel、CSV 和对账报告</li>
                </ul>
                <div className="welcome-actions">
                  <button className="button primary" type="button" disabled={Boolean(busy)} onClick={() => loadSample('two')}><Files size={16} />用示例数据试试<ArrowRight size={16} /></button>
                  <button className="button secondary" type="button" disabled={Boolean(busy)} onClick={() => loadSample('three')}>三表示例</button>
                </div>
                <span className="demo-caption">无需准备文件，内置两表 500 行、三表 200 行虚构示例</span>
              </div>
              <ReceiptArt />
            </section>
          )}
          <div className="work-panel" ref={panel}>
            <Stepper step={step} maxStep={maxStep} busy={Boolean(busy)} onStep={n => (n === 2 && step === 1 ? (problems.length ? null : toRules()) : go(n))} />
            {busy && <div className="processing" role="status"><LoaderCircle className="spin" size={16} />{busy}<progress aria-hidden="true" /></div>}
            {error && <div className="error-message" role="alert"><CircleAlert size={16} /><span>{error}</span><button className="icon-button" type="button" aria-label="关闭错误提示" onClick={() => setError('')}><X size={14} /></button></div>}
            {step === 0 && <UploadStep slots={slots} baseIndex={baseSlot} busy={Boolean(busy)} onFile={onFile} onFiles={onFiles} onSheet={onSheet} onRemoveFile={onRemoveFile}
              onAddSlot={() => setSlots(s => s.length < 5 ? [...s, null] : s)} onRemoveSlot={onRemoveSlot} onBase={i => { setBaseSlot(i); resetDownstream(); }} onNext={toMapping} />}
            {step === 1 && config && <MappingStep tables={tables} config={config} confidence={confidence} composite={composite} templates={templates.filter(t => t.tableCount === tables.length)}
              problems={problems} onChange={c => { setConfig({ ...c, acceptedPairs: [] }); setRun(null); setMaxStep(1); }} onApplyTemplate={useTemplate} onBack={() => go(0)} onNext={toRules} />}
            {step === 2 && config && <RulesStep tables={tables} config={config} evidence={evidence} task={task} templates={templates} totalRows={totalRows} busy={Boolean(busy)}
              onChange={c => { setConfig(c); setRun(null); setMaxStep(2); }} onTask={setTask} onRun={onRun} onBack={() => go(1)} onSaveTemplate={saveTemplate}
              onDeleteTemplate={n => { store.deleteTemplate(n); setTemplates(store.templates()); }} onExportTemplates={() => download(JSON.stringify({ app: 'chengsun', version: 2, templates }, null, 2), `屿杉_规则模板_${today()}.json`, 'application/json')}
              onImportTemplates={importTemplates} />}
            {step === 3 && run && <ResultsStep run={run} demo={demo} task={task} reviews={reviews} verification={verification} audit={audit} busy={Boolean(busy)}
              onAdjust={() => go(2)} onExportXlsx={exportXlsx} onExportCsv={exportCsv} onReport={openReport} onDetail={setDetail} onBulkReview={(rows, state) => saveReview(rows, state)} onAccept={acceptPair} />}
          </div>
          <div className="bottom-notes">
            <div><span className="bottom-note-icon"><FolderOpen size={18} /></span><p><strong>第一次使用？从示例开始</strong><span>内置金额不符、单边缺失、重复编号、发票拆分等常见情形，完整体验对账流程。</span></p>
              <button className="text-button" type="button" onClick={() => setHelp(true)}>体验示例<ArrowUpRight size={14} /></button></div>
            <div><span className="bottom-note-icon"><ShieldCheck size={18} /></span><p><strong>无需登录，不上传文件</strong><span>原始表格只在当前页面里，刷新即清空；处理状态与模板只存在本机浏览器。</span></p></div>
          </div>
          <Footer />
        </main>
      </div>
      {help && <HelpModal onClose={() => setHelp(false)} onDownloadSample={downloadSample} onClearLocal={clearLocal} onTrySample={() => { setHelp(false); loadSample('three'); }} />}
      {detail && run && <DetailModal run={run} row={detail} review={reviewOf(detail)} loadRows={loadRows} onClose={() => setDetail(null)} onSave={(state, note) => { saveReview([detail], state, note); setDetail(null); }} />}
      <Toast message={toast} onClose={closeToast} />
    </div>
  );
}
