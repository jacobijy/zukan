/**
 * 当前登录用户的生效展示昵称（社区里的公开作者名）。
 *
 * 后端没有资料读取端点：昵称随登录响应下发，本模块只负责本机缓存。
 * 修改昵称的网络请求在 `services/api/auth.ts`，登出时由 `useLogout()` 显式清理。
 */

const STORAGE_KEY = 'zukan_display_name';

/** 读取已缓存的生效展示昵称；没有或存储异常时返回空字符串。 */
export function getDisplayName(): string {
    try {
        const raw = uni.getStorageSync(STORAGE_KEY) as unknown;
        return typeof raw === 'string' ? raw : '';
    } catch {
        return '';
    }
}

/** 写入昵称；null 或空字符串清除缓存。 */
export function setDisplayName(name: string | null): void {
    try {
        if (name) uni.setStorageSync(STORAGE_KEY, name);
        else uni.removeStorageSync(STORAGE_KEY);
    } catch (err) {
        console.warn('[profile] 写入展示昵称失败', err);
    }
}

export function clearDisplayName(): void {
    setDisplayName(null);
}
