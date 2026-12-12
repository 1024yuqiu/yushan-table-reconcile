export function download(data, name, type = 'application/octet-stream') {
  const blob = data instanceof Blob ? data : new Blob([data], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export const today = () => new Date().toISOString().slice(0, 10);
export const safeName = s => String(s || '对账').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40);
export const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export const SLOT_INFO = [
  { title: '平台订单', desc: '作为对账基准的订单记录', example: '例如：电商平台订单导出' },
  { title: '收款流水', desc: '需要核对的到账记录', example: '例如：收款渠道或银行流水导出' },
  { title: '发票明细', desc: '可选，开票或出库记录', example: '例如：开票系统导出' },
  { title: '补充表格', desc: '可选，其他需要一起核对的表', example: '例如：退款或调账记录' },
  { title: '补充表格', desc: '可选，其他需要一起核对的表', example: '例如：第三方对账单' }
];
export const fmtInt = n => Number(n || 0).toLocaleString('en-US');
