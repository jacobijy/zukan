# Design

## Context

见 [proposal.md](proposal.md) 的动机。本仓已有私人队伍 CRUD、队伍观察模式、成员只读卡、登录确认闸门和离线分享码，但私人队伍端点全部鉴权且越权统一 404；分享码没有服务端身份。公开社区因此必须是与私人队伍分离的数据面，而不是放宽 `/teams/:id` 权限。

前端运行于 H5、App 与多种小程序，页面不使用 Vue Router；`src/pages.json` 管路由。公开页面必须支持游客请求；写操作继续复用 Bearer、401 refresh 与 `confirmLogin()`。头像只有本机数据，不能作为公开作者资料；公开作者只显示服务端账号的 `display_name`（若后端无显示名则回落 `username`）。

本次横跨 zukan 前端与独立 zukan-server 后端仓；本仓以 `docs/data/team-community.md` 为双方接口权威，不直接修改后端实现。

## Goals / Non-Goals

**Goals:**

- 私人队伍与公开快照边界清晰：未发布内容永不从社区接口暴露。
- 游客可无障碍发现和查看队伍；评论正文与参与互动形成明确的登录边界。
- 评分输入在移动端以滑动方式精确到 0.1，并在 H5 保留键盘可操作性。
- 热榜可解释、抗「一票满分」与反复改分刷活跃，并具备稳定分页。
- 公开 id、反馈历史与生命周期稳定；同步阵容不破坏已有链接与反馈。

**Non-Goals:**

- 不把离线分享码变成公开身份，也不从公开队伍直接导入私人队伍（可后续单独设计）。
- 不做回复、点赞、举报、审核后台、屏蔽用户、富文本或版本历史。
- 不做公开用户主页、服务端头像或关注系统。
- 不在客户端重算全局热榜；前端只消费服务端排序。
- 不修改分享码二进制格式和现有私人队伍 CRUD 契约。

## Decisions

### 1. 私人队伍与公开记录分表，以稳定公开 id 关联

服务端建议使用三张新表（具体 SQL 由后端仓决定）：

```text
private teams                         team_publications
+ id (uuid)                  1 <----> + id (uuid, public id)
+ owner_id                            + source_team_id UNIQUE, FK
+ name                                + owner_id
+ payload                             + name_snapshot
                                      + payload_snapshot
                                      + status: listed | unlisted
                                      + published_at
                                      + content_updated_at
                                      + created_at / updated_at

team_publications 1 <---- * team_ratings
                           UNIQUE(publication_id, user_id)
                           rating_tenths SMALLINT CHECK 0..50
                           created_at / updated_at

team_publications 1 <---- * team_comments
                           UNIQUE(publication_id, user_id)
                           content TEXT CHECK char_length(trim(content)) 1..500
                           created_at / updated_at
```

公开记录保存名称与 payload 快照，不在公开读请求中反查私人队伍。这保证作者未同步的修改不泄露，也让公开详情查询稳定。`source_team_id` 对公开响应永不输出；仅作者管理状态可以通过私人队伍 id 查询。

`DELETE /teams/:id` 与公开记录下架必须在同一服务端事务中完成，不能依赖客户端先下架，否则离线客户端或旧版本会留下孤立公开内容。删除源队伍时不物理删除发布记录：`source_team_id` 可置空或保留软删除关联，历史评分/评论保留，未来是否允许恢复由后端决定；本次不会提供无源记录重新上架能力。

**备选：直接公开现有 teams 行。** 拒绝，因为会打破越权 404 的隐私契约，且私人编辑会无意实时改变公开内容。

**备选：每次同步生成新公开 id。** 拒绝，因为链接失效且轻微配装调整会清空积累反馈。

### 2. 发布管理 API 与公开读取 API 分离

建议契约（最终字段详见实现时新增的 `docs/data/team-community.md`）：

```text
作者管理（Bearer，写操作 confirmLogin）
GET    /teams/:team_id/publication             查询发布状态（无记录返回 publication:null）
POST   /teams/:team_id/publication             首次发布 / 已下架时重新上架（幂等）
PUT    /teams/:team_id/publication             以当前私人队伍同步快照
DELETE /teams/:team_id/publication             下架（204，不物理删）

公开读取（匿名可用；如果带有效 Bearer，可额外返回 viewer 字段）
GET /community/teams?sort=hot|new&limit=20&cursor=...
GET /community/teams/:publication_id

登录后读取/写入
GET    /community/teams/:id/comments?limit=20&cursor=...
PUT    /community/teams/:id/rating              { rating_tenths: 43 }（upsert）
POST   /community/teams/:id/comment              { content: "..." }
PUT    /community/teams/:id/comment              { content: "..." }（当前用户唯一评论）
DELETE /community/teams/:id/comment              204
```

公开列表与详情在无 Authorization 时正常返回。前端可选地附带现有 token，但必须避免「游客本地恰有过期 token导致公开读取 401」：公开内容请求本身不启用 `recoverUnauthorized`，后端对无效/过期的可选 token按游客处理；评论端点和写端点才严格鉴权。详情公开主体与登录者私有 viewer 数据分开：`viewer` 只含 `is_owner`、`rating_tenths`、`comment`，游客省略/null。

每个公开列表项直接携带归一化 `payload`（最大32KiB、最多6成员），避免复刻私人列表 N+1 详情预取。20条上限最坏约640KiB，实际 payload 远小于上限；若后端测得响应过大，再把列表投影改成 `members_preview`，不改变用户行为。

**备选：把社区函数加到现有 `teamsApi`。** 拒绝，现有模块的显式不变量是「所有端点均要求 Bearer」，混入公开请求容易误带登录假设；使用独立 `teamCommunity.ts` 更清楚。

### 3. 游标分页而非 offset

热榜分数和评论更新时间会在浏览期间变化，offset 易产生重复或漏项。API 返回不透明 `next_cursor`，服务端内部编码排序键与 id；前端不得解析。排序参数变化后游标立即作废。

- `new`：`published_at DESC, id DESC`。
- `hot`：`hot DESC, comment_count DESC, published_at DESC, id DESC`，仅 `rating_count > 0`。
- 评论：`updated_at DESC, id DESC`。

前端 store 每个排序维护独立 `{items,nextCursor,loaded,loading}`，切换时不混用；可缓存已加载页以返回时秒开，但显式刷新从第一页替换。

### 4. 热榜服务端计算，并固定 v1 参数

单条当前评分 `rating_tenths` 先除以10进入星级质量分：

```text
q   = (5 * 3.5 + sum(rating_tenths / 10)) / (5 + rating_count)
h   = sum(exp(-age_days / 7))
      where updated_at >= now - 30 days
      and each (publication, user) has one current row
hot = q * (1 + ln(1 + h))
```

评分 upsert 只有一行，所以天然只算该用户最新事件；更新评分会刷新该行 `updated_at`。`avg_tenths` 由 `round(sum(rating_tenths) / count)` 得到 0..50 整数，前后端都显示 `(avg_tenths / 10).toFixed(1)`；无评分时 `avg_tenths=null,count=0`，与真实0.0评分分开。

生产实现可使用物化列/定期刷新榜单或查询时表达式；接口只承诺排序，不向客户端暴露 `hot`，因此可在不改变 UI 契约时优化。参数在 v1 固定，避免前端与服务端漂移。

**备选：原始均分 × 评分数。** 拒绝，新内容几乎无法进入榜单且一票满分不稳定。

**备选：评论也计入近期活跃 h。** 暂不采用；评论容易水贴且游客看不到正文。评论数仅作为同分 tie-break。

### 5. 评分值全链路使用整数十分之一星

持久化、API 与前端 model 均使用 `rating_tenths: number`，合法整数范围0..50；仅展示时除以10。数据库约束、后端输入校验和前端纯函数三层一致。这样不受浮点误差和不同语言舍入口径影响。

评分与评论分别提交，互不强制绑定。评分 upsert 返回 `{rating:{avg_tenths,count}, viewer_rating_tenths}`，前端用响应原子更新详情和列表缓存，不进行乐观均值猜测；失败时保留编辑中的选择供重试。

### 6. 星星由单一图形件负责，输入层与展示层分离

组件先于页面建立：

```text
components/community/
  StarRating.vue          纯展示；props valueTenths:number|null, count?, size?
  StarRatingInput.vue     v-model:number；触摸/鼠标/键盘映射，emit change/commit
  RatingComposer.vue      数值气泡、StarRatingInput、保存按钮、忙碌/错误态
```

`StarRating` 用两层完全相同的五颗星：底层灰色空星，上层金色实星放在 `overflow:hidden` 容器；上层宽度为 `valueTenths / 50 * 100%`。复用现有 `star` / `star-fill` 图标 path，并保持五颗固定间距；不用 `clip-path`、mask 或 CSS 渐变画星，保证 WXSS/App 兼容。小程序字体路径与非小程序 SVG 必须保持同名同形，若新增/改 `data-ic` 必跑 `build:icons`。

`StarRatingInput` 的透明命中层覆盖完整星轨，并在开始时通过 `uni.createSelectorQuery().in(instance)` 获取 `left,width`。pointer/touch 的页面坐标映射为：

```text
ratio = clamp((clientX - left) / width, 0, 1)
value = clamp(round(ratio * 50), 0, 50)
```

触摸开始即更新，移动持续预览，结束只更新本地选择；用户再点「保存评分」才发一次 PUT。组件保留上次服务器值供取消/失败恢复。H5 渲染等价 `role="slider"`、`aria-valuemin=0`、`aria-valuemax=50`、`aria-valuenow` 和一位小数文本；方向键每次±1（0.1星），Home/End 到0/50。uni-app 非 H5 平台至少提供清晰的一位小数数值和大于44px的触摸轨。

0.0 是合法差评，必须可从左边缘选到；`null` 才代表未评分。滑块轨宽固定为五颗星整体，左右不额外留会映射成值的 padding。

### 7. 页面组件与状态分层

先建立可复用组件，再组页面：

```text
components/community/
  CommunityTeamRow.vue       广场行：作者/队名、TeamMemberStrip、规则、StarRating
  CommunitySortTabs.vue      最热/最新，受控 modelValue
  PublicationActions.vue     发布/同步/下架状态与确认，不持有 API 状态
  RatingComposer.vue
  CommentComposer.vue        新建/编辑同一表单，500字符计数
  CommentList.vue            评论项与我的编辑/删除动作
  LoginCommentGate.vue       游客只显示评论数和登录说明

pages/community/
  teams.vue                  广场列表
  team-detail.vue            公开详情

store/teamCommunity.ts
  按 sort 的列表缓存、公开详情缓存、分页/刷新、评分与评论响应回填
```

`teamCommunityApi` 只做 HTTP 与边界类型；`services/teams/community.ts` 对 payload、评分、评论进行防御性归一并提供坐标到 tenths 的纯函数，便于单测。公开 payload 仍走现有 `normalizePayload()`，避免社区页复制规则表。

所有页面根节点绑定 `usePageSafeArea()`。列表采用普通 `scroll-view` + 游标追加；预计首版数量无需虚拟化。若以后改 `VirtualList`，切换排序必须受控 `scroll-top` 回顶，而不只重置内部窗口。

### 8. 发布入口使用观察页的独立操作区，不改变离线分享按钮语义

现有导航栏分享图标明确代表离线分享码。为了避免把「私下分享」和「公开发布」藏在同一个不具跨端一致性的下拉菜单，观察模式在成员列表上方放一条 `PublicationActions` 状态条：

```text
未发布：  [发布到广场]
已发布：  [查看公开页] [同步更新] [下架]
已下架：  [重新发布]
```

首次发布弹居中确认，明确“任何人都能看到队伍内容；评论需登录”；下架使用原生 `uni.showModal` 二次确认。同步更新无需二次确认，但按钮文案明确覆盖公开版本。新建/编辑模式不展示该区域，必须先保存并回观察模式。

这修正了探索阶段「放在分享菜单」的初始设想：当前代码没有通用下拉菜单，导航栏空间也已经同时承载分享与编辑；新建菜单会增加可访问性和小程序弹层成本。独立状态条更能表达发布生命周期，且不改变分享码既有心智。

### 9. 视觉方向：把“评分”做成唯一强记忆点，其余沿用队伍语汇

视觉不另造一套社区皮肤，延续现有冷灰页面、白色玻璃面板与珊瑚红主操作；把唯一新增的强调色用在星级：

```text
page mist       #F5F6F8   页面底色
ink             #24262B   主文本
muted           #8F96A3   次文本/空星
coral action    #E04F47   发布、保存等主动作
rating gold     #F4B740   亮星与数值气泡
rating shadow   #D79A24   星级按下/边缘
```

字体沿用应用系统字体，不为两个页面引入远程字体（多平台与离线构建不可靠）。数据数字采用等宽数字特性 `font-variant-numeric: tabular-nums`，不把元信息整体改成 monospace。

广场不做通用“大数字 + 渐变 hero”。首屏最有辨识度的是横向五颗星轨与紧邻的队伍成员球形缩略图，卡片结构服务于比较：

```text
+------------------------------------+
| 队伍广场                 [最热 最新] |
+------------------------------------+
| 小智 · 冠军双打队            4.7 > |
| (●) (●) (●) (●) (●) (●)   ★★★★★ |
| 双打  Champions  38评分  12评论     |
+------------------------------------+
```

详情页保持左对齐阅读流，先给队伍与成员内容，再给评分大区块，最后评论：

```text
+------------------------------------+
| < 冠军双打队                        |
| 小智  双打 / Champions  更新于...    |
| [六张 MemberReadonlyCard]           |
|------------------------------------|
| ★★★★▎ 4.3      38 人评分             |
| [滑动星轨  你的评分 4.3] [保存评分]  |
|------------------------------------|
| 评论 12                             |
| 游客：[登录后查看评论并参与评分]      |
| 登录：[我的短评编辑器] [评论列表]     |
+------------------------------------+
```

不为每一块套同半径卡片：队伍成员继续用既有卡，评分区用一条横向金色标尺般的强元素，评论以分隔线列表呈现。动效只用于用户拖动星轨时数值气泡跟随和保存成功的轻微星光脉冲；遵守 reduced-motion，避免列表逐项入场动画。

### 10. 入口与分享链接

`ENTRY_REGISTRY` 新增 `teamCommunity` 条目，内置布局在 `teams` 后插入；远端布局版本递增以便已安装客户端更新。页面注册为：

```text
/pages/community/teams
/pages/community/team-detail?id=<publication_id>
```

小程序/App 内部分享路径使用上述页面路由。H5 对外链接需要可配置的公开前端 origin；新增 `VITE_PUBLIC_APP_URL`（生产必填，末尾无斜杠），生成 `/pages/community/team-detail?id=...` 对应的 H5 URL。开发环境缺省使用当前 location origin；非 H5 不读取 `window`。复制动作继续使用 `uni.setClipboardData`。公开链接只含 publication id，绝不含私人 team id 或 payload。

## Risks / Trade-offs

- **[作者更新快照后历史评论可能针对旧版本]** → 详情显示“公开内容更新于”，同步确认文案提醒评分评论保留；不在 v1 引入版本链。
- **[0.1步进在窄屏上每档物理宽度很小]** → 拖动时持续显示一位小数气泡，并提供H5键盘±0.1；保存前显式确认，不把手指抬起直接提交。
- **[公开列表携带完整 payload 可能放大响应]** → 首版限制20条且 payload 已有32KiB硬上限；监控响应体，必要时切到 members_preview 投影。
- **[热榜随时间衰减导致游标快照不完全稳定]** → 不透明游标包含服务端排序快照时间；同一分页会话使用同一 `as_of` 计算，刷新才取得新榜单。
- **[评分更新可刷新近期活跃，用户可周期性刷榜]** → 每用户仅一行且热度增量有上限；后端可加写频率限制，未来在不改接口的情况下引入更新时间冷却。
- **[评论只对登录用户可见，不利于游客理解讨论质量]** → 游客仍可见评论数，并得到明确登录说明；这是产品已确认的访问边界。
- **[无审核/举报会留下治理缺口]** → v1 使用纯文本和500字限制、预留稳定评论 id；正式开放前后端至少需要运营级删除能力，但不纳入客户端本次范围。
- **[后端未同步上线导致新页面不可用]** → 前端功能与入口只在契约端点部署后发布；可通过布局 JSON 暂不下发入口做软开关。

## Migration Plan

1. 在 zukan-server 依据接口文档新增表、约束、索引与端点；部署数据库迁移时不触碰现有 teams 行。
2. 先上线后端公开读取与作者管理端点，验证游客请求、权限边界、删除源队伍事务下架和热榜查询。
3. 上线前端页面与组件，但远端布局暂不加入 `teamCommunity`，通过直达路由完成联调。
4. 验证 H5 / App / 微信小程序的星轨触摸、公开链接、游客详情与登录续跑后，提升入口布局版本开放广场。
5. 回滚前端时从远端布局移除入口；后端表与数据保留。回滚后端时先移除入口并等待客户端配置刷新，旧客户端请求显示通用不可用状态，不删除反馈数据。

## Open Questions

- H5 生产公开 origin 的最终域名尚未写入本仓配置；实现时由部署环境提供 `VITE_PUBLIC_APP_URL`，不影响路由/API/任务拆分。
- 热榜查询采用实时 SQL、缓存表还是周期物化由 zukan-server 的数据规模与压测结果决定；接口排序与 `as_of` 游标语义不变。
