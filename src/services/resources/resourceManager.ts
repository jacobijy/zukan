/**
 * 资源下载管理器
 *
 * 从 zukan-server 按需下载 ZKDX 加密的 FlatBuffers bundle，
 * 跨平台缓存加密字节，解密 + 解码后缓存解码结果到内存。
 *
 * ## 数据流
 * ```
 * memoryCache → inflight → binaryStorage → fetchBinary → decryptZukan → decode*Bundle
 * ```
 *
 * ## 错误 & 缓存失效
 * - 网络错误 / 5xx：`fetchBinary` 内部重试 1 次
 * - 未登录 / token 失效：由 `getKey()` 内部恢复（自动 refresh 或弹登录层）；
 *   用户放弃登录时抛 `LoginDismissedError`，调用方静默降级
 * - **只有解密 / 解码失败**（坏密文 / DEK 轮换 / schema drift）才删除该 key 缓存后
 *   重下重解一次；网络、鉴权（含 `LoginDismissedError`）、release 未就绪原样抛出，
 *   不删缓存 —— 否则关闭登录层会二次弹层、离线会误删可用缓存。
 *
 * ## 版本
 * 缓存 key 前缀 `fb:{release}` 里的 release 来自 `<assetBase>/data/current.json`
 * （`assetRelease.ts`），由 `boot.ts` 在启动时写入 `dataVersion` 存储。
 * release 变化时 `pruneOtherVersions` 主动删旧字节（含 sprite 密文，两者共用
 * 同一版本号）。release 未就绪时远端请求不发出。
 */

import {
    initWasm,
    decryptZukan,
    decodePokemonGenBundle,
    decodePokemonVgMovesBundle,
    decodePokemonMovesBundle,
    decodeMovesDataBundle,
    decodeI18nNamesBundle,
    decodeI18nFlavorBundle,
    decodeEvolutionBundle,
    type PokemonGenBundle,
    type PokemonVgMovesBundle,
    type PokemonMovesBundle,
    type MovesDataBundle,
    type I18nNamesBundle,
    type I18nFlavorBundle,
    type EvolutionBundle,
} from '@/infra/wasm';
import { fetchBinary } from '@/services/http';
import { getKey } from '@/services/session/key';
import type { DekResponse } from '@/services/session';
import { currentAssetRelease } from '@/services/resources/dataVersion';
import { AssetReleaseUnavailableError, remoteDataUrlOrThrow } from '@/services/resources/assetRelease';
import { pruneSpriteVersions } from '@/services/resources/spritePersist';
import { pruneItemIconVersions } from '@/services/resources/itemImage';
import { pruneSpriteAvailability } from '@/services/resources/spriteAvailability';
import { binaryStorage } from '@/infra/storage/binaryStorage';

// ─────────────────────────────────────────────────────────
// 常量与类型
// ─────────────────────────────────────────────────────────

/** WASM schema / ZKDX 格式变更时手动 bump（一并 bump WASM 版本），作为 boot 未完成前的兜底 */

/** 内存解码结果 LRU 上限（bundle 体积较大，条数保守） */
const MEMORY_LRU_CAP = 12;

type PokemonMovesKind = 'common' | 'mainline' | 'special';
type MovesDataKind = 'common' | 'vg';

/** 描述组契约常量：每片覆盖的 id 档位（与后端 sync-i18n.py 一致，修改需两端同步重打包） */
export const FLAVOR_SLICE_SIZE = 128;
/** 描述组实体族 —— 决定分片文件名 `{family}-sNN.bin`，也作 PKFL 的向量字段名 */
export type FlavorFamily = 'species' | 'moves' | 'abilities' | 'items';

interface ResourceStats {
    memoryEntries: number;
    inflight: number;
    /** 尽力枚举；MP 通过 getStorageInfo，H5 通过 IDB getAllKeys */
    persistedKeys: string[];
}

// ─────────────────────────────────────────────────────────
// 私有状态
// ─────────────────────────────────────────────────────────

const memoryCache = new Map<string, unknown>();
const inflight = new Map<string, Promise<unknown>>();

// ─────────────────────────────────────────────────────────
// 工具函数
// ─────────────────────────────────────────────────────────

const pad2 = (n: number): string => String(n).padStart(2, '0');

/**
 * 缓存 key 前缀基于**服务端下发的 release** 运行时派生：
 * release 未就绪时用 `unreleased` 造 key，但 `loadBundle` 会先拒绝，
 * 不会真的读写这类条目。release 变化时 `boot.ts` 调 `pruneOtherVersions` 清旧字节。
 */
function currentCacheKeyPrefix(): string {
    return `fb:${currentAssetRelease() ?? 'unreleased'}`;
}

function memGet<T>(key: string): T | null {
    if (!memoryCache.has(key)) return null;
    const v = memoryCache.get(key)!;
    // LRU: 命中后移到末尾
    memoryCache.delete(key);
    memoryCache.set(key, v);
    return v as T;
}

function memSet(key: string, val: unknown): void {
    if (memoryCache.has(key)) memoryCache.delete(key);
    memoryCache.set(key, val);
    while (memoryCache.size > MEMORY_LRU_CAP) {
        const oldest = memoryCache.keys().next().value;
        if (oldest == null) break;
        memoryCache.delete(oldest);
    }
}

function assertVgId(kind: string, vgId: number | undefined): asserts vgId is number {
    if (typeof vgId !== 'number' || !Number.isFinite(vgId)) {
        throw new Error(`vgId required for kind='${kind}'`);
    }
}

// ─────────────────────────────────────────────────────────
// 核心加载器
// ─────────────────────────────────────────────────────────

interface BundleSpec {
    cacheKey: string;
    /** release 相对路径（如 `fb/gen-9.bin`），由 `remoteDataUrlOrThrow` 拼远端地址 */
    relPath: string;
}

/** 一份待解密的密文 + 其 DEK。 */
interface CipherPayload {
    bytes: Uint8Array;
    dek: DekResponse['dek'];
}

/**
 * 只负责**取到密文**：存储读取 / `getKey()` / 远端下载。
 *
 * 网络、鉴权（含 `LoginDismissedError`）、release 未就绪等错误从这里原样抛出 ——
 * 它们不代表缓存坏了，调用方不得因此删缓存或重试。
 */
async function fetchCipher(spec: BundleSpec): Promise<CipherPayload> {
    // 1. 存储读取与「WASM + 密钥」并发启动 —— 三者互不依赖，串行会白等一个
    //    IDB 往返。
    const bytesPromise = binaryStorage.get(spec.cacheKey).catch((err) => {
        console.warn('[resourceManager] 存储读取失败，按 miss 处理', spec.cacheKey, err);
        return null;
    });

    const [, key] = await Promise.all([initWasm(), getKey()]);
    const dek = key.dek;

    // 2. 未登录 / token 失效的恢复（自动 refresh 或弹登录层）在 `getKey()`
    //    内部完成，此处无需再判 401。
    let bytes = await bytesPromise;

    // 3. miss：远程下载并写回。release 未就绪时直接拒绝，不发请求、不回退旧路径。
    if (!bytes) {
        const url = remoteDataUrlOrThrow(spec.relPath);
        bytes = await fetchBinary(url);
        try {
            await binaryStorage.put(spec.cacheKey, bytes);
        } catch (err) {
            // MP 端 quota 已在 storage 内部静默；此处兜底
            console.warn('[resourceManager] 存储写入失败', spec.cacheKey, err);
        }
    }

    return { bytes, dek };
}

/** 解密 + 解码；失败才说明缓存字节不可用（坏密文 / DEK 轮换 / schema drift）。 */
function decryptAndDecode<T>(cipher: CipherPayload, decoder: (u8: Uint8Array) => T): T {
    return decoder(decryptZukan(cipher.bytes, cipher.dek));
}

/**
 * 通用加载路径。dedup 通过 `inflight` map；**仅解密/解码失败**才删缓存并重下一次
 * （覆盖缓存过期 / schema drift）。网络 / 鉴权 / release 错误直接抛，不删缓存。
 */
async function loadBundle<T>(spec: BundleSpec, decoder: (u8: Uint8Array) => T): Promise<T> {
    // release 未就绪：一个缓存 / 网络请求都不发（key 也没法确定版本）
    if (!currentAssetRelease()) {
        throw new AssetReleaseUnavailableError(spec.relPath);
    }

    // 内存命中
    const mem = memGet<T>(spec.cacheKey);
    if (mem != null) return mem;

    // in-flight 去重
    const existing = inflight.get(spec.cacheKey) as Promise<T> | undefined;
    if (existing) return existing;

    const p = (async (): Promise<T> => {
        const cipher = await fetchCipher(spec);
        try {
            return decryptAndDecode(cipher, decoder);
        } catch (err) {
            // 缓存字节可能已过期（DEK 轮换 / schema drift）—— 清 key 后重下重解一次
            console.warn('[resourceManager] 首次解密/解码失败，尝试重下', spec.cacheKey, err);
            try {
                await binaryStorage.delete(spec.cacheKey);
            } catch {
                // ignore
            }
            const fresh = await fetchCipher(spec);
            return decryptAndDecode(fresh, decoder);
        }
    })();

    inflight.set(spec.cacheKey, p);
    try {
        const result = await p;
        memSet(spec.cacheKey, result);
        return result;
    } finally {
        inflight.delete(spec.cacheKey);
    }
}

// ─────────────────────────────────────────────────────────
// BundleSpec 构造
// ─────────────────────────────────────────────────────────

function specPokemonGen(genId: number): BundleSpec {
    return {
        cacheKey: `${currentCacheKeyPrefix()}:gen:${genId}`,
        relPath: `fb/gen-${genId}.bin`,
    };
}

function specVgMoves(vgId: number): BundleSpec {
    return {
        cacheKey: `${currentCacheKeyPrefix()}:vgmoves:${pad2(vgId)}`,
        relPath: `fb/moves/vg-${pad2(vgId)}.bin`,
    };
}

function specPokemonMoves(kind: PokemonMovesKind, vgId?: number): BundleSpec {
    if (kind === 'common') {
        return {
            cacheKey: `${currentCacheKeyPrefix()}:pmoves:common`,
            relPath: `fb/pokemon_moves/common.bin`,
        };
    }
    assertVgId(kind, vgId);
    const seg = kind === 'mainline' ? 'mainline' : 'special';
    return {
        cacheKey: `${currentCacheKeyPrefix()}:pmoves:${kind}:vg-${pad2(vgId)}`,
        relPath: `fb/pokemon_moves/${seg}/vg-${pad2(vgId)}.bin`,
    };
}

function specMovesData(kind: MovesDataKind, vgId?: number): BundleSpec {
    if (kind === 'common') {
        return {
            cacheKey: `${currentCacheKeyPrefix()}:mdata:common`,
            relPath: `fb/moves_data/common.bin`,
        };
    }
    assertVgId(kind, vgId);
    return {
        cacheKey: `${currentCacheKeyPrefix()}:mdata:vg-${pad2(vgId)}`,
        relPath: `fb/moves_data/vg-${pad2(vgId)}.bin`,
    };
}

function specI18nNames(lang: string): BundleSpec {
    return {
        cacheKey: `${currentCacheKeyPrefix()}:i18n:names:${lang}`,
        relPath: `fb/i18n/${lang}/names.bin`,
    };
}

function specI18nFlavorSlice(lang: string, family: FlavorFamily, slice: number): BundleSpec {
    return {
        cacheKey: `${currentCacheKeyPrefix()}:i18n:flavor:${lang}:${family}:s${pad2(slice)}`,
        relPath: `fb/i18n/${lang}/flavor/${family}-s${pad2(slice)}.bin`,
    };
}

/** 效果文件（PKFL）：特性/招式机制说明，仅 en/fr/de 有数据，其余语言 404 */
function specI18nFlavorEffects(lang: string): BundleSpec {
    return {
        cacheKey: `${currentCacheKeyPrefix()}:i18n:flavor:${lang}:effects`,
        relPath: `fb/i18n/${lang}/flavor/effects.bin`,
    };
}

/** 全代合并的单文件进化树（不按世代拆分） */
function specEvolution(): BundleSpec {
    return {
        cacheKey: `${currentCacheKeyPrefix()}:evolution`,
        relPath: `fb/evolution.bin`,
    };
}

// ─────────────────────────────────────────────────────────
// 公共 API
// ─────────────────────────────────────────────────────────

function silence<T>(p: Promise<T>, tag: string): void {
    p.catch((err) => console.warn(`[resourceManager] prefetch ${tag} 失败`, err));
}

export const resourceManager = {
    // ── 类型化 getter ──
    getPokemonGen(genId: number): Promise<PokemonGenBundle> {
        return loadBundle(specPokemonGen(genId), decodePokemonGenBundle);
    },
    getVgMoves(vgId: number): Promise<PokemonVgMovesBundle> {
        return loadBundle(specVgMoves(vgId), decodePokemonVgMovesBundle);
    },
    getPokemonMoves(kind: PokemonMovesKind, vgId?: number): Promise<PokemonMovesBundle> {
        return loadBundle(specPokemonMoves(kind, vgId), decodePokemonMovesBundle);
    },
    getMovesData(kind: MovesDataKind, vgId?: number): Promise<MovesDataBundle> {
        return loadBundle(specMovesData(kind, vgId), decodeMovesDataBundle);
    },
    /** 单语言名称组（PKNM）—— 物种名/技能名/属性名等短文本 */
    getI18nNames(lang: string): Promise<I18nNamesBundle> {
        return loadBundle(specI18nNames(lang), decodeI18nNamesBundle);
    },
    /**
     * 单语言描述组分片（PKFL）—— `family` 族第 `slice` 档（`slice = (id-1)//128`，
     * 寻址公式见 docs/i18n/i18n-bundle.md）。空档位 / 空语言（cs/pt-br/ja-roma）
     * 请求 404，调用方按「该档无描述」容忍，不视为错误。
     */
    getI18nFlavorSlice(lang: string, family: FlavorFamily, slice: number): Promise<I18nFlavorBundle> {
        return loadBundle(specI18nFlavorSlice(lang, family, slice), decodeI18nFlavorBundle);
    },
    /** 单语言效果文件（PKFL，abilityEffects/moveEffects）—— 仅 en/fr/de 有数据，其余 404 */
    getI18nFlavorEffects(lang: string): Promise<I18nFlavorBundle> {
        return loadBundle(specI18nFlavorEffects(lang), decodeI18nFlavorBundle);
    },
    /** 全代进化树（EVO1，单文件）—— 旧后端未产出时 404，调用方应静默降级 */
    getEvolution(): Promise<EvolutionBundle> {
        return loadBundle(specEvolution(), decodeEvolutionBundle);
    },

    // ── 预取（与 get* 共享 inflight 去重；错误静默） ──
    prefetchPokemonGen(genId: number): void {
        silence(this.getPokemonGen(genId), `gen-${genId}`);
    },
    prefetchVgMoves(vgId: number): void {
        silence(this.getVgMoves(vgId), `vgmoves-${pad2(vgId)}`);
    },
    prefetchPokemonMoves(kind: PokemonMovesKind, vgId?: number): void {
        silence(this.getPokemonMoves(kind, vgId), `pmoves-${kind}`);
    },
    prefetchMovesData(kind: MovesDataKind, vgId?: number): void {
        silence(this.getMovesData(kind, vgId), `mdata-${kind}`);
    },
    prefetchI18nNames(lang: string): void {
        silence(this.getI18nNames(lang), `i18n-names-${lang}`);
    },
    prefetchEvolution(): void {
        silence(this.getEvolution(), 'evolution');
    },

    // ── 运维 ──
    async clear(): Promise<void> {
        memoryCache.clear();
        await binaryStorage.clear(currentCacheKeyPrefix());
    },
    /**
     * 清理**除 `keepRelease` 外**所有 release 的字节缓存。
     * boot 流程发现 release 变化时调用；`keepRelease` 是即将写入的新值。
     * 同时清空内存 LRU（跨版本的解码结果不能保留）、sprite / 道具密文缓存，
     * 以及立绘可用性记录（三者共用同一 release，必须同步失效）。
     */
    async pruneOtherVersions(keepRelease: string): Promise<void> {
        const keepPrefix = `fb:${keepRelease}`;
        const allFb = await binaryStorage.keys('fb:').catch(() => []);
        const stale = allFb.filter((k) => !(k === keepPrefix || k.startsWith(`${keepPrefix}:`)));
        await Promise.all(stale.map((k) => binaryStorage.delete(k).catch(() => {})));
        memoryCache.clear();
        await pruneSpriteVersions(keepRelease).catch((err) =>
            console.warn('[resourceManager] sprite 旧版本清理失败', err),
        );
        await pruneItemIconVersions(keepRelease).catch((err) =>
            console.warn('[resourceManager] 道具图标旧版本清理失败', err),
        );
        try {
            pruneSpriteAvailability(keepRelease);
        } catch (err) {
            console.warn('[resourceManager] 立绘可用性记录清理失败', err);
        }
    },
    stats(): ResourceStats {
        return {
            memoryEntries: memoryCache.size,
            inflight: inflight.size,
            // 同步接口无法 await；调用方需要精确列表时可自行 `await binaryStorage.keys(...)`
            persistedKeys: [],
        };
    },
    /** 异步版本，包含持久化 key 列表 */
    async statsAsync(): Promise<ResourceStats> {
        const persistedKeys = await binaryStorage.keys(currentCacheKeyPrefix()).catch(() => []);
        return {
            memoryEntries: memoryCache.size,
            inflight: inflight.size,
            persistedKeys,
        };
    },
};
