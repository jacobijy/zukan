/**
 * 会话相关类型：DEK 响应
 *
 * 与 `/api/v1/zukan/key` 端点响应共享类型。
 */

export interface DekResponse {
    dek: string;
    /** 旧数据版本字段（DEK 轮换计数）；资产路径已改由 current.json 的 release 决定 */
    version?: number;
    algorithm?: string;
}
