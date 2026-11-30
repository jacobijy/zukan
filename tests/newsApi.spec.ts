/**
 * 游戏新闻 API 客户端用例（`src/services/api/news.ts`）
 *
 * stub uni.request 捕获 options，验证：
 * - 路径 /api/v1/news，game/kind/limit/offset query（中文分类需 URL 编码）；
 * - 公开匿名（不带 Authorization）；
 * - snake_case → camelCase、可选字段缺省省略、脏条目过滤；
 * - 详情正文 / 图片解析，必要字段缺失时抛错。
 */
import { beforeEach, expect, it, vi } from 'vitest';

interface Captured {
    url: string;
    method: string;
    header: Record<string, string>;
}
let captured: Captured | null = null;
let response: { statusCode: number; data: unknown } = { statusCode: 200, data: {} };

vi.stubGlobal('uni', {
    request(opts: Captured & { success: (r: { statusCode: number; data: unknown }) => void }) {
        captured = { url: opts.url, method: opts.method, header: opts.header };
        opts.success({ statusCode: response.statusCode, data: response.data });
    },
});

import { getNews, listNews } from '@/services/api/news';

const fullItem = {
    id: 'sv-490',
    game: 'sv',
    title: '【预告】波荡水＆铁斑叶即将再次登场！',
    kind: '1',
    kind_txt: '太晶团体战',
    is_important: false,
    url: 'https://sv-news.pokemon.co.jp/sc/page/490.html',
    banner_url: 'https://sv-news.pokemon.co.jp/sc/page/banner/9.jpg',
    start_at: 1795737600,
    end_at: null,
    published_at: null,
    lang: 'zh-Hans',
};

const games = {
    sv: { name: '宝可梦 朱／紫', source: 'https://sv-news.pokemon.co.jp/sc/' },
    lza: { name: '宝可梦传说 Z-A', source: 'https://plza-news.pokemon-home.com/sc/' },
};

beforeEach(() => {
    captured = null;
    response = { statusCode: 200, data: {} };
});

it('GET /news 带 limit/offset/game/kind，且不带鉴权头', async () => {
    response.data = { updated_at: 1, total: 0, limit: 20, offset: 0, games, items: [] };
    await listNews({ game: 'sv', kind: '太晶团体战', limit: 20, offset: 40 });

    expect(captured!.method).toBe('GET');
    expect(captured!.url).toContain('/api/v1/news?limit=20&offset=40');
    expect(captured!.url).toContain('game=sv');
    expect(captured!.url).toContain(`kind=${encodeURIComponent('太晶团体战')}`);
    expect(captured!.header.Authorization).toBeUndefined();
});

it('snake_case 响应转成 camelCase，games 原样带回', async () => {
    response.data = { updated_at: 1796006685, total: 523, limit: 20, offset: 0, games, items: [fullItem] };
    const list = await listNews();

    expect(list.updatedAt).toBe(1796006685);
    expect(list.total).toBe(523);
    expect(list.games).toEqual(games);
    expect(list.items).toEqual([
        {
            id: fullItem.id,
            game: fullItem.game,
            title: fullItem.title,
            kind: fullItem.kind,
            kindTxt: fullItem.kind_txt,
            isImportant: false,
            url: fullItem.url,
            bannerUrl: fullItem.banner_url,
            startAt: fullItem.start_at,
            endAt: null,
            publishedAt: null,
            lang: 'zh-Hans',
        },
    ]);
});

it('可选字段缺省时整个省略（不出现 undefined key）', async () => {
    response.data = { total: 1, items: [{ ...fullItem, banner_url: null }] };
    const item = (await listNews()).items[0]!;
    expect(item).not.toHaveProperty('bannerUrl');
    expect(Object.keys(item).toSorted()).toEqual(
        [
            'endAt',
            'game',
            'id',
            'isImportant',
            'kind',
            'kindTxt',
            'lang',
            'publishedAt',
            'startAt',
            'title',
            'url',
        ].toSorted(),
    );
});

it('脏条目（必要字段缺失 / 类型不符）过滤掉', async () => {
    response.data = {
        total: 5,
        items: [
            fullItem,
            { ...fullItem, id: '' },
            { ...fullItem, url: 42 },
            { ...fullItem, is_important: 'yes' },
            { ...fullItem, start_at: null },
        ],
    };
    expect((await listNews()).items).toHaveLength(1);
});

it('items 不是数组时降级为空列表', async () => {
    response.data = { total: 0, items: null };
    const list = await listNews();
    expect(list.items).toEqual([]);
    expect(list.total).toBe(0);
    expect(list.games).toEqual({});
});

it('详情解析正文 / 图片；id 不存在时抛 RestRequestError', async () => {
    response.data = {
        ...fullItem,
        body_html: '<p>正文</p>',
        body_text: '正文',
        images: ['https://sv-news.pokemon.co.jp/sc/page/a.jpg', '', 42],
    };
    const detail = await getNews('sv-490');
    expect(captured!.url).toContain('/api/v1/news/sv-490');
    expect(detail.bodyHtml).toBe('<p>正文</p>');
    expect(detail.bodyText).toBe('正文');
    expect(detail.images).toEqual(['https://sv-news.pokemon.co.jp/sc/page/a.jpg']);

    response = { statusCode: 404, data: { error: 'not found', code: 'NOT_FOUND' } };
    await expect(getNews('nope')).rejects.toMatchObject({ name: 'RestRequestError', statusCode: 404 });
});

it('详情必要字段缺失时抛错，交给页面降级', async () => {
    response.data = { id: 'sv-490' };
    await expect(getNews('sv-490')).rejects.toThrow('INVALID_NEWS_DETAIL');
});
