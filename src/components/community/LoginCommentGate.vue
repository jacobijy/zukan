<template>
    <view class="comment-gate">
        <view class="comment-gate__copy">
            <text class="comment-gate__title">{{ interp('community.commentsCount', { count: commentCount }) }}</text>
            <text class="comment-gate__desc">{{ t('community.viewCommentsLogin') }}</text>
        </view>
        <button class="comment-gate__btn" @click="emit('login')">{{ t('teams.loginAction') }}</button>
    </view>
</template>

<script lang="ts" setup>
/** 游客评论引导：只展示评论数与登录说明，不主动弹登录层（点击才登录）。 */
import { useI18n } from 'vue-i18n';
import { interp } from '@/services/i18n/ui-i18n';

defineProps<{ commentCount: number }>();
const emit = defineEmits<{ login: [] }>();

const { t } = useI18n();
</script>

<style lang="scss" scoped>
.comment-gate {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 14px;
    border-radius: 16px;
    background: #ffffff;
    box-shadow: 0 8px 22px rgba(48, 55, 72, 0.06);
}

.comment-gate__copy {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
}

.comment-gate__title {
    font-size: 13px;
    font-weight: 800;
    color: #24262b;
}

.comment-gate__desc {
    font-size: 12px;
    font-weight: 600;
    color: #8d929c;
}

.comment-gate__btn {
    flex-shrink: 0;
    height: 36px;
    margin: 0;
    padding: 0 14px;
    border: 0;
    border-radius: 10px;
    font-size: 12px;
    font-weight: 800;
    color: #ffffff;
    background: linear-gradient(135deg, #ff8a7e, #e04f47);

    &::after {
        border: none !important;
    }
}
</style>
