/**
 * 公开队伍链接生成（只含 publication id，不含私人 team id / payload）。
 *
 * - 站内跳转 / 小程序分享路径：`publicTeamRoute()`，形如
 *   `/pages/community/team-detail?id=<id>`。
 * - H5 对外 URL：`publicTeamUrl()`。origin 优先取 `VITE_PUBLIC_APP_URL`
 *   （生产必填、末尾无斜杠）；开发缺省回落 H5 的 `window.location.origin`。
 *   非 H5 不读取 `window`，未配置时退回站内路径。
 *
 * uni-app H5 默认使用 hash 路由，因此外部链接由 `origin + '/#' + 站内路径`
 * 组成；若未来切换 history 模式，这里需要同步调整。
 */

const DETAIL_ROUTE = '/pages/community/team-detail';

/** 站内路由 / 小程序分享 path（总是以 `/pages/` 开头）。 */
export function publicTeamRoute(publicationId: string): string {
    return `${DETAIL_ROUTE}?id=${encodeURIComponent(publicationId)}`;
}

function configuredOrigin(): string | null {
    const raw = (import.meta.env.VITE_PUBLIC_APP_URL ?? '') as string;
    const trimmed = raw.trim().replace(/\/+$/, '');
    return trimmed.length > 0 ? trimmed : null;
}

/** 仅 H5：开发期未配置 origin 时用当前站点。其它平台不访问 window。 */
function runtimeOrigin(): string | null {
    // #ifdef H5
    if (typeof window !== 'undefined' && typeof window.location?.origin === 'string') {
        return window.location.origin.replace(/\/+$/, '');
    }
    // #endif
    return null;
}

/**
 * 可复制的公开链接：配置了公开 origin 的平台（含小程序内分享 H5 链接）优先；
 * 否则 H5 用当前 origin；再否则返回站内路由。
 */
export function publicTeamUrl(publicationId: string): string {
    const route = publicTeamRoute(publicationId);
    const origin = configuredOrigin() ?? runtimeOrigin();
    return origin ? `${origin}/#${route}` : route;
}
