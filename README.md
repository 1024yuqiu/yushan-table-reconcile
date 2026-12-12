# Yushan · Table Reconcile

English version: [README.en.md](README.en.md)

[![CI](https://github.com/1024yuqiu/yushan-table-reconcile/actions/workflows/ci.yml/badge.svg)](https://github.com/1024yuqiu/yushan-table-reconcile/actions/workflows/ci.yml)

> 屿杉多表对账——在浏览器里把 2–5 个 Excel / CSV 文件互相对账，定位金额对不上、单边账和重复 ID，全程不上传文件。界面为中文。

把 2–5 个 Excel / CSV 文件互相对账，定位金额不一致、单边条目和重复 ID——全程在浏览器里完成。文件永远不会被上传。

**在线演示**：https://excel.lazysudo.cn

![对账结果](docs/shots/live-result-1440.png)

## 要解决的问题

订单、付款记录和发票很少有相同的格式：ID 写法不一，金额带千分位分隔符，日期格式混杂。靠人工核对几千行既慢又容易出错。屿杉把这件事变成四步向导——上传、映射列、设规则、看结果——机器能对上的先对上，人只需要看剩下的部分。

## 功能

- **多文件对账**——一次载入 2–5 个表格（Excel / CSV）；第一个文件为基准，其余文件与它比对
- **列映射**——ID、金额和日期列自动猜测，也可以手动调整
- **归一化规则**——去掉尾部空格、忽略大小写、统一全角/半角字符、数字 ID 归一化、金额容差；每条规则都可单独开关
- **差异分类**——完全一致 / 金额不一致 / 字段不一致 / 单边条目 / 重复 ID，每类都有计数和逐行明细
- **疑似配对**——接近匹配的记录并排列出，一键接受或忽略
- **标注与导出**——给每行标记处理状态，然后导出 Excel 对账报告或差异 CSV
- **规则模板**——把一套列映射＋规则存成模板，下一批同类表格直接复用
- **完全本地**——解析和匹配在 Web Worker 里运行；文件不离开浏览器，大文件也不会卡住界面

## 本地运行

需要 Node.js 18 或更高版本。

```bash
npm install
npm run dev        # dev server at http://127.0.0.1:4178
npm run build      # production build into dist/
npm run preview    # preview the production build
npm test           # unit tests (Vitest)
npm run test:e2e   # end-to-end smoke tests (Playwright)
```

## 技术栈

React 18 · Vite · ExcelJS · SheetJS (xlsx) · PapaParse · Web Worker · Vitest · Playwright

两个 Excel 库是有意分工的：SheetJS（`xlsx`）在浏览器里解析上传的工作簿，ExcelJS 生成带样式的导出工作簿。注意 SheetJS 是从其官方 CDN 分发渠道安装的（`cdn.sheetjs.com`，即厂商文档注明的安装来源）；如果该主机不可达，`npm install` 会在这一个包上失败。

## 免责声明

作品集演示项目。「屿杉」品牌和全部示例数据均为虚构，不对应任何真实公司或真实账目。
