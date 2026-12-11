# 游戏新闻（Game News）

资料中心「资讯」分区下的**游戏新闻**板块，替换原「官方公告」入口。展示三款在运营作品的
官方简体中文新闻存档：《宝可梦 朱／紫》《宝可梦传说 Z-A》《Pokémon Champions》。

数据来自三个官方新闻站的**构建期全量快照**，后端直接下发，**不实时抓取、不鉴权、不加密**。
与旧「官方公告」的区别：旧板块是 HOME App 的活跃公告（按 `endAt` 过滤），本板块是游戏新闻
**存档**（全量、不裁剪、按发布时间倒序），前端按页动态加载。

> 旧「官方公告」页面已从 `pages.json` 下线（文件与 `/api/v1/notices` 服务仍保留）；HOME 公告
> 后续可能并入本板块，届时只是多一个游戏 tab。历史契约见
> [../archive/notices-page.archived.md](../archive/notices-page.archived.md) 与
> [../archive/notices-api.archived.md](../archive/notices-api.archived.md)。

## 总览

- 前缀：**`/api/v1/news`**（JSON API，响应 `Cache-Control: no-store`）。
- 鉴权：**无**。匿名可访问。
- 数据规模（2026-11 快照）：**523 条**（朱／紫 400、传说 Z-A 52、Champions 71）。
- 更新方式：服务端 systemd timer 每 6 小时增量刷新快照，写入即热更新；客户端无需轮询，
  进入页面拉一次即可。

| 方法/路径 | 用途 | 成功状态 |
|---|---|---|
| `GET /news?game=&kind=&limit=&offset=` | 新闻列表，按 `start_at` 降序 | 200 |
| `GET /news/:id` | 单条 + 正文（小程序内嵌用） | 200 |

### 游戏标识

| `game` | 作品 | 官方源 |
|---|---|---|
| `sv` | 宝可梦 朱／紫 | `https://sv-news.pokemon.co.jp/sc/` |
| `lza` | 宝可梦传说 Z-A | `https://plza-news.pokemon-home.com/sc/` |
| `chp` | Pokémon Champions | `https://champions-news.pokemon-home.com/sc/` |

响应顶层 `games` 会原样带回 `{name, source}`，前端不要硬编码作品名。

## 列表响应 `GET /news`

```jsonc
{
  "updated_at": 1796006685,      // 快照生成时刻（Unix 秒）
  "total": 523,                  // 当前筛选条件下的总数（不是快照总量）
  "limit": 20,                   // 本次生效的分页参数（回显）
  "offset": 0,
  "games": {
    "sv":  { "name": "宝可梦 朱／紫", "source": "https://sv-news.pokemon.co.jp/sc/" },
    "lza": { "name": "宝可梦传说 Z-A", "source": "https://plza-news.pokemon-home.com/sc/" },
    "chp": { "name": "Pokémon Champions", "source": "https://champions-news.pokemon-home.com/sc/" }
  },
  "items": [
    {
      "id": "sv-490",                          // <game>-<源站数字 id>，稳定
      "game": "sv",
      "title": "【预告】波荡水＆铁斑叶即将再次登场！",
      "kind": "1",                             // 源站分类码，前端只用于稳定 key
      "kind_txt": "太晶团体战",                 // 分类显示文案（筛选用它）
      "is_important": false,
      "url": "https://sv-news.pokemon.co.jp/sc/page/490.html",
      "banner_url": "https://sv-news.pokemon.co.jp/sc/page/banner/9_….jpg",
      "start_at": 1795737600,                  // 展示/活动开始时间（Unix 秒）
      "end_at": null,                          // 仅 Champions 有；朱紫/Z-A 恒为 null
      "published_at": null,                    // 仅 Champions 有
      "lang": "zh-Hans"
    }
  ]
}
```

### 字段语义

| 字段 | 说明 |
|---|---|
| `id` | `<game>-<源站 id>`，如 `lza-54`、`chp-881`。**稳定**，可直接做列表 key 与详情请求 |
| `game` | `sv` / `lza` / `chp`，见上表 |
| `title` | 官方简体中文标题 |
| `kind` | 源站分类码（字符串）；不同游戏编码含义不同，**不要跨游戏解释** |
| `kind_txt` | 分类显示文案：太晶团体战 / 大量出现 / 级别对战 / 神秘礼物 / 维护 / 赛制 / 线上大赛 … |
| `is_important` | 源站「重要」标记（列表可加红色徽标） |
| `url` | 官方详情页绝对地址，H5/App 外链打开 |
| `banner_url` | 横幅图绝对地址；可能为 `null` |
| `start_at` | 展示/活动开始时间（Unix **秒**） |
| `end_at` | 展示结束时间；朱紫/Z-A 源不提供，恒为 `null`。**不要用它过滤列表**（存档语义） |
| `published_at` | 源站发布时间；仅 Champions 提供 |
| `lang` | 当前恒为 `zh-Hans` |

### 排序与分页

- 服务端排序：`start_at DESC`，同一时间按源内数字 id 降序。
- `limit` 默认 **20**，最大 200；`offset` 从 0 递增。
- `total` 是**筛选后**总数；`items.len < limit` 表示已到末页。
- 可选筛选：`game`、`kind`（传 `kind_txt` 文案，需 URL 编码）。
- 非法参数（`limit=0/201/abc`、`offset=-1`）→ 400，错误体 `{error, code:"INVALID_INPUT"}`。

## 详情响应 `GET /news/:id`

```jsonc
{
  "id": "lza-54",
  "game": "lza",
  "title": "赠送异色的“哲尔尼亚斯”！",
  "kind": "2",
  "kind_txt": "神秘礼物",
  "is_important": false,
  "url": "https://plza-news.pokemon-home.com/sc/page/54.html",
  "banner_url": "https://plza-news.pokemon-home.com/sc/page/banner/9_….jpg",
  "start_at": 1794492000,
  "end_at": null,
  "published_at": null,
  "lang": "zh-Hans",
  "body_html": "<p>赠送期间内……<b>CELEBRATE30TH</b>……</p>",
  "body_text": "赠送期间内……CELEBRATE30TH……",
  "images": ["https://plza-news.pokemon-home.com/sc/page/banner/9_….jpg"]
}
```

- 详情文件缺失时仍返回 200：`body_html`/`body_text` 为空、`images` 回退 banner；
  这是抓取失败时的降级路径，前端应回退外链。
- `id` 不存在或格式非法 → 404，`code:"NOT_FOUND"`。
- `body_html` 已按白名单清洗（`br/b/strong/i/em/u/s/h1-h4/p/ul/ol/li/a/img/span/blockquote`），
  链接与图片均为绝对地址，可直接交给小程序 `rich-text`。

## 页面与交互

### 入口

替换资料中心「资讯」分区与功能 tab 里的「官方公告」入口，当前注册表 key 为 `news`
（文案「游戏新闻」/「各作品官方最新消息」），图标复用原有 `hub-icons` 体系。
旧公告页面已从 `pages.json` 移除；`services/notices/*` 暂时保留但不再引用。

### 列表页

```
DetailNavbar
├── 游戏 tab：全部 / 朱／紫 / 传说 Z-A / Champions      ← game 参数
├── 分类 chips：全部 / 太晶团体战 / 级别对战 / 神秘礼物 …  ← kind 参数（随当前 tab 可用分类变化）
└── 卡片列表（limit=20，滚动到底加载下一页）
```

- 卡片对齐现有公告卡片语言：分类标签 + 可选 `is_important` 徽标、标题、banner（无则纯文字）、
  右下 `YYYY/MM/DD`（由 `start_at` 按 +08:00 格式化）。
- 切 tab / 切分类：**重置 offset=0**，重新请求；已加载页可按 `(game, kind)` 做会话内缓存。
- 滚动加载：`offset += limit`，直到 `items.len < limit` 或 `offset >= total`。
- 空态：`total=0` 时显示“暂无新闻”；请求失败显示重试入口（不要自动轮询）。
- 快照缺失（列表 404）：显示空态 + `console.warn`，与旧公告降级一致。

### 点击行为

```
点卡片
├── 小程序（mp-weixin / App 内嵌）
│   ├── GET /news/:id → rich-text 渲染 body_html
│   ├── body_html 为空 → 回退 body_text；仍为空 → 复制 url + toast
│   └── 正文内链：小程序内可复制/提示；外链域名需加入白名单
└── H5 / App（非小程序）
    └── window.open(url) 打开官方详情页；失败复制链接 + toast
```

- 小程序域名白名单：`request` 合法域名加 API 域名（与 zukan-server 同域）；图片下载域名加
  `sv-news.pokemon.co.jp`、`plza-news.pokemon-home.com`、`champions-news.pokemon-home.com`。
- 详情接口同样 `no-store`，不做持久化缓存；会话内可按 `id` 缓存已取正文。
- 正文可能包含官方图（`images`）与外部链接；`rich-text` 不支持跳转时，可把链接渲染成可复制文本。

## 与旧公告的关系

| | 旧「官方公告」 | 新「游戏新闻」 |
|---|---|---|
| 数据 | HOME App 活跃公告快照 | 三款游戏官方新闻全量存档 |
| 过滤 | 前端按 `end_at` 隐藏过期 | 不过滤，全量时间线 |
| 条数 | 39 | 523 |
| 详情 | 外链 HOME webview | 小程序内嵌正文 / 其他外链官方页 |
| 入口 | `notice` | `news`（已替换） |

`/api/v1/notices` 与 `services/notices/*` 在迁移期保留，便于回滚；稳定后再决定是否移除，
或把 HOME 公告作为第四个 `game` 并入本板块。
