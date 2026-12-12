// 多表对账引擎：2–5 张表，以一张为基准，逐表比对。结构借鉴 Reconcile multi.js 的 reconcileTables。
import { amountInCents, dateInDays, normalizeText, KEY_RULES, TEXT_RULES, editDistance, stableStringify } from './normalize.js';

export const MAX_TABLES = 5;
export const MAX_ROWS = 50000;
export const STATUSES = ['matched', 'mismatch', 'missing', 'duplicate'];
export const CATEGORIES = ['amount', 'field', 'missing', 'duplicate'];
export const COMBINATION_LIMITS = { candidates: 12, components: 4, checks: 20000 };
export const letter = i => String.fromCharCode(65 + i);

export function defaultConfig(tableCount) {
  return {
    baseIndex: 0,
    keys: Array.from({ length: tableCount }, () => []),
    fields: [],
    keyRules: { ...KEY_RULES },
    textRules: { ...TEXT_RULES },
    aggregate: Array.from({ length: tableCount }, () => false),
    combinationMatch: false,
    acceptedPairs: []
  };
}

export class ConfigError extends Error {}

export function validateConfig(files, input) {
  if (!Array.isArray(files) || files.length < 2 || files.length > MAX_TABLES) throw new ConfigError('请放入 2–5 份表格。');
  const config = { ...defaultConfig(files.length), ...input };
  config.keyRules = { ...KEY_RULES, ...input.keyRules };
  config.textRules = { ...TEXT_RULES, ...input.textRules };
  config.aggregate = files.map((_, t) => Boolean(input.aggregate?.[t]));
  config.acceptedPairs = Array.isArray(input.acceptedPairs) ? input.acceptedPairs : [];
  const base = config.baseIndex;
  if (!Number.isInteger(base) || base < 0 || base >= files.length) throw new ConfigError('请选择一张基准表。');
  if (config.keys?.length !== files.length) throw new ConfigError('每张表都需要选择主键列。');
  files.forEach((file, t) => {
    if (!file.rows.length || file.rows.length > MAX_ROWS) throw new ConfigError(`${letter(t)} 表需包含 1–${MAX_ROWS.toLocaleString('en-US')} 行记录。`);
    const keys = config.keys[t];
    if (!keys?.length || keys.length !== config.keys[base].length || keys.some(k => !k)) throw new ConfigError(`请为 ${letter(t)} 表选择主键列，各表主键列数需一致。`);
    if (new Set(keys).size !== keys.length || keys.some(h => !file.headers.includes(h))) throw new ConfigError(`${letter(t)} 表的主键列无效或重复。`);
  });
  const ids = new Set();
  config.fields = (config.fields || []).map(field => {
    if (!field.id || ids.has(field.id) || !['amount', 'date', 'text', 'ignore'].includes(field.type) || field.columns?.length !== files.length) throw new ConfigError('字段规则不完整，请重新映射。');
    ids.add(field.id);
    const cents = amountInCents(field.abs ?? '0');
    const f = { ...field, cents, percent: Number(field.percent ?? 0), days: Number(field.days ?? 0) };
    if (f.type === 'amount' && (cents === null || cents < 0 || !Number.isFinite(f.percent) || f.percent < 0 || f.percent > 100)) throw new ConfigError(`「${f.name}」的金额容差需为非负数，百分比 0–100。`);
    if (f.type === 'date' && (!Number.isInteger(f.days) || f.days < 0 || f.days > 365)) throw new ConfigError(`「${f.name}」的日期容差需为 0–365 的整数天。`);
    if (f.type !== 'ignore') files.forEach((file, t) => {
      if (!file.headers.includes(f.columns[t])) throw new ConfigError(`请为 ${letter(t)} 表选择「${f.name}」对应的列，或将该字段设为不比较。`);
      if (config.keys[t].includes(f.columns[t])) throw new ConfigError(`「${f.name}」与 ${letter(t)} 表主键用了同一列。`);
    });
    return f;
  });
  if (config.acceptedPairs.length > 100) throw new ConfigError('每次最多接受 100 条可能匹配。');
  return config;
}

function parseValue(raw, f, t, config) {
  const value = raw[f.columns[t]];
  if (f.type === 'amount') return amountInCents(value);
  if (f.type === 'date') return dateInDays(value);
  return normalizeText(value, config.textRules);
}

const isBlank = v => v === '' || v === null || v === undefined;

function rowKey(raw, columns, rules) {
  const parts = columns.map(h => normalizeText(raw[h], rules));
  return parts.some(p => !p) ? null : JSON.stringify(parts);
}

// 只保留仍然有效的「接受的可能匹配」：目标编号在基准表里、来源编号在比对表里、且比对表本身没有目标编号。
// 规则或主键变了之后旧的接受记录可能失效，这里丢弃而不是报错，免得用户卡住。
function validPairs(files, config) {
  const base = config.baseIndex;
  const keySets = files.map((file, t) => new Set(file.rows.map(raw => rowKey(raw, config.keys[t], config.keyRules)).filter(Boolean)));
  const used = new Set();
  return config.acceptedPairs.filter(p => {
    const ok = Number.isInteger(p.table) && p.table !== base && p.table >= 0 && p.table < files.length
      && keySets[base].has(p.to) && keySets[p.table].has(p.from) && !keySets[p.table].has(p.to) && !used.has(`${p.table}:${p.to}`) && !used.has(`${p.table}<${p.from}`);
    if (ok) { used.add(`${p.table}:${p.to}`); used.add(`${p.table}<${p.from}`); }
    return ok;
  });
}

function buildTables(files, config, fields, issues, pairs) {
  return files.map((file, t) => {
    const groups = new Map();
    file.rows.forEach((raw, i) => {
      const row = file.rowNumbers?.[i] ?? i + 2;
      let key = rowKey(raw, config.keys[t], config.keyRules);
      if (key === null) { issues.push({ table: t, row, kind: 'empty-key' }); return; }
      const accepted = pairs.find(p => p.table === t && p.from === key);
      if (accepted) key = accepted.to;
      const values = {}, texts = {}, bad = {};
      for (const f of fields) {
        if (f.type === 'text') texts[f.id] = String(raw[f.columns[t]] ?? '').trim();
        const v = parseValue(raw, f, t, config);
        if (v === null && !isBlank(raw[f.columns[t]])) {
          bad[f.id] = true;
          issues.push({ table: t, row, kind: f.type, field: f.name, value: String(raw[f.columns[t]]).slice(0, 40) });
        }
        values[f.id] = v;
      }
      const entry = { key, label: config.keys[t].map(h => String(raw[h] ?? '').trim()).join(' / '), row, index: i, values, texts, bad, accepted: Boolean(accepted) };
      const list = groups.get(key);
      if (list) list.push(entry); else groups.set(key, [entry]);
    });
    return groups;
  });
}

// 百分比容差按两边较大的金额计算，A 对 B 与 B 对 A 结果一致。
const withinAmount = (f, a, b) => a !== null && b !== null && Math.abs(a - b) <= Math.max(f.cents, Math.max(Math.abs(a), Math.abs(b)) * f.percent / 100) + 1e-7;

// 金额组合匹配：基准表单边缺失的一笔，对比对表里 2–4 笔单边记录之和（拆单、分次付款）。
// 只在两表对账时才允许反方向（比对表一笔对基准表多笔），避免多表时把基准编号挪走、影响其他表。
// 候选记录的文本字段需一致、日期需在容差内；有搜索上限，组合唯一才采纳。
function combineAmounts(tables, fields, config) {
  const state = { keys: new Set(), tables: new Map(), checks: 0, bounded: false, ambiguous: 0 };
  if (!config.combinationMatch) return state;
  const amounts = fields.filter(f => f.type === 'amount');
  if (!amounts.length) return state;
  const base = config.baseIndex;
  const sum = rows => Object.fromEntries(amounts.map(f => [f.id, rows.reduce((n, r) => n + (r.values[f.id] ?? NaN), 0)]));
  const within = (a, b) => amounts.every(f => Number.isSafeInteger(a[f.id]) && Number.isSafeInteger(b[f.id]) && withinAmount(f, a[f.id], b[f.id]));
  const texts = fields.filter(f => f.type === 'text');
  const dates = fields.filter(f => f.type === 'date');
  const compatible = (rows, anchor) => texts.every(f => rows.every(r => r.values[f.id] === anchor.values[f.id]))
    && dates.every(f => rows.every(r => r.values[f.id] !== null && anchor.values[f.id] !== null && Math.abs(r.values[f.id] - anchor.values[f.id]) <= f.days));
  for (let t = 0; t < tables.length; t++) {
    if (t === base) continue;
    const directions = tables.length === 2 ? [[base, t], [t, base]] : [[base, t]];
    for (const [side, other] of directions) {
      for (const [key, anchor] of [...tables[side]]) {
        if (!tables[side].has(key) || state.keys.has(key) || anchor.length > 1) continue;
        if (tables[other].has(key)) continue; // 只处理单边缺失的记录
        const target = sum(anchor);
        const candidates = [];
        for (const [ck, rows] of tables[other]) {
          if (++state.checks > COMBINATION_LIMITS.checks) { state.bounded = true; return state; }
          if (tables[side].has(ck) || state.keys.has(ck) || rows.length > 1) continue;
          if (!compatible(rows, anchor[0])) continue;
          if (amounts.some(f => Math.sign(rows[0].values[f.id] ?? 0) !== Math.sign(target[f.id] || 0))) continue;
          candidates.push({ key: ck, rows });
          if (candidates.length > COMBINATION_LIMITS.candidates) break;
        }
        if (candidates.length > COMBINATION_LIMITS.candidates) { state.bounded = true; continue; }
        if (candidates.length < 2) continue;
        const matches = [];
        const search = (index, picked, rows) => {
          if (++state.checks > COMBINATION_LIMITS.checks) { state.bounded = true; return; }
          if (picked.length >= 2 && within(target, sum(rows))) { matches.push(picked); return; }
          if (matches.length > 1 || picked.length >= COMBINATION_LIMITS.components) return;
          for (let i = index; i < candidates.length && matches.length < 2; i++) search(i + 1, [...picked, candidates[i].key], [...rows, ...candidates[i].rows]);
        };
        search(0, [], []);
        if (state.checks > COMBINATION_LIMITS.checks) return state;
        if (matches.length > 1) { state.ambiguous++; continue; }
        if (matches.length !== 1) continue;
        const members = matches[0];
        const rows = members.flatMap(k => tables[other].get(k));
        members.forEach(k => tables[other].delete(k));
        tables[other].set(key, rows.map(r => ({ ...r, combinedFrom: r.key })));
        state.keys.add(key);
        state.tables.set(key, other);
      }
    }
  }
  return state;
}

// 签名只用字段名称、类型与值（不用随机生成的字段 ID），同样的证据换个会话也能认出来。
export function exceptionSignature(row, fields) {
  return stableStringify([row.key, row.status, row.categories, row.diffs.map(d => [d.field, d.type, d.table, d.a, d.b]),
    row.entries.map(e => e ? e.components.map(c => fields.map(f => [f.name, f.type, c.values[f.id] ?? null])) : null)]);
}

export function reconcileTables(files, input) {
  const started = Date.now();
  const config = validateConfig(files, input);
  const base = config.baseIndex;
  const fields = config.fields.filter(f => f.type !== 'ignore');
  const issues = [];
  const pairsUsed = validPairs(files, config);
  const tables = buildTables(files, config, fields, issues, pairsUsed);
  const combinations = combineAmounts(tables, fields, config);
  const allKeys = new Set();
  for (const g of tables) for (const k of g.keys()) allKeys.add(k);
  const results = [];
  for (const key of allKeys) {
    const combined = combinations.keys.has(key);
    const groups = tables.map(g => g.get(key) || []);
    const entries = groups.map((rows, t) => {
      if (!rows.length) return null;
      const viaCombination = combined && combinations.tables.get(key) === t;
      const merge = rows.length > 1 && (config.aggregate[t] || viaCombination);
      const values = { ...rows[0].values }, conflicts = [], bad = { ...rows[0].bad };
      if (merge) for (const f of fields) {
        if (rows.some(r => r.bad[f.id])) bad[f.id] = true;
        if (f.type === 'amount') values[f.id] = rows.some(r => r.values[f.id] === null) ? null : rows.reduce((s, r) => s + r.values[f.id], 0);
        else if (f.type === 'date') {
          const days = rows.map(r => r.values[f.id]);
          if (days.some(d => d === null) ? !days.every(d => d === null) : Math.max(...days) - Math.min(...days) > f.days) conflicts.push(f.name);
        } else if (rows.some(r => r.values[f.id] !== values[f.id])) conflicts.push(f.name);
      }
      return { row: rows[0].row, label: rows[0].label, values, texts: rows[0].texts, bad, components: rows.map(r => ({ row: r.row, index: r.index, values: r.values, key: r.combinedFrom ?? r.key })), merged: merge, combined: viaCombination, conflicts, accepted: rows.some(r => r.accepted) };
    });
    const pairs = [], diffs = [];
    for (let t = 0; t < files.length; t++) {
      if (t === base) continue;
      const a = entries[base], b = entries[t];
      let status;
      const changes = [];
      let tolerant = false;
      const dup = [base, t].some(n => groups[n].length > 1 && (!entries[n].merged || entries[n].conflicts.length));
      if (dup) status = 'duplicate';
      else if (!a && !b) status = 'absent';
      else if (!a) status = 'only-other';
      else if (!b) status = 'only-base';
      else {
        for (const f of fields) {
          const av = a.values[f.id], bv = b.values[f.id];
          let within, delta = null;
          if (f.type === 'amount') {
            within = a.bad[f.id] || b.bad[f.id] ? false : av === null && bv === null ? true : withinAmount(f, av, bv);
            delta = av !== null && bv !== null ? av - bv : null;
          } else if (f.type === 'date') {
            within = a.bad[f.id] || b.bad[f.id] ? false : av === null && bv === null ? true : av !== null && bv !== null && Math.abs(av - bv) <= f.days;
            delta = av !== null && bv !== null ? av - bv : null;
          } else within = av === bv;
          if (!within) changes.push({ fieldId: f.id, field: f.name, type: f.type, table: t, a: f.type === 'text' ? a.texts[f.id] : av, b: f.type === 'text' ? b.texts[f.id] : bv, delta });
          else if (av !== bv) tolerant = true;
        }
        status = changes.length ? 'mismatch' : 'matched';
      }
      pairs.push({ table: t, status, tolerant });
      diffs.push(...changes);
    }
    const statuses = pairs.map(p => p.status);
    const missingTables = entries.map((e, t) => e ? null : t).filter(t => t !== null);
    const categories = [];
    if (diffs.some(d => d.type === 'amount')) categories.push('amount');
    if (diffs.some(d => d.type !== 'amount')) categories.push('field');
    if (statuses.some(s => s === 'only-base' || s === 'only-other')) categories.push('missing');
    if (statuses.includes('duplicate')) categories.push('duplicate');
    const status = categories.includes('duplicate') ? 'duplicate' : diffs.length ? 'mismatch' : categories.includes('missing') ? 'missing' : 'matched';
    const first = entries[base] || entries.find(Boolean);
    const pass = combined ? 'combination' : entries.some(e => e?.accepted) ? 'accepted' : entries.some(e => e?.merged) ? 'aggregated' : pairs.some(p => p.tolerant) ? 'tolerance' : 'exact';
    const result = { id: results.length, key, label: first.label, status, categories, entries, pairs, diffs, missingTables, counts: groups.map(g => g.length), pass };
    result.signature = status === 'matched' ? null : exceptionSignature(result, fields);
    results.push(result);
  }
  // 异常优先，再按编号排序，结果稳定可复现。
  const order = { duplicate: 0, mismatch: 1, missing: 2, matched: 3 };
  results.sort((x, y) => order[x.status] - order[y.status] || (x.label < y.label ? -1 : x.label > y.label ? 1 : 0));
  results.forEach((r, i) => { r.id = i; });
  const summary = Object.fromEntries(STATUSES.map(s => [s, 0]));
  const categoryCount = Object.fromEntries(CATEGORIES.map(c => [c, 0]));
  for (const r of results) { summary[r.status]++; for (const c of r.categories) categoryCount[c]++; }
  const amountField = fields.find(f => f.type === 'amount');
  const run = {
    version: 2,
    results, summary, categoryCount,
    exceptionCount: results.length - summary.matched,
    inputRows: files.map(f => f.rows.length),
    tableNames: files.map(f => f.name),
    baseIndex: base,
    fields: fields.map(({ id, name, type, columns, abs, percent, days }) => ({ id, name, type, columns, abs, percent, days })),
    keys: config.keys,
    issues: issues.slice(0, 200), issueCount: issues.length, emptyKeyRows: issues.filter(i => i.kind === 'empty-key').length,
    acceptedPairs: { used: pairsUsed.length, dropped: config.acceptedPairs.length - pairsUsed.length },
    combination: { used: config.combinationMatch, matched: combinations.keys.size, checks: Math.min(combinations.checks, COMBINATION_LIMITS.checks), bounded: combinations.bounded, ambiguous: combinations.ambiguous },
  };
  run.statements = statements(run, amountField);
  run.suggestions = nearMisses(run, fields);
  run.ms = Date.now() - started;
  return run;
}

// 余额调节表：基准合计 − 仅基准有 + 仅比对表有 = 调整后基准；与比对表合计之差为未解释差额。
export function statements(run, amount) {
  if (!amount) return [];
  const base = run.baseIndex;
  const total = (rows, t) => rows.reduce((s, r) => s + (r.entries[t]?.components.reduce((v, c) => v + (c.values[amount.id] ?? 0), 0) || 0), 0);
  return run.tableNames.flatMap((name, t) => {
    if (t === base) return [];
    const onlyBase = run.results.filter(r => r.entries[base] && !r.entries[t]);
    const onlyOther = run.results.filter(r => !r.entries[base] && r.entries[t]);
    const baseTotal = total(run.results, base), otherTotal = total(run.results, t);
    const baseOnly = total(onlyBase, base), otherOnly = total(onlyOther, t);
    const adjusted = baseTotal - baseOnly + otherOnly;
    return [{ table: t, name, field: amount.name, baseTotal, otherTotal, baseOnly, otherOnly, adjusted, residual: adjusted - otherTotal, balances: adjusted === otherTotal, onlyBaseCount: onlyBase.length, onlyOtherCount: onlyOther.length }];
  });
}

// 可能匹配：单边记录之间，编号相差 ≤2 个字符，或金额、日期都在容差内。只给建议，需人工接受。
export function nearMisses(run, fields) {
  const out = [], base = run.baseIndex;
  const amount = fields.find(f => f.type === 'amount'), date = fields.find(f => f.type === 'date');
  if (!amount) return { pairs: out, bounded: false }; // 没有金额字段时，只凭编号相近太容易误配，不给建议
  let checks = 0;
  for (let t = 0; t < run.tableNames.length; t++) {
    if (t === base) continue;
    const left = run.results.filter(r => r.entries[base] && !r.entries[t] && r.counts[base] === 1);
    const right = run.results.filter(r => !r.entries[base] && r.entries[t] && r.counts[t] === 1);
    const used = new Set(), usedBase = new Set();
    for (const a of left) for (const b of right) {
      if (++checks > 20000 || out.length >= 100) return { pairs: out, bounded: true };
      if (used.has(b.key) || usedBase.has(a.key)) continue;
      const av = a.entries[base].values, bv = b.entries[t].values;
      const sameAmount = amount && withinAmount(amount, av[amount.id], bv[amount.id]);
      const sameDate = !date || (av[date.id] !== null && bv[date.id] !== null && Math.abs(av[date.id] - bv[date.id]) <= date.days);
      const distance = a.label.length <= 64 && b.label.length <= 64 ? editDistance(a.key, b.key) : 3;
      if ((distance <= 2 && sameAmount) || (date && sameAmount && sameDate && av[amount.id] !== 0)) {
        out.push({ table: t, from: b.key, to: a.key, baseLabel: a.label, otherLabel: b.label, reason: distance <= 2 ? `编号相差 ${distance} 个字符` : '金额与日期均在容差内' });
        used.add(b.key); usedBase.add(a.key);
      }
    }
  }
  return { pairs: out, bounded: false };
}

export const STATUS_LABEL = { matched: '完全匹配', mismatch: '有差异', missing: '单边缺失', duplicate: '重复编号' };
export const CATEGORY_LABEL = { amount: '金额不符', field: '字段不一致', missing: '单边缺失', duplicate: '重复编号' };

// 一句话结论，替代 Reconcile 里由 Rovo 做的「解释这次对账」。
export function conclusion(run) {
  const n = run.tableNames.length;
  const c = run.categoryCount;
  const head = `${n} 份表格共 ${run.results.length.toLocaleString('en-US')} 个编号，完全匹配 ${run.summary.matched.toLocaleString('en-US')} 个`;
  if (!run.exceptionCount) return `${head}，没有发现差异。`;
  const parts = [c.amount && `金额不符 ${c.amount}`, c.field && `字段不一致 ${c.field}`, c.missing && `单边缺失 ${c.missing}`, c.duplicate && `重复编号 ${c.duplicate}`].filter(Boolean);
  const residual = run.statements.filter(s => !s.balances).map(s => `${letter(run.baseIndex)} 与 ${letter(s.table)} 扣除单边记录后仍差 ${(s.residual / 100).toFixed(2)} 元`);
  const balanced = run.statements.filter(s => s.balances).map(s => `${letter(run.baseIndex)} 与 ${letter(s.table)} 扣除单边记录后金额平衡`);
  return `${head}；${parts.join('、')}（同一编号可能同时属于多类）。${[...residual, ...balanced].join('；')}${residual.length || balanced.length ? '。' : ''}`;
}
