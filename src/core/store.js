// 本地存储：差异处理状态、规则模板、对账记录、处理日志。只存在本机浏览器 localStorage，不存原始表格。
// 对应 Reconcile 里放在 Forge KVS 的 reviews / templates / runs / audit，这里换成本地等价物。
import { letter } from './engine.js';

const PREFIX = 'chengsun.v2.';
export const LIMITS = { templates: 20, runs: 20, audit: 300, auditTotal: 2000, reviews: 5000, runExceptions: 2000 };
export const REVIEW_LABEL = { pending: '待处理', confirmed: '已确认', ignored: '已忽略' };

export function createStore(storage = globalThis.localStorage) {
  const memory = new Map();
  const backend = storage ?? { getItem: k => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, String(v)), removeItem: k => memory.delete(k) };
  const read = (name, fallback) => {
    try { const v = JSON.parse(backend.getItem(PREFIX + name)); return v ?? fallback; } catch { return fallback; }
  };
  const write = (name, value) => {
    try { backend.setItem(PREFIX + name, JSON.stringify(value)); return true; }
    catch { return false; } // 配额满或隐私模式：静默失败，页面照常可用
  };

  const api = {
    // —— 差异处理 ——（以证据签名为键：金额、行数或规则一变，旧标记自动失效，与 Reconcile 一致）
    reviews() { return read('reviews', {}); },
    review(signature) { return signature ? api.reviews()[signature] ?? null : null; },
    setReview(signature, change, meta = {}) {
      if (!signature) return null;
      return api.setReviews([{ signature, label: meta.label, ...change }], meta)[0];
    },
    // 批量写入：一次读写存储，处理记录只记一条汇总。
    setReviews(items, meta = {}) {
      const all = api.reviews();
      const now = new Date().toISOString();
      const records = items.filter(i => i.signature).map(({ signature, state, note, label }) => {
        const record = { state: REVIEW_LABEL[state] ? state : 'pending', note: String(note ?? '').slice(0, 500), at: now, key: label ?? all[signature]?.key ?? '' };
        if (record.state === 'pending' && !record.note) delete all[signature]; else all[signature] = record;
        return record;
      });
      const entries = Object.entries(all);
      if (entries.length > LIMITS.reviews) entries.sort((a, b) => a[1].at < b[1].at ? -1 : 1).slice(0, entries.length - LIMITS.reviews).forEach(([k]) => delete all[k]);
      write('reviews', all);
      if (meta.task && records.length) {
        const first = records[0];
        const detail = records.length === 1
          ? `${first.key} → ${REVIEW_LABEL[first.state]}${first.note ? `：${first.note}` : ''}`
          : `${records.length} 条差异 → ${REVIEW_LABEL[first.state]}（${records.slice(0, 5).map(r => r.key).join('、')}${records.length > 5 ? ' 等' : ''}）`;
        api.log(meta.task, 'review', detail);
      }
      return records;
    },

    // —— 规则模板 ——
    templates() {
      const list = read('templates', []);
      return (Array.isArray(list) ? list : []).flatMap(t => { try { return [sanitizeTemplate(t)]; } catch { return []; } });
    },
    saveTemplate(template) {
      const name = String(template.name ?? '').trim().slice(0, 40);
      if (!name) throw new Error('请给模板起个名字。');
      const list = api.templates().filter(t => t.name !== name);
      if (list.length >= LIMITS.templates) throw new Error(`最多保存 ${LIMITS.templates} 个模板，请先删除不用的。`);
      const record = { ...sanitizeTemplate({ ...template, name }), savedAt: new Date().toISOString(), version: 2 };
      list.unshift(record);
      write('templates', list);
      return record;
    },
    deleteTemplate(name) { write('templates', api.templates().filter(t => t.name !== name)); },

    // —— 对账记录 ——（只存摘要和异常编号，用于下次复核「哪些已修复」）
    runs(task) { return read('runs', []).filter(r => !task || r.task === task); },
    saveRun(task, run) {
      const record = {
        id: `R${Date.now().toString(36).toUpperCase()}`, task, at: new Date().toISOString(),
        tableNames: run.tableNames, inputRows: run.inputRows, summary: run.summary, categoryCount: run.categoryCount,
        exceptions: run.results.filter(r => r.status !== 'matched').slice(0, LIMITS.runExceptions).map(r => ({ key: r.key, label: r.label, status: r.status, categories: r.categories }))
      };
      const all = read('runs', []);
      all.unshift(record);
      const kept = [], perTask = new Map();
      for (const r of all) { const n = perTask.get(r.task) ?? 0; if (n < LIMITS.runs) { kept.push(r); perTask.set(r.task, n + 1); } }
      if (!write('runs', kept)) write('runs', kept.slice(0, 5));
      api.log(task, 'run', `对账 ${run.tableNames.map((n, i) => `${letter(i)}:${n}`).join('，')}；异常 ${run.exceptionCount}`);
      return record;
    },

    // —— 处理日志 ——
    audit(task) { return read('audit', []).filter(e => !task || e.task === task); },
    log(task, event, detail) {
      const all = read('audit', []);
      all.unshift({ task, event, detail: String(detail ?? '').slice(0, 300), at: new Date().toISOString() });
      // 每个对账任务各留最近 300 条，总量 2000 条，避免一个任务挤掉其他任务的记录。
      const kept = [], perTask = new Map();
      for (const e of all) { const n = perTask.get(e.task) ?? 0; if (n < LIMITS.audit && kept.length < LIMITS.auditTotal) { kept.push(e); perTask.set(e.task, n + 1); } }
      if (!write('audit', kept)) write('audit', kept.slice(0, 50));
    },

    clearAll() { for (const n of ['reviews', 'templates', 'runs', 'audit']) backend.removeItem(PREFIX + n); }
  };
  return api;
}

// 复核：与同一对账任务的上一次记录比较。对应 Reconcile 的「改正后重跑，验证任务可关闭」。
export function verifyAgainst(previous, run, reviewOf) {
  if (!previous) return null;
  const current = new Map(run.results.map(r => [r.key, r]));
  const fixed = previous.exceptions.filter(e => current.get(e.key)?.status === 'matched');
  const still = previous.exceptions.filter(e => { const r = current.get(e.key); return r && r.status !== 'matched'; });
  const gone = previous.exceptions.filter(e => !current.has(e.key));
  const before = new Set(previous.exceptions.map(e => e.key));
  const fresh = run.results.filter(r => r.status !== 'matched' && !before.has(r.key));
  const open = run.results.filter(r => r.status !== 'matched' && !['confirmed', 'ignored'].includes(reviewOf(r)?.state));
  return { previousId: previous.id, previousAt: previous.at, fixed, still, gone, fresh, open: open.length, readyToClose: open.length === 0 };
}

// 模板：记录各表列名与规则；载入时按列名套用，找不到的列留空，提示用户补选。
export function templateFromState({ name, files, config }) {
  return {
    name, tableCount: files.length, tableNames: files.map(f => f.name), headers: files.map(f => f.headers),
    baseIndex: config.baseIndex, keys: config.keys, fields: config.fields.map(({ id, name: n, type, columns, abs, percent, days }) => ({ id, name: n, type, columns, abs, percent, days })),
    keyRules: config.keyRules, textRules: config.textRules, aggregate: config.aggregate, combinationMatch: config.combinationMatch
  };
}

export function applyTemplate(template, files) {
  if (!template || !Array.isArray(template.keys) || !Array.isArray(template.fields)) throw new Error('模板格式不正确。');
  if (template.tableCount !== files.length) throw new Error(`模板对应 ${template.tableCount} 张表，当前放入了 ${files.length} 张。`);
  const missing = [];
  const pick = (t, column, label) => {
    if (!column) return '';
    if (files[t].headers.includes(column)) return column;
    missing.push(`${letter(t)} 表「${label}」(${column})`);
    return '';
  };
  const config = {
    baseIndex: Number.isInteger(template.baseIndex) && template.baseIndex < files.length ? template.baseIndex : 0,
    keys: files.map((_, t) => (template.keys[t] || []).map(c => pick(t, c, '主键'))),
    fields: template.fields.map(f => ({ ...f, columns: files.map((_, t) => f.type === 'ignore' ? (f.columns[t] || '') : pick(t, f.columns[t], f.name)) })),
    keyRules: { ...template.keyRules }, textRules: { ...template.textRules },
    aggregate: files.map((_, t) => Boolean(template.aggregate?.[t])), combinationMatch: Boolean(template.combinationMatch), acceptedPairs: []
  };
  return { config, missing };
}

const str = (v, max = 100) => (typeof v === 'string' || typeof v === 'number' ? String(v).slice(0, max) : '');
const bools = obj => Object.fromEntries(Object.entries(obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : {})
  .filter(([k]) => ['trim', 'caseFold', 'fullWidth', 'ignorePunctuation', 'leadingZeros', 'collapseSpace'].includes(k)).map(([k, v]) => [k, Boolean(v)]));

// 模板来自本机存储或用户导入的文件，逐项检查类型后重建，避免格式不对的模板让页面出错。
export function sanitizeTemplate(t) {
  if (!t || typeof t !== 'object') throw new Error('模板格式不正确。');
  const name = str(t.name, 40).trim();
  const tableCount = Number(t.tableCount);
  if (!name || !Number.isInteger(tableCount) || tableCount < 2 || tableCount > 5) throw new Error('模板文件缺少名称或表格数量。');
  if (!Array.isArray(t.keys) || t.keys.length !== tableCount || !t.keys.every(k => Array.isArray(k) && k.length >= 1 && k.length <= 3)) throw new Error('模板文件缺少主键。');
  if (!Array.isArray(t.fields) || t.fields.length > 50) throw new Error('模板文件缺少字段。');
  const ids = new Set();
  const fields = t.fields.map((f, i) => {
    if (!f || typeof f !== 'object' || !['amount', 'date', 'text', 'ignore'].includes(f.type) || !Array.isArray(f.columns)) throw new Error('模板里的字段格式不正确。');
    let id = str(f.id, 40) || `t${i}`;
    if (ids.has(id)) id = `${id}-${i}`;
    ids.add(id);
    return { id, name: str(f.name, 20) || `字段 ${i + 1}`, type: f.type, columns: Array.from({ length: tableCount }, (_, c) => str(f.columns[c], 200)),
      abs: str(f.abs ?? '0.01', 20) || '0', percent: Number(f.percent) || 0, days: Number.isInteger(Number(f.days)) ? Number(f.days) : 1 };
  });
  return {
    name, tableCount,
    tableNames: Array.isArray(t.tableNames) ? t.tableNames.slice(0, 5).map(n => str(n, 200)) : [],
    baseIndex: Number.isInteger(t.baseIndex) && t.baseIndex >= 0 && t.baseIndex < tableCount ? t.baseIndex : 0,
    keys: t.keys.map(k => k.map(c => str(c, 200))), fields,
    keyRules: bools(t.keyRules), textRules: bools(t.textRules),
    aggregate: Array.from({ length: tableCount }, (_, i) => Boolean(Array.isArray(t.aggregate) && t.aggregate[i])),
    combinationMatch: Boolean(t.combinationMatch),
    savedAt: typeof t.savedAt === 'string' && !Number.isNaN(Date.parse(t.savedAt)) ? t.savedAt : new Date().toISOString()
  };
}

export function parseTemplateFile(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('模板文件不是有效的 JSON。'); }
  const list = Array.isArray(data) ? data : Array.isArray(data?.templates) ? data.templates : [data];
  if (!list.length || list.length > 20) throw new Error('模板文件里没有可导入的模板。');
  return list.map(sanitizeTemplate);
}