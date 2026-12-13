/** 提要卡原位编辑扩展点：不传 cardEdit 行为不变；传了则带字段引用的值交给宿主，编辑模式下空字段占位出现。 */
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { BookDetailLayout } from '../../src/components/BookDetailLayout';
import type { CardEditApi } from '../../src/components/detail/cardEdit';
import type { IndexDetailData } from '../../src/types';

const WORK = {
    id: 'w1', type: 'work', title: '測試作品', description: { text: '一段簡介。', sources: [] },
    authors: [{ name: '某甲', role: '撰', dynasty: '明' }],
} as unknown as IndexDetailData;

function renderWith(cardEdit?: CardEditApi) {
    const transport = {
        getItem: vi.fn(async () => null), getEntry: vi.fn(async () => null), getLineageGraph: vi.fn(async () => null),
        getTextManifest: vi.fn(async () => null), getTextIndex: vi.fn(async () => null),
    };
    return render(
        <BookDetailLayout id="w1" transport={transport as never} initialDetail={WORK} activeTab="basic" onTabChange={() => {}} cardEdit={cardEdit} />,
    );
}

describe('提要卡原位编辑', () => {
    it('不传 cardEdit：没有任何编辑痕迹', () => {
        renderWith();
        expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('測試作品');
        expect(screen.queryByText('编辑中')).toBeNull();
    });

    it('传了：每个字段引用都交给 renderField，空字段在编辑模式下占位', () => {
        const seen: string[] = [];
        const api: CardEditApi = {
            active: true,
            toolbar: <button>编辑中</button>,
            renderField: (ref, display) => { seen.push(ref.field); return <span data-edit={ref.field}>{display}</span>; },
        };
        renderWith(api);
        expect(screen.getByText('编辑中')).toBeTruthy();
        for (const f of ['title', 'authors', 'description', 'dynasty', 'measures', 'loss_status', 'additional_titles']) expect(seen).toContain(f);
        expect(document.querySelector('[data-edit="loss_status"]')?.textContent).toBe('—'); // 没有存佚信息，占位
        expect(document.querySelector('[data-edit="title"]')?.textContent).toBe('測試作品');
    });

    it('active=false：不占位空字段', () => {
        renderWith({ active: false, renderField: (_r, d) => d });
        expect(document.querySelector('dl')?.textContent ?? '').not.toContain('—');
    });
});
