<template>
    <view class="rating-entry">
        <StarPicker :model-value="displayStars" :size="26" :disabled="saving" @update:model-value="onPick" />
        <text class="rating-entry__prompt">{{ prompt }}</text>
    </view>
</template>

<script lang="ts" setup>
/**
 * 评论区评分入口：整行 5 颗可点星 + 下一行提示。
 *
 * 点星时先立刻点亮到该星（预览），约 320ms 后再弹原生确认框「提交 N 星评分？」：
 * 登录用户确认后提交；游客点星同样先预览，再打开登录层。
 */
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import StarPicker from '@/components/community/StarPicker.vue';
import { interp } from '@/services/i18n/ui-i18n';

const props = withDefaults(
    defineProps<{
        /** 当前用户评分（十分之一星）；null = 未评分 */
        ratingTenths: number | null;
        prompt: string;
        /** 已登录且非作者；false 时点星改为登录 */
        confirmable?: boolean;
        saving?: boolean;
    }>(),
    { confirmable: false, saving: false },
);

const emit = defineEmits<{ rate: [stars: number]; login: [] }>();

const { t } = useI18n();

/** 已保存的评分（历史 4.3 星按四舍五入展示 4 颗）。 */
const savedStars = computed<number | null>(() => {
    const tenths = props.ratingTenths;
    if (tenths === null || tenths <= 0) return null;
    return Math.max(1, Math.min(5, Math.round(tenths / 10)));
});

/** 点星预览：先点亮，再延迟弹确认。 */
const previewStars = ref<number | null>(null);
const displayStars = computed(() => previewStars.value ?? savedStars.value);

let modalTimer: ReturnType<typeof setTimeout> | null = null;
let resetTimer: ReturnType<typeof setTimeout> | null = null;

function clearTimers(): void {
    if (modalTimer !== null) clearTimeout(modalTimer);
    if (resetTimer !== null) clearTimeout(resetTimer);
    modalTimer = null;
    resetTimer = null;
}

/** 保存成功后 rating 变化会清预览；失败时兜底清掉，避免一直显示未保存的星。 */
function resetPreviewLater(): void {
    if (resetTimer !== null) clearTimeout(resetTimer);
    resetTimer = setTimeout(() => {
        resetTimer = null;
        previewStars.value = null;
    }, 3000);
}

watch(
    () => props.ratingTenths,
    () => {
        previewStars.value = null;
    },
);

onBeforeUnmount(clearTimers);

function onPick(stars: number): void {
    if (props.saving) return;
    clearTimers();
    previewStars.value = stars;

    modalTimer = setTimeout(() => {
        modalTimer = null;
        if (!props.confirmable) {
            previewStars.value = null;
            emit('login');
            return;
        }
        uni.showModal({
            title: t('community.confirmRatingTitle'),
            content: interp('community.confirmRatingContent', { count: stars }),
            confirmText: t('common.confirm'),
            cancelText: t('common.cancel'),
            success: (res) => {
                if (res.confirm) {
                    emit('rate', stars);
                    resetPreviewLater();
                } else {
                    previewStars.value = null;
                }
            },
            fail: () => {
                previewStars.value = null;
            },
        });
    }, 320);
}
</script>

<style lang="scss" scoped>
.rating-entry {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 5px;
    padding: 8px 6px 6px;
    border-radius: 12px;
    background: #f7f8fa;
}

.rating-entry__prompt {
    overflow: hidden;
    font-size: 11px;
    font-weight: 700;
    color: #5d6470;
    text-align: center;
    text-overflow: ellipsis;
    white-space: nowrap;
}
</style>
