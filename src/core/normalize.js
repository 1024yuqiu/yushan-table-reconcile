// 值归一与解析：金额按整数分、日期按天，避免浮点误差。思路借鉴 Reconcile 的 reconcile.js。

export const KEY_RULES = { trim: true, caseFold: true, fullWidth: true, ignorePunctuation: false, leadingZeros: false };
export const TEXT_RULES = { trim: true, caseFold: true, fullWidth: true, collapseSpace: true };

export function toHalfWidth(text) {
  return text.replace(/[\uFF01-\uFF5E]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).replace(/\u3000/g, ' ');
}

export function normalizeText(value, rules = TEXT_RULES) {
  let text = value instanceof Date ? value.toISOString().slice(0, 10) : String(value ?? '');
  if (rules.fullWidth) text = toHalfWidth(text);
  if (rules.collapseSpace) text = text.replace(/\s+/g, ' ');
  if (rules.trim) text = text.trim();
  if (rules.caseFold) text = text.toLowerCase();
  if (rules.ignorePunctuation) text = text.replace(/[\p{P}\p{S}\s]/gu, '');
  if (rules.leadingZeros) text = text.replace(/^0+(?=\d)/, '');
  return text;
}

// 返回整数分；无法识别返回 null。支持千分位、¥/￥/$、元、括号负数、全角数字。
export function amountInCents(value) {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null;
    const cents = Math.round(Number((value * 100).toFixed(6)));
    return Number.isSafeInteger(cents) ? cents : null;
  }
  let text = toHalfWidth(String(value ?? '')).replace(/\s/g, '');
  if (!text) return null;
  if (/^\(.+\)$/.test(text)) text = '-' + text.slice(1, -1);
  text = text.replace(/^([+-]?)(?:¥|￥|\$|RMB|CNY)/i, '$1').replace(/(?:元|RMB|CNY)$/i, '');
  if (!/^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(text)) return null;
  // 按字符串逐位计算，避免 1.005 这类浮点误差；第三位小数起四舍五入。
  const negative = text.startsWith('-');
  const [intPart, frac = ''] = text.replace(/^[+-]/, '').replace(/,/g, '').split('.');
  const digits = (frac + '00').slice(0, 2);
  let cents = Number(intPart) * 100 + Number(digits) + (frac.length > 2 && Number(frac[2]) >= 5 ? 1 : 0);
  if (negative) cents = -cents;
  return Number.isSafeInteger(cents) ? cents : null;
}

const DAY = 86400000;
function ymd(year, month, day) {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date.getTime() / DAY : null;
}

// 返回自 1970-01-01 起的天数；无法识别返回 null。支持 Excel 序列号、ISO、中文、斜杠与点分格式。
export function dateInDays(value) {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : ymd(value.getFullYear(), value.getMonth() + 1, value.getDate());
  if (typeof value === 'number') return value > 59 && value < 100000 ? Math.floor(value) - 25569 : null;
  const text = toHalfWidth(String(value ?? '')).trim();
  if (!text) return null;
  if (/^\d{5}(\.\d+)?$/.test(text)) return dateInDays(Number(text));
  let m = text.match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?(?:$|[\sT])/);
  if (m) return ymd(+m[1], +m[2], +m[3]);
  m = text.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (m) return ymd(+m[1], +m[2], +m[3]);
  m = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})(?:$|\s)/);
  if (m) return ymd(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[1], +m[2]);
  return null;
}

export function daysToISO(days) {
  return days === null || days === undefined ? '' : new Date(days * DAY).toISOString().slice(0, 10);
}

export function formatCents(cents, sign = false) {
  if (cents === null || cents === undefined || !Number.isFinite(cents)) return '—';
  const text = (Math.abs(cents) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return cents < 0 ? '-' + text : sign && cents > 0 ? '+' + text : text;
}

export function displayValue(value) {
  if (value === null || value === undefined || value === '') return '';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value);
}

// 属性排序后序列化，保证同样的证据得到同样的签名。
export function stableStringify(value) {
  return JSON.stringify(value, (_, item) => item && typeof item === 'object' && !Array.isArray(item)
    ? Object.fromEntries(Object.keys(item).sort().map(k => [k, item[k]])) : item);
}

export function editDistance(a, b, limit = 2) {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(next[j - 1] + 1, prev[j] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (next[j] < rowMin) rowMin = next[j];
    }
    if (rowMin > limit) return limit + 1;
    prev = next;
  }
  return prev[b.length];
}
