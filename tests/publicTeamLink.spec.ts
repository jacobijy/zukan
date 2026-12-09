/**
 * 公开队伍链接用例（`src/services/share/public-team-link.ts`）。
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { publicTeamRoute, publicTeamUrl } from '@/services/share/public-team-link';

afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
});

describe('publicTeamRoute', () => {
    it('只携带 publication id，并做 URL 编码', () => {
        expect(publicTeamRoute('pub-1')).toBe('/pages/community/team-detail?id=pub-1');
        expect(publicTeamRoute('a/b c')).toBe('/pages/community/team-detail?id=a%2Fb%20c');
    });
});

describe('publicTeamUrl', () => {
    it('配置 VITE_PUBLIC_APP_URL 时拼 hash 路由，去掉末尾斜杠', () => {
        vi.stubEnv('VITE_PUBLIC_APP_URL', 'https://app.example.com/');
        expect(publicTeamUrl('pub-1')).toBe('https://app.example.com/#/pages/community/team-detail?id=pub-1');
    });

    it('未配置时 H5 回落 window.location.origin', () => {
        vi.stubEnv('VITE_PUBLIC_APP_URL', '');
        vi.stubGlobal('window', { location: { origin: 'http://localhost:4000' } });
        expect(publicTeamUrl('pub-1')).toBe('http://localhost:4000/#/pages/community/team-detail?id=pub-1');
    });

    it('非 H5 且未配置时不访问 window，退回站内路径', () => {
        vi.stubEnv('VITE_PUBLIC_APP_URL', '');
        expect(publicTeamUrl('pub-1')).toBe('/pages/community/team-detail?id=pub-1');
    });
});
