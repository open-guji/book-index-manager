/**
 * 子入口 `book-index-ui/browse`：浏览：目录、详情页、检索、元数据首页、阅读首页、版本源流、IndexBrowser。
 * 与根入口导出同名同义；新代码请从子入口 import，页面只带自己用到的模块。
 */
export { ResourceList } from './components/ResourceList';
export { IndexBrowser, RECENT_IDS_STORAGE_KEY } from './components/IndexBrowser';
export { SearchInput } from './components/SearchInput';
export type { SearchInputProps } from './components/SearchInput';
export { ModeIndicator } from './components/ModeIndicator';
export { CollectionCatalog } from './components/CollectionCatalog';
export type { CollectionCatalogProps } from './components/CollectionCatalog';
export { SearchResults, SEARCH_VIEW_STORAGE_KEY, resultTabFromParam, resultTabToParam, formatHitCount } from './components/search/SearchResults';
export type { ResultTab } from './components/search/SearchResults';
export { WorkCatalog } from './components/WorkCatalog';
export type { WorkCatalogProps } from './components/WorkCatalog';
export { WorkPage, BookPage, CollectionPage, EntityPage } from './components/detail';
export type { WorkPageProps, BookPageProps, CollectionPageProps, EntityPageProps } from './components/detail';
export {
    PageFrame, TopStrip, Breadcrumb, DetailHeader, IntroGrid, FactList,
    SectionHead, DataTable, TableHead, TableRow, ExpandRow, Quote,
    Chip, ChipWall, MoreButton, FilterChip, TextButton, VolumeChips,
    ResourceGroup, ResourceRow, ResourceLine, VolumeLinks,
    TagRow, TagRows, flattenTitles, rowNo,
    DetailFooter, EmptyNote, ExtLink, Dash,
    GlyphBadge, DETAIL_CSS, PAGE_MAX_WIDTH,
} from './components/detail';
export type { FactItem, LinkContext, RenderLink, TableSpec, CrumbItem } from './components/detail';
export {
    DetailGrid, Sec, MetaLine, TabFilter, CheckFilter, MoreLink, SummaryCard, ReadButton, SideList, CardFoot,
} from './components/detail';
export type { RailNavItem, CardFact } from './components/detail';
export { CardEditContext, useCardEdit } from './components/detail';
export type { CardEditApi, CardEditRef } from './components/detail';
export * from './components/catalog';
export * from './components/read-home';
export * from './components/meta-home';
export { BookDetailLayout } from './components/BookDetailLayout';
export type {
    BookDetailLayoutProps,
    BookDetailTabKey,
    ExtraTab,
    ExtraTabContext,
    SourceLinkContext,
    ReadLinkContext,
} from './components/BookDetailLayout';
export { VersionLineageList } from './components/VersionLineageList';
export type { VersionLineageListProps } from './components/VersionLineageList';
export { VersionLineageGraph } from './components/VersionLineageGraph';
export type { VersionLineageGraphProps } from './components/VersionLineageGraph';
export { VersionLineageView } from './components/VersionLineageView';
export type { VersionLineageViewProps } from './components/VersionLineageView';
