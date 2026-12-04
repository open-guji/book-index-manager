import { describe, expect, it } from 'vitest';
import { REIGN_TABLE_COUNT } from '../../src/core/reign-table';
import { ganzhi, parseYearCount, reignYearLines, resolveReignYear, toAd } from '../../src/core/reign-year';

describe('年数解析', () => {
    it.each([['元', 1], ['十二', 12], ['二十一', 21], ['廿', 20], ['卅五', 35], ['六十', 60], ['百', 100], ['一〇', 10], ['12', 12], ['十二年', 12]])('%s → %i', (s, n) => {
        expect(parseYearCount(s)).toBe(n);
    });
    it('认不出返回 null', () => { expect(parseYearCount('甲子')).toBeNull(); });
});

describe('公元换算', () => {
    it('表非空', () => { expect(REIGN_TABLE_COUNT).toBeGreaterThan(900); });
    it('乾隆十二年 → 1747', () => {
        const r = resolveReignYear('乾隆十二年')!;
        expect(r.hits).toHaveLength(1);
        expect(r.hits[0].ad).toBe(1747);
        expect(reignYearLines('乾隆十二年')).toEqual(['公元 1747 年（丁卯）']);
    });
    it('元年 = start：康熙元年 1662、萬曆元年 1573', () => {
        expect(resolveReignYear('康熙元年')!.hits[0].ad).toBe(1662);
        expect(resolveReignYear('萬曆元年')!.hits[0].ad).toBe(1573);
    });
    it('异体写法：萬歷 / 万历用异体归一', () => {
        expect(resolveReignYear('萬歷十年')!.hits[0].ad).toBe(1582);
    });
    it('带朝代前缀', () => {
        expect(resolveReignYear('明萬曆十年')!.hits[0].ad).toBe(1582);
    });
    it('同名年号：不带朝代全列，带朝代筛到一条', () => {
        const all = resolveReignYear('太和二年')!;
        expect(all.hits.length).toBeGreaterThan(1);
        const lines = reignYearLines('太和二年');
        expect(lines.every(l => l.includes('：公元'))).toBe(true);
    });
    it('越界：乾隆七十年不出年份', () => {
        const r = resolveReignYear('乾隆七十年')!;
        expect(r.hits).toHaveLength(0);
        expect(reignYearLines('乾隆七十年')[0]).toContain('僅 60 年');
    });
    it('库里没有 / 不是年号＋年数', () => {
        expect(resolveReignYear('某某十二年')).toBeNull();
        expect(resolveReignYear('乾隆')).toBeNull();
    });
    it('实体已对上就只算那条', () => {
        const id = resolveReignYear('乾隆十二年')!.hits[0].reign.id;
        expect(resolveReignYear('十二年', id)!.hits[0].ad).toBe(1747);
    });
    it('公元前无 0 年', () => {
        expect(toAd(-1, 1)).toBe(-1);
        expect(toAd(-1, 2)).toBe(1);
    });
    it('民國紀年：民國十年 → 1921，民國元年 → 1912', () => {
        expect(resolveReignYear('民國十年')!.hits[0].ad).toBe(1921);
        expect(resolveReignYear('中華民國元年')!.hits[0].ad).toBe(1912);
    });
    it('漢文景前元／後元', () => {
        const r = resolveReignYear('孝文前元二年')!;
        expect(r.hits.map(h => h.ad)).toContain(-178);
        expect(resolveReignYear('後元二年')!.hits.map(h => h.ad)).toEqual(expect.arrayContaining([-162, -142, -87]));
    });
    it('干支', () => { expect(ganzhi(1747)).toBe('丁卯'); expect(ganzhi(1984)).toBe('甲子'); });
});
