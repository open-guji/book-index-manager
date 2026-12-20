import { useEffect, useRef, useState } from 'react';
import { adaptAnnotationJson, type AnnotationSpan } from '../../core/annotations';
import type { ReaderResolveContext } from './types';

/** 按章取标注层：返回 annotation.json 原样（或条目数组），无则 null */
export type ReaderAnnotationResolver = (chapterKey: string, ctx?: ReaderResolveContext) =>
    unknown | Promise<unknown>;

/** 向宿主取当前章的标注层并适配；规矩同 useChapterEntities：只认最后一次请求，失败当没有，换章前不用上一章的 */
export function useChapterAnnotations(
    resolve: ReaderAnnotationResolver | undefined,
    key: string | null,
    ctx: ReaderResolveContext,
    scope = '',
): AnnotationSpan[] {
    const tag = `${scope}\n${ctx.versionKey ?? ''}\n${key ?? ''}`;
    const [rec, setRec] = useState<{ tag: string; spans: AnnotationSpan[] }>({ tag: '', spans: [] });
    const seq = useRef(0);

    useEffect(() => {
        const my = ++seq.current;
        const settle = (spans: AnnotationSpan[]) => { if (my === seq.current) setRec({ tag, spans }); };
        if (!resolve || !key) { settle([]); return; }
        let r: unknown;
        try { r = resolve(key, ctx); } catch { settle([]); return; }
        Promise.resolve(r).then(v => settle(v ? adaptAnnotationJson(v) : []), () => settle([]));
    }, [resolve, key, ctx, tag]);

    return rec.tag === tag ? rec.spans : EMPTY;
}

const EMPTY: AnnotationSpan[] = [];
