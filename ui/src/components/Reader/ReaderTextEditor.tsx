/**
 * 阅读器「原地编辑」：把正文各段换成可直接打字的块，排版沿用阅读版面（同字体字号、段落样式；竖排时随外层一起竖排）。
 *
 * 包只管「摊开、能改、读回」：段落与初始文字由宿主给（`ReaderApi.edit.start`），读回改过的段（`edit.read()`），
 * 比对与提交归宿主。编辑时不画字修饰、实体线、分页线，也不转繁简、不改标点样式——读者改的是宿主给的原文。
 */
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReaderEditApi, ReaderEditParagraph, ReaderEditSession } from './plugins';

/** 横排时目标段上方留的空（让开吸顶的工具条），与插件 `scrollTo` 同 */
const SCROLL_MARGIN_TOP = 120;

let plainOnly: boolean | undefined;
/** 浏览器认不认 `contenteditable="plaintext-only"`（不认的设了等于不可编辑，要退回 `true`） */
function plaintextOnlySupported(): boolean {
    if (plainOnly !== undefined) return plainOnly;
    try {
        const el = document.createElement('div');
        el.contentEditable = 'plaintext-only';
        plainOnly = el.contentEditable === 'plaintext-only';
    } catch {
        plainOnly = false;
    }
    return plainOnly;
}

/** 可编辑块里现在的文字：换行统一成 \n，不间断空格当空格；块尾浏览器补的那个空行不算 */
export function readEditableText(el: HTMLElement, original: string): string {
    const raw = typeof el.innerText === 'string' ? el.innerText : (el.textContent ?? '');
    let s = raw.replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ');
    if (s.endsWith('\n') && !original.endsWith('\n')) s = s.slice(0, -1);
    return s;
}

export interface ReaderEditState {
    session: ReaderEditSession | null;
    /** 每次 start 加一：编辑区按它重挂，上一次打的字不会留在复用的元素里 */
    serial: number;
    api: ReaderEditApi;
    /** 编辑块登记：key → 元素（ReaderTextEditor 用） */
    register(key: string, el: HTMLElement | null): void;
    /** 某段有输入（ReaderTextEditor 用）：返回这段现在算不算改过 */
    touched(key: string): boolean;
}

/**
 * 编辑状态。`resetKey` 变了（换章、换版本）就退出编辑。
 * 宿主（TextReader）持有它，把 `api` 交给插件运行时，把 `session` 交给 `ReaderTextEditor`。
 */
export function useReaderEdit(resetKey: string | null): ReaderEditState {
    const [session, setSession] = useState<ReaderEditSession | null>(null);
    const [serial, setSerial] = useState(0);
    const [dirty, setDirty] = useState(0);
    const els = useRef(new Map<string, HTMLElement>());
    const orig = useRef(new Map<string, string>());
    const changed = useRef(new Set<string>());

    const reset = useCallback(() => {
        els.current.clear();
        changed.current.clear();
        setDirty(0);
    }, []);

    const start = useCallback((s: ReaderEditSession) => {
        reset();
        orig.current = new Map(s.paragraphs.map((p) => [p.key, p.text]));
        setSession(s);
        setSerial((n) => n + 1);
    }, [reset]);
    const stop = useCallback(() => { reset(); orig.current = new Map(); setSession(null); }, [reset]);

    useEffect(() => { stop(); }, [resetKey, stop]);

    const read = useCallback((): Map<string, string> => {
        const out = new Map<string, string>();
        els.current.forEach((el, key) => {
            const o = orig.current.get(key);
            if (o === undefined) return;
            const now = readEditableText(el, o);
            if (now !== o) out.set(key, now);
        });
        return out;
    }, []);

    const register = useCallback((key: string, el: HTMLElement | null) => {
        if (el) els.current.set(key, el);
        else els.current.delete(key);
    }, []);

    const touched = useCallback((key: string): boolean => {
        const el = els.current.get(key);
        const o = orig.current.get(key);
        if (!el || o === undefined) return false;
        const isDirty = readEditableText(el, o) !== o;
        const had = changed.current.has(key);
        if (isDirty !== had) {
            if (isDirty) changed.current.add(key); else changed.current.delete(key);
            setDirty(changed.current.size);
        }
        return isDirty;
    }, []);

    // 有没交的改动时，关页、刷新先问一声
    const hasDirty = session != null && dirty > 0;
    useEffect(() => {
        if (!hasDirty || typeof window === 'undefined') return;
        const onBefore = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
        window.addEventListener('beforeunload', onBefore);
        return () => window.removeEventListener('beforeunload', onBefore);
    }, [hasDirty]);

    const api = useMemo<ReaderEditApi>(() => ({ active: session != null, dirty, start, stop, read }), [session, dirty, start, stop, read]);
    return { session, serial, api, register, touched };
}

/** 一段：初始文字只放一次，之后 DOM 归浏览器（读者打字），React 不再碰 */
const EditBlock = React.memo(function EditBlock({ p, editable, register }: {
    p: ReaderEditParagraph;
    editable: 'plaintext-only' | 'true';
    register: (key: string, el: HTMLElement | null) => void;
}) {
    const ref = useCallback((el: HTMLElement | null) => register(p.key, el), [p.key, register]);
    const common = {
        ref,
        contentEditable: editable,
        suppressContentEditableWarning: true,
        spellCheck: false,
        'data-edit-key': p.key,
        'data-page': p.page,
    } as const;
    if (!p.heading) return <p {...common} className="guji-reflow-paragraph bim-rd-edit-p">{p.text}</p>;
    const level = Math.max(1, Math.min(5, p.heading));
    const Tag = `h${level + 1}` as 'h2';
    return <Tag {...common} className={`guji-reflow-paragraph guji-reflow-heading guji-reflow-h${level} bim-rd-edit-p`}>{p.text}</Tag>;
});

export interface ReaderTextEditorProps {
    state: ReaderEditState;
    /** 可编辑区的说明（读屏） */
    label?: string;
    /**
     * 编辑时读者看到（滚到、点进）的段所在书影页（段带 `page` 才有）。阅读器拿它翻书影，编辑时照样对读。
     */
    onVisiblePage?: (page: number) => void;
}

/** 编辑中的正文：替换 GujiTextViewer 放在同一个位置 */
export function ReaderTextEditor({ state, label, onVisiblePage }: ReaderTextEditorProps) {
    const { session, register, touched } = state;
    const rootRef = useRef<HTMLDivElement | null>(null);
    const [editable] = useState<'plaintext-only' | 'true'>(() => (typeof document !== 'undefined' && plaintextOnlySupported() ? 'plaintext-only' : 'true'));

    // 打开时滚到宿主指定的段（一般是读者正在看的那段）
    const focusKey = session?.focus;
    useLayoutEffect(() => {
        const root = rootRef.current;
        if (!root || !focusKey) return;
        const el = root.querySelector<HTMLElement>(`[data-edit-key="${focusKey.replace(/["\\]/g, '\\$&')}"]`);
        if (!el) return;
        const box = el.closest<HTMLElement>('.bim-rd-vertical .bim-rd-prose');
        if (box) {
            // 竖排：正文框自己横向滚（右起），只挪框，不动整页
            box.scrollLeft += el.getBoundingClientRect().right - box.getBoundingClientRect().right;
            return;
        }
        el.scrollIntoView?.({ block: 'start', inline: 'nearest' });
        if (typeof window !== 'undefined') window.scrollBy?.(0, -SCROLL_MARGIN_TOP);
    }, [session, focusKey]);

    // 对读：滚动时取视口里第一段（横排看上沿，竖排看右沿）的页；点进某段、在段里打字时取那段的页
    const pageCb = useRef(onVisiblePage);
    pageCb.current = onVisiblePage;
    const lastPage = useRef<number | null>(null);
    const emitPage = useCallback((el: Element | null | undefined) => {
        const n = Number(el?.getAttribute('data-page'));
        if (!el || !Number.isFinite(n) || n <= 0 || n === lastPage.current) return;
        lastPage.current = n;
        pageCb.current?.(n);
    }, []);
    useEffect(() => {
        const root = rootRef.current;
        if (!root || !session || typeof window === 'undefined') return;
        lastPage.current = null;
        let raf = 0;
        const box = root.closest<HTMLElement>('.bim-rd-vertical .bim-rd-prose');
        const pick = () => {
            raf = 0;
            const blocks = root.querySelectorAll<HTMLElement>('[data-edit-key][data-page]');
            if (box) {
                const edge = box.getBoundingClientRect().right;
                for (const b of blocks) { const r = b.getBoundingClientRect(); if (r.left < edge - 8) { emitPage(b); return; } }
                return;
            }
            const top = SCROLL_MARGIN_TOP;
            for (const b of blocks) { const r = b.getBoundingClientRect(); if (r.bottom > top) { emitPage(b); return; } }
        };
        const schedule = () => { if (!raf) raf = requestAnimationFrame(pick); };
        schedule();
        const target: HTMLElement | Window = box ?? window;
        target.addEventListener('scroll', schedule, { passive: true });
        return () => { target.removeEventListener('scroll', schedule); if (raf) cancelAnimationFrame(raf); };
    }, [session, state.serial, emitPage]);
    const onFocusIn = useCallback((e: React.FocusEvent<HTMLDivElement>) => {
        emitPage((e.target as HTMLElement).closest?.('[data-edit-key]'));
    }, [emitPage]);

    const onInput = useCallback((e: React.FormEvent<HTMLDivElement>) => {
        const el = (e.target as HTMLElement).closest?.<HTMLElement>('[data-edit-key]');
        emitPage(el);
        const key = el?.getAttribute('data-edit-key');
        if (!el || !key) return;
        if (touched(key)) el.setAttribute('data-edited', '');
        else el.removeAttribute('data-edited');
    }, [touched]);

    // 粘贴一律按纯文字（contenteditable=true 的浏览器会带进格式与标签）
    const onPaste = useCallback((e: React.ClipboardEvent<HTMLDivElement>) => {
        const text = e.clipboardData?.getData('text/plain');
        if (text == null) return;
        e.preventDefault();
        if (typeof document.execCommand === 'function') document.execCommand('insertText', false, text);
    }, []);

    // 回车只换行，不让 contenteditable=true 的浏览器插 <div>
    const onKeyDown = useCallback((e: React.KeyboardEvent<HTMLDivElement>) => {
        e.stopPropagation(); // 打字时的方向键、翻页键不要触发阅读器快捷键
        if (editable === 'true' && e.key === 'Enter' && !e.nativeEvent.isComposing && typeof document.execCommand === 'function') {
            e.preventDefault();
            document.execCommand('insertText', false, '\n');
        }
    }, [editable]);

    if (!session) return null;
    return (
        <div
            ref={rootRef}
            className="guji-text-pane-content bim-rd-editing"
            role="group"
            aria-label={label}
            data-testid="reader-text-editor"
            onInput={onInput}
            onFocus={onFocusIn}
            onPaste={onPaste}
            onKeyDown={onKeyDown}
        >
            {session.hint && <p className="bim-rd-edit-hint" role="note">{session.hint}</p>}
            <div className="guji-text-reflow-view" key={state.serial}>
                {session.paragraphs.map((p) => <EditBlock key={p.key} p={p} editable={editable} register={register} />)}
            </div>
        </div>
    );
}
