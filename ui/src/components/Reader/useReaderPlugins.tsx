/**
 * 阅读器插件运行时：把 `ReaderPlugin[]` 换成 TextReader 要的几样东西
 * （设置块、工具条、浮层、字修饰、格子事件、选字浮条、`ReaderApi`）。接口说明见 `plugins.ts`。
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { GujiPageInfo } from '../../core/guji-pages';
import type { ReaderPrefs } from './prefs';
import type { ReaderShellPluginSetting } from './ReaderShell';
import { READER_WIDE_QUERY } from './reader-css';
import { applyTextHighlights, textCellsOf, textIndex, TEXT_TOKEN } from './textHighlights';
import {
    mergeDecorations, safely,
    type CellDecoration, type EmptyPageKind, type CellHit, type ReaderApi, type ReaderCellInfo, type ReaderChapterCtx, type ReaderEditApi, type ReaderPlugin, type ReaderSelection, type SelectionAction, type ReaderToolbarSlot,
} from './plugins';

const NO_CELLS: ReadonlyArray<ReaderCellInfo> = [];
const NO_STATE: ReadonlyMap<string, unknown> = new Map();
const NO_VERSIONS: ReaderApi['versions'] = [];
const noop = () => {};
const NO_EDIT: ReaderEditApi = { active: false, dirty: 0, start() {}, stop() {}, read: () => new Map() };
const SELECTION_TEXT_MAX = 500;
/** 滚到文字位置时，目标上方留的空（让开吸顶的工具条） */
const SCROLL_MARGIN_TOP = 120;

/** 在正文已渲染的文字里找第一处，返回位置记号；找不到或没有渲染为 null */
export function locateInText(root: HTMLElement | null, query: string, convert?: (s: string) => string): string | null {
    if (!root) return null;
    const text = textIndex(root).text;
    // 屏上是繁简转换后的字：先按原文找，找不到再按转换后的字找
    for (const cand of [query, convert?.(query)]) {
        const q = cand?.replace(/\s+/g, '');
        if (!q) continue;
        const i = text.indexOf(q);
        if (i >= 0) return `${TEXT_TOKEN}${i}:${q.length}`;
    }
    return null;
}

function rangeOfToken(root: HTMLElement | null, token: string): Range | null {
    const m = /^t:(\d+):(\d+)$/.exec(token);
    if (!root || !m) return null;
    const { at } = textIndex(root);
    const a = at[Number(m[1])];
    const b = at[Math.min(at.length - 1, Number(m[1]) + Number(m[2]) - 1)];
    if (!a || !b) return null;
    const r = document.createRange();
    r.setStart(a.node, a.off);
    r.setEnd(b.node, b.off + 1);
    return r;
}

function hashKey(s: string): number {
    let h = 0;
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
    return Math.abs(h);
}

/** 窄屏＝不满足阅读器「宽屏」断点（目录收进抽屉、设置走抽屉）。服务端与首帧按宽屏算 */
export function useReaderViewport(): 'wide' | 'narrow' {
    const [narrow, setNarrow] = useState(false);
    useEffect(() => {
        if (typeof window === 'undefined' || !window.matchMedia) return;
        const mq = window.matchMedia(READER_WIDE_QUERY);
        const on = () => setNarrow(!mq.matches);
        on();
        mq.addEventListener?.('change', on);
        return () => mq.removeEventListener?.('change', on);
    }, []);
    return narrow ? 'narrow' : 'wide';
}

export interface ReaderPluginRuntimeIn {
    plugins: ReadonlyArray<ReaderPlugin>;
    /** 本章上下文；目录／版本还没到手时为 null（插件不运行） */
    ctx: ReaderChapterCtx | null;
    prefs: ReaderPrefs;
    setPrefs: (patch: Partial<ReaderPrefs>) => void;
    t: (key: string, vars?: Record<string, string | number>) => string;
    convert: (s: string) => string;
    /** 本章对读页（含逐字格）；没有逐字数据为 undefined */
    pages: ReadonlyArray<GujiPageInfo> | undefined;
    /** 正文根元素：`rectOf` 在它里面按格位找字 */
    textRootRef: React.RefObject<HTMLElement | null>;
    /** 整个正文容器（无格位的文本章按它里面的文字定位） */
    shellTextRef: React.RefObject<HTMLElement | null>;
    selectedCharIds: ReadonlySet<string>;
    /** 滚到某格所在的段 */
    scrollToAnchor: (anchor: string) => void;
    /** 原地编辑（`useReaderEdit` 的 api）；不传＝不支持，`start` 不做事 */
    edit?: ReaderEditApi;
    /** 本条目可读的各版本与换版本（宿主自己画「文本」选择用）；不传为空、换版本不做事 */
    versions?: ReaderApi['versions'];
    setVersion?: (key: string) => void;
}

export interface ReaderPluginRuntime {
    settings: ReaderShellPluginSetting[];
    toolbar: Partial<Record<ReaderToolbarSlot, React.ReactNode>>;
    overlay: React.ReactNode;
    decorations: ReadonlyMap<string, CellDecoration> | undefined;
    /** 插件标的无字页种类（页号 → 种类）；没有就是 undefined */
    emptyPages: ReadonlyMap<number, EmptyPageKind> | undefined;
    onCellClick: (anchor: string) => void;
    onCellHover: (anchor: string | null) => void;
}

const EMPTY: ReaderPluginRuntime = {
    settings: [], toolbar: {}, overlay: null, decorations: undefined, emptyPages: undefined, onCellClick: () => {}, onCellHover: () => {},
};

export function useReaderPlugins(inp: ReaderPluginRuntimeIn): ReaderPluginRuntime {
    const { plugins, ctx, prefs, setPrefs, t, convert, pages, textRootRef, shellTextRef, selectedCharIds, scrollToAnchor } = inp;
    const edit = inp.edit ?? NO_EDIT;
    const versions = inp.versions ?? NO_VERSIONS;
    const setVersion = inp.setVersion ?? noop;

    // ── onChapter：换章（含首章）取一次，结果按插件 id 存；晚到的上一章结果丢掉 ──
    const ctxKey = ctx ? `${ctx.entryId}\n${ctx.versionKey}\n${ctx.chapterKey}` : null;
    const hooksKey = plugins.filter(p => p.onChapter).map(p => p.id).join('\n');
    const latest = useRef({ plugins, ctx });
    latest.current = { plugins, ctx };
    const [chapterState, setChapterState] = useState<{ key: string | null; map: ReadonlyMap<string, unknown> }>({ key: null, map: NO_STATE });
    useEffect(() => {
        const c = latest.current.ctx;
        if (!ctxKey || !c) { setChapterState({ key: null, map: NO_STATE }); return; }
        let cancelled = false;
        setChapterState({ key: ctxKey, map: NO_STATE });
        for (const p of latest.current.plugins) {
            if (!p.onChapter) continue;
            const settle = (v: unknown) => {
                if (cancelled) return;
                setChapterState(prev => (prev.key === ctxKey ? { key: ctxKey, map: new Map(prev.map).set(p.id, v) } : prev));
            };
            const r = safely(p, 'onChapter', () => p.onChapter!(c), undefined);
            Promise.resolve(r).then(settle, e => {
                // eslint-disable-next-line no-console
                console.error(`[reader-plugin:${p.id}] onChapter 出错`, e);
            });
        }
        return () => { cancelled = true; };
    }, [ctxKey, hooksKey]);
    const stateMap = chapterState.key === ctxKey ? chapterState.map : NO_STATE;

    // ── 刷新：插件自己的状态变了，重算修饰 ──
    const [tick, setTick] = useState(0);
    const refresh = useCallback(() => setTick(n => n + 1), []);

    // ── 本章的格（阅读顺序） ──
    const cells = useMemo<ReadonlyArray<ReaderCellInfo>>(() => {
        if (!pages || pages.length === 0 || plugins.length === 0) return NO_CELLS;
        const out: ReaderCellInfo[] = [];
        for (const p of pages) for (const col of p.columns) for (const ch of col.chars) {
            if (ch.fig) continue;
            out.push({ anchor: ch.id, char: ch.char, page: p.page, col: col.col });
        }
        return out;
    }, [pages, plugins.length]);

    // ── 无格位章（整理本、Markdown）的文字格：从渲染出的文字里数，正文变了重数 ──
    const wantTextCells = cells.length === 0 && plugins.some(p => p.decorate);
    const [textCells, setTextCells] = useState<ReadonlyArray<ReaderCellInfo>>(NO_CELLS);
    useEffect(() => {
        const root = shellTextRef.current;
        if (!wantTextCells || !root) { setTextCells(NO_CELLS); return; }
        let timer: ReturnType<typeof setTimeout> | undefined;
        const recount = () => {
            const next = textCellsOf(textIndex(root));
            setTextCells(prev => (prev.length === next.length && prev.every((c, i) => c.char === next[i].char) ? prev : next));
        };
        recount();
        if (typeof MutationObserver === 'undefined') return;
        const mo = new MutationObserver(() => { clearTimeout(timer); timer = setTimeout(recount, 80); });
        mo.observe(root, { childList: true, subtree: true, characterData: true });
        return () => { mo.disconnect(); clearTimeout(timer); };
    }, [wantTextCells, ctxKey, shellTextRef]);

    const cellIndex = useMemo(() => {
        const m = new Map<string, ReaderCellInfo>();
        for (const c of cells) m.set(c.anchor, c);
        return m;
    }, [cells]);

    // ── api ──
    const rectOf = useCallback((anchor: string): DOMRect | null => {
        if (anchor.startsWith(TEXT_TOKEN)) return rangeOfToken(shellTextRef.current, anchor)?.getBoundingClientRect?.() ?? null;
        const root = textRootRef.current;
        if (!root) return null;
        const el = root.querySelector<HTMLElement>(`[data-char-id="${anchor.replace(/["\\]/g, '\\$&')}"]`);
        return el ? el.getBoundingClientRect() : null;
    }, [textRootRef, shellTextRef]);

    const locate = useCallback((q: { cp: number } | { text: string }): string | null => {
        if ('cp' in q) return cells[q.cp]?.anchor ?? null;
        if (!q.text) return null;
        if (cells.length === 0) return locateInText(shellTextRef.current, q.text, convert);
        let all = '';
        const starts: number[] = [];
        for (const c of cells) { starts.push(all.length); all += c.char; }
        const at = all.indexOf(q.text);
        if (at < 0) return null;
        let lo = 0, hi = starts.length - 1;
        while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= at) lo = mid; else hi = mid - 1; }
        return cells[lo]?.anchor ?? null;
    }, [cells, shellTextRef, convert]);

    const scrollTo = useCallback((anchor: string) => {
        if (!anchor.startsWith(TEXT_TOKEN)) { scrollToAnchor(anchor); return; }
        const r = rangeOfToken(shellTextRef.current, anchor)?.getBoundingClientRect?.();
        if (r) window.scrollTo({ top: window.scrollY + r.top - SCROLL_MARGIN_TOP, behavior: 'instant' as ScrollBehavior });
    }, [scrollToAnchor, shellTextRef]);

    const api = useMemo<ReaderApi | null>(() => {
        if (!ctx) return null;
        return {
            ctx,
            state: <T,>(id: string) => stateMap.get(id) as T | undefined,
            cells,
            textCells,
            scrollTo,
            rectOf,
            locate,
            refresh,
            prefs,
            setPref: setPrefs,
            t,
            convert,
            edit,
            versions,
            setVersion,
        };
        // tick 不在 api 的字段里，但 refresh 后要让依赖 api 的修饰、设置块重算
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [ctx, stateMap, cells, textCells, scrollTo, rectOf, locate, refresh, prefs, setPrefs, t, convert, edit, versions, setVersion, tick]);

    // ── 修饰 ──
    const decorations = useMemo(() => {
        if (!api) return undefined;
        const lists: ReadonlyMap<string, CellDecoration>[] = [];
        for (const p of plugins) {
            if (!p.decorate) continue;
            const m = safely(p, 'decorate', () => p.decorate!(api), undefined);
            if (m && m.size > 0) lists.push(m);
        }
        return lists.length === 0 ? undefined : lists.length === 1 ? lists[0] : mergeDecorations(lists);
    }, [plugins, api]);

    // ── 无字页种类 ──
    const emptyPages = useMemo(() => {
        if (!api) return undefined;
        let out: Map<number, EmptyPageKind> | undefined;
        for (const p of plugins) {
            if (!p.emptyPages) continue;
            const m = safely(p, 'emptyPages', () => p.emptyPages!(api), undefined);
            if (!m || m.size === 0) continue;
            out ??= new Map();
            m.forEach((k, page) => out!.set(page, k));
        }
        return out;
    }, [plugins, api]);

    // 无格位章：修饰经 CSS Custom Highlight API 画到文字上（key 是 textCells 的 anchor）
    useEffect(() => {
        const root = shellTextRef.current;
        if (cells.length > 0 || !root || !decorations || decorations.size === 0) return;
        return applyTextHighlights(textIndex(root), decorations, ctxKey ? String(hashKey(ctxKey)) : 'x');
    }, [cells.length, decorations, shellTextRef, ctxKey, textCells]);

    // ── 格子事件 ──
    const hitOf = useCallback((anchor: string): CellHit => ({ anchor, char: cellIndex.get(anchor)?.char ?? '', rect: rectOf(anchor) }), [cellIndex, rectOf]);
    const onCellClick = useCallback((anchor: string) => {
        if (!api) return;
        const hit = hitOf(anchor);
        for (const p of plugins) if (p.onCell?.click) safely(p, 'onCell.click', () => p.onCell!.click!(hit, api), undefined);
    }, [api, plugins, hitOf]);
    const onCellHover = useCallback((anchor: string | null) => {
        if (!api) return;
        const hit = anchor ? hitOf(anchor) : null;
        for (const p of plugins) if (p.onCell?.hover) safely(p, 'onCell.hover', () => p.onCell!.hover!(hit, api), undefined);
    }, [api, plugins, hitOf]);

    // ── 无格位章（整理本、Markdown）：读者在正文里划选文字，浮条同样要出（anchors 为空） ──
    const wantTextSel = cells.length === 0 && plugins.some(p => p.selectionActions);
    const [textSel, setTextSel] = useState<{ text: string; rect: DOMRect | null } | null>(null);
    useEffect(() => {
        if (!wantTextSel) { setTextSel(null); return; }
        const onChange = () => {
            const sel = document.getSelection();
            const root = shellTextRef.current;
            if (!sel || sel.isCollapsed || sel.rangeCount === 0 || !root) { setTextSel(null); return; }
            const range = sel.getRangeAt(0);
            const anc = range.commonAncestorContainer;
            const el = anc instanceof Element ? anc : anc.parentElement;
            if (!root.contains(anc) || el?.closest('input,textarea,button,select,[contenteditable="true"]')) { setTextSel(null); return; }
            const text = sel.toString().trim().slice(0, SELECTION_TEXT_MAX);
            if (!text) { setTextSel(null); return; }
            const rects = range.getClientRects?.();
            const rect = (rects && rects.length > 0 ? rects[rects.length - 1] : range.getBoundingClientRect?.()) ?? null;
            setTextSel(prev => (prev && prev.text === text ? prev : { text, rect }));
        };
        document.addEventListener('selectionchange', onChange);
        return () => document.removeEventListener('selectionchange', onChange);
    }, [wantTextSel, shellTextRef]);
    // 换章：上一章的选区作废
    useEffect(() => { setTextSel(null); }, [ctxKey]);

    // ── 选字浮条 ──
    const selectionActions = useMemo<SelectionAction[]>(() => {
        if (!api || !plugins.some(p => p.selectionActions)) return [];
        if (cells.length === 0) {
            if (!textSel) return [];
            const sel: ReaderSelection = { anchors: [], text: textSel.text, rect: textSel.rect };
            return plugins.flatMap(p => (p.selectionActions ? safely(p, 'selectionActions', () => p.selectionActions!(sel, api), []) : []));
        }
        if (selectedCharIds.size === 0) return [];
        const anchors: string[] = [];
        let text = '';
        for (const c of cells) if (selectedCharIds.has(c.anchor)) { anchors.push(c.anchor); if (text.length < SELECTION_TEXT_MAX) text += c.char; }
        if (anchors.length === 0) return [];
        const sel: ReaderSelection = { anchors, text: text.slice(0, SELECTION_TEXT_MAX), rect: rectOf(anchors[anchors.length - 1]) };
        return plugins.flatMap(p => (p.selectionActions ? safely(p, 'selectionActions', () => p.selectionActions!(sel, api), []) : []));
    }, [api, plugins, selectedCharIds, cells, rectOf, textSel]);

    // ── 设置块、工具条、浮层 ──
    const settings = useMemo<ReaderShellPluginSetting[]>(() => {
        if (!api) return [];
        return plugins
            .filter(p => p.settings)
            .map((p, i) => ({ p, i, order: p.settings!.order ?? 100 }))
            .sort((a, b) => a.order - b.order || a.i - b.i)
            .map(({ p }) => ({
                key: p.id,
                group: p.settings!.group,
                title: p.settings!.title,
                node: safely(p, 'settings.render', () => p.settings!.render(api), null),
            }));
    }, [plugins, api]);

    const toolbar = useMemo(() => {
        if (!api) return {};
        const pick = (slot: ReaderToolbarSlot) => {
            const items = plugins
                .filter(p => p.toolbar?.slot === slot)
                .map((p, i) => ({ p, i, order: p.toolbar!.order ?? 100 }))
                .sort((a, b) => a.order - b.order || a.i - b.i)
                .map(({ p }) => <React.Fragment key={p.id}>{safely(p, 'toolbar.render', () => p.toolbar!.render(api), null)}</React.Fragment>);
            return items.length > 0 ? <>{items}</> : undefined;
        };
        return { subtitle: pick('subtitle'), source: pick('source'), actions: pick('actions'), primary: pick('primary') };
    }, [plugins, api]);

    const overlay = useMemo<React.ReactNode>(() => {
        if (!api) return null;
        const nodes = plugins
            .filter(p => p.overlay)
            .map(p => <React.Fragment key={p.id}>{safely(p, 'overlay', () => p.overlay!(api), null)}</React.Fragment>);
        if (nodes.length === 0 && selectionActions.length === 0) return null;
        return (
            <>
                {nodes}
                {selectionActions.length > 0 && (
                    <div className="bim-rd-selbar" role="toolbar" aria-label={t('reader.selectionActions')} data-testid="reader-selbar">
                        {selectionActions.map(a => (
                            <button key={a.key} type="button" title={a.title} onMouseDown={e => e.preventDefault()} onClick={a.onClick}>{a.label}</button>
                        ))}
                    </div>
                )}
            </>
        );
    }, [plugins, api, selectionActions, t]);

    if (plugins.length === 0) return EMPTY;
    return { settings, toolbar, overlay, decorations, emptyPages, onCellClick, onCellHover };
}
