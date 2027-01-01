/**
 * 阅读器外壳：整理本与全文共用。
 *
 *   ┌ 工具条（吸顶）：书名 · 副题 ……… 版本▾ │ 目录  书影 │ 繁简 │ A− A+ │ 自然段 专名线 ┐
 *   ├ 目录（侧栏/抽屉）┬ 书影 ┬ 正文 ─────────────────────────────────────────┤
 *
 * - 书影在正文左边（阅读习惯，2026-09-28 定）；没有影像时默认收起，工具条上仍可点开看占位；
 * - 目录：宽屏（≥1100px）是可收起的侧栏，默认展开；更窄时是抽屉，默认收起，选卷后自动合上；
 * - 窄屏（≤719px）书影区不显示，只留正文；
 * - 工具条只用文字与图标，不画按钮外框；
 * - 第一个可聚焦元素是「跳到正文」，目录内部用游走 tabindex（只有当前卷进 Tab 序列）；
 * - 同一 owner 有多份全文时，工具条最前面是「版本」下拉框（overview#235）：默认选 primary，
 *   正文末尾的出处与授权跟着所选版本变；切换后回到新版本的第一卷。组件不改 URL，由宿主处理；
 * - 窄屏与触屏上工具条按钮的点击区用伪元素扩到 44×44，外观不变（INT Q4）；
 * - 工具条最左可放「‹ 阅读」回阅读首页（`backHref`，overview#308）；
 * - <860px（右栏藏起来以后）屏幕底部固定一条底栏：卷目／书影／字号／报告错字，书影与字号点开是底部抽屉
 *   （overview#308）。底栏挂载后按视口宽度出，服务端不渲染（它是 fixed 定位，不影响版面）。
 *
 * 正文内容（卷名、元数据行、宋体正文）由调用方作为 children 传入，
 * 偏好（字号、自然段、专名线）由调用方用 `useReaderPrefs` 持有后传进来——调用方渲染正文要用。
 */
import React, { useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from 'react';
import { LocaleContext } from '../../i18n/context';
import { useI18n } from '../../i18n/use-i18n';
import { READER_BOTTOM_BAR_QUERY, READER_CSS, READER_WIDE_QUERY } from './reader-css';
import { ReaderToc } from './ReaderToc';
import { ImagePanel } from './ImagePanel';
import { FONT_SIZE_STEPS, DEFAULT_FONT_SIZE, READER_FONT_FAMILIES, readerFontStack, stepFontSize } from './prefs';
import type { ReaderPrefs, ReaderFontFamily, ProperNameMode, QuoteStyle, BookTitleStyle, ReaderScriptMode, BanxinMode } from './prefs';
import { pickReaderVersion, readerVersionOptionLabel } from './versions';
import type { ReaderImageOverlay, ReaderPageImage, ReaderReportContext, ReaderTocItem, ReaderVersion } from './types';

const TOC_W_KEY = 'bim-rd-toc-w';
const TOC_W_DEFAULT = 248;
const TOC_W_MIN = 180;
const TOC_W_MAX = 520;

export type PanelState = 'auto' | 'open' | 'closed';

export interface ReaderShellPluginSetting {
    key: string;
    group: string;
    title?: React.ReactNode;
    node: React.ReactNode;
}

export interface ReaderShellProps {
    /** 工具条左侧：书名 */
    title?: React.ReactNode;
    /** 工具条左侧：书名后的小字（作者、「整理本」等） */
    subtitle?: React.ReactNode;
    /** 工具条左侧：书名后的作者行（「〔南宋〕陈振孙 撰」）；数据里没有就不传 */
    byline?: React.ReactNode;
    /** 工具条左侧：当前卷（「卷1　易类」），前面自动加分隔点 */
    current?: React.ReactNode;
    /** 显示「标出作品链接」勾选（当前卷里有可链到作品的条目时才有意义） */
    workLinkToggle?: boolean;
    /** 正文右侧的栏（≥860px 才显示；窄了就藏起来）：宿主给内容，壳负责定位与吸顶 */
    rail?: React.ReactNode;
    /**
     * 右栏底部「报告错字」。给了才显示；点击时回传当前卷、位置锚点与选中文字，
     * 宿主据此打开现有的反馈入口（壳不发请求）。宿主要补书名、条目 id 自己加。
     */
    onReportError?: (ctx: ReaderReportContext) => void;
    /** 正文末尾页脚里的「最近校订」日期（如 `2026-09-12`）；数据里没有就不传，不显示 */
    revisedAt?: string;
    /** 工具条最左「‹ 阅读」的地址（回阅读首页）；不给不出 */
    backHref?: string;
    /** 返回链接的文字，默认「阅读」 */
    backLabel?: string;
    /** <860px 时的手机底栏（卷目／书影／字号／报告错字），默认开 */
    bottomBar?: boolean;

    toc: ReaderTocItem[];
    activeKey: string | null;
    /** 目录里高亮哪一项；缺省同 `activeKey`。带标题目录时是当前读到的标题，`activeKey` 仍是当前卷（翻卷器用） */
    tocActiveKey?: string | null;
    onSelect: (key: string) => void;
    /** 目录顶上的附加内容（整理本的跨卷搜索框） */
    tocHeader?: React.ReactNode;
    /** 目录标题，如「目录 · 22 卷」 */
    tocCaption?: React.ReactNode;

    /** 当前卷的书影；null / 空数组 = 没有影像 */
    images?: ReaderPageImage[] | null;
    imagesLoading?: boolean;
    renderImageOverlay?: ReaderImageOverlay;
    /** 缺页（`adaptGaps` 的结果）：窄屏书影抽屉里翻页多一步占位卡；宽屏的书影栏由宿主的 customImagePanel 自己处理 */
    gaps?: readonly import('../../core/gaps').ReaderGap[];
    /** 书影区初始状态：auto = 有影像才展开 */
    imagePanel?: PanelState;

    prefs: ReaderPrefs;
    onPrefsChange: (patch: Partial<ReaderPrefs>) => void;
    /** 当前正文可以按自然段排（体裁判得清）时才显示「自然段」开关 */
    paragraphToggle?: boolean;
    /** 显示「专名线」开关（正文里有书名号时才有意义） */
    properNameToggle?: boolean;
    /** 竖排开关（预留，默认不显示） */
    allowVertical?: boolean;
    /**
     * 显示「只看正文」开关（隐藏夹注，`prefs.hideNotes`）：工具条上「阅读设置」左边一个，窄屏进设置抽屉的「版面」组。
     * 本章有夹注时才有意义；已开着时不管有没有都留着，免得读者找不到关的地方。缺省不显示
     */
    notesToggle?: boolean;
    /**
     * 「原字」档是否可选（overview#540）。外来文本（维基／Kanripo 等）没有规范层，「原字」无从区别于来源原样，置灰；
     * 自校文本（章条目声明了 norm_file）可选。缺省 true＝与改前一致。
     */
    origScriptAvailable?: boolean;

    /** 正文底部「上一卷 / 下一卷」；默认按目录顺序自动给出 */
    pager?: boolean;
    /**
     * 正文还在加载：先不画正文底部的翻页卡片。加载点下方只有一行高，翻页卡片会挤进首屏，
     * 正文一到就被推到几十万像素之外，白白记一次 CLS（GUJI-181）。缺省 false＝与改前一致。
     */
    contentLoading?: boolean;
    /** 正文进入原地编辑：收起设置侧栏与底部抽屉（「编辑正文」按钮在窄屏收在抽屉里，点了要让出正文） */
    editing?: boolean;
    /** 翻页卡片上的单位字：「上一卷」「下一冊」「下一章」；默认「卷」 */
    pagerUnit?: string;

    /**
     * 同一 owner 的各份全文（overview#235）。两份以上时工具条出「版本」下拉框，
     * 只有一份时不显示下拉框；有值时正文末尾显示所选版本的出处与授权。
     */
    versions?: ReaderVersion[];
    /** 当前版本 key；不给或无效时选 primary（再没有就第一份） */
    currentVersionKey?: string | null;
    /**
     * 下拉框切换时回调。组件不改 URL，由宿主换 toc / 正文。
     * 宿主换上新版本的目录（toc 换了一份）后，组件自动选中新目录的第一卷，不保留卷号。
     */
    onVersionChange?: (key: string) => void;
    /** 工具条上画版本下拉框（缺省 true；宿主自己画「文本」选择时 false，正文末尾的出处照旧） */
    versionSelect?: boolean;
    /** 正文末尾的「出处 · 授权」一行；默认有 versions 时显示，宿主自己画出处时可关掉 */
    versionSource?: boolean;
    /**
     * 切版本后不自动回到新目录第一卷（默认会）。宿主自己决定切版本后停在哪一章
     * （如尽量停在同一章号，见 `matchChapterAcrossVersions`）时设为 true。
     */
    keepChapterOnVersionChange?: boolean;
    /** 自定义书影/对读面板（如 WebGL 透视矫正画布）；传入时优先渲染此项，不渲染默认 ImagePanel */
    customImagePanel?: React.ReactNode;
    /** 插件的设置块（`ReaderPlugin.settings`，TextReader 已按 order 排好）；`group` 为已有组名则并进该组，否则新开一组 */
    pluginSettings?: ReaderShellPluginSetting[];
    /**
     * 插件的工具条按钮：`subtitle` 在书名行，`source` 在工具条中段「文本」组，`actions` 在右侧，`primary` 在最右（主按钮）。
     * 窄屏 `subtitle`／`actions` 改放进设置抽屉的「更多」组，`source`／`primary` 留在工具条上
     */
    pluginToolbar?: Partial<Record<'subtitle' | 'source' | 'actions' | 'primary', React.ReactNode>>;
    /** 插件浮层，渲染在阅读器根节点末尾（样式见 `.bim-rd-overlay`：桌面右下角，窄屏贴底） */
    pluginOverlay?: React.ReactNode;
    /** 正文容器元素（插件的文本定位用）；TextReader 内部使用 */
    textRootRef?: React.MutableRefObject<HTMLElement | null>;
    /** 是否处于 interactive_warp 模式 */
    isWarpMode?: boolean;
    /** 「书影保留空白」勾选框；图源本身已裁掉空白的书传 false，不显示（默认显示） */
    showPreserveMargins?: boolean;

    children: React.ReactNode;
    className?: string;
    style?: React.CSSProperties;
}

/** 翻卷器的卷：目录里所有可选的叶子（含可选中的分组，不含章内标题），按阅读顺序 */
export function flattenToc(items: ReaderTocItem[]): ReaderTocItem[] {
    const out: ReaderTocItem[] = [];
    const walk = (list: ReaderTocItem[]) => {
        for (const it of list) {
            if (it.inChapter) continue; // 章内标题不是翻卷单位
            const group = !!it.children && it.children.length > 0;
            if (!group || it.selectable) out.push(it);
            if (group) walk(it.children!);
        }
    };
    walk(items);
    return out;
}

type Sheet = 'img' | 'set' | null;

const IconToc = () => (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
        <path d="M4 6h16M4 12h10M4 18h16" />
    </svg>
);
const IconPrev = () => (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M15 5l-7 7 7 7" />
    </svg>
);
const IconNext = () => (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M9 5l7 7-7 7" />
    </svg>
);
const IconSettings = () => (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
        <path d="M4 7h10M18 7h2M4 17h2M10 17h10" /><circle cx="16" cy="7" r="2" /><circle cx="8" cy="17" r="2" />
    </svg>
);
const IconImage = () => (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="4" y="3" width="16" height="18" rx="1.5" />
        <path d="M9 3v18M13 7v10M16.5 7v10" />
    </svg>
);

/**
 * 抽屉（aria-modal）打开时把 Tab 圈在抽屉里：可 Tab 到的只有关闭键、搜索框与目录当前项
 * （目录内部靠方向键），在首尾之间循环。
 */
function trapFocus(e: React.KeyboardEvent, root: HTMLElement | null) {
    if (!root) return;
    const items = Array.from(root.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
    )).filter(el => el.tabIndex >= 0);
    if (items.length === 0) return;
    const first = items[0];
    const last = items[items.length - 1];
    const cur = document.activeElement as HTMLElement | null;
    if (e.shiftKey && (cur === first || !root.contains(cur))) {
        e.preventDefault();
        last.focus();
    } else if (!e.shiftKey && (cur === last || !root.contains(cur))) {
        e.preventDefault();
        first.focus();
    }
}

function useMediaQuery(query: string, ssrDefault: boolean): boolean {
    const [match, setMatch] = useState(ssrDefault);
    useEffect(() => {
        if (typeof window === 'undefined' || !window.matchMedia) return;
        const mq = window.matchMedia(query);
        setMatch(mq.matches);
        const on = () => setMatch(mq.matches);
        mq.addEventListener?.('change', on);
        return () => mq.removeEventListener?.('change', on);
    }, [query]);
    return match;
}

/**
 * 顶栏快捷的字形三态：原｜繁｜简（和设置面板里的 ScriptRow 同一个偏好）。
 * 选繁／简时同步站点 locale；选「原」只设偏好、不动站点 locale。scriptMode 为 null 或已选繁／简时，显示成跟随站点当前的繁／简。
 */
function ScriptSwitch({ prefs, onPrefsChange, origAvailable }: { prefs: ReaderPrefs; onPrefsChange: (patch: Partial<ReaderPrefs>) => void; origAvailable: boolean }) {
    const ctx = useContext(LocaleContext);
    const { t } = useI18n();
    if (!ctx) return null;
    const siteScript: ReaderScriptMode = ctx.locale === 'zh-Hans' ? 'hans' : 'hant';
    const shown: ReaderScriptMode = prefs.scriptMode === 'orig' ? 'orig' : siteScript;
    const opts: { key: ReaderScriptMode; short: string; title: string; disabled?: boolean }[] = [
        { key: 'orig', short: t('reader.scriptOrigShort'), title: origAvailable ? t('reader.scriptOrig') : t('reader.scriptOrigUnavailable'), disabled: !origAvailable },
        { key: 'hant', short: t('common.localeShortHant'), title: t('reader.scriptHant') },
        { key: 'hans', short: t('common.localeShortHans'), title: t('reader.scriptHans') },
    ];
    return (
        <span className="bim-rd-script-sw" role="group" aria-label={t('reader.scriptQuick')}>
            {opts.map((o, i) => (
                <React.Fragment key={o.key}>
                    {i > 0 && <span className="bim-rd-off" aria-hidden="true">｜</span>}
                    <button
                        type="button"
                        className="bim-rd-t"
                        aria-pressed={shown === o.key}
                        title={o.title}
                        aria-label={o.title}
                        disabled={o.disabled}
                        onClick={() => {
                            if (o.disabled) return;
                            onPrefsChange({ scriptMode: o.key });
                            if (o.key === 'hant') ctx.setLocale('zh-Hant');
                            else if (o.key === 'hans') ctx.setLocale('zh-Hans');
                        }}
                    >{o.short}</button>
                </React.Fragment>
            ))}
        </span>
    );
}

/** 设置面板里的单选按钮组（只绑定偏好，不做行为）：一行标签＋若干 aria-pressed 按钮 */
function SegRow<V extends string>({ label, value, options, onPick, title }: {
    label: string;
    value: V | null;
    options: ReadonlyArray<{ key: V; label: string; title?: string; disabled?: boolean }>;
    onPick: (v: V) => void;
    title?: string;
}) {
    return (
        <div className="bim-rd-sp-row" role="group" aria-label={label} title={title}>
            <span className="bim-rd-sp-l">{label}</span>
            <span className="bim-rd-sp-fs">
                {options.map(o => (
                    <button key={o.key} type="button" className="bim-rd-t" aria-pressed={value === o.key} title={o.title}
                        disabled={o.disabled} onClick={() => { if (!o.disabled) onPick(o.key); }}>{o.label}</button>
                ))}
            </span>
        </div>
    );
}

/**
 * 字形三态：原字／通行繁体／简体。选繁体／简体时照旧同步站点 locale；选原字只设偏好、不动站点 locale。
 * scriptMode 为 null（没选过）或已选繁／简时，显示成跟随站点当前的繁／简。
 */
function ScriptRow({ prefs, onPrefsChange, origAvailable }: { prefs: ReaderPrefs; onPrefsChange: (patch: Partial<ReaderPrefs>) => void; origAvailable: boolean }) {
    const ctx = useContext(LocaleContext);
    const { t } = useI18n();
    const siteScript: ReaderScriptMode = ctx?.locale === 'zh-Hans' ? 'hans' : 'hant';
    const shown: ReaderScriptMode = prefs.scriptMode === 'orig' ? 'orig' : siteScript;
    return (
        <SegRow<ReaderScriptMode>
            label={t('reader.script')}
            value={shown}
            options={[
                { key: 'orig', label: t('reader.scriptOrig'), title: origAvailable ? undefined : t('reader.scriptOrigUnavailable'), disabled: !origAvailable },
                { key: 'hant', label: t('reader.scriptHant') },
                { key: 'hans', label: t('reader.scriptHans') },
            ]}
            onPick={v => {
                onPrefsChange({ scriptMode: v });
                if (v === 'hant') ctx?.setLocale('zh-Hant');
                else if (v === 'hans') ctx?.setLocale('zh-Hans');
            }}
        />
    );
}

/** 视口顶端所在条目的锚点 id：正文里 `id="rd-e-N"` 的元素中，最后一个顶边已滚过工具条下沿的 */
function currentAnchor(root: HTMLElement | null, barBottom: number): string | undefined {
    if (!root) return undefined;
    let found: string | undefined;
    for (const el of Array.from(root.querySelectorAll<HTMLElement>('[id^="rd-e-"]'))) {
        if (el.getBoundingClientRect().top <= barBottom + 8) found = el.id;
        else break;
    }
    return found;
}

/** 读者在正文里选中的文字：只认正文列里的选区，右栏、出处页脚、翻卷器里的不算 */
function selectedInText(root: HTMLElement | null): string | undefined {
    if (typeof window === 'undefined' || !root) return undefined;
    const sel = window.getSelection?.();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return undefined;
    const col = root.querySelector<HTMLElement>('.bim-rd-col');
    const inBody = (node: Node | null) => {
        const el = node?.nodeType === 1 ? node as Element : node?.parentElement;
        return !!node && !!col?.contains(node) && !el?.closest('.bim-rd-src, .bim-rd-pager');
    };
    if (!inBody(sel.anchorNode) || !inBody(sel.focusNode)) return undefined;
    const t = sel.toString().replace(/\s+/g, ' ').trim();
    return t ? t.slice(0, 500) : undefined;
}

export function ReaderShell({
    title, subtitle,
    toc, activeKey, tocActiveKey, onSelect, tocHeader, tocCaption,
    images, imagesLoading, renderImageOverlay, gaps, imagePanel = 'auto',
    prefs, onPrefsChange, paragraphToggle, properNameToggle = true, notesToggle, allowVertical, origScriptAvailable = true,
    byline, current, workLinkToggle, rail, onReportError, revisedAt,
    backHref, backLabel: backLabelProp, bottomBar = true,
    pager = true,
    contentLoading = false,
    editing = false,
    pagerUnit: pagerUnitProp,
    versions, currentVersionKey, onVersionChange, versionSource = true, versionSelect = true, keepChapterOnVersionChange = false,
    customImagePanel, isWarpMode, showPreserveMargins = true,
    pluginSettings, pluginToolbar, pluginOverlay, textRootRef: textRootOut,
    children, className, style,
}: ReaderShellProps) {
    const { t, convert } = useI18n();
    const backLabel = backLabelProp ?? t('reader.back');
    // 单位（卷／章／冊）由宿主给，跟着繁简走
    const pagerUnit = convert(pagerUnitProp ?? t('reader.unitJuan'));
    const uid = useId().replace(/:/g, '');
    const tocId = `bim-rd-toc-${uid}`;
    const textId = `bim-rd-text-${uid}`;
    const barRef = useRef<HTMLDivElement>(null);
    const textRef = useRef<HTMLDivElement>(null);
    const tocRef = useRef<HTMLDivElement>(null);
    // 目录宽度（宽屏侧栏）：拖右缘或键盘左右键调，记在 localStorage；抽屉模式不受影响
    const [tocW, setTocW] = useState(TOC_W_DEFAULT);
    const tocWRef = useRef(TOC_W_DEFAULT);
    const [tocDrag, setTocDrag] = useState(false);
    const applyTocW = useCallback((w: number, save: boolean) => {
        const v = Math.min(TOC_W_MAX, Math.max(TOC_W_MIN, Math.round(w)));
        tocWRef.current = v; setTocW(v);
        if (save) { try { localStorage.setItem(TOC_W_KEY, String(v)); } catch { /* 无存储就不记 */ } }
    }, []);
    useEffect(() => {
        try { const n = Number(localStorage.getItem(TOC_W_KEY)); if (n) applyTocW(n, false); } catch { /* ignore */ }
    }, [applyTocW]);
    const onTocGripDown = (e: React.PointerEvent<HTMLElement>) => {
        e.preventDefault();
        const x0 = e.clientX, w0 = tocWRef.current;
        setTocDrag(true);
        const move = (ev: PointerEvent) => applyTocW(w0 + ev.clientX - x0, false);
        const up = () => {
            window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
            setTocDrag(false); applyTocW(tocWRef.current, true);
        };
        window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
    };
    const tocBtnRef = useRef<HTMLButtonElement>(null);

    const isWide = useMediaQuery(READER_WIDE_QUERY, true);
    // 底栏：服务端与首帧按「宽屏」算（不出），挂载后窄了才出
    const narrowForBar = useMediaQuery(READER_BOTTOM_BAR_QUERY, false);
    const showBottomBar = bottomBar && narrowForBar;
    const [sheet, setSheet] = useState<Sheet>(null);
    // 阅读设置侧栏（≥860px 右侧；窄屏改走底栏的底部抽屉 sheet='set'）
    const [setOpen, setSetOpen] = useState(false);
    const setBtnRef = useRef<HTMLButtonElement>(null);
    useEffect(() => { if (editing) { setSetOpen(false); setSheet(null); } }, [editing]);
    const setId = `bim-rd-set-${uid}`;
    const sheetRef = useRef<HTMLDivElement>(null);
    const sheetOpener = useRef<HTMLButtonElement | null>(null);
    const openSheet = (which: Exclude<Sheet, null>, opener: HTMLButtonElement) => {
        sheetOpener.current = opener;
        setSheet(cur => (cur === which ? null : which));
    };
    const closeSheet = useCallback(() => {
        setSheet(null);
        sheetOpener.current?.focus();
    }, []);
    useEffect(() => { if (!showBottomBar) setSheet(null); }, [showBottomBar]);
    // 抽屉打开后把焦点移进去
    useEffect(() => {
        if (sheet) sheetRef.current?.querySelector<HTMLElement>('button:not([disabled])')?.focus();
    }, [sheet]);
    const [tocState, setTocState] = useState<PanelState>('auto');
    const tocOpen = tocState === 'auto' ? isWide : tocState === 'open';
    const drawer = !isWide;

    const hasImages = !!customImagePanel || (!!images && images.length > 0);
    const [imgState, setImgState] = useState<PanelState>(imagePanel);
    useEffect(() => { setImgState(imagePanel); }, [imagePanel]);
    const imgOpen = imgState === 'auto' ? (hasImages || !!imagesLoading) : imgState === 'open';

    const closeDrawer = useCallback((refocus: boolean) => {
        setTocState('auto');
        if (refocus) tocBtnRef.current?.focus();
    }, []);

    const toggleToc = () => setTocState(tocOpen ? 'closed' : 'open');

    // 抽屉打开后把焦点移进去（先搜索框，否则当前卷）
    useEffect(() => {
        if (!drawer || tocState !== 'open') return;
        const root = tocRef.current;
        const target = root?.querySelector<HTMLElement>('input, [data-rd-toc-key][tabindex="0"]');
        target?.focus();
    }, [drawer, tocState]);

    const handleSelect = useCallback((key: string) => {
        onSelect(key);
        if (drawer) closeDrawer(false);
        // 正文顶端若已滚出工具条下方，回到正文开头
        const text = textRef.current;
        const bar = barRef.current;
        if (text && bar && typeof window !== 'undefined') {
            const dy = text.getBoundingClientRect().top - bar.getBoundingClientRect().bottom;
            if (dy < 0) window.scrollBy({ top: dy });
        }
    }, [onSelect, drawer, closeDrawer]);

    const flat = useMemo(() => flattenToc(toc), [toc]);

    // ── 版本（overview#235）──
    const [internalVersion, setInternalVersion] = useState<string | null>(null);
    const version = pickReaderVersion(versions, currentVersionKey !== undefined ? currentVersionKey : internalVersion);
    const versionKey = version?.key ?? null;
    /*
     * 切版本后回到新目录的第一卷。宿主换目录可能是异步的，toc 也未必 memo，
     * 所以按卷 key 序列（而不是数组引用）判断新目录到没到：
     * - key 序列变了 → 新目录到了，选第一卷，完事；
     * - key 序列没变 → 可能两份目录本就一样，也可能新目录还在路上：先选第一卷，
     *   但继续等——之后 key 序列若再变（新目录到了），再选一次新目录的第一卷。
     */
    const tocSig = useMemo(() => flat.map(it => it.key).join('\n'), [flat]);
    const pendingVersion = useRef<{ key: string; sig: string; done: boolean } | null>(null);
    const changeVersion = (key: string) => {
        if (key === versionKey) return;
        if (!keepChapterOnVersionChange) pendingVersion.current = { key, sig: tocSig, done: false };
        if (currentVersionKey === undefined) setInternalVersion(key);
        onVersionChange?.(key);
    };
    useEffect(() => {
        const p = pendingVersion.current;
        if (!p || p.key !== versionKey) return;
        const first = flat.find(it => !it.disabled);
        if (!first) return; // 新目录还没到（空目录占位）
        const arrived = tocSig !== p.sig;
        if (!arrived && p.done) return;
        if (arrived) pendingVersion.current = null;
        else p.done = true;
        if (first.key !== activeKey) handleSelect(first.key);
    }, [versionKey, tocSig, flat, activeKey, handleSelect]);

    const activeItem = flat.find(it => it.key === activeKey);
    const reportError = () => {
        onReportError?.({
            chapterKey: activeKey,
            chapterLabel: typeof activeItem?.label === 'string' ? activeItem.label : undefined,
            anchor: currentAnchor(textRef.current, barRef.current?.getBoundingClientRect().bottom ?? 0),
            selectedText: selectedInText(textRef.current),
        });
    };

    const pos = flat.findIndex(it => it.key === activeKey);
    const prev = pos > 0 ? flat.slice(0, pos).reverse().find(it => !it.disabled) : undefined;
    const next = pos >= 0 ? flat.slice(pos + 1).find(it => !it.disabled) : undefined;

    const fs = prefs.fontSize ?? DEFAULT_FONT_SIZE;
    const fontStack = readerFontStack(prefs.fontFamily);
    const rootStyle = {
        ...style,
        ...(prefs.fontSize ? { ['--bimrd-fs' as string]: `${prefs.fontSize}px` } : null),
        ...(fontStack ? { ['--bimrd-ff' as string]: fontStack } : null),
    } as React.CSSProperties;
    const fontLabel: Record<ReaderFontFamily, string> = {
        song: t('reader.fontSong'), kai: t('reader.fontKai'), system: t('reader.fontSystem'),
    };
    const plug = (group: string) => (pluginSettings ?? []).filter(p => p.group === group).map(p => <React.Fragment key={p.key}>{p.node}</React.Fragment>);
    const plugText = plug('text');
    const plugAnnotate = plug('annotate');
    const plugLayout = plug('layout');
    const plugMore = plug('more');
    const customGroups: { group: string; title?: React.ReactNode; nodes: React.ReactNode[] }[] = [];
    for (const p of pluginSettings ?? []) {
        if (['text', 'annotate', 'layout', 'more'].includes(p.group)) continue;
        let g = customGroups.find(x => x.group === p.group);
        if (!g) customGroups.push(g = { group: p.group, title: p.title, nodes: [] });
        else if (g.title == null) g.title = p.title;
        g.nodes.push(<React.Fragment key={p.key}>{p.node}</React.Fragment>);
    }
    // 窄屏：工具条上的插件按钮收进「更多」组
    const collapsedToolbar = drawer ? [pluginToolbar?.subtitle, pluginToolbar?.actions].filter(Boolean) : [];
    const hasMore = plugMore.length > 0 || collapsedToolbar.length > 0;
    const hasAnnotate = properNameToggle || plugAnnotate.length > 0;
    const settingsPanel = (
        <div className="bim-rd-sp">
            <section className="bim-rd-sp-g" aria-labelledby={`${setId}-g1`}>
                <h3 id={`${setId}-g1`} className="bim-rd-sp-h">{t('reader.groupText')}</h3>
                <div className="bim-rd-sp-row">
                    <span className="bim-rd-sp-l">{t('reader.font')}</span>
                    <select
                        className="bim-rd-sp-sel"
                        aria-label={t('reader.font')}
                        value={prefs.fontFamily}
                        onChange={e => onPrefsChange({ fontFamily: e.target.value as ReaderFontFamily })}
                    >
                        {READER_FONT_FAMILIES.map(f => <option key={f.key} value={f.key}>{fontLabel[f.key]}</option>)}
                    </select>
                </div>
                <div className="bim-rd-sp-row">
                    <span className="bim-rd-sp-l">{t('reader.fontSize')}</span>
                    <span className="bim-rd-sp-fs">
                        <button type="button" className="bim-rd-t" aria-label={t('reader.fontSmaller')} disabled={fs <= FONT_SIZE_STEPS[0]}
                            onClick={() => onPrefsChange({ fontSize: stepFontSize(prefs.fontSize, -1) })}>A−</button>
                        <output aria-live="polite">{fs}px</output>
                        <button type="button" className="bim-rd-t" aria-label={t('reader.fontLarger')} disabled={fs >= FONT_SIZE_STEPS[FONT_SIZE_STEPS.length - 1]}
                            onClick={() => onPrefsChange({ fontSize: stepFontSize(prefs.fontSize, 1) })}>A+</button>
                    </span>
                </div>
                <ScriptRow prefs={prefs} onPrefsChange={onPrefsChange} origAvailable={origScriptAvailable} />
                <SegRow<QuoteStyle>
                    label={t('reader.quoteStyle')}
                    value={prefs.quoteStyle}
                    options={[
                        { key: 'modern', label: t('reader.quoteModern') },
                        { key: 'classic', label: t('reader.quoteClassic') },
                        { key: 'original', label: t('reader.quoteOriginal') },
                    ]}
                    onPick={v => onPrefsChange({ quoteStyle: v })}
                />
                {plugText}
            </section>
            {hasAnnotate && (
                <section className="bim-rd-sp-g" aria-labelledby={`${setId}-g2`}>
                    <h3 id={`${setId}-g2`} className="bim-rd-sp-h">{t('reader.groupMark')}</h3>
                    {properNameToggle && (
                        <>
                            <SegRow<ProperNameMode>
                                label={t('reader.properName')}
                                value={prefs.properNameMode}
                                title={t('reader.properNameTitle')}
                                options={[
                                    { key: 'off', label: t('reader.properNameOff') },
                                    { key: 'lite', label: t('reader.properNameLite'), title: t('reader.properNameLiteTitle') },
                                    { key: 'full', label: t('reader.properNameFull') },
                                ]}
                                onPick={v => onPrefsChange({ properNameMode: v })}
                            />
                            <label className="bim-rd-t bim-rd-chk bim-rd-sp-tg">
                                <input type="checkbox" checked={prefs.showWorks} onChange={e => onPrefsChange({ showWorks: e.target.checked })} />
                                <span>{t('reader.showWorks')}</span>
                            </label>
                            <SegRow<BookTitleStyle>
                                label={t('reader.bookTitleStyle')}
                                value={prefs.bookTitleStyle}
                                options={[
                                    { key: 'wavy', label: t('reader.bookTitleWavy') },
                                    { key: 'bracket', label: t('reader.bookTitleBracket') },
                                ]}
                                onPick={v => onPrefsChange({ bookTitleStyle: v })}
                            />
                        </>
                    )}
                    {plugAnnotate}
                </section>
            )}
            <section className="bim-rd-sp-g" aria-labelledby={`${setId}-g3`}>
                <h3 id={`${setId}-g3`} className="bim-rd-sp-h">{t('reader.groupLayout')}</h3>
                {paragraphToggle && (
                    <button type="button" className="bim-rd-t bim-rd-sp-tg" aria-pressed={prefs.readingMode === 'paragraph'}
                        title={t('reader.paragraphTitle')}
                        onClick={() => onPrefsChange({ readingMode: prefs.readingMode === 'paragraph' ? 'line' : 'paragraph' })}>{t('reader.paragraph')}</button>
                )}
                {workLinkToggle && (
                    <label className="bim-rd-t bim-rd-chk bim-rd-sp-tg">
                        <input type="checkbox" checked={prefs.workLinks} onChange={e => onPrefsChange({ workLinks: e.target.checked })} />
                        <span>{t('reader.workLinks')}</span>
                    </label>
                )}
                {(notesToggle || prefs.hideNotes) && (
                    <button type="button" className="bim-rd-t bim-rd-sp-tg bim-rd-sp-nt" aria-pressed={!!prefs.hideNotes}
                        title={t('reader.notesOnlyTitle')}
                        onClick={() => onPrefsChange({ hideNotes: !prefs.hideNotes })}>{t('reader.notesOnly')}</button>
                )}
                {allowVertical && (
                    <button type="button" className="bim-rd-t bim-rd-sp-tg" aria-pressed={prefs.writingMode === 'vertical'}
                        onClick={() => onPrefsChange({ writingMode: prefs.writingMode === 'vertical' ? 'horizontal' : 'vertical' })}>{t('reader.vertical')}</button>
                )}
                <label className="bim-rd-t bim-rd-chk bim-rd-sp-tg">
                    <input type="checkbox" checked={prefs.pageBreaks} onChange={e => onPrefsChange({ pageBreaks: e.target.checked })} />
                    <span>{t('reader.pageBreaks')}</span>
                </label>
                {showPreserveMargins && !prefs.preserveMargins && (
                    <SegRow<BanxinMode>
                        label={t('reader.banxinMode')}
                        title={t('reader.banxinTitle')}
                        value={prefs.banxinMode}
                        options={[
                            { key: 'cut', label: t('reader.banxinCut') },
                            { key: 'full', label: t('reader.banxinFull') },
                            { key: 'none', label: t('reader.banxinNone') },
                        ]}
                        onPick={v => onPrefsChange({ banxinMode: v })}
                    />
                )}
                {showPreserveMargins && (
                    <label className="bim-rd-t bim-rd-chk bim-rd-sp-tg">
                        <input type="checkbox" checked={prefs.preserveMargins} onChange={e => onPrefsChange({ preserveMargins: e.target.checked })} />
                        <span>{t('reader.preserveMargins')}</span>
                    </label>
                )}
                {plugLayout}
            </section>
            {customGroups.map((g, gi) => (
                <section className="bim-rd-sp-g" key={g.group} aria-labelledby={`${setId}-c${gi}`}>
                    <h3 id={`${setId}-c${gi}`} className="bim-rd-sp-h">{g.title ?? g.group}</h3>
                    {g.nodes}
                </section>
            ))}
            {hasMore && (
                <section className="bim-rd-sp-g" aria-labelledby={`${setId}-g4`}>
                    <h3 id={`${setId}-g4`} className="bim-rd-sp-h">{t('reader.groupMore')}</h3>
                    {plugMore}
                    {collapsedToolbar.map((n, i) => <div className="bim-rd-sp-row" key={`tb${i}`}>{n}</div>)}
                </section>
            )}
        </div>
    );

    // 书影栏高度按「已吸顶」算（视口高 − 页头 − 工具条）。阅读器上方还有别的东西（宿主的章首横幅等）时，
    // 页面在顶端那一刻书影栏比吸顶位置低，底部（翻页按钮）会落到视口外。量出「当前比吸顶低多少」写进 --bimrd-img-lead，
    // 从高度里扣掉；吸顶后为 0。量在动画帧里（挂载当下读位置会强制同步排版整页正文）
    const imgAsideRef = useRef<HTMLElement>(null);
    useEffect(() => {
        const el = imgAsideRef.current;
        if (!el || !imgOpen) return;
        let raf = 0;
        let last = -1;
        const measure = () => {
            raf = 0;
            const stuck = parseFloat(getComputedStyle(el).top);
            if (!Number.isFinite(stuck)) return;
            const lead = Math.max(0, Math.round(el.getBoundingClientRect().top - stuck));
            if (lead !== last) { last = lead; el.style.setProperty('--bimrd-img-lead', `${lead}px`); }
        };
        const schedule = () => { if (!raf) raf = requestAnimationFrame(measure); };
        schedule();
        window.addEventListener('scroll', schedule, { passive: true });
        window.addEventListener('resize', schedule);
        // 上方的横幅可能晚到（宿主异步取完才插），不滚动也要重量：页面整体高度一变就重量
        const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(schedule) : null;
        ro?.observe(document.body);
        return () => {
            window.removeEventListener('scroll', schedule);
            window.removeEventListener('resize', schedule);
            ro?.disconnect();
            if (raf) cancelAnimationFrame(raf);
            el.style.removeProperty('--bimrd-img-lead');
        };
    }, [imgOpen]);

    return (
        <div
            className={['bim-rd', prefs.writingMode === 'vertical' && allowVertical ? 'bim-rd-vertical' : '', className].filter(Boolean).join(' ')}
            data-toc={tocState}
            data-img={imgOpen ? 'open' : 'closed'}
            data-bb={showBottomBar ? '' : undefined}
            data-set={!showBottomBar && setOpen ? 'open' : undefined}
            data-warp={isWarpMode ? 'true' : undefined}
            data-hide-notes={prefs.hideNotes ? '' : undefined}
            style={rootStyle}
        >
            <style>{READER_CSS}</style>
            <a className="bim-rd-skip" href={`#${textId}`} onClick={e => {
                e.preventDefault();
                textRef.current?.focus();
                textRef.current?.scrollIntoView?.({ block: 'start' });
            }}>{t('reader.skipToText')}</a>

            {/* 书名行（2026-12 改版）：书名·版本、作者、版本号芯片；随页面滚走，吸顶的只有下面的工具条 */}
            {(backHref || title || subtitle || byline || (!drawer && pluginToolbar?.subtitle)) && (
                <div className="bim-rd-head">
                    {backHref && (
                        <a className="bim-rd-back" href={backHref} aria-label={t('reader.backAria', { label: backLabel })}>
                            <span aria-hidden="true">‹</span><span className="bim-rd-tlabel" aria-hidden="true">{backLabel}</span>
                        </a>
                    )}
                    {(title || subtitle || byline || (!drawer && pluginToolbar?.subtitle)) && (
                        <p className="bim-rd-ttl" style={{ margin: 0 }}>
                            {title && <b>{title}</b>}
                            {byline && <span className="bim-rd-by">{byline}</span>}
                            {subtitle && <span className="bim-rd-ttl-src">{subtitle}</span>}
                            {!drawer && pluginToolbar?.subtitle && <span className="bim-rd-ttl-src bim-rd-ttl-plug">{pluginToolbar.subtitle}</span>}
                        </p>
                    )}
                </div>
            )}

            {/*
              工具条按用途分三组，组间留白，不再一字排开：
                ① 看哪里：目录、书影、上一章｜当前章｜下一章
                ② 看哪份：文本版本（宿主的「文本／对校」选择也放这里，slot=source）
                ③ 怎么看：原繁简、字号、阅读设置、插件动作（下载…），最右是宿主的主按钮（slot=primary，如「编辑正文」）
            */}
            <div className="bim-rd-bar" ref={barRef} data-editing={editing ? '' : undefined}>
                <div className="bim-rd-grp bim-rd-grp-nav" role="group" aria-label={t('reader.groupNav')}>
                    <button
                        ref={tocBtnRef}
                        type="button"
                        className="bim-rd-t bim-rd-bb-dup"
                        aria-expanded={tocOpen}
                        aria-controls={tocId}
                        onClick={toggleToc}
                    >
                        <IconToc /><span className="bim-rd-tlabel">{t('reader.toc')}</span>
                    </button>
                    <button
                        type="button"
                        className="bim-rd-t bim-rd-hide-narrow"
                        aria-pressed={imgOpen}
                        onClick={() => setImgState(imgOpen ? 'closed' : 'open')}
                    >
                        <IconImage />{t('reader.images')}
                    </button>
                    {((pager && (prev || next)) || current) && (
                        /* 上一章／当前章／下一章（overview#308）：窄屏上工具条放不下，翻卷交给正文底部的翻页卡片 */
                        <span className="bim-rd-nav bim-rd-hide-narrow" role="group" aria-label={t('reader.pagerGroup', { unit: pagerUnit })}>
                            {pager && (prev || next) && (
                                <button
                                    type="button"
                                    className="bim-rd-t"
                                    aria-label={t('reader.prevUnit', { unit: pagerUnit })}
                                    title={prev
                                        ? (typeof prev.label === 'string' && prev.label ? t('reader.prevUnitTitle', { unit: pagerUnit, label: prev.label }) : t('reader.prevUnit', { unit: pagerUnit }))
                                        : t('reader.firstUnit', { unit: pagerUnit })}
                                    disabled={!prev}
                                    onClick={() => prev && handleSelect(prev.key)}
                                ><IconPrev /></button>
                            )}
                            {current && <span className="bim-rd-cur" title={typeof current === 'string' ? current : undefined}>{current}</span>}
                            {pager && (prev || next) && (
                                <button
                                    type="button"
                                    className="bim-rd-t"
                                    aria-label={t('reader.nextUnit', { unit: pagerUnit })}
                                    title={next
                                        ? (typeof next.label === 'string' && next.label ? t('reader.nextUnitTitle', { unit: pagerUnit, label: next.label }) : t('reader.nextUnit', { unit: pagerUnit }))
                                        : t('reader.lastUnit', { unit: pagerUnit })}
                                    disabled={!next}
                                    onClick={() => next && handleSelect(next.key)}
                                ><IconNext /></button>
                            )}
                        </span>
                    )}
                </div>
                {((versionSelect && versions && versions.length > 1) || pluginToolbar?.source) && (
                    <div className="bim-rd-grp bim-rd-grp-src" role="group" aria-label={t('reader.groupSource')}>
                        {versionSelect && versions && versions.length > 1 && (
                            <label className="bim-rd-ver" title={version ? convert(readerVersionOptionLabel(version)) : undefined}>
                                <span className="bim-rd-tlabel">{t('reader.version')}</span>
                                {/* 窄屏工具条放不下版本全名：只露「版本▾」，原生下拉透明地盖在上面 */}
                                <span className="bim-rd-ver-short" aria-hidden="true">{t('reader.versionShort')}</span>
                                <select
                                    aria-label={t('reader.version')}
                                    value={versionKey ?? ''}
                                    onChange={e => changeVersion(e.target.value)}
                                >
                                    {versions.map(v => (
                                        <option key={v.key} value={v.key}>{convert(readerVersionOptionLabel(v))}</option>
                                    ))}
                                </select>
                            </label>
                        )}
                        {pluginToolbar?.source}
                    </div>
                )}
                <div className="bim-rd-tools" role="group" aria-label={t('reader.settings')}>
                    <ScriptSwitch prefs={prefs} onPrefsChange={onPrefsChange} origAvailable={origScriptAvailable} />
                    <span className="bim-rd-sep bim-rd-bb-dup" aria-hidden="true" />
                    <button
                        type="button"
                        className="bim-rd-t bim-rd-fs bim-rd-bb-dup"
                        aria-label={t('reader.fontSmaller')}
                        disabled={fs <= FONT_SIZE_STEPS[0]}
                        onClick={() => onPrefsChange({ fontSize: stepFontSize(prefs.fontSize, -1) })}
                    >A−</button>
                    <button
                        type="button"
                        className="bim-rd-t bim-rd-fs bim-rd-bb-dup"
                        aria-label={t('reader.fontLarger')}
                        disabled={fs >= FONT_SIZE_STEPS[FONT_SIZE_STEPS.length - 1]}
                        onClick={() => onPrefsChange({ fontSize: stepFontSize(prefs.fontSize, 1) })}
                    >A+</button>
                    {(notesToggle || prefs.hideNotes) && (
                        <>
                            <button
                                type="button"
                                className="bim-rd-t bim-rd-bb-dup bim-rd-notes-tg"
                                aria-pressed={!!prefs.hideNotes}
                                title={t('reader.notesOnlyTitle')}
                                onClick={() => onPrefsChange({ hideNotes: !prefs.hideNotes })}
                            >{t('reader.notesOnly')}</button>
                            <span className="bim-rd-sep bim-rd-hide-narrow" aria-hidden="true" />
                        </>
                    )}
                    <button
                        ref={setBtnRef}
                        type="button"
                        className="bim-rd-t bim-rd-bb-dup"
                        aria-expanded={setOpen}
                        aria-controls={setId}
                        onClick={() => setSetOpen(o => !o)}
                    ><IconSettings /><span className="bim-rd-tlabel">{t('reader.settings')}</span></button>
                    {!drawer && pluginToolbar?.actions}
                </div>
                {pluginToolbar?.primary && <div className="bim-rd-grp bim-rd-grp-primary">{pluginToolbar.primary}</div>}
            </div>

            <div className="bim-rd-body" style={{ ['--bimrd-toc-w' as string]: `${tocW}px` }}>
                <div
                    className="bim-rd-toc"
                    id={tocId}
                    ref={tocRef}
                    role={drawer && tocOpen ? 'dialog' : undefined}
                    aria-modal={drawer && tocOpen ? true : undefined}
                    aria-label={drawer && tocOpen ? t('reader.toc') : undefined}
                    onKeyDown={e => {
                        if (!drawer || !tocOpen) return;
                        if (e.key === 'Escape') { e.stopPropagation(); closeDrawer(true); return; }
                        if (e.key === 'Tab') trapFocus(e, tocRef.current);
                    }}
                >
                    <div className="bim-rd-toc-top">
                        <div className="bim-rd-toc-head">
                            <span>{tocCaption ?? t('reader.toc')}</span>
                            {drawer && (
                                <button type="button" className="bim-rd-t" aria-label={t('reader.closeToc')} onClick={() => closeDrawer(true)}>✕</button>
                            )}
                        </div>
                        {tocHeader}
                    </div>
                    <ReaderToc items={toc} activeKey={tocActiveKey !== undefined ? tocActiveKey : activeKey} onSelect={handleSelect} />
                </div>
                <div className="bim-rd-toc-grip" role="separator" aria-orientation="vertical" aria-valuenow={tocW} aria-valuemin={TOC_W_MIN} aria-valuemax={TOC_W_MAX} aria-label={t('reader.tocResize')} tabIndex={0} data-testid="toc-grip"
                    data-active={tocDrag ? '' : undefined} onPointerDown={onTocGripDown} onDoubleClick={() => applyTocW(TOC_W_DEFAULT, true)}
                    onKeyDown={e => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); applyTocW(tocWRef.current + (e.key === 'ArrowRight' ? 16 : -16), true); } }} />
                <div className="bim-rd-scrim" aria-hidden="true" onClick={() => closeDrawer(true)} />

                <aside className="bim-rd-img" aria-label={t('reader.images')} ref={imgAsideRef}>
                    {imgOpen && (
                        customImagePanel ? customImagePanel : (
                            <ImagePanel pages={images ?? null} loading={imagesLoading} renderOverlay={renderImageOverlay} preserveMargins={prefs.preserveMargins} gaps={gaps} convert={convert} />
                        )
                    )}
                </aside>

                {!showBottomBar && setOpen && (
                    <aside
                        className="bim-rd-set"
                        id={setId}
                        aria-label={t('reader.settings')}
                        onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setSetOpen(false); setBtnRef.current?.focus(); } }}
                    >
                        <div className="bim-rd-sp-top">
                            <span>{t('reader.settings')}</span>
                            <button type="button" className="bim-rd-t" aria-label={t('reader.closeSettings')} onClick={() => { setSetOpen(false); setBtnRef.current?.focus(); }}>✕</button>
                        </div>
                        {settingsPanel}
                    </aside>
                )}
                <div className="bim-rd-text" id={textId} ref={(el) => { (textRef as React.MutableRefObject<HTMLDivElement | null>).current = el; if (textRootOut) textRootOut.current = el; }} tabIndex={-1} data-rail={(rail || onReportError) && !isWarpMode ? 'true' : undefined}>
                    <div className="bim-rd-col">
                        {children}
                        {versionSource && version && (version.sourceName || version.license) && (
                            <p className="bim-rd-src" data-version={version.key}>
                                {version.sourceName && (
                                    <>
                                        {t('reader.sourceLabel')}{' '}
                                        {version.sourceUrl
                                            ? <a className="bim-rd-link" href={version.sourceUrl} target="_blank" rel="noreferrer">{convert(version.sourceName)}</a>
                                            : convert(version.sourceName)}
                                    </>
                                )}
                                {version.sourceName && version.license && <span className="bim-rd-dot" />}
                                {version.license && <>{t('reader.licenseOf', { license: version.license })}</>}
                            </p>
                        )}
                        {/* 校订日期独立于版本元数据：整理本不传 version、全文关掉 versionSource，也要能显示 */}
                        {revisedAt && <p className="bim-rd-src bim-rd-rev">{t('reader.revisedAt', { date: revisedAt })}</p>}
                        {/* 右栏在 <860px 时藏起来，「报告错字」跟着没了（overview#308）：窄屏在正文末尾补一个入口，宽屏由 CSS 隐去 */}
                        {onReportError && (
                            <p className="bim-rd-src bim-rd-report-foot">
                                <button type="button" className="bim-rd-rail-report" onMouseDown={e => e.preventDefault()} onClick={reportError}>{t('reader.reportError')}</button>
                            </p>
                        )}
                        {pager && !contentLoading && (prev || next) && (
                            <nav className="bim-rd-pager" aria-label={t('reader.pagerNav')}>
                                {prev ? (
                                    <button type="button" className="bim-rd-pg" onClick={() => handleSelect(prev.key)}>
                                        <span className="bim-rd-pgcap"><span aria-hidden="true">← </span>{t('reader.prevUnit', { unit: pagerUnit })}</span>
                                        <span className="bim-rd-pglabel">{prev.label}</span>
                                    </button>
                                ) : (
                                    <span className="bim-rd-pg bim-rd-pg-end" aria-hidden="true">← {t('reader.firstUnit', { unit: pagerUnit })}</span>
                                )}
                                {next ? (
                                    <button type="button" className="bim-rd-pg bim-rd-pg-next" onClick={() => handleSelect(next.key)}>
                                        <span className="bim-rd-pgcap">{t('reader.nextUnit', { unit: pagerUnit })}<span aria-hidden="true"> →</span></span>
                                        <span className="bim-rd-pglabel">{next.label}</span>
                                    </button>
                                ) : (
                                    <span className="bim-rd-pg bim-rd-pg-next bim-rd-pg-end" aria-hidden="true">{t('reader.lastUnit', { unit: pagerUnit })} →</span>
                                )}
                            </nav>
                        )}
                    </div>
                    {(rail || onReportError) && !isWarpMode && (
                        <aside className="bim-rd-rail" aria-label={t('reader.rail')}>
                            {rail}
                            {onReportError && (
                                <div className="bim-rd-rail-acts">
                                    {/* 按下时不抢走正文里的选区 */}
                                    <button type="button" className="bim-rd-rail-report" onMouseDown={e => e.preventDefault()} onClick={reportError}>{t('reader.reportError')}</button>
                                </div>
                            )}
                        </aside>
                    )}
                </div>
            </div>

            {showBottomBar && (
                <nav className="bim-rd-bb" aria-label={t('reader.bottomBar')}>
                    <button
                        type="button"
                        aria-expanded={tocOpen}
                        aria-controls={tocId}
                        onClick={() => { setSheet(null); toggleToc(); }}
                    ><IconToc /><span>{t('reader.tocShort')}</span></button>
                    <button
                        type="button"
                        aria-expanded={sheet === 'img'}
                        aria-haspopup="dialog"
                        onClick={e => openSheet('img', e.currentTarget)}
                    ><IconImage /><span>{t('reader.images')}</span></button>
                    <button
                        type="button"
                        aria-expanded={sheet === 'set'}
                        aria-haspopup="dialog"
                        onClick={e => openSheet('set', e.currentTarget)}
                    ><IconSettings /><span>{t('reader.settingsShort')}</span></button>
                    {onReportError && (
                        <button type="button" onMouseDown={e => e.preventDefault()} onClick={() => { setSheet(null); reportError(); }}>
                            <span className="bim-rd-bb-ic" aria-hidden="true">!</span><span>{t('reader.reportError')}</span>
                        </button>
                    )}
                </nav>
            )}
            {showBottomBar && sheet && (
                <>
                    <div className="bim-rd-sheet-scrim" aria-hidden="true" onClick={closeSheet} />
                    <div
                        className="bim-rd-sheet"
                        ref={sheetRef}
                        role="dialog"
                        aria-modal="true"
                        aria-label={sheet === 'img' ? t('reader.images') : t('reader.settings')}
                        onKeyDown={e => {
                            if (e.key === 'Escape') { e.stopPropagation(); closeSheet(); return; }
                            if (e.key === 'Tab') trapFocus(e, sheetRef.current);
                        }}
                    >
                        <div className="bim-rd-sheet-head">
                            <span>{sheet === 'img' ? t('reader.images') : t('reader.settings')}</span>
                            <button type="button" className="bim-rd-t" aria-label={t('reader.close')} onClick={closeSheet}>✕</button>
                        </div>
                        {sheet === 'img' ? (
                            <div className="bim-rd-sheet-img">
                                <ImagePanel pages={images ?? null} loading={imagesLoading} renderOverlay={renderImageOverlay} preserveMargins={prefs.preserveMargins} gaps={gaps} convert={convert} />
                            </div>
                        ) : settingsPanel}
                    </div>
                </>
            )}
            {pluginOverlay && <div className="bim-rd-overlay">{pluginOverlay}</div>}
        </div>
    );
}
