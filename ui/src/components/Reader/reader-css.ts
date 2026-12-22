/**
 * 阅读器样式（class 前缀 bim-rd-，避免与宿主站点冲突）。
 *
 * 响应式全用 media query 表达，JS 不读窗口宽度——服务端渲染的 HTML 与客户端首帧一致。
 * 断点：
 * - 宽屏 ≥ 1100px：目录是可收起的侧栏（默认展开），书影在正文左侧
 * - 中屏 720–1099px：目录改抽屉（默认收起），书影仍在左侧
 * - 窄屏 ≤ 719px：书影区不显示，只留正文；目录是抽屉
 *
 * 宿主若有吸顶导航，设 `--bim-reader-top`（如 60px），工具条与侧栏会让出这段高度。
 * 颜色一律走 --bim-*。
 */
import { bim } from '../../styles/tokens';

export const READER_WIDE_QUERY = '(min-width: 1100px)';
export const READER_NARROW_QUERY = '(max-width: 719px)';
/** 手机底栏（overview#308）：右栏（≥860px）藏起来以后出 */
export const READER_BOTTOM_BAR_QUERY = '(max-width: 859px)';
/** 窄屏或触屏：工具条点击区扩到 44×44（INT Q4） */
const READER_COARSE_QUERY = `${READER_NARROW_QUERY}, (pointer: coarse)`;

const TOP = bim('reader-top');
const BAR_H = '48px';

export const READER_CSS = `
.bim-rd {
  /* 阅读器范围的字体：宿主覆盖 --bim-font-reader-*（见 README「样式契约」），不必再写 .bim-rd 选择器 */
  --bim-font-ui: ${bim('font-reader-ui')};
  --bim-font-body: ${bim('font-reader-ui')};
  --bim-font-serif: ${bim('font-reader-serif')};
  --bim-font-reading: ${bim('font-reader-reading')};
  position: relative;
  background: ${bim('page-bg')};
  color: ${bim('ink')};
  font-family: ${bim('font-ui')};
  --bimrd-bar-h: ${BAR_H};
  /* 设置侧栏的暖黄：与朱／靛／墨三套主色都不冲，只做底色与选中态 */
  --bimrd-warm: ${bim('reader-warm')};
  --bimrd-warm-bg: color-mix(in srgb, var(--bimrd-warm) 8%, ${bim('page-bg')});
  --bimrd-on-bg: color-mix(in srgb, var(--bimrd-warm) 24%, ${bim('page-bg')});
}
.bim-rd *, .bim-rd *::before, .bim-rd *::after { box-sizing: border-box; }

/* 页框用 content-visibility: auto（含 paint 包含）跳过屏外排版，副作用是页框把溢出的内容裁掉、后一页再盖上来：
   悬停卡（专名／书名）开在页尾时下半截被截断。页内有卡开着时这页恢复正常渲染（它正在屏内，本来就要画）。 */
.guji-page-section:has(.bim-et-card) { content-visibility: visible !important; }

/* 从「古籍中的出处」跳来（地址 #起~止）：范围内的字高亮，先闪一下再常亮，直到下一次跳转 */
.bim-rd .guji-hl { background: ${bim('mark-bg')}; border-radius: 2px; box-shadow: 0 0 0 2px ${bim('mark-bg')}; animation: guji-hl-in 1.2s ease-out 1; }
@keyframes guji-hl-in { 0% { background: ${bim('mark-flash')}; box-shadow: 0 0 0 4px ${bim('mark-flash')}; } 100% { background: ${bim('mark-bg')}; box-shadow: 0 0 0 2px ${bim('mark-bg')}; } }
@media (prefers-reduced-motion: reduce) { .bim-rd .guji-hl { animation: none; } }
/* 从章目录跳来（地址 #e=<实体>）：底部居中的「本章 k/N 处 ‹ › ×」 */
.bim-rd-mnav {
  position: fixed; left: 50%; bottom: calc(16px + env(safe-area-inset-bottom, 0px)); transform: translateX(-50%); z-index: 30;
  display: flex; align-items: center; gap: 2px; padding: 4px 6px 4px 14px; border-radius: 999px;
  background: ${bim('card-bg')}; color: ${bim('ink')}; border: 1px solid ${bim('rule')}; box-shadow: ${bim('shadow-dialog')};
  font-family: ${bim('font-ui')}; font-size: 14px; white-space: nowrap;
}
.bim-rd-mnav span { margin-right: 6px; font-variant-numeric: tabular-nums; }
.bim-rd-mnav button { min-width: 36px; height: 36px; border: 0; border-radius: 999px; background: transparent; color: ${bim('accent')}; font-size: 20px; line-height: 1; cursor: pointer; }
.bim-rd-mnav button:hover { background: ${bim('row-hover-bg')}; }
@media ${READER_BOTTOM_BAR_QUERY} { .bim-rd-mnav { bottom: calc(68px + env(safe-area-inset-bottom, 0px)); } }
/* 插件浮层（ReaderPlugin.overlay）与选字浮条：桌面右下角，窄屏贴底（让开底栏） */
.bim-rd-overlay { position: fixed; right: 16px; bottom: 16px; z-index: 40; display: flex; flex-direction: column; align-items: flex-end; gap: 8px; max-width: min(420px, calc(100vw - 32px)); pointer-events: none; }
.bim-rd-overlay > * { pointer-events: auto; }
@media ${READER_BOTTOM_BAR_QUERY} { .bim-rd-overlay { left: 0; right: 0; bottom: calc(68px + env(safe-area-inset-bottom, 0px)); max-width: none; align-items: stretch; padding: 0 12px; } }
.bim-rd-selbar { display: flex; flex-wrap: wrap; gap: 6px; padding: 6px; border: 1px solid ${bim('rule')}; border-radius: 8px; background: ${bim('card-bg')}; box-shadow: ${bim('shadow-dialog')}; }
.bim-rd-selbar button { font: inherit; font-size: 13px; min-height: 36px; padding: 4px 12px; border: 1px solid ${bim('rule')}; border-radius: 6px; background: transparent; color: inherit; cursor: pointer; }

/* 跳到正文：平时按标准 visually-hidden 收成 1px 并裁掉（任何宽度都不外露），
   获得焦点时才还原成左上角的按钮 */
.bim-rd-skip {
  position: absolute !important; width: 1px; height: 1px; padding: 0; margin: -1px;
  overflow: hidden; clip: rect(0 0 0 0); clip-path: inset(50%); white-space: nowrap; border: 0;
}
.bim-rd-skip:focus {
  left: 8px; top: 8px; z-index: 60;
  width: auto; height: auto; margin: 0; overflow: visible; clip: auto; clip-path: none;
  padding: 8px 14px; border-radius: 6px;
  background: ${bim('ink')}; color: ${bim('page-bg')} !important;
  font-size: 14px; text-decoration: none !important;
  outline: 2px solid ${bim('accent')}; outline-offset: 2px;
}

.bim-rd-sr {
  position: absolute !important; width: 1px; height: 1px; padding: 0; margin: -1px;
  overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0;
}

/* ── 书名行（随页面滚走）＋工具条（吸顶，按用途分三组）── */
.bim-rd-head {
  display: flex; align-items: center; gap: 14px; min-width: 0;
  padding: 14px 20px 2px;
}
.bim-rd-bar {
  position: sticky; top: ${TOP}; z-index: 30;
  height: var(--bimrd-bar-h);
  display: flex; align-items: center; gap: 0;
  padding: 0 20px;
  background: color-mix(in srgb, ${bim('page-bg')} 94%, transparent);
  backdrop-filter: blur(8px);
  border-bottom: 1px solid ${bim('rule')};
}
.bim-rd-grp { display: flex; align-items: center; gap: 14px; flex: none; font-size: 13px; color: ${bim('quiet-fg')}; }
.bim-rd-grp + .bim-rd-grp, .bim-rd-grp + .bim-rd-tools, .bim-rd-tools + .bim-rd-grp { margin-left: 22px; padding-left: 22px; border-left: 1px solid ${bim('rule')}; }
.bim-rd-grp-nav { min-width: 0; flex: 0 1 auto; }
.bim-rd-grp-src { gap: 10px; }
.bim-rd-grp-primary { padding-left: 18px !important; }
.bim-rd-nav .bim-rd-cur {
  max-width: 22em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  color: ${bim('ink')}; font-size: 13.5px; padding: 0 4px;
}
/* 主按钮（宿主给 .bim-rd-primary，如「编辑正文」）：工具条上唯一有底色的按钮 */
.bim-rd-primary {
  display: inline-flex; align-items: center; gap: 6px; white-space: nowrap;
  height: 32px; padding: 0 14px; border-radius: 6px; border: 1px solid ${bim('accent')};
  background: ${bim('accent')}; color: ${bim('page-bg')}; font: inherit; font-size: 13.5px; font-weight: 600; letter-spacing: 0.04em; cursor: pointer;
}
.bim-rd-primary:hover:not(:disabled) { background: ${bim('accent-deep')}; border-color: ${bim('accent-deep')}; }
.bim-rd-primary:disabled { opacity: 0.45; cursor: default; }
.bim-rd-primary[aria-pressed="true"] { background: transparent; color: ${bim('accent')}; }
.bim-rd-primary svg { flex: none; }
.bim-rd-ttl { min-width: 0; display: flex; align-items: baseline; gap: 12px; overflow: hidden; white-space: nowrap; }
.bim-rd-ttl b { font-size: 17px; font-weight: 700; letter-spacing: 0.06em; color: ${bim('ink')}; overflow: hidden; text-overflow: ellipsis; }
.bim-rd-ttl span { font-size: 13px; color: ${bim('meta-fg')}; overflow: hidden; text-overflow: ellipsis; }
.bim-rd-ttl .bim-rd-ttl-plug { overflow: visible; flex: none; }
.bim-rd-ttl b a { color: inherit; text-decoration: none; }
.bim-rd-ttl b a:hover { color: ${bim('accent')}; text-decoration: underline; text-underline-offset: 4px; }
.bim-rd-ttl .bim-rd-dot { flex: none; }
.bim-rd-ttl .bim-rd-dot::before { content: "·"; }
.bim-rd-ttl b .bim-rd-ed { font-size: inherit; font-weight: inherit; color: inherit; }
.bim-rd-ttl .bim-rd-cur { color: ${bim('ink')}; flex: none; }
.bim-rd-chk { display: inline-flex; align-items: center; gap: 6px; cursor: pointer; }
.bim-rd-chk input { margin: 0; accent-color: ${bim('accent')}; cursor: pointer; }
.bim-rd-rowhead {
  display: flex; gap: 8px; padding: 8px 10px; border-bottom: 1px solid ${bim('ink')};
  font-family: ${bim('font-ui')}; font-size: 11.5px; letter-spacing: 0.12em; color: ${bim('meta-fg')};
}
.bim-rd-entries .bim-rd-row:hover { background: ${bim('row-hover-bg')}; }
.bim-rd-wl {
  display: inline-block; margin-left: 12px; padding: 1px 8px; font-size: 11.5px; letter-spacing: 0; font-weight: 400; line-height: 1.7;
  background: ${bim('flag-bg')}; color: ${bim('accent')} !important; text-decoration: none !important; vertical-align: 2px; white-space: nowrap;
}
.bim-rd-wl:hover { background: ${bim('accent')}; color: ${bim('page-bg')} !important; }
.bim-rd-tools { margin-left: auto !important; display: flex; align-items: center; gap: 14px; font-size: 13px; color: ${bim('quiet-fg')}; flex: none; }
.bim-rd-tools .bim-rd-sep { width: 1px; height: 14px; background: ${bim('rule')}; }
.bim-rd-nav { display: inline-flex; align-items: center; gap: 4px; }
.bim-rd-t {
  background: none; border: 0; margin: 0; padding: 6px 2px;
  font: inherit; color: inherit; cursor: pointer; line-height: 1;
  display: inline-flex; align-items: center; gap: 5px; white-space: nowrap;
}
.bim-rd-t:hover { color: ${bim('ink')}; }
.bim-rd-t[aria-pressed="true"], .bim-rd-t[aria-current="true"] { color: ${bim('accent')}; }
.bim-rd-t:disabled { opacity: 0.4; cursor: default; }
.bim-rd-t svg { flex: none; }
.bim-rd-t .bim-rd-on { color: ${bim('accent')}; font-weight: 700; }
.bim-rd-t .bim-rd-off { opacity: 0.55; }
.bim-rd-ver { position: relative; display: inline-flex; align-items: center; gap: 6px; min-width: 0; }
.bim-rd-ver-short { display: none; }
.bim-rd-ver select {
  max-width: 16em; min-height: 32px; margin: 0; padding: 0 2px;
  background: none; border: 0; font: inherit; color: ${bim('ink')}; cursor: pointer;
  text-overflow: ellipsis;
}
.bim-rd :focus-visible { outline: 2px solid ${bim('accent')}; outline-offset: 2px; border-radius: 3px; }

/* ── 主体：目录 | 书影 | 正文 ── */
.bim-rd-body {
  display: grid;
  grid-template-columns: auto auto minmax(0, 1fr) auto;
  align-items: start;
  min-height: calc(100vh - ${TOP} - var(--bimrd-bar-h));
}

/* 目录：宽屏是侧栏 */
.bim-rd-toc {
  grid-column: 1; grid-row: 1;
  position: sticky; top: calc(${TOP} + var(--bimrd-bar-h));
  width: var(--bimrd-toc-w, 248px); height: calc(100vh - ${TOP} - var(--bimrd-bar-h));
  overflow-y: auto; overscroll-behavior: contain;
  padding: 0 10px 40px;
  background: ${bim('sidebar-bg')};
}
.bim-rd[data-toc="closed"] .bim-rd-toc { display: none; }
/* 目录右缘的拖拽条：和目录同样吸顶、同高，叠在目录右边缘上；只在宽屏侧栏出现 */
.bim-rd-toc-grip {
  grid-column: 1; grid-row: 1; justify-self: end; z-index: 2;
  position: sticky; top: calc(${TOP} + var(--bimrd-bar-h));
  width: 9px; margin-right: -4px; height: calc(100vh - ${TOP} - var(--bimrd-bar-h));
  cursor: col-resize; touch-action: none; background: transparent;
}
.bim-rd-toc-grip:hover, .bim-rd-toc-grip:focus-visible, .bim-rd-toc-grip[data-active] {
  background: linear-gradient(to right, transparent 4px, ${bim('accent')} 4px, ${bim('accent')} 6px, transparent 6px);
}
.bim-rd[data-toc="closed"] .bim-rd-toc-grip { display: none; }
.bim-rd-scrim { display: none; }
/* 目录标题与搜索框吸在目录顶上：长目录滚动时关闭键、搜索框不跟着滚走 */
.bim-rd-toc-top { position: sticky; top: 0; z-index: 1; padding-top: 16px; background: ${bim('sidebar-bg')}; }
.bim-rd-toc-head { display: flex; align-items: center; gap: 8px; margin: 0 8px 10px; min-height: 22px; font-size: 12px; letter-spacing: 0.15em; color: ${bim('meta-fg')}; }
.bim-rd-toc-head .bim-rd-t { margin-left: auto; letter-spacing: 0; }
.bim-rd-toc-search {
  display: block; width: 100%; margin: 0 0 12px;
  padding: 7px 10px; border-radius: 6px;
  border: 1px solid transparent; background: ${bim('bg')};
  color: ${bim('ink')}; font: inherit; font-size: 13px;
}
.bim-rd-toc-search:focus { border-color: ${bim('accent')}; outline: none; }
.bim-rd-toc ul { list-style: none; margin: 0; padding: 0; }
.bim-rd-toc li ul { padding-left: 14px; }
.bim-rd-ti {
  display: flex; align-items: baseline; gap: 8px; width: 100%;
  padding: 5px 10px; border: 0; border-radius: 6px; margin: 0;
  background: none; font: inherit; font-size: 13px; line-height: 1.5; text-align: left;
  color: ${bim('quiet-fg')}; cursor: pointer;
}
.bim-rd-ti:hover { background: ${bim('row-hover-bg')}; color: ${bim('ink')}; }
.bim-rd-ti[aria-current="true"] { background: ${bim('bg')}; color: ${bim('accent')}; font-weight: 700; box-shadow: inset 2px 0 0 ${bim('accent')}; }
.bim-rd-ti:disabled { opacity: 0.45; cursor: default; background: none; }
.bim-rd-ti .bim-rd-hint { margin-left: auto; font-size: 12px; font-weight: 400; color: ${bim('meta-fg')}; flex: none; }
.bim-rd-ti-group { font-weight: 600; color: ${bim('ink')}; }
.bim-rd-ti-group svg { transition: transform 0.15s; flex: none; align-self: center; }
.bim-rd-ti-group[aria-expanded="true"] svg { transform: rotate(90deg); }
.bim-rd-ti-row { display: flex; align-items: flex-start; }
.bim-rd-ti-row > .bim-rd-ti { flex: 1; min-width: 0; padding-left: 4px; }
.bim-rd-ti-tw {
  flex: none; display: inline-flex; align-items: center; justify-content: center;
  width: 22px; height: 30px; padding: 0; margin: 0; border: 0; border-radius: 4px;
  background: none; color: ${bim('quiet-fg')}; cursor: pointer;
}
.bim-rd-ti-tw:hover { background: ${bim('row-hover-bg')}; color: ${bim('ink')}; }
.bim-rd-ti-tw svg { transition: transform 0.15s; }
.bim-rd-ti-tw[aria-expanded="true"] svg { transform: rotate(90deg); }

/* 书影：正文左侧 */
.bim-rd-img {
  grid-column: 2;
  position: sticky; top: calc(${TOP} + var(--bimrd-bar-h));
  width: clamp(300px, 32vw, 560px); height: calc(100vh - ${TOP} - var(--bimrd-bar-h) - var(--bimrd-img-lead, 0px));
  padding: 16px 0 16px 20px;
  display: flex; flex-direction: column; gap: 8px;
}
.bim-rd[data-img="closed"] .bim-rd-img { display: none; }
.bim-rd-img-box {
  position: relative; flex: 1; min-height: 0; border-radius: 10px;
  background: ${bim('sidebar-bg')};
  display: flex; align-items: center; justify-content: center; overflow: hidden;
}
.bim-rd-img-fig { position: relative; margin: 0; max-width: 100%; max-height: 100%; }
.bim-rd-img-fig img { display: block; max-width: 100%; max-height: calc(100vh - ${TOP} - var(--bimrd-bar-h) - var(--bimrd-img-lead, 0px) - 80px); object-fit: contain; }
.bim-rd-img-fig svg { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
.bim-rd-img-empty { display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 24px; text-align: center; font-size: 13px; color: ${bim('meta-fg')}; }
.bim-rd-img-empty b { font-size: 15px; font-weight: 500; color: ${bim('quiet-fg')}; }
.bim-rd-img-frame {
  width: 46%; aspect-ratio: 2 / 3; border-radius: 4px; margin-bottom: 10px;
  background: repeating-linear-gradient(90deg, transparent 0 22px, color-mix(in srgb, ${bim('ink')} 5%, transparent) 22px 24px), ${bim('bg')};
}
.bim-rd-img-pager { display: flex; align-items: center; justify-content: center; gap: 12px; font-size: 13px; color: ${bim('quiet-fg')}; }

/* 右栏（v3）：正文列右侧 220px，≥860px 才显示，吸顶 */
.bim-rd-rail { display: none; }
@media (min-width: 860px) {
  .bim-rd-text[data-rail] { display: grid; grid-template-columns: minmax(0, 50em) 220px; gap: 40px; align-items: start; justify-content: center; }
  .bim-rd-text[data-rail] .bim-rd-col { margin: 0; max-width: none; }
  .bim-rd-rail { display: block; position: sticky; top: calc(var(--bimrd-bar-h) + 16px); max-height: calc(100vh - var(--bimrd-bar-h) - 32px); overflow-y: auto; font-family: ${bim('font-ui')}; }
}
.bim-rd-rail-card { padding: 12px 14px; background: ${bim('bg')}; border: 1px solid ${bim('rule')}; }
.bim-rd-rail-cap { font-size: 11.5px; letter-spacing: 0.16em; color: ${bim('label-fg')}; }
.bim-rd-rail-n { display: flex; align-items: baseline; gap: 8px; margin-top: 4px; }
.bim-rd-rail-n b { font-size: 22px; font-weight: 600; color: ${bim('ink')}; }
.bim-rd-rail-n span { font-size: 12px; color: ${bim('meta-fg')}; }
.bim-rd-rail-n .bim-rd-rail-linked { margin-left: auto; color: ${bim('accent')}; white-space: nowrap; }
.bim-rd-rail-bar { display: flex; height: 5px; margin-top: 8px; background: ${bim('rule')}; }
.bim-rd-rail-bar span { background: ${bim('accent')}; }
.bim-rd-rail-list { list-style: none; margin: 0; padding: 0; }
.bim-rd-rail-list a { display: flex; align-items: baseline; gap: 8px; padding: 5px 12px; border-left: 2px solid ${bim('rule')}; font-size: 13px; color: ${bim('quiet-fg')}; text-decoration: none; }
.bim-rd-rail-list a > span:last-child { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bim-rd-rail-list a:hover { border-left-color: ${bim('accent')}; color: ${bim('ink')}; }
.bim-rd-rail-acts { margin-top: 18px; padding-top: 14px; border-top: 1px solid ${bim('rule')}; display: flex; flex-direction: column; align-items: flex-start; gap: 8px; font-size: 12.5px; }
.bim-rd-rail-report { padding: 0; border: none; background: none; font: inherit; color: ${bim('accent')}; cursor: pointer; text-decoration: underline; text-underline-offset: 3px; }
.bim-rd-rail-report:hover { color: ${bim('ink')}; }
/* 窄屏（右栏藏起来）时正文末尾的「报告错字」；≥860px 右栏里已有，这里隐去 */
.bim-rd-report-foot { margin-top: 12px; }
@media (min-width: 860px) { .bim-rd-report-foot { display: none; } }
.bim-rd-rail-dot { flex: none; align-self: center; width: 5px; height: 5px; background: ${bim('rule')}; }
.bim-rd-rail-dot.on { background: ${bim('accent')}; }

/* 正文 */
.bim-rd-text { grid-column: 3; min-width: 0; padding: 32px 48px 96px 40px; outline: none; }
/* 正文列居中（收起目录／书影后不再留右侧大片空白，overview#308），宽 50em */
.bim-rd-col { max-width: 50em; margin: 0 auto; font-size: var(--bimrd-fs, 18px); }
.bim-rd-kicker { margin: 0 0 8px; font-size: 12px; letter-spacing: 0.2em; color: ${bim('label-fg')}; font-family: ${bim('font-ui')}; }
.bim-rd-kicker .bim-rd-dot::before { content: "·"; margin: 0 0.6em; }
.bim-rd-h1 { font-family: ${bim('font-ui')}; font-size: 28px; font-weight: 700; letter-spacing: 0.12em; margin: 0; color: ${bim('ink')}; line-height: 1.4; }
.bim-rd-meta { margin: 6px 0 0; font-size: 13px; line-height: 1.8; color: ${bim('meta-fg')}; font-family: ${bim('font-ui')}; overflow-wrap: anywhere; }
.bim-rd-meta .bim-rd-dot::before { content: "·"; margin: 0 0.5em; }
.bim-rd-grade { display: inline-block; margin-left: 6px; padding: 0 6px; font-size: 11.5px; line-height: 1.7; background: ${bim('band-bg')}; color: ${bim('quiet-fg')}; }
.bim-rd-meta select { font: inherit; color: inherit; background: none; border: 0; padding: 0; cursor: pointer; text-decoration: underline; text-underline-offset: 3px; }
.bim-rd a.bim-rd-link { color: ${bim('quiet-fg')}; text-decoration: underline; text-decoration-thickness: 1px; text-underline-offset: 3px; }
.bim-rd a.bim-rd-link:hover { color: ${bim('accent')}; }
.bim-rd-views { display: flex; gap: 14px; margin-top: 10px; font-size: 13px; color: ${bim('quiet-fg')}; font-family: ${bim('font-ui')}; }
.bim-rd-state { padding: 32px 0; font-size: 14px; color: ${bim('meta-fg')}; font-family: ${bim('font-ui')}; }

/* 宋体正文：18px / 2.05，避头尾 */
.bim-rd-prose {
  margin-top: 28px;
  font-family: var(--bimrd-ff, ${bim('font-reading')});
  line-height: 2.05;
  color: ${bim('ink')};
  text-align: justify;
  line-break: strict;
  hanging-punctuation: allow-end;
  overflow-wrap: break-word;
}
.bim-rd-prose p { margin: 0.5em 0; text-indent: 2em; }
.bim-rd-prose .bim-rd-noindent { text-indent: 0; }
.bim-rd-prose h2, .bim-rd-prose h3, .bim-rd-prose h4 { font-family: ${bim('font-reading')}; color: ${bim('ink')}; letter-spacing: 0.04em; }
.bim-rd-prose h2 { font-size: 1.2em; font-weight: 700; margin: 1.6em 0 0.6em; }
.bim-rd-prose h3 { font-size: 1.06em; font-weight: 700; margin: 1.4em 0 0.3em; }
.bim-rd-prose h4 { font-size: 1em; font-weight: 700; margin: 1.2em 0 0.2em; }
.bim-rd-prose > :first-child { margin-top: 0; }
/* 标题标签按层级不跳级（h1 下先 h2，INT Q5），外观按 md 原层级走 class */
.bim-rd-prose .bim-rd-hl2 { font-size: 1.2em; font-weight: 700; margin: 1.6em 0 0.6em; }
.bim-rd-prose .bim-rd-hl3 { font-size: 1.06em; font-weight: 700; margin: 1.4em 0 0.3em; }
.bim-rd-prose .bim-rd-hl4 { font-size: 1em; font-weight: 700; margin: 1.2em 0 0.2em; }
.bim-rd-prose > .bim-rd-hl2:first-child, .bim-rd-prose > .bim-rd-hl3:first-child, .bim-rd-prose > .bim-rd-hl4:first-child { margin-top: 0; }
.bim-rd-prose .bim-rd-gap { height: 0.6em; }
.bim-rd-entry { margin-top: 1.6em; }
.bim-rd-entry .bim-rd-entry-h { margin: 0 !important; font-size: 1.06em; }
.bim-rd-entry .bim-rd-entry-h a { color: inherit !important; text-decoration: none; }
.bim-rd-entry .bim-rd-entry-h a:hover { color: ${bim('accent')} !important; text-decoration: underline; text-underline-offset: 4px; }
.bim-rd-entry .bim-rd-sub { font-family: ${bim('font-ui')}; font-size: 13px; color: ${bim('meta-fg')}; text-indent: 0; margin: 0.2em 0 0; }
.bim-rd-entry .bim-rd-lbl { font-family: ${bim('font-ui')}; font-size: 0.72em; letter-spacing: 0.1em; color: ${bim('meta-fg')}; margin-right: 0.6em; }
.bim-rd-prose strong { font-weight: 700; }

/* 专名线：书名加波浪线，书名号隐去（仍可复制） */
.bim-rd-pn {
  text-decoration-line: underline; text-decoration-style: wavy;
  text-decoration-thickness: 1px; text-underline-offset: 0.32em;
  text-decoration-color: ${bim('quiet-fg')};
  text-decoration-skip-ink: none;
}
.bim-rd-pn + .bim-rd-pn { margin-inline-start: 0.14em; } /* 相邻书名线之间留缝 */

/* 竖排（预留）：只在宿主打开 allowVertical 时可切换 */
.bim-rd-vertical .bim-rd-prose {
  writing-mode: vertical-rl; max-height: calc(100vh - ${TOP} - var(--bimrd-bar-h) - 120px);
  overflow-x: auto; text-align: start;
}

.bim-rd-src { margin: 48px 0 0; font-size: 12px; line-height: 1.8; color: ${bim('meta-fg')}; font-family: ${bim('font-ui')}; }
.bim-rd-src .bim-rd-dot::before { content: "·"; margin: 0 0.5em; }
.bim-rd-src + .bim-rd-rev { margin-top: 4px; }
.bim-rd-pager { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-top: 48px; font-size: 14px; font-family: ${bim('font-ui')}; }
.bim-rd-pg {
  display: block; min-width: 0; margin: 0; padding: 14px 16px; text-align: left; font: inherit;
  border: 1px solid ${bim('rule')}; background: ${bim('bg')}; color: ${bim('ink')}; cursor: pointer;
}
button.bim-rd-pg:hover { border-color: ${bim('accent')}; }
.bim-rd-pg-next { text-align: right; }
.bim-rd-pg-end { cursor: default; font-size: 13px; color: ${bim('label-fg')}; background: none; border-style: dashed; }
.bim-rd-pgcap { display: block; font-size: 11.5px; color: ${bim('label-fg')}; }
.bim-rd-pg .bim-rd-pglabel { display: block; margin-top: 3px; font-size: 14.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
/* 长回目不能撑宽页面：两侧各占不超过一半，标题省略号截断（390 宽 scrollWidth 曾到 648） */
.bim-rd-pglabel { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bim-rd-refs { margin-top: 48px; font-size: 12px; line-height: 1.8; color: ${bim('meta-fg')}; font-family: ${bim('font-ui')}; }
.bim-rd-refs h2 { font-size: 12px; font-weight: 600; letter-spacing: 0.2em; margin: 0 0 6px; color: ${bim('meta-fg')}; }
.bim-rd-refs ol { margin: 0; padding-left: 1.6em; }

/* ── 返回阅读首页（overview#308） ── */
.bim-rd-back {
  flex: none; display: inline-flex; align-items: center; gap: 4px; min-height: 32px; padding: 0 2px;
  font-size: 13px; color: ${bim('quiet-fg')}; text-decoration: none; white-space: nowrap;
}
.bim-rd-back > span:first-child { font-size: 18px; line-height: 1; }
.bim-rd-back:hover { color: ${bim('accent')}; }

/* ── 手机底栏与底部抽屉（<860px，overview#308）：卷目／书影／字号／报告错字 ── */
.bim-rd-bb {
  position: fixed; left: 0; right: 0; bottom: 0; z-index: 35;
  display: flex; padding-bottom: env(safe-area-inset-bottom, 0px);
  background: color-mix(in srgb, ${bim('page-bg')} 96%, transparent); backdrop-filter: blur(8px);
  border-top: 1px solid ${bim('rule')};
}
.bim-rd-bb button {
  flex: 1; min-height: 56px; display: inline-flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px;
  margin: 0; padding: 6px 4px; border: 0; background: none; cursor: pointer;
  font: inherit; font-size: 12px; color: ${bim('quiet-fg')};
}
.bim-rd-bb button:hover, .bim-rd-bb button[aria-expanded="true"] { color: ${bim('accent')}; }
.bim-rd-bb-ic { display: inline-flex; align-items: center; justify-content: center; width: 16px; height: 16px; font-size: 14px; font-weight: 700; line-height: 1; }
.bim-rd-sheet-scrim { position: fixed; inset: 0; z-index: 54; background: ${bim('backdrop')}; }
.bim-rd-sheet {
  position: fixed; left: 0; right: 0; bottom: 0; z-index: 55; max-height: 80vh; overflow-y: auto;
  padding: 12px 16px calc(16px + env(safe-area-inset-bottom, 0px));
  background: ${bim('card-bg')}; border-top: 1px solid ${bim('rule')}; box-shadow: ${bim('shadow-dialog')};
}
.bim-rd-sheet-head { display: flex; align-items: center; gap: 8px; margin-bottom: 10px; font-size: 13px; letter-spacing: 0.15em; color: ${bim('meta-fg')}; }
.bim-rd-sheet-head .bim-rd-t { margin-left: auto; min-width: 44px; min-height: 44px; justify-content: center; letter-spacing: 0; }
.bim-rd-sheet-img { display: flex; flex-direction: column; gap: 8px; min-height: 40vh; }
.bim-rd-sheet-img .bim-rd-img-fig img { max-height: 60vh; }
@media ${READER_BOTTOM_BAR_QUERY} {
  .bim-rd[data-bb] .bim-rd-text { padding-bottom: calc(56px + 64px + env(safe-area-inset-bottom, 0px)); }
  /* 底栏上已有的，工具条上不再重复（目录、字号） */
  .bim-rd[data-bb] .bim-rd-bb-dup { display: none !important; }
  .bim-rd[data-bb] .bim-rd-tools .bim-rd-sep { display: none; }
  .bim-rd[data-bb] .bim-rd-grp-nav:not(:has(> :not(.bim-rd-bb-dup):not(.bim-rd-hide-narrow))) { display: none; }
  .bim-rd[data-bb] .bim-rd-grp-src { margin-left: 0; padding-left: 0; border-left: 0; }
}
@media (min-width: 860px) { .bim-rd-bb, .bim-rd-sheet, .bim-rd-sheet-scrim { display: none; } }

/* ── 右侧「阅读设置」侧栏（overview#463）：≥860px 是右栏，窄屏改走底栏的底部抽屉；分组 文字／标注／版面 ── */
.bim-rd-set {
  grid-column: 4; grid-row: 1;
  position: sticky; top: calc(${TOP} + var(--bimrd-bar-h));
  width: 264px; height: calc(100vh - ${TOP} - var(--bimrd-bar-h));
  overflow-y: auto; overscroll-behavior: contain;
  padding: 0 16px 40px;
  /* 比目录栏（灰）暖一档：纸色里调入一点暖黄，与页面同色系又能分出层次 */
  background: var(--bimrd-warm-bg);
  border-left: 1px solid ${bim('rule')};
}
.bim-rd-sp-top { position: sticky; top: 0; z-index: 1; display: flex; align-items: center; gap: 8px; padding: 16px 0 8px; min-height: 48px; background: var(--bimrd-warm-bg); font-size: 12px; letter-spacing: 0.15em; color: ${bim('meta-fg')}; }
.bim-rd-sp-top .bim-rd-t { margin-left: auto; letter-spacing: 0; }
.bim-rd-sp-g { padding: 12px 0 14px; border-bottom: 1px solid ${bim('rule')}; display: flex; flex-direction: column; align-items: flex-start; gap: 10px; font-size: 13px; color: ${bim('quiet-fg')}; }
.bim-rd-sp-g:last-child { border-bottom: 0; }
.bim-rd-sp-h { margin: 0; font-size: 11.5px; font-weight: 400; letter-spacing: 0.16em; color: ${bim('label-fg')}; }
.bim-rd-sp-row { align-self: stretch; display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 32px; }
.bim-rd-sp-l { color: ${bim('meta-fg')}; }
.bim-rd-sp-sel { margin: 0; min-height: 32px; padding: 0 6px; border: 1px solid ${bim('rule')}; border-radius: 4px; background: ${bim('card-bg')}; font: inherit; color: ${bim('ink')}; cursor: pointer; }
.bim-rd-sp-fs { display: inline-flex; align-items: center; gap: 12px; color: ${bim('ink')}; }
.bim-rd-sp-fs .bim-rd-t { min-width: 36px; min-height: 32px; justify-content: center; border: 1px solid ${bim('rule')}; }
.bim-rd-sp-tg { min-height: 32px; }
.bim-rd-sp .bim-rd-t[aria-pressed="true"] { background: var(--bimrd-on-bg); color: ${bim('ink')}; border-radius: 4px; padding: 6px 8px; }
.bim-rd-sp-fs .bim-rd-t:hover:not(:disabled) { border-color: var(--bimrd-warm); }
.bim-rd-sp .bim-rd-t { font-size: 13px; }
@media (max-width: 859px) {
  /* 没有底栏（bottomBar=false）时侧栏浮在右侧 */
  .bim-rd-set { position: fixed; z-index: 50; right: 0; top: 0; bottom: 0; height: auto; width: min(86vw, 300px); box-shadow: ${bim('shadow-dialog')}; }
}
.bim-rd-sheet { background: color-mix(in srgb, var(--bimrd-warm) 6%, ${bim('card-bg')}); }
.bim-rd-sheet .bim-rd-sp-g { border-bottom: 1px solid ${bim('rule')}; }
.bim-rd-sheet .bim-rd-sp-row, .bim-rd-sheet .bim-rd-sp-tg { min-height: 44px; }
.bim-rd-sheet .bim-rd-sp-sel { min-height: 44px; }
.bim-rd-sheet .bim-rd-sp-fs .bim-rd-t { min-width: 56px; min-height: 44px; font-size: 17px; }

/* ── 点击区 ≥44×44（INT Q4）：伪元素向外扩，按钮外观与排布不变；
      A− A+ 挨着，两边各扩约 10px 会叠在一起，所以二者之间多留 12px ── */
@media ${READER_COARSE_QUERY} {
  .bim-rd-tools .bim-rd-t, .bim-rd-bar .bim-rd-t, .bim-rd-toc-head .bim-rd-t { position: relative; }
  .bim-rd-tools .bim-rd-t::after, .bim-rd-bar .bim-rd-t::after, .bim-rd-toc-head .bim-rd-t::after {
    content: ""; position: absolute; left: 50%; top: 50%;
    width: max(100%, 44px); height: max(100%, 44px); transform: translate(-50%, -50%);
  }
  .bim-rd-tools .bim-rd-fs + .bim-rd-fs { margin-left: 12px; }
  .bim-rd-ver select { min-height: 44px; }
  .bim-rd-pager .bim-rd-pg { min-height: 44px; }
  .bim-rd-report-foot .bim-rd-rail-report { min-height: 44px; min-width: 44px; padding: 0 8px; }
}

/* ── 中屏以下：目录改抽屉 ── */
@media not all and ${READER_WIDE_QUERY} {
  .bim-rd-toc {
    position: fixed; z-index: 50; left: 0; top: 0; bottom: 0; height: auto;
    width: min(86vw, 320px);
    box-shadow: ${bim('shadow-dialog')};
  }
  .bim-rd[data-toc="auto"] .bim-rd-toc { display: none; }
  .bim-rd-toc-grip { display: none; }
  .bim-rd[data-toc="open"] .bim-rd-scrim {
    display: block; position: fixed; inset: 0; z-index: 45; background: ${bim('backdrop')};
  }
  .bim-rd-text { padding: 28px 32px 80px; }
}

/* ── 窄屏：书影收起，只留正文 ── */
@media ${READER_NARROW_QUERY} {
  .bim-rd-head { padding: 10px 12px 0; gap: 10px; }
  .bim-rd-bar { padding: 0 12px; gap: 10px; }
  .bim-rd-grp + .bim-rd-grp, .bim-rd-grp + .bim-rd-tools, .bim-rd-tools + .bim-rd-grp { margin-left: 0; padding-left: 0; border-left: 0; }
  .bim-rd-grp-primary { padding-left: 0 !important; }
  .bim-rd-primary { height: 34px; padding: 0 12px; }
  /* 窄屏有「文本」组或主按钮时，原繁简快捷开关让位（设置抽屉里照样有） */
  .bim-rd-bar:has(.bim-rd-grp-primary, .bim-rd-grp-src) .bim-rd-script-sw { display: none; }
  .bim-rd-grp-primary { margin-left: auto; }
  .bim-rd-ttl span, .bim-rd-hide-narrow { display: none !important; }
  /* 工具条放不下时（版本、自然段、标出作品链接都在）在条内左右滑，不撑宽页面 */
  .bim-rd-tools { gap: 10px; flex: 0 1 auto; min-width: 0; max-width: 100%; overflow-x: auto; scrollbar-width: none; }
  .bim-rd-tools::-webkit-scrollbar { display: none; }
  .bim-rd-ttl { flex: 1 1 72px; min-width: 72px; }
  .bim-rd-ver { min-width: 44px; min-height: 44px; justify-content: center; }
  .bim-rd-ver-short { display: inline; white-space: nowrap; }
  .bim-rd-ver select { position: absolute; inset: 0; width: 100%; max-width: none; opacity: 0; }
  .bim-rd-ver:focus-within { outline: 2px solid ${bim('accent')}; outline-offset: 2px; border-radius: 3px; }
  .bim-rd-tlabel { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
  .bim-rd-img { display: none !important; }
  .bim-rd-body { grid-template-columns: minmax(0, 1fr); }
  .bim-rd-text { grid-column: 1; padding: 20px 16px 64px; }
  .bim-rd-h1 { font-size: 20px; letter-spacing: 0.06em; }
  .bim-rd-prose { margin-top: 20px; }
}

/* ── 版式「界栏」（v4）：正文列框起来，目录栏与侧栏加分隔线。<html data-layout="boxed"> 才生效 ── */
:root[data-layout="boxed"] .bim-rd-col { border: ${bim('fr-bd')}; background: ${bim('fr-bg')}; padding: 28px clamp(20px, 3vw, 40px) 36px; }
:root[data-layout="boxed"] .bim-rd-toc { border-right: ${bim('fr-bd')}; }
:root[data-layout="boxed"] .bim-rd-views { border-bottom: 1px solid ${bim('fr-tab-bd')}; padding-bottom: 0; }
:root[data-layout="boxed"] .bim-rd-rail-card { background: ${bim('fr-bg')}; }
:root[data-layout="boxed"] .bim-rd-pg { background: ${bim('fr-bg')}; }

/* ── 配色「墨」：主色与正文对比不到 3:1，行内链接加下划线（条目名、参考文献、来源） ── */
:root[data-theme="ink"] :is(.bim-rd-entry-h a, .bim-rd-link, .bim-rd-prose a, .bim-rd-meta a) {
  text-decoration: underline; text-decoration-color: color-mix(in srgb, currentColor 45%, transparent); text-underline-offset: 3px;
}
/* 墨下「已开启」的工具条按钮（自然段、专名线、书影、当前语言）不能只靠颜色：加下划线 */
:root[data-theme="ink"] .bim-rd-t[aria-pressed="true"], :root[data-theme="ink"] .bim-rd-t[aria-current="true"] {
  text-decoration: underline; text-underline-offset: 4px; text-decoration-thickness: 2px;
}

/* ── 古籍 WebGL 透视矫正对读与外挂标点 (interactive_warp) ── */
.bim-rd[data-warp="true"] .bim-rd-img {
  width: clamp(300px, 32vw, 560px);
  padding: 16px 0 16px 20px;
}
.bim-rd[data-warp="true"] .bim-rd-text {
  padding: 32px 48px 96px 40px;
}
.bim-rd[data-warp="true"] .bim-rd-col {
  max-width: 50em;
}

.guji-warp-wrapper {
  position: relative;
  display: block;
  user-select: none;
  background: ${bim('warp-bg')};
  box-shadow: ${bim('warp-box-shadow')};
  max-height: 100%;
  max-width: 100%;
}
.guji-warp-wrapper canvas {
  display: block;
  width: 100%;
  height: 100%;
}
.guji-warp-wrapper svg {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  pointer-events: auto;
}
.guji-text-pane-content {
  flex: 1;
  min-height: 0;
  overflow: auto;
  background: ${bim('bg')};
  border-radius: 6px;
  padding: 20px 24px;
  box-sizing: border-box;
}
.guji-text-reflow-view {
  width: 100%;
  /* 随字号走：与外层 .bim-rd-col 同为 50em，不再卡死窄宽度（宽屏时两侧留白过大）；--bimrd-fs 未设时 18px（同 DEFAULT_FONT_SIZE；原先写死 20px，字号设置对它无效） */
  max-width: 50em;
  margin: 0 auto;
  font-size: var(--bimrd-fs, 18px);
  user-select: text;
}
.guji-reflow-paragraph {
  margin: 0 0 1.1em 0;
  text-indent: 2.16em;
  font-family: var(--bimrd-ff, var(--bim-font-serif, "Songti SC", "STSong", "SimSun", "Noto Serif CJK SC", serif));
  font-size: 1em; /* 继承 .guji-text-reflow-view 的 --bimrd-fs，字号设置才生效 */
  letter-spacing: 0.02em;
  color: ${bim('ink')};
  text-align: justify;
}
.guji-reflow-paragraph.guji-reflow-heading {
  /* 选择器写两个类：压过 .bim-rd-prose h2 之类（0,1,1） */
  text-indent: 0;
  text-align: left;
  font-family: var(--bimrd-ff, var(--bim-font-serif, "Songti SC", "STSong", "SimSun", "Noto Serif CJK SC", serif));
  color: ${bim('ink')};
  font-weight: 700;
  margin: 1.6em 0 0.8em;
  scroll-margin-top: 96px;
}
.guji-reflow-heading.guji-reflow-h1 { font-size: 1.28em; letter-spacing: 0.08em; }
.guji-reflow-heading.guji-reflow-h2 { font-size: 1.12em; letter-spacing: 0.05em; }
.guji-reflow-heading.guji-reflow-h3 { font-size: 1em; letter-spacing: 0.02em; margin: 1.3em 0 0.65em; }
.guji-reflow-heading.guji-reflow-h4, .guji-reflow-heading.guji-reflow-h5, .guji-reflow-heading.guji-reflow-h6 { font-size: 1em; letter-spacing: 0.02em; font-weight: 600; margin: 1.1em 0 0.55em; }
/* 原地编辑（ReaderTextEditor）：排版同阅读版面，只加打字的提示；竖排随外层 .bim-rd-prose */
.bim-rd-edit-p {
  white-space: pre-wrap;
  outline: none;
  border-radius: 3px;
  caret-color: ${bim('accent')};
  cursor: text;
  -webkit-user-modify: read-write-plaintext-only;
}
.bim-rd-edit-p:hover { box-shadow: 0 0 0 1px ${bim('rule')}; }
.bim-rd-edit-p:focus { box-shadow: 0 0 0 1px ${bim('accent')}; }
.bim-rd-edit-p[data-edited] { background: ${bim('mark-bg')}; }
.bim-rd-prose .bim-rd-edit-hint {
  margin: 0 0 1.2em; padding: 8px 12px; border-left: 3px solid ${bim('accent')}; border-radius: 0 4px 4px 0;
  background: ${bim('flag-bg')}; color: ${bim('ink')}; font: 13px/1.7 ${bim('font-ui')}; letter-spacing: 0;
  writing-mode: horizontal-tb; text-indent: 0;
}
/* 编辑中：正文列加一道细框，一眼看出这块能改 */
.bim-rd-editing { position: relative; }
.bim-rd-editing .guji-text-reflow-view { box-shadow: 0 0 0 1px ${bim('rule')}; border-radius: 4px; padding: 4px 10px; }
.guji-text-scroll-v {
  writing-mode: vertical-rl;
  text-orientation: upright;
  height: 100%;
  width: max-content;
  min-width: 100%;
  padding: 10px 16px;
  box-sizing: border-box;
}
.guji-text-col {
  display: inline-block;
  vertical-align: top;
  font-family: var(--bimrd-ff, var(--bim-font-serif, "Songti SC", "STSong", "SimSun", "Noto Serif CJK SC", serif));
  font-size: calc(var(--bimrd-fs, 18px) * 1.08);
  letter-spacing: 0;
  margin-left: 18px;
  user-select: text;
}
.guji-text-char {
  display: inline;
  cursor: text;
  padding: 0;
  margin: 0;
  transition: background-color 0.15s ease;
}
.guji-text-punct {
  display: inline;
  color: ${bim('meta-fg')};
  font-family: -apple-system, var(--bim-font-serif, "Songti SC", "STSong", serif);
  font-weight: 500;
  user-select: text;
}
.guji-text-pane-content ::selection {
  background: ${bim('selection-bg')};
  color: inherit;
}
.guji-text-char.bim-cd { position: relative; border-radius: 2px; }
.guji-text-char.bim-cd-accent { background-color: ${bim('accent-bg')}; }
.guji-text-char.bim-cd-warn { background-color: ${bim('highlight-bg')}; }
.guji-text-char.bim-cd-muted { color: ${bim('meta-fg')}; }
.guji-text-char.bim-cd-add { background-color: ${bim('check-fine-bg')}; color: ${bim('check-fine-fg')}; }
.guji-text-char.bim-cd-omit { background-color: ${bim('danger-soft-bg')}; color: ${bim('danger')}; }
.guji-text-char.bim-cd-ul-solid { text-decoration: underline; text-underline-offset: 0.2em; }
.guji-text-char.bim-cd-ul-dotted { text-decoration: underline dotted; text-underline-offset: 0.2em; }
.guji-text-char.bim-cd-ul-dashed { text-decoration: underline dashed; text-underline-offset: 0.2em; }
.guji-text-char[data-cd-custom] { background-color: var(--cd-bg, transparent); color: var(--cd-fg, inherit); }
.guji-text-char.bim-cd-ul-wavy { text-decoration: underline wavy; text-underline-offset: 0.2em; }
.guji-text-char[data-cd-focus] { outline: 2px solid ${bim('accent')}; outline-offset: 1px; }
/* 下标与字后插入的小字走伪元素：不进 textContent，复制、选区文本不带它们 */
.guji-text-char[data-cd-sub]::before { content: attr(data-cd-sub); position: absolute; right: -0.1em; bottom: -0.55em; font-size: 0.45em; color: ${bim('meta-fg')}; pointer-events: none; }
.bim-cd-ins::after { content: attr(data-cd-ins); font-size: 0.55em; color: ${bim('check-fine-fg')}; vertical-align: sub; }
.guji-text-char.is-selected {
  background-color: ${bim('selection-bg')};
  border-radius: 2px;
}
.guji-text-char.is-hovered {
  background-color: ${bim('row-hover-bg')};
}
.guji-text-char.is-sub {
  font-size: 0.8em;
  opacity: 0.9;
}
/* 原件字级旁注（guji-format spec/02 §4.3–4.4，overview#517）：缺字段时一个类都不带，渲染与旧版一致 */
.guji-text-char.is-solo { font-size: 0.8em; opacity: 0.9; } /* 单行小注：和夹注同样缩小，但不是双行 */
.guji-text-char.is-ring { border: 1px solid currentColor; padding: 0 0.12em; margin: 0 0.06em; } /* 圈（标注层 frame/circle）：单字成圆，多字成药丸形 */
.guji-text-char.is-ring[data-ring="o"] { border-radius: 50%; }
.guji-text-char.is-ring[data-ring="f"] { border-radius: 999px 0 0 999px; border-right: 0; margin-right: 0; padding-right: 0.04em; }
.guji-text-char.is-ring[data-ring="m"] { border-radius: 0; border-left: 0; border-right: 0; margin: 0; padding: 0 0.04em; }
.guji-text-char.is-ring[data-ring="l"] { border-radius: 0 999px 999px 0; border-left: 0; margin-left: 0; padding-left: 0.04em; }
/* 画框模式（frameStyle=box）：书名框（八角，切角）与方框（直角）。每字自带上下边线；首字补左边、末字补右边，行首行尾断开处不封口。
   线、切角都用 background 画（颜色取字色），不占位、不影响选字复制。--bx＝切角边长 */
.guji-text-char.is-box { --bx: 0.28em; --bl: currentColor; padding: 0 0.04em; background-repeat: no-repeat; box-decoration-break: clone; }
.guji-text-char.is-box[data-box="q"] { --bx: 0em; }
.guji-text-char.is-box { background-image: linear-gradient(var(--bl), var(--bl)), linear-gradient(var(--bl), var(--bl)); background-size: 100% 1px, 100% 1px; background-position: 0 0, 0 100%; }
.guji-text-char.is-box[data-boxp="f"], .guji-text-char.is-box[data-boxp="o"] { padding-left: 0.2em; }
.guji-text-char.is-box[data-boxp="l"], .guji-text-char.is-box[data-boxp="o"] { padding-right: 0.2em; }
.guji-text-char.is-box[data-box="q"][data-boxp="f"], .guji-text-char.is-box[data-box="q"][data-boxp="o"] {
  background-image: linear-gradient(var(--bl), var(--bl)), linear-gradient(var(--bl), var(--bl)), linear-gradient(var(--bl), var(--bl));
  background-size: 100% 1px, 100% 1px, 1px 100%; background-position: 0 0, 0 100%, 0 0;
}
.guji-text-char.is-box[data-box="q"][data-boxp="l"], .guji-text-char.is-box[data-box="q"][data-boxp="o"] {
  background-image: linear-gradient(var(--bl), var(--bl)), linear-gradient(var(--bl), var(--bl)), linear-gradient(var(--bl), var(--bl));
  background-size: 100% 1px, 100% 1px, 1px 100%; background-position: 0 0, 0 100%, 100% 0;
}
.guji-text-char.is-box[data-box="q"][data-boxp="o"] {
  background-image: linear-gradient(var(--bl), var(--bl)), linear-gradient(var(--bl), var(--bl)), linear-gradient(var(--bl), var(--bl)), linear-gradient(var(--bl), var(--bl));
  background-size: 100% 1px, 100% 1px, 1px 100%, 1px 100%; background-position: 0 0, 0 100%, 0 0, 100% 0;
}
/* 八角：左端（首字）上下两个切角 + 竖边；右端（末字）同理；单字两端都有。上下横边缩进一个切角，接在斜边上 */
.guji-text-char.is-box[data-box="s"][data-boxp="f"] {
  background-image:
    linear-gradient(to bottom right, transparent calc(50% - 0.6px), var(--bl) calc(50% - 0.6px), var(--bl) calc(50% + 0.6px), transparent calc(50% + 0.6px)),
    linear-gradient(to top right, transparent calc(50% - 0.6px), var(--bl) calc(50% - 0.6px), var(--bl) calc(50% + 0.6px), transparent calc(50% + 0.6px)),
    linear-gradient(var(--bl), var(--bl)), linear-gradient(var(--bl), var(--bl)), linear-gradient(var(--bl), var(--bl));
  background-size: var(--bx) var(--bx), var(--bx) var(--bx), calc(100% - var(--bx)) 1px, calc(100% - var(--bx)) 1px, 1px calc(100% - 2 * var(--bx));
  background-position: 0 0, 0 100%, 100% 0, 100% 100%, 0 var(--bx);
}
.guji-text-char.is-box[data-box="s"][data-boxp="l"] {
  background-image:
    linear-gradient(to top right, transparent calc(50% - 0.6px), var(--bl) calc(50% - 0.6px), var(--bl) calc(50% + 0.6px), transparent calc(50% + 0.6px)),
    linear-gradient(to bottom right, transparent calc(50% - 0.6px), var(--bl) calc(50% - 0.6px), var(--bl) calc(50% + 0.6px), transparent calc(50% + 0.6px)),
    linear-gradient(var(--bl), var(--bl)), linear-gradient(var(--bl), var(--bl)), linear-gradient(var(--bl), var(--bl));
  background-size: var(--bx) var(--bx), var(--bx) var(--bx), calc(100% - var(--bx)) 1px, calc(100% - var(--bx)) 1px, 1px calc(100% - 2 * var(--bx));
  background-position: 100% 0, 100% 100%, 0 0, 0 100%, 100% var(--bx);
}
.guji-text-char.is-box[data-box="s"][data-boxp="o"] {
  background-image:
    linear-gradient(to bottom right, transparent calc(50% - 0.6px), var(--bl) calc(50% - 0.6px), var(--bl) calc(50% + 0.6px), transparent calc(50% + 0.6px)),
    linear-gradient(to top right, transparent calc(50% - 0.6px), var(--bl) calc(50% - 0.6px), var(--bl) calc(50% + 0.6px), transparent calc(50% + 0.6px)),
    linear-gradient(to top right, transparent calc(50% - 0.6px), var(--bl) calc(50% - 0.6px), var(--bl) calc(50% + 0.6px), transparent calc(50% + 0.6px)),
    linear-gradient(to bottom right, transparent calc(50% - 0.6px), var(--bl) calc(50% - 0.6px), var(--bl) calc(50% + 0.6px), transparent calc(50% + 0.6px)),
    linear-gradient(var(--bl), var(--bl)), linear-gradient(var(--bl), var(--bl)), linear-gradient(var(--bl), var(--bl)), linear-gradient(var(--bl), var(--bl));
  background-size: var(--bx) var(--bx), var(--bx) var(--bx), var(--bx) var(--bx), var(--bx) var(--bx), calc(100% - 2 * var(--bx)) 1px, calc(100% - 2 * var(--bx)) 1px, 1px calc(100% - 2 * var(--bx)), 1px calc(100% - 2 * var(--bx));
  background-position: 0 0, 0 100%, 100% 0, 100% 100%, var(--bx) 0, var(--bx) 100%, 0 var(--bx), 100% var(--bx);
}
.guji-text-char.is-lacuna { color: ${bim('meta-fg')}; border: 1px dashed currentColor; border-radius: 2px; padding: 0 0.08em; } /* 阙文：虚线框□ */
.guji-text-char.is-pending { cursor: help; text-decoration: underline dotted; text-underline-offset: 0.2em; } /* 待审格（char v0.4 pending_reason）：机器给了字的加点线下划线，没给字的同阙文虚线框；悬停出原因 */
.guji-text-char.is-unk { color: ${bim('meta-fg')}; border: 1px dashed currentColor; border-radius: 2px; padding: 0 0.08em; cursor: help; } /* 无法识别字（char v0.5 unk）：显示「？」，虚线框，悬停出部件描述 */
.guji-text-char.is-lacuna.has-guess { cursor: help; } /* 阙文带推测字（char v0.2 guess_c）：样式同阙文，悬停出推测字 */
.guji-text-char.is-guess { color: ${bim('meta-fg')}; text-decoration: underline dotted; text-underline-offset: 0.2em; } /* 残字：灰字加点线 */
.guji-text-char.is-zi { border: 1px solid color-mix(in srgb, currentColor 40%, transparent); border-radius: 2px; padding: 0 0.12em; margin: 0 0.05em; } /* 组字：细框，同 .bim-zi */
/* 图片格（char v0.3 fig，spec/02 §4.7）：一字宽（连占 n 格宽 n 字）的内嵌图，缩到一字高内、居中；原字 □ 透明保留（选区、复制仍按格位） */
.guji-text-char.is-fig { position: relative; display: inline-block; width: calc(var(--guji-fig-n, 1) * 1em); height: 1em; vertical-align: -0.12em; text-align: center; }
.guji-text-char.is-fig.is-fig-cont { width: 0; overflow: hidden; }
.guji-text-char.is-fig .guji-fig-glyph { color: transparent; }
.guji-fig-img { position: absolute; inset: 0; margin: auto; max-width: 100%; max-height: 100%; width: auto; height: auto; user-select: none; }
.guji-fig-img.is-svg { background-color: currentColor; -webkit-mask: var(--guji-fig-src) center / contain no-repeat; mask: var(--guji-fig-src) center / contain no-repeat; width: 100%; height: 100%; }
/* 取不到图：显示 〔图：说明〕 小标签，不显示裸 □ */
.guji-text-char.is-fig.is-fig-missing { width: auto; height: auto; vertical-align: baseline; }
.guji-text-char.is-fig.is-fig-missing .guji-fig-glyph { display: none; }
.guji-fig-missing { color: ${bim('meta-fg')}; font-size: 0.7em; border: 1px dashed currentColor; border-radius: 2px; padding: 0 0.3em; white-space: nowrap; }
/* 插图块（char v0.3 图列）：占满正文栏，最大高度一屏，下附说明 */
.guji-fig-block { display: block; margin: 1.2em 0; text-align: center; }
.guji-fig-block .guji-fig-img.is-block { position: static; display: inline-block; max-width: 100%; max-height: 90vh; margin: 0 auto; }
.guji-fig-block .guji-fig-img.is-svg { position: static; display: inline-block; width: min(100%, 40em); height: auto; }
.guji-fig-caption { margin-top: 0.4em; color: ${bim('meta-fg')}; font-size: 0.8em; }
.guji-fig-block .guji-fig-missing { display: inline-block; padding: 1em 2em; }
/* 缺页：文字版注记一行（与正文区分）、书影占位卡（灰底） */
.guji-gap-note { margin: 1.2rem auto; padding: 0.5em 1em; max-width: 32em; text-align: center; font-size: 0.82rem; letter-spacing: 0.04em; color: ${bim('meta-fg')}; background: ${bim('rule')}; border: 1px dashed ${bim('meta-fg')}; border-radius: 6px; font-family: var(--bim-font-ui, inherit); }
.bim-fx-gap { flex: 1; min-height: 0; display: flex; align-items: center; justify-content: center; padding: 16px; }
.bim-fx-gap-card { width: min(100%, 360px); aspect-ratio: 3 / 4; max-height: 100%; box-sizing: border-box; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 0.6em; padding: 1.5em; text-align: center; color: ${bim('meta-fg')}; background: ${bim('rule')}; border: 1px dashed ${bim('meta-fg')}; border-radius: 8px; }
.bim-fx-gap-card b { font-size: 1.5rem; letter-spacing: 0.3em; margin-right: -0.3em; }
.bim-fx-gap-card span { font-size: 0.9rem; }
.bim-fx-gap-card small { font-size: 0.75rem; opacity: 0.8; }
/* 夜间：刻本黑字白底的像素图反色；SVG 已用 currentColor。站点还没有夜间主题，约定宿主在 <html> 上设 data-color-scheme="dark"（或 data-theme="night"） */
:root[data-color-scheme="dark"] .guji-fig-img[data-raster], :root[data-theme="night"] .guji-fig-img[data-raster] { filter: invert(1) hue-rotate(180deg); }
/* 抬头（is-raised／data-raised）：横排重排里不做位移——原件的“高一格”在重排后只会显成首字偏高；类名和属性保留给结构识别 */
.guji-text-blank-col { display: inline-block; width: 1em; height: 1px; } /* 空列：一格宽的空位 */
.bim-rd-badge-warp {
  display: inline-flex;
  align-items: center;
  font-size: 11px;
  padding: 2px 6px;
  border-radius: 4px;
  background: ${bim('warp-badge-bg')};
  color: ${bim('warp-badge-fg')};
  border: 1px solid ${bim('warp-badge-bd')};
  font-weight: 600;
  letter-spacing: 0.05em;
  margin-left: 6px;
}

/* ── 手机：正文两侧不留白（放在对读、界栏规则之后才压得过它们） ── */
@media ${READER_NARROW_QUERY} {
  .bim-rd-text, .bim-rd[data-warp="true"] .bim-rd-text { padding-left: 0; padding-right: 0; }
  .bim-rd-col, :root[data-layout="boxed"] .bim-rd-col { padding-left: 14px; padding-right: 14px; }
  :root[data-layout="boxed"] .bim-rd-col { border-left: 0; border-right: 0; }
  .guji-text-pane-content { padding-left: 0; padding-right: 0; border-radius: 0; }
}
/* 页指示箭头只为对照书影：书影栏收起或手机上（书影栏不出）都不画 */
.bim-rd:not([data-img="open"]) .guji-page-indicator { display: none; }
.guji-page-indicator { opacity: 0.55; transition: opacity 0.15s; outline: none; }
.guji-page-indicator:hover, .guji-page-indicator:focus-visible { opacity: 1; }
.guji-page-indicator:focus-visible { outline: 2px solid ${bim('accent')}; outline-offset: 1px; border-radius: 3px; }
@media ${READER_NARROW_QUERY} { .guji-page-indicator { display: none; } }
`;
