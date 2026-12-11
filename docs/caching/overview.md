# 缓存总览

应用内全部缓存的一张速查表。各缓存的不变量与实现细节见：

- [resource-cache.md](./resource-cache.md) — FlatBuffers 数据 bundle（resourceManager）
- [sprite-cache.md](./sprite-cache.md) — 加密图片（imageCache / imagePersist：sprite、道具、对战图标）与全部调度/持久化不变量，含小程序 / App 的 fs 后端
- 历史方案：[../archive/fs-backend-plan.archived.md](../archive/fs-backend-plan.archived.md)、[../archive/sprite-invalidation-c1.archived.md](../archive/sprite-invalidation-c1.archived.md)

| 缓存 | 文件 | 层级 | 持久化 | 版本失效 |
|------|------|------|--------|----------|
| FB bundle 解码结果 | `resourceManager.ts` | 内存 LRU（12 条） | — | release 变化 |
| FB bundle 密文 | `resourceManager.ts` via `binaryStorage` | H5: IndexedDB / 小程序: uni storage | 跨刷新 | `pruneOtherVersions` |
| sprite Blob URL | `spriteCache.ts`（`imageCache` pokemon 实例） | 内存 LRU（320 条） | — | 刷新即清空 |
| sprite 密文 | `spritePersist.ts`（`imagePersist` pokemon 实例）via 注入的存储后端 | H5: IDB（预算 200MB）/ 小程序·App: fs（`USER_DATA_PATH`，预算 40MB） | 跨刷新 | `pruneSpriteVersions` |
| sprite 回落落点 | `spriteAvailability.ts` via `uni storage`（key `zukan_sprite_avail`） | KV（**全平台**，仅几百字节） | 跨刷新 | `pruneSpriteAvailability` |
| 道具图标 Blob URL | `itemImage.ts`（`imageCache` item 实例） | 内存 LRU（200 条） | — | 刷新即清空 |
| 道具图标密文 | `itemImage.ts`（`imagePersist` item 实例，前缀 `item-img:`）via `binaryStorage` | IndexedDB（仅 IDB 后端，未开 fs） | 跨刷新 | `pruneItemIconVersions` |
| 对战图标（道具已接） | `battleImage.ts`（字符串键、按赛季实例，root `battle-img:s<season>:`） | 内存 LRU 300 + IDB 密文（仅 IDB） | 跨刷新 | 换赛季路径/root 变，reconcile 清旧 |
| 对战数据 JSON（当前季） | `services/meta/service.ts`（module promise 缓存） | 内存（module） | — | 建议按 `meta.dataVersion` 失效（待接） |
| 对战数据 JSON（历史季） | `services/meta/service.ts` 按 `${season}:...` 缓存 | 内存（module） | — | 数据 immutable，无失效需求 |
| 密钥 DEK | `session/key.ts` | 内存单例 | — | 登出 |

注意：

- dev 下 FB bundle 的两层缓存与图片密文持久化默认全部 no-op（进程内 Map），详见
  [resource-cache.md「dev 下的两层缓存都不跨刷新」](./resource-cache.md)。
- 版本前缀来自资产域 `<ASSET_BASE>/data/current.json` 的 `release`（`assetRelease.ts`），
  FB bundle 与 sprite / 道具密文共用同一前缀（`fb:<release>`、`sprite:<release>` 等），
  release 变化时一起失效。`dek_version` 只用于解密校验，不参与路径或缓存 key。
- **对战图标按 `season` 版本化，不跟随 `release`**：前端当前仍拼
  `${ASSET_BASE}/data/<release>/battle/<season>/icons/...`（`battleImage.ts` 的
  `remoteRelPath` 经 `remoteDataUrl` 加 release 前缀），资产域把这条路径重写到
  按赛季产出的 `/battle/icons/<season>/...`；本地缓存 root 为 `battle-img:s<season>:`。
  release 变化不清对战图标，换季才清。前端迁移到赛季直路径尚待接入。
  对战明文 JSON 以 `/battle/` 下的 `meta.season`/`dataVersion` 为准。
- **C1-A 内容 hash 清单（`sprites.json`）已退役**：release 本身就承担整包失效，
  清单不再参与 URL 与缓存 key。历史设计见
  [../archive/sprite-invalidation-c1.archived.md](../archive/sprite-invalidation-c1.archived.md)。
