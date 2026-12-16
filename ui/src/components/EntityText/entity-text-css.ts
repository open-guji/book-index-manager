/**
 * 实体标注样式（class 前缀 bim-et-）。颜色一律走 --bim-*，跟随详情页 / 阅读器主题。
 *
 * - 书名（work）：波浪线，与阅读器 `.bim-rd-pn` 同一画法（书名号样式）；
 * - 人名、地名、官职、朝代等：单线专名线（地名原为双线，overview#503 改成正常单横线）；
 * - 已收录的实体是链接，悬停 / 聚焦时线条转朱色并弹出摘要卡。
 */
import { bim } from '../../styles/tokens';

export const ENTITY_TEXT_CSS = `
.bim-et-w { position: relative; display: inline; }
.bim-et {
  color: inherit; text-decoration-line: underline;
  text-decoration-thickness: 1px; text-underline-offset: 0.32em;
  text-decoration-color: ${bim('quiet-fg')};
  text-decoration-skip-ink: none;
}
.bim-et-work { text-decoration-style: wavy; }
.bim-et-people, .bim-et-place, .bim-et-office, .bim-et-collective, .bim-et-dynasty, .bim-et-reign, .bim-et-other { text-decoration-style: solid; }
.bim-et-w + .bim-et-w { margin-inline-start: 0.14em; } /* 相邻专名线之间留缝，不连成一条 */
.bim-et-nu, a.bim-et-nu:hover, a.bim-et-nu:focus-visible { text-decoration-line: none; }
a.bim-et { cursor: pointer; }
a.bim-et:hover, a.bim-et:focus-visible, .bim-et-w[data-active] > .bim-et { color: ${bim('accent')}; text-decoration-color: ${bim('accent')}; }
a.bim-et:focus-visible { outline: 2px solid ${bim('accent')}; outline-offset: 2px; border-radius: 2px; }
.bim-et-sr {
  position: absolute !important; width: 1px; height: 1px; padding: 0; margin: -1px;
  overflow: hidden; clip: rect(0 0 0 0); clip-path: inset(50%); white-space: nowrap; border: 0;
}
.bim-et-card {
  position: absolute; z-index: 30; top: calc(100% + 6px); left: 0;
  display: block; box-sizing: border-box; width: max-content; max-width: min(300px, 80vw);
  padding: 10px 12px; text-align: left; text-indent: 0; white-space: normal;
  writing-mode: horizontal-tb;
  background: ${bim('card-bg')}; color: ${bim('ink')};
  border: 1px solid ${bim('rule')}; border-radius: 6px; box-shadow: ${bim('shadow-summary')};
  font-family: ${bim('font-ui')}; font-size: 13px; line-height: 1.6; font-weight: normal;
}
.bim-et-card[data-align="end"] { left: auto; right: 0; }
.bim-et-card-k { display: block; font-size: 11px; letter-spacing: 0.1em; color: ${bim('label-fg')}; }
.bim-et-card-t { display: block; font-family: ${bim('font-serif')}; font-size: 15px; color: ${bim('ink')}; }
.bim-et-card-y { display: block; font-family: ${bim('font-serif')}; font-size: 15px; color: ${bim('ink')}; font-weight: 600; }
.bim-et-card-m { display: block; color: ${bim('meta-fg')}; }
.bim-et-card-d {
  display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; overflow: hidden;
  margin-top: 4px; color: ${bim('body-fg')};
}
.bim-et-multi { cursor: pointer; outline: none; }
.bim-et-multi:focus-visible { outline: 2px solid ${bim('accent')}; outline-offset: 2px; border-radius: 2px; }
.bim-et-multi:hover, .bim-et-multi:focus-visible { color: ${bim('accent')}; text-decoration-color: ${bim('accent')}; }
.bim-et-card-multi { width: min(340px, 86vw); max-width: none; max-height: min(60vh, 420px); overflow-y: auto; padding: 8px 12px 4px; }
.bim-et-row { display: block; padding: 8px 0 6px; border-top: 1px solid ${bim('rule')}; }
.bim-et-card-k + .bim-et-row { margin-top: 4px; }
.bim-et-row-t { display: flex; align-items: baseline; gap: 6px; flex-wrap: wrap; }
.bim-et-row-p { font-family: ${bim('font-serif')}; color: ${bim('accent')}; font-size: 13px; }
.bim-et-row-k { font-size: 11px; letter-spacing: 0.1em; color: ${bim('label-fg')}; }
.bim-et-dense .bim-et-row { display: flex; align-items: baseline; flex-wrap: wrap; column-gap: 8px; padding: 6px 0; }
.bim-et-dense .bim-et-row-t { flex: 0 0 auto; }
.bim-et-dense .bim-et-card-d { display: none; }
.bim-et-dense .bim-et-card-a { margin: 0 0 0 auto; }
.bim-et-card-d2 { -webkit-line-clamp: 2; }
.bim-et-card-s { display: block; color: ${bim('hint-fg')}; }
.bim-et-card-a { display: block; margin-top: 6px; color: ${bim('accent')}; text-decoration: none; }
.bim-et-card-a:hover, .bim-et-card-a:focus-visible { text-decoration: underline; }
/* 触屏：点专名／书名打开的卡是贴底面板（手机无悬停，浮在词旁的小卡遮字、链接难点）。
   fixed 定位：阅读页分页容器已对含卡的页关掉 content-visibility，不会裁掉它 */
.bim-et-card[data-sheet] {
  position: fixed; z-index: 200; top: auto; left: 8px; right: 8px; width: auto; max-width: none;
  bottom: calc(8px + env(safe-area-inset-bottom, 0px));
  max-height: min(50vh, 420px); overflow-y: auto; overscroll-behavior: contain;
  padding: 14px 16px 6px; font-size: 15px; border-radius: 12px;
  box-shadow: ${bim('shadow-summary')};
}
.bim-et-card[data-sheet] .bim-et-card-k { padding-right: 44px; }
.bim-et-card[data-sheet] .bim-et-card-t { font-size: 17px; }
.bim-et-card[data-sheet] .bim-et-card-d { -webkit-line-clamp: 5; }
.bim-et-card[data-sheet] .bim-et-card-a {
  box-sizing: border-box; min-height: 44px; margin: 10px 0 8px; padding: 10px 12px;
  display: flex; align-items: center; justify-content: center;
  border: 1px solid ${bim('accent')}; border-radius: 8px; font-size: 15px;
}
/* 合称面板：每条目一行，「查看详情」缩成标题行右端的按钮，两三条不必滚动 */
.bim-et-card-multi[data-sheet] .bim-et-row { display: grid; grid-template-columns: 1fr auto; align-items: center; column-gap: 10px; padding: 10px 0 8px; }
.bim-et-card-multi[data-sheet] .bim-et-row-t { grid-column: 1; grid-row: 1; }
.bim-et-card-multi[data-sheet] .bim-et-row > .bim-et-card-a { grid-column: 2; grid-row: 1; margin: 0; padding: 6px 12px; min-height: 40px; white-space: nowrap; }
.bim-et-card-multi[data-sheet] .bim-et-row > :not(.bim-et-row-t):not(.bim-et-card-a) { grid-column: 1 / -1; }
.bim-et-card-multi[data-sheet] .bim-et-card-k + .bim-et-row { margin-top: 6px; }
.bim-et-card.bim-et-dense[data-sheet] .bim-et-card-a { margin: 0 0 0 auto; padding: 6px 14px; min-height: 40px; }
.bim-et-card-x {
  position: absolute; top: 2px; right: 2px; width: 44px; height: 44px; padding: 0;
  display: flex; align-items: center; justify-content: center;
  background: none; border: 0; color: ${bim('label-fg')}; font-size: 26px; line-height: 1; cursor: pointer;
}
@media (prefers-reduced-motion: no-preference) {
  .bim-et-card { animation: bim-et-in 120ms ease-out; }
  @keyframes bim-et-in { from { opacity: 0; transform: translateY(-2px); } to { opacity: 1; transform: none; } }
  .bim-et-card[data-sheet] { animation: bim-et-up 160ms ease-out; }
  @keyframes bim-et-up { from { opacity: 0; transform: translateY(12px); } to { opacity: 1; transform: none; } }
}
`;
