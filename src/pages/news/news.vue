<template>
    <view class="archive-page min-h-screen page-bg" :style="[pageSafeArea, { paddingBottom: '40px' }]">
        <DetailNavbar :title="t('news.title')" fallback-url="/pages/data/data" />

        <scroll-view
            scroll-y
            class="relative z-10 mt-[var(--navbar-total-height)] h-[calc(100vh-var(--navbar-total-height))]"
            :lower-threshold="120"
            @scrolltolower="loadMore"
        >
            <view class="mx-auto flex max-w-[720px] flex-col px-4 pb-8">
                <NewsGameTabs :tabs="gameTabs" :model-value="game" @update:model-value="selectGame" />

                <ChipRow
                    v-if="kindOptions.length > 1"
                    class="mt-1"
                    :label="t('news.filterKind')"
                    :options="kindOptions"
                    :model-value="kind"
                    nowrap
                    @update:model-value="selectKind"
                />

                <view v-if="loading" class="flex items-center justify-center py-20">
                    <view class="field-loader"></view>
                </view>

                <view
                    v-else-if="error"
                    class="glass-panel mt-3 flex flex-col items-center justify-center px-8 py-14 text-center"
                >
                    <text class="text-xl font-black tracking-[-0.03em] text-[#24262b]">{{ t('news.loadFailed') }}</text>
                    <view class="news-retry mt-4" @click="reload">
                        <text class="news-retry__label">{{ t('news.retry') }}</text>
                    </view>
                </view>

                <view
                    v-else-if="items.length === 0"
                    class="glass-panel mt-3 flex flex-col items-center justify-center px-8 py-14 text-center"
                >
                    <text class="text-xl font-black tracking-[-0.03em] text-[#24262b]">{{ t('news.title') }}</text>
                    <text class="mt-2 block text-sm font-medium leading-6 text-[#8d929c]">{{ t('news.emptyDesc') }}</text>
                </view>

                <template v-else>
                    <view class="mt-3 flex flex-col gap-3">
                        <NewsRow
                            v-for="item in items"
                            :key="item.id"
                            :item="item"
                            :game-name="gameNameOf(item.game)"
                            @select="openNews(item)"
                        />
                    </view>

                    <view class="news-footer">
                        <view v-if="loadingMore" class="news-footer__text">{{ t('news.loadingMore') }}</view>
                        <view v-else-if="moreError" class="news-retry" @click="loadMore">
                            <text class="news-retry__label">{{ t('news.retry') }}</text>
                        </view>
                        <view v-else-if="!hasMore" class="news-footer__text">{{ t('news.noMore') }}</view>
                    </view>
                </template>
            </view>
        </scroll-view>
    </view>
</template>

<script lang="ts" setup>
import { computed, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { onLoad } from '@dcloudio/uni-app';
import DetailNavbar from '@/components/shared/DetailNavbar.vue';
import ChipRow from '@/components/calc/ChipRow.vue';
import NewsGameTabs from '@/components/news/NewsGameTabs.vue';
import NewsRow from '@/components/news/NewsRow.vue';
import { loadNewsPage, type NewsGameInfo, type NewsItem } from '@/services/news/news';
import { usePageSafeArea } from '@/composables/usePageSafeArea';
import { navigateToAuto } from '@/utils/navigation';

const pageSafeArea = usePageSafeArea();
const { t } = useI18n();

/** 每页条数（协议默认 20） */
const PAGE_SIZE = 20;

const items = ref<NewsItem[]>([]);
const games = ref<Record<string, NewsGameInfo>>({});
const total = ref(0);
const loading = ref(true);
const loadingMore = ref(false);
const error = ref(false);
const moreError = ref(false);

/** 空串 = 全部 */
const game = ref('');
/** 空串 = 全部分类（按 kind_txt 文案筛选） */
const kind = ref('');

/** 已见分类池：按作品分桶，切 tab 时能立即给出该作品出现过的分类 */
const kindPool = reactive<Record<string, Set<string>>>({});

const poolOf = (key: string): Set<string> => {
    if (!kindPool[key]) kindPool[key] = new Set();
    return kindPool[key];
};

/** 作品 id 的稳定展示顺序（接口 `games` 的 map 顺序不稳定，不能直接拿来渲染） */
const GAME_ORDER = ['sv', 'lza', 'chp'];
const gameRank = (key: string): number => {
    const i = GAME_ORDER.indexOf(key);
    return i === -1 ? GAME_ORDER.length : i;
};

/** 作品 tab：全部 + 接口 games（作品名来自接口，不硬编码） */
const gameTabs = computed(() => [
    { key: '', name: t('news.tabAll') },
    ...Object.entries(games.value)
        .toSorted(([a], [b]) => gameRank(a) - gameRank(b) || a.localeCompare(b))
        .map(([key, info]) => ({ key, name: info.name })),
]);

/** 当前 tab 可用的分类 chips（含「全部」） */
const kindOptions = computed(() => {
    const set = kindPool[game.value] ?? kindPool[''];
    const kinds = set ? [...set] : [];
    return [{ id: '', label: t('news.tabAll') }, ...kinds.map((k) => ({ id: k, label: k }))];
});

const gameNameOf = (key: string): string | undefined => games.value[key]?.name;

const hasMore = computed(() => nextOffset.value < total.value);

/** 请求序号：筛选项快速切换时丢弃过期响应 */
let requestSeq = 0;

/**
 * 下一页 offset：按**服务端已消费**的条数推进，而不是本地去重后的 items.length ——
 * 否则脏数据被过滤后 offset 原地踏步，滚动到底会反复请求同一页。
 */
const nextOffset = ref(0);

async function fetchPage(reset: boolean): Promise<void> {
    const seq = ++requestSeq;
    if (reset) {
        loading.value = true;
        error.value = false;
        items.value = [];
        total.value = 0;
        nextOffset.value = 0;
    } else {
        loadingMore.value = true;
    }
    moreError.value = false;

    try {
        const res = await loadNewsPage({
            ...(game.value ? { game: game.value } : {}),
            ...(kind.value ? { kind: kind.value } : {}),
            limit: PAGE_SIZE,
            offset: nextOffset.value,
        });
        if (seq !== requestSeq) return;

        if (Object.keys(res.games).length > 0) games.value = res.games;

        // 分类池按 item.game 归桶；「全部」桶并入所有作品出现过的分类
        for (const item of res.items) {
            poolOf(item.game).add(item.kindTxt);
            poolOf('').add(item.kindTxt);
        }

        const seen = new Set(items.value.map((i) => i.id));
        items.value = [...items.value, ...res.items.filter((i) => !seen.has(i.id))];
        total.value = res.total;
        // 空页（服务端数据异常 / 筛选项已无更多）直接终止，避免同一 offset 反复请求
        nextOffset.value = res.items.length === 0 ? res.total : res.offset + res.items.length;
    } catch (err) {
        if (seq !== requestSeq) return;
        console.warn('[news] 列表加载失败', err);
        if (reset) error.value = true;
        else moreError.value = true;
    } finally {
        if (seq === requestSeq) {
            loading.value = false;
            loadingMore.value = false;
        }
    }
}

const reload = (): void => {
    void fetchPage(true);
};

const loadMore = (): void => {
    if (loading.value || loadingMore.value || !hasMore.value) return;
    void fetchPage(false);
};

const selectGame = (key: string): void => {
    if (key === game.value) return;
    game.value = key;
    kind.value = '';
    reload();
};

const selectKind = (value: string | string[]): void => {
    // ChipRow 单选只 emit string；'' 代表「全部分类」
    const key = typeof value === 'string' ? value : '';
    if (key === kind.value) return;
    kind.value = key;
    reload();
};

/**
 * 打开新闻。H5 直接外链官方详情页；小程序 / App 进内嵌详情（rich-text）。
 */
const openNews = (item: NewsItem): void => {
    // #ifdef H5
    window.open(item.url, '_blank', 'noopener');
    // #endif
    // #ifndef H5
    // 详情接口不带作品中文名，列表页把已加载的 games 名称带过去
    const gameLabel = games.value[item.game]?.name ?? '';
    navigateToAuto(
        `/pages/news/news-detail?id=${encodeURIComponent(item.id)}&game=${encodeURIComponent(gameLabel)}`,
    );
    // #endif
};

onLoad(() => {
    void fetchPage(true);
});
</script>

<style lang="scss" scoped>
.news-retry {
    padding: 8px 22px;
    border-radius: 999px;
    background: #1e5fc2;

    &:active {
        opacity: 0.8;
    }
}

.news-retry__label {
    font-size: 13px;
    font-weight: 800;
    color: #fff;
}

.news-footer {
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: 44px;
    padding-top: 14px;
}

.news-footer__text {
    font-size: 12px;
    font-weight: 600;
    color: #8d929c;
}
</style>
