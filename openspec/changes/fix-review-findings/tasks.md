# Tasks

> 实施前置：当前工作区的 display-name 功能仍在编辑，`pnpm type-check` 为红。等其落盘、基线恢复绿后再开分支；本变更按 P0 → P3 分批提交，每批独立过门禁。

## 1. 准备与基线

- [x] 1.1 从最新 `main` 开修复分支，确认 `pnpm type-check` 与 `pnpm test` 全绿后再动代码；验证：两条命令均以 0 退出
- [x] 1.2 阅读并确认 `docs/security/auth-session.md`、`docs/caching/sprite-cache.md` 与 design.md 的约束一致，记录本变更要更新的文档位置；验证：文档中账号清理清单、换图加载判定的现有描述已定位

## 2. P0：账号域隔离

- [x] 2.1 `teamCommunity` 增加 `resetAccountState()` 与非响应式 `accountEpoch`，覆盖 hot/latest、details、comments、publications 及 error/loading/generation 映射；验证：新增用例断言重置后各映射为空、epoch 递增
- [x] 2.2 `teamCommunity` 的列表、详情、评论、发布状态 loader 在写回前比较 epoch；验证：在 `tests/teamCommunityStore.spec.ts` 用「请求挂起 → reset → 响应返回」断言旧响应被丢弃
- [x] 2.3 `teams` 增加 `resetAccountState()` 与 epoch，清 summaries/listLoaded/needsLogin/previews/编辑态，并在 `load()` 写回前比较 epoch；验证：`tests/teamsStore.spec.ts` 覆盖重置与迟到响应
- [x] 2.4 `templates` 增加 `resetAccountState()` 与 epoch，清云端摘要/预览/编辑态但保留 `local-*` 草稿，并在 `load()` 写回前比较 epoch；验证：`tests/templatesStore.spec.ts` 断言本地草稿保留、云端摘要清空、迟到响应丢弃
- [x] 2.5 在 `useLogout()` 与 `LoginModal.reportSuccess()` 接入三个 reset；登录路径必须早于 `loadFavorites(true)`；验证：单测或现有 session 测试确认调用顺序，手动 A 登出/B 登录后打开广场、模板、队伍页均看不到 A 的数据
- [x] 2.6 更新 `docs/security/auth-session.md`：列出账号域重置的 store 清单与两个调用点，说明 `local-*` 草稿例外；验证：文档内链接可解析、清单与代码一致

## 3. P0：内容语言与加密图片

- [x] 3.1 修复 `store/i18n.ts` 的 `setContentLang()`：赋值前捕获 `prevLang`，仅在解析后语言变化或 lookup 为空时重载；验证：新增用例覆盖 `auto → zh-Hans`（不重载）与 `zh-Hans → en`（重载且清 flavor/effects）
- [x] 3.2 `useEncryptedImage` 增加 `loadedTarget`，H5 与微信两条 IntersectionObserver 路径改为按目标判重，换目标时保留旧 blobUrl/held；验证：抽取目标判定为纯函数并加单测，覆盖「旧目标仍在 → 新目标应加载」「同目标已加载 → 不重复」
- [x] 3.3 H5 实测队伍编辑页删除前方成员、套用模板整体替换成员数组，确认复用卡片换成新立绘且无闪白；验证：移动端 UA 访问 `/src/pages/teams/team-edit.vue` 返回 200，浏览器观察结果
- [x] 3.4 更新 `docs/caching/sprite-cache.md`：说明换目标时的判重依据与「旧图保留到新图就绪」策略；验证：文档描述与实现一致

## 4. P1：启动与资源可靠性

- [x] 4.1 `assetRelease.ts` 增加 `ensureReleaseReady()`（已有值直接返回、并发共享、失败清记忆化）；验证：`tests/assetRelease.spec.ts` 覆盖已有值不发请求、并发只发一次、失败后下次可重试
- [x] 4.2 `index.vue` 在首次 `fetchPokemon()` 前等待 release，捕获 `AssetReleaseUnavailableError` 进入「加载失败 + 重试」空态（复用 `common.loadFailed`/`common.retry`），登录取消仍静默；验证：清站点存储后 H5 冷启动一次成功出图鉴，断网启动出现可重试空态
- [x] 4.3 拆分 `resourceManager` 的取密文与解密/解码：网络/鉴权/release 错误直接抛，只有解密/解码失败才删缓存并重下一次；验证：`tests` 覆盖「坏缓存重下成功」「网络错误不删缓存」「LoginDismissedError 不二次弹层」
- [x] 4.4 修复 `store/pokemon.ts` 名称占位竞态：merge 后若 names 为 null 且 i18n 已就绪，用内存缓存补一次重映射；验证：`tests/pokemonStore.spec.ts` 用可控 promise 复现「lookup 先于 merge」并断言名称最终就绪
- [x] 4.5 `moveRefs` 失败时清 `indexPromise`，允许下次重试；验证：`tests/moveRefs.spec.ts` 增加「首次失败 → 第二次成功」用例
- [x] 4.6 `binaryStorage` 在 IDB `onerror`/`onblocked` 时清 `idbPromise`（仅当前 promise），下次操作重开；验证：单测或手动模拟 open 失败后确认第二次调用仍会尝试
- [x] 4.7 按需更新 `docs/security/encryption-pipeline.md` 的重试边界说明；验证：文档与 4.3 的行为一致

## 5. P2：社区功能补全

- [x] 5.1 `teamCommunity` 的评论状态增加 `error`，发布状态增加按 teamId 的请求代数并在 `setPublication` 自增；验证：`tests/teamCommunityStore.spec.ts` 覆盖评论失败置错、重试清除、迟到发布 GET 不覆盖 POST
- [x] 5.2 `team-detail.vue` 增加 `load-failed` 分支与重试，评论失败显示错误与重试，合并 `viewerComment` 到评论列表使其始终可编辑；验证：`pnpm test` 相关用例通过，H5 移动端 UA 访问页面返回 200，手动断网/404 两种空态文案不同
- [x] 5.3 `CommentComposer` 移除 UTF-16 截断（`maxlength=-1`），保留码点计数与校验；验证：H5 输入含 emoji 的 500 码点评论不被截断，计数器与校验一致
- [x] 5.4 `PublicationActions` 的重新发布按钮绑定 `:disabled="!publishable"`；验证：组件测试或手动确认不可发布时按钮禁用且点击无动作
- [x] 5.5 更新 `docs/data/team-community.md`：补充详情/评论加载失败与重试、viewerComment 置顶编辑的前端语义；验证：文档与页面行为一致

## 6. P3：伤害矩阵取消语义

- [x] 6.1 `DevDamageMatrix` 分离 `cancelRequested` 与 `runToken`，取消不再作废旧运行 token，runner 返回后写回 partial rows 与 `cancelled`；验证：H5 开发构建跑一次大规模矩阵，运行中取消后保留已完成行并显示取消提示
- [x] 6.2 确认取消后再次运行会清空上次结果并重新计数；验证：H5 手动连续执行「运行 → 取消 → 运行」
- [x] 6.3 确认 dev-only 边界未破坏：`pnpm build:h5 && grep -rl "DevDamageMatrix" dist/build/h5` 无命中；验证：命令无输出

## 7. 集成门禁

- [x] 7.1 `pnpm type-check`、`pnpm test`、`pnpm lint`、`pnpm format:check` 全部通过；验证：四条命令均以 0 退出
- [x] 7.2 H5 起服务后用移动端 UA curl 本轮改动的页面与组件（`index`、`team-detail`、`team-edit` 等）均返回 200；验证：逐条 curl 状态码为 200
- [x] 7.3 `pnpm build:mp-weixin` 后用微信开发者工具验证换图、评论输入、错误态样式与 `:active` 按压态，确认无空规则/不支持选择器报错；验证：构建成功、开发者工具无 WXSS 报错
- [x] 7.4 运行 `openspec validate fix-review-findings --strict`；验证：无 error/warning，任务完成状态与实现一致
