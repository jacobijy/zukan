<template>
    <view class="rating-composer">
        <view class="rating-composer__head">
            <text class="rating-composer__label">{{ t('community.yourRating') }}</text>
            <text class="rating-composer__value">{{ draftText }}</text>
        </view>

        <StarRatingInput
            v-model="draft"
            :disabled="disabled || saving"
            @update:model-value="onInput"
            @interact="touched = true"
        />

        <view class="rating-composer__actions">
            <button class="rating-composer__cancel" :disabled="!touched || saving" @click="onReset">
                {{ t('common.cancel') }}
            </button>
            <button
                class="rating-composer__save"
                :class="{ 'rating-composer__save--busy': saving }"
                :disabled="!touched || saving || disabled"
                @click="onSave"
            >
                {{ saving ? t('community.saving') : t('community.saveRating') }}
            </button>
        </view>

        <text v-if="error" class="rating-composer__error">{{ error }}</text>
    </view>
</template>

<script lang="ts" setup>
/**
 * 评分编辑器：本地草稿与服务器值分离，只有点击「保存评分」才 emit 最终整数。
 *
 * - `0` 是合法的 0.0 星：即使当前无评分，只要用户交互过就允许保存；
 * - 保存失败由父级通过 `error` 回传，草稿保留可重试；
 * - 父级更新 `rating` 后自动同步并清除「已修改」状态。
 */
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import StarRatingInput from '@/components/community/StarRatingInput.vue';
import { clampRatingTenths, formatRatingTenths } from '@/services/teams/community';

const props = withDefaults(
    defineProps<{
        /** 当前已保存的评分；null = 未评分 */
        rating: number | null;
        saving?: boolean;
        disabled?: boolean;
        error?: string;
    }>(),
    { saving: false, disabled: false, error: '' },
);

const emit = defineEmits<{ save: [tenths: number] }>();

const { t } = useI18n();

const draft = ref(clampRatingTenths(props.rating ?? 0));
const touched = ref(false);

const draftText = computed(() => formatRatingTenths(draft.value));

watch(
    () => props.rating,
    (value) => {
        draft.value = clampRatingTenths(value ?? 0);
        touched.value = false;
    },
);

function onInput(value: number): void {
    touched.value = true;
    draft.value = value;
}

function onReset(): void {
    draft.value = clampRatingTenths(props.rating ?? 0);
    touched.value = false;
}

function onSave(): void {
    if (!touched.value || props.saving || props.disabled) return;
    emit('save', clampRatingTenths(draft.value));
}
</script>

<style lang="scss" scoped>
.rating-composer {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 16px;
    border-radius: 18px;
    background: #ffffff;
    box-shadow: 0 10px 26px rgba(48, 55, 72, 0.07);
}

.rating-composer__head {
    display: flex;
    align-items: baseline;
    gap: 8px;
}

.rating-composer__label {
    font-size: 13px;
    font-weight: 800;
    color: #5d6470;
}

.rating-composer__value {
    font-size: 20px;
    font-weight: 900;
    font-variant-numeric: tabular-nums;
    color: #24262b;
}

.rating-composer__actions {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-top: 4px;
}

.rating-composer__cancel,
.rating-composer__save {
    display: flex;
    flex: 1;
    align-items: center;
    justify-content: center;
    height: 40px;
    margin: 0;
    padding: 0;
    border-radius: 12px;
    font-size: 13px;
    font-weight: 800;

    &::after {
        border: none !important;
    }
}

.rating-composer__cancel {
    color: #5d6470;
    background: #f4f6f9;
}

.rating-composer__save {
    color: #ffffff;
    background: linear-gradient(135deg, #f6c453, #e0a326);
    box-shadow: 0 10px 20px rgba(224, 163, 38, 0.25);
}

.rating-composer__save--busy {
    opacity: 0.7;
}

.rating-composer__error {
    font-size: 12px;
    font-weight: 700;
    color: #d33b32;
}
</style>
