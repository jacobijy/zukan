# Tasks

## 1. 计算入口与招式数据

- [x] 1.1 在 `src/pages/calc/calc-engine.ts` 导出底层 `runDamageBatch(params)`，返回 `rolls/min/max/average`，并让 `calcDamage` 改为调用它；验证 `pnpm type-check` 通过且计算器页行为不变。
- [x] 1.2 提取全量伤害招枚举（`loadMoveList()` 过滤物理/特殊且威力 > 0、按 id 去重）与 `moveFlagMap` 预取，放入纯函数模块；编写 vitest 覆盖过滤条件、去重与 flags 分组键。
- [x] 1.3 在批量执行层对每个 `DamageInput` / `BatchDamageResult` 调用 `free()`；验证连续运行数万次后进度正常、无 wasm 内存增长导致的卡死（开发页手测）。

## 2. 倍率矩阵纯逻辑

- [x] 2.1 实现场景展开（基线、STAB、守方属性和 18×18 类型矩阵、天气、场地、会心、烧伤、攻方特性、守方特性、攻方道具），编写 vitest 验证场景数量、去重与基线因子全为 1。
- [x] 2.2 实现期望倍率规则表；vitest 覆盖 STAB/适应力、天气、场地、会心、烧伤与毅力、主要攻守特性、抗性树果、免疫为 0。
- [x] 2.3 实现行判定（PASS/FAIL/SKIP）、容差与低基础伤害跳过、Immunity 精确为 0；vitest 覆盖边界与容差。
- [x] 2.4 实现分组一致性检查（同属性/分类/flags）；vitest 构造不一致数据验证能报出分组异常。
- [x] 2.5 实现 CSV（UTF-8 BOM、引号转义）与 JSON（含 meta 与场景定义）序列化；vitest 验证中文、逗号、换行与 BOM。

## 3. 开发者工具界面

- [x] 3.1 新建 `DevDamageMatrix.vue` 及表单/汇总/表格子组件，接入运行、分片让出主线程、进度与取消、页内筛选与两种导出；验证 `pnpm dev:h5` 下可完整跑完默认矩阵。
- [x] 3.2 在 `devtools.vue` 增加「伤害矩阵」tab，并用守卫块内字面量 `import()` 加载实现体；用移动端 UA curl `http://localhost:4000/src/pages/devtools/devtools.vue` 与实现体文件确认 200。
- [x] 3.3 在 `docs/features/calc-engine.md` 增加伤害矩阵一节（口径、期望/实测、容差、不覆盖范围、导出），验证文档中的入口与命令与实际一致。
- [x] 3.4 运行 `pnpm build:h5` 并 grep 实现体标识，确认正式产物不含伤害矩阵代码，入口仅显示「未启用」。

## 4. 集成验证

- [x] 4.1 在开发页跑默认矩阵，确认行数符合「伤害招数 × 场景数」估算、无 FAIL 洪泛、分组一致性无异常，并抽 5 条人工核对倍率。
- [x] 4.2 导出 CSV/JSON 各一次，确认列、BOM、筛选结果与页内一致。
- [ ] 4.3 门禁：`pnpm type-check`、`pnpm test`、`pnpm lint`、`pnpm format:check` 全部通过。
