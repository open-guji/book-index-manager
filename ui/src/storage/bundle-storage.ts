import type { IndexStorage } from './types';
import type {
    IndexType,
    IndexEntry,
    PageResult,
    LoadOptions,
    GroupedSearchResult,
    ResourceCatalog,
    ResourceProgress,
    RecommendedData,
    VolumeBookMapping,
    DerivedContentsItem,
} from '../types';
import type { IndexCounts, HubMap } from './types';
import { normalizeCatalog } from '../core/normalize-catalog';
import { extractType } from '../id';
import { buildPromotionMap, PROMOTION_SHARD_KEY_LENGTH } from './promotions';
import { isSafeSegment, isTextKey } from '../core/text-model';
import { splitExtraTitles } from '../core/storage';

export interface BundleStorageConfig {
    /** chunk 文件的基础路径，默认 '/data' */
    basePath?: string;
    /** 请求超时（毫秒），默认 10000 */
    timeout?: number;
    /** 枢纽名称表 `_hubs.json` 相对 basePath 的路径（schema-v2，overview#458），默认 '_hubs.json' */
    hubsPath?: string;
    /**
     * 外部已解析好的数据版本（commitId 前 12 位），传入后 ensureVersion() 不再
     * 自己去 fetch `${basePath}/version.json`。
     *
     * cos 模式下 basePath 指向 COS 的 current/ 子目录，而 current/* 的所有文件
     * 都被 CDN 打了 immutable/max-age=31536000 长缓存——包括 version.json 本身。
     * 自己 fetch 只会长期卡在第一次被缓存住的旧版本（实测滞后 9+ 天），且
     * `cache: 'no-cache'` 对 immutable 资源无效，浏览器根本不会发出请求。
     * 版本号的权威来源是 COS 根目录的 latest.json（不缓存），调用方应该在那里
     * 解析好版本号后通过这个字段注入，而不是让 BundleStorage 自己猜。
     */
    version?: string | null;
    /**
     * 条目详情放在哪（overview#371）：
     *   - 'chunks'：旧的 chunks/{prefix}.json 分桶（pack_bundle.py 产物）；
     *   - 'entry'：单文件 entry/{id}.json（网站 bundle-data.mjs Phase 3 起的产物），不再请求 chunks/_manifest.json；
     *   - 缺省 'auto'：先看 chunks/_manifest.json，取不到或为空就改走 entry/。
     */
    detailLayout?: 'auto' | 'chunks' | 'entry';
}

const DEFAULT_BASE_PATH = '/data';
/** entry 单次请求等响应头的上限（毫秒）：超过即弃掉重发 */
const ENTRY_HEADER_TIMEOUT_MS = 2500;
const DEFAULT_TIMEOUT = 10000;

/**
 * Bundle 只读 Storage 实现
 *
 * 从同域预打包的 chunk 文件中读取索引数据。
 * 构建时由 bundle-data 脚本将散落的 JSON 文件打包为少量 chunk。
 *
 * 数据分层（已剥离 L0 — 23 MB 的 index.json 不再生成）：
 * - L1: /data/chunks/{prefix}.json — 按 ID 前缀分桶的详情数据；或 /data/entry/{id}.json 单文件（见 detailLayout）
 * - L2: /data/tiyao/juan-{start}-{end}.json — 整理本提要（按卷组）
 *
 * 搜索由 worker 索引承担（kaiyuanguji-web 内置），BundleStorage.search* /
 * loadEntries / getAllEntries 已废弃，调用即抛错。
 *
 * 写操作（saveItem/deleteItem/generateId）抛出异常。
 */
export class BundleStorage implements IndexStorage {
    private basePath: string;
    private timeout: number;
    private hubsPath: string;
    private hubsLoading: Promise<HubMap | null> | null = null;

    // 缓存
    private chunkCache = new Map<string, Record<string, unknown>>();
    private chunkLoading = new Map<string, Promise<Record<string, unknown>>>();
    private manifest: string[] | null = null;
    private manifestLoading: Promise<string[]> | null = null;
    private detailLayout: 'auto' | 'chunks' | 'entry';
    private entryFileCache = new Map<string, Promise<Record<string, unknown> | null>>();
    private tiyaoCache = new Map<string, Record<string, unknown>>();
    private tiyaoLoading = new Map<string, Promise<Record<string, unknown>>>();
    private metaCache: IndexCounts | null = null;
    private metaLoading: Promise<IndexCounts | null> | null = null;
    /** draft_id → production_id 重定向表（整档，从 /data/promotions.json 加载；只在分片取不到时才用） */
    private promotions: Map<string, string> | null = null;
    private promotionsLoading: Promise<Map<string, string>> | null = null;
    /** 整档加载失败时 `promotions` 是个空表占位；此时它不是权威，后续查询仍要先试分片 */
    private promotionsLoadFailed = false;
    /** 草稿 id 末 2 位 → 该片的 draft→production 表；null＝这一片取不到（旧站点包没有 promotions/ 目录等），退回整档 */
    private promotionShards = new Map<string, Promise<Map<string, string> | null>>();

    /** 数据版本（commitId 前 12 位）。null=已尝试加载但失败；undefined=未加载 */
    private version: string | null | undefined;
    private versionPromise: Promise<string | null> | null = null;
    /** true=版本号由外部注入（config.version），clearCache() 不应清掉它 */
    private versionInjected = false;

    constructor(config: BundleStorageConfig = {}) {
        this.basePath = config.basePath ?? DEFAULT_BASE_PATH;
        this.timeout = config.timeout ?? DEFAULT_TIMEOUT;
        this.hubsPath = config.hubsPath ?? '_hubs.json';
        this.detailLayout = config.detailLayout ?? 'auto';
        // 外部注入版本号时直接采用（见 BundleStorageConfig.version 注释），
        // 跳过自己 fetch version.json 那条会被 CDN 缓存坑的路径。
        if (config.version !== undefined) {
            this.version = config.version ?? null;
            this.versionInjected = true;
        }
    }

    // ─── 内部工具 ───

    /**
     * 强制 revalidate 拉取 /data/version.json，作为所有其他 fetch 的 cache key。
     * 失败/缺失时回退为不拼 version（退化为旧行为）。
     * 若构造时已通过 config.version 注入版本号，直接用它，不再自己 fetch。
     */
    private async ensureVersion(): Promise<string | null> {
        if (this.version !== undefined) return this.version;
        if (this.versionPromise) return this.versionPromise;
        this.versionPromise = (async () => {
            try {
                const res = await fetch(`${this.basePath}/version.json`, {
                    cache: 'no-cache',
                    signal: AbortSignal.timeout(this.timeout),
                });
                if (!res.ok) return null;
                const data = await res.json() as { commitId?: string };
                const commitId = data?.commitId;
                if (!commitId || commitId === 'unknown') return null;
                return commitId.slice(0, 12);
            } catch {
                return null;
            }
        })();
        this.version = await this.versionPromise;
        return this.version;
    }

    /**
     * headerTimeoutMs：只限「响应头（首包）」到达的时间，头到后清除计时，正文下载不受限
     * （原先 AbortSignal.timeout 把正文下载也算进去，慢网大文件会被掐断）。默认 this.timeout。
     */
    private async fetchJson<T>(url: string, headerTimeoutMs: number = this.timeout): Promise<T> {
        const version = await this.ensureVersion();
        const fullUrl = version
            ? `${url}${url.includes('?') ? '&' : '?'}v=${version}`
            : url;
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), headerTimeoutMs);
        let response: Response;
        try {
            // EdgeOne 历史曾给 404 设过 max-age=31536000，浏览器会按一年缓存这条 404；
            // 即便服务端事后被 purge 也不会主动 invalidate。用 'no-cache' 强制每次
            // conditional revalidate（304 仍复用本地 body），让服务端状态变化立刻生效。
            response = await fetch(fullUrl, { cache: 'no-cache', signal: ctrl.signal });
        } finally {
            clearTimeout(timer);
        }
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        }
        return response.json();
    }

    // ─── Promotions：draft → production 重定向 ───

    private async ensurePromotions(): Promise<Map<string, string>> {
        if (this.promotions) return this.promotions;
        if (this.promotionsLoading) return this.promotionsLoading;
        this.promotionsLoading = (async () => {
            try {
                const raw = await this.fetchJson<unknown>(`${this.basePath}/promotions.json`);
                this.promotions = buildPromotionMap(raw);
                this.promotionsLoadFailed = false;
            } catch {
                // 文件不存在或拉取失败：当作"无任何升级"，保持原行为
                this.promotions = new Map();
                this.promotionsLoadFailed = true;
            }
            return this.promotions;
        })();
        try {
            return await this.promotionsLoading;
        } finally {
            this.promotionsLoading = null;
        }
    }

    /** 取草稿 id 所在的一片 `promotions/<末2位>.json`（几 KB）；取不到返回 null，调用方退回整档 */
    private promotionShard(id: string): Promise<Map<string, string> | null> {
        const key = id.slice(-PROMOTION_SHARD_KEY_LENGTH);
        let shard = this.promotionShards.get(key);
        if (!shard) {
            shard = this.fetchJson<unknown>(`${this.basePath}/promotions/${key}.json`)
                // 打包只产出非空的合法片：版本不对、形状坏了、空表都当「这片不可用」，退回整档，别当成「没有升格」
                .then(raw => { const map = buildPromotionMap(raw); return map.size > 0 ? map : null; }, () => null);
            this.promotionShards.set(key, shard);
        }
        return shard;
    }

    /**
     * 草稿 id → 正式 id（不是草稿就原样）。整档已在内存就直接查；否则先只取 id 所在那一片，
     * 取不到才下整档 promotions.json（整档保留一个客户端发版周期，之后可停）。
     */
    private async canonicalIdFor(id: string): Promise<string> {
        if (this.promotions && !this.promotionsLoadFailed) return this.promotions.get(id) ?? id;
        if (id.length >= PROMOTION_SHARD_KEY_LENGTH) {
            const shard = await this.promotionShard(id);
            if (shard) return shard.get(id) ?? id;
        }
        return (await this.ensurePromotions()).get(id) ?? id;
    }

    // ─── L1: 详情 chunk ───

    /** Load manifest listing all chunk prefixes */
    private async loadManifest(): Promise<string[]> {
        if (this.manifest) return this.manifest;
        if (this.manifestLoading) return this.manifestLoading;
        this.manifestLoading = (async () => {
            try {
                this.manifest = await this.fetchJson<string[]>(
                    `${this.basePath}/chunks/_manifest.json`
                );
            } catch {
                this.manifest = [];
            }
            return this.manifest;
        })();
        try {
            return await this.manifestLoading;
        } finally {
            if (!this.manifest) this.manifestLoading = null;
        }
    }

    /** Find the chunk prefix for a given ID using the manifest */
    private async resolvePrefix(id: string): Promise<string | null> {
        const manifest = await this.loadManifest();
        // Binary search: find the last prefix that is <= id
        let lo = 0, hi = manifest.length - 1, best: string | null = null;
        while (lo <= hi) {
            const mid = (lo + hi) >> 1;
            if (manifest[mid] <= id) {
                best = manifest[mid];
                lo = mid + 1;
            } else {
                hi = mid - 1;
            }
        }
        // Verify the prefix actually matches
        if (best && id.startsWith(best)) return best;
        // Fallback: linear scan for any matching prefix
        for (const p of manifest) {
            if (id.startsWith(p)) return p;
        }
        return null;
    }

    private async loadChunk(prefix: string): Promise<Record<string, unknown>> {
        if (this.chunkCache.has(prefix)) return this.chunkCache.get(prefix)!;
        const inflight = this.chunkLoading.get(prefix);
        if (inflight) return inflight;
        const p = (async () => {
            try {
                const data = await this.fetchJson<Record<string, unknown>>(
                    `${this.basePath}/chunks/${prefix}.json`
                );
                this.chunkCache.set(prefix, data);
                return data;
            } catch {
                this.chunkCache.set(prefix, {});
                return {} as Record<string, unknown>;
            }
        })();
        this.chunkLoading.set(prefix, p);
        try {
            return await p;
        } finally {
            this.chunkLoading.delete(prefix);
        }
    }

    /**
     * 一条详情的原貌：按 detailLayout 取 chunk 或 entry/{id}.json。
     * auto 时 chunk 清单取不到（404）或为空就退到 entry/——网站数据早已不出 chunks/，原先这里直接
     * 当查无此条，丛编页的 getCollectionCatalogs 因而永远拿不到详情（overview#371）。
     */
    private async loadDetail(id: string): Promise<Record<string, unknown> | null> {
        if (this.detailLayout !== 'entry') {
            const manifest = await this.loadManifest();
            if (manifest.length > 0 || this.detailLayout === 'chunks') {
                const chunk = await this.loadChunkForId(id);
                return (chunk[id] as Record<string, unknown>) || null;
            }
        }
        return this.loadEntryFile(id);
    }

    private loadEntryFile(id: string): Promise<Record<string, unknown> | null> {
        let p = this.entryFileCache.get(id);
        if (!p) {
            p = this.fetchEntryWithRetry(id);
            this.entryFileCache.set(id, p);
        }
        return p;
    }

    /**
     * 取 entry/{id}.json。404 视为查无此条（缓存 null）；5xx／超时等瞬时错误重试最多 3 次，
     * 仍失败则返回 null 但不缓存，下次再取会重新请求（CDN 回源偶发 522 曾让版本表若干行永久「未能载入」）。
     */
    private async fetchEntryWithRetry(id: string): Promise<Record<string, unknown> | null> {
        const url = `${this.basePath}/entry/${encodeURIComponent(id)}.json`;
        const attempts = 3; // 每次只等响应头 2.5 秒，慢回源（522 约 10 秒才返回）弃掉重发，最坏约 8 秒
        for (let i = 0; i < attempts; i++) {
            try {
                return await this.fetchJson<Record<string, unknown>>(url, ENTRY_HEADER_TIMEOUT_MS);
            } catch (e) {
                const notFound = e instanceof Error && e.message.startsWith('HTTP 404');
                if (notFound) return null;
                if (i < attempts - 1) {
                    await new Promise(r => setTimeout(r, 400 * (i + 1)));
                }
            }
        }
        this.entryFileCache.delete(id);
        return null;
    }

    /** Load chunk for a specific ID using manifest-based prefix resolution */
    private async loadChunkForId(id: string): Promise<Record<string, unknown>> {
        const prefix = await this.resolvePrefix(id);
        if (!prefix) return {};
        return this.loadChunk(prefix);
    }

    // ─── L2: 提要 chunk ───

    private async loadTiyaoGroup(start: number, end: number): Promise<Record<string, unknown>> {
        const key = `${start}-${end}`;
        if (this.tiyaoCache.has(key)) return this.tiyaoCache.get(key)!;
        const inflight = this.tiyaoLoading.get(key);
        if (inflight) return inflight;
        const pad = (n: number) => String(n).padStart(3, '0');
        const p = (async () => {
            const data = await this.fetchJson<Record<string, unknown>>(
                `${this.basePath}/tiyao/juan-${pad(start)}-${pad(end)}.json`
            );
            this.tiyaoCache.set(key, data);
            return data;
        })();
        this.tiyaoLoading.set(key, p);
        try {
            return await p;
        } finally {
            this.tiyaoLoading.delete(key);
        }
    }

    // ─── IndexStorage 实现 ───

    /** 获取轻量元数据（< 1 KB）。仅读 /data/meta.json，无 fallback。 */
    async getCounts(): Promise<IndexCounts> {
        if (this.metaCache) return this.metaCache;
        if (this.metaLoading) {
            const r = await this.metaLoading;
            if (r) return r;
            throw new Error('BundleStorage: meta.json 加载失败');
        }
        this.metaLoading = (async () => {
            const data = await this.fetchJson<IndexCounts>(`${this.basePath}/meta.json`);
            if (!data || typeof data.works !== 'number') {
                throw new Error('BundleStorage: meta.json 格式无效');
            }
            this.metaCache = data;
            return data;
        })();
        try {
            const r = await this.metaLoading;
            if (!r) throw new Error('BundleStorage: meta.json 加载失败');
            return r;
        } finally {
            this.metaLoading = null;
        }
    }

    async getResourceCounts(): Promise<{ hasText: number; hasImage: number }> {
        const counts = await this.getCounts();
        return counts.resourceCounts ?? { hasText: 0, hasImage: 0 };
    }

    async getSubtypeStats(): Promise<Record<string, number>> {
        const counts = await this.getCounts();
        return counts.subtypeStats ?? {};
    }

    /** 已废弃 — index.json 已剥离，搜索/列表必须走 worker 索引。 */
    async loadEntries(_type: IndexType, _options: LoadOptions): Promise<PageResult<IndexEntry>> {
        throw new Error('BundleStorage.loadEntries 已废弃：请使用 worker 搜索');
    }

    async search(_query: string, _type: IndexType, _options: LoadOptions): Promise<PageResult<IndexEntry>> {
        throw new Error('BundleStorage.search 已废弃：请使用 worker 搜索');
    }

    async searchAll(_query: string, _limit: number = 5): Promise<GroupedSearchResult> {
        throw new Error('BundleStorage.searchAll 已废弃：请使用 worker 搜索');
    }

    /** 枢纽名称表；站点包没打 `_hubs.json`（旧 schema）时返回 null */
    getHubs(): Promise<HubMap | null> {
        this.hubsLoading ??= this.fetchJson<HubMap>(`${this.basePath}/${this.hubsPath}`).catch(() => null);
        return this.hubsLoading;
    }

    async getItem(id: string): Promise<Record<string, unknown> | null> {
        try {
            const canonicalId = await this.canonicalIdFor(id);
            const redirectedFrom = canonicalId !== id ? id : undefined;

            const item = await this.loadDetail(canonicalId);
            if (item) {
                // bundle-data.mjs 在打包时已经把 index 上的 has_collated /
                // has_text / has_image / subtype / primary_name 注入到
                // chunk[id]，所以这里不再需要 await ensureLoaded()。
                // Entity：把 primary_name 同步到 title 字段
                if (item.type === 'entity' && !item.title && item.primary_name) {
                    item.title = item.primary_name;
                }
                if (redirectedFrom) {
                    item.redirected_from = redirectedFrom;
                }
            }
            return item;
        } catch {
            return null;
        }
    }

    /** 从 chunk 读取详情构造 IndexEntry。chunk miss 即返回 null（无 fallback）。 */
    async getEntry(id: string): Promise<IndexEntry | null> {
        try {
            const canonicalId = await this.canonicalIdFor(id);
            const redirectedFrom = canonicalId !== id ? id : undefined;

            const detail = (await this.loadDetail(canonicalId)) as Record<string, any> | null;
            if (!detail) return null;
            const type = extractType(canonicalId);
            const extra = splitExtraTitles(detail.additional_titles);
            const displayTitle = type === 'entity'
                ? (detail.primary_name || detail.title || detail.name || canonicalId)
                : (detail.title || detail.name || canonicalId);
            return {
                id: canonicalId,
                title: displayTitle,
                type,
                isDraft: true,
                author: detail.author,
                dynasty: detail.dynasty,
                role: detail.role,
                additional_titles: detail.additional_titles ? extra.aliases : undefined,
                attached_texts: extra.attached.length ? extra.attached : undefined,
                edition: detail.edition,
                juan_count: detail.juan_count,
                has_text: detail.has_text,
                has_image: detail.has_image,
                has_collated: detail.has_collated,
                subtype: detail.subtype,
                primary_name: detail.primary_name,
                birth_year: detail.dates?.birth ?? undefined,
                death_year: detail.dates?.death ?? undefined,
                cbdb_id: detail.cbdb_id,
                ...(redirectedFrom ? { redirected_from: redirectedFrom } : {}),
            };
        } catch {
            return null;
        }
    }

    /** 已废弃 — index.json 已剥离。 */
    async getAllEntries(): Promise<IndexEntry[]> {
        throw new Error('BundleStorage.getAllEntries 已废弃：请使用 getEntry / worker 搜索');
    }

    // ─── 写操作：不支持 ───

    async saveItem(): Promise<{ id: string; path: string }> {
        throw new Error('BundleStorage 为只读模式，不支持保存');
    }

    async deleteItem(): Promise<void> {
        throw new Error('BundleStorage 为只读模式，不支持删除');
    }

    async generateId(): Promise<string> {
        throw new Error('BundleStorage 为只读模式，不支持生成 ID');
    }

    // ─── 关联文件：直接从 items/{id}/ 加载 ───

    async getCollectionCatalogs(collectionId: string): Promise<ResourceCatalog[] | null> {
        const item = await this.getItem(collectionId);
        if (!item) return null;

        const resources = (item.resources as Array<{ id: string; short_name?: string }>) || [];
        if (resources.length === 0) return null;

        const catalogs: ResourceCatalog[] = [];
        for (const res of resources) {
            try {
                const data = await this.fetchJson<unknown>(
                    `${this.basePath}/items/${collectionId}/${res.id}/volume_book_mapping.json`
                );
                if (data) {
                    catalogs.push({
                        resource_id: res.id,
                        short_name: res.short_name,
                        data: normalizeCatalog(data),
                    });
                }
            } catch {
                // skip — this resource has no mapping
            }
        }

        return catalogs.length > 0 ? catalogs : null;
    }

    async getCollectionCatalog(collectionId: string): Promise<VolumeBookMapping | null> {
        const catalogs = await this.getCollectionCatalogs(collectionId);
        return catalogs?.[0]?.data ?? null;
    }

    // ─── 阅读文本（新结构，overview#307） ───
    //
    // items/<id>/manifest.json、items/<id>/<key>/index.json、<key>/NNN.txt（打包时 md 改 txt）、<key>/NNN.json。
    // 没有 manifest.json 的条目 getTextManifest 返回 null，阅读器显示「暂无文本」（旧目录结构已全删，没有旧接口可回退）。

    async getTextManifest(id: string): Promise<import('../core/text-model').TextManifest | null> {
        if (!isSafeSegment(id)) return null;
        try {
            const m = await this.fetchJson<import('../core/text-model').TextManifest>(`${this.basePath}/items/${id}/manifest.json`);
            return m && Array.isArray(m.versions) ? m : null;
        } catch {
            return null;
        }
    }

    async getTextIndex(id: string, key: string): Promise<import('../core/text-model').TextIndex | null> {
        if (!isSafeSegment(id) || !isTextKey(key)) return null;
        try {
            const idx = await this.fetchJson<import('../core/text-model').TextIndex>(`${this.basePath}/items/${id}/${key}/index.json`);
            return idx && Array.isArray(idx.chapters) ? idx : null;
        } catch {
            return null;
        }
    }

    async getChapter(id: string, key: string, chapter: string, opts?: { json?: boolean }): Promise<import('../core/text-model').TextChapterContent | null> {
        if (!isSafeSegment(id) || !isTextKey(key) || !isSafeSegment(chapter)) return null;
        const base = `${this.basePath}/items/${id}/${key}/${chapter}`;
        const version = await this.ensureVersion();
        const mdUrl = version ? `${base}.txt?v=${version}` : `${base}.txt`;
        const md = fetch(mdUrl, { cache: 'no-cache', signal: AbortSignal.timeout(this.timeout) })
            .then(r => (r.ok ? r.text() : null))
            .catch(() => null);
        const json = opts?.json
            ? this.fetchJson<import('../types').CollatedJuan>(`${base}.json`).catch(() => null)
            : Promise.resolve(null);
        const [mdText, juan] = await Promise.all([md, json]);
        return mdText != null || juan ? { md: mdText, json: juan } : null;
    }

    // ─── 版本传承 ───

    async getLineageGraph(workId: string): Promise<any | null> {
        // fetchJson 会自动拼 ?v=version，无需手动加。
        try {
            return await this.fetchJson<any>(`${this.basePath}/items/${workId}/lineage_graph.json`);
        } catch {
            return null;
        }
    }

    async getWorkContents(workId: string, page: number): Promise<DerivedContentsItem[] | null> {
        try {
            const d = await this.fetchJson<DerivedContentsItem[]>(`${this.basePath}/contents/${workId}/${page}.json`);
            return Array.isArray(d) ? d : null;
        } catch {
            return null;
        }
    }

    // ─── 资源导入进度 ───

    async getCatalogProgress(): Promise<ResourceProgress | null> {
        try {
            return await this.fetchJson<ResourceProgress>(`${this.basePath}/resource-catalog.json`);
        } catch {
            return null;
        }
    }

    async getCollectionProgress(): Promise<ResourceProgress | null> {
        try {
            return await this.fetchJson<ResourceProgress>(`${this.basePath}/resource-collection.json`);
        } catch {
            return null;
        }
    }

    async getResourceProgress(): Promise<ResourceProgress | null> {
        try {
            return await this.fetchJson<ResourceProgress>(`${this.basePath}/resource.json`);
        } catch {
            return null;
        }
    }

    async getSiteProgress(): Promise<ResourceProgress | null> {
        try {
            return await this.fetchJson<ResourceProgress>(`${this.basePath}/resource-site.json`);
        } catch {
            return null;
        }
    }

    async getRecommended(): Promise<RecommendedData | null> {
        try {
            return await this.fetchJson<RecommendedData>(`${this.basePath}/recommended.json`);
        } catch {
            return null;
        }
    }

    // ─── 工具 ───

    clearCache(): void {
        this.chunkCache.clear();
        this.chunkLoading.clear();
        this.manifest = null;
        this.manifestLoading = null;
        this.entryFileCache.clear();
        this.tiyaoCache.clear();
        this.tiyaoLoading.clear();
        this.metaCache = null;
        this.metaLoading = null;
        if (!this.versionInjected) {
            this.version = undefined;
            this.versionPromise = null;
        }
    }
}
