// 先构建，再用 vite preview 起本地静态服务。设置 CHENGSUN_URL 时直接测线上站点（只读）。
import { build, preview } from 'vite';

let server;
export async function setup({ provide }) {
  if (process.env.CHENGSUN_URL) { provide('baseURL', process.env.CHENGSUN_URL); return; }
  await build({ logLevel: 'warn' });
  server = await preview({ preview: { host: '127.0.0.1', port: 4180, strictPort: true }, logLevel: 'warn' });
  provide('baseURL', 'http://127.0.0.1:4180/');
}
export async function teardown() {
  if (server) await new Promise(resolve => server.httpServer.close(resolve));
}
