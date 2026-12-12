import React, { useEffect, useRef } from 'react';
import { ArrowUpRight, BookOpen, CheckCheck, CircleHelp, LayoutGrid, Lock, ShieldCheck, X, Check } from 'lucide-react';

export const VERSION = 'Yushan v2.0.0';

export function Brand() {
  return (
    <div className="brand">
      <span className="brand-symbol">
        <svg width="26" height="26" viewBox="0 0 32 32" fill="none" aria-hidden="true">
          <path d="M5 5h13v7h-5v15H5V5Z" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
          <path d="M27 27H14v-7h5V5h8v22Z" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
        </svg>
      </span>
      <div>
        <strong>屿杉<span>多表对账</span></strong>
        <small>Yushan · 本地工作台</small>
      </div>
    </div>
  );
}

export function Sidebar({ onHelp }) {
  return (
    <aside className="sidebar">
      <Brand />
      <div className="workspace-label">我的工作区</div>
      <nav aria-label="主导航">
        <button className="active" type="button" aria-current="page"><LayoutGrid size={18} />对账工作台<span className="nav-dot" /></button>
        <button type="button" onClick={onHelp}><BookOpen size={18} />使用指南<ArrowUpRight className="nav-end" size={14} /></button>
      </nav>
      <div className="sidebar-note">
        <div className="note-symbol"><ShieldCheck size={20} /></div>
        <strong>账目留在你的电脑里</strong>
        <p>文件仅在浏览器本地处理，<br />无需注册，不上传服务器。</p>
        <span><i className="green-dot" />本地安全处理</span>
      </div>
      <div className="sidebar-bottom"><span className="edition">{VERSION}</span></div>
    </aside>
  );
}

export function Topbar({ title, onHelp }) {
  return (
    <header className="topbar">
      <div className="breadcrumbs">工作区<span aria-hidden="true">›</span><span>{title}</span></div>
      <div className="topbar-right">
        <span className="privacy-chip"><Lock size={13} /><span className="privacy-full">文件只在你的浏览器里处理，不会上传</span><span className="privacy-short">仅本地处理</span></span>
        <button className="icon-button" type="button" aria-label="查看使用指南" onClick={onHelp}><CircleHelp size={20} /></button>
      </div>
    </header>
  );
}

export function Footer() {
  return (
    <footer className="site-footer">
      <span>本站为作品集演示，品牌、产品与数据均为虚构，与任何真实企业无关。</span>
      <a href="https://beian.miit.gov.cn/" target="_blank" rel="noopener noreferrer">鄂ICP备2026072597号</a>
    </footer>
  );
}

export function ReceiptArt() {
  return (
    <div className="receipt-art" aria-hidden="true">
      <div className="art-grid" />
      <div className="receipt receipt-back">
        <div className="receipt-title"><span className="file-letter b">B</span>收款流水<Check size={14} /></div>
        <div className="receipt-line" /><div className="receipt-line short" />
        <div className="receipt-amount">¥ 1,280.00</div>
        <div className="receipt-stamp">已核对</div>
      </div>
      <div className="receipt receipt-front">
        <div className="receipt-title"><span className="file-letter">A</span>平台订单</div>
        <div className="receipt-line" /><div className="receipt-line short" />
        <div className="receipt-amount">¥ 1,280.00</div>
        <span className="receipt-note">多份表格，一目了然</span>
      </div>
      <div className="art-check"><CheckCheck size={24} /></div>
    </div>
  );
}

export function Modal({ title, intro, onClose, wide, children, label }) {
  const ref = useRef(null);
  useEffect(() => {
    const previous = document.activeElement;
    ref.current?.focus();
    const onKey = e => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    document.body.classList.add('modal-open');
    return () => { document.removeEventListener('keydown', onKey); document.body.classList.remove('modal-open'); previous?.focus?.(); };
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`modal${wide ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-label={label || title} tabIndex={-1} ref={ref}>
        <header><h2>{title}</h2><button className="icon-button" type="button" aria-label="关闭弹窗" onClick={onClose}><X size={20} /></button></header>
        {intro && <p className="modal-intro">{intro}</p>}
        {children}
      </div>
    </div>
  );
}

export function Toast({ message, onClose }) {
  useEffect(() => { if (!message) return undefined; const t = setTimeout(onClose, 4200); return () => clearTimeout(t); }, [message, onClose]);
  if (!message) return null;
  return (
    <div className="toast" role="status"><Check size={16} /><span>{message}</span><button className="icon-button" type="button" aria-label="关闭通知" onClick={onClose}><X size={14} /></button></div>
  );
}
