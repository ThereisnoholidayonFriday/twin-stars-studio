import { MessageSquare, Grid2X2 } from 'lucide-react';

export default function BrowserAppearance() {
  return <section className="browser-appearance" aria-label="工作模式外观">
    <h2>两种工作模式，两种创作环境</h2>
    <div className="browser-theme-options">
      {(['light', 'dark'] as const).map(theme => <article key={theme} className="browser-theme-option">
        <span className={`browser-theme-mini ${theme}`} aria-hidden="true">
          <span className="browser-theme-mini-nav"><i/><i/><i/><i/></span>
          <span className="browser-theme-mini-content"><i/><i/><span><i/><i/></span><i/></span>
        </span>
        <span className="browser-theme-label"><strong>{theme === 'light' ? 'ChatStars · 浅色' : '无限画布 · 深色'}</strong>
          {theme === 'light' ? <MessageSquare size={20}/> : <Grid2X2 size={20}/>}</span>
        <small>{theme === 'light' ? '清晰明亮，专注对话与创作。' : '深灰层次，专注画面与空间。'}</small>
      </article>)}
    </div>
    <p>外观随工作模式切换。无限画布的侧栏、工具栏和弹窗统一使用深色，图片与导出内容保留原色。</p>
  </section>;
}
