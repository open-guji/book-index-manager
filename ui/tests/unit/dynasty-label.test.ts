import { describe, it, expect } from 'vitest';
import { displayDynasty, dynastyStart } from '../../src/core/dynasty-label';

describe('dynasty-label', () => {
    it('趙宋显示为宋', () => {
        expect(displayDynasty('趙宋')).toBe('宋');
        expect(displayDynasty('清')).toBe('清');
    });
    it('按朝代先后：唐 < 北宋 < 南宋 < 清 < 民国', () => {
        const order = ['唐', '趙宋', '南宋', '清', '中華民國', '中華人民共和國'].map(d => dynastyStart(d)!);
        expect([...order].sort((a, b) => a - b)).toEqual(order);
    });
    it('未知朝代返回 undefined', () => {
        expect(dynastyStart('火星')).toBeUndefined();
    });
});
