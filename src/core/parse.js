// 文件读取：CSV（UTF-8 / GBK / GB18030 自动识别）、XLSX、XLS。
// 表头自动识别借鉴 Reconcile files.js 的 matrixToFile：在前 20 行里找最像列名的一行，跳过标题、说明行。
import Papa from 'papaparse';
import { MAX_ROWS } from './engine.js';

export const MAX_BYTES = 10 * 1024 * 1024;
const HEADER_HINT = /订单|单号|编号|金额|日期|时间|客户|流水|发票|渠道|备注|order|reference|invoice|amount|date|total|customer|id$/i;

export class FileError extends Error {}

export function findHeaderRow(matrix) {
  let best = -1, index;
  matrix.slice(0, 20).forEach((row, i) => {
    const values = row.map(v => String(v ?? '').trim()).filter(Boolean);
    if (values.length < 2 || new Set(values).size !== values.length) return;
    const named = values.filter(v => HEADER_HINT.test(v)).length;
    const textual = values.filter(v => Number.isNaN(Number(v))).length;
    if (!textual) return; // 纯数字行不会是列名
    const score = named * 10 + textual + Math.min(values.length, 10) * 0.1 - i * 0.01;
    if (score > best) { best = score; index = i; }
  });
  return index;
}

export function matrixToFile(matrix, name, extra = {}) {
  const headerIndex = extra.headerRow !== undefined ? extra.headerRow - 1 : findHeaderRow(matrix);
  if (headerIndex === undefined) {
    const first = matrix.find(row => row.some(v => String(v ?? '').trim()));
    const names = (first || []).map(v => String(v ?? '').trim()).filter(Boolean);
    const dup = names.find((h, i) => names.indexOf(h) !== i);
    if (dup) throw new FileError(`列名「${dup}」重复出现，请改为不同的列名。`);
  }
  if (headerIndex === undefined || headerIndex < 0 || headerIndex >= matrix.length - 1) throw new FileError('没有找到带数据的列名行。请把列名放在表格前 20 行内，下面至少有一行记录。');
  const headers = matrix[headerIndex].map(v => String(v ?? '').trim());
  while (headers.length && headers[headers.length - 1] === '') headers.pop();
  const blank = headers.findIndex(h => !h);
  if (blank >= 0) throw new FileError(`列名行第 ${blank + 1} 列为空，请补全列名。`);
  const dup = headers.find((h, i) => headers.indexOf(h) !== i);
  if (dup) throw new FileError(`列名「${dup}」重复出现，请改为不同的列名。`);
  const rows = [], rowNumbers = [];
  for (let i = headerIndex + 1; i < matrix.length; i++) {
    const line = matrix[i];
    if (!line.some(v => String(v ?? '').trim())) continue;
    if (line.slice(headers.length).some(v => String(v ?? '').trim())) throw new FileError(`第 ${i + 1} 行有未命名的额外列，请补全列名。`);
    const row = {};
    for (let c = 0; c < headers.length; c++) row[headers[c]] = line[c] ?? '';
    rows.push(row);
    rowNumbers.push(i + 1);
    if (rows.length > MAX_ROWS) throw new FileError(`每张表最多 ${MAX_ROWS.toLocaleString('en-US')} 行记录，请拆分后再上传。`);
  }
  if (!rows.length) throw new FileError('表格没有可用数据，列名下方至少需要一行记录。');
  return { name, headers, rows, rowNumbers, headerRow: headerIndex + 1, ...extra };
}

export function decodeText(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  try { return { text: new TextDecoder('utf-8', { fatal: true }).decode(u8).replace(/^\uFEFF/, ''), encoding: 'UTF-8' }; }
  catch { return { text: new TextDecoder('gb18030').decode(u8), encoding: 'GBK/GB18030' }; }
}

export function parseCsv(bytes, name) {
  const { text, encoding } = decodeText(bytes);
  const parsed = Papa.parse(text, { skipEmptyLines: false });
  const fatal = parsed.errors.find(e => e.code !== 'UndetectableDelimiter' && e.type !== 'FieldMismatch');
  if (fatal) throw new FileError(`CSV 格式有误（第 ${(fatal.row ?? 0) + 1} 行）：请检查引号是否成对。`);
  return { ...matrixToFile(parsed.data, name, { sheet: 'CSV', sheets: ['CSV'], encoding }) };
}

// Excel 单元格转换：日期格式的数字转 YYYY-MM-DD 文本，其余保留原值（数字保持精度，文本保持前导零）。
function sheetMatrix(XLSX, ws) {
  if (!ws || !ws['!ref']) return [];
  const range = XLSX.utils.decode_range(ws['!ref']);
  if (range.e.r - range.s.r > MAX_ROWS + 20) throw new FileError(`工作表超过 ${MAX_ROWS.toLocaleString('en-US')} 行，请拆分后再上传。`);
  if (range.e.c - range.s.c > 200) throw new FileError('工作表超过 200 列，请删去无关列后再上传。');
  const matrix = [];
  for (let r = range.s.r; r <= range.e.r; r++) {
    const line = [];
    for (let c = range.s.c; c <= range.e.c; c++) {
      const cell = ws[XLSX.utils.encode_cell({ r, c })];
      if (!cell || cell.v === undefined || cell.v === null) { line.push(''); continue; }
      if (cell.t === 'd') line.push(cell.v.toISOString().slice(0, 10));
      else if (cell.t === 'n' && cell.z && XLSX.SSF.is_date(cell.z)) {
        const d = XLSX.SSF.parse_date_code(cell.v);
        line.push(d ? `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}` : cell.v);
      } else if (cell.t === 'b') line.push(cell.v ? 'TRUE' : 'FALSE');
      else if (cell.t === 'e') line.push('');
      else line.push(cell.v);
    }
    matrix.push(line);
  }
  return matrix;
}

export async function parseWorkbook(bytes, name, sheetName) {
  const XLSX = await import('xlsx');
  let book;
  try { book = XLSX.read(bytes, { type: 'array', cellDates: false, cellNF: true, dense: false }); }
  catch { throw new FileError('文件无法解析，可能已损坏或加密。可在 Excel 中另存为 .xlsx 或 UTF-8 CSV 后重试。'); }
  const sheets = book.SheetNames;
  if (!sheets.length) throw new FileError('工作簿里没有工作表。');
  const pick = sheetName && sheets.includes(sheetName) ? [sheetName] : sheets;
  let lastError;
  for (const s of pick) {
    try { return matrixToFile(sheetMatrix(XLSX, book.Sheets[s]), name, { sheet: s, sheets }); }
    catch (e) { lastError = e; if (sheetName) break; }
  }
  throw lastError;
}

export async function readFileBytes(bytes, name, sheetName) {
  if (!bytes?.byteLength) throw new FileError('文件为空，请选择包含列名和记录的表格。');
  if (bytes.byteLength > MAX_BYTES) throw new FileError('文件超过 10 MB，请拆分后再上传。');
  if (/\.csv$/i.test(name) || /\.txt$/i.test(name)) return parseCsv(bytes, name);
  if (/\.(xlsx|xlsm|xls)$/i.test(name)) return parseWorkbook(bytes, name, sheetName);
  throw new FileError('请上传 .xlsx、.xls 或 .csv 文件。');
}
