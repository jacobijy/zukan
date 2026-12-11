# 文档索引

按主题分类。改代码前先读对应文档；改完代码同步更新对应文档。

| 分类 | 文档 | 讲什么 |
|------|------|--------|
| 架构 | [architecture/overview.md](architecture/overview.md) | 目录分层、数据流向、命名约定、循环依赖防护 |
| 架构 | [architecture/testing.md](architecture/testing.md) | vitest 约定、测试数据盲区、门禁命令 |
| 架构 | [architecture/mp-weixin-build.md](architecture/mp-weixin-build.md) | 微信小程序构建：条件编译、WASM 包内加载（copy-wasm）、图标字体门禁、2MB 主包与发布 checklist |
| 架构 | [architecture/mp-weixin-pitfalls.md](architecture/mp-weixin-pitfalls.md) | 微信平台坑点速查与规避：WXSS 限制、动态 import / WASM、scroll-view 受控滚动、watch 原子写；报错速查与提交前自检 |
| 架构 | [architecture/mp-weixin-remote-debug.md](architecture/mp-weixin-remote-debug.md) | 远程 Linux 编辑 + 另一台 Mac/Windows 跑开发者工具的调试流：watch 构建 + Mutagen/rsync 同步 dev 产物 + 工具设置与排障 |
| 架构 | [architecture/app-remote-debug.md](architecture/app-remote-debug.md) | Android/iOS 调试流：Linux `build:app` 出本地打包资源（vite.config 内联动态 import）+ Mutagen/rsync 同步 + 对端 App 离线 SDK 工程（AS/Xcode）编译运行；版本/appid 对齐与 wasm 真机验证 |
| 架构 | [architecture/platform-managers.md](architecture/platform-managers.md) | 按平台区分的管理对象：检测层/能力闸门/Manager 三层职责边界，Base→App→iOS/Android 类层次，如何加平台操作 |
| UI | [ui/component-conventions.md](ui/component-conventions.md) | 先建组件再写页面、目录划分、scoped CSS 陷阱、`<script setup>` 单例陷阱、弹层 v-if 卸载、dev-only 动态 import 门禁 |
| UI | [ui/virtual-list.md](ui/virtual-list.md) | VirtualGrid 定高虚拟化的耦合与改动注意 |
| UI | [ui/safe-area.md](ui/safe-area.md) | 顶部状态栏 / 刘海适配：env 基线 + JS 兜底两层注入、为何微信需逐页、验证方法 |
| UI | [ui/software-icons.md](ui/software-icons.md) | HOME 作品版本徽章（世代切换用）：22 枚 128px 透明 PNG 静态资源、文件→游戏→世代映射、引用方式，不走加密 |
| UI | [ui/type-icons.md](ui/type-icons.md) | HOME 属性贴纸：type_NN 编号=标准 type id（01–18；19–36 为未用变体）、`typeIconPath`、白底圆形 TypeBadgeIcon vs 文字 TypeBadge，不走加密 |
| UI | [ui/icon-font-catalog.md](ui/icon-font-catalog.md) | 单色图标字体机制（data-ic 收集、双端双写、同名同形门禁）、19 枚入口 3D 位图（HubIcon）与 ListRow 磁贴规格、全量 glyph 索引 |
| UI | [ui/icon-sizes.md](ui/icon-sizes.md) | 次要图标现状基线：三条资源通道、6 种带底托磁贴规格（26–112px）、纯字形 12–48px 档位、按功能角色划分；供视觉重设计参考，非实现规范 |
| 数据 | [data/bundle-decode.md](data/bundle-decode.md) | FlatBuffers bundle 清单、五表 join、`hasSprite` 资源标记、EVO1 进化树、三套 id 空间与 form 重映射 |
| 数据 | [data/battle-usage.md](data/battle-usage.md) | Champions 对战使用率：明文 JSON 排行榜/单只配置/i18n/link（短缓存）；配套图标 ZKDX 加密、按赛季版本化（DEK 公开、匿名可获取） |
| 数据 | [data/popularity.md](data/popularity.md) | 收藏热度榜：公开匿名 JSON API（Postgres 物化视图，每日 4 次重建）、名次口径与分页；前端资料中心 Top 3 展示、空榜/失败回落内置三项 |
| 数据 | [data/teams.md](data/teams.md) | 自建队伍后端保存：登录用户多支命名队伍 CRUD、内容不透明（JSON object ≤32KiB）、限额与错误码 |
| 数据 | [data/templates.md](data/templates.md) | 个人配置模板后端保存：payload 存储格式权威定义（standard IV/EV vs champions SP）、云端 + 本地草稿双数据源、限额与错误码 |
| 数据 | [data/team-community.md](data/team-community.md) | 队伍发布与社区评分：公开快照生命周期、广场游标分页与最热公式、十分之一星评分、评论与权限矩阵、错误码 |
| 数据 | [data/share-codes.md](data/share-codes.md) | 队伍/模板分享码（无可读明文的 base64url，magic/版本/kind 在二进制头）：信封格式、版本/错误语义、导入=新建 |
| 数据 | [data/filtering-sort.md](data/filtering-sort.md) | 图鉴筛选/排序、收藏、世代快照语义 |
| 多语言 | [i18n/i18n-bundle.md](i18n/i18n-bundle.md) | names/flavor 两类 bundle、UI 语言与内容语言、回落策略 |
| 功能 | [features/calc-engine.md](features/calc-engine.md) | 伤害计算器数据流、slug→id、招式 flags、WASM 硬编码 |
| 功能 | [features/archive.md](features/archive.md) | 资料中心属性/招式/特性/道具图鉴：列表虚拟化、反查索引、flavor 多表、道具图标 manifest |
| 功能 | [features/teams.md](features/teams.md) | 自建队伍组队器：我的队伍列表 + 编辑（成员/特性/道具/性格/招式/SP），登录保存、热门配置一键填充 |
| 功能 | [features/team-community.md](features/team-community.md) | 队伍广场与公开详情：发布生命周期、游客/登录边界、整星 1–5 评分控件（提交 ×10）、评论与组件分层 |
| 功能 | [features/metagame-usage.md](features/metagame-usage.md) | 对战使用率页面：排行榜 + 宝可梦对战配置页的数据流（明文 JSON，适配层 / 词典翻译） |
| 功能 | [features/news.md](features/news.md) | 资料中心游戏新闻：三款作品的官方新闻全量存档、分页/筛选、小程序内嵌正文与外链策略（替换官方公告入口） |
| 加密 | [security/encryption-pipeline.md](security/encryption-pipeline.md) | ZKDX 格式、后端构建分发、前端解密、version 字节双身份、variant 体积对照与回落链、对战图标（§4.6，赛季版本化）、排障（含 dev-only 资源探测器） |
| 加密 | [security/auth-session.md](security/auth-session.md) | DEK 唯一入口、401 恢复决策树、登录弹层去重 |
| 加密 | [security/user-profile.md](security/user-profile.md) | 用户显示昵称：随登录响应下发、无读取端点、`PUT /auth/profile` 修改、生效展示名口径与多端滞后、前端落盘 / 编辑入口 |
| 加密 | [security/channel-login-build.md](security/channel-login-build.md) | 分渠道登录入口构建：`VITE_AUTH_PROVIDERS` ∩ 平台能力矩阵、国内/海外 App mode、产物验证与原生打包对齐 |
| 缓存 | [caching/overview.md](caching/overview.md) | 全部缓存一张速查表：层级 / 持久化 / 版本失效 |
| 缓存 | [caching/resource-cache.md](caching/resource-cache.md) | resourceManager 三层缓存、inflight 去重、版本失效 |
| 缓存 | [caching/sprite-cache.md](caching/sprite-cache.md) | 加密图片（sprite + 道具图标 + 对战图标）：imageCache 三条调度不变量 + imagePersist 四条持久化不变量 + 渐进式两段加载 + 回落落点记录 + 小程序/App 的 fs 后端与预算/保护集 |
| 部署 | [operations/deployment-h5.md](operations/deployment-h5.md) | 前端 H5 线上发布：构建 4 类制品（h5 / app-img / layout / data）→ ship 脚本上传 → 部署控制台激活/回滚；缓存失效链与验收 checklist、nginx 关键坑 |
| 部署 | [operations/asset-cdn.md](operations/asset-cdn.md) | 资产 CDN 接入：单一资产域（后端加密资源 + 前端图片 + 对战明文）、`current.json` 版本指针、release 作为数据版本、前端改造清单与验收 |
| 部署 | [operations/release-mp-app.md](operations/release-mp-app.md) | 小程序 / App 发布手册：包内与包外资源边界、图片 rsync、构建、上传 / 原生工程出包、版本回滚与 checklist |

> 历史文档保留在 [`archive/`](archive/)，不再维护。包括早期加密方案稿、解密流程稿、
> 旧架构图、REST/encrypted-assets 归档稿、已退役的图片 hash 清单方案、fs 后端方案稿，
> 以及已下线官方公告页的页面/接口契约。需要追溯「当初为什么这么设计」时再翻。
