/**
 * 子入口 `book-index-ui/core`：无 React 的数据层：ID、存储、数据格式读取与适配、文本模型、版式计算、详情数据派生。服务端、脚本、边缘函数也可用。
 * 与根入口导出同名同义；新代码请从子入口 import，页面只带自己用到的模块。
 */
export type {
    ResourceType,
    CoverageInfo,
    ResourceEntry,
    ResourceVolume,
    IndexType,
    IndexStatus,
    IndexEntry,
    PageResult,
    GroupedSearchResult,
    LoadOptions,
    DownloadStatus,
    DownloadProgress,
    IndexSource,
    SyncConfig,
    DescriptionInfo,
    AuthorInfo,
    WorkClassification,
    TodoItem,
    ReviewInfo,
    PublicationInfo,
    LocationInfo,
    JuanCount,
    PageCount,
    BaseDetailData,
    BookDetailData,
    CollectionDetailData,
    WorkDetailData,
    EntitySubtype,
    AltName,
    AltNameType,
    EntityWorkRef,
    ExternalIds,
    IndexDetailData,
    RelatedEntity,
    RelationData,
    EntityOption,
    CreateEntityParams,
    SourceItem,
    AdditionalWork,
    IndexedByEntry,
    EmendatedByEntry,
    DatingInfo,
    VolumeBookMapping,
    VolumeBookEntry,
    VolumeDetail,
    VolumeSection,
    VolumeBookStats,
    CollatedSection,
    CollatedJuan,
    CollatedEditionIndex,
    ResourceCatalog,
    ResourceImportStatus,
    ResourceImportType,
    ResourceProgressItem,
    ResourceProgress,
    RecommendedEntry,
    RecommendedGroup,
    RecommendedData,
    BookLineage,
    LineageDerivation,
    LineageSibling,
    LineageRelation,
    LineageSiblingRelation,
    LineageConfidence,
    LineageStatus,
    LineageCategory,
    LineageRefType,
    VersionGraph,
    VersionGraphGroup,
    VersionGraphHypotheticalNode,
    CatalogNode,
    CatalogWorkCard,
} from './types';
export {
    base36Encode,
    base36Decode,
    encodeId,
    decodeId,
    smartDecode,
    base58Decode,
    parseId,
    buildId,
    decodeIdString,
    extractType,
    extractStatus,
} from './id';
export type { IdComponents } from './id';
export type { IndexStorage, MentionsIndex, MentionBook, MentionChapter, MentionsBookChapters, MentionItem } from './storage/types';
export { GithubStorage } from './storage/github-storage';
export type { GithubStorageConfig } from './storage/github-storage';
export { LocalStorage } from './storage/local-storage';
export type { LocalStorageConfig } from './storage/local-storage';
export { BundleStorage } from './storage/bundle-storage';
export type { BundleStorageConfig } from './storage/bundle-storage';
export { buildPromotionMap } from './storage/promotions';
export type { PromotionRecord, PromotionsFile } from './storage/promotions';
export type { FileSystem } from './core/filesystem';
export { BookIndexManager } from './core/manager';
export { BookIndexStorage, cleanName, shardOf } from './core/storage';
export type { IndexFile, IndexFileEntry } from './core/storage';
export { IdGenerator } from './core/id-generator';
export { extractIdFromUrl, validateResource } from './core/schema';
export { BidLink } from './core/bid-link';
export { BookIndexError, StorageError, IdGenerationError, ConfigError, MigrationError } from './core/exceptions';
export { normalizeCatalog } from './core/normalize-catalog';
export { SNIPPET_MARK_START, SNIPPET_MARK_END, splitHighlightSnippet } from './core/highlight';
export type { HighlightSegment } from './core/highlight';
export {
    EMPTY_FILTERS, DYNASTY_GROUPS, CLASSIFICATIONS, LOSS_OPTIONS, FILTER_SUPPORT,
    countActiveFilters, hasActiveFilters, hasSearchOptions, sortFor, SORTABLE_TYPES, typeSupportsFilters, buildMeiliFilter,
    filtersToParams, filtersFromParams, sameFilters,
} from './core/search-filters';
export type { SearchFilters, SearchSort, LossStatusKey } from './core/search-filters';
export { createTextApi } from './core/text-api';
export { loadReaderChapter, loadReaderFiles, loadFigUrls, volumeFromChar, readerVersions, readerManifest } from './core/reader-data';
export type { ReaderChapterData, ReaderChapterFiles, ReaderLoadOptions } from './core/reader-data';
export { adaptGaps, gapNoteOf } from './core/gaps';
export type { ReaderGap } from './core/gaps';
export type { TextApi } from './core/text-api';
export {
    isTextKey, isChapterSegment, matchChapterAcrossVersions, pickTextVersion, textVersionLabel,
} from './core/text-model';
export type { TextKind, ReadingCapability, TextVersion, TextManifest, TextChapter, TextIndex, TextChapterContent } from './core/text-model';
export { adaptPunctJson, iiifVolumeOf } from './core/guji-pages';
export { adaptAnnotationJson, applyFrameBrackets } from './core/annotations';
export type { AnnotationSpan } from './core/annotations';
export type { PunctKind } from './core/guji-pages';
export { headingsFromPunct, sanitizeHeadings, nestHeadings, headingKey, parseHeadingKey } from './core/text-headings';
export type { TextHeading, HeadingNode } from './core/text-headings';
export { textLayoutOf, layoutUnit, collectionGroups } from './core/text-layout';
export type { TextLayout, TextLayoutMode, TextLayoutCollection } from './core/text-layout';
export type { GujiPageInfo, GujiPageChar, GujiFigure, GujiPageTable, GujiTableDef } from './core/guji-pages';
export { buildTables, columnsInOrder } from './core/guji-tables';
export type { GujiTableView, TableCellView } from './core/guji-tables';
export { adaptCharCord, adaptFig, adaptNorm, adaptNormDetailed } from './core/guji-char-cord';
export type { NormAdapted } from './core/guji-char-cord';
export { buildParagraphBlocks, detectGenre } from './core/paragraphize';
export type { ReadingMode, ReadingGenre, ParagraphBlock } from './core/paragraphize';
export { createFeedbackTransport, feedbackTransportOf } from './core/feedback-api';
export type { FeedbackTransport, FeedbackSubmission } from './core/feedback-api';
export {
    deriveEra, deriveYear, deriveEditionType, normalizeEra, eraRank,
    groupRelatedWorks, bucketResources, resourceNote,
    buildVersionTable, buildVersionRow, computeVersionPartition,
    buildCollectionTable, normalizeVolumeIndex, formatVolumeRange,
    measureText, numberToChinese, parseChineseNumber,
    normalizeRole, roleFacets, ROLE_CLASS_ORDER,
    sortYear, deriveYearRange, deriveDating, displayAuthorRole,
} from './core/detail-model';
export type {
    DerivedEra, EraSource, EraInferable, RelatedWorkRef, RelatedGroup,
    ResourceBucket, MirrorGroup, BucketedResources,
    ResolvedVersion, VersionRow, VersionTable, VersionTableOptions,
    VersionPartition, CollectionRow, CollectionTable, Fact,
    RoleClass, RoleFacet,
    YearRange, DerivedDating, DerivationRelation,
} from './core/detail-model';
export {
    mergeVolumeResources, volumeStats, normalizeVolumes, resourceHref,
    getDisplayNameFromUrl, getTypeGroupKey, buildPageUrl, getStartPage,
} from './core/resources';
export type { VolumeStats } from './core/resources';
export {
    parseGujiTable, splitFullTextTables, splitTableRow, hasGujiTableNotation, GUJI_TABLE_NOTATION,
} from './core/guji-table';
export type { GujiTable as GujiTableData, GujiTableRow, GujiTableCell, FullTextSegment } from './core/guji-table';
export {
    parseGujiInline, gujiInlineToPlain, hasGujiMarkdownV02, GUJI_MARKDOWN_FIELD,
} from './core/guji-inline';
export type { GujiInlineNode } from './core/guji-inline';
export { loadRecentIds, saveRecentId, removeRecentId, clearAllRecentIds, resolveRecentEntry } from './core/recent';
export type { RecentEntry } from './core/recent';
export {
    buildLineageGraph,
    validateLineageGraph,
} from './core/lineage-graph';
export type {
    LineageGraph,
    LineageGraphNode,
    LineageGraphEdge,
} from './core/lineage-graph';
