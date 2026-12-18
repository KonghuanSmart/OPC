import {
  TRANSLATE_MAX_CHARS,
  countTranslateChars,
  sliceTranslateChars,
  type TranslateTargetLanguage,
} from '@opc/shared/domain';

export interface ViewportSize {
  width: number;
  height: number;
}

export interface RectLike {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface PointLike {
  x: number;
  y: number;
}

export type SourceLanguageHint = 'auto' | 'zh' | 'ja' | 'ko' | 'en' | 'ru' | 'ar' | 'th';

export interface SelectionAnalysis {
  text: string;
  charCount: number;
  overLimit: boolean;
  truncatedText: string;
  sourceHint: SourceLanguageHint;
}

export interface ExtractedSelection {
  text: string;
  analysis: SelectionAnalysis;
  anchorRect: RectLike;
  tailRect: RectLike;
  /** True when the selection sits inside a quotable chat message surface. */
  quotable: boolean;
  /** Optional sender/source display label from `[data-quote-source]`. */
  quoteSource?: string;
}

export interface FragmentNodeLike {
  nodeType: number;
  nodeValue?: string | null;
  tagName?: string;
  childNodes?: Iterable<FragmentNodeLike>;
  getAttribute?: (name: string) => string | null;
}

const VIEWPORT_GUTTER = 8;
const BLOCK_TAGS = new Set([
  'ADDRESS',
  'ARTICLE',
  'ASIDE',
  'BLOCKQUOTE',
  'DD',
  'DIV',
  'DL',
  'DT',
  'FIELDSET',
  'FIGCAPTION',
  'FIGURE',
  'FOOTER',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'HEADER',
  'HR',
  'LI',
  'MAIN',
  'NAV',
  'OL',
  'P',
  'PRE',
  'SECTION',
  'TABLE',
  'TR',
  'UL',
]);

const NON_TRANSLATABLE_CLOSEST_SELECTOR = [
  '[data-translate-ui="true"]',
  '[data-search-ignore="true"]',
  '.katex-mathml',
  'input',
  'textarea',
  'select',
  '[contenteditable="true"]',
  '[contenteditable=""]',
  'button:not([data-allow-selection-actions="true"])',
].join(', ');

const SHOW_TEXT_FILTER = 4;

function asElement(node: Node | null): Element | null {
  if (!node) return null;
  if (node.nodeType === 1 && 'closest' in node) return node as Element;
  if (typeof Element !== 'undefined' && node instanceof Element) return node;
  return node.parentElement ?? null;
}

function isIgnoredSelectionNode(node: Node): boolean {
  const el = asElement(node);
  if (!el) return false;
  if (el.closest('.sr-only')) return true;
  if (!el.closest('[data-translatable="true"]')) return false;
  return Boolean(el.closest(NON_TRANSLATABLE_CLOSEST_SELECTOR));
}

/**
 * Returns true only when `node` sits inside `[data-translatable="true"]` and is
 * not part of editable fields, action buttons, UI chrome, or our own overlay.
 */
export function isTranslatableTarget(node: Node | null): boolean {
  const el = asElement(node);
  if (!el) return false;
  if (el.closest(NON_TRANSLATABLE_CLOSEST_SELECTOR)) return false;
  return Boolean(el.closest('[data-translatable="true"]'));
}

function findQuotableContainer(node: Node | null): Element | null {
  const el = asElement(node);
  if (!el) return null;
  if (el.closest(NON_TRANSLATABLE_CLOSEST_SELECTOR)) return null;
  return el.closest('[data-quotable="true"]');
}

export function isQuotableTarget(node: Node | null): boolean {
  return Boolean(findQuotableContainer(node));
}

function isIgnoredFragmentElement(el: FragmentNodeLike): boolean {
  const tag = (el.tagName ?? '').toUpperCase();
  if (tag === 'STYLE' || tag === 'SCRIPT' || tag === 'NOSCRIPT') {
    return true;
  }
  if (tag === 'BUTTON' && el.getAttribute?.('data-allow-selection-actions') !== 'true') {
    return true;
  }
  const searchIgnore = el.getAttribute?.('data-search-ignore');
  if (searchIgnore === 'true') return true;
  const translateUi = el.getAttribute?.('data-translate-ui');
  if (translateUi === 'true') return true;
  const className = el.getAttribute?.('class') ?? '';
  if (className) {
    const tokens = className.split(/\s+/);
    if (tokens.includes('sr-only') || tokens.includes('katex-mathml')) return true;
  }
  return false;
}

function collectFragmentText(node: FragmentNodeLike, parts: string[]): void {
  if (node.nodeType === 3) {
    if (node.nodeValue) parts.push(node.nodeValue);
    return;
  }
  if (node.nodeType !== 1 && node.nodeType !== 11) return;

  if (node.nodeType === 1) {
    if (isIgnoredFragmentElement(node)) return;
    const tag = (node.tagName ?? '').toUpperCase();
    if (tag === 'BR') {
      parts.push('\n');
      return;
    }
    if (tag === 'TR') {
      const cells = Array.from(node.childNodes ?? []);
      const rowCells: string[] = [];
      for (const child of cells) {
        const cellParts: string[] = [];
        collectFragmentText(child, cellParts);
        const cellText = cellParts.join('').trim();
        if (cellText) rowCells.push(cellText);
      }
      if (rowCells.length > 0) {
        if (parts.length > 0 && !parts[parts.length - 1]?.endsWith('\n')) parts.push('\n');
        parts.push(rowCells.join('\t'));
        parts.push('\n');
      }
      return;
    }

    const isBlock = BLOCK_TAGS.has(tag);
    if (isBlock && parts.length > 0 && !parts[parts.length - 1]?.endsWith('\n')) {
      parts.push('\n');
    }
    for (const child of node.childNodes ?? []) {
      collectFragmentText(child, parts);
    }
    if (isBlock && parts.length > 0 && !parts[parts.length - 1]?.endsWith('\n')) {
      parts.push('\n');
    }
    return;
  }

  for (const child of node.childNodes ?? []) {
    collectFragmentText(child, parts);
  }
}

export function normalizeSelectedText(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Extracts clean readable text from a cloned DOM fragment while ignoring code
 * block chrome, table export toolbars, `.sr-only` announcements, and KaTeX
 * accessible MathML duplicates.
 */
export function cleanSelectionFragmentText(fragment: FragmentNodeLike): string {
  const parts: string[] = [];
  collectFragmentText(fragment, parts);
  return normalizeSelectedText(parts.join(''));
}

export function detectSourceLanguageHint(text: string): SourceLanguageHint {
  let kana = 0;
  let hangul = 0;
  let han = 0;
  let cyrillic = 0;
  let arabic = 0;
  let thai = 0;
  let latin = 0;

  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if ((code >= 0x3040 && code <= 0x309f) || (code >= 0x30a0 && code <= 0x30ff)) {
      kana += 1;
    } else if ((code >= 0xac00 && code <= 0xd7af) || (code >= 0x1100 && code <= 0x11ff)) {
      hangul += 1;
    } else if (code >= 0x4e00 && code <= 0x9fff) {
      han += 1;
    } else if (code >= 0x0400 && code <= 0x04ff) {
      cyrillic += 1;
    } else if (code >= 0x0600 && code <= 0x06ff) {
      arabic += 1;
    } else if (code >= 0x0e00 && code <= 0x0e7f) {
      thai += 1;
    } else if ((code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a)) {
      latin += 1;
    }
  }

  if (kana >= 2) return 'ja';
  if (hangul >= 2) return 'ko';
  if (han >= 2 && han >= Math.floor(latin * 0.25)) return 'zh';
  if (cyrillic >= 2) return 'ru';
  if (arabic >= 2) return 'ar';
  if (thai >= 2) return 'th';
  if (latin >= 2 && han === 0) return 'en';
  if (han > 0 && latin > 0) return han >= latin ? 'zh' : 'en';
  if (han === 1) return 'zh';
  if (latin === 1) return 'en';
  return 'auto';
}

export function analyzeSelectionText(
  rawText: string,
  maxChars = TRANSLATE_MAX_CHARS,
): SelectionAnalysis {
  const text = normalizeSelectedText(rawText);
  const charCount = countTranslateChars(text);
  const overLimit = charCount > maxChars;
  return {
    text,
    charCount,
    overLimit,
    truncatedText: overLimit ? sliceTranslateChars(text, maxChars) : text,
    sourceHint: detectSourceLanguageHint(text),
  };
}

/** Suggests a natural quick-swap language when detected source matches target language. */
export function suggestedQuickSwapTarget(
  sourceHint: SourceLanguageHint,
  currentTarget: TranslateTargetLanguage,
): TranslateTargetLanguage | null {
  if (sourceHint === 'zh' && (currentTarget === 'zh-CN' || currentTarget === 'zh-TW')) {
    return 'en';
  }
  if (sourceHint === 'en' && currentTarget === 'en') return 'zh-CN';
  if (sourceHint === 'ja' && currentTarget === 'ja') return 'zh-CN';
  if (sourceHint === 'ko' && currentTarget === 'ko') return 'zh-CN';
  return null;
}

function toRectLike(rect: DOMRect | RectLike): RectLike {
  return {
    left: rect.left,
    top: rect.top,
    right: rect.right,
    bottom: rect.bottom,
    width: rect.width,
    height: rect.height,
  };
}

function isNonEmptyRect(rect: DOMRect | undefined): rect is DOMRect {
  return Boolean(rect && (rect.width > 0 || rect.height > 0));
}

/**
 * Resolves the actual first and last non-whitespace text nodes strictly inside
 * `range`. Double-clicking or triple-clicking in Chromium frequently places
 * `endContainer` at offset 0 of a trailing sibling (outside `[data-translatable]`
 * or inside a `<button>` / `[data-search-ignore="true"]`), or places an endpoint
 * on a parent `Element` wrapping `[data-translatable]`.
 */
export function resolveEffectiveSelectionEndpoints(
  range: Range,
): { start: Node; end: Node } | null {
  const { startContainer, startOffset, endContainer, endOffset } = range;

  if (
    startContainer.nodeType === 3 &&
    startOffset < (startContainer.nodeValue?.length ?? 0) &&
    endContainer.nodeType === 3 &&
    endOffset > 0 &&
    isTranslatableTarget(startContainer) &&
    isTranslatableTarget(endContainer)
  ) {
    return { start: startContainer, end: endContainer };
  }

  const root = range.commonAncestorContainer;
  if (!root) return { start: startContainer, end: endContainer };

  let first: Node | null = null;
  let last: Node | null = null;

  const inspectTextNode = (node: Node): 'before' | 'inside' | 'after' => {
    const raw = node.nodeValue ?? '';
    const len = raw.length;
    if (node === startContainer && node === endContainer) {
      if (raw.slice(startOffset, endOffset).trim().length > 0 && !isIgnoredSelectionNode(node)) {
        first ??= node;
        last = node;
      }
      return 'after';
    }
    if (node === startContainer) {
      if (startOffset < len && raw.slice(startOffset).trim().length > 0 && !isIgnoredSelectionNode(node)) {
        first ??= node;
        last = node;
      }
      return 'inside';
    }
    if (node === endContainer) {
      if (endOffset > 0 && raw.slice(0, endOffset).trim().length > 0 && !isIgnoredSelectionNode(node)) {
        first ??= node;
        last = node;
      }
      return 'after';
    }
    if (len === 0) return 'inside';
    if (range.comparePoint(node, len) < 0) return 'before';
    if (range.comparePoint(node, 0) > 0) return 'after';
    if (raw.trim().length > 0 && !isIgnoredSelectionNode(node)) {
      first ??= node;
      last = node;
    }
    return 'inside';
  };

  try {
    if (root.nodeType === 3) {
      inspectTextNode(root);
    } else {
      const doc = root.ownerDocument ?? (typeof document !== 'undefined' ? document : null);
      if (!doc || typeof doc.createTreeWalker !== 'function') {
        return { start: startContainer, end: endContainer };
      }
      const walker = doc.createTreeWalker(root, SHOW_TEXT_FILTER);
      if (startContainer !== root) {
        walker.currentNode = startContainer;
      }
      if (startContainer.nodeType === 3 && inspectTextNode(startContainer) === 'after') {
        return first && last ? { start: first, end: last } : null;
      }
      let current = walker.nextNode();
      while (current) {
        if (inspectTextNode(current) === 'after') break;
        current = walker.nextNode();
      }
    }
  } catch {
    return { start: startContainer, end: endContainer };
  }

  return first && last ? { start: first, end: last } : null;
}

export function extractCleanSelection(
  selection: Selection | null,
  fallbackPoint?: PointLike,
): ExtractedSelection | null {
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  if (range.collapsed) return null;

  const endpoints = resolveEffectiveSelectionEndpoints(range);
  if (!endpoints) return null;
  if (!isTranslatableTarget(endpoints.start) || !isTranslatableTarget(endpoints.end)) {
    return null;
  }

  const fragment = range.cloneContents();
  const cleanText = cleanSelectionFragmentText(fragment as unknown as FragmentNodeLike)
    || normalizeSelectedText(selection.toString());
  if (!cleanText) return null;

  let rectRange = range;
  if (endpoints.start !== range.startContainer || endpoints.end !== range.endContainer) {
    const doc =
      range.commonAncestorContainer?.ownerDocument ??
      (typeof document !== 'undefined' ? document : null);
    if (doc && typeof doc.createRange === 'function') {
      try {
        const trimmed = doc.createRange();
        const startOffset = endpoints.start === range.startContainer ? range.startOffset : 0;
        const endOffset =
          endpoints.end === range.endContainer
            ? range.endOffset
            : endpoints.end.nodeType === 3
              ? (endpoints.end.nodeValue?.length ?? 0)
              : endpoints.end.childNodes.length;
        trimmed.setStart(endpoints.start, startOffset);
        trimmed.setEnd(endpoints.end, endOffset);
        if (!trimmed.collapsed) rectRange = trimmed;
      } catch {
        rectRange = range;
      }
    }
  }

  const bounding = rectRange.getBoundingClientRect();
  const rawClientRects = Array.from(rectRange.getClientRects());
  const visibleRects = rawClientRects.filter((rect) => rect.width > 0 && rect.height > 0);
  const clientRects =
    visibleRects.length > 0 ? visibleRects : rawClientRects.filter(isNonEmptyRect);
  const lastRect = clientRects.at(-1);
  const fallbackRect: RectLike = fallbackPoint
    ? {
        left: fallbackPoint.x,
        top: fallbackPoint.y,
        right: fallbackPoint.x,
        bottom: fallbackPoint.y,
        width: 0,
        height: 0,
      }
    : toRectLike(bounding);

  const anchorRect = isNonEmptyRect(bounding) ? toRectLike(bounding) : fallbackRect;
  const tailRect = lastRect ? toRectLike(lastRect) : anchorRect;
  const startQuotable = findQuotableContainer(endpoints.start);
  const endQuotable = findQuotableContainer(endpoints.end);
  const quotable = Boolean(startQuotable && endQuotable);
  const quoteSource =
    quotable && startQuotable === endQuotable
      ? startQuotable?.getAttribute('data-quote-source')?.trim() || undefined
      : undefined;

  return {
    text: cleanText,
    analysis: analyzeSelectionText(cleanText),
    anchorRect,
    tailRect,
    quotable,
    ...(quoteSource ? { quoteSource } : {}),
  };
}

export function clampFloatingPosition(
  left: number,
  top: number,
  size: { width: number; height: number },
  viewport: ViewportSize,
  gutter = VIEWPORT_GUTTER,
): { left: number; top: number } {
  const maxLeft = Math.max(gutter, viewport.width - size.width - gutter);
  const maxTop = Math.max(gutter, viewport.height - size.height - gutter);
  return {
    left: Math.round(Math.min(Math.max(gutter, left), maxLeft)),
    top: Math.round(Math.min(Math.max(gutter, top), maxTop)),
  };
}

export function computeTriggerPosition(
  tailRect: RectLike,
  viewport: ViewportSize,
  triggerSize = { width: 32, height: 32 },
): { left: number; top: number } {
  const gap = 6;
  const preferredLeft = tailRect.right + 4;
  const fitsBelow = tailRect.bottom + gap + triggerSize.height <= viewport.height - VIEWPORT_GUTTER;
  const preferredTop = fitsBelow
    ? tailRect.bottom + gap
    : tailRect.top - gap - triggerSize.height;
  return clampFloatingPosition(preferredLeft, preferredTop, triggerSize, viewport);
}

export function computeContextMenuPosition(
  point: PointLike,
  menuSize: { width: number; height: number },
  viewport: ViewportSize,
): { left: number; top: number; submenuSide: 'left' | 'right' } {
  const overflowRight = point.x + menuSize.width > viewport.width - VIEWPORT_GUTTER;
  const overflowBottom = point.y + menuSize.height > viewport.height - VIEWPORT_GUTTER;
  const rawLeft = overflowRight ? point.x - menuSize.width : point.x;
  const rawTop = overflowBottom ? point.y - menuSize.height : point.y;
  const clamped = clampFloatingPosition(rawLeft, rawTop, menuSize, viewport);
  const roomOnRight = viewport.width - (clamped.left + menuSize.width + VIEWPORT_GUTTER);
  const submenuSide = roomOnRight >= 176 ? 'right' : 'left';
  return { ...clamped, submenuSide };
}

function makeRect(left: number, top: number, width: number, height: number): RectLike {
  return { left, top, right: left + width, bottom: top + height, width, height };
}

function rectOverlapArea(a: RectLike, b: RectLike): number {
  const xOverlap = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
  const yOverlap = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  return xOverlap * yOverlap;
}

/**
 * Places the translation popover cleanly beside the selection (right first, then
 * left) so source Markdown stays uncovered for side-by-side comparison. Falls back
 * to below/above or minimum-overlap edge placement for wide/tall selections.
 */
export function computeTranslateCardPosition(
  anchorRect: RectLike,
  cardSize: { width: number; height: number },
  viewport: ViewportSize,
): { left: number; top: number } {
  const gap = 12;
  const effectiveWidth = Math.min(
    cardSize.width,
    Math.max(160, viewport.width - VIEWPORT_GUTTER * 2),
  );
  const effectiveHeight = Math.min(
    cardSize.height,
    Math.max(140, viewport.height - VIEWPORT_GUTTER * 2),
  );
  const clampedSize = { width: effectiveWidth, height: effectiveHeight };

  const rightSpace = viewport.width - anchorRect.right - gap - VIEWPORT_GUTTER;
  if (rightSpace >= effectiveWidth) {
    return clampFloatingPosition(anchorRect.right + gap, anchorRect.top, clampedSize, viewport);
  }

  const leftSpace = anchorRect.left - gap - VIEWPORT_GUTTER;
  if (leftSpace >= effectiveWidth) {
    return clampFloatingPosition(
      anchorRect.left - gap - effectiveWidth,
      anchorRect.top,
      clampedSize,
      viewport,
    );
  }

  // Wide selection across center: align slightly toward the selection's right side
  // and pick the candidate (below, above, flush-right, flush-left) with zero or least overlap.
  const leanedRightLeft = clampFloatingPosition(
    anchorRect.right - Math.round(effectiveWidth * 0.75),
    0,
    clampedSize,
    viewport,
  ).left;

  const candidates = [
    clampFloatingPosition(leanedRightLeft, anchorRect.bottom + gap, clampedSize, viewport),
    clampFloatingPosition(
      leanedRightLeft,
      anchorRect.top - gap - effectiveHeight,
      clampedSize,
      viewport,
    ),
    clampFloatingPosition(
      viewport.width - effectiveWidth - VIEWPORT_GUTTER,
      anchorRect.top,
      clampedSize,
      viewport,
    ),
    clampFloatingPosition(VIEWPORT_GUTTER, anchorRect.top, clampedSize, viewport),
  ];

  let best = candidates[0]!;
  let bestOverlap = Infinity;
  for (const candidate of candidates) {
    const overlap = rectOverlapArea(
      makeRect(candidate.left, candidate.top, effectiveWidth, effectiveHeight),
      anchorRect,
    );
    if (overlap === 0) return candidate;
    if (overlap < bestOverlap) {
      bestOverlap = overlap;
      best = candidate;
    }
  }
  return best;
}
