# Proposal

## Why

2026-12-11 对 `src` 做了一次全量代码审查，核实了 15 个正确性问题，按失效范围集中在四处：账号切换后的缓存残留（跨账号看到上一账号的评分/评论/模板/队伍）、加密图片换目标后仍显示旧立绘、语言切换不生效、启动阶段 release 与名称表的竞态；另有社区错误态与评论交互缺口、伤害矩阵取消丢结果。这些问题都不会被 `type-check` 或现有单测发现，且多数直接面向用户，需要在继续叠加功能前集中修掉。

## What Changes

按修复波段组织，P0 → P3 依次落地：

- **P0 账号隔离与错图**
  - 登出与登录成功时重置账号域缓存：`teamCommunity`（详情、评论、发布状态）、`teams`（摘要、previews、登录态）、`templates`（云端摘要、previews，保留本机 `local-*` 草稿）。
  - 修复内容语言切换：赋值前捕获旧语言再比较，名称表已加载时也能真正重载；同步清空 flavor/effects 语言缓存。
  - 修复加密图片实例换 id/variant 后不重新加载：观察回调按「已加载目标是否等于当前目标」判断，旧图仍保留到新图就绪，避免闪烁。
- **P1 启动与资源可靠性**
  - 新增会话内只尝试一次的 release 就绪入口；图鉴页在首次拉取前等待 release，失败进入可重试空态而不是静默空图鉴。
  - 收窄 `resourceManager` 的「清缓存重下」catch：只对解密/解码失败重试，网络、登录取消、release 未就绪原样抛出，避免关掉登录层后再次弹层、离线删缓存。
  - 修复宝可梦名称占位竞态：merge 完成后若名称表已就绪则重映射一次。
  - 失败后不再永久缓存 rejected promise：`moveRefs` 索引与 IndexedDB 连接。
- **P2 社区功能补全**
  - 公开详情区分「加载失败」与「不存在」，提供重试；评论加载失败显示错误与重试，不再伪装「还没有评论」。
  - 自己的评论不在当前分页时也能编辑/删除（置顶渲染）。
  - 评论输入不再按 UTF-16 截断，统一按 Unicode 码点计数/校验。
  - 发布状态刷新增加请求代数，迟到 GET 不覆盖刚写入的 POST 结果。
  - 「重新发布」按钮在不可发布时禁用。
- **P3 伤害矩阵与低风险加固**
  - 取消运行后保留已完成的结果并标记 `cancelled`，取消只停止继续计算，不丢弃已产出行。
  - IndexedDB 打开失败后允许下一次重试。

明确不做：

- **不修改** 对战图标共享索引 key。`battleImage` 恒取 `meta.season`，同一会话只有一个赛季引擎；共享索引是 `docs/caching/sprite-cache.md` 的既定设计，原审查结论不成立。
- **不在本变更内处理** 正在进行的 display-name 功能导致的 `type-check` 红灯（`ui-messages.ts` 缺 `profile` 键），也不修该功能自身。

## Capabilities

### New Capabilities

（无。本变更修正既有实现，不引入新能力。）

### Modified Capabilities

- `devtools-damage-matrix`: 明确取消语义——用户取消后必须保留取消前已完成的矩阵行，并标记结果来自取消；取消不得把页面回退到未运行状态。

## Impact

- 代码：
  - `src/store/teamCommunity.ts`、`src/store/teams.ts`、`src/store/templates.ts`、`src/store/i18n.ts`、`src/store/pokemon.ts`
  - `src/composables/useLogout.ts`、`src/composables/useEncryptedImage.ts`
  - `src/components/shared/LoginModal.vue`（登录成功时的账号域重置）
  - `src/services/resources/resourceManager.ts`、`src/services/resources/assetRelease.ts`
  - `src/services/meta/moveRefs.ts`、`src/infra/storage/binaryStorage.ts`
  - `src/pages/index/index.vue`、`src/pages/community/team-detail.vue`
  - `src/components/community/{CommentComposer,PublicationActions}.vue`
  - `src/components/devtools/DevDamageMatrix.vue`
  - 相应中英文文案 `src/services/i18n/ui-messages.ts`
- 测试：`pokemonStore`、`teamCommunityStore`、`teamsStore`、`templatesStore`、`moveRefs`、`assetRelease`、`battleImage` 相关 spec 增补；加密图片目标判定抽纯函数单测；伤害矩阵取消用例。
- 文档：`docs/security/auth-session.md`（账号域重置清单）、`docs/caching/sprite-cache.md`（换目标时的加载判定）、`docs/data/team-community.md`（评论/发布错误与重试语义）、`docs/security/encryption-pipeline.md`（重试边界）按需同步。
- 依赖与顺序：社区相关修正依赖 `add-team-rating` 的 `team-community` 实现定稿；不修改其 spec 需求，避免与未归档的 delta 重复。资源 release 修正与 `add-asset-cdn-frontend` 的任务 1.3 语义一致，但本变更独立落实，不扩张该停滞变更。
- 门禁：`pnpm type-check`、`pnpm test`、`pnpm lint`、`pnpm format:check`；涉及页面与加密图片时按 AGENTS.md 做 H5 移动端 UA 与微信小程序复验。
