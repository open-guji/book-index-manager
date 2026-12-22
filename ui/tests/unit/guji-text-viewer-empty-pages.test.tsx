/**
 * 无字页占位：年表等表格页在 char 里 columns 为空（或只有空列），正文要留一条「第 N 葉　暫無錄文」，
 * 夹有正文列的页照常显示；无字页夹在中间时，前后页的句子不再并成一段。
 */
import React from 'react';
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { GujiTextViewer } from '../../src/components/Reader/GujiTextViewer';
import { adaptCharCord } from '../../src/core/guji-char-cord';
import { LocaleProvider } from '../../src/i18n';

const text = (n: number) => ({ page: n, columns: [{ col: 1, cells: [{ a: `${n}:1:1`, c: '甲' }, { a: `${n}:1:2`, c: '乙' }] }] });

/** 每页都带 cord canvas（线上数据都有），无字页才会进 adaptCharCord 的结果 */
const cordOf = (n: number) => ({ pages: Array.from({ length: n }, (_, i) => ({ page: i + 1, canvas: { seq: String(i + 1).padStart(4, '0'), width: 10, height: 10 } })) });

function mount(chars: unknown, cord?: unknown, locale: 'zh-Hant' | 'zh-Hans' = 'zh-Hant', pageBreaks = true) {
    const pages = adaptCharCord(chars, cord ?? cordOf(((chars as any).pages as any[]).reduce((m, p) => Math.max(m, p.page), 0)));
    const pageData: any = { page_id: 'vol:1', columns: [], pages };
    return render(
        <LocaleProvider locale={locale}>
            <GujiTextViewer pageData={pageData} pages={pages as any} selectedCharIds={new Set()} pageBreaks={pageBreaks} />
        </LocaleProvider>,
    );
}

describe('无字页占位', () => {
    it('columns 为空的页出占位条，有字页照常', () => {
        const { container } = mount({ pages: [{ page: 1, columns: [] }, text(2), { page: 3, columns: [] }, { page: 4, columns: [] }, text(5)] });
        const empties = [...container.querySelectorAll('[data-empty-page]')].map(e => e.getAttribute('data-page-section'));
        // 章首的第 1 页（封面等）不出占位条
        expect(empties).toEqual(['3', '4']);
        expect(container.querySelector('[data-page-section="3"]')?.textContent).toContain('第 3 頁');
        expect(container.querySelector('[data-page-section="3"]')?.textContent).toContain('暫無錄文');
        expect(container.querySelectorAll('[data-char-id]').length).toBe(4);
        // 占位条里没有字格，不会被选中、复制
        expect(container.querySelector('[data-empty-page] [data-char-id]')).toBeNull();
    });

    it('只在 cord 里有的页（char 没写这一页）也出占位', () => {
        const { container } = mount({ pages: [text(6), text(8)] }, cordOf(8));
        expect(container.querySelector('[data-empty-page][data-page-section="7"]')).not.toBeNull();
        // 6 页之前的 1–5 页是章首无字页，不出
        expect(container.querySelector('[data-page-section="3"]')).toBeNull();
    });

    it('只有空列（blank）的页也算无字页', () => {
        const { container } = mount({ pages: [text(1), { page: 2, columns: [{ col: 1, kind: 'blank' }] }, text(3)] });
        expect(container.querySelector('[data-empty-page][data-page-section="2"]')).not.toBeNull();
    });

    it('简体界面显示简体', () => {
        const { container } = mount({ pages: [text(1), { page: 2, columns: [] }] }, undefined, 'zh-Hans');
        expect(container.querySelector('[data-empty-page]')?.textContent).toContain('暂无录文');
    });

    it('分叶线关（连续阅读）时占位条仍在，且前后页不并段', () => {
        const { container } = mount({ pages: [text(1), { page: 2, columns: [] }, text(3)] }, undefined, 'zh-Hant', false);
        expect(container.querySelector('[data-empty-page]')).not.toBeNull();
        // 第 3 页的首字仍在自己页的 <section> 里，没有并到第 1 页的末段
        expect(container.querySelector('[data-page-section="3"] [data-char-id="3:1:1"]')).not.toBeNull();
    });

    it('章首的无字页（封面、书脊签）不出占位；整章都无字则全出', () => {
        const a = mount({ pages: [{ page: 1, columns: [] }, { page: 2, columns: [] }, text(3)] });
        expect(a.container.querySelector('[data-empty-page]')).toBeNull();
        a.unmount();
        const b = mount({ pages: [{ page: 1, columns: [] }, { page: 2, columns: [] }] });
        expect(b.container.querySelectorAll('[data-empty-page]').length).toBe(2);
    });
});
