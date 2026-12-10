# 队伍广场 · 公开队伍详情（Team Community）

把已保存的私人队伍**显式发布**为公开快照，让其他玩家浏览、评分与留言。
接口与权限权威见 [../data/team-community.md](../data/team-community.md)；私人队伍
本身见 [teams.md](teams.md)，离线分享码见 [../data/share-codes.md](../data/share-codes.md)。

## 页面

| 页面 | 路径 | 职责 |
|---|---|---|
| 队伍广场 | `pages/community/teams` | 游客可进；最热 / 最新切换、上拉分页、空态与重试 |
| 公开队伍详情 | `pages/community/team-detail` | 游客看队伍快照 + 评分均值；登录后看评论、评分、留言 |
| 发布入口 | `pages/teams/team-edit` 观察模式 | 成员区上方 `PublicationActions` 状态条 |

- 入口卡在 `ENTRY_REGISTRY` 定义为 `teamCommunity`（复用 `hub-team` 位图），
  内置布局排在「我的队伍」之后；版本号递增以便已安装客户端拉到新布局。
- 两页均绑定 `usePageSafeArea()`；公开详情 fallback 回广场页。
- 公开链接只含 publication id：`/pages/community/team-detail?id=...`，H5 对外链接由
  `services/share/public-team-link.ts` 生成（`VITE_PUBLIC_APP_URL` 优先，开发回落当前 origin）。

## 发布生命周期（作者）

```
私人队伍（观察模式）
  ├─ 未发布   [发布到广场]   -> 确认弹窗 -> POST /teams/:id/publication
  ├─ 已发布   [查看公开页] [同步更新] [下架]
  │             同步: PUT 覆盖快照，保留公开 id / 评分 / 评论
  │             下架: 原生二次确认 -> DELETE（记录置 unlisted，反馈保留）
  └─ 已下架   [重新发布]     -> 复用原公开 id
```

- 新建 / 编辑模式不显示发布条；空队伍发布按钮禁用并提示。
- 发布、同步、重新发布、下架都过 `confirmLogin()`；失败只 toast，不改变本地草稿。
- 删除私人队伍时服务端在同一事务内自动下架；前端在 `teams.vue` 删除成功后
  `communityStore.forgetTeam(id)` 清本地发布缓存，**不额外发下架请求**。

## 游客 / 登录边界

| 内容 | 游客 | 登录 |
|---|---|---|
| 队伍快照、评分均值与评分数、评论数 | 可看 | 可看 |
| 评论正文列表 | 不可（`LoginCommentGate` 引导） | 可看 |
| 评分 | 不可（评论门禁提示参与评分） | 非作者可打 |
| 评论 | 不可 | 非作者 / 作者都可写；一人一条 |

登录成功后详情页强制重取 `openTeam(id, true)`，拿到 `viewer`（is_owner / 我的评分 /
我的评论 id），再 `loadComments(id, true)`；`LoginModal` 与 `authGate.notifySuccess()` 沿用
现有登录流程。

## 详情页布局

```
作者 / 赛制规则 / 更新时间      ★★★★☆ 4.3 1 人评分   ← 评分在顶部右侧
[紧凑成员卡 ×6：图标 + 名称/性格 | 招式 2×2]   ← 无加点
[评论面板]
   ├ 5 颗可点星（我的评分 / 空星）+ 提示（作者显示不可自评；游客点星去登录）
   └ 评论编辑器 / 评论列表
```

成员卡是 `CommunityMemberCard`：小立绘 + 名称 / 形态 / 性格，招式 2×2 排在名称右侧、
首行与名称顶部对齐（属性用于 chip 配色），不展示 SP/IV/EV。

## 评分控件

```
StarGlyph       实心星（MP 字体 star-fill / H5 内联 SVG，同一 path）
StarRating      只读：底灰星 + 金色裁切层，宽度 = tenths/50；null 显示「暂无评分」
StarPicker      整星点选（1–5，App Store 风格）
RatingEntry     评论区入口：5 颗可点星展示自己的评分（无则空星）+ 提示文案
CommunityMemberCard  公开详情紧凑成员卡：小立绘 + 名称 / 形态 / 性格 / 招式
```

- 值全链路为整数 `rating_tenths`（0..50）；**输入为整星 1–5**，提交时换算为 `stars × 10`，
  均分展示仍保留一位小数。
- 评论区入口：5 颗星铺满整行，提示文字在下一行居中，显示自己的评分（无则空星）。
- 点第几颗星就是几星：先立刻点亮到该星做预览，约 320ms 后再弹原生确认框
  「提交 N 星评分？」，确认才发 PUT；取消恢复原星数。没有中间选星弹层。
- 作者不显示评分入口，改为提示「作者不能给自己的队伍评分」；游客显示空星 + 登录引导。

## 评论

- 评论列表按更新时间倒序；只有 `is_mine` 的评论显示编辑/删除，删除走原生二次确认。
- 我的评论在列表中展示；编辑时在列表上方出现 `CommentComposer`（预填内容）。
- 一人一条：`viewer_comment` 保证即使不在当前页也能编辑；`POST` 冲突时提示直接编辑。
- 纯文本、trim 后 1..500 码点；不做富文本 / 举报 / 回复。

## 状态与分层

| 关注点 | 位置 |
|---|---|
| HTTP（公开读 + 鉴权写 + 作者管理） | `src/services/api/teamCommunity.ts` |
| 边界类型 / 归一 / 比例映射 / 评论校验 | `src/services/teams/community.ts` |
| 公开链接 | `src/services/share/public-team-link.ts` |
| 广场分页（按排序独立）、详情、评论、评分/评论回填、发布状态 | `src/store/teamCommunity.ts` |
| 组件 | `src/components/community/*` |

## 页面坑点

- 排序切换必须**受控 `:scroll-top` 回顶**（先置 1、nextTick 归 0），只换数据会留下
  物理视口在旧位置、顶部空白。见 [../architecture/mp-weixin-pitfalls.md](../architecture/mp-weixin-pitfalls.md)。
- 公开详情请求不启用 `recoverUnauthorized`：本地过期 token 应降级为游客，而不是弹登录。
- 星轨部分填充用「固定尺寸星 + overflow 裁切层」，不用 `clip-path` / mask / 背景渐变；
  小程序 WXSS 对它们的支持不一致。
- `StarGlyph` 的 H5 SVG 与 MP 字体字形必须同 path；改图形时同步
  `components/icon/extra/star-fill.svg` 并跑 `pnpm build:icons`。
