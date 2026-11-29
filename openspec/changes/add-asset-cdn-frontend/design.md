# Design

## Context

见 `proposal.md` 的 Why。当前前端事实：

- 加密路径写死在 `resources/resourceManager.ts`（9 条）、`imageKind.ts`、`battleImage.ts`、
  `imageManifest.ts`，均以 `/assets/encrypted/**` 开头；
- 本地缓存前缀取 `currentDataVersion()`（数字，来自 `/api/v1/zukan/key.version`），
  `resourceManager` / `imagePersist` / `spriteAvailability` / `prune*` 全链路是 number；
- `binaryRequest.buildAssetUrl()` 与 `assetRequest.fetchAssetJson()` 共用 `VITE_API_BASE_URL`；
- 前端图片 116 个 / 约 1.5 MB 位于 `src/static/img/**`，由 7 处映射/常量直接拼
  `/static/img/...`；
- 入口布局是最近新增的主域公开 JSON（`/assets/config/**`），同样复用 `fetchAssetJson`；
- 后端契约：`/data/current.json` + `/data/<release>/**`、`/battle/**`、`/app/img/**`；
  主域继续提供 `/api/**`、`/assets/protected/**`、`/assets/config/**`。

## Goals / Non-Goals

**Goals:**

- release 成为唯一的远端路径前缀与本地缓存版本，启动早于任何远端资源构造。
- 资产下载只有一个 URL 入口，页面与缓存层不再拼字符串。
- 前端图片彻底移出安装包，开发态与生产同一套 URL 契约。
- 入口布局继续留在主域，不随 release / 资产域变化。

**Non-Goals:**

- 不实现云 CDN / 对象存储迁移；不实现旧客户端兼容（旧 `/assets/encrypted` 只作为
  后端回滚窗口保留）。
- 不迁移 wasm、fonts、styles、enums、`static/config`、favicon。
- 不改业务页面交互与样式。

## Decisions

### D1 双 base：`VITE_ASSET_BASE_URL` 只服务资源

- 新增 `VITE_ASSET_BASE_URL`；`VITE_API_BASE_URL` 继续只服务 `/api/v1` 与主域 JSON。
- 资产 base 是必填项（生产、mp、App）；H5 生产与 API 不同源，因此资产域必须带 CORS。
- **开发态**：`VITE_ASSET_BASE_URL` 指向 H5 dev server 自身（默认 `http://localhost:4000`），
  Vite 中间件：
  - `/app/img/**` 从仓库内 `cdn-img/` 直出；
  - `/data/**`、`/battle/**` 代理到 `VITE_API_BASE_URL`（默认 8080）。
  这样 H5 / mp / App 的开发地址与生产同构，只有主机不同。备选「单独起静态服务」需要多一个
  进程与端口，被否。

### D2 `assetRelease` 模块与启动时序

新增 `services/resources/assetRelease.ts`：

- `loadAssetRelease()`：请求 `${ASSET_BASE}/data/current.json`，解析 `release` 字符串；
  成功才写 `uni.setStorageSync`。失败保留持久值，模块内做 inflight 去重；不重试轮询。
- `getAssetRelease()`：同步读内存，未就绪返回 `null`。
- `remoteDataUrl(rel)`：`${ASSET_BASE}/data/${release}/${rel}`，release 缺失时返回 `null`
  （或抛 `AssetReleaseUnavailableError`），调用方走既有网络错误路径，**不得**回退旧路径。
- 存储键复用 `zukan_data_version`；读到数字（旧实现）或非字符串都视为无值。
- `boot.ts`：`getKey()` 与 `loadAssetRelease()` 并行；resourceManager 预取与 i18n 名称组
  等远端资源必须等 release 就绪后再发起。

### D3 release 版缓存前缀

- `currentDataVersion()` 改为 `currentAssetRelease(): string | null`；`FALLBACK_DATA_VERSION` 退役。
- `resourceManager.currentCacheKeyPrefix()` → `fb:${release}`。
- `imagePersist` / `spriteAvailability` 索引的 `v` 改为 string；旧数字索引整份作废。
- `pruneOtherVersions(keepRelease: string)`、`pruneSpriteVersions`、`pruneItemIconVersions`、
  `pruneSpriteAvailability` 全部改 string；清理逻辑仍按 `fb:` 前缀过滤，旧 `fb:vN:` key
  会自然被删。
- `dek_version` 不参与任何路径或缓存 key。

### D4 URL 与 HTTP 层

- 新增 `services/resources/assetPaths.ts`（或并入 assetRelease）提供三个入口：
  `remoteDataUrl(rel)`、`battleUrl(rel)`、`appImage(rel)`。
- `binaryRequest`：下载加密资源只用资产 base；删除 `_dc`（release 变化已换 URL）。
- `assetRequest`：改名为资产域 JSON 请求，拼 `${ASSET_BASE}/battle/**`。
- **主域 JSON 单独入口** `fetchMainDomainJson(path)`（复用 `VITE_API_BASE_URL`，保留
  `?t=` 探测能力）；`services/entryLayout.ts` 改用它，禁止改走资产域。
- `cdn.ts` / `buildCdnUrl` 删除；`CdnToken` 从会话类型移除，`/zukan/key` 只取 DEK。

### D5 C1-A `sprites.json` 退役

- release 已承担整包失效，且小程序每次前台整包重下清单（2–3 MB）不再有收益。
- 删除 `refreshManifest` 调用（`boot.ts`、`App.vue onShow`）与 `hashForPath` 在
  URL / 缓存 key 中的参与；`imageManifest.ts` 整体下线。
- 后端仍可在 `/data/<release>/sprites.json` 产出该文件，但客户端不读。若将来需要
  「同一 release 替换单图」，另起提案恢复。

### D6 前端图片外置

- 图片源目录从 `src/static/img/**` 移到仓库根 `cdn-img/**`（同子目录名），发布脚本
  `rsync -a --delete cdn-img/ → /app/img/`；`src/static/img` 删除，避免再被打包。
- `appImage('type-icons/type_10m.png')` 统一拼接；替换 `pokemonTypes`、`moveCategory`、
  `versionIcons`、`noticeRoms`、`HubIcon`、`FuncIcon`、`EggGroupIcon`、
  `EncryptedSprite` / `pokemon.ts` 的 `default.png`（`default.png` 一并移入 `cdn-img/`）。
- 保留包内：wasm、fonts、styles、enums、`static/config`、favicon。
- 小程序合法域名收敛为资产域（`request` / `downloadFile`），API 域单独保留。

### D7 对战明文的 base

`services/meta/service.ts`、`meta/battleDict.ts` 的 `assets/battle/...` 全部改为
`battleUrl(...)`；赛季目录与 module 级缓存结构不动。

### D8 回滚与发布顺序

- 前端切换是一次性 flag day（新构建读 release）；回滚 = 回滚前端构建，后端保留
  `/assets/encrypted` 与 `/assets/battle` 的窗口期。
- 发布顺序：后端先产出 `/data/<release>/` 并原子切换 `current.json` → 前端图片先上传
  `/app/img/` → 最后发布前端代码。

## Risks / Trade-offs

- [H5 跨域：`.bin` 的 `uni.request` 与 WASM 解密需要 CORS] → 资产域 vhost 对主域发
  `Access-Control-Allow-Origin`，`.bin` 关闭压缩；`<image>` 不受影响。
- [小程序 HTTP 缓存不完全遵循 `max-age`，图片更新可能延迟] → 接受 1 小时级延迟；
  顽固不更新时再对单图加版本参数。
- [release 指针有 60s 缓存，新数据最多延迟一分钟生效] → 可接受；客户端每次启动读一次，
  不使用 `?t=` 破坏边缘缓存。
- [指针指向的 release 目录缺失（构建/发布异常）] → 客户端按网络错误降级；运维以
  `current.json` + 目录存在性为验收项，保留当前与上一版。
- [首次启动离线时无 release，数据相关页面不可用] → 与现有离线行为一致，不伪造数据。
- [旧数字缓存前缀残留] → 新 prune 按 `fb:` 全前缀清理，旧 `fb:vN:` 自然移除。
- [主域 JSON 被误切到资产域（回归风险）] → 入口布局单测锁定请求 base；`fetchAssetJson`
  不再被主域配置复用。

## Migration Plan

1. 后端 `/data` 路由与一次完整 `data-release` 产物就绪（含 `current.json` 与 release 目录）。
2. 前端落地 D2–D4（release 引导、缓存前缀、URL/HTTP 层），单元测试覆盖离线/切换/无 release。
3. 图片迁出 `src/static/img` → `cdn-img`，补 Vite dev 中间件；上传 `/app/img/`。
4. 对战明文切 `battleUrl`；入口布局切 `fetchMainDomainJson` 并补回归测试。
5. 更新部署文档、mp 白名单、AGENTS；按 asset-cdn.md 的验收清单联调。
6. 回滚：重新发布上一版前端构建；后端在新旧路由并存窗口内无需变更。

## Open Questions

（无；C1-A 退役与入口布局主域边界已在 D4/D5 定案。）
