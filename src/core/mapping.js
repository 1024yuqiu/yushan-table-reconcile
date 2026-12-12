// 字段自动映射：同义词（中英文列名）+ 列名相似度 + 样本类型，给出高/中/低把握。
// 借鉴 Reconcile multi.js 的 mappingSuggestions / suggestOptions，改为中文场景的同义词与规则。
import { amountInCents, dateInDays, editDistance, normalizeText, KEY_RULES } from './normalize.js';

// 顺序即优先级：先认金额、日期，再认编号，避免「订单金额」被当成订单号。
export const SYNONYMS = [
  { kind: 'amount', words: ['金额', '实收', '实付', '应收', '应付', '价税合计', '合计', '收款额', '付款额', '总价', 'amount', 'amt', 'total', 'paid', 'price', 'sum'] },
  { kind: 'date', words: ['日期', '时间', '下单日', '收款日', '入账日', '开票日', 'date', 'time', 'day'] },
  { kind: 'key', words: ['订单号', '订单编号', '单号', '单据号', '编号', '流水号', '交易号', '发票号', '凭证号', '业务号', '订单', 'orderid', 'orderno', 'order', 'reference', 'ref', 'invoiceno', 'invoiceid', 'invoice', 'id', 'no'] },
  { kind: 'customer', words: ['客户', '付款方', '购方', '买方', '收款方', '户名', '对方', 'customer', 'client', 'payer', 'buyer'] },
  { kind: 'channel', words: ['渠道', '方式', '账户', 'channel', 'method', 'account'] },
  { kind: 'memo', words: ['备注', '摘要', '说明', '用途', 'memo', 'note', 'remark', 'description'] }
];
export const KIND_LABEL = { amount: '金额', date: '日期', key: '编号', customer: '客户', channel: '渠道', memo: '备注' };

export const columnName = header => normalizeText(header, { trim: true, caseFold: true, fullWidth: true }).replace(/[\s_\-()（）:：·./]/g, '');

export function semantic(header) {
  const name = columnName(header);
  if (!name) return null;
  for (const group of SYNONYMS) {
    // 英文短词只做整词匹配，避免 "no" 命中 "note"。
    if (group.words.some(w => (/^[a-z]+$/.test(w) && w.length <= 3)
      ? name === w || (name.endsWith(w) && /[^a-z]/.test(name[name.length - w.length - 1] ?? ''))
      : name.includes(w))) return group.kind;
  }
  return null;
}

const samples = (file, header, n = 50) => {
  const out = [];
  for (const row of file.rows) {
    const v = row[header];
    if (v !== '' && v !== null && v !== undefined) out.push(v);
    if (out.length >= n) break;
  }
  return out;
};

export function sampleType(values) {
  if (!values.length) return 'text';
  const ratio = test => values.filter(test).length / values.length;
  // 日期优先，但纯数字（如 5 位编号 10001）不当日期：需带分隔符、年月日或 8 位 YYYYMMDD。
  if (ratio(v => typeof v === 'string' && /[-/.年月]|^\d{8}$/.test(v.trim()) && dateInDays(v) !== null) >= 0.8) return 'date';
  if (ratio(v => amountInCents(v) !== null) >= 0.8) return 'amount';
  return 'text';
}

function uniqueness(file, columns) {
  const seen = new Set();
  let filled = 0;
  for (const row of file.rows) {
    const parts = columns.map(c => normalizeText(row[c], KEY_RULES));
    if (parts.some(p => !p)) continue;
    filled++;
    seen.add(JSON.stringify(parts));
  }
  return filled ? seen.size / file.rows.length : 0;
}

// 主键识别：列名像编号 + 值几乎唯一。单列都不够唯一时，尝试两列复合主键。
export function suggestKeys(file) {
  const scored = file.headers.map((h, i) => {
    const kind = semantic(h);
    const values = samples(file, h);
    const type = sampleType(values);
    const unique = uniqueness(file, [h]);
    const score = (kind === 'key' ? 60 : 0) + unique * 40 - (type === 'amount' && kind !== 'key' ? 30 : 0) - (type === 'date' ? 40 : 0) - i * 0.5;
    return { header: h, kind, unique, score };
  }).sort((a, b) => b.score - a.score);
  const best = scored[0];
  if (!best) return { keys: [], composite: false };
  if (best.unique >= 0.9 || file.headers.length < 2) return { keys: [best.header], composite: false, unique: best.unique };
  // 复合主键：最佳编号列 + 另一非金额、非日期列，组合后完全唯一。
  for (const other of scored.slice(1, 8)) {
    const type = sampleType(samples(file, other.header));
    const otherKind = semantic(other.header);
    if (otherKind === 'amount' || otherKind === 'date' || type === 'date') continue;
    if (uniqueness(file, [best.header, other.header]) === 1) return { keys: [best.header, other.header], composite: true, unique: 1 };
  }
  return { keys: [best.header], composite: false, unique: best.unique };
}

function matchColumn(header, type, file, exclude = []) {
  const a = columnName(header), kind = semantic(header);
  const candidates = file.headers.filter(h => !exclude.includes(h)).map(source => {
    const b = columnName(source);
    const nameScore = a === b ? 80 : kind && kind === semantic(source) ? 65 : editDistance(a, b) <= 1 ? 55 : (a.length > 1 && b.length > 1 && (a.includes(b) || b.includes(a))) ? 45 : 0;
    const t = sampleType(samples(file, source));
    const typeOk = type === 'text' ? t === 'text' : t === type || (type === 'date' && semantic(source) === 'date');
    return { source, score: nameScore + (typeOk ? 20 : 0) };
  }).sort((x, y) => y.score - x.score);
  const best = candidates[0];
  if (!best || best.score < 45) return { source: '', confidence: 'low', score: best?.score ?? 0 };
  const ambiguous = candidates[1] && best.score - candidates[1].score < 10;
  const confidence = ambiguous || best.score < 60 ? 'low' : best.score >= 85 ? 'high' : 'medium';
  return { source: confidence === 'low' ? '' : best.source, guess: best.source, confidence, score: best.score, ambiguous: Boolean(ambiguous) };
}

let fieldSeq = 0;
export const newFieldId = () => `f${Date.now().toString(36)}${(fieldSeq++).toString(36)}`;

export function defaultField(name, type, columns) {
  return { id: newFieldId(), name, type, columns, abs: '0.01', percent: 0, days: 1 };
}

// 生成完整的映射建议：每表主键 + 字段列表（每个字段每表一列）+ 每格把握度。
export function suggestMapping(files, baseIndex = 0) {
  const base = files[baseIndex];
  const keyInfo = suggestKeys(base);
  const keys = files.map((file, t) => {
    if (t === baseIndex) return keyInfo.keys;
    const used = [];
    return keyInfo.keys.map(k => {
      const own = suggestKeys(file).keys;
      const m = matchColumn(k, 'text', file, used);
      const pick = m.source || (keyInfo.keys.length === 1 && own[0]) || '';
      used.push(pick);
      return pick;
    });
  });
  const confidence = { keys: files.map((file, t) => t === baseIndex ? keyInfo.keys.map(() => 'base') : keys[t].map(k => k ? (semantic(k) === 'key' ? 'high' : 'medium') : 'low')), fields: {} };
  const fields = [];
  for (const header of base.headers) {
    if (keyInfo.keys.includes(header)) continue;
    const kind = semantic(header);
    const sType = sampleType(samples(base, header));
    const type = kind === 'amount' ? 'amount' : kind === 'date' ? 'date' : sType === 'date' ? 'date' : sType === 'amount' && kind !== 'key' ? 'amount' : 'text';
    if (fields.some(f => f.type === type && (type === 'amount' || type === 'date'))) continue; // 金额、日期各取第一列，其余可手动添加
    const matches = files.map((file, t) => t === baseIndex ? { source: header, confidence: 'base' } : matchColumn(header, type, file, keys[t]));
    const others = matches.filter((_, t) => t !== baseIndex);
    // 文本字段只在各表都高把握时自动加入，免得把无关列拿来比。
    if (type === 'text' && !others.every(m => m.confidence === 'high')) continue;
    if (others.every(m => !m.source) && type !== 'amount') continue;
    const field = defaultField(type === 'amount' ? '金额' : type === 'date' ? '日期' : String(header), type, matches.map(m => m.source));
    fields.push(field);
    confidence.fields[field.id] = matches.map(m => m.confidence);
  }
  fields.sort((a, b) => ['amount', 'date', 'text'].indexOf(a.type) - ['amount', 'date', 'text'].indexOf(b.type));
  return { keys, fields, confidence, composite: keyInfo.composite };
}

function keyGroups(file, keyColumns, rules) {
  const groups = new Map();
  for (const row of file.rows) {
    const parts = keyColumns.map(h => normalizeText(row[h], rules));
    if (parts.some(p => !p)) continue;
    const key = JSON.stringify(parts);
    const list = groups.get(key);
    if (list) list.push(row); else groups.set(key, [row]);
  }
  return groups;
}

// 选项建议：①忽略前导零——仅当能严格增加跨表配对数、且不在同表内合并不同编号时才建议；
// ②同号多行合并——每组多行金额合计都与另一表的单行一致、其他字段一致时才建议。
export function suggestOptions(files, config) {
  const out = { leadingZeros: false, aggregate: files.map(() => false) };
  const base = config.baseIndex ?? 0;
  if (files.some((f, t) => !config.keys[t]?.length || config.keys[t].some(h => !f.headers.includes(h)))) return out;
  const rules = { ...KEY_RULES, ...config.keyRules };
  const overlap = groups => groups.map(g => { let n = 0; for (const k of groups[base].keys()) if (g.has(k)) n++; return n; });
  let groups = files.map((f, t) => keyGroups(f, config.keys[t], { ...rules, leadingZeros: false }));
  if (!rules.leadingZeros) {
    const stripped = files.map((f, t) => keyGroups(f, config.keys[t], { ...rules, leadingZeros: true }));
    const before = overlap(groups), after = overlap(stripped);
    if (stripped.every((g, t) => g.size === groups[t].size) && after.every((n, t) => n >= before[t]) && after.some((n, t) => n > before[t])) {
      out.leadingZeros = true;
      groups = stripped;
    }
  } else groups = files.map((f, t) => keyGroups(f, config.keys[t], rules));
  const amounts = config.fields.filter(f => f.type === 'amount');
  const others = config.fields.filter(f => f.type === 'date' || f.type === 'text');
  if (!amounts.length || config.fields.some(f => f.type !== 'ignore' && files.some((file, t) => !file.headers.includes(f.columns[t])))) return out;
  groups.forEach((group, t) => {
    const repeated = [...group].filter(([, rows]) => rows.length > 1);
    if (!repeated.length) return;
    out.aggregate[t] = repeated.every(([key, rows]) => {
      const consistent = others.every(f => rows.every(r => normalizeText(r[f.columns[t]]) === normalizeText(rows[0][f.columns[t]])));
      if (!consistent) return false;
      const peers = (t === base ? groups.map((_, i) => i).filter(i => i !== base) : [base]).filter(i => groups[i].get(key)?.length === 1);
      return peers.length > 0 && peers.every(i => amounts.every(f => {
        const cents = rows.map(r => amountInCents(r[f.columns[t]]));
        return cents.every(Number.isSafeInteger) && cents.reduce((s, n) => s + n, 0) === amountInCents(groups[i].get(key)[0][f.columns[i]]);
      }));
    });
  });
  return out;
}

// 依据文件名排出常见顺序：订单/台账 → 收款/银行 → 发票。只有每个文件都能认出且不重复时才排序。
const ROLES = [
  { role: 'order', test: /订单|台账|ledger|order|销售/i },
  { role: 'payment', test: /收款|流水|银行|bank|statement|payment|到账/i },
  { role: 'invoice', test: /发票|invoice|开票/i }
];
export function roleOf(name) {
  const base = String(name ?? '').replace(/\.[^.]+$/, '');
  const hits = ROLES.filter(r => r.test.test(base));
  return hits.length === 1 ? hits[0].role : null;
}
export const ROLE_LABEL = { order: '平台订单', payment: '收款流水', invoice: '发票明细' };
export function orderByRole(names) {
  const roles = names.map(roleOf);
  if (roles.some(r => !r) || new Set(roles).size !== roles.length) return names.map((_, i) => i);
  const order = ROLES.map(r => r.role);
  return names.map((_, i) => i).sort((a, b) => order.indexOf(roles[a]) - order.indexOf(roles[b]));
}
