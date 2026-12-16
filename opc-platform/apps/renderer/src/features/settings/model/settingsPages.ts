/**
 * Canonical list of settings page ids shared between SettingsShell routing,
 * deep-links, and the in-app user guide link validator.
 */
export const SETTINGS_PAGE_IDS = [
  'appearance',
  'notifications',
  'company',
  'billing',
  'usage',
  'compaction',
  'triage',
  'watchdog',
  'memory',
  'workspaceRules',
  'consolidation',
  'runtime',
  'capabilitiesSkills',
  'capabilitiesExtensions',
  'channelFeishu',
  'channelDingtalk',
  'channelSlack',
  'channelWecom',
  'channelTelegram',
  'channelQQ',
  'channelMilky',
  'channelOnebot',
  'channelGitHub',
  'remote',
  'llm',
  'image',
  'video',
  'voice',
  'decision',
  'mcp',
  'browser',
  'desktop',
  'network',
  'assistantTools',
  'shortcuts',
  'guide',
  'about',
] as const;

export type SettingsPageId = (typeof SETTINGS_PAGE_IDS)[number];

export function isSettingsPageId(value: string | null): value is SettingsPageId {
  return value !== null && SETTINGS_PAGE_IDS.some((id) => id === value);
}
