# Spec Delta

## Purpose

定义客户端如何从统一资产域获取远端资源：以 release 指针作为数据版本与缓存版本，
区分资产 base 与 API base，并明确前端图片与入口布局 JSON 的位置。

## ADDED Requirements

### Requirement: 资产 base 与 API base 分离

客户端 SHALL 从资产 base 请求加密产物、前端图片与对战明文，从 API base 请求 JSON API；
主域公开配置 JSON（入口布局）MUST 继续走 API base，不得拼到资产 base 上。
资产地址 MUST NOT 携带逐请求签名参数。

#### Scenario: 下载加密产物

- **WHEN** 客户端请求任意加密产物
- **THEN** 请求地址以资产 base 开头，路径位于 `/data/<release>/` 下，且不带 `sign` / `t` 参数

#### Scenario: 读取入口布局

- **WHEN** 客户端探测或下载入口布局 JSON
- **THEN** 请求地址基于 API base 的 `/assets/config/`，不经过资产 base、不受 release 前缀影响

#### Scenario: 登录与业务 API

- **WHEN** 客户端调用登录、收藏、队伍等 JSON API
- **THEN** 请求仍然发往 API base

### Requirement: release 指针的获取与持久化

客户端 SHALL 在启动早期请求 `<assetBase>/data/current.json`，取得 `release` 后持久化；
远端路径前缀与本地缓存前缀均使用该 release。指针拉取失败时 SHALL 保留最近一次
持久化的 release，不得清空或伪造。

#### Scenario: 首次成功获取

- **WHEN** 启动时成功读取到 current.json
- **THEN** release 被写入本地存储，后续资源请求使用该 release

#### Scenario: 离线启动

- **WHEN** 启动时 current.json 请求失败但本地已有持久化 release
- **THEN** 客户端继续使用持久化 release 与已有缓存，不报版本错误

#### Scenario: 首次启动且无本地值

- **WHEN** current.json 请求失败且本地从未保存过 release
- **THEN** 依赖远端数据的页面走既有网络错误降级，不生成虚构 release，也不回退旧路径

### Requirement: release 变化驱动缓存失效

当成功获取的 release 与本地持久化值不同时，客户端 SHALL 清理旧数据版本的本地缓存并
写入新值；仅有 `dek_version` 变化时 MUST NOT 改变远端路径或本地缓存版本。
读取到旧格式（数字）版本记录时 SHALL 视为无持久化值。

#### Scenario: 数据发布

- **WHEN** 服务端 release 从 A 变为 B
- **THEN** 客户端切换到 `/data/B/` 路径，并清理 release A 的 bundle 与图片密文缓存

#### Scenario: 仅轮换密钥

- **WHEN** current.json 的 dek_version 变化而 release 不变
- **THEN** 远端路径与本地缓存前缀保持不变，仅使用新密钥解密

#### Scenario: 旧数字版本记录

- **WHEN** 本地存储中是旧实现的数字版本
- **THEN** 客户端不把它当作 release，并在首次成功获取后按新 release 清理旧缓存

### Requirement: 加密资源与对战明文的地址

所有加密产物（bundle、精灵、道具、对战图标、sprites 清单）SHALL 位于
`<assetBase>/data/<release>/**`；对战明文 JSON SHALL 位于 `<assetBase>/battle/**`。
赛季目录结构保持不变。

#### Scenario: 精灵图请求

- **WHEN** 客户端请求某宝可梦精灵
- **THEN** 地址为 `<assetBase>/data/<release>/pokemon/<id>/<variant>.bin`

#### Scenario: 对战数据请求

- **WHEN** 客户端请求当前或历史赛季排行榜
- **THEN** 地址为 `<assetBase>/battle/**`，不再使用主域 `/assets/battle/**`

#### Scenario: release 未就绪

- **WHEN** 客户端尚未取得 release 就尝试请求加密资源
- **THEN** 请求不发出，调用方按既有网络错误路径降级，且不得改用旧 `/assets/encrypted/**`

### Requirement: 前端图片由资产域提供

前端静态图片 SHALL 从 `<assetBase>/app/img/**` 按稳定路径提供，MUST NOT 随安装包发布；
客户端 SHALL 通过统一入口拼接图片地址。小程序与 App 的图片地址 MUST 是绝对 URL。

#### Scenario: H5 渲染图标

- **WHEN** H5 渲染入口图标或属性贴纸
- **THEN** 图片地址指向 `<assetBase>/app/img/**`

#### Scenario: 小程序渲染图标

- **WHEN** 小程序渲染同一图片
- **THEN** 使用绝对 URL，并只依赖资产域这一条合法域名

#### Scenario: 包内不再携带图片

- **WHEN** 构建安装包
- **THEN** `src/static/img/**` 不再被复制进产物

### Requirement: 缓存前缀与持久化版本

本地 bundle 与图片密文缓存 key SHALL 包含 release（如 `fb:{release}`）；
图片可用性索引中记录的版本 SHALL 为 release 字符串。索引版本与当前 release
不一致时 MUST 整份作废。

#### Scenario: 命中缓存

- **WHEN** 同一 release 内再次请求已缓存的 bundle 或图片
- **THEN** 直接使用本地缓存，不发起远端请求

#### Scenario: 索引版本不符

- **WHEN** 本地索引记录的 release 与当前 release 不同
- **THEN** 索引整份丢弃并按当前 release 重建

### Requirement: 入口布局主域通道

入口布局的版本探测与完整 JSON SHALL 使用 API base 的 `/assets/config/**`；
版本探测请求 MUST 绕过长缓存，完整布局可按版本号缓存。同步失败时 SHALL 保持
程序包或本地缓存的布局。

#### Scenario: 版本探测

- **WHEN** 客户端启动并探测入口布局版本
- **THEN** 请求 API base 的 `/assets/config/entry-layout.version.json`，且不被长缓存命中

#### Scenario: 布局同步失败

- **WHEN** 入口布局接口网络失败或返回非法内容
- **THEN** 页面继续使用程序包 / 本地缓存的布局
