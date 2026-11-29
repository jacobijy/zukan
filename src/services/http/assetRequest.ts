/**
 * 明文 JSON 请求
 *
 * 两个通道，**不要混用**：
 * - `fetchAssetJson`：资产域 `${VITE_ASSET_BASE_URL}/battle/**`、`/data/current.json`
 *   等公开数据（不带 `/api/v1` 前缀）；
 * - `fetchMainDomainJson`：主域公开配置 `${VITE_API_BASE_URL}/assets/config/**`
 *   （入口卡片布局，不属于资产域、不随 release 变化）。
 *
 * 与 `binaryRequest.fetchBinary` 同源：前者复用资产 base，后者复用主域 base；
 * 响应均按 JSON 解析。网络错误 / 5xx 重试一次，4xx 直接抛出。
 */
import { buildAssetUrl } from './binaryRequest';
import { RestRequestError, buildMainDomainUrl } from './request';

interface AssetJsonOptions {
    /** 默认 30_000 ms */
    timeout?: number;
    header?: Record<string, string>;
}

function requestOnce<T>(url: string, opts: AssetJsonOptions): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        uni.request({
            url,
            method: 'GET',
            timeout: opts.timeout ?? 30_000,
            header: opts.header,
            dataType: 'json',
            success: (res) => {
                if (res.statusCode >= 200 && res.statusCode < 300) {
                    resolve(res.data as T);
                } else {
                    reject(
                        new RestRequestError(`Request failed with status ${res.statusCode}`, res.statusCode, res.data),
                    );
                }
            },
            fail: (err) => {
                reject(new RestRequestError(err.errMsg));
            },
        });
    });
}

async function requestWithRetry<T>(url: string, opts: AssetJsonOptions): Promise<T> {
    try {
        return await requestOnce<T>(url, opts);
    } catch (err) {
        const e = err as RestRequestError;
        // 无 statusCode（网络失败）或 5xx 且非 4xx：重试一次
        if (e.statusCode == null || e.statusCode >= 500) {
            return requestOnce<T>(url, opts);
        }
        throw e;
    }
}

/** 拉取资产域明文 JSON（对战数据、release 指针等）。 */
export function fetchAssetJson<T>(path: string, opts: AssetJsonOptions = {}): Promise<T> {
    return requestWithRetry<T>(buildAssetUrl(path), opts);
}

/** 拉取主域公开 JSON（入口布局等，**不**走资产域）。 */
export function fetchMainDomainJson<T>(path: string, opts: AssetJsonOptions = {}): Promise<T> {
    return requestWithRetry<T>(buildMainDomainUrl(path), opts);
}
