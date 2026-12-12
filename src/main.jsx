import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './styles/base.css';
import './styles/v2.css';

// 兜底：页面出错时给出可操作的提示，而不是白屏。本机保存的数据异常时可以一键清除。
class ErrorBoundary extends React.Component {
  constructor(props) { super(props); this.state = { error: null }; }
  static getDerivedStateFromError(error) { return { error }; }
  render() {
    if (!this.state.error) return this.props.children;
    const clear = () => {
      try { for (const k of Object.keys(localStorage)) if (k.startsWith('chengsun.v2.')) localStorage.removeItem(k); } catch { /* 存储不可用时忽略 */ }
      location.reload();
    };
    return (
      <div className="crash" role="alert">
        <h1>页面出了点问题</h1>
        <p>表格只在本机处理，没有上传。可以先刷新重试；如果一直出错，可能是本机保存的模板或记录格式异常，清除后再试。</p>
        <div><button className="button primary" type="button" onClick={() => location.reload()}>刷新页面</button>
          <button className="button secondary" type="button" onClick={clear}>清除本机保存的数据并刷新</button></div>
      </div>
    );
  }
}

createRoot(document.getElementById('root')).render(<ErrorBoundary><App /></ErrorBoundary>);
