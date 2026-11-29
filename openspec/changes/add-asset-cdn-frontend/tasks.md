# Tasks

## 1. 资产 base 与 release 引导

- [ ] 1.1 新增 `VITE_ASSET_BASE_URL`（开发默认指向 H5 dev server；生产/渠道构建说明），同步
      `AGENTS.md` 环境变量与 `docs/operations/deployment-h5.md`；验证：`pnpm type-check` 通过，
      文档可检索到该变量及与 `VITE_API_BASE_URL` 的分工。
- [ ] 1.2 新增 `src/services/resources/assetRelease.ts`：`loadAssetRelease` / `getAssetRelease`
      / `releaseUnavailable` 状态；复用 `zukan_data_version` 存储键，数字旧值视为无值，
      失败保留持久值；验证：新增 `tests/assetRelease.spec.ts` 覆盖成功、离线保留、首启无值、
      旧数字记录、并发去重。
- [ ] 1.3 `src/services/boot.ts` 并行调用 `getKey()` 与 `loadAssetRelease()`，release 就绪后
      才发起 bundle / i18n 预取；验证：本机启动 DevTools Network 中 `data/current.json`
      先于 `fb/**` 请求，断网二次启动仍能渲染已缓存数据。
- [ ] 1.4 HTTP 层拆分：`binaryRequest` / `assetRequest` 使用资产 base，新增
      `fetchMainDomainJson` 使用 API base（保留 `?t=` 探测能力）；验证：新增单测断言两种
      请求的拼接结果，且资产请求不带 `sign` / `t`。

## 2. release 版缓存前缀

- [ ] 2.1 `src/services/resources/dataVersion.ts` 改为 release 字符串读写（`currentAssetRelease`），
      退役 `FALLBACK_DATA_VERSION`；验证：`tests/assetRelease.spec.ts` 覆盖旧值忽略与写回，
      `pnpm type-check` 0 error。
- [ ] 2.2 `resourceManager` 缓存前缀改 `fb:{release}`，`pruneOtherVersions` 参数与内部过滤
      改 string；release 未就绪时远端请求不发出；验证：更新 `tests/pokemonStore.spec.ts` /
      资源层单测，键格式断言 `fb:<release>:...`。
- [ ] 2.3 `imagePersist` / `spriteAvailability` 索引 `v` 改 string，`spritePersist` /
      `itemImage` 的 `prune*` 参数改 string；验证：更新 `tests/spritePersist.spec.ts`、
      `tests/spriteAvailability.spec.ts`、`tests/itemImage.spec.ts`，旧数字索引被整份丢弃。
- [ ] 2.4 同步 `docs/caching/{overview,resource-cache,sprite-cache}.md` 的版本前缀与
      `dek_version` 分工；验证：文档中的 key 示例与代码一致，术语不再出现 `fb:v{number}`。

## 3. 远端路径与下载层

- [ ] 3.1 `assetRelease.ts` 暴露 `remoteDataUrl(rel)` / `battleUrl(rel)` / `appImage(rel)`
      唯一入口；release 缺失时返回不可用状态；验证：新增单测覆盖三类 URL 与 release 缺失。
- [ ] 3.2 `resourceManager` 的 9 条 bundle 路径改走 `remoteDataUrl`；验证：资源加载单测通过，
      `grep -rn "/assets/encrypted" src` 无代码命中。
- [ ] 3.3 `imageKind.ts`（pokemon/items）、`battleImage.ts` 路径改走 `remoteDataUrl`；
      验证：`tests/spriteLoader.spec.ts` / `tests/battleImage.spec.ts` 的路径断言更新。
- [ ] 3.4 `services/meta/service.ts`、`meta/battleDict.ts` 改走 `battleUrl`；验证：更新
      `tests/metaService.spec.ts`，历史赛季路径仍保留 `${season}/` 段。
- [ ] 3.5 退役签名：删除 `services/resources/cdn.ts`、`CdnToken` 与 `buildCdnUrl` 调用；
      `/zukan/key` 只消费 DEK；验证：`grep -rn "buildCdnUrl\|CdnToken" src` 无命中，
      `pnpm type-check` 通过。
- [ ] 3.6 同步 `docs/security/encryption-pipeline.md`、`docs/data/battle-usage.md` 的路径与
      「不启用签名 / release 版本化」说明；验证：文档中的地址与 `/data/<release>/`、
      `/battle/**` 一致。

## 4. C1-A 清单退役

- [ ] 4.1 删除 `imageManifest.ts` 及 `boot.ts`、`App.vue onShow` 的 `refreshManifest` 调用与
      导出；验证：`grep -rn "refreshManifest\|imageManifest" src` 无命中。
- [ ] 4.2 移除 `imageCache` / `imagePersist` 中 hash 对 URL 与缓存 key 的参与；验证：
      更新相关单测，缓存 key 断言为 `sprite:<release>:<id>/<variant>`。
- [ ] 4.3 在 `docs/caching/sprite-invalidation-c1.md` 标注退役原因（release 已承担整包失效）
      并更新 `docs/caching/overview.md`；验证：文档不再把 C1-A 描述为生效机制。

## 5. 前端图片外置

- [ ] 5.1 把 `src/static/img/**`（116 个 / ~1.5 MB）移到仓库根 `cdn-img/**`，删除包内副本；
      验证：`pnpm build:h5` 产物 `static/img` 不存在，`cdn-img` 文件数 116。
- [ ] 5.2 用 `appImage()` 替换 `pokemonTypes`、`moveCategory`、`versionIcons`、`noticeRoms`、
      `HubIcon`、`FuncIcon`、`EggGroupIcon`、`EncryptedSprite` / `pokemon.ts` 的
      `default.png`；验证：`grep -rn "/static/img" src` 无代码命中，相关路径单测通过。
- [ ] 5.3 Vite dev 中间件：`/app/img/**` 从 `cdn-img/` 直出，`/data/**` 与 `/battle/**`
      代理到 `VITE_API_BASE_URL`；验证：dev 页面图标正常显示，Network 中 `/app/img` 为同源 200。
- [ ] 5.4 小程序 / App：`appImage` 始终拼绝对 URL，更新合法域名（`request` + `downloadFile`
      仅保留资产域）与构建说明；验证：`pnpm build:mp-weixin` 成功且产物无包内图片。
- [ ] 5.5 同步 `docs/ui/software-icons.md`、`docs/ui/type-icons.md`、
      `docs/ui/icon-font-catalog.md`、`docs/architecture/mp-weixin-build.md`、
      `docs/operations/deployment-h5.md` 的图片发布位置与包体积预期；验证：文档中的路径与
      `/app/img/**` 一致。

## 6. 入口布局与主域 JSON 边界

- [ ] 6.1 `services/entryLayout.ts` 改用 `fetchMainDomainJson`，保持 `?t=` 版本探测与
      `?v=<version>` 完整布局缓存；验证：`tests/entryLayout.spec.ts` 断言请求走主域 base，
      不出现资产 base。
- [ ] 6.2 同步 `docs/operations/deployment-h5.md` §5、`docs/architecture/overview.md`、
      `docs/features/notices-page.md`：声明入口布局属于主域公开 JSON，不随 release 迁移；
      验证：文档与实现一致，`grep -rn "assets/config" src` 仅主域请求路径命中。

## 7. 集成验收

- [ ] 7.1 本机后端产出一次完整 `data-release`（`current.json` + `/data/<release>/`），前端
      首启能拉到指针并成功下载、解密一个 bundle 与一张精灵图；验证：页面渲染正常，
      Network 中路径为 `/data/<release>/**`。
- [ ] 7.2 离线复访：无网启动使用持久化 release 与本地缓存正常展示；验证：断网刷新后
      图鉴与精灵图可用。
- [ ] 7.3 数据发布后 release 变化：URL 前缀切换、旧版本本地字节被清理；验证：更换
      `current.json` 后二次启动显示新数据，旧前缀 key 消失。
- [ ] 7.4 仅换 `/app/img` 单图：不发前端包，1 小时内可见（缓存过期后 304 → 200）；
      验证：本地模拟替换图片并观察条件请求。
- [ ] 7.5 全量门禁：`pnpm type-check` / `pnpm test` / `pnpm lint` / `pnpm format:check` /
      `pnpm build:h5` / `pnpm build:mp-weixin`；`grep -rn "/static/img" src` 与
      `grep -rn "/assets/encrypted" src` 无代码命中；验证：命令全绿并记录主包体积变化。
- [ ] 7.6 移动端 UA curl 与 headless 渲染两个 tab + 详情页；更新 `docs/README.md` 索引中
      资产域与部署说明；验证：状态码 200、入口与图标正常、文档索引可点。
