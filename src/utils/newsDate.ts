/**
 * 新闻日期展示：Unix 秒 → `YYYY/MM/DD`，固定按 +08:00 计算。
 *
 * 官方中文站的时间口径是东八区；用设备本地时区会在海外 / 时区未设置的环境下
 * 漂移一天。实现上先加 8 小时再取 UTC 字段，等价于固定 +08:00。
 */
const two = (n: number) => String(n).padStart(2, '0');

export function formatNewsDate(startAt: number): string {
    const d = new Date((startAt + 8 * 3600) * 1000);
    return `${d.getUTCFullYear()}/${two(d.getUTCMonth() + 1)}/${two(d.getUTCDate())}`;
}
