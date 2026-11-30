<template>
    <!-- 新闻卡：彩色头部条（分类文案 + 作品名）→ 白卡正文（标题 → banner → 日期）。
         对齐旧公告卡的视觉语言，头部色相按作品区分。 -->
    <view class="news-card" @click="emit('select')">
        <view class="news-card__flag" v-if="item.isImportant">
            <text class="news-card__flag-mark">!</text>
        </view>

        <view
            class="news-card__header"
            :class="[`news-card__header--${accent}`, { 'news-card__header--flagged': item.isImportant }]"
        >
            <text class="news-card__kind">{{ item.kindTxt || t('news.kindFallback') }}</text>
            <text v-if="gameName" class="news-card__game">{{ gameName }}</text>
        </view>

        <view class="news-card__body">
            <text class="news-card__title">{{ item.title }}</text>

            <view v-if="item.bannerUrl" class="news-card__banner-wrap">
                <image
                    :src="item.bannerUrl"
                    mode="widthFix"
                    class="news-card__banner"
                    @error="bannerFailed = true"
                />
                <view v-if="!bannerFailed" class="news-card__banner-note">
                    <text class="news-card__banner-note-text">{{ t('news.bannerNote') }}</text>
                </view>
            </view>

            <text class="news-card__date">{{ dateLabel }}</text>
        </view>
    </view>
</template>

<script lang="ts" setup>
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import type { NewsItem } from '@/services/news/news';
import { formatNewsDate } from '@/utils/newsDate';

const props = defineProps<{
    item: NewsItem;
    /** 当前作品名（来自接口 `games`）；「全部」tab 下用于标识来源 */
    gameName?: string;
}>();

const emit = defineEmits<{ select: [] }>();

const { t } = useI18n();

/** 头部色相：按作品区分（未知作品回落青绿） */
const ACCENTS = new Set(['sv', 'lza', 'chp']);
const accent = computed(() => (ACCENTS.has(props.item.game) ? props.item.game : 'default'));

// 换条目时重置 banner 加载失败标记（列表复用组件实例）
const bannerFailed = ref(false);
watch(
    () => props.item.id,
    () => {
        bannerFailed.value = false;
    },
);

/** 日期按 +08:00 展示（与官方中文站口径一致，不随设备时区漂移） */
const dateLabel = computed(() => formatNewsDate(props.item.startAt));
</script>

<style lang="scss" scoped>
.news-card {
    position: relative;
    border-radius: 18px;
    background: #fff;
    border: 1px solid rgba(48, 55, 72, 0.08);
    box-shadow: 0 10px 26px rgba(48, 55, 72, 0.08);
    transition: transform 0.18s ease;

    &:active {
        transform: scale(0.985);
    }
}

.news-card__flag {
    position: absolute;
    left: -7px;
    top: -7px;
    z-index: 2;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 30px;
    height: 30px;
    background: #e8574d;
    border-radius: 999px;
    transform: rotate(-8deg);
    box-shadow: 0 2px 8px rgba(232, 87, 77, 0.45);
}

.news-card__flag-mark {
    color: #fff;
    font-size: 19px;
    font-weight: 900;
    line-height: 1;
}

.news-card__header {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0 14px;
    min-height: 40px;
    background: #63c1b4;
    border-radius: 17px 17px 0 0;
}

.news-card__header--sv {
    background: #d9534f;
}

.news-card__header--lza {
    background: #3b7dc4;
}

.news-card__header--chp {
    background: #8a5fc4;
}

/* 重要卡左上角感叹号探出边框，头部条让出位置 */
.news-card__header--flagged {
    padding-left: 30px;
}

.news-card__kind {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 15px;
    font-weight: 800;
    color: #fff;
}

.news-card__game {
    flex-shrink: 0;
    margin-left: auto;
    padding: 2px 8px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.22);
    font-size: 11px;
    font-weight: 700;
    color: rgba(255, 255, 255, 0.95);
}

.news-card__body {
    padding: 12px 14px 10px;
}

.news-card__title {
    display: block;
    font-size: 15px;
    font-weight: 700;
    line-height: 1.35;
    color: #24262b;
}

.news-card__banner-wrap {
    position: relative;
    margin-top: 10px;
    overflow: hidden;
    border-radius: 10px;
}

.news-card__banner {
    display: block;
    width: 100%;
}

.news-card__banner-note {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    padding: 26px 10px 7px;
    background: linear-gradient(to top, rgba(12, 18, 28, 0.72), rgba(12, 18, 28, 0));
}

.news-card__banner-note-text {
    font-size: 11px;
    font-weight: 600;
    color: rgba(255, 255, 255, 0.94);
    text-shadow: 0 1px 2px rgba(0, 0, 0, 0.4);
}

.news-card__date {
    display: block;
    margin-top: 10px;
    text-align: right;
    font-size: 12px;
    font-weight: 600;
    color: #8d929c;
}
</style>
