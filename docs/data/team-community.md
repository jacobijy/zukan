# 队伍发布与社区评分（Team Community）

把**已保存的私人队伍**显式发布为公开快照，供其他玩家在「队伍广场」浏览、评分与评论。
私人队伍 CRUD 见 [teams.md](teams.md)，离线分享码见 [share-codes.md](share-codes.md)；
三者互不替代：

| 形态 | 可见范围 | 身份 | 可评分 |
|---|---|---|---|
| 私人队伍 `/api/v1/teams` | 仅本人 | 登录用户 | 否 |
| 离线分享码 | 拿到字符串的人 | 无（导入即新建私人队伍） | 否 |
| 公开记录 `/api/v1/community/teams` | 所有游客与登录用户 | 稳定公开 id | 是 |

服务端原始实现位于 zukan-server 仓；本文是前端对接的**契约权威**。响应一律
`Cache-Control: no-store`。JSON API 前缀 `/api/v1` 由前端 `rest` 客户端统一补齐。

## 总览

| 方法/路径 | 鉴权 | 用途 | 成功状态 |
|---|---|---|---|
| `GET /community/teams?sort=&limit=&cursor=` | 可选 | 广场列表（默认最热） | 200 |
| `GET /community/teams/:id` | 可选 | 公开详情 | 200 |
| `GET /community/teams/:id/comments?limit=&cursor=` | 必需 | 评论正文列表 | 200 |
| `PUT /community/teams/:id/rating` | 必需 | 新增/覆盖当前用户评分 | 200 |
| `POST /community/teams/:id/comment` | 必需 | 创建当前用户评论 | 201 |
| `PUT /community/teams/:id/comment` | 必需 | 编辑当前用户评论 | 200 |
| `DELETE /community/teams/:id/comment` | 必需 | 删除当前用户评论 | 204 |
| `GET /teams/:team_id/publication` | 必需 | 查询私人队伍的发布状态 | 200 |
| `POST /teams/:team_id/publication` | 必需 | 首次发布 / 重新上架 | 201 或 200 |
| `PUT /teams/:team_id/publication` | 必需 | 用当前私人队伍同步快照 | 200 |
| `DELETE /teams/:team_id/publication` | 必需 | 下架（保留反馈） | 204 |

### 鉴权语义

- **可选鉴权**的公开端点：无 `Authorization` 或以游客身份正常返回；携带**有效**
  Bearer 时额外返回 `viewer` 字段。无效 / 过期 token **按游客处理**，不返回 401，
  避免本地过期登录态卡住公开页面。
- **必需鉴权**的端点：缺失 / 无效 token 一律 `401 UNAUTHENTICATED`；归属只看令牌
  用户，**不信任**请求体里的 user / author id。
- 公开响应永不包含 `source_team_id` 或任何私人队伍标识。

## 权限矩阵

| 操作 | 游客 | 登录（非作者） | 登录（作者） |
|---|---|---|---|
| 浏览广场 / 公开详情 | 可 | 可 | 可 |
| 查看评分汇总 | 可 | 可 | 可 |
| 查看评论正文 | **不可** | 可 | 可 |
| 提交评分 | 不可 | 可 | **不可（403）** |
| 创建/编辑/删除自己的评论 | 不可 | 可 | 可 |
| 查看公开页 / 同步 / 下架 | — | 不可 | 可 |

## 数据结构

### 公开队伍（列表项与详情共用）

```jsonc
{
  "id": "0b9c2f6a-8f4e-4d1a-9c3e-6a5d7f8e9b10", // 稳定公开 id
  "name": "冠军双打队",
  "author": { "id": "u_123", "display_name": "小智" },
  "payload": { "format": "doubles", "ruleset": "champions", "members": [ /* TeamPayload，≤6 */ ] },
  "rating": { "avg_tenths": 43, "count": 38 },   // 无评分时 avg_tenths=null、count=0
  "comment_count": 12,
  "published_at": "2026-11-20T09:00:00Z",
  "content_updated_at": "2026-12-01T12:30:00Z",
  "viewer": {
    "is_owner": false,
    "rating_tenths": 40,        // 当前用户评分；无则 null
    "comment_id": "c_456"       // 当前用户评论 id；无则 null
  }
}
```

- `payload` 与私人队伍同一结构，前端落地时仍走 `normalizePayload()` 防御。
- 列表项携带完整 payload，供成员缩略条渲染；不另设详情预取。
- `viewer` 仅在携带**有效** token 时出现；游客响应省略该字段。
- `author.display_name` 由服务端决定（账号显示名优先，缺失回落用户名）。显示名**用户可自行修改**
  （`PUT /auth/profile`），改后这里立即是新值；口径与登录响应见
  [../security/user-profile.md](../security/user-profile.md)。
- `rating.avg_tenths` 是 0..50 的整数（`round(sum(rating_tenths) / count)`），
  **无评分必须为 `null`**，与真实 `0`（0.0 星）区分。
- 时间戳 RFC3339 / UTC，以 `Z` 结尾。

### 广场列表

`GET /community/teams?sort=hot&limit=20&cursor=...`

```jsonc
{
  "items": [ /* 公开队伍（含 payload、viewer 可选） */ ],
  "next_cursor": "eyJ2IjoxLC..." ,
  "as_of": "2026-12-08T09:00:00Z",
  "total": 137                  // 可选；本次排序当前可见总数
}
```

- `sort`：`hot`（默认）或 `new`，其他值 `400 INVALID_INPUT`。
- `limit`：默认 20，范围 1..50。
- `cursor`：**不透明字符串**，前端不得解析；缺失表示第一页；`next_cursor` 为
  `null` 表示没有下一页。排序变化后旧游标作废：把 `hot` 会话的游标用于 `new`（或反之）
  统一返回 `400 INVALID_INPUT`，前端应回到第一页重新拉取。
- 两种排序都只返回 `status=listed` 的记录。
- 同一分页会话（相同 `as_of`）内顺序稳定；刷新时取得新的 `as_of` 与热榜快照。
- 前端列表项以 `id` 去重。

排序：

```text
new: published_at DESC, id DESC
hot: hot DESC, comment_count DESC, published_at DESC, id DESC
     且只包含 rating.count > 0 的记录
```

### 最热公式（v1 固定）

```text
q   = (C * m + Σ(rating_tenths_i / 10)) / (C + n)
C   = 5（先验票数）
m   = 3.5（先验均分）
n   = 当前评分数（当前评分即时统计）

h   = Σ exp(-age_days_i / τ)
τ   = 7（天）
age_days_i = (as_of - updated_at_i) / 86400
             仅统计 updated_at_i 在 as_of 前 30 天内的当前评分
             每位用户只有一条当前评分行，因此每人最多贡献 1

hot = q * (1 + ln(1 + h))
```

- 评分覆盖只更新同一行的 `updated_at`，评分数不变。
- 质量分使用当前评分；`h` 只吃最近 30 天内的事件，更早的评分仍计入均分与评分数。
- 同一 `as_of` 的聚合按 `updated_at <= as_of` 计算，保证同一分页会话顺序稳定。已知边界：
  评分是覆盖同一行、没有历史；若某条评分在第一页之后被更新，它会从该会话的聚合中消失，
  可能造成轻微重排。前端按 `id` 去重即可，不需要特殊处理。
- `hot` 不对外暴露；服务端可用 SQL、缓存或物化视图实现，排序语义不变。

### 公开详情

`GET /community/teams/:id` 返回单个「公开队伍」对象。不存在、已下架或不可见时统一
`404 NOT_FOUND`（不区分是否曾存在）。

### 评论

`GET /community/teams/:id/comments?limit=20&cursor=...`（必需登录）

```jsonc
{
  "items": [
    {
      "id": "c_456",
      "author": { "id": "u_789", "display_name": "小茂" },
      "content": "双打轮转很稳，但是怕岩崩。",
      "is_mine": false,
      "is_team_author": false,
      "created_at": "2026-12-02T10:00:00Z",
      "updated_at": "2026-12-02T10:00:00Z"
    }
  ],
  "total": 12,
  "next_cursor": null,
  "viewer_comment": { /* 当前用户评论；无则 null；不受分页影响 */ }
}
```

- 排序：`updated_at DESC, id DESC`，游标同广场。
- 每个用户对同一公开队伍**至多一条**评论；`viewer_comment` 保证前端总能找到自己的
  评论（即使不在当前页）。
- `is_team_author` 用于在 UI 标注「作者」。
- 内容为纯文本，禁止富文本 / HTML 渲染。

### 前端语义（详情页与评论）

- **详情失败分两类**：`404` → `detailError = 'not-found'`，显示「不存在 / 已下架」；
  其他错误 → `'load-failed'`，显示「加载失败 + 重试」（`openTeam(id, true)`）。
- **评论首屏失败**：`comments[id].error = true` 且 `loaded = false`，页面显示
  「加载失败 + 重试」，不伪装成「还没有评论」，也不显示编辑器；重试（`loadComments(id, true)`）
  先清 error。分页失败只 warn，不把已加载列表换成错误态。
- **自己的评论始终可见**：`viewer_comment` 可能不在当前分页。前端把它合并进传给
  `CommentList` 的列表（当前页已有同 id 时不重复），按 `updatedAt` 降序插入，
  因此编辑 / 删除入口对自己始终可用。
- **长度按 Unicode 码点**：`textarea` 不设 `maxlength`（`-1`），避免 emoji 被按
  UTF-16 码元截断；上限由码点计数与 `validateCommentContent` 控制（1..500 码点），
  后端仍是最终闸门。
- **发布状态请求代数**：`loadPublication` 的迟到 GET 不覆盖刚写入的 POST 结果；
  「重新发布」按钮在队伍不可发布（未保存 / 无成员）时禁用，与首次发布一致。

### 评分

`PUT /community/teams/:id/rating`

```jsonc
// 请求
{ "rating_tenths": 43 }   // 整数 0..50，即 0.0..5.0，步进 0.1

// 200 响应
{
  "rating": { "avg_tenths": 43, "count": 38 },
  "viewer_rating_tenths": 43
}
```

- 幂等 upsert：首次创建、再次覆盖同一行。
- `0` 与 `50` 均合法；`0` 表示真实 0.0 星差评。
- 作者给自己评分 → `403 SELF_RATING_FORBIDDEN`。
- 非整数、负数、>50 → `400 INVALID_INPUT`。

### 评论写入

```jsonc
// POST /community/teams/:id/comment   201
// PUT  /community/teams/:id/comment   200
{ "content": "双打轮转很稳" }

// 响应用同一个评论对象 + 最新计数
{ "comment": { /* CommunityComment */ }, "comment_count": 13 }
```

- `content` trim 后长度 1..500（Unicode 字符），纯文本；空 / 超长 `400 INVALID_INPUT`。
- 已有评论时再 POST → `409 COMMENT_EXISTS`（前端引导编辑）。
- PUT / DELETE 作用于「当前用户的评论」；没有自己的评论 → `404 NOT_FOUND`。
- 作者可以评论自己的公开队伍（`is_team_author=true`），但仍不能评分。
- DELETE 成功 204，`comment_count` 由客户端本地减一或以重新拉取为准。

### 作者发布管理

`GET /teams/:team_id/publication`

```jsonc
// 未发布
{ "publication": null }

// 已发布 / 已下架
{
  "publication": {
    "id": "0b9c2f6a-...",
    "status": "listed",              // listed | unlisted
    "published_at": "2026-11-20T09:00:00Z",
    "content_updated_at": "2026-12-01T12:30:00Z",
    "rating": { "avg_tenths": 43, "count": 38 },
    "comment_count": 12
  }
}
```

`POST /teams/:team_id/publication`

- 无记录 → 创建快照、`status=listed`，**201**。
- 已有记录且 `unlisted` → 复用原公开 id、用当前私人队伍覆盖快照、置为 `listed`，**200**。
- 已有记录且 `listed` → **纯幂等**返回当前状态，**200**：不覆盖快照、不刷新
  `content_updated_at`、不新建第二条。要更新线上快照请用 `PUT`。
- 不改变 `published_at`（首次发布时间）；重新上架/同步时更新 `content_updated_at`。
- 成功响应与 GET 同形：`{ "publication": { ... } }`。

`PUT /teams/:team_id/publication`

- 有记录时用当前名称与 payload 覆盖快照，保持原 `status`，更新 `content_updated_at`，**200**。
- 无记录 → `404 NOT_FOUND`。
- 公开 id、评分、评论全部保留。
- 成功响应与 GET 同形：`{ "publication": { ... } }`。

`DELETE /teams/:team_id/publication`

- 置为 `unlisted`，保留评分与评论，**204**。
- 不存在时同样 **204**（幂等）。
- 私人队伍 `DELETE /teams/:id` 必须在同一服务端事务内把对应公开记录置为 `unlisted`；
  不物理删除发布记录与反馈。
- 用户账号被删除时，其公开记录、评分与评论由服务端级联清理（当前无公开的删号接口，
  此条用于约束数据生命周期）。

## 错误处理

统一错误体 `{ "error": "<可展示文案>", "code": "<稳定码>" }`，前端按 `code` 分支：

| HTTP | code | 触发 | 前端处理 |
|---|---|---|---|
| 400 | `INVALID_INPUT` | 评分越界/非整数、评论空或超长、sort/limit/cursor 非法 | 修正后重试；文案可直接展示 |
| 401 | `UNAUTHENTICATED` | 必需鉴权端点缺 token / 失效 | 走会话恢复；主动操作用 `confirmLogin()` |
| 403 | `SELF_RATING_FORBIDDEN` | 作者给自己评分 | 禁用评分控件；兜底提示 |
| 404 | `NOT_FOUND` | 公开 id 不存在/已下架、无自己的评论、非本人管理发布 | 公开页显示统一不可用；管理操作提示不可用 |
| 409 | `COMMENT_EXISTS` | 用户已有评论仍 POST | 切换为编辑自己的评论 |

## 前端对接约定

- HTTP 客户端：`src/services/api/teamCommunity.ts`（独立于 `teams.ts`，公开端点不要求 token）。
- 公开读取：可带 `getToken()` 但不启用 `recoverUnauthorized`；401 不再重试，按游客降级。
- 评论读取与全部写入：带 Bearer 并开启 `recoverUnauthorized`。
- 写操作入口统一 `confirmLogin()`；触发页面必须挂 `LoginModal` 并接
  `authGate.notifySuccess()`（见 [../security/auth-session.md](../security/auth-session.md)）。
- 评分值全链路整数 `rating_tenths`；展示统一 `(tenths / 10).toFixed(1)`。
- 公开链接只含公开 id：`pages/community/team-detail?id=<publication_id>`；H5 对外链接
  用 `VITE_PUBLIC_APP_URL` 拼 origin，绝不带私人 team id 或 payload。
- 页面与组件细节见 [../features/team-community.md](../features/team-community.md)。
