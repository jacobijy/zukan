/**
 * 「已加载目标」判定（`useEncryptedImage` 复用）。
 *
 * 加密图片实例换 id / variant 后，旧图仍保留在 `<image>` 上防闪烁，因此**不能**用
 * `blobUrl` 是否存在判断「当前目标已加载」。真正要记的是上一次**成功加载完成**的目标；
 * 回落的实际 variant 可能与请求的 variant 不同（`recordResolvedVariant`），所以按
 * 请求目标比较，而不是按 `held`。
 */

export interface ImageTarget {
    id: number;
    variant: string;
}

/** `loaded` 是否就是当前请求的目标（两者 id 与 variant 都相同）。 */
export function isSameImageTarget(loaded: ImageTarget | null, id: number, variant: string): boolean {
    return loaded !== null && loaded.id === id && loaded.variant === variant;
}
