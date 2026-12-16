/**
 * 作品页（史記这类）—— 2026-09 N3a 三栏版。
 *
 * 左栏：宿主的检索框 + 本页导航；中栏：版本表（年代页签 + 只看有影印）、
 * 著录分栏；右栏：提要卡（唯一主按钮「阅读全文」）、收入丛编、相关书目、在线资源。
 * 版本谱系、考证、反馈三个 tab 本阶段不放入口（考证只在提要卡里计数）。
 *
 * 版本数据靠 transport 逐条解析：≤ RESOLVE_ALL 条时一次解析全部、按年代排；
 * 更多时只解析可见行、保持录入序，读者一动筛选/展开再全量解析。
 */
import React, { useState, useEffect, useMemo, useRef } from 'react';
import type {
    WorkDetailData,
    IndexedByEntry,
    ResourceEntry,
    DerivedContentsItem,
} from '../../types';
import type { IndexStorage } from '../../storage/types';
import { useCardEdit } from './cardEdit';
import { useI18n } from '../../i18n';
import { mapLimit, DETAIL_FETCH_CONCURRENCY } from '../../core/map-limit';
import { MarkdownText } from '../common/MarkdownText';
import { bim } from '../../styles/tokens';
import { BidLink, renderInterlinear, type RenderLink } from './primitives';
import {
    DetailGrid, Sec, MetaLine, TabFilter, CheckFilter, CapMore, narrowCapped, SummaryCard, SideList, CardFoot,
    type CardFact, type RailNavItem, type RailLink,
} from './layout';
import {
    buildVersionTable, cardToRow, groupByCollection, relationGroups, GROUP_MIN, bucketResources, measureText, sourceText, sourceHref, workVersionIds, workClassification,
    formatCollectedPosition, formatVolumeIndex,
    type ResolvedVersion, type VersionRow, type VersionGroup,
} from '../../core/detail-model';
import { getDisplayNameFromUrl, resourceHref } from '../../core/resources';
import { displayDynasty, dynastyStart } from '../../core/dynasty-label';
import { AuthorByline, relationLabel, lossStatusLabel, resourceKindLabel } from './shared';

/** 失败后每隔 400ms、1200ms 重试，共 times 次 */
async function retry<T>(fn: () => Promise<T>, times: number): Promise<T> {
    for (let i = 0; ; i++) {
        try { return await fn(); } catch (err) {
            if (i >= times) throw err;
            await new Promise(r => setTimeout(r, 400 * 3 ** i));
        }
    }
}

/** 首屏显示的版本行数 */
const CAP_VERSIONS = 12;
/** 分组模式：一组展开后先显示的行数，「显示更多」每次再加这么多 */
const GROUP_PAGE = 50;
/** 版本数不超过此值时一次解析全部并按年代排序 */
const RESOLVE_ALL = 60;

export interface WorkPageProps {
    data: WorkDetailData;
    transport?: IndexStorage;
    onNavigate?: (id: string) => void;
    renderLink?: RenderLink;
    /** 右栏提要卡里的「阅读全文」主按钮（由 layout 注入，见 ReadButton） */
    readAction?: React.ReactNode;
    /** 左栏顶部（宿主的检索框等） */
    railTop?: React.ReactNode;
    /** 左栏的返回链接 */
    back?: React.ReactNode;
    /** 左栏「更多」：切到丛编目录、extraTabs 等其他页面的入口（由 layout 注入） */
    railLinks?: RailLink[];
    /** @deprecated 2026-09 N3a 起谱系入口暂不放，此 prop 不再渲染 */
    lineageAction?: React.ReactNode;
    /** @deprecated 2026-09 N3a 起整理本/全文入口统一为 readAction，此 prop 不再渲染 */
    collatedSection?: React.ReactNode;
}

type Resolved = ResolvedVersion & { measure_info?: string };

export const WorkPage: React.FC<WorkPageProps> = ({
    data, transport, onNavigate, renderLink, readAction, railTop, back, railLinks,
}) => {
    const { t, convert, messages: m } = useI18n();

    // ── 版本解析 ──
    const versionIds = useMemo(() => workVersionIds({ _books: data._books }), [data._books]);

    const [resolved, setResolved] = useState<Map<string, Resolved>>(new Map());
    const [showAll, setShowAll] = useState(false);
    const [era, setEra] = useState('');
    const [scanOnly, setScanOnly] = useState(false);

    // 千本级（敦煌佛典）：按 Collection 分组折叠，行只用 `_books` 卡片；只对已展开组里显示的行取详情（要同卷／綴合标签）
    const versionTotal = Math.max(versionIds.length, data._edition_count ?? 0);
    const grouped = versionTotal > GROUP_MIN && (versionIds.length > GROUP_MIN || !!data._book_groups?.length);
    const [open, setOpen] = useState<Record<string, number>>({});
    // `_book_groups`（契约 5）：组头（丛编题名、件数、分页数）；行优先取 `_books` 里的卡片，没有就按需读 books/ 分页文件
    const bookGroups = data._book_groups;
    const [pageRows, setPageRows] = useState<Record<string, { rows: VersionRow[]; loaded: number }>>({});
    const pageLoading = useRef(new Set<string>());
    const groups = useMemo(() => {
        if (!grouped) return [];
        const titles: Record<string, string> = {};
        for (const bg of bookGroups ?? []) if (bg.id && bg.title) titles[bg.id] = bg.title;
        const local = groupByCollection(data._books ?? [], data.version_graph, { titles, noHolderFallback: !!bookGroups });
        if (!bookGroups) return local;
        const byKey = new Map(local.map(g => [g.key, g]));
        return bookGroups.map((bg): VersionGroup => {
            const l = byKey.get(bg.g);
            if (l && l.rows.length >= bg.n) return { ...l, title: l.title || bg.title || '' };
            const pr = pageRows[bg.g];
            const rows = pr?.rows ?? l?.rows ?? [];
            return {
                key: bg.g, title: (bg.g !== '_none' && (bg.title || l?.title)) || '', rows, total: bg.n,
                imageCount: rows.filter(r => r.hasImage).length,
                pagesLeft: Math.max(0, bg.pages - (pr?.loaded ?? 0)),
            };
        });
    }, [grouped, data._books, data.version_graph, bookGroups, pageRows]);
    const shownGroups = useMemo(
        () => (scanOnly ? groups.map(g => ({ ...g, rows: g.rows.filter(r => r.hasImage) })).filter(g => g.rows.length) : groups),
        [groups, scanOnly],
    );

    // 分页组：展开后行数不够就读下一页（200 条一页）
    useEffect(() => {
        if (!grouped || !transport?.getBookGroupPage) return;
        for (const g of groups) {
            const want = open[g.key] ?? 0;
            if (!want || !g.pagesLeft || g.rows.length >= want || pageLoading.current.has(g.key)) continue;
            const n = (pageRows[g.key]?.loaded ?? 0) + 1;
            pageLoading.current.add(g.key);
            transport.getBookGroupPage(data.id, g.key, n)
                .then(cards => {
                    const rows = (cards ?? []).map(c => cardToRow(c, data.version_graph));
                    setPageRows(prev => {
                        const old = prev[g.key];
                        return { ...prev, [g.key]: { rows: [...(old?.rows ?? []), ...rows], loaded: n } };
                    });
                })
                .catch(() => setPageRows(prev => ({ ...prev, [g.key]: { rows: prev[g.key]?.rows ?? [], loaded: n } })))
                .finally(() => pageLoading.current.delete(g.key));
        }
    }, [grouped, groups, open, transport, data.id, data.version_graph, pageRows]);

    const smallSet = versionIds.length <= RESOLVE_ALL;
    const needAll = !grouped && (smallSet || showAll || !!era || scanOnly);
    const idsToResolve = useMemo(
        () => {
            if (grouped) return shownGroups.flatMap(g => (open[g.key] ? g.rows.slice(0, open[g.key]).map(r => r.id) : []));
            return needAll ? versionIds : versionIds.slice(0, CAP_VERSIONS);
        },
        [grouped, shownGroups, open, versionIds, needAll],
    );

    useEffect(() => {
        if (!transport || idsToResolve.length === 0) return;
        const pending = idsToResolve.filter(id => !resolved.has(id));
        if (pending.length === 0) return;

        let cancelled = false;
        mapLimit(pending, DETAIL_FETCH_CONCURRENCY, id =>
            // 取不到多半是数据站一时不通：退避重试两次再认输（认输后显示「未能载入」，不显示裸编号）
            retry(() => transport.getItem(id), 2)
                .then(raw => {
                    const b = (raw ?? {}) as Partial<Resolved>;
                    return [id, {
                        id,
                        title: b.title,
                        edition: b.edition,
                        resources: b.resources,
                        publication_info: b.publication_info,
                        current_location: b.current_location,
                        provenance: b.provenance,
                        lineage: b.lineage,
                        related_books: b.related_books,
                        _related: b._related,
                        dating: b.dating,
                        measure_info: b.measure_info,
                        summary: firstSentence((raw as { description?: { text?: string } } | null)?.description?.text),
                    }] as const;
                })
                .catch(() => [id, { id }] as const),
        () => cancelled,
        ).then(entries => {
            if (cancelled) return;
            setResolved(prev => {
                const next = new Map(prev);
                for (const [id, v] of entries) next.set(id, v);
                return next;
            });
        });
        return () => { cancelled = true; };
    }, [transport, idsToResolve, resolved]);

    const versions: Resolved[] = useMemo(
        () => (grouped ? [] : versionIds.map(id => resolved.get(id) ?? { id })),
        [grouped, versionIds, resolved],
    );
    const allResolved = versionIds.length > 0 && versionIds.every(id => resolved.has(id));
    /** 还有版本在解析（次级数据未到）：提要卡给晚到的「最早存世」先占一行，免得整卡下推（INT Q3 CLS） */
    const resolving = !!transport && idsToResolve.some(id => !resolved.has(id));

    // 能全量解析时按年代排；否则保持录入序（部分解析时按年代排会随解析跳动）
    const byYear = smallSet || needAll;
    const table = useMemo(
        () => buildVersionTable(versions, data.version_graph, { era, scanOnly, sort: byYear ? 'year' : 'default' }),
        [versions, data.version_graph, era, scanOnly, byYear],
    );
    const visibleRows = showAll ? table.rows : table.rows.slice(0, CAP_VERSIONS);
    const imageCount = grouped ? groups.reduce((n, g) => n + g.imageCount, 0) : table.allRows.filter(r => r.hasImage).length;
    /** 收在代表行下的同版各部：「共 N 種」按版本计，不按部计 */
    const copyCount = table.allRows.reduce((n, r) => n + (r.copies?.length ?? 0), 0);

    // ── 关联 ──
    // `_related`：已按本条视角取词、带对方现行题名（枢纽的题名由 withHubTitles 补；预取的种子里枢纽没有题名，显示为空）
    const related = useMemo(
        () => (data._related || []).map(r => ({ ...r, title: r.title ?? '' })),
        [data._related],
    );
    const collectedIn = related.filter(r => r.relation === 'collected_in');
    /** 「收入」的卷次与次序在源档 related_works 上（`_related` 不带），按对方 id 取 */
    const collectedPos = useMemo(() => {
        const out = new Map<string, string>();
        for (const r of data.related_works || []) {
            if (r.relation !== 'collected_in' || out.has(r.id)) continue;
            const pos = formatCollectedPosition(r.volume_index, r.order, data.subtype, m.workPage.pos);
            if (pos) out.set(r.id, pos);
        }
        return out;
    }, [data.related_works, data.subtype, m.workPage.pos]);
    const contentsTotal = data._contents?.total ?? 0;
    const otherRelated = useMemo(() => {
        const order = ['part_of', 'has_part', 'studied_by', 'studies', 'preceded_by', 'followed_by'];
        const rank = (r?: string) => { const i = order.indexOf(r ?? ''); return i < 0 ? order.length : i; };
        return related
            .filter(r => r.relation !== 'collected_in')
            .map((r, i) => ({ r, i }))
            .sort((a, b) => rank(a.r.relation) - rank(b.r.relation) || a.i - b.i)
            .map(x => x.r);
    }, [related]);

    // ── 资源 ──
    const resources = useMemo(() => {
        const b = bucketResources(data.resources, data.resource_groups);
        return [
            ...b.mirrors.flatMap(g => g.items.map(r => ({ r, kind: convert(g.label) }))),
            ...b.buckets.flatMap(k => k.items.map(r => ({ r, kind: convert(resourceKindLabel(k.key, t)) }))),
        ];
    }, [data.resources, data.resource_groups, convert, t]);

    const indexed = data.indexed_by || [];
    const emendated = data.emendated_by || [];

    // ── 提要卡 ──
    const editing = !!useCardEdit()?.active;
    const facts: CardFact[] = useMemo(() => {
        const out: CardFact[] = [];
        const dynasty = data.authors?.[0]?.dynasty;
        const dynastyRaw = (data as { dynasty?: string }).dynasty ?? dynasty;
        if (dynasty || editing) out.push({ label: t('workPage.fact.written'), value: dynasty ? convert(dynasty) : '', edit: { field: 'dynasty', value: dynastyRaw } });

        const measure = measureText(data, m.unit.juan);
        if (measure || editing) {
            const desc = data.juan_count?.description
                ?? data.measures?.find(x => x?.unit === '卷' && x.note)?.note;
            out.push({
                label: t('workPage.fact.measure'),
                value: measure ? <>{convert(measure)}{desc && desc !== measure
                    ? <span className="bim-d-meta">（{convert(desc)}）</span> : null}</> : '',
                edit: { field: 'measures', value: data.measures },
            });
        }
        if (data.loss_status || editing) out.push({ label: t('workPage.fact.loss'), value: data.loss_status ? convert(lossStatusLabel(data.loss_status, t)) : '', edit: { field: 'loss_status', value: data.loss_status } });
        if (data.authenticity === 'forged') {
            out.push({
                label: t('workPage.fact.authenticity'), value: convert(t('workPage.fact.forged')),
                title: data.authenticity_basis ? convert(data.authenticity_basis) : undefined,
            });
        }

        const dated = table.allRows.filter(r => r.sortYear != null);
        const earliest = dated.length > 0
            ? dated.reduce((a, b) => (a.sortYear! <= b.sortYear! ? a : b))
            : null;
        if (earliest?.era.era) {
            out.push({
                label: t('workPage.fact.earliest'),
                value: convert([earliest.era.era, earliest.era.reign].filter(Boolean).join(' ')),
                title: earliest.era.source === 'edition' ? t('workPage.inferredFromEdition') : undefined,
            });
        } else if (resolving) {
            out.push({
                label: t('workPage.fact.earliest'),
                value: <span className="bim-d-meta" aria-label={t('workPage.loading')}>…</span>,
            });
        }

        if (emendated.length) out.push({ label: t('workPage.fact.emendation'), value: t('workPage.emendationCount', { n: emendated.length }) });

        const aliases = flatten(data.additional_titles);
        if (aliases.length || editing) out.push({ label: t('workPage.fact.alias'), value: aliases.map(convert).join('、'), edit: { field: 'additional_titles', value: data.additional_titles } });
        const appendixWorks = (data.additional_works || []).map(w =>
            convert(w.book_title) + (w.n_juan != null ? ` ${w.n_juan}${m.unit.juan}` : ''));
        if (appendixWorks.length) out.push({ label: t('workPage.fact.appendix'), value: appendixWorks.join('、') });
        return out;
    }, [data, convert, t, m, resolving, table.allRows, emendated.length, editing]);

    const editions = data._edition_count ?? versionIds.length;
    const stats = [
        { value: editions, label: t('workPage.stat.editions') },
        // 有影印数要版本全部解析完才准，先不出，免得数字跳动
        { value: allResolved ? imageCount : 0, label: t('workPage.stat.hasImage') },
        { value: indexed.length, label: t('workPage.stat.catalogs') },
    ];

    const cls = workClassification(data);
    const clsItems = cls
        ? [cls.l1, cls.l2, cls.l3, cls.l4].filter(Boolean).map(s => convert(s!))
        : [];
    const subtypeLabel = data.subtype
        ? (m.workSubtype as Record<string, string>)[data.subtype] ?? convert(data.subtype)
        : '';

    const card = (
        <SummaryCard
            title={convert(data.title)}
            titleEdit={{ field: 'title', value: data.title }}
            bylineEdit={{ field: 'authors', value: data.authors }}
            descriptionEdit={{ field: 'description', value: data.description?.text }}
            byline={<AuthorByline authors={data.authors} onNavigate={onNavigate} renderLink={renderLink} />}
            meta={
                <MetaLine
                    items={[
                        ...clsItems,
                        cls?.source ? t('workPage.classifiedBy', { source: convert(cls.source.split('/')[0]) }) : '',
                        subtypeLabel,
                    ]}
                />
            }
            description={data.description?.text ? (
                <>
                    <MarkdownText text={data.description.text} style={{ fontSize: 15, lineHeight: 1.85 }} />
                    {data.description.sources?.length ? (
                        <div className="bim-d-meta bim-d-ui" style={{ marginTop: 6, fontSize: 12 }}>
                            {data.description.sources
                                .map(s => ({ text: convert(sourceText(s)), href: sourceHref(s) }))
                                .filter(x => x.text)
                                .map((x, i) => (
                                    <React.Fragment key={i}>
                                        {i > 0 ? ' · ' : null}
                                        {x.href ? <a href={x.href} target="_blank" rel="noopener noreferrer">{x.text}</a> : x.text}
                                    </React.Fragment>
                                ))}
                        </div>
                    ) : null}
                </>
            ) : undefined}
            stats={stats}
            facts={facts}
            readAction={readAction}
            foot={<CardFoot revision={data.revision} revisedAt={data.revised_at} review={data.review} todo={data.todo} />}
        >
            {data.appendix?.map((entry, i) => (
                <details key={i} style={{ marginTop: 12 }}>
                    <summary className="bim-d-ui" style={{ cursor: 'pointer', fontSize: 13, minHeight: 32 }}>
                        {convert(entry.title)}
                    </summary>
                    <MarkdownText text={entry.text} plainStrong style={{ marginTop: 8, fontSize: 14, lineHeight: 1.9 }} />
                </details>
            ))}
        </SummaryCard>
    );

    // ── 中栏 ──
    const eraTabs = table.eras.length >= 2
        ? [{ key: '', label: t('catalog.all') }, ...table.eras.map(e => ({ key: e, label: `${e} ${table.allRows.filter(r => r.era.era === e).length}` }))]
        : [];

    const nav: RailNavItem[] = [];
    if (versionTotal) nav.push({ id: 'versions', label: t('workPage.sec.versions'), count: versionTotal });
    if (indexed.length) nav.push({ id: 'catalogs', label: t('workPage.sec.catalogs'), count: indexed.length });
    if (contentsTotal) nav.push({ id: 'contents', label: t('workPage.sec.contents'), count: contentsTotal });
    if (collectedIn.length) nav.push({ id: 'collected', label: t('workPage.sec.collected'), count: collectedIn.length });
    if (otherRelated.length) nav.push({ id: 'related', label: t('workPage.sec.related'), count: otherRelated.length });
    if (resources.length) nav.push({ id: 'resources', label: t('workPage.sec.resources'), count: resources.length });

    const isEmpty = versionTotal === 0 && indexed.length === 0 && !contentsTotal;

    const main = (
        <>
            {versionTotal > 0 && (
                <Sec
                    id="versions"
                    title={t('workPage.sec.versions')}
                    meta={<MetaLine items={[
                        t('workPage.versionsTotal', { n: versionTotal - copyCount }),
                        allResolved && imageCount ? t('workPage.versionsWithImage', { n: imageCount }) : '',
                        table.rows.length !== table.allRows.length ? t('workPage.versionsCurrent', { n: table.rows.length }) : '',
                    ]} />}
                >
                    <div className="bim-d-filters bim-d-ui" data-pending={resolving && eraTabs.length === 0 && versionIds.length > 1 ? '' : undefined}>
                        {!grouped && eraTabs.length > 0 && (
                            <TabFilter
                                items={eraTabs}
                                value={era}
                                onChange={k => { setEra(k); setShowAll(false); }}
                            />
                        )}
                        <span className="bim-d-spacer" />
                        <CheckFilter
                            label={t('workPage.scanOnly')}
                            checked={scanOnly}
                            onChange={v => { setScanOnly(v); setShowAll(false); }}
                        />
                        <span className="bim-d-meta">{byYear ? t('workPage.sortByYear') : t('workPage.sortByCatalog')}</span>
                    </div>
                    {grouped ? (
                        <div className="bim-d-groups">
                            <div className="bim-d-ui" style={{ display: 'flex', justifyContent: 'flex-end', margin: '4px 0' }}>
                                <button
                                    type="button"
                                    className="bim-d-more bim-d-ui"
                                    onClick={() => setOpen(Object.keys(open).length ? {} : Object.fromEntries(shownGroups.slice(0, 20).map(g => [g.key, GROUP_PAGE])))}
                                >
                                    {Object.keys(open).length ? t('workPage.groupCollapseAll') : t('workPage.groupExpandAll')}
                                </button>
                            </div>
                            {shownGroups.map(g => {
                                const shown = open[g.key] ?? 0;
                                const rows = g.rows.slice(0, shown);
                                return (
                                    <details key={g.key} open={shown > 0}
                                        onToggle={e => {
                                            const isOpen = (e.currentTarget as HTMLDetailsElement).open;
                                            setOpen(prev => {
                                                if (isOpen === (prev[g.key] > 0)) return prev;
                                                const next = { ...prev };
                                                if (isOpen) next[g.key] = GROUP_PAGE; else delete next[g.key];
                                                return next;
                                            });
                                        }}
                                        style={{ borderTop: `1px solid ${bim('border')}` }}>
                                        <summary className="bim-d-ui" style={{ cursor: 'pointer', minHeight: 40, display: 'flex', alignItems: 'center', gap: 12, padding: '6px 4px' }}>
                                            <span style={{ flex: 1 }}>{convert(g.title || t('workPage.groupUngrouped'))}</span>
                                            <span className="bim-d-meta">{t('workPage.groupCount', { n: g.total })}</span>
                                            {g.imageCount > 0 && <span className="bim-d-flag">{t('workPage.groupImage', { n: g.imageCount })}</span>}
                                        </summary>
                                        {shown > 0 && (
                                            <table className="bim-d-zt bim-d-zt-ver">
                                                <tbody>
                                                    {rows.map(row => {
                                                        const r = resolved.get(row.id);
                                                        return (
                                                            <VersionRowView
                                                                key={row.id}
                                                                row={row}
                                                                measure={r?.measure_info}
                                                                relations={row.relations ?? (r ? relationGroups(r) : undefined)}
                                                                loaded
                                                                onNavigate={onNavigate}
                                                                renderLink={renderLink}
                                                            />
                                                        );
                                                    })}
                                                </tbody>
                                            </table>
                                        )}
                                        {shown > 0 && g.total > shown && (
                                            <button type="button" className="bim-d-more bim-d-ui"
                                                onClick={() => setOpen(prev => ({ ...prev, [g.key]: shown + GROUP_PAGE }))}>
                                                {t('workPage.groupMore', { n: g.total - shown })}
                                            </button>
                                        )}
                                    </details>
                                );
                            })}
                        </div>
                    ) : (<>
                    <table className="bim-d-zt bim-d-zt-ver" data-ncap={!showAll && narrowCapped(table.rows.length) ? '' : undefined}>
                        <thead className="bim-d-ui">
                            <tr>
                                <th>{t('workPage.col.edition')}</th>
                                <th>{t('workPage.col.era')}</th>
                                <th>{t('workPage.col.holder')}</th>
                                <th><span style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>{t('workPage.col.image')}</span></th>
                            </tr>
                        </thead>
                        <tbody>
                            {visibleRows.map(row => (
                                <VersionRowView
                                    // 解析前后换 key：解析到达时按年代/影印重排，同一节点换位置会被记成布局位移；
                                    // 换 key 让重排后的行是新节点（新节点不计位移），表格总高度本身已固定（CLS）
                                    key={`${row.id}:${resolved.has(row.id) ? 'r' : 'p'}`}
                                    row={row}
                                    measure={resolved.get(row.id)?.measure_info}
                                    relations={row.relations}
                                    loaded={resolved.has(row.id)}
                                    onNavigate={onNavigate}
                                    renderLink={renderLink}
                                />
                            ))}
                        </tbody>
                    </table>
                    {visibleRows.length === 0 && (
                        <p className="bim-d-meta bim-d-ui" style={{ margin: '12px 12px 0' }}>
                            {era || scanOnly ? t('workPage.noVersionsFiltered') : t('workPage.noVersions')}
                        </p>
                    )}
                    {!showAll && (
                        <CapMore total={table.rows.length} shown={visibleRows.length} unit={t('workPage.moreUnit')} onClick={() => setShowAll(true)} />
                    )}
                    </>)}
                    {table.hasInferredEra && (
                        <p className="bim-d-meta bim-d-ui" style={{ margin: '8px 0 0', fontSize: 12 }}>
                            {t('workPage.inferredEraNote')}
                        </p>
                    )}
                </Sec>
            )}

            {indexed.length > 0 && (
                <CatalogSection items={indexed} transport={transport} onNavigate={onNavigate} renderLink={renderLink} />
            )}

            {contentsTotal > 0 && data._contents && (
                <ContentsSection workId={data.id} info={data._contents} transport={transport} onNavigate={onNavigate} renderLink={renderLink} />
            )}

            {/*
              * 什么都没有的作品：生产仓 9 万余部里有数百部既无版本、也无著录——
              * 中栏只剩空白，读者不知道是没数据还是页面坏了。给一句说明。
              */}
            {isEmpty && (
                <Sec title={t('workPage.sec.versions')}>
                    <p className="bim-d-meta bim-d-ui" style={{ margin: 0 }}>
                        {t('workPage.empty')}
                    </p>
                </Sec>
            )}
        </>
    );

    // ── 旁栏 ──
    const link = (id: string, label: string) => (
        <BidLink id={id} label={convert(label)} onNavigate={onNavigate} renderLink={renderLink} dense />
    );
    /** 相关书目按关系归类的计数，多的在前，至多四类：「研究 52 · 前承 3 …」 */
    const relationSummary = useMemo(() => {
        const n = new Map<string, number>();
        for (const r of otherRelated) {
            const k = relationLabel(r.relation, t);
            n.set(k, (n.get(k) ?? 0) + 1);
        }
        return n.size > 1
            ? [...n.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, c]) => `${convert(k)} ${c}`).join(' · ')
            : undefined;
    }, [otherRelated, convert, t]);
    const side = (
        <>
            <SideList
                id="collected"
                title={t('workPage.sec.collected')}
                items={collectedIn.map(r => link(r.id, r.title))}
                metas={collectedIn.map(r => collectedPos.get(r.id) ?? '')}
            />
            <SideList
                id="related"
                title={t('workPage.sec.related')}
                meta={t('workPage.relatedCount', { n: otherRelated.length })}
                sub={relationSummary}
                items={otherRelated.map(r => (
                    <>
                        {link(r.id, r.title)}
                        <span className="bim-d-meta" title={r.note ? convert(r.note) : undefined}>
                            {convert(relationLabel(r.relation, t))}
                        </span>
                    </>
                ))}
            />
            <SideList
                id="resources"
                title={t('workPage.sec.resources')}
                cap={6}
                items={resources.map(({ r, kind }) => {
                    const name = convert((r.url ? getDisplayNameFromUrl(r.url) : undefined) || r.name);
                    const href = resourceHref(r);
                    return (
                        <>
                            {href
                                ? <a href={href} target="_blank" rel="noopener noreferrer">{name} <span aria-hidden="true">↗</span></a>
                                : <span>{name}</span>}
                            {kind && <span className="bim-d-meta bim-d-kind">{kind}</span>}
                        </>
                    );
                })}
            />
        </>
    );

    return <DetailGrid railTop={railTop} back={back} nav={nav} railLinks={railLinks} main={main} card={card} side={side} />;
};

// ══════════════════════════════════════════════════════════════

function flatten(items?: (string | { book_title: string })[]): string[] {
    return (items || [])
        .map(x => (typeof x === 'string' ? x : x?.book_title))
        .filter((x): x is string => !!x);
}

function resourceName(it: ResourceEntry, convert: (s: string) => string): string {
    return convert((it.url ? getDisplayNameFromUrl(it.url) : undefined) || it.name);
}

/**
 * 代表行的一句介绍：取描述首段的句子；首句以《書名》起首、多半只是复述书名版本时跳过它。
 * 去 Markdown 粗体；过长截断（界面再按两行截）。
 */
function firstSentence(text?: string): string | undefined {
    if (!text) return undefined;
    const para = text.replace(/\*\*/g, '').split(/\n/)[0].trim();
    const sentences = para.match(/[^。]+。?/g) ?? [];
    const pick = sentences.length > 1 && sentences[0]?.startsWith('《') ? sentences[1] : sentences[0];
    const s = (pick ?? '').trim();
    return s ? (s.length > 120 ? `${s.slice(0, 120)}…` : s) : undefined;
}

/**
 * 同版组代表行下的「同版另藏」：按藏所归并，每部一条简链，链名用索书号（无则用 id）。
 * 每部仍是独立 Book，点进去是那一部自己的页面。
 */
function SameEditionCopies({ copies, onNavigate, renderLink }: {
    copies: VersionRow[];
    onNavigate?: (id: string) => void;
    renderLink?: RenderLink;
}) {
    const { t, convert } = useI18n();
    const byPlace = new Map<string, VersionRow[]>();
    for (const c of copies) {
        const place = c.locationName || (c.holders[0] ? resourceName(c.holders[0], convert) : '') || '';
        const list = byPlace.get(place) ?? [];
        list.push(c);
        byPlace.set(place, list);
    }
    return (
        <span className="bim-d-zt-copies">
            {t('workPage.sameEditionCopies', { n: copies.length })}
            {[...byPlace].map(([place, list], gi) => (
                <React.Fragment key={place || gi}>
                    {gi > 0 ? '；' : ''}
                    {place ? `${convert(place)} ` : ''}
                    {list.map((c, i) => (
                        <React.Fragment key={c.id}>
                            {i > 0 ? ' · ' : ''}
                            <BidLink id={c.id} label={c.callNumber || c.id} onNavigate={onNavigate} renderLink={renderLink} dense />
                        </React.Fragment>
                    ))}
                </React.Fragment>
            ))}
        </span>
    );
}

/** 版本表一行：版本名（下附卷帙小字）｜年代｜馆藏｜「有影印」色块 */
function VersionRowView({ row, measure, relations, loaded, onNavigate, renderLink }: {
    row: VersionRow;
    measure?: string;
    /** 同卷／綴合等版本关系（详情解析后才有） */
    relations?: VersionRow['relations'];
    loaded: boolean;
    onNavigate?: (id: string) => void;
    renderLink?: RenderLink;
}) {
    const { t, convert } = useI18n();
    const eraLabel = [row.era.era, row.era.reign].filter(Boolean).join(' ');
    const inferred = row.era.source === 'edition';
    const holder = row.holders[0];
    const copies = row.copies ?? [];
    // 同版组的代表行：馆藏写藏所（不写资源站名），有索书号时附在下面，和下列各部同一口径
    const holderName = copies.length && row.locationName
        ? convert(row.locationName)
        : holder ? resourceName(holder, convert) : (row.locationName ? convert(row.locationName) : '');
    const image = row.images[0];
    const imageHref = image ? resourceHref(image) : undefined;
    const imageTitle = row.images.map(r => resourceName(r, convert)).join('、');

    return (
        <tr data-loading={loaded ? undefined : ''} className={copies.length ? 'bim-d-zt-group' : undefined}>
            <td className={copies.length ? 'bim-d-zt-main bim-d-zt-rep' : 'bim-d-zt-main'} title={copies.length ? t('workPage.sameEditionHint') : undefined}>
                <BidLink
                    id={row.id}
                    // 书名没解析到时不把裸编号当书名：加载中写「載入中…」，加载失败写「未能載入」，编号放到下面小字
                    label={row.name === row.id ? t(loaded ? 'workPage.versionFailed' : 'workPage.versionLoading') : convert(row.name)}
                    onNavigate={onNavigate}
                    renderLink={renderLink}
                    dense
                />
                {/* 卷帙小字随次级数据晚到；没有也留一个空行，所有版本行等高，加载前后表格高度不变（CLS） */}
                {measure
                    ? <span className="bim-d-meta">{convert(measure)}</span>
                    : row.name === row.id && loaded
                        ? <span className="bim-d-meta">{row.id}</span>
                        : <span className="bim-d-meta" aria-hidden="true">&nbsp;</span>}
                {relations && relations.length > 0 && (
                    <span className="bim-d-meta" style={{ display: 'block', fontSize: 12 }}>
                        {relations.map((r, i) => (
                            <React.Fragment key={r.relation}>
                                {i > 0 ? ' · ' : null}
                                {convert(t('workPage.relationWith', { relation: r.relation, n: r.ids.length }))}
                            </React.Fragment>
                        ))}
                    </span>
                )}
                {copies.length > 0 && row.summary && (
                    <span className="bim-d-zt-summary">{convert(row.summary)}</span>
                )}
                {copies.length > 0 && (
                    <SameEditionCopies copies={copies} onNavigate={onNavigate} renderLink={renderLink} />
                )}
            </td>
            <td
                className={`bim-d-zt-sub bim-d-zt-nowrap${eraLabel ? '' : ' bim-d-zt-blank'}`}
                title={inferred ? t('workPage.inferredFromEdition') : undefined}
            >
                {eraLabel ? convert(eraLabel) : (loaded ? <span className="bim-d-zt-empty">—</span> : null)}
            </td>
            <td className={`bim-d-zt-sub${holderName ? '' : ' bim-d-zt-blank'}`}>
                {/* 馆藏只写名称不做外链：一行里只留版本名与「有影印」两个点击目标 */}
                {holderName || (loaded ? <span className="bim-d-zt-empty">—</span> : null)}
                {copies.length > 0 && row.callNumber && <span className="bim-d-meta" style={{ display: 'block', fontSize: 12 }}>{row.callNumber}</span>}
                {row.holders.length > 1 && <span className="bim-d-meta"> +{row.holders.length - 1}</span>}
            </td>
            <td className={row.hasImage ? undefined : 'bim-d-zt-blank'} style={{ textAlign: 'right' }}>
                {row.hasImage && (imageHref
                    ? <a className="bim-d-flag" href={imageHref} target="_blank" rel="noopener noreferrer" title={imageTitle}>{t('workPage.hasImage')}</a>
                    : <span className="bim-d-flag" title={imageTitle}>{t('workPage.hasImage')}</span>)}
            </td>
        </tr>
    );
}

/** 著录分栏：左列书目名，右列选中那家的著录原文（宋体） */
function CatalogSection({ items: allEntries, transport, onNavigate, renderLink }: {
    items: IndexedByEntry[];
    transport?: IndexStorage;
    onNavigate?: (id: string) => void;
    renderLink?: RenderLink;
}) {
    const { t, convert } = useI18n();
    // 同一书目（source＋source_bid）在总目里可能多处著录（丛书子目＋部类、多版本分条、并条带入），
    // 一家只占一个标签，各条著录在标签内依次列出；「N 家」按去重后的书目计。
    const { items: unsorted, groups: unsortedGroups } = useMemo(() => {
        const order: IndexedByEntry[] = [];
        const map = new Map<string, IndexedByEntry[]>();
        for (const x of allEntries) {
            const k = `${x.source}\u0000${x.source_bid ?? ''}`;
            const g = map.get(k);
            if (g) g.push(x); else { map.set(k, [x]); order.push(x); }
        }
        return { items: order, groups: order.map(x => map.get(`${x.source}\u0000${x.source_bid ?? ''}`)!) };
    }, [allEntries]);

    // 时间轴节点上的朝代：取该书目（志书）作者的朝代。数据里著录条目本身没有朝代字段，
    // 查不到（无 source_bid、条目缺作者）就不标，不猜。
    const [dyn, setDyn] = useState<Map<string, string>>(new Map());
    useEffect(() => {
        if (!transport) return;
        const ids = [...new Set(unsorted.map(x => x.source_bid).filter((x): x is string => !!x))];
        if (ids.length === 0) return;
        let cancelled = false;
        Promise.all(ids.map(id => retry(() => transport.getItem(id), 2)
            .then(raw => [id, (raw as { authors?: { dynasty?: string }[] } | null)?.authors?.[0]?.dynasty ?? ''] as const)
            .catch(() => [id, ''] as const),
        )).then(entries => {
            if (!cancelled) setDyn(new Map(entries.filter(([, d]) => d)));
        });
        return () => { cancelled = true; };
    }, [transport, unsorted]);

    // 按志书朝代先后排（原数据是录入序，读者看着像乱序）；朝代未知或查不到的排在最后，同朝保持原序。
    // 朝代是异步取到的，选中项按键记而不按序号记，重排时不会跳到别家。
    const order = useMemo(() => {
        const start = (i: number) => {
            const d = dyn.get(unsorted[i].source_bid ?? '');
            return d ? dynastyStart(d) : undefined;
        };
        return unsorted.map((_, i) => i).sort((a, b) => {
            const sa = start(a), sb = start(b);
            if (sa === undefined || sb === undefined) return sa === sb ? a - b : sa === undefined ? 1 : -1;
            return sa - sb || a - b;
        });
    }, [unsorted, dyn]);
    const items = useMemo(() => order.map(i => unsorted[i]), [order, unsorted]);
    const groups = useMemo(() => order.map(i => unsortedGroups[i]), [order, unsortedGroups]);
    const [selKey, setSelKey] = useState<string | null>(null);
    const keyOf = (x: IndexedByEntry) => `${x.source}\u0000${x.source_bid ?? ''}`;
    const found = selKey === null ? -1 : items.findIndex(x => keyOf(x) === selKey);
    const cur = found >= 0 ? found : 0;
    const setSel = (i: number) => setSelKey(keyOf(items[i]));
    const e = items[cur];

    return (
        <Sec id="catalogs" title={t('workPage.sec.catalogs')} meta={<MetaLine items={[t('workPage.catalog.meta', { n: items.length }), t('workPage.sortByCatalog')]} />}>
            <div className="bim-d-lu">
                <ul className="bim-d-tl2 bim-d-ui" role="tablist" aria-label={t('workPage.catalog.tablist')}>
                    {items.map((x, i) => (
                        <li key={i} role="presentation">
                            <button
                                type="button"
                                role="tab"
                                aria-selected={i === cur}
                                aria-label={convert(x.source)}
                                onClick={() => setSel(i)}
                            >
                                <span className="bim-d-tl2-dyn">{dyn.get(x.source_bid ?? '') ? convert(displayDynasty(dyn.get(x.source_bid ?? '')!)) : '\u00a0'}</span>
                                <i className="bim-d-tl2-dot" aria-hidden="true" />
                                {/* 逐字堆叠而不用 writing-mode：竖排度量依赖字体（缺竖排度量时字会叠在一起），堆叠在任何字体下结果一致 */}
                                <span className="bim-d-tl2-name" aria-hidden="true">
                                    {[...convert(x.source)].slice(0, 9).map((ch, k) => <span key={k}>{ch}</span>)}
                                </span>
                            </button>
                        </li>
                    ))}
                </ul>
                <div className="bim-d-lu-body" role="tabpanel">
                    {groups[cur].map((x, gi) => (
                        <div key={gi} className="bim-d-lu-entry">
                        {x.title_info && <div className="bim-d-lu-title">{convert(x.title_info)}</div>}
                        <MetaLine
                            className="bim-d-ui"
                            style={{ display: 'block', marginTop: 2 }}
                            items={[
                                x.source_bid
                                    ? <BidLink id={x.source_bid} label={convert(x.source)} onNavigate={onNavigate} renderLink={renderLink} dense />
                                    : convert(x.source),
                                x.section ? convert(x.section) : '',
                                x.author_info ? `${t('label.authorInfo')} ${convert(x.author_info)}` : '',
                                x.edition ? `${t('label.edition')} ${convert(x.edition)}` : '',
                                x.page ?? '',
                            ]}
                        />
                        {x.summary && <p className="bim-d-quote">{renderInterlinear(convert(x.summary), undefined, { t })}</p>}
                        {x.comment && (
                            <>
                                <div className="bim-d-quote-label bim-d-ui">{t('section.comment')}</div>
                                <p className="bim-d-quote">{renderInterlinear(convert(x.comment), undefined, { t })}</p>
                            </>
                        )}
                        {x.additional_comment && (
                            <>
                                <div className="bim-d-quote-label bim-d-ui">{t('section.additionalComment')}</div>
                                <p className="bim-d-quote">{renderInterlinear(convert(x.additional_comment), undefined, { t })}</p>
                            </>
                        )}
                        {!x.summary && !x.comment && !x.additional_comment && !x.title_info && (
                            <p className="bim-d-meta bim-d-ui" style={{ marginTop: 12 }}>{t('workPage.catalog.titleOnly')}</p>
                        )}
                        </div>
                    ))}
                    {items.length > 1 && (
                        <div className="bim-d-lu-pager bim-d-ui">
                            {/* 首／末家不渲染空按钮（无文字、无名称，axe name-role-value 不过）：换成占位，保持两端对齐 */}
                            {cur > 0
                                ? (
                                    <button type="button" aria-label={t('workPage.catalog.prev', { name: convert(items[cur - 1].source) })} onClick={() => setSel(cur - 1)}>
                                        <span aria-hidden="true">← {convert(items[cur - 1].source)}</span>
                                    </button>
                                )
                                : <span aria-hidden="true" />}
                            <span className="bim-d-meta">{cur + 1} / {items.length}</span>
                            {cur < items.length - 1
                                ? (
                                    <button type="button" aria-label={t('workPage.catalog.next', { name: convert(items[cur + 1].source) })} onClick={() => setSel(cur + 1)}>
                                        <span aria-hidden="true">{convert(items[cur + 1].source)} →</span>
                                    </button>
                                )
                                : <span aria-hidden="true" />}
                        </div>
                    )}
                </div>
            </div>
        </Sec>
    );
}

/**
 * 总集篇目（build 契约 6 的 `_contents`）：被单篇诗文 collected_in 指向的总集、别集、选本，
 * 按卷次、卷内次序列出所收各篇；每页 200 条，按页向 transport 取 contents/<id>/<n>.json。
 * 卷次只在与上一行不同时写出，读起来就是按卷分组。宿主没有 getWorkContents 时只出总数。
 */
function ContentsSection({ workId, info, transport, onNavigate, renderLink }: {
    workId: string;
    info: { total: number; pages: number };
    transport?: IndexStorage;
    onNavigate?: (id: string) => void;
    renderLink?: RenderLink;
}) {
    const { t, convert } = useI18n();
    const [page, setPage] = useState(1);
    const [rows, setRows] = useState<DerivedContentsItem[] | null>(null);
    const [failed, setFailed] = useState(false);
    const canLoad = !!transport?.getWorkContents;

    useEffect(() => {
        if (!transport?.getWorkContents) return;
        let cancelled = false;
        setRows(null);
        setFailed(false);
        transport.getWorkContents(workId, page)
            .then(d => { if (!cancelled) { if (d) setRows(d); else setFailed(true); } })
            .catch(() => { if (!cancelled) setFailed(true); });
        return () => { cancelled = true; };
    }, [transport, workId, page]);

    const pager = info.pages > 1 ? (
        <div className="bim-d-filters bim-d-ui">
            <button type="button" className="bim-d-tab" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>
                {t('workPage.contents.prev')}
            </button>
            <span className="bim-d-meta">{t('workPage.contents.page', { page, pages: info.pages })}</span>
            <button type="button" className="bim-d-tab" disabled={page >= info.pages} onClick={() => setPage(p => p + 1)}>
                {t('workPage.contents.next')}
            </button>
        </div>
    ) : null;

    return (
        <Sec id="contents" title={t('workPage.sec.contents')} meta={<MetaLine items={[t('workPage.contents.meta', { n: info.total })]} />}>
            {canLoad && pager}
            {canLoad && !rows && !failed && <p className="bim-d-meta bim-d-ui" style={{ margin: 0 }}>{t('workPage.contents.loading')}</p>}
            {canLoad && failed && <p className="bim-d-meta bim-d-ui" style={{ margin: 0 }}>{t('workPage.contents.error')}</p>}
            {rows && rows.length > 0 && (
                <table className="bim-d-zt">
                    <thead className="bim-d-ui">
                        <tr>
                            <th>{t('workPage.contents.vol')}</th>
                            <th>{t('workPage.contents.title')}</th>
                            <th>{t('workPage.contents.author')}</th>
                        </tr>
                    </thead>
                    <tbody>
                        {rows.map((r, i) => {
                            const vol = formatVolumeIndex(r.vol);
                            const prev = i > 0 ? formatVolumeIndex(rows[i - 1].vol) : null;
                            return (
                                <tr key={r.id}>
                                    <td className={`bim-d-zt-sub bim-d-zt-nowrap${vol && vol !== prev ? '' : ' bim-d-zt-blank'}`}>
                                        {vol && vol !== prev ? vol : null}
                                    </td>
                                    <td className="bim-d-zt-main">
                                        <BidLink id={r.id} label={convert(r.title ?? r.id)} onNavigate={onNavigate} renderLink={renderLink} dense />
                                    </td>
                                    <td className={`bim-d-zt-sub bim-d-zt-nowrap${r.au?.length ? '' : ' bim-d-zt-blank'}`}>
                                        {r.au?.length ? convert(r.au.join('、')) : null}
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            )}
            {canLoad && rows && pager}
        </Sec>
    );
}
