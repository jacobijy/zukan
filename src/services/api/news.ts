/**
 * 游戏新闻 API 客户端（**公开匿名**，无需 token）。
 *
 * 端点（`/api/v1` 前缀由 rest 统一补）：
 * - GET /news?game=&kind=&limit=&offset=  新闻列表（start_at 降序）
 * - GET /news/:id                        单条 + 正文（小程序内嵌用）
 *
 * 数据来自三款在运营作品官方新闻站的构建期快照，非实时抓取。
 * 协议权威见 docs/features/news.md。
 */

import { rest } from '@/services/http';

/** 新闻条目（列表 / 详情共用部分） */
export interface NewsItem {
    /** `<game>-<源站数字 id>`，稳定，可直接做列表 key 与详情请求 */
    id: string;
    /** sv / lza / chp */
    game: string;
    title: string;
    /** 源站分类码（字符串）；跨游戏含义不同，不要跨游戏解释 */
    kind: string;
    /** 分类显示文案（筛选用它） */
    kindTxt: string;
    isImportant: boolean;
    /** 官方详情页绝对地址 */
    url: string;
    /** 横幅图绝对地址；可能为 null */
    bannerUrl?: string;
    /** 展示 / 活动开始时间（Unix 秒） */
    startAt: number;
    /** 展示结束时间；朱紫 / Z-A 恒为 null，不要用它过滤列表 */
    endAt: number | null;
    /** 源站发布时间；仅 Champions 提供 */
    publishedAt: number | null;
    lang: string;
}

/** 作品元信息（响应顶层 `games`，前端不要硬编码作品名） */
export interface NewsGameInfo {
    name: string;
    source: string;
}

export interface NewsList {
    /** 快照生成时刻（Unix 秒） */
    updatedAt: number;
    /** 当前筛选条件下的总数 */
    total: number;
    limit: number;
    offset: number;
    games: Record<string, NewsGameInfo>;
    items: NewsItem[];
}

export interface NewsDetail extends NewsItem {
    /** 已按白名单清洗，可直接交给 `<rich-text>` */
    bodyHtml: string;
    /** 纯文本正文（rich-text 不可用时的回退） */
    bodyText: string;
    images: string[];
}

// ── 脏数据防御：必要字段缺失 / 类型不符的整条丢弃 ──

interface RawItem {
    id?: unknown;
    game?: unknown;
    title?: unknown;
    kind?: unknown;
    kind_txt?: unknown;
    is_important?: unknown;
    url?: unknown;
    banner_url?: unknown;
    start_at?: unknown;
    end_at?: unknown;
    published_at?: unknown;
    lang?: unknown;
}

interface RawDetail extends RawItem {
    body_html?: unknown;
    body_text?: unknown;
    images?: unknown;
}

interface RawList {
    updated_at?: unknown;
    total?: unknown;
    limit?: unknown;
    offset?: unknown;
    games?: unknown;
    items?: unknown;
}

const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isString = (v: unknown): v is string => typeof v === 'string';
const isNonEmptyString = (v: unknown): v is string => isString(v) && v.length > 0;
const isNullableNumber = (v: unknown): v is number | null =>
    v === null || (typeof v === 'number' && Number.isFinite(v));

function toGames(raw: unknown): Record<string, NewsGameInfo> {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
    const out: Record<string, NewsGameInfo> = {};
    for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
        if (!key || typeof value !== 'object' || value === null) continue;
        const { name, source } = value as { name?: unknown; source?: unknown };
        if (isNonEmptyString(name) && isNonEmptyString(source)) out[key] = { name, source };
    }
    return out;
}

function toItem(raw: RawItem): NewsItem | null {
    const { id, game, title, kind, kind_txt, is_important, url, banner_url, start_at, end_at, published_at, lang } =
        raw;
    if (
        !isNonEmptyString(id) ||
        !isNonEmptyString(game) ||
        !isNonEmptyString(title) ||
        !isString(kind) ||
        !isString(kind_txt) ||
        typeof is_important !== 'boolean' ||
        !isNonEmptyString(url) ||
        !isFiniteNumber(start_at) ||
        !isNullableNumber(end_at) ||
        !isNullableNumber(published_at) ||
        !isString(lang)
    ) {
        return null;
    }
    if (banner_url !== undefined && banner_url !== null && !isString(banner_url)) return null;
    return {
        id,
        game,
        title,
        kind,
        kindTxt: kind_txt,
        isImportant: is_important,
        url,
        ...(isNonEmptyString(banner_url) ? { bannerUrl: banner_url } : {}),
        startAt: start_at,
        endAt: end_at,
        publishedAt: published_at,
        lang,
    };
}

export interface ListNewsParams {
    game?: string;
    /** 分类显示文案（`kindTxt`） */
    kind?: string;
    limit?: number;
    offset?: number;
}

/** 拉取新闻列表一页。非法参数由服务端判 400，前端不做本地校验。 */
export async function listNews(params: ListNewsParams = {}): Promise<NewsList> {
    const { game, kind, limit = 20, offset = 0 } = params;
    const query: string[] = [`limit=${limit}`, `offset=${offset}`];
    if (game) query.push(`game=${encodeURIComponent(game)}`);
    if (kind) query.push(`kind=${encodeURIComponent(kind)}`);

    const res = await rest.get<RawList>(`/news?${query.join('&')}`);
    const rawItems = Array.isArray(res?.items) ? (res.items as RawItem[]) : [];
    return {
        updatedAt: isFiniteNumber(res?.updated_at) ? res.updated_at : 0,
        total: isFiniteNumber(res?.total) ? res.total : rawItems.length,
        limit: isFiniteNumber(res?.limit) ? res.limit : limit,
        offset: isFiniteNumber(res?.offset) ? res.offset : offset,
        games: toGames(res?.games),
        items: rawItems.map(toItem).filter((x): x is NewsItem => x !== null),
    };
}

/**
 * 拉取单条新闻详情。
 * 400 / 404（id 不存在或格式非法）由 `RestRequestError` 抛出，调用方降级。
 */
export async function getNews(id: string): Promise<NewsDetail> {
    const res = await rest.get<RawDetail>(`/news/${encodeURIComponent(id)}`);
    const item = toItem(res ?? {});
    if (!item) throw new Error('INVALID_NEWS_DETAIL');

    return {
        ...item,
        bodyHtml: isString(res.body_html) ? res.body_html : '',
        bodyText: isString(res.body_text) ? res.body_text : '',
        images: Array.isArray(res.images) ? res.images.filter((x): x is string => isString(x) && x.length > 0) : [],
    };
}
