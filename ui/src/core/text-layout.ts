/**
 * 目录模式 text_layout（guji-format spec/07 §3.3a，sheldon 2026-12-06 定）。
 * mode 决定全部逻辑；levels 只是显示名。没写 text_layout 的版本走旧的推断（见 TextReader 的 unitOf）。
 */
import type { JuanGroup } from '../types';

export type TextLayoutMode = 'vol-juan' | 'vol-collection-juan' | 'hui' | 'juan' | 'pian';

export interface TextLayoutCollection {
    code: string;
    title: string;
    work_id?: string;
    /** 本 collection 卷数 */
    juan?: number;
    /** 涉及的册号 */
    vols?: number[];
}

export interface TextLayout {
    mode: TextLayoutMode;
    /** 各层显示名：vol／collection／juan／hui／pian */
    levels?: Partial<Record<'vol' | 'collection' | 'juan' | 'hui' | 'pian', string>>;
    collections?: TextLayoutCollection[];
}

const MODES: readonly TextLayoutMode[] = ['vol-juan', 'vol-collection-juan', 'hui', 'juan', 'pian'];

/** 取合法的 text_layout；不认得的 mode 当没写 */
export function textLayoutOf(idx: { text_layout?: unknown } | null | undefined): TextLayout | null {
    const t = idx?.text_layout as TextLayout | undefined;
    if (!t || typeof t !== 'object' || !MODES.includes(t.mode)) return null;
    return t;
}

const DEFAULT_UNIT: Record<TextLayoutMode, string> = {
    'vol-juan': '冊', 'vol-collection-juan': '冊', hui: '回', juan: '卷', pian: '篇',
};

/** 第一层（URL、目录第一层）的显示单位；没有 text_layout 返回 null，由调用方走旧推断 */
export function layoutUnit(layout: TextLayout | null): string | null {
    if (!layout) return null;
    const lv = layout.levels ?? {};
    const name = layout.mode.startsWith('vol') ? lv.vol : (lv as Record<string, string | undefined>)[layout.mode];
    return name || DEFAULT_UNIT[layout.mode];
}

/**
 * vol-collection-juan：按 collection 分组（collection → 册），供目录展开。
 * 一册含两个 collection 的卷时两组都列它。册号按数值配 chapters 的 file（`3`／`03`／`003` 同一册）。
 */
export function collectionGroups(layout: TextLayout | null, files: readonly string[]): JuanGroup[] {
    if (layout?.mode !== 'vol-collection-juan' || !layout.collections?.length) return [];
    const byNum = new Map<number, string>();
    for (const f of files) if (/^\d+$/.test(f)) byNum.set(Number(f), f);
    return layout.collections
        .map(c => ({ label: c.title, files: (c.vols ?? []).map(v => byNum.get(v)).filter((f): f is string => !!f), }))
        .filter(g => g.files.length > 0);
}
