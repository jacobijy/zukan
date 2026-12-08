# 伤害计算器数据流

计算器涉及三份数据源和两处代码硬编码。本文说明每种输入是**如何加载**、**在哪能改**、以及**改动是否需要重编 WASM**。

## 端到端 —— 一次计算的输入路径

```
calc.vue                     用户在页面上选宝可梦 / 招式 / 天气 / 场地
   │
   │  攻击方选定后：loadMovesForPokemon(attackerId)
   │    → toCalcMoveOptions(records, i18n.moveName)  ↓ 招式下拉只列该宝可梦的技能池
   │
   │  攻/防六项实际能力值：statcalc-engine 纯 TS（getBaseStat + calcStat，满个体/0 努力）
   │    —— 不走 WASM：能力值在选宝可梦那一刻就要显示，而 WASM 到点「计算」才懒加载，
   │    旧的同步 calcStat 读未就绪的 WASM 会恒返回 0（选宝可梦数值不更新、首算攻防为 0）
   ▼
calc-engine.ts::calcDamage(params)
   ├─ 属性 slug         → TYPE_IDS       (types.json)
   ├─ 特性 slug         → ABILITY_IDS    (abilities.json，slug 去连字符归一化)
   ├─ 天气 slug         → WEATHER_IDS    (weathers.json，同上)
   ├─ 场地 slug         → TERRAIN_IDS    (terrains.json)
   └─ 招式 moveId       → getMoveFlagsById() ─┐
                                              ▼
                                          见「招式 flags 专题」
   │
   ▼
new DamageInput(level, atk, def, ..., move_flags)
wasm.calculateDamageBatch(input)   ← Rust 侧读枚举常量做修正因子
```

WASM 侧只认数字 ID（`u8`/`u16`），所有 slug→id 翻译在 JS 侧完成。
**招式选项不再是硬编码的通用招式表**，而是选中攻击方后拉它实际能学会的招式
（`pokemon_moves/common.bin` + `moves_data/common.bin`），过滤出物理/特殊伤害招，
因此拿到的每条招式天然带着 pokeapi moveId，flags 直接按 id 查，无需 slug 反查。

## 数据源

| 数据 | 位置 | 加载时机 | 更新方式 |
| --- | --- | --- | --- |
| 属性 slug → id | `src/static/enums/types.json` | 模块 import（打包进 JS） | 换 JSON 后前端重打包（不改代码） |
| 特性 slug → id | `src/static/enums/abilities.json` | 同上 | 同上 |
| 招式 flag slug → flag id | `src/static/enums/move_flags.json` | 同上 | 同上（pokeapi 定义） |
| 天气 slug → id | `src/static/enums/weathers.json` | 同上 | 换 JSON（也要同步改 Rust `WEATHER_*` 常量，见下）|
| 场地 slug → id | `src/static/enums/terrains.json` | 同上 | 同上 |
| 攻击方技能池 | `/data/<release>/fb/pokemon_moves/common.bin`（每宝可梦 4 类学习方式）+ `moves_data/common.bin`（招式 type/power/category） | 选中攻击方后 `loadMovesForPokemon` 懒加载（resourceManager 三层缓存） | 换 CDN 上的 bin，前端下次拉取自动生效 |
| moveId → flag id 列表 | `/data/<release>/fb/moves_data/common.bin` 里的 `move_flag_map` 表 | `resourceManager.getMovesData('common')` 首次调用（懒加载，缓存至内存） | 换 CDN 上的 bin，前端下次拉取自动生效 |
| WASM 枚举常量（`TYPE_*`/`WEATHER_*`/`TERRAIN_*`/`ABILITY_*`） | `src/infra/wasm/build.rs` 编译期从 `src/static/enums/*.json` 生成 | Rust 编译期 include | 改 JSON 后 `cargo build` 会通过 `rerun-if-changed` 自动重编 |

## 招式 flags 专题（`getMoveFlagsById`）

攻击方的招式选项由真实技能池构建，每条都带 pokeapi moveId，最终得到一个 `u16`
位掩码传给 WASM。不再经过 slug：

**① moveId → 位掩码** — `calc-engine.ts::getMoveFlagsById()`

懒加载，首次调用时：
1. `resourceManager.getMovesData('common')` 拉 CDN 的 `moves_data/common.bin`（FlatBuffers `MovesDataBundle`）
2. 读 `bundle.moveFlagMap: MoveFlagPair[]`，每条 `{ moveId, moveFlagId }` 是招式 × pokeapi flag id 的多对多映射
3. 用 `FLAG_ID_TO_BIT` 把 pokeapi flag id 翻成 WASM 位掩码 bit，同一 moveId 的多个 bit `|=` 累加
4. 整个 `Map<moveId, u16>` 缓存在闭包里，后续命中不再拉 bin
5. 拉取失败静默降级为空 Map（计算不阻塞，但铁拳/强壮之颚等 flag 敏感的特性触发失灵）

> 招式下拉本身的选项（名称/威力/属性/分类）来自 `loadMovesForPokemon`（见
> `docs/data/` 的五表 join）：`pokemon_moves/common.bin` 给出该宝可梦能学的
> moveId 集合，`moves_data/common.bin` 给出招式定义，`toCalcMoveOptions`
> 只留物理/特殊、威力为正的伤害招并按 id 去重。

**② FLAG_ID_TO_BIT 是怎么建的** — `calc-engine.ts::WASM_FLAG_BITS`

`move_flags.json` 给了 21 种 pokeapi flag slug → id。WASM 只关心其中 8 种（`contact`/`punch`/`bite`/`sound`/`pulse`/`powder`/`ballistics`/`heal`），`WASM_FLAG_BITS` 手写了这 8 种到位序的对应关系。两表 join 得 `Map<pokeapi flag id, WASM bit>`。

**具体例子：**
```
攻击方选了「火焰拳」(moveId 7)
  → moveFlagMap[7] = [1, 8, 11]           (contact / punch / defrost)
  → FLAG_ID_TO_BIT: 1→CONTACT(bit0), 8→PUNCH(bit1), 11→undefined 跳过
  → mask = 0b00000011 = 3
```

`calculator.rs::lookup_attacker_ability` 里 `(move_flags & MOVE_FLAG_PUNCH) != 0` 就能触发铁拳 (+20% 拳类)。

## 道具专题

攻击方与防御方道具走**两条完全不同的路径**，别混：

| | 攻击方道具 | 防御方道具 |
| --- | --- | --- |
| 数据/行为 | 纯数据：一个伤害倍率 | 带触发条件的行为 |
| 前端表 | `calc-options.ts::ITEM_OPTIONS`（`{id,label,mod}`，硬编码倍率） | `calc-options.ts::DEF_ITEM_OPTIONS`（`{id,label,wasmId}`） |
| 进 WASM 的方式 | `getItemMod()` → `itemMod`（100=1×），公式末尾**平乘伤害** | `getDefItemWasmId()` → `defenderItem` 数字 id，公式内**按 id 分支** |
| Rust 侧 | 无（只读 `item_mod`） | `DEF_ITEM_*` 常量 + match 分支 |

**攻击方 `itemMod` 是个「出手伤害总倍率」合并槽**：先取道具倍率（生命宝珠 130、讲究头带 150…，
讲究围巾不加伤恒 100），类别道具（讲究头带/力量头带只加物理，讲究眼镜/智慧眼镜只加特殊）在
`getItemMod(id, category)` 处按招式类别折算——类别不符回落 100，光墙/反射壁/极光幕也折进同一个槽
（×50，见 `calc.vue::doCalculate`）。它不碰攻击能力值，末尾平乘一次（`calculator.rs` 道具修正段）。
引擎只读 `itemMod` 不看道具 id，类别约束完全是前端行为。

**防御方道具是 ABI 常量**（同 `MOVE_FLAG`，不从 JSON 派生）：Rust 定义 `DEF_ITEM_NONE/EVIOLITE/ASSAULT_VEST/RESIST_BERRY`
（0/1/2/3），TS 侧 `DEF_ITEM_OPTIONS.wasmId` 必须与之一一对应。行为在公式里：

- **进化奇石**（1）：防御能力值 ×1.5，**物理和特殊都生效**（作用在按招式类别选好的 `input.defense` 上，再叠能力等级）。
- **突击背心**（2）：仅**特殊招式**（`move_category==1`，命中特防）时防御 ×1.5。
- **抗性树果**（3）：仅在**效果绝佳**（`type_eff ≥ 200`）时受伤 ×0.5，在防御方特性修正之后判定。

加防能力值的道具乘在 `d`（防御值）上而不是平乘伤害 —— 与游戏「加能力值」的真实算法一致
（对低伤害段、与能力等级叠乘都更准）。

## 代码里的硬编码

以下**不**从 JSON 生成，改它们需要连同 Rust 一起改（或至少两侧对齐）：

**1. WASM 招式 flag 位序**（`calc-engine.ts::MOVE_FLAG` + `calculator.rs::MOVE_FLAG_*`）

这是 Rust ↔ JS 的 ABI 契约（一个 `u16` 里每一位代表哪种 flag）。与 `move_flags.json` 里的 pokeapi flag id 是**不同的东西** —— pokeapi id 是数据表行号，位序是内部通信协议。位序改动需同时改两侧代码。

**2. pokeapi flag slug → WASM bit 的映射**（`calc-engine.ts::WASM_FLAG_BITS`）

只有 8 项，映射 pokeapi 定义到 WASM 关心的位。新增 flag 到 WASM 逻辑时同时改这里 + `calculator.rs` 里的 `MOVE_FLAG_*` + 位敏感的 match 分支。

**3. 防御方道具 ABI**（`calculator.rs::DEF_ITEM_*` + `calc-options.ts::DEF_ITEM_OPTIONS.wasmId`）

道具没有 pokeapi 表入库，是手写的小固定集。数字 id 是 Rust↔JS 契约：加一个带行为的防御道具，要在 Rust 加常量 + match 分支（重编 WASM），并在 `DEF_ITEM_OPTIONS` 里让 `wasmId` 对齐。攻击方道具（`ITEM_OPTIONS`）则纯前端、纯倍率，不进 WASM 行为（见「道具专题」）。

## 常见更新场景

| 场景 | 需要动的东西 | 需要重编 WASM 吗 |
| --- | --- | --- |
| 新增/修改招式（威力、类别、flag 归属） | CDN 上的 `moves_data/common.bin` | ❌ 前端下次加载自动生效 |
| 宝可梦能学的招式集合变化 | CDN 上的 `pokemon_moves/common.bin` | ❌ 前端下次加载自动生效 |
| pokeapi 改了某特性/招式的 id | 对应 `*.json` | ✅ Rust 常量随 JSON 重生成，需 `cargo build` |
| 新增一个 WASM 特性行为（比如支持 "Rocky Payload"） | `calculator.rs`（新增 match 分支） | ✅ |
| 新增一种 WASM 关心的招式 flag | `calculator.rs`（新增位）+ `calc-engine.ts::WASM_FLAG_BITS/MOVE_FLAG` | ✅ |
| 新增天气/场地效果 | `calculator.rs::calc_weather_mod/calc_terrain_mod` + 若是新 slug 还要加进 `weathers.json`/`terrains.json` | ✅ |
| 新增攻击方道具（纯伤害倍率） | `calc-options.ts::ITEM_OPTIONS` 加一项 `{id,label,mod}`（光墙类折进 `itemMod` 见 `calc.vue`） | ❌ |
| 新增防御方道具（带行为） | `calculator.rs` 加 `DEF_ITEM_*` 常量 + match 分支（重编 WASM）+ `calc-options.ts::DEF_ITEM_OPTIONS` 对齐 `wasmId` | ✅ |

## 伤害浮动区间与击杀概率（`damage-prob.ts`）

`calculateDamageBatch` 的 16 个随机伤害值对应游戏内 0.85–1.00 的 16 档随机倍率，
各 1/16 等概率。`BatchDamageResult.getRolls()`（`Uint16Array`）已把这 16 条完整
分布暴露给 JS，无需重编 WASM。纯 TS 计算（可在 node 单测，见 `tests/damageProb.spec.ts`）：

- **伤害比例给区间**：`damagePercentRange` → min%–max%（之前只按 maxDamage 给一个
  值）；结果条画成「从 min% 到 max%」的浮动段。伤害 ≥HP 百分比封顶 100。
- **OHKO 概率**：`ohkoChance` = 单下伤害 ≥ HP 的档位数 / 16（d===HP 也算击倒）。
- **两击击杀概率**：`twoHitKoChance` = 两次独立抽取的伤害之和 ≥ HP 的**有序档位对**
  / 256（256 个等概率结果），即「两下内击倒」，含第一下即击倒，故不低于 OHKO。

> 即使因取整两档伤害相同，它们仍是不同的随机结果 —— 按 16 个档位（而非去重值）计数。

## 设计动机

- **JSON 一份，两侧派生**：Rust 通过 `build.rs`、TS 通过 `import` 各自读同一份 `src/static/enums/*.json`。避免手写两份数字表漂移。
- **招式主表走 CDN**：招式量大、且随游戏版本变化，`moves_data/common.bin` 走远端 + 前端缓存，改招式数据不需要重发 WASM 或前端。
- **行为在代码里**：特性/招式 flag 触发逻辑（"iron-fist 对拳类 ×1.2"）是行为不是数据，写在 `calculator.rs` 的 match 里。pokeapi 只提供锚点 id，行为映射手工维护 —— 这是有意为之：pokemon 特性没有可枚举的"数据化行为规范"，硬要数据化就是把 DSL 塞进 JSON。
- **位掩码是 ABI**：`MOVE_FLAG_*` 位序不派生自 JSON，因为它是 Rust↔JS 内部协议，与 pokeapi flag id 空间无关。

## 开发者工具：伤害矩阵（dev-only）

`pages/devtools/devtools` 的第三个 tab「伤害矩阵」，仅 H5 + dev 构建可见。它枚举
`loadMoveList()` 里全部固定威力的物理/特殊招式（约 600 条），在规则型场景下批量输出
倍率表，用来核对计算引擎的修正因子是否正确。

### 倍率口径

**不做真实数值伤害**，只回答「这个招式在这个场景下最终倍率是多少」：

```
最终倍率 = STAB × 属性克制 × 天气 × 场地 × 会心 × 烧伤
         × 攻方特性 × 守方特性 × 攻方道具（含抗性树果）
相对伤害 = 招式威力 × 最终倍率
```

- **期望倍率**：`services/devtools/damageMatrix.ts` 里的纯 TS 规则参考实现。属性克制
  直接读 `core/data/typechart.ts`，其余因子是显式常量/特性表。它刻意不调用 WASM。
- **实测倍率**：`damageMatrixRunner.ts` 调 `calc-engine.runDamageBatch()`，在固定内部
  基准（等级 100、高攻低防）下取 `场景平均伤害 / 基线平均伤害`。基准数值不展示、不导出，
  只用于把引擎输出折算成可比较的倍率。
- **判定**：`|实测 − 期望| ≤ max(2% × 期望, 1/基准伤害)` 为 `PASS`；免疫要求实测精确为 0；
  基准伤害 < 20 或伤害触顶 65535 标 `SKIP`。另外按「属性/分类/flags/场景/期望值」分组，
  同组实测倍率不一致会报异常。

期望值与实测值来自两条独立路径，任一侧改动导致不一致都会在表里报出来。盲区是「两边对
游戏规则理解同样有误」——这种情况只能人工拿数值对外部伤害计算器核对。

### 场景轴

单因子扫描（OFAT），基线为「无 STAB / 无克制 / 无天气场地 / 无会心烧伤 / 无特性道具」：

- STAB（攻方属性 = 招式属性）、适应力组合
- 守方单属性 18 种 + 固定威力 18×18 属性矩阵（伪招式，专抓 Rust 手抄 `TYPE_CHART` 的漂移）
- 天气 5 种、场地 4 种、会心、烧伤（含毅力组合）
- 攻方特性 21 种、守方特性 10 种、攻方道具 8 种（类别道具按招式类别展开，不符类别折叠为 1x）、抗性树果
- 效果绝佳 + 过滤 / 抗性树果的组合场景

不覆盖：变化威力招的真实威力、固定伤害招、多段招段数、防御方加防道具（进化奇石/突击背心）、
能力等级、沙暴/雪景防御加成、特性的 HP 阈值条件。这些在页面上固定声明，不计为失败。

### 运行与导出

默认约 4.3 万行（582 个真实招式 × 约 74 个场景 + 18×19 类型矩阵）。运行分片让出主线程，
可随时取消；页内支持按招式/场景分组/判定筛选与分页预览，导出 CSV（UTF-8 BOM）或 JSON
（含 `meta`：生成时间、容差、不覆盖项）。导出的每行带全部因子明细与场景参数，方便填进
外部计算器逐条核对。

实现文件：

| 关注点 | 文件 |
| --- | --- |
| 纯逻辑（招式筛选、场景、期望倍率、判定、CSV/JSON） | `src/services/devtools/damageMatrix.ts`（`tests/damageMatrix.spec.ts` 覆盖） |
| WASM 批量执行 | `src/services/devtools/damageMatrixRunner.ts` |
| 页面与子组件 | `src/components/devtools/DevDamageMatrix.vue`、`DamageMatrixForm/Summary/Table.vue` |
| 底层计算入口 | `calc-engine.ts::runDamageBatch()`（计算器页与矩阵共用） |

> 工具通过 `damageMatrixRunner` 逐次 `free()` wasm-bindgen 对象，避免几万次调用在 wasm 堆
> 上泄漏。`moveFlags` 由调用方预取后直接传入 `CalcParams`，批量运行不做逐行异步查询。

## 相关文件速查

| 关注点 | 文件 |
| --- | --- |
| 主计算入口（JS） | `src/pages/calc/calc-engine.ts` |
| 伤害浮动区间 / OHKO / 两击概率（纯 TS） | `src/pages/calc/damage-prob.ts` |
| 实际能力值（纯 TS，与 WASM 同构） | `src/pages/statcalc/statcalc-engine.ts`（`getBaseStat`/`calcStat`） |
| 主计算入口（Rust） | `src/infra/wasm/src/calculator.rs` |
| Rust 枚举生成器 | `src/infra/wasm/build.rs` |
| Rust 枚举生成产物 | `target/*/build/zukan-wasm-*/out/gen_enums.rs`（不入库） |
| slug→id JSON | `src/static/enums/*.json`（14 张 pokeapi 表 + 手写的 `weathers.json`/`terrains.json`）|
| 招式主表二进制 | 远端 `/data/<release>/fb/moves_data/common.bin` |
| FlatBuffers schema | `src/infra/wasm/schemas/moves_data_bundle.fbs`、`move_flag_pair.fbs` |
