import { describe, expect, it } from 'vitest';
import { collectionGroups, layoutUnit, textLayoutOf } from '../../src/core/text-layout';

describe('text_layout（spec/07 §3.3a）', () => {
    it('不认得的 mode 当没写', () => {
        expect(textLayoutOf({ text_layout: { mode: 'vol-part-juan' } })).toBeNull();
        expect(textLayoutOf({})).toBeNull();
    });
    it('单位：mode 定，levels 只改名', () => {
        expect(layoutUnit(textLayoutOf({ text_layout: { mode: 'vol-juan' } }))).toBe('冊');
        expect(layoutUnit(textLayoutOf({ text_layout: { mode: 'vol-collection-juan', levels: { vol: '册' } } }))).toBe('册');
        expect(layoutUnit(textLayoutOf({ text_layout: { mode: 'hui' } }))).toBe('回');
        expect(layoutUnit(textLayoutOf({ text_layout: { mode: 'pian' } }))).toBe('篇');
        expect(layoutUnit(null)).toBeNull();
    });
    it('collection → 册：一册跨两 collection 两组都列，册号按数值配', () => {
        const lay = textLayoutOf({ text_layout: { mode: 'vol-collection-juan', collections: [
            { code: 'shang', title: '全上古三代文', vols: [1, 2, 3] },
            { code: 'qin', title: '全秦文', vols: [3] },
            { code: 'han', title: '全漢文', vols: [4] },
        ] } });
        const g = collectionGroups(lay, ['001', '002', '003']);
        expect(g.map(x => [x.label, x.files])).toEqual([['全上古三代文', ['001', '002', '003']], ['全秦文', ['003']]]);
    });
    it('vol-juan 不分组', () => {
        expect(collectionGroups(textLayoutOf({ text_layout: { mode: 'vol-juan' } }), ['001'])).toEqual([]);
    });
});
