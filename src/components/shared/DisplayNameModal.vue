<template>
    <view v-if="visible" class="display-name-mask" @touchmove.stop="preventTouchMove" @click.self="close">
        <view class="display-name-modal" @click.stop>
            <view class="display-name-modal__header">
                <view class="min-w-0 flex-1">
                    <text class="display-name-modal__title">{{ t('profile.editTitle') }}</text>
                    <text class="display-name-modal__subtitle">{{ interp('profile.editHint', { max: MAX_DISPLAY_NAME_CHARS }) }}</text>
                </view>
                <view class="display-name-modal__close" @click="close">
                    <!-- #ifdef MP-WEIXIN -->
                    <text class="ic text-[16px]">{{ glyph('x') }}</text>
                    <!-- #endif -->
                    <!-- #ifndef MP-WEIXIN -->
                    <svg data-ic="x" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" class="h-4 w-4">
                        <line x1="18" y1="6" x2="6" y2="18"></line>
                        <line x1="6" y1="6" x2="18" y2="18"></line>
                    </svg>
                    <!-- #endif -->
                </view>
            </view>

            <input
                v-model="draft"
                class="display-name-modal__input"
                :placeholder="t('profile.placeholder')"
                :disabled="saving"
                :maxlength="MAX_INPUT_LENGTH"
                confirm-type="done"
                :focus="true"
                @confirm="save"
            />

            <view class="display-name-modal__meta">
                <text class="display-name-modal__count" :class="{ 'display-name-modal__count--error': characterCount > MAX_DISPLAY_NAME_CHARS }">
                    {{ characterCount }}/{{ MAX_DISPLAY_NAME_CHARS }}
                </text>
            </view>

            <view v-if="errorMsg" class="display-name-modal__error">
                <text>{{ errorMsg }}</text>
            </view>

            <view class="display-name-modal__actions">
                <button class="display-name-modal__button display-name-modal__button--cancel" :disabled="saving" @click="close">
                    {{ t('common.cancel') }}
                </button>
                <button
                    class="display-name-modal__button display-name-modal__button--save"
                    :disabled="saving || !canSave"
                    @click="save"
                >
                    {{ saving ? t('common.processing') : t('common.save') }}
                </button>
            </view>
        </view>
    </view>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { authApi, AuthApiError } from '@/services/api';
import { glyph } from '@/components/icon/glyphs';
import { interp } from '@/services/i18n/ui-i18n';
import { preventTouchMove } from '@/utils/touch';

const MAX_DISPLAY_NAME_CHARS = 24;
/**
 * 原生 maxlength 按 UTF-16 码元计（emoji 代理对算 2），直接设 24 会把合法的
 * 表情昵称截短；48 = 24 码点 × 2 码元，是不会截断合法输入的最小上限。
 * 真正的 24 码点限制由 `canSave` 与服务端负责。
 */
const MAX_INPUT_LENGTH = MAX_DISPLAY_NAME_CHARS * 2;

const props = defineProps<{
    visible: boolean;
    modelValue: string;
}>();

const emit = defineEmits<{
    'update:visible': [value: boolean];
    'update:modelValue': [value: string];
    success: [];
}>();

const { t } = useI18n();
const draft = ref('');
const saving = ref(false);
const errorMsg = ref('');

const normalizedDraft = computed(() => draft.value.trim());
const characterCount = computed(() => [...draft.value].length);
const canSave = computed(
    () =>
        normalizedDraft.value.length > 0 &&
        characterCount.value <= MAX_DISPLAY_NAME_CHARS &&
        normalizedDraft.value !== props.modelValue,
);

watch(
    () => props.visible,
    (open) => {
        if (!open) return;
        draft.value = props.modelValue;
        saving.value = false;
        errorMsg.value = '';
    },
);

function close(): void {
    if (saving.value) return;
    emit('update:visible', false);
}

/** 按服务端 code 分支（不匹配 error 文案）：400 / 401 用本地文案，其余透传服务端提示。 */
function messageFor(err: unknown): string {
    if (err instanceof AuthApiError) {
        if (err.code === 'INVALID_INPUT') return interp('profile.invalid', { max: MAX_DISPLAY_NAME_CHARS });
        if (err.code === 'UNAUTHORIZED') return t('profile.authExpired');
        return err.message;
    }
    return (err as Error)?.message ?? t('profile.saveFailed');
}

async function save(): Promise<void> {
    if (saving.value || !canSave.value) return;
    errorMsg.value = '';
    saving.value = true;
    try {
        const value = await authApi.updateProfile(draft.value);
        emit('update:modelValue', value);
        emit('success');
        emit('update:visible', false);
    } catch (err) {
        errorMsg.value = messageFor(err);
    } finally {
        saving.value = false;
    }
}
</script>

<style lang="scss" scoped>
.display-name-mask {
    position: fixed;
    inset: 0;
    z-index: 2000;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 20px;
    background: rgba(24, 27, 34, 0.42);
    backdrop-filter: blur(6px);
    animation: display-name-fade 0.18s ease-out;
}

.display-name-modal {
    width: 100%;
    max-width: 380px;
    padding: 22px;
    border: 1px solid rgba(255, 255, 255, 0.82);
    border-radius: 26px;
    background: rgba(255, 255, 255, 0.97);
    box-shadow:
        0 30px 60px rgba(24, 27, 34, 0.28),
        inset 0 1px 0 rgba(255, 255, 255, 0.9);
    animation: display-name-enter 0.24s cubic-bezier(0.2, 0.9, 0.3, 1.2);
}

.display-name-modal__header {
    display: flex;
    align-items: flex-start;
    gap: 14px;
    margin-bottom: 18px;
}

.display-name-modal__title,
.display-name-modal__subtitle {
    display: block;
}

.display-name-modal__title {
    color: #24262b;
    font-size: 20px;
    font-weight: 900;
    letter-spacing: -0.03em;
}

.display-name-modal__subtitle {
    margin-top: 5px;
    color: #6f7680;
    font-size: 12px;
    font-weight: 600;
    line-height: 18px;
}

.display-name-modal__close {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    width: 30px;
    height: 30px;
    border-radius: 999px;
    color: #6f7481;
    background: #f1f3f8;
}

.display-name-modal__close:active {
    transform: scale(0.94);
}

.display-name-modal__input {
    box-sizing: border-box;
    width: 100%;
    height: 48px;
    padding: 0 15px;
    border: 1.5px solid #dce1ea;
    border-radius: 14px;
    color: #24262b;
    font-size: 16px;
    font-weight: 700;
    background: #f8f9fc;
}

.display-name-modal__input:focus {
    border-color: #357df4;
    background: #fff;
    box-shadow: 0 0 0 4px rgba(53, 125, 244, 0.12);
}

.display-name-modal__meta {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 12px;
    margin-top: 8px;
    padding: 0 3px;
    font-size: 11px;
    font-weight: 600;
}

.display-name-modal__count {
    color: #6f7680;
}

.display-name-modal__count--error {
    color: #b0241c;
}

.display-name-modal__error {
    margin-top: 12px;
    padding: 10px 12px;
    border-radius: 12px;
    color: #b0241c;
    font-size: 12px;
    font-weight: 700;
    background: rgba(240, 82, 69, 0.1);
}

.display-name-modal__actions {
    display: grid;
    grid-template-columns: 1fr 1.35fr;
    gap: 10px;
    margin-top: 18px;
}

.display-name-modal__button {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    height: 46px;
    margin: 0;
    padding: 0;
    border: 0;
    border-radius: 14px;
    font-size: 14px;
    font-weight: 900;
    line-height: 46px;

    &::after {
        border: 0 !important;
    }

    &:active:not(:disabled) {
        transform: scale(0.985);
    }

    &:disabled {
        opacity: 0.55;
    }

    &--cancel {
        color: #59606d;
        background: #eef0f5;
    }

    &--save {
        color: #fff;
        background: linear-gradient(135deg, #73b7ff 0%, #357df4 58%, #275bd8 100%);
        box-shadow:
            0 12px 24px rgba(53, 125, 244, 0.24),
            inset 0 1px 0 rgba(255, 255, 255, 0.36);
    }
}

@keyframes display-name-fade {
    from {
        opacity: 0;
    }
}

@keyframes display-name-enter {
    from {
        opacity: 0;
        transform: translateY(16px) scale(0.96);
    }
}
</style>
