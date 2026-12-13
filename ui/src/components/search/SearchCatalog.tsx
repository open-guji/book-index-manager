import React, { useCallback, useState } from 'react';
import type { SearchCatalogGroup, IndexEntry, IndexType } from '../../types';
import { useConvert, useT, formatTemplate } from '../../i18n';
import { useBidUrl } from '../../core/bid-url';
import { Highlighted, SearchResultsTable } from './SearchResultsTable';
import { SEARCH_CARD_CSS } from './SearchCardGrid';

/**
 * 书目搜索结果：按作品分组，作品行下面缩进列出它的版本（默认前几个，其余点开）。
 * 没有作品页的版本（group.work 为 null）当作一条独立的书目条目，只占一行。
 * 设计见项目文件 search/catalog-merge/fold-*.png（2026-12，Sheldon 定）。
 */

/** 馆藏缩略：多处只取第一处加「等」，超过 max 个字截断加省略号；全文放 title 里 */
export function shortHolder(holder: string | undefined, max = 8): { text: string; full: string } | null {
    const full = (holder ?? '').trim();
    if (!full) return null;
    const parts = full.split(/[；;、，,/／]/).map(s => s.trim()).filter(Boolean);
    const first = Array.from(parts[0] ?? full);
    const cut = first.length > max ? `${first.slice(0, max).join('')}…` : first.join('');
    return { text: parts.length > 1 ? `${cut}等` : cut, full };
}

function versionTags(e: IndexEntry, v: ReturnType<typeof useT>['searchV4']): { label: string; cls: string }[] {
    const tags: { label: string; cls: string }[] = [];
    if (e.has_image) tags.push({ label: v.tagImage, cls: 'bim-sr-tag--img' });
    if (e.has_site_text) tags.push({ label: v.tagReadable, cls: '' });
    else if (e.has_ext_text) tags.push({ label: v.tagExtText, cls: '' });
    else if (e.has_site_text === undefined && e.has_ext_text === undefined && (e.has_text || e.has_collated)) tags.push({ label: v.tagText, cls: '' });
    return tags;
}

/** 一个组的稳定 key：作品 id，独立版本用它自己的 id */
const groupKey = (g: SearchCatalogGroup) => g.work?.id ?? g.versions[0]?.id ?? '';

interface CatalogProps {
    groups: SearchCatalogGroup[];
    query?: string;
    onEntryLinkClick: (entry: IndexEntry, e: React.MouseEvent<HTMLAnchorElement>) => void;
    typeName: (type: IndexType) => string;
    /** 取某部作品的全部版本（点「展开其余」时）；没有就不显示展开 */
    loadVersions?: (workId: string, query: string) => Promise<IndexEntry[]>;
    hideHead?: boolean;
}

type Expanded = Record<string, IndexEntry[] | 'loading' | 'error'>;

/** 展开状态：每部作品点开后取全部版本；取不到可再点重试 */
function useExpanded(loadVersions: CatalogProps['loadVersions'], query: string) {
    const [expanded, setExpanded] = useState<Expanded>({});
    const expand = useCallback((workId: string) => {
        if (!loadVersions) return;
        setExpanded(s => ({ ...s, [workId]: 'loading' }));
        loadVersions(workId, query).then(
            list => setExpanded(s => ({ ...s, [workId]: list })),
            () => setExpanded(s => ({ ...s, [workId]: 'error' })),
        );
    }, [loadVersions, query]);
    const collapse = useCallback((workId: string) => setExpanded(s => { const { [workId]: _drop, ...rest } = s; return rest; }), []);
    return { expanded, expand, collapse };
}

/** 某组当前要列的版本：点开后用全部版本，否则用带来的前几个 */
function shownVersions(g: SearchCatalogGroup, expanded: Expanded): { list: IndexEntry[]; state: 'folded' | 'open' | 'loading' | 'error' } {
    const st = g.work ? expanded[g.work.id] : undefined;
    if (Array.isArray(st)) return { list: st, state: 'open' };
    return { list: g.versions, state: st === 'loading' ? 'loading' : st === 'error' ? 'error' : 'folded' };
}

function MoreToggle({ g, state, shown, onExpand, onCollapse }: {
    g: SearchCatalogGroup; state: 'folded' | 'open' | 'loading' | 'error'; shown: number; onExpand: () => void; onCollapse: () => void;
}) {
    const t = useT();
    const { convert } = useConvert();
    const v = t.searchV4;
    const rest = g.versionTotal - shown;
    if (state === 'open') return g.versionTotal > g.versions.length
        ? <button type="button" className="bim-sr-more" aria-expanded="true" onClick={onCollapse}>{convert(v.lessVersions)} ▴</button> : null;
    if (rest <= 0) return null;
    return (
        <>
            <button type="button" className="bim-sr-more" aria-expanded="false" disabled={state === 'loading'} onClick={onExpand}>
                {convert(formatTemplate(v.moreVersions, { n: rest }))} {state === 'loading' ? '…' : '▾'}
            </button>
            {state === 'error' && <span className="bim-sr-more-err" role="status">{convert(v.versionsFailed)}</span>}
        </>
    );
}

/** 版本的一行：版本说明（链接）＋缩略馆藏；年代列写「刊刻」＋年代；资源小标签 */
function VersionRow({ e, query, last, onEntryLinkClick }: {
    e: IndexEntry; query?: string; last: boolean; onEntryLinkClick: CatalogProps['onEntryLinkClick'];
}) {
    const t = useT();
    const v = t.searchV4;
    const { convert } = useConvert();
    const buildUrl = useBidUrl();
    const label = convert(e.edition || e.title || e.id);
    const holder = shortHolder(e.holder);
    const eraText = e.era ? convert(e.era) : '';
    const tags = versionTags(e, v);
    const sub = [eraText ? `${v.eraBook}${eraText}` : '', holder ? convert(holder.text) : ''].filter(Boolean).join(' · ');
    return (
        <tr className={`bim-sr-ver${last ? ' bim-sr-ver--last' : ''}`}>
            <td className="bim-sr-c-title">
                <div className="bim-sr-tl">
                    <a href={buildUrl(e.id)} onClick={ev => onEntryLinkClick(e, ev)}><Highlighted text={label} query={query ? convert(query) : undefined} /></a>
                    {holder && <span className="bim-sr-holder" title={convert(holder.full)}>{convert(holder.text)}</span>}
                </div>
                {sub && <span className="bim-sr-sub">{sub}</span>}
            </td>
            <td className="bim-sr-c-type" />
            <td className="bim-sr-c-who" />
            <td className="bim-sr-c-era">{eraText ? <><small className="bim-sr-era-kind">{v.eraBook}</small>{eraText}</> : '—'}</td>
            <td className="bim-sr-c-cls" />
            <td className="bim-sr-c-res">{tags.map(g => <span key={g.label} className={`bim-sr-tag ${g.cls}`}>{convert(g.label)}</span>)}</td>
        </tr>
    );
}

/** 表格视图：作品行（题名旁写「N 个版本」）＋缩进的版本行＋「展开其余 N 个版本」 */
export const SearchCatalogTable: React.FC<CatalogProps> = ({ groups, query, onEntryLinkClick, typeName, loadVersions, hideHead }) => {
    const t = useT();
    const { convert } = useConvert();
    const { expanded, expand, collapse } = useExpanded(loadVersions, query ?? '');
    const byKey = new Map(groups.map(g => [groupKey(g), g]));
    // 每组的「行头」：作品；独立版本用它自己
    const heads = groups.map(g => g.work ?? g.versions[0]).filter((e): e is IndexEntry => !!e);
    return (
        <SearchResultsTable
            entries={heads}
            query={query}
            onEntryLinkClick={onEntryLinkClick}
            typeName={typeName}
            hideHead={hideHead}
            extraMeasure={e => {
                const g = byKey.get(e.id);
                return g?.work && g.versionTotal > 0 ? convert(formatTemplate(t.searchV4.versionCount, { n: g.versionTotal })) : '';
            }}
            renderAfter={e => {
                const g = byKey.get(e.id);
                if (!g || !g.work) return null;
                const { list, state } = shownVersions(g, expanded);
                if (!list.length) return null;
                return (
                    <>
                        {list.map((ve, i) => <VersionRow key={ve.id} e={ve} query={query} last={i === list.length - 1 && g.versionTotal <= list.length} onEntryLinkClick={onEntryLinkClick} />)}
                        {(g.versionTotal > list.length || state === 'open') && (
                            <tr className="bim-sr-ver-more"><td colSpan={6}>
                                <MoreToggle g={g} state={state} shown={list.length} onExpand={() => expand(g.work!.id)} onCollapse={() => collapse(g.work!.id)} />
                            </td></tr>
                        )}
                    </>
                );
            }}
        />
    );
};

/** 卡片视图：一部作品一张卡，版本列在卡里（每条两行：版本说明；刊刻年代·馆藏·标签） */
export const SearchCatalogCards: React.FC<CatalogProps> = ({ groups, query, onEntryLinkClick, typeName, loadVersions }) => {
    const t = useT();
    const v = t.searchV4;
    const { convert } = useConvert();
    const buildUrl = useBidUrl();
    const { expanded, expand, collapse } = useExpanded(loadVersions, query ?? '');
    return (
        <div className="bim-sc-grid bim-scg-catalog">
            <style>{SEARCH_CARD_CSS}</style>
            {groups.map(g => {
                const head = g.work ?? g.versions[0];
                if (!head) return null;
                const { list, state } = g.work ? shownVersions(g, expanded) : { list: [] as IndexEntry[], state: 'folded' as const };
                const who = `${head.dynasty ? `〔${convert(head.dynasty)}〕` : ''}${head.author ? convert(head.author) : ''}`;
                const measure = head.measure_info ? convert(head.measure_info) : (head.juan_count ? `${head.juan_count}${t.unit.juan}` : '');
                const count = g.work && g.versionTotal > 0 ? convert(formatTemplate(v.versionCount, { n: g.versionTotal })) : '';
                const meta = [who, !g.work && head.edition ? convert(head.edition) : '', measure, count].filter(Boolean).join(' · ');
                return (
                    <div key={groupKey(g)} className="bim-sc bim-sc--group">
                        <a className="bim-sc-t" href={buildUrl(head.id)} onClick={ev => onEntryLinkClick(head, ev)}>
                            <Highlighted text={convert(head.title || head.id)} query={query ? convert(query) : undefined} />
                        </a>
                        {meta && <span className="bim-sc-m">{meta}</span>}
                        {list.length > 0 && (
                            <ul className="bim-scv">
                                {list.map(ve => {
                                    const holder = shortHolder(ve.holder);
                                    const sub = [ve.era ? `${v.eraBook}${convert(ve.era)}` : '', holder ? convert(holder.text) : ''].filter(Boolean).join(' · ');
                                    return (
                                        <li key={ve.id}>
                                            <a href={buildUrl(ve.id)} onClick={ev => onEntryLinkClick(ve, ev)}>
                                                <Highlighted text={convert(ve.edition || ve.title || ve.id)} query={query ? convert(query) : undefined} />
                                            </a>
                                            <span className="bim-scv-s" title={holder ? convert(holder.full) : undefined}>
                                                {sub}{versionTags(ve, v).map(tg => <span key={tg.label} className={`bim-sr-tag ${tg.cls}`}>{convert(tg.label)}</span>)}
                                            </span>
                                        </li>
                                    );
                                })}
                            </ul>
                        )}
                        {g.work && (g.versionTotal > list.length || state === 'open') && (
                            <MoreToggle g={g} state={state} shown={list.length} onExpand={() => expand(g.work!.id)} onCollapse={() => collapse(g.work!.id)} />
                        )}
                        <div className="bim-sc-f"><span className="bim-sc-fl">{typeName(head.type)}{head.classification ? ` · ${convert(head.classification)}` : ''}</span></div>
                    </div>
                );
            })}
        </div>
    );
};
