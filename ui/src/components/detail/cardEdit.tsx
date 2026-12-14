import React from 'react';

/**
 * 提要卡原位编辑的扩展点（宿主提供实现，包本身不含任何提交逻辑）。
 * 宿主用 `BookDetailLayout.cardEdit` 传入；没传时提要卡与以前完全一样。
 * 编辑模式下，卡片里每个带 `edit` 引用的值都交给 `renderField`：宿主可以原地换成输入控件，
 * 也可以原样返回 `display`（只加个标记、点击展开等）。
 */
export interface CardEditRef {
    /** 记录里的字段名（title、authors、dynasty、measures、description、edition 等，与 book-index schema 一致） */
    field: string;
    /** 该字段在记录里的当前值（原样，不经繁简转换） */
    value: unknown;
    /** 给人看的字段名（缺省用卡片里的标签） */
    label?: string;
}

export interface CardEditApi {
    /** 编辑模式开着：卡里没有值的字段也会占位出现，方便补充 */
    active: boolean;
    /** 页面顶部（面包屑同一行、靠右）的工具条：「编辑」按钮，编辑中是依据输入框、取消、提交 */
    toolbar?: React.ReactNode;
    /** 返回原位显示的内容：编辑模式下可以是输入控件，否则就是 display */
    renderField: (ref: CardEditRef, display: React.ReactNode) => React.ReactNode;
}

export const CardEditContext = React.createContext<CardEditApi | null>(null);
export const useCardEdit = (): CardEditApi | null => React.useContext(CardEditContext);

/** 有扩展点就交给宿主，否则原样 */
export function editable(api: CardEditApi | null, ref: CardEditRef | undefined, display: React.ReactNode): React.ReactNode {
    return api && ref ? api.renderField(ref, display) : display;
}
