/**
 * 账号域内存状态重置：登出与登录成功时都必须调用。
 *
 * 这些 store 持有「上一个账号」的社区列表、详情、评论、发布状态、队伍 / 模板摘要与预览，
 * 不共享给下一个账号。session 层不能反向依赖 store（避免 `store ⇄ session` 环），
 * 所以由调用点显式重置；调用点清单见 docs/security/auth-session.md。
 *
 * - `useLogout()`：清会话后调用。
 * - `LoginModal.reportSuccess()`：**必须早于** `loadFavorites(true)`，否则新账号的收藏
 *   会被旧账号数据覆盖，游客期间缓存的详情也会带着旧 `viewer` 进入新账号。
 *
 * 模板 store 只清单云端数据与本机新建草稿（`local-*`）之外的编辑态，
 * 本机草稿不随账号走，会被保留。
 */
import { useTeamCommunityStore } from '@/store/teamCommunity';
import { useTeamsStore } from '@/store/teams';
import { useTemplatesStore } from '@/store/templates';

export function resetAccountScopedState(): void {
    useTeamCommunityStore().resetAccountState();
    useTeamsStore().resetAccountState();
    useTemplatesStore().resetAccountState();
}
