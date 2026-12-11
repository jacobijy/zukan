<template>
    <view class="comment-composer">
        <text class="comment-composer__label">{{ t('community.comments') }}</text>
        <!--
            maxlength=-1：不按 UTF-16 码元截断。上限由下方码点计数与
            validateCommentContent 控制（emoji 占 2 个码元，500 码元 ≈ 250 个 emoji）。
        -->
        <textarea
            v-model="text"
            class="comment-composer__input"
            :placeholder="t('community.commentPlaceholder')"
            :maxlength="-1"
            :disabled="saving"
            auto-height
        />
        <view class="comment-composer__foot">
            <text class="comment-composer__counter" :class="{ 'comment-composer__counter--over': tooLong }">
                {{ interp('community.commentCounter', { count: charCount }) }}
            </text>
            <view class="comment-composer__actions">
                <button v-if="editing" class="comment-composer__cancel" :disabled="saving" @click="emit('cancel')">
                    {{ t('common.cancel') }}
                </button>
                <button
                    class="comment-composer__save"
                    :disabled="!canSave || saving"
                    @click="onSave"
                >
                    {{ saving ? t('community.saving') : editing ? t('community.saveComment') : t('community.postComment') }}
                </button>
            </view>
        </view>
        <text v-if="error" class="comment-composer__error">{{ error }}</text>
    </view>
</template>

<script lang="ts" setup>
/**
 * 评论编辑器：新建与编辑共用。纯文本、trim 后 1..500 码点。
 *
 * 删除不属于本组件：评论列表只在自己的评论上提供编辑/删除动作，
 * 编辑时把内容交给这里。
 */
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { interp } from '@/services/i18n/ui-i18n';
import { COMMUNITY_LIMITS, validateCommentContent } from '@/services/teams/community';

const props = withDefaults(
    defineProps<{
        initialContent?: string;
        editing?: boolean;
        saving?: boolean;
        error?: string;
    }>(),
    { initialContent: '', editing: false, saving: false, error: '' },
);

const emit = defineEmits<{ save: [content: string]; cancel: [] }>();

const { t } = useI18n();
const text = ref(props.initialContent);

const charCount = computed(() => Array.from(text.value.trim()).length);
const tooLong = computed(() => charCount.value > COMMUNITY_LIMITS.commentMaxChars);
const canSave = computed(() => validateCommentContent(text.value).ok);

function onSave(): void {
    const check = validateCommentContent(text.value);
    if (!check.ok || props.saving) return;
    emit('save', check.trimmed);
}
</script>

<style lang="scss" scoped>
.comment-composer {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 14px;
    border-radius: 16px;
    background: #ffffff;
    box-shadow: 0 8px 22px rgba(48, 55, 72, 0.06);
}

.comment-composer__label {
    font-size: 13px;
    font-weight: 800;
    color: #5d6470;
}

.comment-composer__input {
    box-sizing: border-box;
    width: 100%;
    min-height: 72px;
    padding: 10px 12px;
    border-radius: 12px;
    font-size: 13px;
    line-height: 1.6;
    color: #24262b;
    background: #f6f7fa;
}

.comment-composer__foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
}

.comment-composer__counter {
    font-size: 11px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    color: #9aa0ab;
}

.comment-composer__counter--over {
    color: #d33b32;
}

.comment-composer__actions {
    display: flex;
    align-items: center;
    gap: 8px;
}

.comment-composer__cancel,
.comment-composer__save {
    display: flex;
    align-items: center;
    justify-content: center;
    height: 36px;
    margin: 0;
    padding: 0 16px;
    border-radius: 10px;
    font-size: 13px;
    font-weight: 800;

    &::after {
        border: none !important;
    }
}

.comment-composer__cancel {
    color: #5d6470;
    background: #f4f6f9;
}

.comment-composer__save {
    color: #ffffff;
    -webkit-text-fill-color: #ffffff;
    font-size: 14px;
    background: linear-gradient(135deg, #d2423a, #b9322b);
    box-shadow: 0 8px 16px rgba(224, 79, 71, 0.2);
}

/* uni-app 的 button[disabled] 默认规则会覆盖文字颜色；这里显式保持白字，只降低透明度。 */
.comment-composer__save[disabled] {
    color: #ffffff;
    -webkit-text-fill-color: #ffffff;
    background: #b35650;
    box-shadow: none;
}

.comment-composer__error {
    font-size: 12px;
    font-weight: 700;
    color: #d33b32;
}
</style>
