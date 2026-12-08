# Design

## Context

见 `proposal.md`。现有伤害链路：

```
loadMoveList() ──► 全量招式（type/power/damageClass）
resourceManager.getMovesData('common') ──► moveFlagMap
calc-engine.ts ──► DamageInput ──► wasm.calculateDamageBatch ──► 16 档 rolls
```

约束：

- 开发者工具仅 H5 + dev-only，实现体必须通过 `devtoolsEnabled` 与字面量动态 `import()` 隔离。
- `calculateDamageBatch` 只返回伤害，不暴露中间因子；Rust 侧因子函数均为私有。
- `DamageInput` 是 wasm-bindgen 对象，批量运行必须显式 `free()`。
- 重编 WASM 会改动已入库的 `pkg/*.wasm`，并触碰 mp-weixin 的 WASM 兼容路径，成本与风险都高。

## Goals / Non-Goals

**Goals:**

- 在不改 Rust、不重编 WASM 的前提下，得到每个「招式 × 场景」的可核对倍率。
- 期望值与实测值来自两条独立路径，能自动报出不一致。
- 默认规模下界面可响应，结果可导出。

**Non-Goals:**

- 不输出真实 HP 伤害、击杀概率或能力值。
- 不覆盖依赖攻防数值的规则（防御加防道具、能力等级）。
- 不用外部伤害计算器做在线对拍。
- 不修复或多测计算器 UI 页本身。

## Decisions

### D1：用「固定内部基准 + 两次伤害比值」测倍率

实测倍率定义为 `damage(场景) / damage(基线)`。固定的内部基准取等级 100、物攻/特攻较高、物防/特防较低（具体数值在实现时标定），使基础伤害足够大、整数截断误差 <1%，且单因子最大倍率场景不触顶 `u16` 上限。该基准不出现在界面与导出，只作为测量手段。

备选：新增 Rust `calculate_multipliers` 导出。能给出精确因子，但要重编 WASM 并冒 mp-weixin 兼容风险，且需要改 Rust 公式组织；本工具定位是初步体检，比值法足够，故不采用。

标定原则：若某行基础伤害低于阈值（如 20），倍率受取整影响不可靠，判定 `SKIP`，不做误报。

### D2：期望倍率用纯 TS 规则表，刻意与引擎独立

`services/devtools/damageMatrix.ts` 内维护场景 → 期望因子的规则实现：

- 属性克制直接读 `src/core/data/typechart.ts`；
- STAB、天气、场地、会心、烧伤、道具用显式常量；
- 攻方/守方特性用显式规则表，只覆盖计算器已实现且行为确定的特性；未覆盖或依赖未建模状态（HP 阈值等）的场景标 `SKIP`。

与 Rust 重复是有意为之：这是测试的 oracle。代价是同一误解会同时写进两侧；已知盲区靠人工对外部计算器兜底。

备选：从 Rust 导出因子。会消除独立性，失去测试意义。

### D3：场景采用单因子扫描（OFAT），不做默认笛卡尔积

每次运行以基线为参照，逐个开启一个轴：STAB、守方属性（18 种）、天气、场地、会心、烧伤、攻方特性、守方特性、攻方道具。行数约 `600 招 × 60 场景`。

组合场景（如「阳光 + 火属性特性 + 会心」）可作为自定义附加场景，但默认不生成：组合会放大取整误差与触顶风险，且人工对表时单因子更容易定位问题。

### D4：`calc-engine.ts` 暴露底层批量入口

新增导出的 `runDamageBatch(params)`（返回 `{ rolls, min, max, average }`），由现有 `calcDamage` 与工具共同调用，保证命令行与产品走同一条 `DamageInput` 构造路径。工具侧每次调用后 `free()` 输入与结果对象，避免几万次调用的 wasm 堆泄漏。

`getMoveFlagsById` 在批量前会预取 `moveFlagMap`；工具一次预取后按招式同步取掩码，避免逐行 await。

### D5：结果与判定模型

每行结构（纯数据，便于单测与导出）：

```
move: { id, name, typeId, typeSlug, category, power, flags }
scenario: { id, label, weather, terrain, crit, burn, atkAbility, defAbility, itemMod,
            defenderType1, defenderType2, attackerType1, attackerType2, note }
factors: { stab, typeEff, weather, terrain, crit, burn, atkAbility, defAbility, item }
expectedTotal, actualTotal, delta
basePower, relativeDamage
verdict: 'PASS' | 'FAIL' | 'SKIP', reason?
```

判定顺序：结构性不可算 → `SKIP`；免疫 → 期望与实际都必须为 0；基础伤害低于阈值 → `SKIP`；否则按容差比较。容差取 `max(0.02 × expectedTotal, 与一次伤害取整对应的绝对误差)`。

分组一致性：按 `(typeId, category, flags)` 分组，同一场景下 `actualTotal` 去重后若多于一个值则报告。

### D6：类型矩阵作为独立小矩阵

固定一个代表性威力（如 80），攻方无属性（排除 STAB）、守方单属性 18 种，得到 18×18 的期望/实测克制度。它同时服务人工核对与 `TYPE_CHART` 漂移检测。

### D7：页面与模块划分

```
devtools.vue                    新增 tab，mount() 内字面量 import
DevDamageMatrix.vue             状态编排：加载数据 → 运行 → 汇总/筛选/导出
  DamageMatrixForm.vue          场景轴勾选、规模估算、运行/取消
  DamageMatrixSummary.vue       行数、PASS/FAIL/SKIP、失败分组、分组一致性异常
  DamageMatrixTable.vue         分页表格（100 行/页）与列
components 只渲染；展开、规则、判定、CSV 序列化全在 services/devtools/damageMatrix.ts
```

运行分片：每 500–1000 行 `await` 一次让出主线程，更新进度；取消用递增 token 使旧循环退出。

导出：CSV 带 UTF-8 BOM，字段做引号转义；JSON 带 `meta`（生成时间、场景轴、容差、不覆盖项）与 `rows`。页内筛选状态决定导出全部还是当前筛选结果。

## Risks / Trade-offs

- [取整噪声导致误报] → 提高内部基准伤害、按阈值 `SKIP`、容差下限与一次伤害取整量对齐；比值检查用平均伤害而非单档。
- [期望规则与 Rust 同错] → 期望规则只写游戏规则常量，不抄 Rust 分支结构；表头声明盲区，保留人工对数值环节。
- [特性/道具覆盖不全] → 规则表显式列出支持项；未支持场景标 `SKIP` 并计数，不静默当作通过。
- [大量 WASM 对象泄漏] → 每次调用 `free()`，运行结束统一清理；分片运行限制瞬时对象数。
- [工具实现体误入正式产物] → 沿用 `devtoolsEnabled` + 守卫块内字面量 `import()`，按门禁拉构建产物 grep 核对。
- [场景组合触顶/溢出] → 默认不做笛卡尔积；实际伤害达到 `u16` 上限的行标 `SKIP`。

## Migration Plan

纯新增功能，无数据迁移。上线即随开发构建可用；正式构建通过门禁确认实现体被剔除。回滚只需移除 tab 与实现体文件。
