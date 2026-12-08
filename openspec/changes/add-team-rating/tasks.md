# Tasks

> 本仓只实现 zukan 前端。第 1 组产出接口权威契约，zukan-server 由后端仓按契约独立实现；前端联调需等待其端点可用。

## 1. 接口契约与后端交接

- [ ] 1.1 新建 `docs/data/team-community.md`，完整定义发布/同步/上下架、广场列表/详情、评分与评论端点、请求响应类型、游客/登录权限、游标语义、错误码与热榜公式；用 `openspec validate add-team-rating --strict` 对照 spec 逐项核查无遗漏
- [ ] 1.2 更新 `docs/data/teams.md`、`docs/features/teams.md` 与 `docs/README.md`，明确私人队伍、公开快照和离线分享码三者边界；检查所有新增文档链接可解析
- [ ] 1.3 将 `VITE_PUBLIC_APP_URL` 的用途与生产要求补入 `.env.development` 注释和部署文档，并验证未配置时开发 H5 回落当前 origin、非 H5 不访问 `window`
- [ ] 1.4 与 zukan-server 后端按契约确认端点已实现并完成契约烟测：游客列表/详情200、游客评论401、作者发布/同步/下架、源队伍删除自动下架、0/50评分、禁止自评、评论唯一约束与 stable code 均符合文档（后端仓改动不纳入本仓提交）

## 2. 社区领域模型与 API 客户端

- [ ] 2.1 新建 `src/services/teams/community.ts`，实现公开列表/详情、评分、viewer、评论的边界归一与 `rating_tenths`/坐标映射纯函数，复用 `normalizePayload`；新增单测覆盖脏数据、null与0.0区分、0/50钳制、4.3映射和评论长度
- [ ] 2.2 新建 `src/services/api/teamCommunity.ts` 并从 API 索引导出，落实匿名公开读、严格鉴权评论读/写、作者管理与不透明游标参数；用 mocked rest 单测验证游客请求不强制 Bearer、写请求带 token 且开启401恢复、查询参数正确编码
- [ ] 2.3 新建 `src/services/share/public-team-link.ts` 生成各平台公开队伍路径/链接，确保只含 publication id；新增单测覆盖 H5 配置 origin、开发回落、id 编码与非 H5 分支

## 3. 星级展示与输入组件

- [ ] 3.1 先建 `components/community/StarRating.vue`，以空星底层 + 实星裁切层准确展示0..50与null；组件测试/渲染断言覆盖43=86%宽度、0.0、5.0、无评分文案和只读状态
- [ ] 3.2 建 `components/community/StarRatingInput.vue`，实现点按/连续触摸或鼠标滑动、边界钳制、0.1量化、数值气泡与H5键盘/ARIA slider；组件/纯函数测试覆盖左/中/右、越界、4.3、方向键、Home/End及移动过程中不发网络请求
- [ ] 3.3 建 `components/community/RatingComposer.vue`，将编辑值、服务器值、保存/取消、忙碌与失败保留分离；组件测试验证只有点击保存才单次 emit 最终整数、失败可重试且0.0可保存
- [ ] 3.4 核对 H5 SVG 与微信图标字体使用同一 `star`/`star-fill` 图形；若触碰或新增 `data-ic`，运行 `pnpm build:icons` 并确保一致性门禁通过

## 4. 广场列表

- [ ] 4.1 先建 `CommunityTeamRow.vue` 与 `CommunitySortTabs.vue`，复用 `TeamMemberStrip` 展示作者、队名、成员、赛制/规则、评分/评论数；组件测试覆盖有分/无分、长名称截断与最热/最新受控切换
- [ ] 4.2 新建 `src/store/teamCommunity.ts` 的按排序独立列表缓存、游标追加、去重、刷新和请求竞态作废；单测覆盖最热默认、切换排序清旧视图、游标追加无重复、迟到响应不污染当前排序
- [ ] 4.3 新建 `pages/community/teams.vue`，先用列表组件组页，绑定 `usePageSafeArea()`，实现游客加载、空态/错误重试、上拉分页、最热/最新切换与受控物理回顶；页面测试或 H5 手测记录验证切换后视口确实回到顶部
- [ ] 4.4 在 `pages.json` 注册广场与详情路由；在 `ENTRY_REGISTRY` 单一定义 `teamCommunity`，更新内置 `entry-layout.json` 版本并把入口置于“我的队伍”之后，补齐中英文 i18n；运行 entryConfig 相关测试验证布局 key 合法且无重复

## 5. 公开详情、评分与评论

- [ ] 5.1 先建 `CommentComposer.vue`、`CommentList.vue` 与 `LoginCommentGate.vue`，实现一人一条的创建/编辑/确认删除、500字符计数、作者标识及游客登录说明；组件测试覆盖trim空值、超长、编辑/删除只出现在自己的评论、作者评论标识
- [ ] 5.2 扩展 community store：公开详情缓存、登录后评论游标、评分/评论响应原子回填列表与详情；单测覆盖游客不拉评论、登录者加载评论、评分数/均值回填、评论计数增删及401恢复失败状态
- [ ] 5.3 新建 `pages/community/team-detail.vue`，用现有 `MemberReadonlyCard` 展示公开快照并接入评分/评论组件；验证游客可看队伍和评分但无评论正文、登录后可看评论和打分、作者只可评论不可自评、404/下架显示统一不可用状态
- [ ] 5.4 在公开详情挂载 `LoginModal` 并把主动评分/评论登录续跑统一接到 `confirmLogin()` / `authGate.notifySuccess()`；集成测试或 H5 手测验证取消不发请求、成功登录回到同一详情且保留未提交输入
- [ ] 5.5 接入公开链接复制/平台分享动作，验证链接打开同一 publication 详情且不含 source team id/payload；H5 与微信开发工具各完成一次打开验证

## 6. 发布生命周期接入私人队伍

- [ ] 6.1 先建 `PublicationActions.vue` 与首次发布确认 UI，覆盖未发布、已发布、已下架、加载/失败状态及查看公开页/同步/下架/重新发布事件；组件测试验证下架必须二次确认、同步无需确认
- [ ] 6.2 扩展 teams/community store 编排发布状态查询和发布管理响应，在已有队伍观察模式成员区上方接入 `PublicationActions`；验证新建/编辑态和空队伍不出现可执行发布动作，已有非空队伍发布后可跳公开详情
- [ ] 6.3 所有发布/同步/重新上架动作走 `confirmLogin()`，下架走登录闸门后原生确认；集成测试覆盖取消、登录续跑、重复发布幂等、同步保留公开 id及反馈汇总
- [ ] 6.4 删除私人队伍后清理前端发布状态缓存，但不从客户端额外依赖一次下架请求；mock 测试验证只调用既有删除端点，重新打开公开详情以服务端404为准

## 7. 跨平台集成门禁

- [ ] 7.1 运行 `pnpm type-check`、`pnpm test`、`pnpm lint`、`pnpm format:check`，全部通过；如触碰历史格式文件按仓库规则执行对应 format write
- [ ] 7.2 启动 H5 后用移动端 UA curl 广场页、公开详情页和改动的队伍编辑页源码请求，均返回200；再在浏览器实测星轨拖到0.0/4.3/5.0、游客/登录权限、分页与发布全流程
- [ ] 7.3 构建微信小程序并在开发工具/真机验证 WXSS 无空规则或不支持选择器、星轨连续滑动和部分填充正确、排序切换物理回顶、LoginModal续跑正常；若改了图标再次跑 `pnpm build:icons`
- [ ] 7.4 运行 `pnpm build:h5` 并检查生产产物；验证 `VITE_PUBLIC_APP_URL` 生成的公开链接、无 `window` 非H5路径、详情直达刷新及404回退符合部署配置
- [ ] 7.5 运行 `openspec validate add-team-rating --strict`，逐项对照 spec 场景与任务验证记录，确认没有把未完成后端契约烟测误标为完成
