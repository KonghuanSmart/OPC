import crypto from 'node:crypto';

export const MAX_PLAYBOOK_ENTRIES = 60;
export const SOFT_PLAYBOOK_ENTRIES = 40;
export const MANUAL_PLAYBOOK_AUDIT_MIN_ENTRIES = 10;
export const PLAYBOOK_COLD_FLOOR_COUNT = 30;
export const PLAYBOOK_ARCHIVE_RETENTION = 0.25;

export const USER_FOCUS_WARN_DAYS = 14;
export const USER_FOCUS_EXPIRE_DAYS = 30;
export const DAILY_ACTIVE_DAYS = 30;
export const TOPIC_COMPACT_CHARS = 4000;
export const TOPIC_COMPACT_DELTA_CHARS = 1500;
export const TOPIC_DORMANT_DAYS = 90;

export const HALF_LIFE_DAILY_DAYS = 14;
export const HALF_LIFE_USER_FOCUS_DAYS = 14;
export const HALF_LIFE_PLAYBOOK_DAYS = 30;
export const HALF_LIFE_TOPIC_DAYS = 60;

export const HOUSEKEEPING_INTERVAL_MS = 24 * 60 * 60 * 1000;
export const DAY_MS = 86_400_000;

export interface MemoryEntryMeta {
  createdAt: number;
  lastTouchedAt: number;
  hits: number;
  subject?: string;
}

export function normalizeEntryText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/^[-*]\s+/, '')
    .replace(/[`*_~。，、！？!?,.:：；;（）()[\]【】\s]/g, '');
}

export function entryMetaKey(
  relPath: string,
  section: string | undefined,
  text: string,
): string {
  const normSection = section ? normalizeEntryText(section) : '';
  const normText = normalizeEntryText(text);
  const hash = crypto.createHash('sha1').update(normText).digest('hex').slice(0, 12);
  return `${relPath}::${normSection}::${hash}`;
}

export function topicMetaKey(relPath: string): string {
  return `doc::${relPath}`;
}

/**
 * Access-driven half-life growth: frequently recalled entries retain strength
 * significantly longer, while untouched entries follow the base half-life.
 */
export function effectiveHalfLifeDays(baseDays: number, hits: number): number {
  const safeBase = Math.max(1, baseDays);
  const safeHits = Math.max(0, hits);
  return safeBase * (1 + 0.5 * Math.log2(1 + safeHits));
}

/**
 * Computes retention score in (0, 1] using exponential decay with access-grown half-life.
 */
export function computeRetention(
  meta: Pick<MemoryEntryMeta, 'lastTouchedAt' | 'hits'>,
  baseDays: number,
  now = Date.now(),
): number {
  const ageDays = Math.max(0, (now - meta.lastTouchedAt) / DAY_MS);
  const halfLife = effectiveHalfLifeDays(baseDays, meta.hits);
  return Math.pow(0.5, ageDays / halfLife);
}

/**
 * Parses `daily/YYYY-MM-DD.md` or `archive/daily/YYYY-MM-DD.md` into local midnight ms.
 */
export function parseDailyDateMs(relPath: string): number | null {
  const match = /(?:^|\/)(\d{4})-(\d{2})-(\d{2})\.md$/i.exec(relPath);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!Number.isFinite(year) || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const parsed = new Date(year, month - 1, day);
  if (
    parsed.getFullYear() !== year ||
    parsed.getMonth() !== month - 1 ||
    parsed.getDate() !== day
  ) {
    return null;
  }
  return parsed.getTime();
}

/**
 * 14-day half-life recency multiplier for daily notes in search ranking (floored at 0.25).
 */
export function computeDailyDecay(
  relPath: string,
  now = Date.now(),
  fallbackUpdatedAt?: number,
): number {
  const ts = parseDailyDateMs(relPath) ?? fallbackUpdatedAt ?? now;
  const ageDays = Math.max(0, (now - ts) / DAY_MS);
  return Math.max(0.25, Math.pow(0.5, ageDays / HALF_LIFE_DAILY_DAYS));
}

export function extractSimilarityTokens(raw: string): Set<string> {
  const tokens = new Set<string>();
  const stripped = raw
    .replace(/避免[：:]/g, ' ')
    .replace(/正确做法[：:]/g, ' ')
    .replace(/[→➔➜]|->/g, ' ');
  const lower = stripped.toLowerCase();

  for (const match of lower.matchAll(/[a-z0-9_./-]{2,}/g)) {
    const word = match[0].replace(/^[./_-]+|[./_-]+$/g, '');
    if (word.length >= 2) tokens.add(word);
  }

  for (const match of lower.matchAll(/[\u4e00-\u9fa5]+/g)) {
    const seq = match[0];
    if (seq.length === 1) {
      tokens.add(seq);
      continue;
    }
    for (let i = 0; i < seq.length - 1; i += 1) {
      tokens.add(seq.slice(i, i + 2));
    }
  }

  return tokens;
}

function extractTechnicalIdentifiers(raw: string): Set<string> {
  const ids = new Set<string>();
  for (const match of raw.toLowerCase().matchAll(/[a-z0-9_./-]{2,}/g)) {
    const word = match[0].replace(/^[./_-]+|[./_-]+$/g, '');
    // Treat identifiers containing digits or separators (e.g. code_10, v2, port-3000, eaddrinuse) as specific discriminators.
    if (word.length >= 2 && (/\d/.test(word) || /[_./-]/.test(word))) {
      ids.add(word);
    }
  }
  return ids;
}

/**
 * Dice similarity over Latin words + CJK 2-grams (with playbook boilerplate stripped).
 * Protects distinct error codes / script names / versioned identifiers from false merges.
 */
export function textOverlapSimilarity(a: string, b: string): number {
  const normA = normalizeEntryText(a);
  const normB = normalizeEntryText(b);
  if (!normA || !normB) return 0;
  if (normA === normB) return 1;

  const idsA = extractTechnicalIdentifiers(a);
  const idsB = extractTechnicalIdentifiers(b);
  if (idsA.size > 0 && idsB.size > 0) {
    let sharedIds = 0;
    for (const id of idsA) {
      if (idsB.has(id)) sharedIds += 1;
    }
    if (sharedIds === 0) return 0;
  }

  const setA = extractSimilarityTokens(a);
  const setB = extractSimilarityTokens(b);
  if (setA.size === 0 || setB.size === 0) return 0;

  let intersection = 0;
  const [smaller, larger] = setA.size <= setB.size ? [setA, setB] : [setB, setA];
  for (const token of smaller) {
    if (larger.has(token)) intersection += 1;
  }
  const dice = (2 * intersection) / (setA.size + setB.size);
  // When an entry is expanded with clarifying detail (and both entries have >= 6 tokens),
  // blend overlap so adding context words still recognizes the near-duplicate.
  if (smaller.size >= 6) {
    const overlap = intersection / smaller.size;
    return Math.max(dice, (dice + overlap) / 2, overlap * 0.95);
  }
  return dice;
}

export function formatLocalDateFromMs(ms: number): string {
  const date = new Date(ms);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatLocalYearMonth(ms: number): string {
  const date = new Date(ms);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function formatRuntimePlatform(platform: string = process.platform): string {
  if (platform === 'win32') return 'Windows';
  if (platform === 'darwin') return 'macOS';
  if (platform === 'linux') return 'Linux';
  return platform;
}
