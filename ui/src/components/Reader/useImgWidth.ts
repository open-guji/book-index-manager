/**
 * 书影栏宽度可拖：宽度按「阅读器主体宽度的百分比」记在 cookie（`bim-img-pct`，一年），
 * 下次打开（任何宽度的窗口）仍按同一比例。读写都包 try/catch——禁用 cookie 时照常可拖，只是不记住。
 * 首帧用默认宽度（与服务端渲染一致），挂载后再读 cookie。
 */
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';

export const IMG_PCT_COOKIE = 'bim-img-pct';
export const IMG_PCT_MIN = 15;
export const IMG_PCT_MAX = 60;
const KEY_STEP = 2;

export function clampPct(p: number): number {
    return Math.min(IMG_PCT_MAX, Math.max(IMG_PCT_MIN, Math.round(p * 10) / 10));
}

export function readImgPct(cookie: string): number | null {
    const m = new RegExp(`(?:^|;\\s*)${IMG_PCT_COOKIE}=([^;]*)`).exec(cookie);
    const n = m ? Number(m[1]) : NaN;
    return Number.isFinite(n) && n > 0 ? clampPct(n) : null;
}

function writeCookie(pct: number | null) {
    try {
        document.cookie = pct == null
            ? `${IMG_PCT_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`
            : `${IMG_PCT_COOKIE}=${pct}; Path=/; Max-Age=31536000; SameSite=Lax`;
    } catch { /* 不记 */ }
}

/** @param asideRef 书影栏元素；其父元素（阅读器主体）的宽度是百分比的基准 */
export function useImgWidth(asideRef: RefObject<HTMLElement | null>) {
    const [pct, setPct] = useState<number | null>(null);
    const pctRef = useRef<number | null>(null);
    const apply = useCallback((p: number | null, save: boolean) => {
        const v = p == null ? null : clampPct(p);
        pctRef.current = v;
        setPct(v);
        if (save) writeCookie(v);
    }, []);
    useEffect(() => {
        try { apply(readImgPct(document.cookie), false); } catch { /* ignore */ }
    }, [apply]);
    const bodyW = () => asideRef.current?.parentElement?.getBoundingClientRect().width || 0;
    const currentPct = () => {
        if (pctRef.current != null) return pctRef.current;
        const w = asideRef.current?.getBoundingClientRect().width ?? 0;
        const b = bodyW();
        return b ? (w / b) * 100 : 32;
    };
    const onPointerDown = useCallback((e: PointerEvent<HTMLElement>) => {
        const b = bodyW();
        const aside = asideRef.current;
        if (!b || !aside) return;
        e.preventDefault();
        const startX = e.clientX;
        const startW = aside.getBoundingClientRect().width;
        document.body.style.cursor = 'col-resize';
        document.body.style.userSelect = 'none';
        const move = (ev: globalThis.PointerEvent) => apply(((startW + ev.clientX - startX) / b) * 100, false);
        const up = () => {
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
            window.removeEventListener('pointercancel', up);
            document.body.style.cursor = '';
            document.body.style.userSelect = '';
            apply(pctRef.current, true);
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
        window.addEventListener('pointercancel', up);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [apply]);
    const onKeyDown = useCallback((e: KeyboardEvent<HTMLElement>) => {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            e.preventDefault();
            apply(currentPct() + (e.key === 'ArrowRight' ? KEY_STEP : -KEY_STEP), true);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [apply]);
    const reset = useCallback(() => apply(null, true), [apply]);
    return { pct, onPointerDown, onKeyDown, reset };
}
