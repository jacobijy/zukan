<template>
    <view class="comment-list">
        <view v-if="comments.length === 0 && !loading" class="comment-list__empty">
            <text class="comment-list__empty-title">{{ t('community.commentEmpty') }}</text>
            <text class="comment-list__empty-desc">{{ t('community.commentFirst') }}</text>
        </view>

        <view v-for="comment in comments" :key="comment.id" class="comment-item">
            <view class="comment-item__head">
                <text class="comment-item__author">{{ comment.author.displayName }}</text>
                <text v-if="comment.isTeamAuthor" class="comment-item__badge">{{ t('community.teamAuthor') }}</text>
                <text v-if="comment.isMine" class="comment-item__mine">{{ t('community.yourComment') }}</text>
                <text class="comment-item__time">{{ timeOf(comment) }}</text>
            </view>
            <text class="comment-item__content">{{ comment.content }}</text>
            <view v-if="comment.isMine" class="comment-item__actions">
                <text class="comment-item__action" @click="emit('edit', comment)">{{ t('community.editComment') }}</text>
                <text class="comment-item__action comment-item__action--danger" @click="askDelete(comment)">
                    {{ t('community.deleteComment') }}
                </text>
            </view>
        </view>

        <view v-if="nextCursor" class="comment-list__more" @click="emit('loadMore')">
            <text>{{ t('community.loadMore') }}</text>
        </view>
    </view>
</template>

<script lang="ts" setup>
/**
 * 评论列表：按更新时间倒序展示；**只有自己的评论**出现编辑/删除动作，
 * 删除前原生二次确认；作者留言带「作者」标识。
 */
import { useI18n } from 'vue-i18n';
import type { CommunityComment } from '@/services/teams/community';

defineProps<{
    comments: CommunityComment[];
    nextCursor: string | null;
    loading?: boolean;
}>();

const emit = defineEmits<{
    edit: [comment: CommunityComment];
    delete: [comment: CommunityComment];
    loadMore: [];
}>();

const { t } = useI18n();

function timeOf(comment: CommunityComment): string {
    return comment.updatedAt.replace('T', ' ').slice(0, 16) + ' UTC';
}

function askDelete(comment: CommunityComment): void {
    uni.showModal({
        title: t('community.deleteComment'),
        content: t('community.confirmDeleteComment'),
        confirmText: t('community.deleteComment'),
        cancelText: t('common.cancel'),
        success: (res) => {
            if (res.confirm) emit('delete', comment);
        },
    });
}
</script>

<style lang="scss" scoped>
.comment-list {
    display: flex;
    flex-direction: column;
    gap: 2px;
}

.comment-item {
    display: flex;
    flex-direction: column;
    gap: 5px;
    padding: 12px 2px;
    border-bottom: 1px solid #eef0f4;
}

.comment-item__head {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
}

.comment-item__author {
    overflow: hidden;
    max-width: 40%;
    font-size: 12px;
    font-weight: 800;
    color: #24262b;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.comment-item__badge {
    flex-shrink: 0;
    padding: 1px 6px;
    border-radius: 6px;
    font-size: 10px;
    font-weight: 800;
    color: #8a6411;
    background: #fdf1d6;
}

.comment-item__mine {
    flex-shrink: 0;
    padding: 1px 6px;
    border-radius: 6px;
    font-size: 10px;
    font-weight: 800;
    color: #e04f47;
    background: #fff1ef;
}

.comment-item__time {
    flex-shrink: 0;
    margin-left: auto;
    font-size: 10px;
    font-weight: 700;
    color: #b0b5bf;
}

.comment-item__content {
    font-size: 13px;
    line-height: 1.6;
    color: #3a3f49;
    word-break: break-word;
}

.comment-item__actions {
    display: flex;
    gap: 14px;
    padding-top: 2px;
}

.comment-item__action {
    font-size: 11px;
    font-weight: 800;
    color: #5d6470;

    &:active {
        opacity: 0.6;
    }
}

.comment-item__action--danger {
    color: #d33b32;
}

.comment-list__empty {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 22px 4px;
}

.comment-list__empty-title {
    font-size: 13px;
    font-weight: 800;
    color: #5d6470;
}

.comment-list__empty-desc {
    font-size: 12px;
    font-weight: 600;
    color: #9aa0ab;
}

.comment-list__more {
    display: flex;
    justify-content: center;
    padding: 14px 0 4px;
    font-size: 12px;
    font-weight: 800;
    color: #e04f47;

    &:active {
        opacity: 0.7;
    }
}
</style>
