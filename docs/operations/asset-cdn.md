# 资产 CDN 接入：前端改造清单

> 状态：**前端已实现（2026-11）**。本文保留为目标契约 + 改造清单，实际实现位置：
> `src/services/resources/assetRelease.ts`（release 引导与 URL 入口）、
> `src/services/resources/dataVersion.ts`（release 持久化）、`services/http/*`（资产 base）、
> `vite.config.ts`（dev 中间件与代理）、`cdn-img/`（图片源目录）。
> 后端契约见 zukan-server `openspec/changes/unified-asset-cdn/`
> （proposal / design / specs）。
>
> 本文是前端侧要落地的完整清单，按本文即可实现，不需要阅读后端代码。
> 本文只描述目标契约与改动点，不含最终代码。
>
> **2026-12 更新（对战图标解耦，后端侧已就绪）**：服务器把对战加密图标单独产出到
> `/battle/icons/<season>/**`，不再随数据 release 发布。前端 `battleImage.ts` **仍**经
> `remoteDataUrl` 请求 `/data/<release>/battle/<season>/icons/**`，由资产域重写兼容；
> 直拼赛季路径的迁移尚未接入。旧路径在该迁移完成前必须保留重写规则。

---

## 1. 目标地址契约

后端加密产物、前端静态图片、对战明文数据统一从一个资产域名下发：

```
https://assets.<domain>/                     ← 资产域（生产）
│
├─ data/current.json         max-age=60      版本指针
├─ data/<release>/**         immutable 1y    后端加密产物（快照）
├─ app/img/**                max-age=3600    前端图片（current → versions/<hash>）
├─ battle/**                 max-age=300     对战明文（current → snapshots/<id>）
└─ battle/icons/<season>/**  max-age=3600    对战加密图标（season 即版本）
```

| 资源 | 新地址 | 旧地址 | 缓存 |
|---|---|---|---|
| FB bundle / 精灵图 / 道具徽章 / 属性图标 | `/data/<release>/fb/...`、`/data/<release>/pokemon/...` 等 | `/assets/encrypted/...` | immutable 1 年 |
| 对战加密图标 | 服务器产出 `/battle/icons/<season>/{pokemon,types,items}/...`；前端仍请求 `/data/<release>/battle/<season>/icons/...`（资产域重写） | `/assets/battle/<season>/icons/...` | 1 小时 |
| 精灵 hash 清单 `sprites.json` | **已退役**（不再请求；release 承担整包失效） | `/assets/encrypted/sprites.json`（no-cache） | — |
| 前端图片 | `/app/img/**` | 包内 `/static/img/**` | 1 小时 |
| 对战明文 JSON | `/battle/**` | `/assets/battle/**` | 5 分钟 |

`current.json` 形状：

```json
{ "release": "20261126T0830Z-a1b2c3", "generated_at": "2026-11-26T08:30:12Z", "dek_version": 3 }
```

三条不可混淆的语义：

1. **`release` 是图鉴数据版本**：决定 FB bundle / 精灵图 / 道具的远端路径前缀与本地缓存前缀；
   对战数据不使用它——明文用对战快照，加密图标用 `season`。
2. **`dek_version` 只用于解密**：密文 version 字节与密钥版本要对上；不得用它拼 URL 或选缓存。
3. **不存在逐请求签名**：`CdnToken.sign/t` 不启用（后端不会下发），`buildCdnUrl` 的签名分支不再需要。

---

## 2. 前端要改什么

### 2.1 版本引导（P0，其余改动的先决条件）

新增一个模块（建议 `src/services/resources/assetRelease.ts`）负责：

- `loadAssetRelease()`：请求 `${ASSET_BASE}/data/current.json`，把 `release` 写入内存与
  `uni.setStorageSync`（持久化是离线可用性的关键）。
- `getAssetRelease()`：同步读取当前 release，供所有 URL 拼接调用。
- 启动时序：在 `src/services/boot.ts` 里与 `getKey()` **并行**发起；任何远端资源路径构造前必须已就绪。
- 失效规则：`release` 与本地存储不一致 → 清理旧版本本地字节缓存（沿用 `pruneOtherVersions` 的形状）
  并写回新值。
- 离线规则：`current.json` 拉取失败时**保留**已持久化的 release（不能清空，否则离线后本地缓存全丢）；
  首次启动且无持久化值 → 数据相关功能按现有网络错误路径降级，不做本地伪造。
- **不得**在 release 缺失时回退去拼旧的 `/assets/encrypted/...` 路径——旧后端不在兼容范围内。

改造点：

| 文件 | 改动 |
|---|---|
| `src/services/resources/dataVersion.ts` | 版本类型由 number 改为 release 字符串；存储键可复用，读到旧数字视为不存在；`FALLBACK_DATA_VERSION` 退役 |
| `src/services/resources/resourceManager.ts`（`currentCacheKeyPrefix`，约 95 行） | `fb:v{N}` → `fb:{release}` |
| `src/services/resources/spritePersist.ts` / 图片缓存 key | 前缀同样换成 release，保证 bundle 与图片密文缓存同步失效 |
| `src/services/boot.ts` | 版本比较对象从 `key.version` 改为 release；保留现有 `refreshManifest` 调用与否见 2.3 |

### 2.2 后端加密资源路径（P0）

所有 `/assets/encrypted/<rel>` 常量改为「release 前缀 + `<rel>`」。建议引入唯一入口：

```
remoteDataUrl('<rel>') → `${ASSET_BASE}/data/${release}/<rel>`
```

调用点（当前行号仅供参考）：

| 文件 | 内容 |
|---|---|
| `src/services/resources/resourceManager.ts:224-290` | 9 条 bundle 路径（gen / moves / pokemon_moves / moves_data / i18n names+flavor / evolution） |
| `src/services/resources/imageKind.ts:49,58` | `pokemon/{id}/{variant}.bin`、`items/{id}.bin` |
| `src/services/resources/battleImage.ts:40` | **待迁移**：当前仍由 `remoteDataUrl` 拼 `/data/<release>/battle/<season>/...`；改为 `${ASSET_BASE}/battle/icons/${season}/...` 后不再拼接 release |
| `src/services/resources/imageManifest.ts` | **已删除**（C1-A 清单退役，release 承担整包失效） |

URL 拼接层：

| 文件 | 改动 |
|---|---|
| `src/services/http/binaryRequest.ts`（`buildAssetUrl`） | 区分「API base」与「资产 base」；二进制资源不再用 `VITE_API_BASE_URL` 拼；dev 的 `_dc` cache-bust 可移除（release 变化已天然换 URL） |
| `src/services/http/assetRequest.ts` | 复用同一资产 base |
| `src/services/resources/cdn.ts` | 签名逻辑退役：`buildCdnUrl` 删除或退化为 `remoteDataUrl`；`CdnToken` 类型可保留不用 |

### 2.3 精灵 hash 清单（C1-A）的去留（已决策：退役）

旧机制：`sprites.json` 每图 hash → URL `?v=<hash>` + 本地缓存 key 含 hash，用来实现「改图精确失效」。
新机制下 **release 已经承担整包失效**，两者功能重叠，因此已退役：不再请求清单、
`imageManifest.ts` 已删除，URL 与缓存 key 不再含 hash。历史设计见
[../archive/sprite-invalidation-c1.archived.md](../archive/sprite-invalidation-c1.archived.md)。

### 2.4 前端图片外置（P0）

目标：`src/static/img/**`（116 个文件，约 1.5 MB）不再进入安装包，改为 `/app/img/**`。

新增唯一入口：

```
appImage('type-icons/type_10m.png') → `${ASSET_BASE}/app/img/type-icons/type_10m.png`
```

需要替换的引用点：

| 文件 | 说明 |
|---|---|
| `src/constants/pokemonTypes.ts:217` | `TYPE_ICON_BASE`（54 张属性贴纸） |
| `src/constants/moveCategory.ts:56` | `WAZA_CATEGORY_ICON_BASE` |
| `src/constants/versionIcons.ts:21` | `SOFTWARE_ICON_BASE` |
| `src/constants/noticeRoms.ts:13-22` | 11 条作品徽章绝对路径 |
| `src/components/shared/HubIcon.vue:39+` | 19 个入口图标映射表 |
| `src/components/icon/FuncIcon.vue:34-45` | 12 个功能图标映射表 |
| `src/components/archive/EggGroupIcon.vue:27,30` | 蛋组图标映射 + 占位图 |
| `src/services/pokemon/pokemon.ts:130` | `default.png` 占位（156 KB，一并外置为 `/app/img/default.png`） |
| `src/components/sprite/EncryptedSprite.vue` | 检查是否引用 `/static/...` 占位图，一并替换 |

**不迁移**（保持包内，原因见下）：

| 资源 | 原因 |
|---|---|
| `src/static/wasm/*.wasm` | 小程序不能从远端加载 WebAssembly，只能包内路径 |
| `src/static/fonts/zukan-icons.ttf` | 仅 mp 使用、16 KB；`@font-face` 引用本地路径 |
| `src/static/styles/*.css` | 随代码打包 |
| `src/static/enums/*.json` | 编译期 `import` 内联，不产生网络请求 |
| `src/static/config/*.json` | 同上（`entry-layout.json` 等） |
| `favicon` | H5 入口文件引用，留在主域 |

### 2.5 图片源目录与开发环境（P0，容易踩）

图片移出 `src/static/` 后，本地开发的取图路径需要单独安排（uni 只会把 `src/static` 拷进产物）：

- **源目录**：把图片移到仓库内非 `src/static` 的位置（如 `cdn-img/`），发布脚本 rsync 到 `/app/img/`。
- **H5 dev**：给 Vite 加一个 dev-only 中间件/别名，把 `/app/img/**` 映射到该目录；
  或把 `VITE_ASSET_BASE_URL` 指向一个本地静态服务。
- **mp dev**：`<image src>` 必须是绝对地址，`VITE_ASSET_BASE_URL` 需指向可访问的主机
  （局域网 IP 上的本地静态服务，或线上资产域）。相对路径会落回小程序包内并 404。
- **生产**：`VITE_ASSET_BASE_URL=https://assets.<domain>`；H5 与 API 不同源，需要资产域返回 CORS 头
  （图片不需要，但 `.bin` 的 `uni.request`、WASM 实例化、字体需要）。

### 2.6 对战明文数据（P0）

- `src/services/meta/battleDict.ts:18`：`assets/battle/...` → `${ASSET_BASE}/battle/...`。
- `src/services/http/assetRequest.ts` 走同一资产 base。
- 赛季目录保持不变，缓存由服务端 5 分钟控制。

### 2.7 配置与白名单（P0）

| 项 | 改动 |
|---|---|
| `VITE_ASSET_BASE_URL` | 新增；生产填资产域，开发按 2.5 处理 |
| 小程序后台 | 合法域名收敛为一个资产域（`request` + `downloadFile`），API 域单独保留 |
| H5 nginx | 不再需要为 `/static/img` 保留规则；见 zukan-server `docs/deployment.md` |
| App | 打包资源同步流程改为同步 `cdn-img/` 到资产域 |

### 2.8 文档同步（P0）

- 更新 `docs/security/encryption-pipeline.md`：CDN 签名章节改为「不启用签名，release 路径版本化」；
  下载层描述改为 `remoteDataUrl`。
- 更新 `docs/caching/overview.md`、`resource-cache.md`；C1-A 退役记录已归档到
  `docs/archive/sprite-invalidation-c1.archived.md`。
- 更新 `docs/architecture/mp-weixin-build.md`：主包体积预期、资源外置、白名单。
- 更新 `docs/operations/deployment-h5.md`：资产域发布与前端产物分离。
- 更新 `docs/README.md` 索引（本文加入「部署」分类）。

---

## 3. 验收清单

已完成的代码级验收（2026-11）：

- [x] `grep -rn "/static/img" src` 无代码残留；`grep -rn "/assets/encrypted" src` 无代码命中。
- [x] `pnpm type-check` 0 error；`pnpm test` 全绿；`pnpm lint` 仅 warning。
- [x] 图片移出安装包：源目录 `cdn-img/**`，运行时 `appImage()` 拼资产域绝对 URL。
- [x] release 缺失时拒绝构造远端 URL（`AssetReleaseUnavailableError`），不回退旧路径。

仍需在真机 / 线上环境确认：

- [ ] 在线首启：拉到 `current.json` → 按 release 下载并成功解密一个 bundle 与一张精灵图。
- [ ] 离线复访：无网时使用已持久化的 release 与本地缓存正常展示。
- [ ] 数据发布后：新 release 使 URL 变化、旧版本本地字节被清理，页面显示新数据。
- [ ] 只换一张 `/app/img` 下的图片且不重发前端包：1 小时内客户端可见。
- [ ] 小程序主包体积下降约 1.5 MB，且只登记一个资产域。
- [ ] H5 跨域：`.bin` 下载与 WASM 解密正常，无 CORS 报错。

---

## 4. 注意事项

- **不要用 release 选 DEK**：两者解耦，各走各的通道。
- **不要把 `current.json` 的短暂失败当作版本变化**：失败保留旧值；只有成功解析到不同 release 才失效缓存。
- **不要保留旧路径兼容分支**：旧地址不承诺继续可用，保留分支只会掩盖配置错误。
- **mp 的 HTTP 缓存不完全遵循 `max-age`**：图片更新可能有延迟；若出现顽固不更新，再对个别图片加版本参数。
- **图片源目录不要放进 `src/static`**：否则会被重新打进安装包，主包体积回退。
- **发布顺序**：图片先上传到 `/app/img/` 再发前端代码；新增图片缺失会 404。

---

## 5. 不在本清单范围

- zukan-server 的构建编排、`current.json` 生成、dev 路由与 nginx vhost。
- 云 CDN / 对象存储迁移。
- 旧客户端兼容与多 release 并行。
- wasm / fonts / styles / enums / H5 js-css 的外置。
