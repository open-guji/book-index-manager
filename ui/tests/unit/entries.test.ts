import { describe, it, expect } from 'vitest';
import * as root from '../../src/index';
import * as core from '../../src/core-entry';
import * as reader from '../../src/reader-entry';
import * as browse from '../../src/browse-entry';
import * as common from '../../src/common-entry';

/**
 * 根入口 `index.ts` 保留兼容；新增导出必须同时归入 core／reader／browse／common 之一，
 * 且四个子入口互不重复。漏了子入口，网站就没法从子入口取到它。
 */
describe('子入口覆盖根入口', () => {
  const subs = { core, reader, browse, common };
  it('根入口的每个导出恰好出现在一个子入口', () => {
    const owner = new Map<string, string[]>();
    for (const [name, mod] of Object.entries(subs)) {
      for (const k of Object.keys(mod)) owner.set(k, [...(owner.get(k) ?? []), name]);
    }
    const missing = Object.keys(root).filter((k) => !owner.has(k));
    const dup = [...owner].filter(([, v]) => v.length > 1).map(([k, v]) => `${k}: ${v.join(',')}`);
    expect(missing).toEqual([]);
    expect(dup).toEqual([]);
  });
  it('子入口没有根入口之外的导出', () => {
    const rootKeys = new Set(Object.keys(root));
    const extra = Object.values(subs).flatMap((m) => Object.keys(m)).filter((k) => !rootKeys.has(k));
    expect(extra).toEqual([]);
  });
});
