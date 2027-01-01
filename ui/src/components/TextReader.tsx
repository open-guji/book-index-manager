/**
 * 统一阅读器（overview#307 C 块）：整理本与全文合一。
 *
 * 取数走 core/text-api，只认新结构（items/<id>/manifest.json，用户 09-30 定）；没有 manifest 显示「暂无文本」。
 * 一个条目下有 manifest 列出的若干份版本（整理本、維基文庫、Kanripo…），工具条一个「版本」下拉框按 manifest 顺序
 * 列全部（default 在最前）；只有一份时不出下拉，只在书名后标来源名。每份版本的出处与授权在正文末尾随版本显示。
 *
 * - 章带 json（整理本）用结构化渲染（条目、注、作品链接，沿用 JuanReading），否则按 md 渲染；
 * - 切版本尽量停在同一章号（`matchChapterAcrossVersions`），对不上回第一章；
 * - 对外暴露「当前版本 key / 章 key」（`versionKey`／`chapter` 受控，也可不传自己管）与切换回调
 *   `onLocationChange`——组件不改 URL，宿主（网站）据此改地址；
 * - 版式交给 Reader/ReaderShell（目录、书影、工具条、翻页），外观走 --bim-* 令牌。
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AuthorInfo, CollatedEditionIndex } from '../types';
import type { IndexStorage } from '../storage/types';
import { createTextApi } from '../core/text-api';
import type { TextChapterContent, TextChapter, TextIndex, TextManifest, TextUpstream, TextVersion } from '../core/text-model';
import { isCollatedKind, matchChapterAcrossVersions, pickTextVersion, textVersionLabel } from '../core/text-model';
import { useBidUrl } from '../core/bid-url';
import { bim } from '../styles/tokens';
import { useI18n } from '../i18n/use-i18n';
import { ScriptModeScope } from '../i18n/script-scope';
import { LoadingDots } from './common/LoadingDots';
import { NoteText } from './common/NoteText';
import { ReaderShell } from './Reader/ReaderShell';
import type { PanelState } from './Reader/ReaderShell';
import { ReaderMdText, bookMarkingOf, canParagraphize } from './Reader/ReaderText';
import { filterEntitiesByMode } from '../core/entity-annotations';
import { useReaderPrefs } from './Reader/prefs';
import { useChapterImages } from './Reader/useChapterImages';
import { createHoverStore, HoverBound } from './Reader/hover-store';
import type { ReaderPlugin } from './Reader/plugins';
import { useReaderPlugins, useReaderViewport } from './Reader/useReaderPlugins';
import type { ReaderImageOverlay, ReaderImageResolver, ReaderPageImage, ReaderResolveContext, ReaderReportContext, ReaderTocItem, ReaderVersion } from './Reader/types';
import type { JuanCacheEntry, JuanView, WorkLabelCache } from './CollatedEdition';
import {
    JuanRail, JuanReading, groupFileCount, groupMatchState, hasSectionText, useCrossJuanSearch,
} from './CollatedEdition';
import { GujiWarpCanvas, loadImage, type PageWarpData } from './Reader/GujiWarpCanvas';
import type { GujiPageInfo } from '../core/guji-pages';
import { GujiTextViewer } from './Reader/GujiTextViewer';
import { ReaderTextEditor, useReaderEdit } from './Reader/ReaderTextEditor';
import { GapCard } from './Reader/GapCard';
import type { ReaderGap } from '../core/gaps';
import { ZoomPanBox, type ZoomPanHandle } from './Reader/ZoomPanBox';
import { iiifVolumeOf } from '../core/guji-pages';
import { loadReaderChapter, loadReaderFiles, volumeFromChar, readerVersions as filterReaderVersions, type ReaderChapterData } from '../core/reader-data';
import { useChapterWarpData, type ReaderWarpResolver } from './Reader/useChapterWarpData';
import { useChapterEntities, type ReaderEntityResolver } from './Reader/useChapterEntities';
import { useChapterAnnotations, type ReaderAnnotationResolver } from './Reader/useChapterAnnotations';
import { collectionGroups, layoutUnit, textLayoutOf } from '../core/text-layout';
import { headingKey, headingsFromPunct, nestHeadings, parseHeadingKey, sanitizeHeadings, type HeadingNode, type TextHeading } from '../core/text-headings';

/** 对读章：章条目同时声明了逐字文本与像素框（char_file＋cord_file），正文由对读数据排出，版本目录下没有 .txt */
/** 书影预取的页偏移，由近及远：后面三页、前面一页（缓存上限 8 张，够放当前页＋这 4 张） */
const PREFETCH_OFFSETS = [1, 2, 3, -1];

export function isDuiduChapter(c: Pick<TextChapter, 'char_file' | 'cord_file' | 'has_json'> | null | undefined): boolean {
    return !!c && !c.has_json && typeof c.char_file === 'string' && !!c.char_file && typeof c.cord_file === 'string' && !!c.cord_file;
}

/** 正文滚动跨页后，书影等多久（停在这一页）才跟着换 */
const SCROLL_PAGE_SETTLE_MS = 150;

/** 当前位置：哪份版本的哪一章。`isDefault` 时网址里不写版本 key（规格 §六） */
export interface TextLocation {
    key: string;
    /** 章 key（三位编号，如 `003`）；目录还没取到时为 null */
    chapter: string | null;
    isDefault: boolean;
    /** 读者在目录里点了章内标题：标题首字的格位 key（宿主可写进网址的 #）；其余情况不带 */
    anchor?: string;
}

/** 位置为什么变：auto＝组件自己纠正（没给章号、章号/版本无效）；chapter＝读者选了章；version＝读者切了版本 */
export type TextLocationCause = 'auto' | 'chapter' | 'version';

export interface TextReaderProps {
    /** 条目 id（Work 或 Book） */
    id: string;
    transport: IndexStorage;
    /** 当前版本 key（受控）；不传组件自己管，传了但无效时回落 default 并以 `auto` 通知 */
    versionKey?: string | null;
    /** 当前章 key（受控）；不传组件自己管，没给或无效时选第一章并以 `auto` 通知 */
    chapter?: string | null;
    /** 版本或章变了：宿主据此改地址（新 URL 见规格 §六） */
    onLocationChange?: (loc: TextLocation, cause: TextLocationCause) => void;
    /**
     * 章内位置：格位 key（如网址 `#39:1:1`）。给了（或变了）就在当前章正文到手后滚到该字所在的段，
     * 用于分享到某篇、某个标题。只用于带逐字数据的自校本
     */
    anchor?: string | null;
    /** 点关联条目、工具条书名时回调（不传则书名链接按 href 走） */
    onNavigate?: (id: string) => void;
    /** 工具条上的书名；缺省取条目的标题 */
    title?: React.ReactNode;
    /** 书名后的小字；缺省当前版本的来源名 */
    subtitle?: React.ReactNode;
    /**
     * 书影解析（宿主接管，最灵活）。**一般不用传**：给 `resolveFacsimile` 即可，阅读器自己按章条目的 cord 找出书影所在的 IIIF 册。
     */
    resolveImages?: ReaderImageResolver;
    /**
     * 按 IIIF 册取书影页：`(bookId, vol) => 页图列表`。阅读器自己取本章 cord（命中与对读同一份缓存）、
     * 从中得出 `bookId/vol` 再调它；宿主不必再碰 `loadReaderFiles`／`iiifVolumeOf`。`resolveImages` 优先。
     */
    resolveFacsimile?: (bookId: string, vol: string) => Promise<ReaderPageImage[] | null | undefined> | ReaderPageImage[] | null | undefined;
    renderImageOverlay?: ReaderImageOverlay;
    imagePanel?: PanelState;
    allowVertical?: boolean;
    /** 「报告错字」：回传书名、条目 id、当前章、位置锚点与选中文字，宿主据此打开现有反馈入口（不传则不显示） */
    onReportError?: (ctx: ReaderReportContext) => void;
    /** 页脚「最近校订」日期；数据里没有就不传 */
    revisedAt?: string;
    /** 工具条最左「‹ 阅读」回阅读首页的地址（overview#308）；不给不出 */
    backHref?: string;
    /** 返回链接的文字，默认「阅读」 */
    backLabel?: string;
    /**
     * 矫正对读数据提供函数（返回当前卷的透视矫正数据）。**一般不用传**：不传时阅读器按章条目的 `*_file` 声明
     * 自己通过 `transport.getTextFile` 取（见 `loadReaderChapter`）；传了就完全由宿主接管。
     */
    resolveWarpData?: ReaderWarpResolver;
    /**
     * 服务端直出的首章正文与上下章链接（给爬虫和首屏看的同一章文字）：阅读器自己的内容出来之前显示在阅读器之后（流内，卸载时不推动首屏），
     * 之后由阅读器自己卸载。宿主不用再自己挂一段、再用 MutationObserver 盯 DOM 判断何时卸载。
     * 初始渲染＝显示，与服务端一致（水合安全）。
     */
    initialChapter?: ReaderInitialChapter;
    /**
     * 按阅读页规则（`readerVersions`）过一遍 manifest：有全文版时不列整理本，同源有精校时不列粗校。
     * 缺省 true；传 `false` 列出 manifest 的全部版本（如编辑／校对界面要看被盖掉的粗校本）。
     */
    hideSupersededVersions?: boolean;
    /**
     * 工具条上自带的「來源」版本下拉框。缺省 true；宿主自己画「文本」选择（插件 toolbar slot=source，经 `api.versions`／`api.setVersion` 换版本）时传 false。
     */
    versionSelect?: boolean;
    /**
     * 阅读器自己取对读数据时，storage 没有 `getTextFile`（本地／bundle 模式）就退回 `fetch(<base>/<id>/<key>/<file>)`，如 `/data/items`。
     * 不传且 storage 也没有 `getTextFile` 则不自取。
     */
    textFileBase?: string;
    /**
     * 阅读器自取一章的对读数据后回调（每章每次取一回；没有对读数据的章 data 为 null）。
     * 宿主据此记「改字」「校对」的章上下文、补字体等，不用再自己取数。过渡接口：阅读器插件（`onChapter`）落地后由它取代。
     */
    onChapterData?: (info: { chapterKey: string; ctx: ReaderResolveContext; data: ReaderChapterData | null }) => void;
    /** 对读正文的实体标注（entity.json，须带逐字 anchor）；按章取，没有就不画 */
    resolveEntities?: ReaderEntityResolver;
    /** 对读正文的标注层（annotation.json，guji-format spec/11）：按章取；不传时按章条目的 `annotation_file` 自取。八角书名框显示 〔…〕、框内不显示书名号 */
    resolveAnnotations?: ReaderAnnotationResolver;
    /** 点已收录实体（Ctrl／⌘／Shift 点击或键盘回车）进条目页；不传按 `/item/<id>` 整页跳 */
    onEntityNavigate?: (id: string, e: React.MouseEvent<HTMLAnchorElement>) => void;
    /** 直接传入的对读数据 */
    warpData?: PageWarpData | null;
    /**
     * 阅读器插件（设置块、工具条、浮层、按格修饰、格子事件、选字动作；接口见 `Reader/plugins.ts`）。
     * 请保持引用稳定（useMemo／模块常量）。
     */
    plugins?: ReadonlyArray<ReaderPlugin>;
    className?: string;
    style?: React.CSSProperties;
}

/** 书影栏显示的宽度（≥860px；窄屏收起，不取最大的 cord 文件）。服务端与不支持 matchMedia 的环境按宽屏 */
const FACSIMILE_WIDE_QUERY = '(min-width: 860px)';
function useFacsimileWide(): boolean {
    const [wide, setWide] = useState(() => (typeof window === 'undefined' || !window.matchMedia ? true : window.matchMedia(FACSIMILE_WIDE_QUERY).matches));
    useEffect(() => {
        if (!window.matchMedia) return;
        const mq = window.matchMedia(FACSIMILE_WIDE_QUERY);
        const on = () => setWide(mq.matches);
        on();
        mq.addEventListener?.('change', on);
        return () => mq.removeEventListener?.('change', on);
    }, []);
    return wide;
}

const MUTED: React.CSSProperties = { padding: 24, color: bim('desc-fg'), fontSize: 14 };

/** 首屏骨架：书名（宿主给了就有）＋章题与几行正文的占位条＋「加载中」；占位条用细线色（随主题），不闪动（减少动画偏好下也一样） */
function ReaderSkeleton({ title, label, className, style }: { title?: React.ReactNode; label: string; className?: string; style?: React.CSSProperties }) {
    const bar = (w: string, h = 14, mt = 14): React.CSSProperties => ({ width: w, height: h, marginTop: mt, borderRadius: 3, background: bim('rule') });
    return (
        <div className={className} style={{ ...style, padding: '20px 24px', maxWidth: 760, margin: '0 auto' }} aria-busy="true">
            {title && <div style={{ fontSize: 15, color: bim('ink'), fontFamily: bim('font-ui') }}>{title}</div>}
            <div style={bar('42%', 24, 28)} />
            <div style={bar('30%', 12, 10)} />
            {['96%', '100%', '92%', '98%', '64%'].map((w, i) => <div key={i} style={bar(w, 16, i === 0 ? 30 : 14)} />)}
            <p role="status" style={{ marginTop: 24, color: bim('desc-fg'), fontSize: 14, fontFamily: bim('font-ui') }}>{label}</p>
        </div>
    );
}

/** 整理本目录在 JuanReading 里要的形状（类型、质量、考证对象），由 TextIndex 换出来 */
const HTTP_URL = /^https?:\/\//i;
/** 对读数据没带标点时的缺省：模块常量，别每次渲染 new 一个（否则 punctMap／reflowPages 每次都重算） */
const NO_PUNCTUATIONS: never[] = [];
/** 上游说明：只认 http(s) 链接（数据来自文本仓，仍不把任意 scheme 放进 href）；名字、授权、说明全空则不显示 */
function safeUpstream(u: TextUpstream | undefined): TextUpstream | null {
    if (!u || typeof u !== 'object') return null;
    const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
    const url = str(u.url);
    const licenseUrl = str(u.license_url);
    const out: TextUpstream = {
        name: str(u.name),
        url: url && HTTP_URL.test(url) ? url : undefined,
        license: str(u.license),
        license_url: licenseUrl && HTTP_URL.test(licenseUrl) ? licenseUrl : undefined,
        note: str(u.note),
    };
    return out.name || out.license || out.note ? out : null;
}

function asCollatedIndex(id: string, idx: TextIndex): CollatedEditionIndex {
    return {
        work_id: idx.work_id ?? id,
        title: idx.title,
        type: idx.type,
        juan_files: idx.chapters.map(c => c.file),
        juan_metadata: idx.juan_metadata,
        juan_groups: idx.juan_groups,
        references: idx.references,
        target_source: idx.target_source,
        target_source_id: idx.target_source_id,
        text_source: idx.text_source,
        text_quality: idx.text_quality,
    };
}

function unitOf(version: TextVersion | undefined, idx: TextIndex | null): string {
    // 目录模式（spec/07 §3.3a）写了就只认它，不再推断
    const declared = layoutUnit(textLayoutOf(idx));
    if (declared) return declared;
    if (idx?.type === 'kaozhen') return '章';
    if (idx?.juan_metadata && Object.values(idx.juan_metadata).some(m => m.vol_label)) return '冊';
    // 卷在标题符里（heading_levels，GUJI-240）：章就是册，目录写「冊2」而不是「卷2」
    if (Array.isArray(idx?.heading_levels) && idx.heading_levels.length > 0) return '冊';
    return isCollatedKind(version?.kind) ? '卷' : '章';
}

/** 章在目录里的名字：有章名就用章名（已带「卷一」「第三回」这类位置词的不重复加），整理本的章名前补位置（「卷3　正史類」） */
function chapterLabel(c: TextChapter, unit: string, convert: (s: string) => string, withPosition = false): string {
    const pos = convert(`${unit}${c.n}`);
    if (!c.title) return pos;
    const t = convert(c.title);
    return withPosition && !/^[卷冊册章篇回第]/.test(c.title) ? `${pos}　${t}` : t;
}

/** 章内标题 → 目录项：有下级标题的是可选中的分组 */
function headingItems(file: string, nodes: HeadingNode[], convert: (s: string) => string): ReaderTocItem[] {
    return nodes.map(n => ({
        key: headingKey(file, n.anchor),
        label: convert(n.label),
        inChapter: true,
        ...(n.children.length > 0 ? { selectable: true, children: headingItems(file, n.children, convert) } : {}),
    }));
}

/**
 * 目录树：有 juan_groups 按分组，否则平铺。
 * 章有标题（`headingsOf` 给出）时，该章是可选中的分组，下面挂卷、各级标题（spec/04 v0.2 §4.2）。
 */
function buildToc(
    idx: TextIndex, matchStates: Record<string, import('./CollatedEdition').JuanMatchState>, unit: string, convert: (s: string) => string, withPosition: boolean,
    headingsOf: (c: TextChapter) => TextHeading[] = () => [],
): ReaderTocItem[] {
    const byKey = new Map(idx.chapters.map(c => [c.file, c] as const));
    const hintOf = (ms: import('./CollatedEdition').JuanMatchState): React.ReactNode =>
        ms === 'loading' ? '…' : typeof ms === 'number' && ms > 0 ? ms : undefined;
    const leaf = (f: string, label?: string): ReaderTocItem => {
        const c = byKey.get(f);
        const hs = c ? headingsOf(c) : [];
        return {
            key: f,
            label: label ?? (c ? chapterLabel(c, unit, convert, withPosition) : f),
            hint: hintOf(matchStates[f]),
            disabled: matchStates[f] === 0,
            ...(hs.length > 0 ? { selectable: true, children: headingItems(f, nestHeadings(hs), convert) } : {}),
        };
    };
    // vol-collection-juan：按 collection → 册 → 卷 展开（只改目录展开，URL 仍按册；spec/07 §3.3a）
    const colls = collectionGroups(textLayoutOf(idx), idx.chapters.map(c => c.file));
    if (colls.length > 0) {
        return colls.map((g, i) => ({
            key: `group:c${i}`,
            label: convert(g.label),
            hint: groupFileCount(g),
            children: g.files.map(f => leaf(f)),
        }));
    }
    const groups = idx.juan_groups?.filter(g => g.files.some(f => byKey.has(f)) || g.children?.length);
    if (groups && groups.length > 0) {
        const walk = (g: import('../types').JuanGroup, path: string): ReaderTocItem => {
            if (g.files.length === 1 && !g.children?.length) return leaf(g.files[0], convert(g.label));
            const gs = groupMatchState(g, matchStates);
            return {
                key: `group:${path}`,
                label: convert(g.label),
                hint: gs === 'loading' ? '…' : typeof gs === 'number' && gs > 0 ? `${gs}` : groupFileCount(g),
                defaultExpanded: typeof gs === 'number' && gs > 0,
                children: [
                    ...g.files.filter(f => byKey.has(f)).map(f => leaf(f)),
                    ...(g.children ?? []).map((c, i) => walk(c, `${path}.${i}`)),
                ],
            };
        };
        return groups.map((g, i) => walk(g, `${i}`));
    }
    return idx.chapters.map(c => leaf(c.file));
}

/**
 * 对外的阅读器：偏好在这一层持有，字形偏好（scriptMode）用 ScriptModeScope 罩住整个阅读器，
 * 里面凡是取数据文字的地方（useI18n 的 convert）都按「原字／通行繁体／简体」转换（overview#514）。
 */
export const TextReader: React.FC<TextReaderProps> = props => {
    const prefsState = useReaderPrefs();
    const lead = props.initialChapter;
    // 阅读器自己的正文出来了（任何一章）就卸载首章直出文字；取数失败或正文很短一直不出，10 秒后也不再留着
    const [bodyReady, setBodyReady] = useState(false);
    const [expired, setExpired] = useState(false);
    useEffect(() => {
        if (!lead) return;
        const timer = window.setTimeout(() => setExpired(true), 10_000);
        return () => window.clearTimeout(timer);
    }, [lead]);
    const onBodyReady = useCallback(() => setBodyReady(true), []);
    return (
        <>
            <ScriptModeScope mode={prefsState[0].scriptMode}>
                <TextReaderBody {...props} prefsState={prefsState} onBodyReady={lead ? onBodyReady : undefined} />
            </ScriptModeScope>
            {lead && !bodyReady && !expired && <InitialChapterLead data={lead} />}
        </>
    );
};

/** 服务端直出的首章正文（见 `TextReaderProps.initialChapter`） */
export interface ReaderInitialChapter {
    paragraphs: string[];
    /** 正文只给了开头一段：显示「继续阅读」指向 selfHref */
    truncated?: boolean;
    /** 本章规范地址 */
    selfHref?: string;
    prev?: { href: string; label: string };
    next?: { href: string; label: string };
    /** 条目页地址与链接文字 */
    itemHref?: string;
    itemLabel?: string;
}

function InitialChapterLead({ data }: { data: ReaderInitialChapter }) {
    const { t } = useI18n();
    return (
        <section data-reader-lead style={{ maxWidth: 768, margin: '0 auto', padding: '24px 16px', lineHeight: 2 }}>
            {data.paragraphs.map((p, i) => <p key={i} style={{ marginBottom: 16 }}>{p}</p>)}
            {data.truncated && data.selfHref && <p><a href={data.selfHref}>{t('reader.continueReading')}</a></p>}
            <nav style={{ marginTop: 16, display: 'flex', flexWrap: 'wrap', gap: 16, fontSize: 14 }}>
                {data.prev && <a href={data.prev.href} rel="prev">{data.prev.label}</a>}
                {data.next && <a href={data.next.href} rel="next">{data.next.label}</a>}
                {data.itemHref && <a href={data.itemHref}>{data.itemLabel}</a>}
            </nav>
        </section>
    );
}

const TextReaderBody: React.FC<TextReaderProps & { prefsState: ReturnType<typeof useReaderPrefs>; onBodyReady?: () => void }> = ({
    prefsState, onBodyReady,
    id, transport, versionKey: versionKeyProp, chapter: chapterProp, onLocationChange, onNavigate, anchor: anchorProp,
    title, subtitle, resolveImages, resolveFacsimile, renderImageOverlay, imagePanel, allowVertical, onReportError, revisedAt, backHref, backLabel,
    resolveWarpData, textFileBase, onChapterData, hideSupersededVersions = true, warpData: warpDataProp, resolveEntities, resolveAnnotations, onEntityNavigate, plugins: pluginsProp,
    versionSelect = true,
    className, style,
}) => {
    const { t, convert } = useI18n();
    const api = useMemo(() => createTextApi(transport), [transport]);
    const [storedPrefs, setPrefs] = prefsState;
    const buildUrl = useBidUrl();

    const onLocationRef = useRef(onLocationChange);
    onLocationRef.current = onLocationChange;

    // ── manifest ──
    const [manifest, setManifest] = useState<TextManifest | null>(null);
    const [manifestState, setManifestState] = useState<'loading' | 'ready' | 'missing'>('loading');
    useEffect(() => {
        let cancelled = false;
        setManifest(null);
        setManifestState('loading');
        api.getManifest(id)
            .then(m => { if (cancelled) return; if (m) { setManifest(hideSupersededVersions ? filterReaderVersions(m) : m); setManifestState('ready'); } else setManifestState('missing'); })
            .catch(() => { if (!cancelled) setManifestState('missing'); });
        return () => { cancelled = true; };
    }, [api, id, hideSupersededVersions]);

    // ── 当前版本与章（受控或自管） ──
    const versionControlled = versionKeyProp !== undefined;
    const chapterControlled = chapterProp !== undefined;
    const [ownVersion, setOwnVersion] = useState<string | null>(null);
    const [ownChapter, setOwnChapter] = useState<string | null>(null);
    useEffect(() => { setOwnVersion(null); setOwnChapter(null); }, [id]);

    const version = pickTextVersion(manifest, versionControlled ? versionKeyProp : ownVersion);
    const defaultKey = manifest?.versions.find(v => v.key === 'default')?.key ?? manifest?.versions[0]?.key ?? 'default';
    const versionKey = version?.key ?? null;
    const activeChapter = chapterControlled ? chapterProp : ownChapter;

    const notify = useCallback((key: string, chapter: string | null, cause: TextLocationCause, anchor?: string) => {
        onLocationRef.current?.({ key, chapter, isDefault: key === defaultKey, ...(anchor ? { anchor } : {}) }, cause);
    }, [defaultKey]);

    // 宿主给的版本 key 不在 manifest 里：回落 default 并通知，让宿主纠正地址
    useEffect(() => {
        if (!manifest || !versionControlled || versionKeyProp == null) return;
        if (!manifest.versions.some(v => v.key === versionKeyProp)) notify(defaultKey, null, 'auto');
    }, [manifest, versionControlled, versionKeyProp, defaultKey, notify]);

    // ── 目录（带缓存，切版本前要先看新目录的章） ──
    const indexCache = useRef(new Map<string, TextIndex | null>());
    useEffect(() => { indexCache.current.clear(); }, [api, id]);
    const loadIndex = useCallback(async (key: string): Promise<TextIndex | null> => {
        const ck = `${id}\n${key}`;
        if (indexCache.current.has(ck)) return indexCache.current.get(ck) ?? null;
        const idx = await api.getIndex(id, key).catch(() => null);
        if (idx) indexCache.current.set(ck, idx);
        return idx;
    }, [api, id]);

    /*
     * 目录连同它所属的 (id, 版本) 一起存。版本／作品一变，上一份目录在 effect 清掉之前还会在手上渲染一帧：
     * 若不核对归属，下面「章无效就回第一章」会拿旧版目录去判新版的章，向宿主发 auto 通知把章切回卷一
     * （水合后宿主 resolve 出起始卷时间歇复现）。归属对不上就当目录还没到。
     */
    const [indexRec, setIndexRec] = useState<{ owner: string; idx: TextIndex } | null>(null);
    const [indexState, setIndexState] = useState<'loading' | 'ready' | 'failed'>('loading');
    const indexOwner = versionKey ? `${id}\n${versionKey}` : null;
    const index = indexRec && indexRec.owner === indexOwner ? indexRec.idx : null;
    useEffect(() => {
        if (!versionKey) return;
        let cancelled = false;
        const owner = `${id}\n${versionKey}`;
        setIndexRec(null);
        setIndexState('loading');
        loadIndex(versionKey).then(idx => {
            if (cancelled) return;
            if (idx && idx.chapters.length > 0) { setIndexRec({ owner, idx }); setIndexState('ready'); } else setIndexState('failed');
        });
        return () => { cancelled = true; };
    }, [id, versionKey, loadIndex]);

    // 没给章或章无效：选第一章并通知
    useEffect(() => {
        if (!index || !versionKey) return;
        const hit = activeChapter != null && index.chapters.some(c => c.file === activeChapter);
        if (hit) return;
        const first = index.chapters[0].file;
        if (!chapterControlled) setOwnChapter(first);
        notify(versionKey, first, 'auto');
    }, [index, versionKey, activeChapter, chapterControlled, notify]);

    /* 受控的 chapter 缺失或无效时，渲染用第一章（同时以 auto 通知宿主纠正），不能空白等宿主回写 */
    const effectiveChapter = index
        ? (activeChapter != null && index.chapters.some(c => c.file === activeChapter) ? activeChapter : index.chapters[0].file)
        : activeChapter;
    const chapterMeta = useMemo(
        () => (index && effectiveChapter ? index.chapters.find(c => c.file === effectiveChapter) ?? null : null),
        [index, effectiveChapter],
    );

    // ── 切换 ──
    const versionSeq = useRef(0);
    const handleVersionChange = useCallback(async (newKey: string) => {
        if (!manifest || newKey === versionKey || !manifest.versions.some(v => v.key === newKey)) return;
        const seq = ++versionSeq.current;
        const target = await loadIndex(newKey);
        if (seq !== versionSeq.current) return;
        const prev = chapterMeta ?? (effectiveChapter ? { file: effectiveChapter } : null);
        const chapter = matchChapterAcrossVersions(prev, target);
        if (!versionControlled) setOwnVersion(newKey);
        if (!chapterControlled) setOwnChapter(chapter);
        notify(newKey, chapter, 'version');
    }, [manifest, versionKey, loadIndex, chapterMeta, effectiveChapter, versionControlled, chapterControlled, notify]);

    // ── 章内标题：目录点标题、宿主给 anchor → 滚到该段；正文滚动 → 目录高亮当前标题 ──
    const [pendingAnchor, setPendingAnchor] = useState<{ chapter: string; anchor: string; nonce: number; highlight?: boolean } | null>(null);
    const [visibleHeading, setVisibleHeading] = useState<{ chapter: string; anchor: string } | null>(null);
    const anchorNonce = useRef(0);
    // highlight：宿主地址（#页:列:格）带来的跳转要把那个格子标出来；目录点标题、插件滚动不标
    const goToAnchor = useCallback((chapter: string, anchor: string, highlight?: boolean) => {
        setPendingAnchor({ chapter, anchor, nonce: ++anchorNonce.current, ...(highlight ? { highlight: true } : {}) });
        setVisibleHeading({ chapter, anchor });
    }, []);

    const handleSelectChapter = useCallback((ck: string) => {
        if (!versionKey) return;
        const h = parseHeadingKey(ck);
        if (h) {
            goToAnchor(h.chapter, h.anchor);
            if (!chapterControlled) setOwnChapter(h.chapter);
            notify(versionKey, h.chapter, 'chapter', h.anchor);
            return;
        }
        if (!chapterControlled) setOwnChapter(ck);
        notify(versionKey, ck, 'chapter');
    }, [versionKey, chapterControlled, notify, goToAnchor]);

    // 宿主给的章内位置（网址 #格位）：给了或变了才跳一次
    const lastAnchorProp = useRef<string | null>(null);
    useEffect(() => {
        if (!anchorProp || !effectiveChapter || anchorProp === lastAnchorProp.current) return;
        lastAnchorProp.current = anchorProp;
        goToAnchor(effectiveChapter, anchorProp, true);
    }, [anchorProp, effectiveChapter, goToAnchor]);
    useEffect(() => { if (!anchorProp) lastAnchorProp.current = null; }, [anchorProp]);

    // ── 章内容 ──
    const [content, setContent] = useState<TextChapterContent | null>(null);
    /*
     * 「加载中」由「已取到的是不是当前这一章」推出来，不另设标志：原来的标志在 effect 里才置真，
     * 目录到手后的第一帧里它还是假、正文又是空，会先闪一下「无法加载章节内容」（慢网下肉眼可见，overview#359 P2-8）。
     */
    const chapterKey = versionKey && chapterMeta ? `${id}\n${versionKey}\n${chapterMeta.file}` : null;
    const [loadedKey, setLoadedKey] = useState<string | null>(null);
    const contentLoading = chapterKey !== null && loadedKey !== chapterKey;
    const contentSeq = useRef(0);
    useEffect(() => {
        if (!versionKey || !chapterMeta) return;
        const seq = ++contentSeq.current;
        const key = `${id}\n${versionKey}\n${chapterMeta.file}`;
        setContent(null);
        // 对读章（同时声明了 char_file 与 cord_file）的正文来自对读数据，没有 .txt：不发这个必然 404 的请求（GUJI-631）
        if (isDuiduChapter(chapterMeta)) { setLoadedKey(key); return; }
        api.getChapter(id, versionKey, chapterMeta.file, { json: !!chapterMeta.has_json })
            .then(c => { if (seq === contentSeq.current) setContent(c); })
            .catch(() => { if (seq === contentSeq.current) setContent(null); })
            .finally(() => { if (seq === contentSeq.current) setLoadedKey(key); });
    }, [api, id, versionKey, chapterMeta]);

    // ── 跨章搜索（整理本） ──
    const isCollated = isCollatedKind(version?.kind);
    const [searchQuery, setSearchQuery] = useState('');
    useEffect(() => { setSearchQuery(''); }, [id, versionKey]);
    const loadEntry = useMemo(
        () => (versionKey && isCollated
            ? async (f: string): Promise<JuanCacheEntry> => {
                const c = await api.getChapter(id, versionKey, f, { json: true });
                return { juan: c?.json ?? null, rawText: c?.md ?? null };
            }
            : null),
        [api, id, versionKey, isCollated],
    );
    const isKaozhen = index?.type === 'kaozhen';
    const chapterKeys = useMemo(() => index?.chapters.map(c => c.file) ?? [], [index]);
    const { matchStates } = useCrossJuanSearch({
        resetKey: `${id}\n${versionKey ?? ''}`,
        load: loadEntry,
        files: chapterKeys,
        activeFile: effectiveChapter ?? null,
        activeJuan: content?.json ?? null,
        activeRawText: content?.md ?? null,
        query: searchQuery,
        isKaozhen,
    });
    const workLabelCacheRef = useRef<WorkLabelCache>(new Map());
    useEffect(() => { workLabelCacheRef.current.clear(); }, [id]);

    const resolveCtx = useMemo<ReaderResolveContext>(() => ({ versionKey, chapter: (chapterMeta as Record<string, unknown> | null) ?? null }), [versionKey, chapterMeta]);
    // 对读数据：宿主没接管（没传 resolveWarpData／resolveEntities）且存储取得到文件，就按章条目的声明自己取
    const wideForCord = useFacsimileWide();
    const canSelfLoad = typeof transport.getTextFile === 'function' || !!textFileBase;
    const onChapterDataRef = useRef(onChapterData);
    onChapterDataRef.current = onChapterData;
    const selfWarp = useMemo<ReaderWarpResolver | undefined>(() => (
        resolveWarpData || warpDataProp !== undefined || !canSelfLoad ? undefined : async (chapterKey, ctx) => {
            const data = await loadReaderChapter(transport, { id, versionKey: ctx?.versionKey, chapter: ctx?.chapter }, { cord: wideForCord, textFileBase });
            if (ctx?.chapter) onChapterDataRef.current?.({ chapterKey, ctx, data });
            return data?.warpData ?? null;
        }
    ), [resolveWarpData, warpDataProp, canSelfLoad, transport, id, wideForCord, textFileBase]);
    const selfEntities = useMemo<ReaderEntityResolver | undefined>(() => (
        resolveEntities || !canSelfLoad ? undefined : async (_chapterKey, ctx) => (
            (await loadReaderFiles(transport, { id, versionKey: ctx?.versionKey, chapter: ctx?.chapter }, { cord: wideForCord, textFileBase }))?.entity ?? null
        )
    ), [resolveEntities, canSelfLoad, transport, id, wideForCord, textFileBase]);
    const selfAnnotations = useMemo<ReaderAnnotationResolver | undefined>(() => (
        resolveAnnotations || !canSelfLoad ? undefined : async (_chapterKey, ctx) => (
            (await loadReaderFiles(transport, { id, versionKey: ctx?.versionKey, chapter: ctx?.chapter }, { cord: wideForCord, textFileBase }))?.annotation ?? null
        )
    ), [resolveAnnotations, canSelfLoad, transport, id, wideForCord, textFileBase]);
    // 书影：宿主给了 resolveFacsimile（没接管 resolveImages）就自己从 cord 得册号再要书影
    const selfImages = useMemo<ReaderImageResolver | undefined>(() => (
        resolveImages || !resolveFacsimile || !canSelfLoad ? undefined : async (_chapterKey, ctx) => {
            const files = await loadReaderFiles(transport, { id, versionKey: ctx?.versionKey, chapter: ctx?.chapter }, { cord: wideForCord, textFileBase });
            const vol = files?.cord ? iiifVolumeOf(files.cord) : files?.cordSkipped ? volumeFromChar(files.char) : null;
            return vol ? resolveFacsimile(vol.bookId, vol.vol) : null;
        }
    ), [resolveImages, resolveFacsimile, canSelfLoad, transport, id, wideForCord, textFileBase]);
    const images = useChapterImages(resolveImages ?? selfImages, effectiveChapter ?? null, resolveCtx, id);
    // 自取对读数据要按章条目里的文件名（char_file／cord_file）取：目录没到、chapterMeta 还是空时 effectiveChapter 已是网址里的章号，
    // 此时就开始「取」只会立刻得到空并记成已结算，目录一到 warpLoading 为假、书影栏没占位（预留失效，线上实测 CLS 0.58）。
    // 所以自取时章 key 等 chapterMeta 到手才给；宿主自己接管（resolveWarpData／warpDataProp）的照旧用章号
    const warpKey = resolveWarpData || warpDataProp !== undefined || chapterMeta ? effectiveChapter ?? null : null;
    const { warpData, loading: warpLoading } = useChapterWarpData(resolveWarpData ?? selfWarp, warpDataProp, warpKey, resolveCtx, id);
    // 本章有没有夹注／小注：决定「只看正文」开关出不出。对读章看字格（sub 后缀、lane），其余看正文里有没有 `<…>`
    const hasNotes = useMemo(() => {
        if (warpData) {
            const pages = ((warpData as any).pages ?? [{ columns: (warpData as any).columns ?? [] }]) as { columns: { chars?: { sub?: string | null; lane?: string }[] }[] }[];
            return pages.some(pg => pg.columns.some(c => (c.chars ?? []).some(ch => !!ch.sub || ch.lane === 'solo' || ch.lane === 'jz_r' || ch.lane === 'jz_l')));
        }
        const NOTE_RE = /<(?![!/\s>])[^<>]+>/;
        if (content?.md && NOTE_RE.test(content.md)) return true;
        return !!content?.json && NOTE_RE.test(JSON.stringify(content.json));
    }, [warpData, content]);
    // 阅读器自己的正文到手了：通知外层卸载服务端直出的首章文字（initialChapter）
    const bodyReady = !contentLoading && chapterKey !== null && (!!warpData || !!content?.md || !!content?.json);
    useEffect(() => { if (bodyReady) onBodyReady?.(); }, [bodyReady, onBodyReady]);
    // 换章时书影栏：之前开着（有书影／对读书影），新章的数据到手前保持开着并显示「加载书影…」，不收起再弹开（栏宽变两次、正文横移）。
    // 首次进入不撑开（GUJI-181），所以要先见过书影才算
    const sawImagesRef = useRef(false);
    if (warpData || (images.images && images.images.length > 0)) sawImagesRef.current = true;
    useEffect(() => { sawImagesRef.current = false; }, [id]);
    const waitingImages = images.loading || (isDuiduChapter(chapterMeta) && warpLoading && !warpData);
    const keepImgPanel = sawImagesRef.current && waitingImages;
    // 对读章（章条目声明了逐字文本与像素框）的书影栏几乎必有：对读数据还在路上时先把栏占位撑开（宽屏、宿主没明说关），
    // 数据到了正文画进来、栏里换成书影，正文不再横向挪动（正式站实测书影栏晚弹开，正文被推窄，CLS 0.54）。
    // GUJI-181 的「首次进入不撑开」只对没有对读声明的书保留（没书影的书会开一下又收）。
    const reservePanel = wideForCord && isDuiduChapter(chapterMeta) && warpLoading && !warpData && imagePanel !== 'closed';
    const switchingImages = keepImgPanel || reservePanel;
    const entitySpans = useChapterEntities(resolveEntities ?? selfEntities, effectiveChapter ?? null, resolveCtx, id);
    const annotationSpans = useChapterAnnotations(resolveAnnotations ?? selfAnnotations, effectiveChapter ?? null, resolveCtx, id);
    // 专名号：用户没选过（properNameMode==null）时，本章有专名层数据就默认 full（没有就 off，不画空线）；选过就照用户的
    const properNameMode = storedPrefs.properNameMode ?? (entitySpans.length > 0 ? 'full' : 'off');
    const prefs = useMemo(() => ({ ...storedPrefs, properNameMode }), [storedPrefs, properNameMode]);
    // 对读正文要画的实体：按专名号档位筛（lite＝人名、地名、朝代）；书名只看 showWorks，与档位无关
    const drawnEntities = useMemo(
        () => filterEntitiesByMode(entitySpans, properNameMode, { showWorks: prefs.showWorks }),
        [entitySpans, properNameMode, prefs.showWorks],
    );
    const [selectedCharIds, setSelectedCharIds] = useState<Set<string>>(new Set());
    // 点正文里的插图块：选中它（图 id），书影栏标出原框；选了字就清掉
    const [selectedFig, setSelectedFig] = useState<string | null>(null);
    // 悬停的字不进顶层 state（每划过一个字就会重渲染整个阅读器），只有书影画布与正文订阅（GUJI-630）
    const [hover] = useState(createHoverStore);
    const [showPunctuation, setShowPunctuation] = useState<boolean>(true);
    // 书影保留空白：走阅读偏好（持久化；设置面板里的勾选框与书影区的分段按钮是同一个偏好）
    // 图源已无空白：没有「去空白」可言，整图显示（与偏好无关，偏好值不动）
    const trimmed = version?.facsimile?.trimmed ?? false;
    const preserveMargins = trimmed ? true : storedPrefs.preserveMargins;
    const setPreserveMargins = useCallback((v: boolean) => setPrefs({ preserveMargins: v }), [setPrefs]);
    // 书影缩放：倍数（显示百分比、放大后换原图档）；翻页按钮带正文滚动用的触发器
    const zoomRef = useRef<ZoomPanHandle>(null);
    const [zoomScale, setZoomScale] = useState(1);
    const [scrollTarget, setScrollTarget] = useState<{ page: number; nonce: number } | null>(null);
    // 带真透视数据的那一页（如卷二第 10 页的版心拼接）；整册只有逐字坐标、没有透视时为 null
    const nativeWarpPage = (w: PageWarpData | null | undefined): number | null => {
        const p = parseInt(w?.page_id?.split(':')[1] ?? '', 10);
        return isNaN(p) ? null : p;
    };
    // 起始页：本章第一个有字的页（与正文开头同一页；无字页只供翻页，不当起点），没有有字页才取带透视的那页。
    // 原先先取带透视的那页（卷二第 10 页样张）：一开页就下两张原图档，紧接着正文滚动跟随又换回第 3 页，白下（GUJI-631）
    const firstPageOf = (w: PageWarpData | null | undefined): number => {
        const pages = ((w as any)?.pages ?? []) as GujiPageInfo[];
        return pages.find(p => p.columns.some(c => c.chars.length > 0))?.page ?? nativeWarpPage(w) ?? pages[0]?.page ?? 1;
    };
    const [activePage, setActivePage] = useState<number>(() => firstPageOf(warpData));
    // 起始页只在「这一章的对读数据第一次到手」时定，并且在渲染阶段就定下来、不放进 effect：
    //   - effect 要等这一帧画完才跑，书影区会先带着旧页号（数据未到时的初值）画出来，读者与 e2e 都可能读到过渡页号；
    //   - 宿主重取数据（resolve／章元数据／transport 的身份变了就会重取）也会得到一个新的 warpData 对象，
    //     若每次都当成「刚到手」，读到第 50 页会被甩回第 3 页；同一章里换了数据只在当前页已不存在时才回起始页。
    const warpChapterKey = `${id}\n${versionKey}\n${effectiveChapter ?? ''}`;
    const [warpStart, setWarpStart] = useState({ key: warpChapterKey, data: warpData, started: !!warpData });
    if (warpStart.key !== warpChapterKey) {
        // 换章：旧章的数据还在，等新章的数据到了再定起始页
        setWarpStart({ key: warpChapterKey, data: warpData, started: false });
    } else if (warpData !== warpStart.data) {
        setWarpStart({ key: warpChapterKey, data: warpData, started: !!warpData });
        if (warpData) {
            const pages = ((warpData as any).pages ?? []) as GujiPageInfo[];
            if (!warpStart.started || !pages.some(p => p.page === activePage)) setActivePage(firstPageOf(warpData));
        }
    }

    useEffect(() => {
        setSelectedCharIds(new Set());
        hover.set(null);
    }, [effectiveChapter, versionKey, hover]);

    // 当前这一册现算的标题（index.json 没有 headings 缓存时用）：对读数据确是这一章的才算。
    // 本章有缓存就不算——整章逐字扫一遍，手机上首帧要多花约 40ms（6× 降速约 240ms）；
    // 目录（index.json）还没到时也先不算，到了再看要不要（对读数据可能先于目录到）
    const warpIsCurrent = warpStart.key === warpChapterKey && warpStart.started;
    const needLiveHeadings = !!chapterMeta && sanitizeHeadings(chapterMeta.headings).length === 0;
    const liveHeadings = useMemo<TextHeading[]>(
        () => (needLiveHeadings && warpIsCurrent && warpData ? headingsFromPunct((warpData as any).pages, (warpData as any).punctuations) : []),
        [needLiveHeadings, warpIsCurrent, warpData],
    );
    const headingsOf = useCallback((c: TextChapter): TextHeading[] => {
        const cached = sanitizeHeadings(c.headings);
        if (cached.length > 0) return cached;
        return c.file === effectiveChapter ? liveHeadings : [];
    }, [effectiveChapter, liveHeadings]);

    // 划词或点击字发生跨页或翻页时的处理：总是以选区的第一个字所在的页码作为当前书影显示页
    const handleSelectionUpdate = useCallback((ids: string[]) => {
        setSelectedCharIds(new Set(ids));
        if (ids.length > 0) {
            // 解析第一个字符所在的页码 (id 格式为 <page>:<col>:<slot>[sub])
            const firstId = ids[0];
            const pagePart = parseInt(firstId.split(':')[0], 10);
            if (!isNaN(pagePart)) {
                setActivePage(pagePart);
            }
        }
    }, []);

    // 页号 → 本页信息（IIIF 页序、canvas 尺寸、逐字框），来自 pages.json
    const pageInfos = useMemo(() => {
        const m = new Map<number, GujiPageInfo>();
        for (const p of ((warpData as any)?.pages ?? []) as GujiPageInfo[]) m.set(p.page, p);
        return m;
    }, [warpData]);
    const warpPageNo = nativeWarpPage(warpData);

    // 页号 → 书影图：优先按 IIIF 页序（拆页的页号≠leaf 号），没有页序时退回「页号＝leaf 号」
    const imageOfPage = useCallback((page: number) => {
        const list = images.images;
        if (!list || list.length === 0) return undefined;
        const seq = pageInfos.get(page)?.seq;
        return (seq ? list.find(i => i.seq === seq) : undefined) ?? list.find(i => i.pageNo === page) ?? list[page - 1];
    }, [images.images, pageInfos]);

    // 书影图片 URL：只有带真透视数据的那一页要原图精度；其余页整幅平铺，阅读档（1200 宽）足够，解码与上传纹理都轻得多。
    // 放大到 1.5 倍以上换原图档（阅读档 1200 宽放大会糊）
    const zoomedIn = zoomScale > 1.5;
    const imageUrlOfPage = useCallback((page: number, hires = false): string => {
        const found = imageOfPage(page);
        if (found) return page === warpPageNo || hires ? (found.hiresUrl ?? found.url) : found.url;
        return page === warpPageNo ? ((warpData as any)?.imageUrl ?? '') : '';
    }, [imageOfPage, warpData, warpPageNo]);
    const activeImageUrl = useMemo(() => imageUrlOfPage(activePage, zoomedIn), [imageUrlOfPage, activePage, zoomedIn]);

    // 书影翻页：上一页／下一页取本章对读页列表里相邻的页；翻到的页同时让正文滚到该页开头
    // 无字页（书脊签、封面签条、空白页）也在列表里，翻得到、只显示书影；正文里没有这些页，翻到时正文不动
    const pageNumbers = useMemo(() => [...pageInfos.keys()].sort((a, b) => a - b), [pageInfos]);
    // 翻页按「最新的当前页」算，不按这一次渲染闭包里的页号：渲染还没跟上（正文很长、机器慢）时连按两次方向键，
    // 第二次读到旧页号会翻错方向（3→4 后紧跟一次「‹」得到 2，而不是 3）
    const activePageRef = useRef(activePage);
    activePageRef.current = activePage;
    // 主动翻页后一小段时间内，正文滚动联动报上来的「视口所在页」不改页号。锁必须在点击处理函数里就上好：
    // 渲染这次点击之前，React 会先冲刷上一次渲染还没来得及跑的 effect（机器慢时会堆积），其中的页追踪
    // 此时正文还没滚到新页，会报旧页、把刚设的新页号覆盖掉（页号停在旧页、正文却已滚走）。
    // 正文那边的 800ms 锁要等本次渲染后的滚动 effect 才设，赶不上这一拍。
    const navLockUntil = useRef(0);
    // 正文滚动跟随的书影页：换页后要停 SCROLL_PAGE_SETTLE_MS 才真的换（快速划过的页不逐页换图）。
    // 每换一页都要换纹理、重画书影、重渲染阅读器，逐页跟是滚动掉帧的主因之一（GUJI-630）
    const settle = useRef<{ page: number | null; timer: ReturnType<typeof setTimeout> | null }>({ page: null, timer: null });
    const handleVisiblePage = useCallback((p: number) => {
        const s = settle.current;
        if (p === s.page) return;
        if (s.timer) { clearTimeout(s.timer); s.timer = null; }
        s.page = null;
        if (p === activePageRef.current || Date.now() < navLockUntil.current) return;
        s.page = p;
        s.timer = setTimeout(() => {
            s.timer = null;
            s.page = null;
            if (Date.now() < navLockUntil.current || activePageRef.current === p) return;
            activePageRef.current = p;
            setActivePage(p);
        }, SCROLL_PAGE_SETTLE_MS);
    }, []);
    useEffect(() => () => { if (settle.current.timer) clearTimeout(settle.current.timer); }, []);
    const goToPage = useCallback((next: number) => {
        if (activePageRef.current === next || !pageInfos.has(next)) return;
        navLockUntil.current = Date.now() + 1000;
        activePageRef.current = next;
        setActivePage(next);
        // 无字页在正文里也有占位条（「暫無錄文」），翻到它时正文跟着滚过去
        setScrollTarget(t => ({ page: next, nonce: (t?.nonce ?? 0) + 1 }));
    }, [pageInfos]);
    // 缺页：缺在第 afterPage 张图之后的占位卡，书影翻页时算「多一步」，不占页号。挂在「页号 ≤ afterPage 的最后一页」之后；
    // afterPage 在第一页之前（0）的挂在第一页之前。viewGap 记着正在看哪张占位卡，换页（含滚动联动）即作废
    const gapList = useMemo<ReaderGap[]>(() => {
        const g = (warpData as any)?.gaps;
        return Array.isArray(g) ? (g as ReaderGap[]) : [];
    }, [warpData]);
    const gapAfterPage = useMemo(() => {
        const m = new Map<number, ReaderGap>();
        for (const g of gapList) {
            let anchor: number | null = null;
            for (const p of pageNumbers) { if (p <= g.afterPage) anchor = p; else break; }
            if (anchor !== null && !m.has(anchor)) m.set(anchor, g);
        }
        return m;
    }, [gapList, pageNumbers]);
    const gapBeforeFirst = useMemo(() => (pageNumbers.length > 0 ? gapList.find(g => g.afterPage < pageNumbers[0]) ?? null : null), [gapList, pageNumbers]);
    const [viewGap, setViewGap] = useState<{ page: number; pos: 'before' | 'after' } | null>(null);
    useEffect(() => { if (viewGap && viewGap.page !== activePage) setViewGap(null); }, [viewGap, activePage]);
    const shownGap = viewGap && viewGap.page === activePage
        ? (viewGap.pos === 'before' ? gapBeforeFirst : gapAfterPage.get(activePage) ?? null)
        : null;
    const flipPage = useCallback((delta: number) => {
        const cur = activePageRef.current;
        const i = pageNumbers.indexOf(cur);
        // 正在看占位卡：后翻＝过了缺页（「之后」卡到下一页，「之前」卡到本页）；前翻＝回到「之后」卡所在的那页
        if (viewGap && viewGap.page === cur) {
            if (delta > 0) {
                setViewGap(null);
                if (viewGap.pos === 'after') { const n = pageNumbers[i + 1]; if (n !== undefined) goToPage(n); }
            } else if (viewGap.pos === 'after') setViewGap(null);
            return;
        }
        if (delta > 0 && gapAfterPage.has(cur)) { setViewGap({ page: cur, pos: 'after' }); return; }
        if (delta < 0 && i === 0 && gapBeforeFirst) { setViewGap({ page: cur, pos: 'before' }); return; }
        const next = pageNumbers[i < 0 ? 0 : i + delta];
        if (next === undefined || next === cur) return;
        goToPage(next);
        // 往回翻进一页，而那页后面有缺页：先停在占位卡上
        if (delta < 0 && gapAfterPage.has(next)) setViewGap({ page: next, pos: 'after' });
    }, [pageNumbers, goToPage, viewGap, gapAfterPage, gapBeforeFirst]);
    // 输入页码跳转：越界夹到首／末页；列表里没有的页号（跳号）取最近的一页；非数字返回 null（调用方还原输入框）
    const resolveTypedPage = useCallback((raw: string): number | null => {
        const m = raw.trim().match(/^\d+$/);
        if (!m || pageNumbers.length === 0) return null;
        const parsed = parseInt(raw.trim(), 10);
        const n = Number.isFinite(parsed) ? parsed : Number.MAX_SAFE_INTEGER; // 超长数字串会解析成 Infinity：当作超出末页
        return pageNumbers.reduce((best, p) => (Math.abs(p - n) < Math.abs(best - n) ? p : best), pageNumbers[0]);
    }, [pageNumbers]);
    const [pageDraft, setPageDraft] = useState<string | null>(null);
    const pageDraftRef = useRef<string | null>(null);
    const editPageDraft = useCallback((v: string) => { pageDraftRef.current = v; setPageDraft(v); }, []);
    const commitPageDraft = useCallback(() => {
        const d = pageDraftRef.current;
        pageDraftRef.current = null;
        setPageDraft(null); // 无论成功与否都回到「显示当前页号」
        if (d === null) return;
        const target = resolveTypedPage(d);
        if (target !== null) goToPage(target);
    }, [resolveTypedPage, goToPage]);
    const activeIdx = pageNumbers.indexOf(activePage);
    const lastPage = activeIdx >= 0 && activeIdx >= pageNumbers.length - 1;
    const viewingAfter = !!shownGap && viewGap?.pos === 'after';
    const viewingBefore = !!shownGap && viewGap?.pos === 'before';
    const canFlipPrev = viewingAfter || (!shownGap && (activeIdx > 0 || (activeIdx === 0 && !!gapBeforeFirst)));
    const canFlipNext = activeIdx >= 0 && (viewingBefore || (viewingAfter ? !lastPage : (!lastPage || gapAfterPage.has(activePage))));
    // 键盘翻页只在书影区获得焦点时响应，不占用全局方向键（正文滚动要用）
    const onFacsimileKeyDown = useCallback((e: React.KeyboardEvent) => {
        if (e.altKey || e.ctrlKey || e.metaKey) return;
        const tag = (e.target as HTMLElement).tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); flipPage(-1); }
        else if (e.key === 'ArrowRight' || e.key === 'PageDown') { e.preventDefault(); flipPage(1); }
    }, [flipPage]);

    // 预取后面三页、前面一页的书影（由近及远）：滚动时下几页已在缓存里，不用等网络。
    // 用的是 loadImage，与正式显示同一缓存键（同一 URL，经宿主取图钩子），不会为同一页发第二次请求。
    // 书影栏不可见（手机端收起、尚未展开）时不预取——原先照下照解码，手机首屏白白多十几张图（GUJI-629）
    const facsimileRef = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!warpData) return;
        const panel = facsimileRef.current;
        if (!panel || panel.offsetWidth === 0) return;
        for (const d of PREFETCH_OFFSETS) {
            const u = imageUrlOfPage(activePage + d);
            if (u) void loadImage(u);
        }
    }, [warpData, activePage, imageUrlOfPage]);

    // 当前页的画布数据：本页有透视数据就用它；否则整幅原图铺满、字框用逐字坐标（canvas 像素，与书影同一坐标系）
    const activePageData = useMemo<PageWarpData | null>(() => {
        if (!warpData) return null;
        if (activePage === warpPageNo) return warpData;
        const info = pageInfos.get(activePage);
        if (info && info.width > 0 && info.height > 0) {
            return {
                page_id: `p:${activePage}`,
                title: `第${activePage}頁`,
                image_size: [info.width, info.height],
                total_warped_w: info.width,
                columns: [{
                    col: 1,
                    warped_w: info.width,
                    warped_h: info.height,
                    offset_x: 0,
                    strips: [],
                    chars: info.columns.flatMap(c => c.chars).map(ch => ({
                        id: ch.id, char: ch.char, slot: ch.slot, pos: ch.pos, sub: ch.sub,
                        bbox_col: ch.bbox ?? [0, 0, 0, 0],
                    })),
                }],
                // 插图块（图列）的框：书影栏画虚线框
                ...(info.columns.some(c => c.kind === 'figure' && c.figBox)
                    ? { figBlocks: info.columns.filter(c => c.kind === 'figure' && c.figBox).map(c => ({ id: c.fig!, box: c.figBox! })) }
                    : {}),
            };
        }
        // 没有逐字坐标的老数据：用本册带透视页的版框模板估位（夹注左右各半格）
        const pInfo = (warpData as any).pages?.find((p: any) => p.page === activePage);
        const [tw, th] = warpData.image_size || [2386, 3082];
        // 既无逐字坐标、也无版框模板（宿主没取像素框，如窄屏不取 cord，GUJI-700）：没法估位，书影栏回落普通书影。
        // 否则按 0 尺寸折算，字框全是 NaN／Infinity，每次选字重渲染都在控制台报几百条错
        if (!(tw > 0 && th > 0)) return null;
        const img = imageOfPage(activePage);
        const iw = img?.width ?? tw;
        const ih = img?.height ?? th;
        const sx = iw / tw, sy = ih / th;
        const tmpl = new Map<number, { x0: number; x1: number; top: number; slotH: number }>();
        for (const c of warpData.columns) {
            const xs = (c.strips || []).flatMap(st => st.srcQuad.map(pt => pt[0]));
            if (xs.length === 0) continue;
            const top = (c as any).top_y ?? 0;
            const bottom = (c as any).bottom_y ?? top + c.warped_h;
            tmpl.set(c.col, { x0: Math.min(...xs), x1: Math.max(...xs), top, slotH: (bottom - top) / 21 });
        }
        return {
            page_id: `p:${activePage}`,
            title: `第${activePage}頁`,
            image_size: [iw, ih],
            total_warped_w: iw,
            columns: pInfo ? pInfo.columns.map((col: any) => {
                const t = tmpl.get(col.col) ?? { x0: 0, x1: 0, top: 0, slotH: 118 };
                return {
                    col: col.col,
                    warped_w: iw,
                    warped_h: ih,
                    offset_x: 0,
                    strips: [],
                    chars: col.chars.map((ch: any) => {
                        const slot = ch.slot ?? ch.pos ?? 0;
                        const y0 = (t.top + (slot - 1) * t.slotH) * sy;
                        const mid = (t.x0 + t.x1) / 2;
                        const [xa, xb] = ch.sub === 'a' ? [mid, t.x1] : ch.sub === 'b' ? [t.x0, mid] : [t.x0, t.x1];
                        return { ...ch, bbox_col: [xa * sx, y0, xb * sx, y0 + t.slotH * sy] };
                    }),
                };
            }) : [],
        };
    }, [warpData, activePage, warpPageNo, pageInfos, imageOfPage]);

    const { entryTitle, authors } = useEntryInfo(id, transport, title === undefined);

    // 「正文／条目」看法：换章回到正文
    const [juanView, setJuanView] = useState<JuanView>('text');
    useEffect(() => { setJuanView('text'); }, [effectiveChapter, versionKey]);

    // 目录：只在目录、跨章搜索结果、当前章标题变了时重建（原先每次渲染都重建，滚动换页、悬停都会触发，GUJI-630）
    const tocMemo = useMemo(
        () => (index ? buildToc(index, matchStates, unitOf(version, index), convert, isCollated, headingsOf) : []),
        [index, matchStates, version, convert, isCollated, headingsOf],
    );

    // ── 插件 ──
    // 标点开关在这里改写成内置插件，与宿主插件走同一条路
    const viewport = useReaderViewport();
    const textRootRef = useRef<HTMLElement | null>(null);
    const shellTextRef = useRef<HTMLElement | null>(null);
    const legacyPlugins = useMemo<ReaderPlugin[]>(() => {
        const list: ReaderPlugin[] = [];
        if (warpData) {
            list.push({
                id: 'bim:punctuation',
                settings: {
                    group: 'annotate', order: 0,
                    render: () => (
                        <button
                            type="button"
                            className={`bim-rd-t bim-rd-sp-tg ${showPunctuation ? 'bim-rd-on' : ''}`}
                            aria-pressed={showPunctuation}
                            title="切换外挂现代断句标点"
                            onClick={() => setShowPunctuation(p => !p)}
                        >
                            {showPunctuation ? '标点' : '无标点'}
                        </button>
                    ),
                },
            });
        }
        return list;
    }, [warpData, showPunctuation]);
    const allPlugins = useMemo<ReadonlyArray<ReaderPlugin>>(
        () => (pluginsProp && pluginsProp.length > 0 ? [...legacyPlugins, ...pluginsProp] : legacyPlugins),
        [legacyPlugins, pluginsProp],
    );
    const pluginCtx = useMemo(
        () => (version && chapterMeta && versionKey
            ? { entryId: id, versionKey, chapterKey: chapterMeta.file, chapter: chapterMeta, version, transport, viewport }
            : null),
        [id, versionKey, chapterMeta, version, transport, viewport],
    );
    const scrollToAnchorFromPlugin = useCallback((anchor: string) => { if (effectiveChapter) goToAnchor(effectiveChapter, anchor); }, [effectiveChapter, goToAnchor]);
    // 插件看到的版本表（宿主自己画「文本」选择用）
    const pluginVersions = useMemo(
        () => (manifest?.versions ?? []).map(v => ({ key: v.key, label: convert(textVersionLabel(v)), primary: v.key === defaultKey })),
        [manifest, convert, defaultKey],
    );
    const handleVersionChangeSync = useCallback((k: string) => { void handleVersionChange(k); }, [handleVersionChange]);
    // 原地编辑：换章、换版本即退出
    const editState = useReaderEdit(versionKey && chapterMeta ? `${id}\n${versionKey}\n${chapterMeta.file}` : null);
    const pluginRt = useReaderPlugins({
        plugins: allPlugins, ctx: pluginCtx, prefs, setPrefs, t: t as unknown as (key: string, vars?: Record<string, string | number>) => string, convert,
        pages: (warpData as any)?.pages as GujiPageInfo[] | undefined,
        textRootRef, shellTextRef, selectedCharIds, scrollToAnchor: scrollToAnchorFromPlugin,
        edit: editState.api,
        versions: pluginVersions,
        setVersion: handleVersionChangeSync,
    });
    const editing = editState.session != null;
    useEffect(() => { if (editing) { setSelectedCharIds(prev => (prev.size ? new Set() : prev)); setSelectedFig(null); } }, [editing]);

    // ── 渲染 ──
    // 文本清单、目录未到（服务端渲染出的首屏也是这一态）：先出书名与正文骨架，不是一行小字（overview#359 P2-8）
    if (manifestState === 'loading') return <ReaderSkeleton className={className} style={style} title={title ?? entryTitle} label={t('reader.loading')} />;
    if (manifestState === 'missing' || !manifest || !version) {
        return <div className={className} style={{ ...style, ...MUTED }}>{t('reader.noText')}</div>;
    }
    if (indexState === 'failed') return <div className={className} style={{ ...style, ...MUTED }}>{t('reader.tocFailed')}</div>;
    if (!index) return <ReaderSkeleton className={className} style={style} title={title ?? entryTitle} label={t('reader.tocLoading')} />;

    const unit = unitOf(version, index);
    const toc = tocMemo;
    // 目录高亮：读到的标题（在本章目录里才算），否则当前章
    const curHeadingKey = visibleHeading && effectiveChapter && visibleHeading.chapter === effectiveChapter
        ? headingKey(effectiveChapter, visibleHeading.anchor) : null;
    const tocActiveKey = curHeadingKey && chapterMeta && headingsOf(chapterMeta).some(h => h.anchor === visibleHeading!.anchor)
        ? curHeadingKey : (effectiveChapter ?? null);
    const readerVersions: ReaderVersion[] = manifest.versions.map(v => ({
        key: v.key,
        label: textVersionLabel(v),
        optionLabel: convert(textVersionLabel(v)),
        sourceName: isOriginalVersion(v) ? t('reader.originalSource') : v.source_name ? convert(v.source_name) : undefined,
        license: v.license ?? undefined,
        sourceUrl: v.source_url ?? undefined,
        primary: v.key === defaultKey,
    }));

    const upstream = safeUpstream(index.source?.upstream);
    // 宿主给的书名是字符串（网站传条目标题，繁体原文）也要跟着繁简走；传的是节点就原样用
    const titleText = (typeof title === 'string' ? convert(title) : title) ?? (index.title ? convert(index.title) : entryTitle ? convert(entryTitle) : undefined);
    // 顶部标题行：书名·版本（版本名＝底本 edition_label，没有就只写书名）
    const editionText = version.edition_label ? convert(version.edition_label) : undefined;
    const titleNode = titleText ? (
        <a
            href={buildUrl(id)}
            title={t('reader.viewEntry')}
            onClick={onNavigate ? e => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); onNavigate(id); } : undefined}
        >{titleText}</a>
    ) : undefined;
    const titleWithEdition = titleNode && editionText ? <>{titleNode}<span className="bim-rd-ed">·{editionText}</span></> : titleNode;
    const byline = authors.length > 0
        ? convert(authors.slice(0, 2).map(a => `${a.dynasty ? `〔${a.dynasty}〕` : ''}${a.name}${` ${a.role || t('reader.defaultRole')}`}`).join('、'))
        : undefined;
    const position = chapterMeta ? chapterLabel(chapterMeta, unit, convert, isCollated) : undefined;

    const structured = isCollated && !!content?.json;
    const juan = content?.json ?? null;
    const md = content?.md ?? null;
    const sectionText = structured && !isKaozhen && hasSectionText(juan!.sections);
    const textHasEntries = sectionText && !(md && prefs.readingMode === 'paragraph' && canParagraphize(md));
    const rail = structured && sectionText
        ? <JuanRail juan={juan!} view={juanView} onView={setJuanView} textHasEntries={textHasEntries} />
        : undefined;
    // spec 03 §2.1：未声明 guji_markdown 也按 v0.2 宽松解析（overview#516 W-B），表格块随 v0.2 一并认
    const tables = true;
    const body = md ? md.replace(/^##\s+[^\n]+\n+/, '') : null;
    const originalVersion = isOriginalVersion(version);
    const sourceNameShown = originalVersion ? t('reader.originalSource') : version.source_name ? convert(version.source_name) : undefined;
    // 本站原件版本：顶栏不写来源与版权（正文下方的出处页脚已经写了）；其它版本照旧只写来源名
    const subtitleNode = (typeof subtitle === 'string' ? convert(subtitle) : subtitle)
        ?? (originalVersion ? undefined : (sourceNameShown ?? convert(textVersionLabel(version))));

    // 「原字」档只有自校文本可选（章条目声明了 norm_file，web 在对读数据里带 hasNorm）；外来文本置灰（overview#540）。
    // 置灰只是不让「选择」原字：存档里已经是 orig 的读者，按钮仍显示按下、正文也确实是原字，状态一致，点「繁」「简」即可离开。
    const origAvailable = warpData?.hasNorm === true;

    return (
        <ReaderShell
            className={className}
            style={style}
            title={titleWithEdition}
            subtitle={subtitleNode}
            byline={byline}
            current={position}
            pagerUnit={unit}
            rail={rail}
            revisedAt={revisedAt}
            backHref={backHref}
            backLabel={backLabel}
            onReportError={onReportError ? ctx => onReportError({
                ...ctx,
                bookTitle: typeof titleText === 'string' ? titleText : undefined,
                entryId: id,
            }) : undefined}
            workLinkToggle={structured && !isKaozhen && !!onNavigate && !!juan?.sections.some(x => x.work_id)}
            toc={toc}
            tocCaption={t('reader.tocCaption', { n: index.chapters.length, unit: convert(unit) })}
            tocHeader={isCollated && index.chapters.length > 1 ? (
                <input
                    type="search"
                    className="bim-rd-toc-search"
                    placeholder={isKaozhen ? t('reader.searchChaptersPlaceholder') : t('reader.searchUnitPlaceholder', { unit: convert(unit) })}
                    aria-label={isKaozhen ? t('reader.searchChapters') : t('reader.searchUnit', { unit: convert(unit) })}
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                />
            ) : undefined}
            activeKey={effectiveChapter ?? null}
            tocActiveKey={tocActiveKey}
            onSelect={handleSelectChapter}
            // 对读章的对读数据还在路上时不先给普通书影：否则书影栏先按第 1 张图（书脊签）显示、下载，对读数据一到又换成画布（GUJI-631）
            images={isDuiduChapter(chapterMeta) && warpLoading && !warpData ? null : images.images}
            // 加载中（书影请求或对读 warp 数据）都不撑开书影栏（GUJI-181）：没书影的书会「开 20ms 又收」，
            // 正文列横移两次（CLS 0.14，线上实测）；有书影的书等拿到图（hasImages）再开，开的次数不变
            renderImageOverlay={renderImageOverlay}
            gaps={gapList}
            imagePanel={warpData || keepImgPanel || reservePanel ? 'open' : imagePanel}
            imagesLoading={switchingImages}
            isWarpMode={!!warpData}
            showPreserveMargins={!trimmed}
            customImagePanel={warpData && activePageData ? (
                <div
                    ref={facsimileRef}
                    className="bim-fx-panel"
                    data-testid="facsimile-panel"
                    tabIndex={0}
                    role="group"
                    aria-label="底本书影（聚焦后可用 ← → 翻页）"
                    onKeyDown={onFacsimileKeyDown}
                    style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', outline: 'none' }}
                >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 4px 6px', fontSize: 12, color: bim('meta-fg'), gap: 8, flexWrap: 'wrap' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                            <span style={{ fontWeight: 600, marginRight: 4 }}>底本书影</span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            {selectedCharIds.size > 0 && (
                                <button
                                    type="button"
                                    onClick={() => setSelectedCharIds(new Set())}
                                    className="bim-rd-t"
                                    style={{ fontSize: 11, padding: '2px 6px', border: `1px solid ${bim('rule')}`, borderRadius: 4, cursor: 'pointer' }}
                                >
                                    清除选中 ({selectedCharIds.size})
                                </button>
                            )}
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }} data-testid="facsimile-zoom-tools">
                                <button type="button" className="bim-rd-t" aria-label="缩小" title="缩小" disabled={zoomScale <= 1} onClick={() => zoomRef.current?.zoomBy(1 / 1.4)}>−</button>
                                <span data-testid="facsimile-zoom-pct" style={{ minWidth: 38, textAlign: 'center', fontSize: 11 }}>{Math.round(zoomScale * 100)}%</span>
                                <button type="button" className="bim-rd-t" aria-label="放大" title="放大" disabled={zoomScale >= 6} onClick={() => zoomRef.current?.zoomBy(1.4)}>＋</button>
                                <button type="button" className="bim-rd-t" title="复位（双击书影也可）" disabled={zoomScale === 1} onClick={() => zoomRef.current?.reset()} style={{ fontSize: 11, padding: '2px 4px' }}>复位</button>
                            </span>
                        </div>
                    </div>
                    {shownGap ? <GapCard gap={shownGap} convert={convert} /> : (
                    <ZoomPanBox ref={zoomRef} resetKey={activePage} onScaleChange={setZoomScale} style={{ flex: 1, minHeight: 0 }}>
                        <HoverBound store={hover}>{(hoveredCharId) => (
                        <GujiWarpCanvas
                            imageUrl={activeImageUrl}
                            pageData={activePageData}
                            selectedCharIds={selectedCharIds}
                            hoveredCharId={hoveredCharId}
                            decorations={pluginRt.decorations}
                            preserveMargins={preserveMargins}
                            banxinMode={storedPrefs.banxinMode}
                            extent={imageOfPage(activePage)?.extent}
                            renderScale={zoomScale}
                            selectedFigBlock={selectedFig}
                            onFigBlockClick={(fig) => setSelectedFig(fig)}
                            onCharClick={(id) => {
                                setSelectedFig(null);
                                setSelectedCharIds(prev => {
                                    const next = new Set(prev);
                                    if (next.has(id)) next.delete(id);
                                    else { next.clear(); next.add(id); }
                                    return next;
                                });
                                const el = document.querySelector(`[data-char-id="${id}"]`);
                                if (el) el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                            }}
                            onCharHover={hover.set}
                        />
                        )}</HoverBound>
                    </ZoomPanBox>
                    )}
                    {/* 页导航在书影图片正下方：箭头点击区 ≥ 40×40（触屏），「第 x 頁」的数字可输入（回车／失焦跳转，越界夹取，非数字还原） */}
                    <div data-testid="facsimile-pager" role="group" aria-label={t('reader.facsimilePager')}
                        style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, padding: '6px 4px 0', fontSize: 13, color: bim('meta-fg') }}>
                        <button type="button" className="bim-rd-t" data-testid="facsimile-prev" aria-label="上一頁"
                            style={{ minWidth: 40, minHeight: 40, fontSize: 20, lineHeight: 1 }}
                            disabled={!canFlipPrev} onClick={() => flipPage(-1)}>‹</button>
                        <span data-warp-page={activePage} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '1px 8px', background: bim('rule'), borderRadius: 10 }}>
                            第
                            <input
                                type="text"
                                inputMode="numeric"
                                data-testid="facsimile-page-input"
                                aria-label={t('reader.facsimilePageInput')}
                                size={Math.max(2, String(pageDraft ?? activePage).length)}
                                value={pageDraft ?? String(activePage)}
                                onFocus={e => e.currentTarget.select()}
                                onChange={e => editPageDraft(e.target.value)}
                                onKeyDown={e => {
                                    if (e.key === 'Enter') { e.preventDefault(); commitPageDraft(); }
                                    else if (e.key === 'Escape') { pageDraftRef.current = null; setPageDraft(null); }
                                    e.stopPropagation(); // 输入时的方向键、翻页键不要触发书影翻页
                                }}
                                onBlur={commitPageDraft}
                                style={{ width: `${Math.max(2, String(pageDraft ?? activePage).length) + 1}ch`, minHeight: 28, textAlign: 'center', font: 'inherit', border: `1px solid ${bim('rule')}`, borderRadius: 4, background: 'transparent', color: 'inherit' }}
                            />
                            頁
                        </span>
                        {shownGap && <span data-testid="facsimile-gap-flag" style={{ fontSize: 12 }}>{viewingBefore ? '之前缺頁' : '之後缺頁'}</span>}
                        <button type="button" className="bim-rd-t" data-testid="facsimile-next" aria-label="下一頁"
                            style={{ minWidth: 40, minHeight: 40, fontSize: 20, lineHeight: 1 }}
                            disabled={!canFlipNext} onClick={() => flipPage(1)}>›</button>
                    </div>
                </div>
            ) : undefined}
            pluginSettings={pluginRt.settings}
            pluginToolbar={pluginRt.toolbar}
            pluginOverlay={pluginRt.overlay}
            textRootRef={shellTextRef}
            prefs={prefs}
            onPrefsChange={setPrefs}
            versions={readerVersions.length > 1 ? readerVersions : undefined}
            currentVersionKey={readerVersions.length > 1 ? version.key : undefined}
            versionSelect={versionSelect}
            onVersionChange={handleVersionChange}
            keepChapterOnVersionChange
            versionSource
            paragraphToggle={canParagraphize(md)}
            notesToggle={hasNotes}
            allowVertical={allowVertical}
            origScriptAvailable={origAvailable}
            contentLoading={contentLoading}
            editing={editing}
        >
            {/* 对读章没有 .txt：getChapter 先 404→null，对读数据（char／cord）还在路上时不是失败，是加载中（overview#513） */}
            {(contentLoading || (warpLoading && !warpData && !structured && body == null)) && <LoadingDots />}

            {!contentLoading && warpData && (
                <article className="bim-rd-prose" style={{ marginTop: 0 }} ref={textRootRef}>
                    <header style={{ marginBottom: 16 }}>
                        <h1 className="bim-rd-h1">{chapterMeta?.title ? convert(chapterMeta.title) : position}</h1>
                        {(sourceNameShown || version.license) && (
                            <p className="bim-rd-meta bim-rd-meta-src">
                                {sourceNameShown}
                                {version.license && <>{sourceNameShown && <span className="bim-rd-dot" />}{version.license}</>}
                            </p>
                        )}
                    </header>
                    {editState.session ? <ReaderTextEditor state={editState} label={t('reader.editing')} onVisiblePage={handleVisiblePage} /> : (
                    <HoverBound store={hover}>{(hoveredCharId) => (
                    <GujiTextViewer
                        pageData={warpData}
                        pages={(warpData as any).pages}
                        punctuations={(warpData as any).punctuations || NO_PUNCTUATIONS}
                        selectedCharIds={selectedCharIds}
                        hoveredCharId={hoveredCharId}
                        onSelectionChange={handleSelectionUpdate}
                        figures={(warpData as any).figures}
                        figUrl={(warpData as any).figUrl}
                        onFigureBlockClick={({ page, fig }) => { setSelectedCharIds(new Set()); setSelectedFig(fig); setActivePage(page); }}
                        onCharClick={(id) => {
                            setSelectedFig(null);
                            setSelectedCharIds(prev => {
                                const next = new Set(prev);
                                if (next.has(id)) next.delete(id);
                                else { next.clear(); next.add(id); }
                                return next;
                            });
                            const pagePart = parseInt(id.split(':')[0], 10);
                            if (!isNaN(pagePart)) setActivePage(pagePart);
                            pluginRt.onCellClick(id);
                        }}
                        onCharHover={(id) => { hover.set(id); pluginRt.onCellHover(id); }}
                        decorations={pluginRt.decorations}
                        emptyPages={pluginRt.emptyPages}
                        mode="horizontal"
                        showPunctuation={showPunctuation}
                        entities={drawnEntities}
                        annotations={annotationSpans}
                        entityTransport={transport}
                        onEntityNavigate={onEntityNavigate}
                        onVisiblePageChange={handleVisiblePage}
                        convert={convert}
                        scrollToPage={scrollTarget}
                        scrollToAnchor={pendingAnchor && pendingAnchor.chapter === effectiveChapter && warpIsCurrent ? pendingAnchor : null}
                        onVisibleHeadingChange={(a) => setVisibleHeading(a && effectiveChapter ? { chapter: effectiveChapter, anchor: a } : null)}
                        pageBreaks={prefs.pageBreaks}
                        pageIndicatorY={prefs.pageIndicatorY}
                        onPageIndicatorYChange={(y) => setPrefs({ pageIndicatorY: y })}
                        quoteStyle={prefs.quoteStyle}
                        bookTitleStyle={prefs.bookTitleStyle}
                        showWorks={prefs.showWorks}
                        hideNotes={prefs.hideNotes}
                        gaps={gapList}
                    />
                    )}</HoverBound>
                    )}
                </article>
            )}

            {!contentLoading && !warpData && structured && juan && (
                <JuanReading
                    key={`${versionKey}/${effectiveChapter}`}
                    juan={juan}
                    rawText={md}
                    positionLabel={unitPosition(chapterMeta, index, unit, convert)}
                    groupLabel={groupLabelOfIndex(index, effectiveChapter ?? null)}
                    index={asCollatedIndex(id, index)}
                    searchQuery={searchQuery}
                    onNavigate={onNavigate}
                    transport={transport}
                    workLabelCache={workLabelCacheRef}
                    prefs={prefs}
                    view={juanView}
                    onViewChange={setJuanView}
                />
            )}

            {!contentLoading && !warpData && !structured && body != null && chapterMeta && (
                <>
                    <header>
                        <h1 className="bim-rd-h1">{chapterMeta.title ? convert(chapterMeta.title) : position}</h1>
                        {(sourceNameShown || version.license) && (
                            <p className="bim-rd-meta bim-rd-meta-src">
                                {originalVersion && sourceNameShown && <>{sourceNameShown}</>}
                                {!originalVersion && version.source_name && (
                                    <>{t('reader.textSource')} {version.source_url
                                        ? <a className="bim-rd-link" href={version.source_url} target="_blank" rel="noreferrer">{convert(version.source_name)}</a>
                                        : convert(version.source_name)}</>
                                )}
                                {sourceNameShown && version.license && <span className="bim-rd-dot" />}
                                {version.license}
                            </p>
                        )}
                        {upstream && (
                            <p className="bim-rd-meta" data-bim-upstream="">
                                {t('reader.upstream')} {upstream.url
                                    ? <a className="bim-rd-link" href={upstream.url} target="_blank" rel="noreferrer">{convert(upstream.name ?? upstream.url)}</a>
                                    : convert(upstream.name ?? '')}
                                {upstream.license && <><span className="bim-rd-dot" />{upstream.license_url
                                    ? <a className="bim-rd-link" href={upstream.license_url} target="_blank" rel="noreferrer">{upstream.license}</a>
                                    : upstream.license}</>}
                                {upstream.note && <><span className="bim-rd-dot" /><NoteText text={upstream.note} convert={convert} /></>}
                            </p>
                        )}
                    </header>
                    <article className="bim-rd-prose">
                        <ReaderMdText
                            text={body}
                            mode={prefs.readingMode}
                            tables={tables}
                            gujiMarkdown
                            bookMarking={bookMarkingOf(prefs)}
                            quoteStyle={prefs.quoteStyle}
                            hideNotes={prefs.hideNotes}
                        />
                    </article>
                </>
            )}

            {!contentLoading && !warpLoading && !warpData && !structured && body == null && chapterMeta && <div className="bim-rd-state">{t('reader.chapterFailed')}</div>}

            {!contentLoading && index.references && index.references.length > 0 && (
                <section className="bim-rd-refs">
                    <h2>{t('reader.references')}</h2>
                    <ol>
                        {index.references.map((ref, i) => (
                            <li key={i}>
                                {ref.url
                                    ? <a className="bim-rd-link" href={ref.url} target="_blank" rel="noopener noreferrer">{convert(ref.title)}</a>
                                    : <span>{convert(ref.title)}</span>}
                                {ref.author && <span>，{convert(ref.author)}</span>}
                                {ref.note && <span>。{convert(ref.note)}</span>}
                            </li>
                        ))}
                    </ol>
                </section>
            )}
        </ReaderShell>
    );
};

/** 本站独立整理的原件版本：manifest 的 is_original，或 source==='original'（只在界面层映射，不改 book-text 数据） */
export function isOriginalVersion(v: Pick<TextVersion, 'source' | 'is_original'>): boolean {
    return v.is_original === true || v.source === 'original';
}

/** 卷头小标题的位置词：有册号以册号为正名（「49冊」），否则「卷3」 */
function unitPosition(c: TextChapter | null, idx: TextIndex, unit: string, convert: (s: string) => string): string | undefined {
    if (!c) return undefined;
    const vol = idx.juan_metadata?.[c.file]?.vol_label;
    return convert(vol ? `${vol}冊` : `${unit}${c.n}`);
}

/** 章所在的分组名（最深一层含该章的 juan_groups 标签）；没有分组返回空 */
function groupLabelOfIndex(index: TextIndex, chapter: string | null): string | undefined {
    if (!chapter) return undefined;
    const find = (groups: import('../types').JuanGroup[] | undefined): string | undefined => {
        for (const g of groups ?? []) {
            const deeper = find(g.children);
            if (deeper) return deeper;
            if (g.files?.includes(chapter)) return g.label;
        }
        return undefined;
    };
    return find(index.juan_groups);
}

/** 条目的书名与作者（取不到就空，阅读照常） */
function useEntryInfo(id: string, transport: IndexStorage, wantTitle: boolean): { entryTitle: string | undefined; authors: AuthorInfo[] } {
    const [info, setInfo] = useState<{ entryTitle: string | undefined; authors: AuthorInfo[] }>({ entryTitle: undefined, authors: [] });
    useEffect(() => {
        setInfo({ entryTitle: undefined, authors: [] });
        if (typeof transport.getItem !== 'function') return;
        let cancelled = false;
        Promise.resolve(transport.getItem(id))
            .then(item => {
                if (cancelled || !item) return;
                const authors = ((item.authors as AuthorInfo[] | undefined) ?? []).filter(a => a && a.name);
                setInfo({ entryTitle: wantTitle && typeof item.title === 'string' ? item.title : undefined, authors });
            })
            .catch(() => { /* 没有书名、作者行也能读 */ });
        return () => { cancelled = true; };
    }, [id, transport, wantTitle]);
    return info;
}
