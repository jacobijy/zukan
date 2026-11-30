<template>
    <view class="archive-page min-h-screen page-bg" :style="[pageSafeArea, { paddingBottom: '40px' }]">
        <DetailNavbar :title="t('news.detailTitle')" fallback-url="/pages/news/news" />

        <scroll-view
            scroll-y
            class="relative z-10 mt-[var(--navbar-total-height)] h-[calc(100vh-var(--navbar-total-height))]"
        >
            <view class="mx-auto flex max-w-[720px] flex-col px-4 pb-8 pt-1">
                <view v-if="loading" class="flex items-center justify-center py-20">
                    <view class="field-loader"></view>
                </view>

                <view
                    v-else-if="error || !detail"
                    class="glass-panel mt-3 flex flex-col items-center justify-center px-8 py-14 text-center"
                >
                    <text class="text-xl font-black tracking-[-0.03em] text-[#24262b]">{{ t('news.loadFailed') }}</text>
                    <view class="news-retry mt-4" @click="fetchDetail">
                        <text class="news-retry__label">{{ t('news.retry') }}</text>
                    </view>
                </view>

                <template v-else>
                    <view class="glass-panel mt-3 px-4 py-4">
                        <view class="news-detail__head">
                            <text class="news-detail__kind">{{ detail.kindTxt || t('news.kindFallback') }}</text>
                            <text v-if="gameName" class="news-detail__game">{{ gameName }}</text>
                        </view>
                        <text class="news-detail__title">{{ detail.title }}</text>
                        <text class="news-detail__date">{{ dateLabel }}</text>

                        <image
                            v-if="detail.bannerUrl"
                            :src="detail.bannerUrl"
                            mode="widthFix"
                            class="news-detail__banner"
                        />
                    </view>

                    <view class="glass-panel mt-3 px-4 py-4">
                        <rich-text v-if="detail.bodyHtml" class="news-detail__body" :nodes="detail.bodyHtml"></rich-text>
                        <text v-else-if="detail.bodyText" class="news-detail__body-text">{{ detail.bodyText }}</text>
                        <text v-else class="news-detail__body-text">{{ t('news.bodyEmpty') }}</text>
                    </view>

                    <view class="news-detail__open" @click="openOriginal">
                        <text class="news-detail__open-label">{{ t('news.openOriginal') }}</text>
                    </view>
                </template>
            </view>
        </scroll-view>
    </view>
</template>

<script lang="ts" setup>
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { onLoad } from '@dcloudio/uni-app';
import DetailNavbar from '@/components/shared/DetailNavbar.vue';
import { loadNewsDetail, type NewsDetail } from '@/services/news/news';
import { usePageSafeArea } from '@/composables/usePageSafeArea';
import { formatNewsDate } from '@/utils/newsDate';

const pageSafeArea = usePageSafeArea();
const { t } = useI18n();

const detail = ref<NewsDetail | null>(null);
const loading = ref(true);
const error = ref(false);

let newsId = '';

/** 作品中文名由列表页随 query 带入（详情接口不返回 games） */
const gameName = ref('');
const dateLabel = computed(() => (detail.value ? formatNewsDate(detail.value.startAt) : ''));

async function fetchDetail(): Promise<void> {
    if (!newsId) return;
    loading.value = true;
    error.value = false;
    try {
        detail.value = await loadNewsDetail(newsId);
    } catch (err) {
        console.warn('[news] 详情加载失败', err);
        error.value = true;
    } finally {
        loading.value = false;
    }
}

/** 打开官方原文。小程序不支持外链网页时复制链接。 */
const openOriginal = (): void => {
    const url = detail.value?.url;
    if (!url) return;
    // #ifdef H5
    window.open(url, '_blank', 'noopener');
    // #endif
    // #ifndef H5
    uni.setClipboardData({
        data: url,
        success: () => {
            uni.showToast({ title: t('news.linkCopied'), icon: 'none' });
        },
    });
    // #endif
};

onLoad((query) => {
    const id = typeof query?.id === 'string' ? query.id : '';
    gameName.value = typeof query?.game === 'string' ? decodeURIComponent(query.game) : '';
    if (!id) {
        loading.value = false;
        error.value = true;
        return;
    }
    newsId = decodeURIComponent(id);
    void fetchDetail();
});
</script>

<style lang="scss" scoped>
.news-detail__head {
    display: flex;
    align-items: center;
    gap: 8px;
}

.news-detail__kind {
    padding: 3px 10px;
    border-radius: 999px;
    background: rgba(30, 95, 194, 0.12);
    font-size: 12px;
    font-weight: 800;
    color: #1e5fc2;
}

.news-detail__game {
    margin-left: auto;
    font-size: 12px;
    font-weight: 700;
    color: #8d929c;
}

.news-detail__title {
    display: block;
    margin-top: 10px;
    font-size: 19px;
    font-weight: 900;
    line-height: 1.35;
    letter-spacing: -0.02em;
    color: #24262b;
}

.news-detail__date {
    display: block;
    margin-top: 6px;
    font-size: 12px;
    font-weight: 600;
    color: #8d929c;
}

.news-detail__banner {
    display: block;
    width: 100%;
    margin-top: 12px;
    border-radius: 12px;
    overflow: hidden;
}

.news-detail__body {
    display: block;
    font-size: 14px;
    line-height: 1.75;
    color: #3a3e47;
    word-break: break-word;
}

.news-detail__body-text {
    display: block;
    white-space: pre-wrap;
    font-size: 14px;
    line-height: 1.75;
    color: #3a3e47;
}

.news-detail__open {
    display: flex;
    align-items: center;
    justify-content: center;
    margin-top: 14px;
    padding: 12px;
    border-radius: 14px;
    background: #1e5fc2;

    &:active {
        opacity: 0.85;
    }
}

.news-detail__open-label {
    font-size: 14px;
    font-weight: 800;
    color: #fff;
}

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
</style>
