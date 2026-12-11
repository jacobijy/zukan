# Design

## Context

本变更是一次跨模块的正确性修复，涉及 Pinia store、会话清理、加密图片组合式函数、资源加载层与两个页面。约束：

- `session` 层不能反向依赖 `store`（避免 `session ⇄ resources` 与 `store ⇄ session` 环），见 `docs/security/auth-session.md`。
- 加密图片必须保持 `imageCache` 三不变量与「换目标时旧图先留着」的防闪烁策略（`docs/caching/sprite-cache.md`）。
- 小程序端不能依赖动态 `import()`、`btoa`，也不支持 `:hover` 等 Web 专属规则。
- 当前工作区另有 display-name 功能在编辑，`type-check` 暂时为红；本变更应等其落盘后另开分支实施。

## Goals / Non-Goals

**Goals:**

- 账号切换后，任何账号域数据都不在内存中被下一账号复用。
- 内容语言切换在名称表已加载时也真正生效。
- 加密图片实例换 id/variant 后加载新图，同时不闪白。
- 首次安装冷启动不因 release 竞态得到空图鉴；资源失败重试只覆盖真正的坏缓存。
- 社区页能区分「不存在」与「加载失败」，评论失败可重试，自己的评论始终可编辑。
- 伤害矩阵取消后保留已完成结果。

**Non-Goals:**

- 不重做资源缓存架构、不改 release 存储格式、不改 share code。
- 不修改对战图标共享索引 key（原审查结论不成立，见 proposal）。
- 不修 display-name 功能自身的 type-check 错误。
- 不为社区新增产品功能（举报、富文本等）。

## Decisions

### D1 账号域重置用显式调用点，不用 store 内订阅会话

每个 store 暴露 `resetAccountState()`：

- `teamCommunity`：清 `hot`/`latest`（含 items、cursor、asOf、total）、`details`、`detailLoading`、`detailError`、`detailGeneration`、`comments`、`publications`、`publicationLoaded`、`publicationLoading`、`publicationError`、`publicationGeneration`；保留当前 `sort` 选择。
- `teams`：清 `summaries`、`listLoaded`、`listLoading`、`needsLogin`、`previews`、`previewVersions`、`previewGeneration`、`currentId` 与编辑草稿。
- `templates`：清 `cloudSummaries`、`listLoaded`、`previews`、`previewVersions`、`previewGeneration`、`needsLogin`、`currentId`、`draftName`、`draftPayload`；**保留** `drafts`（本机 `local-*` 草稿不随账号走）。

调用点：

1. `useLogout()`：清会话后调用三个 reset，现有 `clearPreviews()` 被 reset 取代。
2. `LoginModal.reportSuccess()`：在 `loadFavorites(true)` **之前**调用三个 reset，避免新账号的收藏被旧账号数据覆盖，也覆盖游客→登录后详情页缓存的旧 `viewer`。

为什么不在 `onSessionChange` 里统一订阅：`sessionChange` 是模块级单例，通知时没有 Pinia 活动实例；在 store 模块顶层订阅又会在每次 `useStore()` 时重复注册。显式调用点只有两处，可读且可测。代价是新增登录入口时必须记得调用——在 `docs/security/auth-session.md` 写明该清单。

**迟到响应**：三个 store 增加一个非响应式 `accountEpoch`，`resetAccountState()` 自增。所有账号域异步加载（列表、详情、评论、发布状态、模板列表）在发起前捕获 epoch，写回前比较；不一致则丢弃。这是对现有 `teams`/`templates` 的 `previewGeneration` 与 `teamCommunity.detailGeneration` 模式的推广。

### D2 内容语言切换先保存旧语言

`setContentLang()` 在赋值前捕获 `prevLang = currentLang.value`，持久化并赋值后只在 `nextLang !== prevLang` 时重载；`lookup` 为空时始终重载。flavor/effects 缓存清理保持现状。这样 `auto → zh-Hans` 解析结果相同的情况不会白重载，`zh-Hans → en` 一定重载。

### D3 加密图片用「已加载目标」而不是 blobUrl 是否存在判重

新增非响应式 `loadedTarget: { id, variant } | null`：

- 只有一次加载成功（高清、仅低清回落、确无资源三种终态）才写入目标；失败置 null。
- IntersectionObserver 回调（H5 与微信两条路径）判重条件改为 `loadedTarget` 匹配当前目标，或已有 `controller`。旧 `blobUrl` 仍保留在 `<image>` 上直到新图就绪，防闪烁策略不变。
- 换目标时保留 `blobUrl` 与 `held`，只重置 `loadedTarget` 之外的状态（`failed=false`、断开旧 observer）。

不能直接用 `held.variant === curVariant()`：回落链可能把请求的 variant 解析成另一个实际 variant（`recordResolvedVariant` 已记录该情形），会把「已加载」误判为未加载并反复请求。

### D4 release 就绪入口与图鉴页重试

`assetRelease.ts` 新增 `ensureReleaseReady(): Promise<string | null>`：

- 已有 release 直接返回。
- 无 release 且无尝试时调用 `loadAssetRelease()`；并发调用共享同一 promise。
- 若返回 null（离线/失败），清掉记忆化，允许下一次页面挂载再试一次；不在每个 bundle 请求里重试。

`index.vue` 的 `onMounted` 在 `fetchPokemon()` 前 `await ensureReleaseReady()`；仍为 null 或捕获 `AssetReleaseUnavailableError` 时进入「加载失败 + 重试」空态，重试按钮重新走同一流程。`LoginDismissedError` 保持静默空态语义。

### D5 把「取密文」与「解密/解码」拆开，只对后者重试

`loadBundle` 改为：

```
fetchCipher(spec)            // 存储读取 + getKey + 远端下载；网络/鉴权/release 错误直接抛
try   { return decoder(decryptZukan(cipher, dek)) }
catch { 删 cacheKey；重新 fetchCipher → 解密/解码一次 }
```

`fetchCipher` 内部仍保持「存储读取与 WASM/密钥并发启动」的优化。这样 `LoginDismissedError`、`BinaryRequestError`、`AssetReleaseUnavailableError` 不再触发删缓存与第二次 `requireLogin()`；只有坏密文/schema drift 才重下。`decoder` 失败同样视为缓存过期，删除后重下。

### D6 名称表晚于 merge 就绪时补一次重映射

`fetchPokemon()` 捕获本次使用的 `names`。merge 写回后若 `names === null` 且 `i18n.ready` 此刻为真，则再调用一次 `fetchPokemon(genId)`（gen bundle 命中内存 LRU，零网络）。递归在一次后必然带 names 结束；若 `currentGenId` 已被更新则放弃。现有 `watch(i18n.lookup)` 保留作为另一条触发路径。

### D7 社区错误态、评论入口、长度与发布竞态

- 评论状态增加 `error: boolean`；`loadComments()` 失败置 true、重试前清除。页面在 `loaded=false && error=true` 时显示「加载失败 + 重试」，不再显示「还没有评论」，也不显示编辑器。
- 公开详情用 `detailError === 'load-failed'` 增加独立分支与重试（`openTeam(id, true)`），404 仍走「不存在」。
- 置顶自己的评论：页面把 `viewerComment` 合并进传给 `CommentList` 的列表（若当前页 items 不含同 id），按 `updatedAt` 降序插入；`isMine` 已由服务端下发，现有编辑/删除入口直接生效。不改 `CommentList` 的 props 契约。
- 评论输入将 `:maxlength` 设为 `-1`（H5 与微信 textarea 均支持不限长），上限仍由码点计数与 `validateCommentContent` 控制，后端为最终闸门。
- 发布状态按 teamId 增加请求代数：`loadPublication` 捕获代数，迟到响应不写回；`setPublication`（发布/同步/下架成功）自增代数，使在途 GET 失效。
- 「重新发布」按钮绑定 `:disabled="!publishable"`，与首次发布一致。

### D8 伤害矩阵：取消信号与运行身份分离

组件内维护 `cancelRequested` 与 `runToken` 两个概念：

- `run()` 自增 `runToken` 并以该 token 作为本次运行的写回依据；开跑时 `cancelRequested=false`。
- `cancel()` 只置 `cancelRequested=true`，**不**自增 token。
- `shouldCancel` 读取 `cancelRequested`；runner 返回后若 token 仍是当前运行，则写回 `rows`/`anomalies`/`cancelled`。
- 运行已自然结束时 `cancelled=false`，符合「取消恰好发生在完成时」的 spec 场景。

runner 无需改动，它已经返回 partial rows 与 `cancelled`。

### D9 低风险 promise 缓存与 IDB 重开

- `moveRefs.ensureMoveRefs()`：失败时清 `indexPromise`，下次调用重新加载。
- `binaryStorage.openIdb()`：`onerror`/`onblocked` 时在 reject 前把 `idbPromise` 置 null（仅当它仍是当前 promise），下一次操作重试；不改变已成功打开的连接。

## Risks / Trade-offs

- **换图修复可能回归防闪烁** → 旧 `blobUrl`/`held` 的保留逻辑完全不动，只改观察回调判重；H5 与微信真机各验证一次删除成员、套用模板。
- **登录时重置可能清掉刚加载的数据** → reset 必须早于 `loadFavorites(true)`；在 `LoginModal.reportSuccess` 中保持固定顺序并用测试锁定。
- **epoch 推广增加样板代码** → 只覆盖账号域 loader，不动公共数据（图鉴、对战）；实现时优先复用现有 generation 模式。
- **首次启动 await release 增加首帧等待** → 只等 `current.json`，且 boot 已在同一时刻发起；离线时进入可重试空态而不是无限等待。
- **拆分解密重试改变错误路径** → 用现有 `resourceManager` 测试补「坏缓存重下成功」「网络错误不删缓存」两类用例。
- **`maxlength=-1` 的平台差异** → H5 与微信开发工具各输入一次含 emoji 的长评论验证。

## Migration Plan

无存储格式或接口变更。发布顺序：等 display-name 工作落盘、`type-check` 恢复绿后，从最新 `main` 开分支按 P0→P1→P2→P3 分批提交；每批独立过门禁，P0-1 与社区修正需在 `add-team-rating` 归档前后均可应用（不修改其 spec 需求）。回滚按批次 revert，无数据回滚需求。

## Open Questions

无。
