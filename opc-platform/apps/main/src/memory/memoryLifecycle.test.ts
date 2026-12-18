import { describe, expect, it } from 'vitest';
import {
  computeDailyDecay,
  computeRetention,
  DAY_MS,
  effectiveHalfLifeDays,
  entryMetaKey,
  HALF_LIFE_PLAYBOOK_DAYS,
  parseDailyDateMs,
  PLAYBOOK_ARCHIVE_RETENTION,
  textOverlapSimilarity,
} from './memoryLifecycle';

describe('memoryLifecycle', () => {
  it('grows effective half-life with recall hits so hot entries outlive untouched ones', () => {
    const base = HALF_LIFE_PLAYBOOK_DAYS; // 30 days
    expect(effectiveHalfLifeDays(base, 0)).toBe(30);
    expect(effectiveHalfLifeDays(base, 3)).toBe(60);
    expect(effectiveHalfLifeDays(base, 7)).toBe(75);

    const now = Date.UTC(2026, 11, 14);
    const sixtyDaysAgo = now - 60 * DAY_MS;

    const coldRetention = computeRetention({ lastTouchedAt: sixtyDaysAgo, hits: 0 }, base, now);
    const hotRetention = computeRetention({ lastTouchedAt: sixtyDaysAgo, hits: 7 }, base, now);

    expect(coldRetention).toBeCloseTo(PLAYBOOK_ARCHIVE_RETENTION, 4);
    expect(hotRetention).toBeGreaterThan(0.55);
  });

  it('applies 14-day half-life decay for daily notes floored at 0.25', () => {
    const now = new Date(2026, 11, 14).getTime();
    expect(computeDailyDecay('daily/2026-12-14.md', now)).toBeCloseTo(1, 3);
    expect(computeDailyDecay('daily/2026-11-30.md', now)).toBeCloseTo(0.5, 2);
    expect(computeDailyDecay('daily/2026-06-01.md', now)).toBe(0.25);
    expect(parseDailyDateMs('daily/2026-02-31.md')).toBeNull();
  });

  it('catches near-duplicate pitfalls while protecting distinct error codes and short substrings', () => {
    const nearA = '避免：PowerShell 用 && 连接命令报错 → 正确做法：改用 ; 或换行';
    const nearB = '避免：Windows PowerShell 里用 && 连接命令报错 → 正确做法：改用 ; 或分步执行命令';
    expect(textOverlapSimilarity(nearA, nearB)).toBeGreaterThanOrEqual(0.65);

    const code1 = '避免：构建异常 code_1 导致产物缺失 → 正确做法：运行 script_fix_1';
    const code2 = '避免：构建异常 code_2 导致产物缺失 → 正确做法：运行 script_fix_2';
    expect(textOverlapSimilarity(code1, code2)).toBe(0);

    const shortEntry = '使用 pnpm';
    const unrelatedLong = '在 Windows 上使用 pnpm 打包 Electron 安装包前先清理 release 目录';
    expect(textOverlapSimilarity(shortEntry, unrelatedLong)).toBeLessThan(0.4);
  });

  it('generates stable keys insensitive to bullet markers and punctuation', () => {
    const k1 = entryMetaKey('PLAYBOOK.md', 'Windows PowerShell', '- 避免：直接跑 pnpm。');
    const k2 = entryMetaKey('PLAYBOOK.md', 'windows powershell', '避免：直接跑 pnpm');
    expect(k1).toBe(k2);
  });
});
