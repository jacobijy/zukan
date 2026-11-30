/**
 * 入口卡片布局的版本化加载（功能 tab / 资料 tab）。
 *
 * ## 版本共识
 *
 * 布局 JSON（`src/static/config/entry-layout.json`）自带 `version`，格式
 * **`x.xxxx`**（如 `1.0000`，末四位为递增段）：
 * - 程序包内置一份，作为首屏 / 离线兜底；
 * - 拉到的远端布局持久化到 uni storage，跨启动复用；
 * - 服务器资源在 `/assets/config/entry-layout.version.json` 只提供 `{ version }`。
 *
 * 流程：**本地优先**（缓存与内置取版本较高者，立即渲染）→ 拉版本文件 →
 * 版本不一致才下载完整布局 JSON → 校验并落盘、热替换；一致 / 失败都保持本地。
 *
 * 因此「更新已发布项目的布局」= 在服务器资源目录替换 `entry-layout.json`
 * 并 bump 两个文件里的 `version`，无需重新构建 / 发布前端代码。
 * 版本文件用 `?t=` 绕开静态资源的 24h 缓存；完整布局的 URL 带 `?v=<version>`，
 * 同版本内容不可变，可正常吃缓存。
 *
 * 入口布局属于**主域公开 JSON**（API base 的 `/assets/config/**`），不随资产
 * release 变化，也不走资产域下载通道（`fetchAssetJson`）。
 *
 * 远端 JSON 只决定「布局」：分区组成、分区标题 key、条目顺序。条目本身
 * （标题 / 描述 / 图标 / 跳转）仍在 `src/constants/entryConfig.ts` 的注册表里，
 * 未登记或重复的条目 key 由 `resolveSections` 丢弃。
 */
import { shallowRef } from 'vue';
import { resolveSections, type EntrySectionConfig, type ResolvedSection } from '@/constants/entryConfig';
import { fetchMainDomainJson } from '@/services/http';
import bundledLayout from '@/static/config/entry-layout.json';

/** 一份完整布局（本地缓存 / 程序包 / 远端共用的 JSON shape） */
export interface EntryLayoutJson {
    version: string;
    features: EntrySectionConfig[];
    data: EntrySectionConfig[];
}

/** 版本号格式 `x.xxxx`（如 `1.0000`）：字符串保存，避免 JSON 数字丢掉末尾的 0 */
const VERSION_PATTERN = /^\d+\.\d{4}$/;

const isVersion = (v: unknown): v is string => typeof v === 'string' && VERSION_PATTERN.test(v);

/** 版本排序值：主段与四位小数段分别按数字比较（`9.9999 < 10.0000`） */
function versionRank(v: string): number {
    const [major = '0', minor = '0'] = v.split('.');
    return Number(major) * 10_000 + Number(minor);
}

/** 服务器资源路径（后端 `assets/public/config/` 下的文件，走根路径 `/assets`） */
const REMOTE_VERSION_PATH = 'assets/config/entry-layout.version.json';
const REMOTE_LAYOUT_PATH = 'assets/config/entry-layout.json';

/** 本地缓存 key（存 JSON 字符串，跨 H5 localStorage / 小程序 storage） */
const STORAGE_KEY = 'zukan_entry_layout';

/** 版本探测最小间隔：启动时 boot 调一次，页面 setup 再调只复用结果 */
const MIN_CHECK_INTERVAL_MS = 5 * 60_000;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** 只保留结构合法的分区：key / labelKey 非空、rows 为字符串数组、分区 key 不重复 */
function parseSections(raw: unknown): EntrySectionConfig[] | null {
    if (!Array.isArray(raw)) return null;
    const sections: EntrySectionConfig[] = [];
    const seen = new Set<string>();
    for (const item of raw) {
        if (!isRecord(item)) continue;
        const { key, labelKey, rows } = item;
        if (typeof key !== 'string' || !key || typeof labelKey !== 'string' || !labelKey) continue;
        if (!Array.isArray(rows)) continue;
        const rowKeys = rows.filter((row): row is string => typeof row === 'string' && row.length > 0);
        // 空分区没有渲染价值；重复分区 key 会让 v-for 出现重复 key
        if (!rowKeys.length || seen.has(key)) continue;
        seen.add(key);
        sections.push({ key, labelKey, rows: rowKeys });
    }
    return sections;
}

/**
 * 校验并规范化布局 JSON。任何字段不合法都返回 null（调用方保持本地布局），
 * 避免半份脏配置把已发布页面弄空。
 */
export function parseEntryLayout(raw: unknown): EntryLayoutJson | null {
    if (!isRecord(raw)) return null;
    const { version } = raw;
    if (!isVersion(version)) return null;
    const features = parseSections(raw.features);
    const data = parseSections(raw.data);
    if (!features || !data) return null;
    return { version, features, data };
}

function readCachedLayout(): EntryLayoutJson | null {
    try {
        const raw = uni.getStorageSync(STORAGE_KEY);
        if (!raw) return null;
        return parseEntryLayout(typeof raw === 'string' ? JSON.parse(raw) : raw);
    } catch (err) {
        console.warn('[entryLayout] 本地缓存读取失败，忽略', err);
        return null;
    }
}

function persistLayout(layout: EntryLayoutJson): void {
    try {
        uni.setStorageSync(STORAGE_KEY, JSON.stringify(layout));
    } catch (err) {
        console.warn('[entryLayout] 布局缓存写入失败', err);
    }
}

const BUNDLED_LAYOUT: EntryLayoutJson = parseEntryLayout(bundledLayout) ?? {
    version: '0.0000',
    features: [],
    data: [],
};

/** 本地优先：缓存版本更高时用缓存（程序包升级带回更新的内置布局时，内置胜出） */
function pickBestLocalLayout(): EntryLayoutJson {
    const cached = readCachedLayout();
    return cached && versionRank(cached.version) > versionRank(BUNDLED_LAYOUT.version) ? cached : BUNDLED_LAYOUT;
}

function applyLayout(layout: EntryLayoutJson): void {
    featureSections.value = resolveSections(layout.features);
    dataSections.value = resolveSections(layout.data);
}

/** 功能 tab 分区（响应式：远端布局生效后页面自动重渲染） */
export const featureSections = shallowRef<readonly ResolvedSection[]>(resolveSections(BUNDLED_LAYOUT.features));
/** 资料 tab 分区 */
export const dataSections = shallowRef<readonly ResolvedSection[]>(resolveSections(BUNDLED_LAYOUT.data));

// 模块加载即套用本地最佳布局，首屏不依赖任何网络请求
applyLayout(pickBestLocalLayout());

let inflight: Promise<void> | null = null;
let lastCheckedAt = 0;

/**
 * 同步一次远端布局（本地优先，版本不一致才下载）。
 *
 * 永不 reject：网络 / 格式 / 版本不一致等一律保留本地布局，只 warn。
 * 调用方（boot + 页面 setup）无需 catch；`MIN_CHECK_INTERVAL_MS` 内重复调用
 * 直接复用上次成功探测结果，失败不设闸门（下次进页可重试）。
 */
export function ensureEntryLayoutLoaded(): Promise<void> {
    if (inflight) return inflight;
    if (lastCheckedAt && Date.now() - lastCheckedAt < MIN_CHECK_INTERVAL_MS) {
        return Promise.resolve();
    }
    inflight = syncLayout().finally(() => {
        inflight = null;
    });
    return inflight;
}

async function syncLayout(): Promise<void> {
    // 每次同步前重读本地：缓存可能已被别的入口写入
    const local = pickBestLocalLayout();
    try {
        const meta = await fetchMainDomainJson<unknown>(`${REMOTE_VERSION_PATH}?t=${Date.now()}`);
        const remoteVersion = isRecord(meta) && isVersion(meta.version) ? meta.version : null;
        if (remoteVersion === null) throw new Error('版本文件缺少合法的 version（x.xxxx）');

        // 本地优先：远端版本不高于本地（程序包内置 / 缓存）时直接用本地。
        // 否则程序包升级带回的新布局会被服务器上的旧版本「降级」覆盖 ——
        // 新页面引用的条目 key 在旧布局里不存在，入口会整条消失。
        if (versionRank(remoteVersion) <= versionRank(local.version)) {
            applyLayout(local);
            lastCheckedAt = Date.now();
            return;
        }

        const raw = await fetchMainDomainJson<unknown>(`${REMOTE_LAYOUT_PATH}?v=${remoteVersion}`);
        const remote = parseEntryLayout(raw);
        if (!remote) throw new Error('布局内容格式不合法');
        // 版本文件与完整布局必须同版本，避免「半更新」时套用错内容
        if (remote.version !== remoteVersion) {
            throw new Error(`布局版本不一致：version 文件 ${remoteVersion}，内容 ${remote.version}`);
        }

        applyLayout(remote);
        persistLayout(remote);
        lastCheckedAt = Date.now();
    } catch (err) {
        console.warn('[entryLayout] 远端布局同步失败，沿用本地布局', err);
        applyLayout(local);
    }
}
