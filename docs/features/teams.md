# 自建队伍 · 组队器页面（Teams）

功能页签 → 「我的队伍」进入，分两层页面。数据契约见
[../data/teams.md](../data/teams.md)（普通 JSON、登录后保存、内容对后端不透明）。

要点：每支队伍含赛制（单打/双打）+ **最多 6 个成员**；成员只存稳定 id，展示名渲染层解析；
写操作前统一过登录闸门。

## 1. 我的队伍 `pages/teams/teams`

- 未登录 → 登录引导卡（`authGate.open()`，不主动弹层）。
- 已登录 → 摘要列表（`store.load(true)`，按 updated_at 降序）；空态 + 「新建队伍」。
- 行：`teams/TeamListRow.vue` 两行式 —— 第一行队名 + 更新时间 UTC + chevron；第二行
  `teams/TeamMemberStrip.vue` 最多 6 个 32px 精灵槽（未满留虚线空槽）+ `n/6 · 单打/双打`。
  管理态行前出勾选圈、chevron 与 meta 隐藏。摘要列表本不含 payload，列表页进入后由
  `store.prefetchPreviews()` 4 并发后台拉详情填充缩略图（仅内存、按 `updated_at` 失效，
  不阻塞列表渲染）。
- 列表导航栏「编辑」进多选管理态：勾选圈批量删除（`uni.showModal` 二次确认 → 顺序 `store.remove`，
  云端首个过 `confirmLogin`）；管理态点行仍进编辑页。改名在编辑页名称输入框随保存提交，无独立重命名入口。
- 「新建队伍」下有次级按钮「导入分享码」（见 §3）。
- 新建 → `store.beginCreate(defaultName)` → `team-edit`（无 id）；点行 → `team-edit?id=<id>`。

## 2. 编辑队伍 `pages/teams/team-edit`

双模式页壳：打开已有队伍默认**观察模式**（只读：`MemberReadonlyCard` 展示成员
名称/形态/特性/道具/性格/招式/SP），导航栏右槽「分享 + 编辑」；进编辑记录快照，
「取消」还原并回观察（dirty 先确认），保存成功回观察。**新建（含分享码导入）直接进
编辑模式**，无观察态。编辑模式导航栏左槽「取消」、右槽「保存」，顶部队名输入 +
`FormatSwitch`（赛制）+ `RulesetSwitch`（规则：标准 IV/EV / Champions SP）；成员卡列表 +
「添加成员」/「从模板添加」两个入口。切换规则**不弹确认**：目标规则已有加点时原样保留，
没有时按 Lv50 能力值等效换算（SP×8 → EV、EV÷8 → SP），宝可梦/性格/招式/道具保留。

成员卡 `teams/MemberCard.vue`（折叠头 → 展开内联编辑，状态自持）：

| 字段 | 选择方式 |
|------|----------|
| 物种（含形态） | 全屏覆盖层 `teams/MemberPicker.vue`：SearchBar + `VirtualList`，多形态先选物种再选形态 |
| 特性 | `OptionSheet` single，选项 = 该形态 ability1/2 + 隐藏（标注「隐藏特性」） |
| 道具 | `OptionSheet` single，全量道具（搜索，含「无」） |
| 性格 | `OptionSheet` single，champions 21 种 Stat Alignment / standard 25 种性格（副行 `↑up ↓down`） |
| 招式 | `OptionSheet` multi（`max=4`，搜索；已选 `SelectedMoveChip` 可移除） |
| 加点 | champions：`teams/SpreadEditor.vue`（六维 SP 0..32）；standard：`teams/StandardSpreadEditor.vue`（六维 IV 0..31 + EV 0..252，EV 合计 ≤510） |
| 一键填充 | champions：「套用对战热门配置」→ meta rank1 配置反查 id；无统计则降级提示。standard 不显示（meta 为 SP 口径） |

「从模板添加」（`teams/TemplateImportSheet.vue`）：列出云端模板 + 本地草稿，显示规则标签；
只允许当前队伍 ruleset 的模板，异规则置灰/提示。选中后经
`services/teams/template-import.ts` 转换为成员追加，不进入模板编辑态。

## 3. 分享与导入（队伍 / 模板同构）

离线字符串分享，不经过后端；格式权威见 [../data/share-codes.md](../data/share-codes.md)。
外观是一串无可读明文的 base64url（magic / 版本 / kind 都在内部二进制头，肉眼分不出种类）。

- **导出**：编辑页导航栏分享图标 → 直接 `encodeShareCode` 当前编辑草稿的 payload（**不要求先保存，
  名称不进码**；空队伍 / 未选宝可梦时禁用）→ `ShareExportDialog`（居中弹窗，本地缩略卡 + 码），
  「复制分享码」走 `uni.setClipboardData` + toast。
- **导入**：`ShareImportDialog`（屏幕居中弹窗）单行输入 +「粘贴」一键读剪贴板（不用 textarea，规避小程序
  原生 textarea 弹层层级问题）→ `decodeShareCode`：
  - 损坏 / 版本过新 → 错误文案留在弹层（`errBadCode` / `errNewerVersion`）；
  - 跨 kind（队伍页粘了模板码）→ toast 指引去另一栏目，不跨页传码；
  - 通过 → `normalizePayload`（模板缺 `pokemon_id` 仍按无效码）→
    `beginCreate(默认名)` + `replacePayload` → 进编辑页（分享码不含名称，名字由导入方起）。
- **导入 = 新建**：不直接落库，保存时的 `confirmLogin` 闸门、409 重名、名字/大小校验全部
  复用；模板未登录导入后可先存本地草稿。编解码纯函数在 `services/share/share-code.ts`
  （手写 UTF-8 / base64url，不依赖 btoa / TextEncoder），用例 `tests/shareCode.spec.ts`。

## 4. 发布到队伍广场

分享码之外的第二条通道：**显式发布**才把队伍公开，进入队伍广场并可被评分/评论；
分享码仍然只私下传播、导入即新建私人队伍。接口权威见
[../data/team-community.md](../data/team-community.md)，页面见
[team-community.md](team-community.md)。

- 入口在 `team-edit` 观察模式的成员区上方（`PublicationActions`）：未发布显示
  「发布到广场」，已发布显示「查看公开页 / 同步更新 / 下架」，已下架显示「重新发布」；
  新建/编辑态与空队伍不提供可执行发布动作。
- 发布保存的是**快照**：作者之后修改私人队伍，公开页不变，直到点「同步更新」；
  公开 id、评分、评论与分享链接保持稳定。下架需二次确认，历史反馈保留，重新发布复用
  原公开 id。私人队伍删除时服务端事务内自动下架。
- 游客可浏览广场、公开详情与评分汇总；查看评论、打分、写评论需登录，写操作统一过
  `confirmLogin()`。作者可评论自己的队伍，但不能给自己打分。评论一人一条、≤500 字。

## 数据流

- HTTP：`api/teams.ts` 走 `rest`（自动补 `/api/v1`，Bearer 头，204 用 text）。
- 状态/编排：`store/teams.ts` —— 摘要缓存、`previews` 缩略图缓存（4 并发后台拉详情）、
  `draftName/draftPayload`、登录闸门、错误码分支。
- 归一/校验：`team-model.ts` 纯函数（成员≤6、招式去重≤4、SP clamp、未知字段保留、
  名字 1–50、payload ≤32KiB）。
- 成员选项：`member-options.ts`（形态 abilityEntries → 特性 id；`loadMovesForPokemon` 去重）。
- 热门配置：`popular.ts` —— `link` 反查 slug + meta config + 英文名反查 id（en names bundle）。
- 登录：写操作统一 `confirmLogin()`，取消 / 登录层关闭时静默中止（`LoginDismissedError`）；两页各挂 `LoginModal`。
