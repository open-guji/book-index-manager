/**
 * 阅读器插件接口（方案 `长期方案与迁移计划.md` §4.2）。
 *
 * 宿主把功能写成 `ReaderPlugin` 对象，经 `<TextReader plugins={[…]}>` 传入；包负责渲染每一个字，
 * 并按插件声明的位置放设置、工具条按钮、浮层、字上的修饰与选字动作。宿主不必也不应再用选择器抓阅读器的 DOM。
 *
 * 适用范围（本版）：`decorate`／`onCell`／`selectionActions`／`locate`／`scrollTo`／`rectOf` 作用于带逐字格位的
 * 正文（对读章，即 `GujiTextViewer`）；整理本结构化渲染与 Markdown 文本没有格位，这几项对它们不生效，
 * 其余（`settings`／`toolbar`／`overlay`／`onChapter`）对所有章都生效。
 *
 * 稳定性：插件对象请用 `useMemo`／模块常量保持引用稳定。包在插件引用、章状态、`api.refresh()` 变化时重算修饰。
 * 插件钩子抛错只记 console，不会拖垮阅读器。
 */
import type React from 'react';
import type { IndexStorage } from '../../storage/types';
import type { TextChapter, TextVersion } from '../../core/text-model';
import type { ReaderPrefs } from './prefs';

export type ReaderToolbarSlot = 'subtitle' | 'source' | 'actions' | 'primary';

/** 设置面板的组：已有组名并进原组，其它字符串新开一组 */
export type ReaderSettingsGroup = 'text' | 'annotate' | 'layout' | 'more' | (string & {});

/** 一个字上的修饰。同一格有多个插件的修饰时，按 `plugins` 顺序逐字段叠加（后者覆盖前者；`focus` 取或；`title` 用「；」连接） */
/**
 * 无字页的种类（`ReaderPlugin.emptyPages` 给）：
 * - `todo`＝待录：整理组标出的「这一页还没录入」（表格页等），占位条写「待錄」而不是「暫無錄文」，
 *   且排在章首也留占位条（平常章首的无字页是封面、书脊签，不出）。
 */
export type EmptyPageKind = 'todo';

export interface CellDecoration {
    /** 色调，映射到 token 色（底色＋字色）。 `add`＝对照本多出，`omit`＝对照本缺 */
    tone?: 'accent' | 'warn' | 'muted' | 'add' | 'omit' | (string & {});
    underline?: 'solid' | 'dotted' | 'dashed' | 'wavy';
    /** 自定义底色／字色（任意 CSS 颜色，可写 `var(--x)`）；给了就盖过 `tone` 的颜色。tone 取自定义名时，类名 `bim-cd-<tone>` 仍会加上，宿主也可自己写 CSS */
    bg?: string;
    fg?: string;
    /** 下标小字（如对校：对照本在这一位的写法）。不进 textContent，复制不带 */
    sub?: string;
    /** 字后插入的小字（如对校：对照本多出的字）。不进 textContent，复制不带 */
    insertAfter?: string;
    /** 原生提示 */
    title?: string;
    /** 当前焦点（如「上一处／下一处」落在这里） */
    focus?: boolean;
}

/** 本章阅读顺序里的一格 */
export interface ReaderCellInfo {
    /** 格位 key `页:列:序`（与逐字数据的 id 相同） */
    anchor: string;
    char: string;
    page: number;
    col: number;
}

export interface CellHit {
    anchor: string;
    char: string;
    /** 该字当前的屏幕矩形；字未渲染时为 null */
    rect: DOMRect | null;
}

export interface ReaderSelection {
    /** 选中的格位，按阅读顺序 */
    anchors: string[];
    /** 选中的字（按阅读顺序拼起来，最长 500 字） */
    text: string;
    /** 最后一个选中字的屏幕矩形 */
    rect: DOMRect | null;
}

export interface SelectionAction {
    key: string;
    label: React.ReactNode;
    title?: string;
    onClick(): void;
}

/** 换章（含首章）时给插件的上下文 */
export interface ReaderChapterCtx {
    entryId: string;
    versionKey: string;
    chapterKey: string;
    /** 章在版本目录里的条目（含各 `*_file`） */
    chapter: TextChapter;
    version: TextVersion;
    transport: IndexStorage;
    /** 窄屏＝目录收进抽屉、设置走底部抽屉的那档 */
    viewport: 'wide' | 'narrow';
}

/** 原地编辑的一段（宿主给） */
export interface ReaderEditParagraph {
    /** 段的 key，宿主自定；`read()` 按它交回 */
    key: string;
    /** 初始文字：宿主给原文（底本字＋标点）。包原样放进可编辑块，不转繁简、不改标点样式 */
    text: string;
    /** 标题段的级别（1 起，同阅读版面的标题）；普通段不传 */
    heading?: number;
    /** 这段起首所在的书影页（逐字数据的页号）。给了，编辑时读者滚到这段、或在这段里打字，书影就翻到这页（保留对读） */
    page?: number;
}

export interface ReaderEditSession {
    /** 本章各段，阅读顺序 */
    paragraphs: ReadonlyArray<ReaderEditParagraph>;
    /** 打开后滚到这段（段 key；一般是读者正在看的那段） */
    focus?: string;
    /** 编辑区顶上的一行说明（宿主的话，如「直接在正文里改，改完点检查改动」）；不给不出 */
    hint?: string;
}

/**
 * 原地编辑（2026-12 加）：正文就地换成可直接打字的块，排版沿用阅读版面（竖排时也竖排）。
 * 只对有逐字格位的章生效；比对、提交归宿主（读回文字自己比）。换章、换版本自动退出。
 */
export interface ReaderEditApi {
    /** 本章正在编辑 */
    active: boolean;
    /** 改过的段数（随读者打字更新） */
    dirty: number;
    start(session: ReaderEditSession): void;
    /** 退出编辑，正文恢复阅读排版；改动丢弃（要留先 `read()`） */
    stop(): void;
    /** 改过的段：key → 现在的文字。没改的段不在里面；不在编辑时为空 */
    read(): Map<string, string>;
}

export interface ReaderApi {
    ctx: ReaderChapterCtx;
    /** 取某个插件 `onChapter` 的返回值（本章还没取到为 undefined） */
    state<T = unknown>(pluginId: string): T | undefined;
    /** 本章的格，阅读顺序；没有逐字格位的章为空数组 */
    cells: ReadonlyArray<ReaderCellInfo>;
    /**
     * 无逐字格位的章（整理本、Markdown 文本）里，按渲染出的文字（忽略空白）数出的「格」，阅读顺序；有格位的章为空数组。
     * anchor 形如 `t:<序>:1`（与 `locate({ text })` 返回的位置记号同一形态）。`decorate` 以它们为 key 就能修饰文字：
     * 支持 `tone`／`bg`／`fg`／`underline`／`focus`，**不支持** `sub`／`insertAfter`／`title`（不往正文 DOM 里加元素）；
     * 浏览器没有 CSS Custom Highlight API 时不画。正文还没渲染出来前为空。
     */
    textCells: ReadonlyArray<ReaderCellInfo>;
    /**
     * 滚到某格所在的段（一般是整段顶到视口上方）。格还没渲染出来就等它出来。
     * 也接受 `locate({ text })` 在无格位章（整理本、Markdown 文本）里返回的位置记号（`t:…`）。
     */
    scrollTo(anchor: string, opts?: { block?: 'center' | 'start' }): void;
    rectOf(anchor: string): DOMRect | null;
    /**
     * 按文字或按格序定位，返回位置 key，找不到为 null。
     * `{ text }`＝在本章连续文字里找第一处（忽略空白）：有逐字格位的章返回格位 key；
     * 整理本、Markdown 等无格位的章，按渲染出的文字找，返回不透明的位置记号 `t:…`（只用来传给 `scrollTo`／`rectOf`，别解析）。
     * `{ cp }`＝**格序**：本章 `cells` 的下标（从 0 数，阅读顺序），只对有格位的章有效，越界为 null。
     *   它不是网站旧版 DOM 里 `data-ft-cp` 的「全章码点偏移」；要按文字内容定位一律用 `{ text }`
     *   （宿主拿到的查询词即可，不必先换算偏移）。`cells.length` 是格数，宿主若有码点偏移，自行按 `cells` 对应。
     */
    locate(q: { cp: number } | { text: string }): string | null;
    /** 插件自己的状态变了，要求重算修饰（缺省重算全部插件） */
    refresh(pluginId?: string): void;
    prefs: ReaderPrefs;
    setPref(patch: Partial<ReaderPrefs>): void;
    t(key: string, vars?: Record<string, string | number>): string;
    convert(s: string): string;
    /** 原地编辑（见 `ReaderEditApi`） */
    edit: ReaderEditApi;
    /** 本条目可读的各版本（阅读页规则过滤后），阅读顺序；宿主自己画「文本」选择时用 */
    versions: ReadonlyArray<{ key: string; label: string; primary: boolean }>;
    /** 换到本条目的另一版本（尽量留在对应的章），同阅读器自带的版本选择 */
    setVersion(key: string): void;
}

export interface ReaderPlugin {
    id: string;

    /** 换章（含首章）时调用：在这里取自己的数据；返回值（或 resolve 值）经 `api.state(id)` 传给各钩子。抛错＝本章该插件无状态 */
    onChapter?(ctx: ReaderChapterCtx): unknown | Promise<unknown>;

    /** 阅读设置面板里的一块 */
    settings?: {
        group: ReaderSettingsGroup;
        /** 新开组时的组标题；并进已有组时忽略 */
        title?: React.ReactNode;
        /** 同组内的排序，小的在前，缺省 100 */
        order?: number;
        render(api: ReaderApi): React.ReactNode;
    };

    /**
     * 工具条（2026-12 改版）：
     * - `subtitle`＝书名行里的小字位（版本号芯片等）；
     * - `source`＝工具条中段「文本」位（文本来源、对校这类换内容的选择），窄屏也留在工具条上；
     * - `actions`＝右侧动作位（下载等），窄屏收进设置抽屉的「更多」组；
     * - `primary`＝最右的主按钮位（如「编辑正文」），醒目样式由宿主给 `bim-rd-primary` 类，窄屏也留在工具条上。
     */
    toolbar?: { slot: ReaderToolbarSlot; order?: number; render(api: ReaderApi): React.ReactNode };

    /** 按格位修饰字。返回 key 为格位的 Map；包统一渲染 */
    decorate?(api: ReaderApi): ReadonlyMap<string, CellDecoration> | undefined;

    /**
     * 标无字页的种类：key 是页号（cord／char 的 page），value 是种类（目前只有 `todo`）。
     * 只对「正文里没有字的页」生效——有字的页不动；多个插件给同一页，后面的盖前面的。
     */
    emptyPages?(api: ReaderApi): ReadonlyMap<number, EmptyPageKind> | undefined;

    /** 格子事件。`click` 是读者点字（桌面点击／手机轻点），`hover` 在鼠标移入、移出（null）时调用 */
    onCell?: {
        click?(hit: CellHit, api: ReaderApi): void;
        hover?(hit: CellHit | null, api: ReaderApi): void;
    };

    /** 选字后浮条上的按钮（报错、改字…）。返回空数组＝本次不出 */
    selectionActions?(sel: ReaderSelection, api: ReaderApi): SelectionAction[];

    /** 浮层（导航条、详情卡）。包负责放：桌面右下角，手机贴底 */
    overlay?(api: ReaderApi): React.ReactNode;
}

/** 调用插件钩子：抛错只记 console，返回 fallback */
export function safely<T, R>(plugin: { id: string }, hook: string, fn: () => T, fallback: R): T | R {
    try {
        return fn();
    } catch (e) {
        // eslint-disable-next-line no-console
        console.error(`[reader-plugin:${plugin.id}] ${hook} 出错`, e);
        return fallback;
    }
}

/** 把多个插件对同一批格子的修饰叠加成一张表 */
export function mergeDecorations(list: ReadonlyArray<ReadonlyMap<string, CellDecoration>>): Map<string, CellDecoration> {
    const out = new Map<string, CellDecoration>();
    for (const m of list) {
        m.forEach((d, anchor) => {
            const prev = out.get(anchor);
            if (!prev) { out.set(anchor, d); return; }
            const merged: CellDecoration = { ...prev, ...stripUndefined(d) };
            if (prev.focus || d.focus) merged.focus = true;
            if (prev.title && d.title && prev.title !== d.title) merged.title = `${prev.title}；${d.title}`;
            out.set(anchor, merged);
        });
    }
    return out;
}

function stripUndefined(d: CellDecoration): CellDecoration {
    const o: Record<string, unknown> = {};
    for (const k of Object.keys(d) as (keyof CellDecoration)[]) if (d[k] !== undefined) o[k] = d[k];
    return o as CellDecoration;
}

/** 两个修饰是否相同（按页分桶复用旧桶，页组件就不重渲染） */
export function sameDecoration(a: CellDecoration, b: CellDecoration): boolean {
    return a.tone === b.tone && a.underline === b.underline && a.sub === b.sub && a.insertAfter === b.insertAfter
        && a.bg === b.bg && a.fg === b.fg && a.title === b.title && !!a.focus === !!b.focus;
}
