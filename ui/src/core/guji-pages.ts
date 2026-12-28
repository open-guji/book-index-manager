/**
 * 阅读器对读用的页结构（`GujiPageInfo`／`GujiPageChar`，由 `adaptCharCord` 从 char＋cord 产出），
 * 以及 `NNN.punct.json` 标点的适配、cord 的 IIIF 册号。
 *
 * 旧 `NNN.pages.json`（guji-pages/0.1）的适配器 `adaptGujiPages` 已于 2026-10-10 删除：
 * 数据与网站都只走 char／cord（guji-format v0.1，spec/01、02），pages.json 现存 0。
 *
 * 页的 `page.index` 是工作区页号，**不一定等于 leaf 号**（四庫卷三 105–108 页是同一叶拆成的四块），
 * 所以页与书影的对位一律走 `canvas.seq`（IA leaf 号补零 4 位，合扫拆页带 a–d 后缀）。
 */

export interface GujiPageChar {
    id: string;
    char: string;
    slot: number;
    pos: number;
    sub: string | null;
    /** `[x0, y0, x1, y1]`，canvas 像素；没有字框为 null */
    bbox: [number, number, number, number] | null;
    /** 以下四项来自 char 的格字段（guji-format spec/02 §4.4），缺省＝不带，行为与旧数据一致 */
    /** 分道：`solo` 单行小注（推不出必须写）；`jz_r`／`jz_l` 双行夹注，`main` 正文 */
    lane?: 'main' | 'solo' | 'jz_r' | 'jz_l';
    /** 阙文：`char` 是 `□` 占位 */
    lacuna?: true;
    /** 阙文格的推测字（char v0.2 `guess_c`，spec/02 §4.6）：只在 `lacuna` 的格上有，`char` 仍是 `□`；阅读器悬停才显示 */
    guess_c?: string;
    /** 残字：`char` 是推测的字 */
    guess?: true;
    /** 组字：Unicode 未收的字的原形（IDS 串或描述），`char` 是近似字 */
    zi?: string;
    /** 规范层（norm.json）：人审过的「异体→通行字」，恰好一个字、且与 `char` 不同；缺省＝该位没有逐位规范（overview#525） */
    norm?: string;
    /** 待审格（char v0.4 `pending_reason`，spec/02 §4.8）：这格还在待审，值是待审原因；`char` 是机器字，机器没给字时是 `□`（与阙文同样显示） */
    pending?: string;
    /** 图片格（char v0.3 `fig`，spec/02 §4.7）：本格是图不是字，值是同章 fig.json 里的图 id；`char` 仍是 `□`。连续同 id 的格是同一张图 */
    fig?: string;
    /** 无法识别字（char v0.5 `unk`，spec/02 §4.9）：图上是字、认不出、Unicode 没有；值是部件描述（如「左王右旦」）。`char` 仍是 `□`，阅读器暂显示「？」 */
    unk?: string;
    /** 表格格内第几段（char v0.9 `seg`，spec/12）：几段不连读，显示时另起一行；缺省＝第 1 段 */
    seg?: number;
}

/** 列类别（spec/02 §4.3、§4.7）：`blank` 空列（无字）、`banxin` 版心列、`figure` 图列（插图块，无字）、`table` 表格短行（char v0.9，spec/12）；缺省正文列 */
export type GujiColumnKind = 'body' | 'banxin' | 'blank' | 'figure' | 'table';

/** 本页印了的一块表（char v0.9 `pages[].tables[]`）：`size` 是 [竖栏数, 横栏数] */
export interface GujiPageTable {
    tab: number;
    size: [number, number];
    merge?: { at: [number, number]; span: [number, number] }[];
    /** 整块还没录 */
    todo?: true;
}

/** 整张表怎么由各页的块接起来（char v0.9 顶层 `tables[]`，spec/12 §五），字段名照原文件 */
export interface GujiTableDef {
    id: string;
    title?: string;
    note?: string;
    /** 现代的一行＝印本的一个竖栏（strip，缺省）或一个横栏（tier） */
    row?: 'strip' | 'tier';
    head?: { strips?: number; tiers?: number };
    parts: { page: number; tab?: number; join?: boolean; strips?: number[]; tiers?: number[]; head_seg?: number }[];
    merge?: { at: [number, number]; span: [number, number] }[];
}

/** 同章 fig.json（spec/09）里的一张图，阅读器要用的部分 */
export interface GujiFigure {
    id: string;
    kind: 'inline' | 'block';
    /** 说明文字：悬停、读屏、复制都用它 */
    alt: string;
    /** 相对版本目录的图片文件，如 `fig/005/f148-2-14.png` */
    file: string;
    mime: string;
    width: number;
    height: number;
}

export interface GujiPageInfo {
    /** 页号（`page.index`），也是字 id 的第一段 */
    page: number;
    /** IIIF 页序，如 `0003`、`0105a` */
    seq: string;
    width: number;
    height: number;
    /** 版心叶次（刻本上的叶码，原样照录，如「一」「十二」）；有则页码处优先显示它 */
    label?: string;
    /**
     * 按列分组、列内保持文件里的阅读顺序；`col` 小的在右（竖排从右往左）。有表格短行的页保持文件里的先后，不能按 `col` 排
     * （用 `columnsInOrder`）。
     * `raised`（抬头格数）、`lead_blank`（行首空格数）、`kind` 是列的版式字段，缺省＝0／0／正文列；
     * `kind: 'blank'` 的空列 `chars` 为空，也保留在这里。
     */
    columns: {
        col: number;
        chars: GujiPageChar[];
        kind?: GujiColumnKind;
        raised?: number;
        lead_blank?: number;
        /** 图列（`kind: 'figure'`，插图块）：占几列、指向的图 id、cord `marks.figure` 的框 `[x0,y0,x1,y1]`（有 cord 且对得上才带） */
        span?: number;
        fig?: string;
        figBox?: [number, number, number, number];
        /** 表格短行（`kind: 'table'`）：页内第几块表、[竖栏, 横栏, 格内行]；格内空行 `chars` 为空也保留 */
        tab?: number;
        pos?: [number, number, number];
    }[];
    /** 本页印了哪几块表 */
    tables?: GujiPageTable[];
    /** 从本页起的整张表（顶层 `tables[]` 按第一块所在页分到各页） */
    tableDefs?: GujiTableDef[];
}

/** 单个字符：恰好一个码点（代理对算一个字） */
const isSingleChar = (v: unknown): v is string => typeof v === 'string' && Array.from(v).length === 1;

/** 标点条目的类别：point 点号与成对标号／break 分段符／heading 标题符（guji-format spec/04 v0.2 §4.2）／tab 表格格内的制表符（v0.5，spec/12 §五） */
export type PunctKind = 'point' | 'break' | 'heading' | 'tab';
const PUNCT_KINDS: ReadonlySet<string> = new Set(['point', 'break', 'heading', 'tab']);
const TAB_MARK = /^\t+$/;
const HEADING_MARK = /^#{1,6}$/;

/**
 * `punct.json`（`{punctuations: [...]}` 或直接数组）→ 标点条目；缺 `anchor`／`mark` 的丢弃。
 * `pre_char` 缺省（或 null）即不带；给了但不是单个字符的，整条标点丢弃（不抛错）。
 * 认不得的 `kind` 整条丢弃：不能把它的 `mark` 当普通标点插进正文（spec/04 §六·6）。
 * 标题符（`kind: heading`）只认 `pos: before`、`mark` 为 1～6 个 `#`；`label`／`toc` 只在标题符上保留。
 * 制表符（`kind: tab`）的 `mark` 只能是一个或几个 `\t`，不是就整条丢弃。
 * 分段符（`kind: break`）只认锚段末字之后（`pos` 缺省或 `after`），`pos: before` 的整条丢弃。
 */
export function adaptPunctJson(raw: unknown): { id?: string; anchor: string; mark: string; kind?: PunctKind; pos?: 'after' | 'before'; pre_char?: string; label?: string; toc?: boolean }[] {
    const list: unknown[] = Array.isArray(raw)
        ? raw
        : raw && typeof raw === 'object' && Array.isArray((raw as { punctuations?: unknown }).punctuations)
            ? (raw as { punctuations: unknown[] }).punctuations
            : [];
    const out: ReturnType<typeof adaptPunctJson> = [];
    for (const item of list) {
        if (!item || typeof item !== 'object') continue;
        const p = item as Record<string, any>;
        if (typeof p.anchor !== 'string' || typeof p.mark !== 'string') continue;
        if (p.pre_char != null && !isSingleChar(p.pre_char)) continue;
        if (p.kind != null && !PUNCT_KINDS.has(p.kind)) continue;
        if (p.pos != null && p.pos !== 'after' && p.pos !== 'before') continue;
        const entry: ReturnType<typeof adaptPunctJson>[number] = { id: typeof p.id === 'string' ? p.id : undefined, anchor: p.anchor, mark: p.mark, kind: p.kind, pos: p.pos, pre_char: p.pre_char ?? undefined };
        if (p.kind === 'break' && p.pos === 'before') continue;
        if (p.kind === 'tab' && !TAB_MARK.test(p.mark)) continue;
        if (p.kind === 'heading') {
            if (p.pos !== 'before' || !HEADING_MARK.test(p.mark)) continue;
            if (typeof p.label === 'string' && p.label.trim()) entry.label = p.label.trim();
            if (p.toc === false) entry.toc = false;
        }
        out.push(entry);
    }
    return out;
}

/** 本章用到的 IIIF 册：从页的 canvas id（`…/iiif/<书>/canvas/<册2位>/<页序>`）取；各页不一致时取第一页的 */
export function iiifVolumeOf(raw: unknown): { bookId: string; vol: string } | null {
    const pages = raw && typeof raw === 'object' ? (raw as { pages?: unknown }).pages : undefined;
    if (!Array.isArray(pages)) return null;
    for (const p of pages) {
        const m = /\/iiif\/([^/]+)\/canvas\/([^/]+)\//.exec(String((p as any)?.canvas?.id ?? ''));
        if (m) return { bookId: m[1], vol: m[2] };
    }
    return null;
}
