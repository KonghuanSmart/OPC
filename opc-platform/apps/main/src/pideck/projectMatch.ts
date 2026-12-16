import path from 'node:path';

export interface ProjectAliasMapping {
  dir: string;
  aliases: string[];
}

export interface PideckProjectLike {
  id: string;
  name?: string;
  path?: string;
  kind?: string;
}

const PATH_TOKEN_RE = /[A-Za-z]:[\\/][A-Za-z0-9._\\/-]+|\\\\[A-Za-z0-9._\\/-]+/g;
const QUOTED_ALIAS_RE = /「([^」]{1,60})」/g;
const SHORT_ALIAS_RE = /简称\s*[:：]?\s*([A-Za-z0-9._-]{2,40})/g;
const NAMED_PROJECT_RE = /项目叫\s*([^\s，,。；;「」]{1,40})/g;

function trimPathToken(raw: string): string {
  return raw.replace(/[.,;:]+$/, '');
}

function normalizeForCompare(raw: string): string {
  const normalized = raw.replace(/\\/g, '/').replace(/\/+$/, '');
  return process.platform === 'win32' ? normalized.toLowerCase() : normalized;
}

function addAlias(target: Set<string>, raw: string | undefined): void {
  const value = raw?.trim();
  if (!value || value.length < 2) return;
  target.add(value);
}

export function parseProjectMappings(userMarkdown: string): ProjectAliasMapping[] {
  const byDir = new Map<string, { dir: string; aliases: Set<string> }>();
  for (const rawLine of userMarkdown.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith('<!--')) continue;
    const pathMatches = [...line.matchAll(PATH_TOKEN_RE)].map((match) => trimPathToken(match[0]));
    const dir = pathMatches.find((candidate) => candidate.length > 0);
    if (!dir) continue;
    const key = normalizeForCompare(dir);
    const existing = byDir.get(key) ?? { dir, aliases: new Set<string>() };
    for (const match of line.matchAll(QUOTED_ALIAS_RE)) addAlias(existing.aliases, match[1]);
    for (const match of line.matchAll(SHORT_ALIAS_RE)) addAlias(existing.aliases, match[1]);
    for (const match of line.matchAll(NAMED_PROJECT_RE)) addAlias(existing.aliases, match[1]);
    const base = dir.replace(/\\/g, '/').split('/').filter(Boolean).pop();
    addAlias(existing.aliases, base);
    byDir.set(key, existing);
  }
  return [...byDir.values()].map((entry) => ({ dir: entry.dir, aliases: [...entry.aliases] }));
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function countAliasMatches(textLower: string, alias: string): number {
  const aliasLower = alias.toLowerCase();
  if (!aliasLower) return 0;
  if (/[^\x00-\x7f]/.test(aliasLower)) {
    let count = 0;
    let index = textLower.indexOf(aliasLower);
    while (index >= 0) {
      count += 1;
      index = textLower.indexOf(aliasLower, index + aliasLower.length);
    }
    return count;
  }
  const pattern = new RegExp(`(?<![a-z0-9_])${escapeRegExp(aliasLower)}(?![a-z0-9_])`, 'g');
  return [...textLower.matchAll(pattern)].length;
}

function bestAliasScore(textLower: string, aliases: readonly string[]): number {
  let best = 0;
  for (const alias of aliases) {
    const count = countAliasMatches(textLower, alias);
    if (count === 0) continue;
    const score = 100 + alias.length * 2 + Math.min(count, 5) * 3;
    if (score > best) best = score;
  }
  return best;
}

function pathsRelated(left: string | undefined, right: string | undefined): boolean {
  if (!left || !right) return false;
  const a = normalizeForCompare(left);
  const b = normalizeForCompare(right);
  if (!a || !b) return false;
  return a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`);
}

export function buildProjectAliases(
  projects: readonly PideckProjectLike[],
  mappings: readonly ProjectAliasMapping[],
): Array<{ projectId: string; aliases: string[] }> {
  return projects.map((project) => {
    const aliases = new Set<string>();
    addAlias(aliases, project.name);
    if (project.path) addAlias(aliases, path.basename(project.path.replace(/[\\/]+$/, '')));
    for (const mapping of mappings) {
      if (!pathsRelated(project.path, mapping.dir)) continue;
      for (const alias of mapping.aliases) addAlias(aliases, alias);
    }
    return { projectId: project.id, aliases: [...aliases] };
  });
}

export function matchProjectInText(
  text: string,
  projects: readonly PideckProjectLike[],
  mappings: readonly ProjectAliasMapping[],
): string | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const textLower = trimmed.toLowerCase();
  let bestProjectId: string | null = null;
  let bestScore = 0;
  for (const candidate of buildProjectAliases(projects, mappings)) {
    const score = bestAliasScore(textLower, candidate.aliases);
    if (score > bestScore) {
      bestScore = score;
      bestProjectId = candidate.projectId;
    }
  }
  return bestProjectId;
}
