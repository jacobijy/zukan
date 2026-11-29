/**
 * 资产数据版本（release）本地存储
 *
 * 服务端在 `GET <assetBase>/data/current.json` 下发 `{ release, generated_at,
 * dek_version }`，客户端把 **release** 持久化在这里：
 * - 远端路径前缀（`/data/<release>/...`）
 * - 本地 bundle / 图片密文缓存前缀（`fb:<release>:...`、`sprite:<release>:...`）
 *
 * `dek_version` 只用于解密校验，**不**参与路径或缓存 key。
 *
 * 旧实现存的是数字（`/api/v1/zukan/key.version`）：读到数字 / 非字符串一律视为
 * 无值，首次成功获取 release 后由 `pruneOtherVersions` 按 `fb:` 全前缀清掉旧字节。
 *
 * 跨平台通过 `uni.getStorageSync`（H5 走 localStorage 桥、MP 走原生 storage）。
 */

const KEY = 'zukan_data_version';

/** 模块级当前 release：import 时从 storage 恢复，之后由 `setStoredAssetRelease` 更新 */
let current: string | null = readStored();

function readStored(): string | null {
    try {
        const raw = uni.getStorageSync(KEY) as unknown;
        return typeof raw === 'string' && raw ? raw : null;
    } catch {
        return null;
    }
}

/**
 * 当前生效的 release。未成功获取过（首次启动离线）时为 null ——
 * 调用方必须据此拒绝构造远端资源 URL，不能回退旧路径。
 */
export function currentAssetRelease(): string | null {
    return current;
}

/** 本地持久化的 release（不保证已在本进程生效过） */
export function getStoredAssetRelease(): string | null {
    return readStored();
}

/** 写入新 release（内存 + storage），供 `assetRelease.loadAssetRelease` 调用 */
export function setStoredAssetRelease(release: string): void {
    current = release;
    try {
        uni.setStorageSync(KEY, release);
    } catch (err) {
        // 写不进去只影响下次启动的离线可用性，不影响本进程
        console.warn('[dataVersion] release 写入失败', err);
    }
}
