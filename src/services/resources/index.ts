/**
 * 加密资源加载栈
 *
 * - `resourceManager` FB bundle 三层缓存（memory / storage / network）
 * - `spriteCache` 宝可梦立绘 Blob URL 共享缓存（引用计数 + 并发调度 / 离屏取消）
 * - `spritePersist` 宝可梦立绘密文跨刷新缓存（IndexedDB / fs；`spriteCache` 内部消费）
 * - `itemImage` 道具图标加密资源（与 sprite 同一套引擎的 item 实例）
 * - `spriteAvailability` 立绘可用性跨刷新记录（少跑已知必然 404 的 variant）
 * - `assetRelease` release 指针与远端地址入口（remoteDataUrl / battleUrl / appImage）
 * - `dataVersion` 本地 release 持久化
 */
export { resourceManager } from './resourceManager';

export {
    acquireSprite,
    releaseSprite,
    clearSpriteCache,
    spriteCacheStats,
    SpriteAbortError,
    isSpriteAbortError,
} from './spriteCache';

export { spritePersistStats } from './spritePersist';

export { acquireItemIcon, releaseItemIcon, clearItemIconCache, pruneItemIconVersions } from './itemImage';

export { spriteAvailabilityStats, pruneSpriteAvailability } from './spriteAvailability';

export {
    getAssetRelease,
    loadAssetRelease,
    remoteDataUrl,
    remoteDataUrlOrThrow,
    battleUrl,
    appImage,
    AssetReleaseUnavailableError,
} from './assetRelease';

export { getStoredAssetRelease, setStoredAssetRelease, currentAssetRelease } from './dataVersion';
