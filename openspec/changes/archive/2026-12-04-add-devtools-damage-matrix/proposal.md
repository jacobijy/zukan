# Proposal

## Why

伤害计算器的修正因子散落在 Rust（`calculator.rs` 的天气/场地/特性/道具分支）与前端枚举表里，目前没有一处能一次性验证「全部伤害招式 × 各种场景」的最终倍率是否正确。人工在计算器页逐条选宝可梦、招式、天气只能覆盖极少数组合，因子改动（尤其 `TYPE_CHART` 是手工从 `typechart.ts` 抄到 Rust 的）容易静默漂移。需要一个开发工具：批量跑全量伤害招，输出可对表的倍率矩阵，并先由工具自己做一致性初检。

## What Changes

- 开发者工具新增第三个 tab「伤害矩阵」，实现体按现有 dev-only 模式（`devtoolsEnabled` + 字面量动态 `import()`）接入，正式构建不进产物。
- 枚举全部固定威力、物理/特殊伤害招（`loadMoveList()` 过滤 `damageClassId ∈ {2,3}` 且 `power > 0`），结合 `moveFlagMap` 得到每个招式的 flags。
- 以「招式 × 场景」展开矩阵，场景轴为：基线、STAB、守方属性（含 18×18 类型矩阵）、天气、场地、会心、烧伤、攻方特性、守方特性、攻方道具（含抗性树果）。不包含任何攻击/防御能力值输入。
- 每行输出：因子明细（STAB/克制/天气/场地/会心/烧伤/攻特性/守特性/道具）、期望总倍率、实测总倍率、差值、PASS/FAIL/SKIP、招式威力、`威力 × 实测总倍率` 的相对伤害。
- 期望倍率由纯 TS 规则参考实现给出；实测倍率由 WASM `calculateDamageBatch` 在固定隐藏基准档案下取伤害比值反推，不重编 WASM。
- 内置初检：期望 vs 实测比值容差判定；按「同属性/同分类/同 flags」分组的倍率一致性检查；免疫必须为 0；低基准伤害行标 `SKIP`。
- 页内分页预览与筛选（招式/场景/判定），支持导出 CSV（UTF-8 BOM）与 JSON；失败行可单独筛出。
- 表头固定声明不覆盖范围：变化威力招、固定伤害招、多段招、防御方加防道具、能力等级、沙暴/雪景防御加成、特性 HP 阈值条件。

## Capabilities

### New Capabilities

- `devtools-damage-matrix`: 开发者工具中的伤害倍率矩阵——全量伤害招在场景轴下的期望/实测倍率、初检判定、筛选与文件导出。

### Modified Capabilities

（无。仓库此前没有 OpenSpec 主规格，本变更只新增该能力。）

## Impact

- 新增：`src/services/devtools/damageMatrix.ts`（场景展开、期望倍率、判定、导出，纯逻辑可单测）及其用例。
- 新增：`src/components/devtools/DevDamageMatrix.vue`、表单/汇总/表格子组件。
- 修改：`src/pages/devtools/devtools.vue`（新增 tab 与字面量动态 import）。
- 修改：`src/pages/calc/calc-engine.ts`（导出底层批量计算入口，供工具走与产品相同的构造路径）。
- 文档：`docs/features/calc-engine.md` 增加伤害矩阵一节。
- 不修改 Rust / WASM 产物；不新增运行时依赖；开发工具仍仅 H5、仅 dev 构建可见。
