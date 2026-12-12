# Yushan · Table Reconcile

中文版见 [README.md](README.md)

[![CI](https://github.com/1024yuqiu/yushan-table-reconcile/actions/workflows/ci.yml/badge.svg)](https://github.com/1024yuqiu/yushan-table-reconcile/actions/workflows/ci.yml)

> 中文简介：屿杉多表对账——在浏览器里把 2–5 个 Excel / CSV 文件互相对账，定位金额对不上、单边账和重复 ID，全程不上传文件。界面为中文，下文为英文说明。

Reconcile 2–5 Excel / CSV files against each other and pinpoint amount mismatches, one-sided entries and duplicate IDs — entirely in the browser. No file is ever uploaded.

**Live demo**: https://excel.lazysudo.cn

![Reconciliation results](docs/shots/live-result-1440.png)

## The problem

Orders, payment records and invoices rarely share a format: IDs are written differently, amounts carry thousand separators, dates come in mixed layouts. Checking a few thousand rows by hand is slow and error-prone. Yushan turns the job into a four-step wizard — upload, map columns, set rules, review results — so the machine matches what it can and a human only looks at what is left.

## Features

- **Multi-file reconciliation** — load 2–5 spreadsheets (Excel / CSV) at once; the first file is the baseline, the rest are compared against it
- **Column mapping** — ID, amount and date columns are guessed automatically and can be adjusted by hand
- **Normalization rules** — trim trailing spaces, ignore case, unify full-/half-width characters, numeric ID normalization, amount tolerance; every rule is individually switchable
- **Difference categories** — exact match / amount mismatch / field mismatch / one-sided entry / duplicate ID, with per-category counts and row-level detail
- **Suspect pairs** — near-matching records are listed side by side for one-click accept or dismiss
- **Annotation & export** — mark the handling status of each row, then export an Excel reconciliation report or a differences CSV
- **Rule templates** — save a mapping + rule set as a template and reuse it for the next batch of the same tables
- **Fully local** — parsing and matching run in a Web Worker; files never leave the browser and large files stay responsive

## Run locally

Requires Node.js 18 or later.

```bash
npm install
npm run dev        # dev server at http://127.0.0.1:4178
npm run build      # production build into dist/
npm run preview    # preview the production build
npm test           # unit tests (Vitest)
npm run test:e2e   # end-to-end smoke tests (Playwright)
```

## Tech stack

React 18 · Vite · ExcelJS · SheetJS (xlsx) · PapaParse · Web Worker · Vitest · Playwright

Two Excel libraries are used on purpose: SheetJS (`xlsx`) parses uploaded workbooks in the browser, and ExcelJS builds the styled export workbook. Note that SheetJS is installed from its official CDN distribution (`cdn.sheetjs.com`, the vendor's documented install source); if that host is unreachable, `npm install` will fail on that one package.

## Disclaimer

Portfolio demo project. The "Yushan" brand and all sample data are fictional and do not correspond to any real company or real accounts.
