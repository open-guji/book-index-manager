/**
 * 阅读器正文渲染：整理本的 md 原文与全文章节共用一套。
 *
 * - 条目分行（现状）：一行一段，`#`/`##`/`###` 为标题，整行 `**…**` 加粗
 * - 自然段：按 core/paragraphize.ts 的体裁规则把条目拼成段（W7）
 * - 夹注走 renderInterlinear，guji-markdown 0.2.0 行内写法按目录声明开启
 * - `:::table` 块（全文目录声明 guji-table-v1 / guji-markdown ≥ 0.2.0）渲染成表格
 * - 专名线：书名号内文字加波浪线，书名号隐去但保留在 DOM 里（复制出来仍带《》）
 *
 * 繁简转换在拼好的整段字符串上做一次（见 `useConvertedText`），表格格子也跟着转；
 * 渲染层只管排版，不再逐段调用 convert。
 */
import React, { useMemo } from 'react';
import { createMdCursor, mdCursorBlocker, type MdCursor } from '../../core/md-cursor';
import { renderInterlinear } from '../detail/primitives';
import type { InterlinearOptions } from '../detail/primitives';
import { GujiTable } from '../detail/GujiTable';
import { splitFullTextTables } from '../../core/guji-table';
import { buildParagraphBlocks, detectGenre, type ReadingMode } from '../../core/paragraphize';
import { useConvert } from '../../i18n';
import { useI18n } from '../../i18n/use-i18n';
import type { TFunction } from '../../i18n/translate';
import { properNamesOn, type ReaderPrefs } from './prefs';
import { transformMark, type QuoteStyle } from './marks';

/** 纯文本片段 → 节点（高亮等由调用方注入） */
/**
 * 叶子文本处理。`ctx.mdStart`（可选）＝该叶子首字在章 md（通用换行后）里的码点下标，供全文搜索定位锚点用（F6 步 6）；
 * 对不上、或整章不可靠（孤立 \r、繁简码点数变了、引号样式非原样、含表格）时不传。老调用方只收 `s` 不受影响。
 */
export interface TextRenderCtx { mdStart?: number }
export type TextRenderer = (s: string, ctx?: TextRenderCtx) => React.ReactNode;

const identity: TextRenderer = s => s;

/** 正文里书名的标法：波浪线（书名号视觉隐去）／书名号（原文，不画线）／都不标（书名号视觉隐去，也不画线） */
export type BookMarking = 'wavy' | 'bracket' | 'none';

/**
 * 按阅读偏好定书名标法：`showWorks` 关＝都不标；选书名号＝书名号；选波浪线则要专名号开着（`properNameMode` 非 off）才画，
 * 关着时仍是原文（保持改动前的默认：本章没有专名层数据时默认 off，不画线）。
 */
export function bookMarkingOf(prefs: Pick<ReaderPrefs, 'showWorks' | 'bookTitleStyle' | 'properNameMode'>): BookMarking {
    if (!prefs.showWorks) return 'none';
    if (prefs.bookTitleStyle === 'bracket') return 'bracket';
    return properNamesOn(prefs.properNameMode) ? 'wavy' : 'bracket';
}

/**
 * 专名线：`《書名》` → 波浪线。书名号放进屏幕阅读器可读、视觉隐藏的 span，
 * 复制粘贴仍是《書名》。书名号不成对的片段原样输出。
 * `marking='none'`：只隐去书名号（同样留在 DOM 里），不画线。
 */
export function renderProperNames(text: string, renderText: TextRenderer = identity, marking: 'wavy' | 'none' = 'wavy'): React.ReactNode {
    if (text.indexOf('《') < 0) return renderText(text);
    const out: React.ReactNode[] = [];
    const re = /《([^《》\n]+)》/g;
    let last = 0;
    let k = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
        if (m.index > last) out.push(<React.Fragment key={k++}>{renderText(text.slice(last, m.index))}</React.Fragment>);
        const inner = (
            <>
                <span className="bim-rd-sr">《</span>{renderText(m[1])}<span className="bim-rd-sr">》</span>
            </>
        );
        out.push(marking === 'wavy' ? <span key={k++} className="bim-rd-pn">{inner}</span> : <React.Fragment key={k++}>{inner}</React.Fragment>);
        last = m.index + m[0].length;
    }
    if (last === 0) return renderText(text);
    if (last < text.length) out.push(<React.Fragment key={k++}>{renderText(text.slice(last))}</React.Fragment>);
    return out;
}

export interface InlineOptions {
    /** 高亮等纯文本处理（夹注内外都会调用） */
    renderText?: TextRenderer;
    /** 专名线（旧开关）：true＝波浪线，false＝原文。同时传了 `bookMarking` 以后者为准 */
    properNames?: boolean;
    /** 书名标法，见 `bookMarkingOf` */
    bookMarking?: BookMarking;
    /** 引号样式（只改显示）；缺省／original＝原样 */
    quoteStyle?: QuoteStyle;
    /** guji-markdown 0.2.0 行内写法 */
    gujiMarkdown?: boolean;
    /** 闕文／組字提示用的字典（组件里传 useI18n().t）；不传按繁体 */
    t?: TFunction;
    /** 只看正文：隐藏夹注 */
    hideNotes?: boolean;
}

/** 一段行内文字：夹注 → 专名线 → 高亮，由外到内 */
export function renderReaderInline(text: string, opts: InlineOptions = {}): React.ReactNode {
    let base = opts.renderText ?? identity;
    const qs = opts.quoteStyle;
    if (qs && qs !== 'original') {
        const inner = base;
        base = s => inner(transformMark(s, { quoteStyle: qs }));
    }
    const marking = opts.bookMarking ?? (opts.properNames ? 'wavy' : 'bracket');
    const leaf: TextRenderer = marking === 'bracket' ? base : s => renderProperNames(s, base, marking);
    const io: InterlinearOptions | undefined = opts.gujiMarkdown || opts.hideNotes
        ? { gujiMarkdown: !!opts.gujiMarkdown, t: opts.t, hideNotes: opts.hideNotes }
        : undefined;
    return renderInterlinear(text, leaf, io);
}

/** 行内 `**粗体**` */
function renderBold(text: string, inline: (s: string) => React.ReactNode, keyPrefix: React.Key): React.ReactNode {
    if (text.indexOf('**') < 0) return inline(text);
    const parts = text.split(/(\*\*[^*]+\*\*)/g);
    return parts.map((part, j) =>
        part.startsWith('**') && part.endsWith('**') && part.length > 4
            ? <strong key={`${keyPrefix}-${j}`}>{inline(part.slice(2, -2))}</strong>
            : <React.Fragment key={`${keyPrefix}-${j}`}>{inline(part)}</React.Fragment>,
    );
}

const HEADING_RE = /^(#{1,6})\s+(.*)$/;
const COMMENT_LINE_RE = /^\s*<!--.*-->\s*$/;

/**
 * 去掉跨行的 HTML 注释（整理本 md 开头的生成说明）。单行的 `<!-- pN -->`
 * 留给 paragraphize 当分页界，逐行渲染时再跳过。
 */
export function stripBlockComments(text: string): string {
    return text.replace(/<!--[\s\S]*?-->/g, m => (m.includes('\n') ? '' : m));
}

/** 标题层级 → 外观层级：md 的 # 是卷名，在阅读器里已经是 h1 之下 */
function headingLevel(level: number): 2 | 3 | 4 {
    return level <= 1 ? 2 : level === 2 ? 3 : 4;
}

type HeadingTag = 'h2' | 'h3' | 'h4';

/**
 * 标题标签不跳级（INT Q5 heading-order）：阅读器的 h1 是卷名，正文第一个标题最多 h2，
 * 之后每个最多比上一个深一级；外观仍按 md 原层级，走 `bim-rd-hl{2,3,4}`。
 * 如全文章节去掉 `##` 卷名后直接是 `###` 小节、整理本整行粗体条目，原来都是 h1 下直接 h3。
 */
function headingLeveler(): (mdLevel: number) => { Tag: HeadingTag; className: string } {
    let prev = 1;
    return (mdLevel: number) => {
        const look = headingLevel(mdLevel);
        const lv = Math.min(look, prev + 1) as 2 | 3 | 4;
        prev = lv;
        return { Tag: `h${lv}` as HeadingTag, className: `bim-rd-hl${look}` };
    };
}

/** 「自然段」对这段文字是否有意义（体裁判得清才有），用来决定工具条上显不显示开关 */
export function canParagraphize(text: string | null | undefined): boolean {
    if (!text) return false;
    return detectGenre(stripBlockComments(text)) !== 'unknown';
}

/**
 * 原文段首已自带两个全角空格「　　」（及以上）的段落：不再加 text-indent，免得叠成四格（overview#339）。
 * 文本不动，由阅读器判断；只有一格或没有空格的段落照旧缩进两字。全角空格不被 HTML 折叠，原样显示即是缩进。
 */
export function hasOwnIndent(text: string): boolean {
    return /^\u3000{2}/.test(text);
}

const indentClass = (text: string): string | undefined => (hasOwnIndent(text) ? 'bim-rd-noindent' : undefined);

/**
 * md 正文（不含表格）。`dropTitle` 为真时去掉开头与卷名相同的 `#` 标题——
 * 卷名已经在阅读器的 h1 上了。
 */
export function ReaderMdBlocks({ text, mode, inline, dropTitle, onStart }: {
    text: string;
    mode: ReadingMode;
    inline: (s: string) => React.ReactNode;
    dropTitle?: string;
    /** 每次渲染开头调一次（锚点游标据此归零，保证按文档顺序重新对齐） */
    onStart?: () => void;
}) {
    onStart?.();
    const clean = stripBlockComments(text);
    const dropped = (level: number, t: string, index: number) =>
        !!dropTitle && index <= 1 && level <= 2 && t.trim() === dropTitle.trim();

    const level = headingLeveler();

    if (mode === 'paragraph' && detectGenre(clean) !== 'unknown') {
        const blocks = buildParagraphBlocks(clean);
        return (
            <>
                {blocks.map((b, i) => {
                    if (b.kind === 'heading') {
                        if (dropped(b.level ?? 1, b.text, i)) return null;
                        const { Tag, className } = level(b.level ?? 1);
                        return <Tag key={i} className={className}>{inline(b.text)}</Tag>;
                    }
                    return <p key={i} className={indentClass(b.text)}>{renderBold(b.text, inline, i)}</p>;
                })}
            </>
        );
    }

    const lines = clean.split('\n');
    let seenContent = 0;
    return (
        <>
            {lines.map((line, i) => {
                const m = line.match(HEADING_RE);
                if (m) {
                    const idx = seenContent++;
                    if (dropped(m[1].length, m[2], idx)) return null;
                    const { Tag, className } = level(m[1].length);
                    return <Tag key={i} className={className}>{inline(m[2])}</Tag>;
                }
                if (!line.trim()) {
                    /*
                     * 空行：散文、语录（一段一行、段间空行）本来就一行一个 <p>，不再加空隙；
                     * 目录体（多行一块、块间空行，如按页分块）块与块之间留一个小间隔。
                     */
                    const multi = i >= 2 && !!lines[i - 1].trim() && !!lines[i - 2].trim()
                        && !HEADING_RE.test(lines[i - 1]) && !HEADING_RE.test(lines[i - 2]);
                    return multi ? <div key={i} className="bim-rd-gap" aria-hidden="true" /> : null;
                }
                if (COMMENT_LINE_RE.test(line)) return null;
                seenContent++;
                const bold = /^\*\*[^*]+\*\*\s*$/.test(line.trim());
                if (bold) {
                    // 整行粗体是条目标题；与 paragraphize 的判法一致（level 3）
                    const { Tag, className } = level(3);
                    return <Tag key={i} className={className}>{inline(line.trim().slice(2, -2))}</Tag>;
                }
                return <p key={i} className={indentClass(line)}>{renderBold(line, inline, i)}</p>;
            })}
        </>
    );
}

/** 繁简转换整段做一次；locale 或原文不变就不重算 */
export function useConvertedText(text: string | null | undefined): string {
    const { convert } = useConvert();
    return useMemo(() => (text ? convert(text) : ''), [text, convert]);
}

/**
 * 全文章节 / 整理本原文的完整正文。
 *
 * `tables` 为真时先切出 `:::table` 块（目录声明 guji-table-v1 或 guji-markdown ≥ 0.2.0 的书），
 * 块外的文字仍按分行 / 自然段排。
 */
export function ReaderMdText({ text, mode, tables = false, gujiMarkdown = false, properNames = false, bookMarking, quoteStyle, renderText, dropTitle, hideNotes = false }: {
    text: string;
    mode: ReadingMode;
    tables?: boolean;
    gujiMarkdown?: boolean;
    properNames?: boolean;
    bookMarking?: BookMarking;
    quoteStyle?: QuoteStyle;
    renderText?: TextRenderer;
    dropTitle?: string;
    /** 只看正文：隐藏夹注 */
    hideNotes?: boolean;
}) {
    const converted = useConvertedText(text);
    const { t, convert } = useI18n();
    // F6 步 6：给叶子带 mdStart。游标按文档顺序对齐，ReaderMdBlocks 每次渲染开头归零；不可靠的章整章不给
    let cursor: MdCursor | null = null;
    const anchorsOk = !!renderText && !hideNotes && !mdCursorBlocker(text, converted, !quoteStyle || quoteStyle === 'original');
    const rt: TextRenderer | undefined = renderText && anchorsOk
        ? (s) => renderText(s, { mdStart: cursor?.align(s) })
        : renderText;
    const startCursor = anchorsOk ? () => { cursor = createMdCursor(text); } : undefined;
    const inline = (s: string) => renderReaderInline(s, { renderText: rt, properNames, bookMarking, quoteStyle, gujiMarkdown, t, hideNotes });
    const io: InterlinearOptions | undefined = gujiMarkdown || hideNotes ? { gujiMarkdown, t, hideNotes } : undefined;
    const title = dropTitle ? convert(dropTitle) : undefined;

    if (!tables || converted.indexOf(':::') < 0) {
        return <ReaderMdBlocks text={converted} mode={mode} inline={inline} dropTitle={title} onStart={startCursor} />;
    }
    return (
        <>
            {splitFullTextTables(converted).map((seg, i) =>
                seg.type === 'table'
                    ? <GujiTable key={i} table={seg.table} opts={io} />
                    : <ReaderMdBlocks key={i} text={seg.text} mode={mode} inline={inline} dropTitle={i === 0 ? title : undefined} />,
            )}
        </>
    );
}
