# Proposal

## Why

前端仍把加密资源的地址、缓存前缀和前端图片绑在旧结构上：`/assets/encrypted/**`、
`fb:v{DEK 版本}`、包内 `/static/img/**`、`/assets/battle/**`。后端已定下统一资产域，
并用 `/data/current.json` 的 `release` 作为数据版本（与 `dek_version` 解耦）：

- 只改数据不轮换密钥时，旧缓存前缀不变，客户端可能继续读旧数据；
- 前端图片（约 1.5 MB）继续占用小程序主包，且需要多个合法域名；
- 入口布局这类主域公开 JSON 与资产域的职责容易在下载层被混在一起。

现在需要前端按该契约完成迁移，否则已发布的资源发布流程无法被客户端消费。

## What Changes

- **新增 release 引导**：启动早期与 `/api/v1/zukan/key` 并行读取
  `<ASSET_BASE>/data/current.json`，把 `release` 写入内存与 uni storage；
  拉取失败**保留**已持久化值（离线可用），首次无值不做本地伪造。
- **BREAKING** 加密资源地址改为 `<ASSET_BASE>/data/<release>/**`；
  `resourceManager`、精灵/道具/对战图标、`sprites.json` 统一经一个远端 URL 入口拼接。
- 本地缓存前缀由 `fb:v{number}` 改为 `fb:{release}`；sprite / 道具 / 立绘可用性索引的
  版本字段同步改为 release 字符串，release 变化时整族 prune。`dek_version` 只用于解密。
- HTTP 层拆分「API base」与「资产 base」；逐请求签名（`cdn` / `buildCdnUrl`）退役。
- 前端图片移出安装包，改由 `<ASSET_BASE>/app/img/**` 提供：新增统一 `appImage()` 入口，
  源目录移到 `src/static` 之外，补开发态映射与小程序合法域名收敛。
- 对战明文 JSON 改由 `<ASSET_BASE>/battle/**` 提供。
- 入口卡片布局**继续走主域** `/assets/config/**`（版本探测文件 no-cache），
  不随 release 变化、不依赖资产域，下载层必须为它保留主域 JSON 通道。
- `sprites.json`（C1-A 内容 hash 清单）跟随 release 路径；是否退役清单刷新在 design
  定夺（release 已承担整包失效，倾向退役）。

## Capabilities

### New Capabilities

- `asset-delivery`: 客户端资源寻址与版本：资产 base、release 指针的获取与持久化、
  远端路径与本地缓存前缀、前端图片位置、主域 JSON（入口布局）与资产域的边界。

### Modified Capabilities

（本仓尚无 `openspec/specs/`，无既有 capability 需要修改。）

## Impact

- 代码：`services/resources/{assetRelease,dataVersion,resourceManager,imageKind,battleImage,
  imageManifest,imagePersist,spritePersist,spriteAvailability,itemImage}.ts`、
  `services/http/{binaryRequest,assetRequest}.ts`、`services/resources/cdn.ts`、
  `services/boot.ts`、`App.vue`、`services/meta/{service,battleDict}.ts`、
  `services/entryLayout.ts`、图片引用常量与组件、`.env.*`。
- 外部：资产域（域名 / CORS / 缓存头）、小程序合法域名、H5 nginx、App 资源发布流程。
- 文档：`docs/operations/{asset-cdn,deployment-h5}.md`、
  `docs/security/encryption-pipeline.md`、`docs/caching/*`、
  `docs/architecture/mp-weixin-build.md`、`AGENTS.md`。
