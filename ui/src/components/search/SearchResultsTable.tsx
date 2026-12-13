import React from 'react';
import type { IndexEntry, IndexType } from '../../types';
import { useConvert, useT } from '../../i18n';
import { useBidUrl } from '../../core/bid-url';
import { TypeMark } from '../common/TypeMark';

export interface SearchResultsTableProps {
    entries: IndexEntry[];
    query?: string;
    /** 点题名：普通左键交给宿主做客户端路由（同 EntryCard） */
    onEntryLinkClick: (entry: IndexEntry, e: React.MouseEvent<HTMLAnchorElement>) => void;
    typeName: (type: IndexType) => string;
    /** 某一行后面紧跟的额外行（书目分组：作品行后面接它的版本行） */
    renderAfter?: (entry: IndexEntry) => React.ReactNode;
    /** 题名旁小字的补充（如「8 个版本」） */
    extraMeasure?: (entry: IndexEntry) => string;
    /** 不要表头（同一页里第二张表接在第一张后面时用） */
    hideHead?: boolean;
}

/** 把 query 在文本里标黄（大小写不敏感，多次出现都标）；查询里有空格时，每个词各标各的 */
export function Highlighted({ text, query }: { text: string; query?: string }) {
    const terms = Array.from(new Set((query ?? '').trim().toLowerCase().split(/\s+/).filter(Boolean)));
    if (!terms.length || !text) return <>{text}</>;
    const re = new RegExp(terms.sort((a, b) => b.length - a.length).map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'gi');
    const out: React.ReactNode[] = [];
    let i = 0;
    let k = 0;
    for (const m of text.matchAll(re)) {
        const j = m.index ?? 0;
        if (j > i) out.push(text.slice(i, j));
        out.push(<mark key={k++} className="bim-sr-hl">{m[0]}</mark>);
        i = j + m[0].length;
    }
    if (i < text.length) out.push(text.slice(i));
    return <>{out}</>;
}

/**
 * 结果表格（v4 设计稿「搜索页 v2」）：题名｜类型｜责任者｜年代｜部类｜资源。
 * 真 <table>；题名是真 <a href>。窄屏（CSS）退成两行：题名＋一行「责任者 · 年代 · 部类」，不横向溢出。
 * 数据里没有的列显示「—」，不编造。
 */
export const SearchResultsTable: React.FC<SearchResultsTableProps> = ({ entries, query, onEntryLinkClick, typeName, renderAfter, extraMeasure, hideHead }) => {
    const t = useT();
    const v = t.searchV4;
    const { convert } = useConvert();
    const buildUrl = useBidUrl();

    return (
        <div className="bim-sr-tablewrap">
            <table className="bim-sr-table">
                <colgroup>
                    <col style={{ width: '34%' }} /><col style={{ width: '8%' }} /><col style={{ width: '19%' }} />
                    <col style={{ width: '13%' }} /><col style={{ width: '12%' }} /><col style={{ width: '14%' }} />
                </colgroup>
                {!hideHead && <thead>
                    <tr>
                        <th scope="col">{convert(v.colTitle)}</th>
                        <th scope="col">{convert(v.colType)}</th>
                        <th scope="col">{convert(v.colAuthor)}</th>
                        <th scope="col">{convert(v.colEra)}</th>
                        <th scope="col">{convert(v.colClass)}</th>
                        <th scope="col" style={{ textAlign: 'right' }}>{convert(v.colResource)}</th>
                    </tr>
                </thead>}
                <tbody>
                    {entries.map(e => {
                        const title = convert(e.title || e.primary_name || e.id);
                        const measure0 = e.measure_info ? convert(e.measure_info) : (e.juan_count ? `${e.juan_count}${t.unit.juan}` : '');
                        const measure = [measure0, extraMeasure?.(e) ?? ''].filter(Boolean).join(' · ');
                        const who = e.type === 'entity'
                            ? [e.birth_year != null || e.death_year != null ? `${e.birth_year ?? '？'}—${e.death_year ?? '？'}` : ''].filter(Boolean).join('')
                            : (e.author ? `${convert(e.author)}${e.role && e.role !== 'author' ? ` ${convert(e.role)}` : ''}` : '');
                        const era = e.type === 'book' ? (e.era ?? e.dynasty) : e.dynasty;
                        const eraText = era ? convert(era) : '';
                        const cls = e.classification ? convert(e.classification) : '';
                        const tags: { label: string; cls: string }[] = [];
                        if (e.has_image) tags.push({ label: v.tagImage, cls: 'bim-sr-tag--img' });
                        if (e.has_site_text) tags.push({ label: v.tagReadable, cls: '' });
                        else if (e.has_ext_text) tags.push({ label: v.tagExtText, cls: '' });
                        // 老索引（还没有 has_site_text／has_ext_text 字段）：回落成原来的「文本」
                        else if (e.has_site_text === undefined && e.has_ext_text === undefined && (e.has_text || e.has_collated)) tags.push({ label: v.tagText, cls: '' });
                        if (e.loss_status === 'lost') tags.push({ label: v.tagLost, cls: 'bim-sr-tag--lost' });
                        // 版本信息：书（Book）在题名下带「版本 · 刊刻年代」，不用点进去就能分辨不同的本子；
                        // 年代列的含义随类型变：作品＝成书（撰人朝代），书＝刊刻
                        const edition = e.type === 'book' && e.edition ? convert(e.edition) : '';
                        const eraKind = e.type === 'book' ? v.eraBook : e.type === 'work' ? v.eraWork : '';
                        const sub = [who, eraText && eraKind ? `${eraKind}${eraText}` : eraText, cls].filter(Boolean).join(' · ');
                        return (
                            <React.Fragment key={e.id}>
                            <tr className={renderAfter ? 'bim-sr-head' : undefined}>
                                <td className="bim-sr-c-title">
                                    {/* 链接与卷数各占 flex 一格：不是「正文里夹一个链接」，否则 axe 要求链接与周围字有 3:1 的反差或下划线 */}
                                    <div className="bim-sr-tl">
                                        <a href={buildUrl(e.id)} onClick={ev => onEntryLinkClick(e, ev)}>
                                            <Highlighted text={title} query={query ? convert(query) : undefined} />
                                        </a>
                                        {measure && <span className="bim-sr-measure">{measure}</span>}
                                    </div>
                                    {edition && <span className="bim-sr-edition">{edition}</span>}
                                    {sub && <span className="bim-sr-sub">{sub}</span>}
                                </td>
                                <td className="bim-sr-c-type"><TypeMark type={e.type} size={6} /> {typeName(e.type)}</td>
                                <td className="bim-sr-c-who">{who || '—'}</td>
                                <td className="bim-sr-c-era">{eraText ? <>{eraKind && <small className="bim-sr-era-kind">{eraKind}</small>}{eraText}</> : '—'}</td>
                                <td className="bim-sr-c-cls">{cls || '—'}</td>
                                <td className="bim-sr-c-res">
                                    {tags.map(g => <span key={g.label} className={`bim-sr-tag ${g.cls}`}>{convert(g.label)}</span>)}
                                </td>
                            </tr>
                            {renderAfter?.(e)}
                            </React.Fragment>
                        );
                    })}
                </tbody>
            </table>
        </div>
    );
};
