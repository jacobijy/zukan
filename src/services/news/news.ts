/**
 * 「游戏新闻」编排：列表分页 + 详情会话缓存。
 *
 * 列表由页面按 `(game, kind, offset)` 自行分页；这里只做薄封装与详情去重 ——
 * 同一 id 的正文重复请求会被合并，失败清缓存便于重试。
 * 协议与字段语义见 docs/features/news.md。
 */
import { newsApi } from '@/services/api';
import type { ListNewsParams, NewsDetail, NewsGameInfo, NewsItem, NewsList } from '@/services/api/news';

export type { ListNewsParams, NewsDetail, NewsGameInfo, NewsItem, NewsList };

/** 拉取一页新闻列表（不缓存：分页 / 筛选组合由页面持有） */
export function loadNewsPage(params: ListNewsParams = {}): Promise<NewsList> {
    return newsApi.listNews(params);
}

/** 详情会话缓存：id → inflight / 已完成 promise */
const detailCache = new Map<string, Promise<NewsDetail>>();

/** 拉取单条详情（并发同 id 去重；失败清缓存，下次可重试） */
export function loadNewsDetail(id: string): Promise<NewsDetail> {
    const cached = detailCache.get(id);
    if (cached) return cached;

    const promise = newsApi.getNews(id);
    detailCache.set(id, promise);
    promise.catch(() => {
        if (detailCache.get(id) === promise) detailCache.delete(id);
    });
    return promise;
}

/** 清详情缓存（仅测试 / 排障使用；正文按会话缓存即可） */
export function clearNewsDetailCache(): void {
    detailCache.clear();
}
