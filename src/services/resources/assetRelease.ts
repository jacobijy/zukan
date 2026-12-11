/**
 * 资产 release 引导与远端地址入口。
 *
 * ## 数据版本
 *
 * 后端在 `${ASSET_BASE}/data/current.json` 下发 `{ release, generated_at,
 * dek_version }`。`release` 同时是：
 * - 远端加密产物的路径前缀：`/data/<release>/**`
 * - 本地 bundle / 图片密文缓存的版本前缀
 *
 * `dek_version` 只用于解密校验，不参与路径或缓存 key。
 *
 * ## 本地优先 / 离线
 *
 * `dataVersion.ts` 在模块加载时恢复持久化 release；`loadAssetRelease` 成功才
 * 写回新值，失败**保留**旧值。首次启动离线且无持久值时返回 null，调用方必须
 * 拒绝构造远端资源 URL（不回退旧 `/assets/encrypted` 路径）。
 *
 * ## 地址入口（唯一拼接口）
 *
 * - `remoteDataUrl(rel)` → `${ASSET_BASE}/data/<release>/<rel>`（release 未就绪返回 null）
 * - `battleUrl(rel)` → `${ASSET_BASE}/battle/<rel>`
 * - `appImage(rel)` → `${ASSET_BASE}/app/img/<rel>`
 *
 * 主域公开 JSON（入口布局 `/assets/config/**`）**不在**本模块，走
 * `fetchMainDomainJson`（API base）。
 */
import { fetchAssetJson } from '@/services/http';
import { currentAssetRelease, setStoredAssetRelease } from '@/services/resources/dataVersion';

const ASSET_BASE = ((import.meta.env.VITE_ASSET_BASE_URL ?? '') as string).replace(/\/+$/, '');

/** release 未就绪时请求远端加密资源 —— 调用方按网络错误降级，不发请求 */
export class AssetReleaseUnavailableError extends Error {
    constructor(what: string) {
        super(`Asset release unavailable: ${what}`);
        this.name = 'AssetReleaseUnavailableError';
    }
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** 当前已生效的 release；未获取到 / 首次离线启动时为 null */
export function getAssetRelease(): string | null {
    return currentAssetRelease();
}

let inflight: Promise<string | null> | null = null;

/**
 * 拉取 release 指针。永不 reject：成功后写入内存 + storage；失败保留本地值。
 * 并发调用共享同一 promise（boot 与页面侧不会重复请求）。
 */
export function loadAssetRelease(): Promise<string | null> {
    if (inflight) return inflight;
    inflight = doLoad().finally(() => {
        inflight = null;
    });
    return inflight;
}

async function doLoad(): Promise<string | null> {
    try {
        const raw = await fetchAssetJson<unknown>('data/current.json');
        const release = isRecord(raw) && typeof raw.release === 'string' ? raw.release : null;
        if (!release) throw new Error('current.json 缺少合法的 release');
        if (release !== currentAssetRelease()) setStoredAssetRelease(release);
        return release;
    } catch (err) {
        console.warn('[assetRelease] release 获取失败，沿用本地值', err);
        return currentAssetRelease();
    }
}

let readyPromise: Promise<string | null> | null = null;

/**
 * 页面启动前「release 就绪」入口：已有 release 直接返回；否则拉取一次。
 *
 * - 并发调用共享同一 promise（与 `loadAssetRelease` 的 inflight 去重叠加）。
 * - 拉取失败（返回 null，如首启离线）时**清掉记忆化**，允许下一次页面挂载再试一次；
 *   不在每个 bundle 请求里重试。
 */
export function ensureReleaseReady(): Promise<string | null> {
    const release = currentAssetRelease();
    if (release) return Promise.resolve(release);
    if (readyPromise) return readyPromise;
    readyPromise = loadAssetRelease().then((value) => {
        if (!value) readyPromise = null;
        return value;
    });
    return readyPromise;
}

function join(path: string): string {
    return `${ASSET_BASE}/${path.replace(/^\/+/, '')}`;
}

/**
 * 加密产物地址（`data/<release>/<rel>`）。release 未就绪返回 null ——
 * 调用方必须跳过请求并走既有错误路径，禁止回退旧路径。
 */
export function remoteDataUrl(rel: string): string | null {
    const release = currentAssetRelease();
    if (!release) return null;
    return join(`data/${release}/${rel.replace(/^\/+/, '')}`);
}

/** 与 `remoteDataUrl` 相同，但未就绪时直接抛错（异步加载链路用）。 */
export function remoteDataUrlOrThrow(rel: string): string {
    const url = remoteDataUrl(rel);
    if (!url) throw new AssetReleaseUnavailableError(rel);
    return url;
}

/** 对战明文地址（`battle/<rel>`），不需要 release。 */
export function battleUrl(rel: string): string {
    return join(`battle/${rel.replace(/^\/+/, '')}`);
}

/** 前端图片地址（`app/img/<rel>`），不需要 release；mp/App 需绝对 base。 */
export function appImage(rel: string): string {
    return join(`app/img/${rel.replace(/^\/+/, '')}`);
}
