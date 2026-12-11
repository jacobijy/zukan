<template>
    <view class="pub-actions" :class="{ 'pub-actions--unlisted': state?.status === 'unlisted' }">
        <view v-if="loading" class="pub-actions__note">
            <text>{{ t('community.publicationLoading') }}</text>
        </view>

        <view v-else-if="error" class="pub-actions__note pub-actions__note--error">
            <text>{{ t('community.publicationError') }}</text>
            <text class="pub-actions__link" @click="emit('retry')">{{ t('community.errorRetry') }}</text>
        </view>

        <template v-else-if="!state">
            <view class="pub-actions__copy">
                <text class="pub-actions__title">{{ t('community.publish') }}</text>
                <text class="pub-actions__desc">
                    {{ publishable ? t('community.publishContent') : t('community.publishEmpty') }}
                </text>
            </view>
            <button class="pub-actions__btn pub-actions__btn--primary" :disabled="!publishable" @click="askPublish">
                {{ t('community.publish') }}
            </button>
        </template>

        <template v-else>
            <view class="pub-actions__copy">
                <text class="pub-actions__title">
                    {{ state.status === 'listed' ? t('community.publishedStatus') : t('community.unlistedStatus') }}
                </text>
                <text class="pub-actions__desc">
                    {{ state.status === 'listed' ? metaText : t('community.unpublishContent') }}
                </text>
            </view>
            <view class="pub-actions__buttons">
                <button
                    v-if="state.status === 'listed'"
                    class="pub-actions__btn pub-actions__btn--ghost"
                    @click="emit('view')"
                >
                    {{ t('community.viewPublic') }}
                </button>
                <button class="pub-actions__btn pub-actions__btn--ghost" @click="emit('sync')">
                    {{ t('community.sync') }}
                </button>
                <button
                    v-if="state.status === 'listed'"
                    class="pub-actions__btn pub-actions__btn--danger"
                    @click="askUnpublish"
                >
                    {{ t('community.unpublish') }}
                </button>
                <button v-else class="pub-actions__btn pub-actions__btn--primary" :disabled="!publishable" @click="askPublish">
                    {{ t('community.republish') }}
                </button>
            </view>
        </template>
    </view>
</template>

<script lang="ts" setup>
/**
 * 发布状态条（观察模式）：负责状态展示与二次确认，不持有网络状态。
 *
 * - 首次发布 / 重新发布：居中确认，说明公开范围；
 * - 下架：原生二次确认；
 * - 同步更新：不二次确认（文案已明确覆盖公开版本）。
 */
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { interp } from '@/services/i18n/ui-i18n';
import type { PublicationState } from '@/services/teams/community';

const props = withDefaults(
    defineProps<{
        state: PublicationState | null;
        loading?: boolean;
        error?: boolean;
        /** 队伍是否可发布（已保存且至少一名成员） */
        publishable?: boolean;
    }>(),
    { loading: false, error: false, publishable: false },
);

const emit = defineEmits<{
    publish: [];
    sync: [];
    unpublish: [];
    view: [];
    retry: [];
}>();

const { t } = useI18n();

const metaText = computed(() => {
    const current = props.state;
    if (!current) return '';
    const time = current.contentUpdatedAt.replace('T', ' ').slice(0, 16) + ' UTC';
    const rating =
        current.rating.avgTenths === null
            ? t('community.noRating')
            : `${(current.rating.avgTenths / 10).toFixed(1)} · ${interp('community.ratingCount', {
                  count: current.rating.count,
              })}`;
    return `${rating} · ${interp('community.commentsCount', { count: current.commentCount })} · ${interp(
        'community.contentUpdated',
        { time },
    )}`;
});

async function confirm(title: string, content: string): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
        uni.showModal({
            title,
            content,
            confirmText: t('common.confirm'),
            cancelText: t('common.cancel'),
            success: (res) => resolve(!!res.confirm),
            fail: () => resolve(false),
        });
    });
}

async function askPublish(): Promise<void> {
    if (!props.publishable) return;
    if (await confirm(t('community.publishTitle'), t('community.publishContent'))) emit('publish');
}

async function askUnpublish(): Promise<void> {
    if (await confirm(t('community.unpublishTitle'), t('community.unpublishContent'))) emit('unpublish');
}
</script>

<style lang="scss" scoped>
.pub-actions {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 14px;
    border: 1.5px solid rgba(244, 183, 64, 0.35);
    border-radius: 16px;
    background: #fffaf0;
}

.pub-actions--unlisted {
    border-color: #e5e7ee;
    background: #f7f8fa;
}

.pub-actions__copy {
    display: flex;
    flex-direction: column;
    gap: 3px;
}

.pub-actions__title {
    font-size: 13px;
    font-weight: 800;
    color: #24262b;
}

.pub-actions__desc {
    font-size: 11px;
    font-weight: 600;
    line-height: 1.5;
    color: #8d929c;
}

.pub-actions__buttons {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
}

.pub-actions__btn {
    height: 34px;
    margin: 0;
    padding: 0 14px;
    border-radius: 10px;
    font-size: 12px;
    font-weight: 800;

    &::after {
        border: none !important;
    }
}

.pub-actions__btn--primary {
    color: #ffffff;
    background: linear-gradient(135deg, #ff8a7e, #e04f47);
}

.pub-actions__btn--ghost {
    color: #5d6470;
    background: #ffffff;
    border: 1.5px solid #e2e5eb;
}

.pub-actions__btn--danger {
    color: #d33b32;
    background: #fff6f5;
    border: 1.5px solid rgba(211, 59, 50, 0.22);
}

.pub-actions__note {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    font-size: 12px;
    font-weight: 700;
    color: #9aa0ab;
}

.pub-actions__note--error {
    color: #d33b32;
}

.pub-actions__link {
    color: #e04f47;
    text-decoration: underline;
}
</style>
