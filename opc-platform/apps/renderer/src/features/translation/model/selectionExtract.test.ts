import { describe, expect, it } from 'vitest';
import { TRANSLATE_MAX_CHARS } from '@opc/shared/domain';
import {
  analyzeSelectionText,
  cleanSelectionFragmentText,
  computeContextMenuPosition,
  computeTranslateCardPosition,
  computeTriggerPosition,
  detectSourceLanguageHint,
  extractCleanSelection,
  suggestedQuickSwapTarget,
  type FragmentNodeLike,
} from './selectionExtract';

function textNode(value: string): FragmentNodeLike {
  return { nodeType: 3, nodeValue: value };
}

function elNode(
  tagName: string,
  children: FragmentNodeLike[] = [],
  attrs: Record<string, string> = {},
): FragmentNodeLike {
  return {
    nodeType: 1,
    tagName,
    childNodes: children,
    getAttribute: (name) => attrs[name] ?? null,
  };
}

describe('selectionExtract helpers', () => {
  it('strips code block chrome, table toolbars, sr-only, and KaTeX mathml while preserving blocks', () => {
    const fragment: FragmentNodeLike = {
      nodeType: 11,
      childNodes: [
        elNode('p', [textNode('First paragraph.')]),
        elNode('div', [
          elNode('div', [textNode('typescript'), elNode('button', [textNode('Copy code')])], {
            'data-search-ignore': 'true',
          }),
          elNode('pre', [textNode('const x = 1;')]),
        ]),
        elNode('span', [textNode('x^2')], { class: 'katex-mathml' }),
        elNode('span', [textNode('x²')], { class: 'katex-html' }),
        elNode('span', [textNode('Copied announcement')], { class: 'sr-only' }),
      ],
    };

    const cleaned = cleanSelectionFragmentText(fragment);
    expect(cleaned).toBe('First paragraph.\nconst x = 1;\nx²');
    expect(cleaned).not.toContain('typescript');
    expect(cleaned).not.toContain('Copy code');
    expect(cleaned).not.toContain('x^2');
    expect(cleaned).not.toContain('Copied announcement');
  });

  it('keeps table cell delimiters tidy across rows', () => {
    const fragment: FragmentNodeLike = {
      nodeType: 11,
      childNodes: [
        elNode('table', [
          elNode('tr', [elNode('th', [textNode('Key')]), elNode('th', [textNode('Value')])]),
          elNode('tr', [elNode('td', [textNode('timeout')]), elNode('td', [textNode('30s')])]),
        ]),
      ],
    };

    expect(cleanSelectionFragmentText(fragment)).toBe('Key\tValue\ntimeout\t30s');
  });

  it('counts Unicode code points accurately and flags selections over limit', () => {
    const emojiText = '😀'.repeat(TRANSLATE_MAX_CHARS + 5);
    expect(emojiText.length).toBeGreaterThan(TRANSLATE_MAX_CHARS * 2);

    const analysis = analyzeSelectionText(emojiText);
    expect(analysis.charCount).toBe(TRANSLATE_MAX_CHARS + 5);
    expect(analysis.overLimit).toBe(true);
    expect(Array.from(analysis.truncatedText)).toHaveLength(TRANSLATE_MAX_CHARS);
  });

  it('detects common source script hints and suggests natural quick swap targets', () => {
    expect(detectSourceLanguageHint('这是用于测试的中文段落')).toBe('zh');
    expect(detectSourceLanguageHint('Hello world from markdown selection')).toBe('en');
    expect(detectSourceLanguageHint('こんにちは、世界')).toBe('ja');
    expect(detectSourceLanguageHint('안녕하세요 세계')).toBe('ko');

    expect(suggestedQuickSwapTarget('zh', 'zh-CN')).toBe('en');
    expect(suggestedQuickSwapTarget('en', 'en')).toBe('zh-CN');
    expect(suggestedQuickSwapTarget('en', 'zh-CN')).toBeNull();
  });

  it('clamps trigger, context menu, and card positions within viewport bounds', () => {
    const viewport = { width: 1000, height: 700 };

    const triggerNearBottom = computeTriggerPosition(
      { left: 970, top: 675, right: 995, bottom: 695, width: 25, height: 20 },
      viewport,
    );
    expect(triggerNearBottom.left).toBeLessThanOrEqual(viewport.width - 32 - 8);
    expect(triggerNearBottom.top).toBeLessThan(675);

    const menuOpenRight = computeContextMenuPosition(
      { x: 100, y: 120 },
      { width: 220, height: 180 },
      viewport,
    );
    expect(menuOpenRight.submenuSide).toBe('right');

    const menuNearRight = computeContextMenuPosition(
      { x: 950, y: 650 },
      { width: 220, height: 180 },
      viewport,
    );
    expect(menuNearRight.submenuSide).toBe('left');
    expect(menuNearRight.left).toBeLessThanOrEqual(950);
    expect(menuNearRight.top).toBeLessThanOrEqual(viewport.height - 180 - 8);

    const menuFlushRight = computeContextMenuPosition(
      { x: 880, y: 120 },
      { width: 220, height: 180 },
      { width: 900, height: 700 },
    );
    expect(menuFlushRight.submenuSide).toBe('left');

    // Short selection in left/center places card cleanly to the right with zero overlap.
    const cardToRight = computeTranslateCardPosition(
      { left: 120, top: 200, right: 320, bottom: 230, width: 200, height: 30 },
      { width: 348, height: 272 },
      viewport,
    );
    expect(cardToRight.left).toBe(332);
    expect(cardToRight.top).toBe(200);

    // Selection near the right edge places card cleanly to the left with zero overlap.
    const cardToLeft = computeTranslateCardPosition(
      { left: 720, top: 200, right: 940, bottom: 230, width: 220, height: 30 },
      { width: 348, height: 272 },
      viewport,
    );
    expect(cardToLeft.left).toBe(720 - 12 - 348);
    expect(cardToLeft.top).toBe(200);

    // Wide selection near bottom falls back above with zero overlap.
    const cardAboveWide = computeTranslateCardPosition(
      { left: 160, top: 560, right: 860, bottom: 590, width: 700, height: 30 },
      { width: 348, height: 272 },
      viewport,
    );
    expect(cardAboveWide.top).toBe(560 - 12 - 272);

    // Full-height wide selection picks whichever horizontal edge yields less overlap.
    const cardMinOverlapRight = computeTranslateCardPosition(
      { left: 160, top: 40, right: 780, bottom: 660, width: 620, height: 620 },
      { width: 348, height: 272 },
      viewport,
    );
    expect(cardMinOverlapRight.left).toBe(viewport.width - 348 - 8);

    const cardMinOverlapLeft = computeTranslateCardPosition(
      { left: 220, top: 40, right: 840, bottom: 660, width: 620, height: 620 },
      { width: 348, height: 272 },
      viewport,
    );
    expect(cardMinOverlapLeft.left).toBe(8);
  });

  it('preserves text inside buttons marked data-allow-selection-actions while stripping regular buttons', () => {
    const fragment: FragmentNodeLike = {
      nodeType: 11,
      childNodes: [
        textNode('请看 '),
        elNode('button', [elNode('span', [textNode('Composer.tsx')])], {
          'data-allow-selection-actions': 'true',
        }),
        textNode(' 文件'),
        elNode('button', [textNode('复制')]),
      ],
    };

    expect(cleanSelectionFragmentText(fragment)).toBe('请看 Composer.tsx 文件');
  });

  it('extracts double/triple-click selections whose endContainer spills to offset 0 outside the message or into ignored controls', () => {
    interface MockEl {
      nodeType: 1;
      tagName: string;
      attrs: Record<string, string>;
      parentElement: MockEl | null;
      ownerDocument?: { createTreeWalker: (root: MockNode) => { currentNode: MockNode; nextNode: () => MockNode | null } };
      childNodes: MockNode[];
      getAttribute: (name: string) => string | null;
      matches: (selector: string) => boolean;
      closest: (selector: string) => MockEl | null;
    }
    interface MockText {
      nodeType: 3;
      nodeValue: string;
      parentElement: MockEl | null;
    }
    type MockNode = MockEl | MockText;

    const matchesSingle = (el: MockEl, sel: string): boolean => {
      const s = sel.trim();
      if (s === '[data-translatable="true"]') return el.attrs['data-translatable'] === 'true';
      if (s === '[data-quotable="true"]') return el.attrs['data-quotable'] === 'true';
      if (s === '[data-search-ignore="true"]') return el.attrs['data-search-ignore'] === 'true';
      if (s === '.sr-only') return (el.attrs.class ?? '').split(/\s+/).includes('sr-only');
      if (s === 'button:not([data-allow-selection-actions="true"])') {
        return el.tagName === 'BUTTON' && el.attrs['data-allow-selection-actions'] !== 'true';
      }
      return false;
    };

    const makeEl = (tagName: string, attrs: Record<string, string>, children: MockNode[] = []): MockEl => {
      const el: MockEl = {
        nodeType: 1,
        tagName: tagName.toUpperCase(),
        attrs,
        parentElement: null,
        childNodes: children,
        getAttribute: (name) => attrs[name] ?? null,
        matches: (selector) => selector.split(',').some((part) => matchesSingle(el, part)),
        closest: (selector) => {
          let cur: MockEl | null = el;
          while (cur) {
            if (cur.matches(selector)) return cur;
            cur = cur.parentElement;
          }
          return null;
        },
      };
      for (const child of children) child.parentElement = el;
      return el;
    };
    const makeText = (value: string): MockText => ({
      nodeType: 3,
      nodeValue: value,
      parentElement: null,
    });

    const flatten = (node: MockNode, out: MockNode[] = []): MockNode[] => {
      out.push(node);
      if (node.nodeType === 1) {
        for (const child of node.childNodes) flatten(child, out);
      }
      return out;
    };

    const timestampText = makeText('14:05');
    const bodyText = makeText('你好世界');
    const codeHeaderText = makeText('typescript');
    const footerCopyText = makeText('复制');

    const timestamp = makeEl('span', {}, [timestampText]);
    const body = makeEl(
      'div',
      { 'data-translatable': 'true', 'data-quotable': 'true', 'data-quote-source': '小助' },
      [makeEl('p', {}, [bodyText]), makeEl('div', { 'data-search-ignore': 'true' }, [codeHeaderText])],
    );
    const footer = makeEl('div', {}, [makeEl('button', {}, [footerCopyText])]);
    const row = makeEl('div', {}, [timestamp, body, footer]);

    const allNodes = flatten(row);
    const orderOf = (node: MockNode) => allNodes.indexOf(node);
    const mockDoc = {
      createTreeWalker: () => {
        let current: MockNode = row;
        return {
          get currentNode() {
            return current;
          },
          set currentNode(next: MockNode) {
            current = next;
          },
          nextNode() {
            const idx = orderOf(current);
            for (let i = idx + 1; i < allNodes.length; i += 1) {
              if (allNodes[i]!.nodeType === 3) {
                current = allNodes[i]!;
                return current;
              }
            }
            return null;
          },
        };
      },
    };
    row.ownerDocument = mockDoc;
    body.ownerDocument = mockDoc;

    const makeSelection = (params: {
      common: MockNode;
      start: MockNode;
      startOffset: number;
      end: MockNode;
      endOffset: number;
      selectedText: string;
      compare?: (node: MockNode, offset: number) => number;
    }): Selection => {
      const range = {
        collapsed: false,
        commonAncestorContainer: params.common,
        startContainer: params.start,
        startOffset: params.startOffset,
        endContainer: params.end,
        endOffset: params.endOffset,
        comparePoint: params.compare ?? (() => 0),
        cloneContents: () => ({ nodeType: 11, childNodes: [textNode(params.selectedText)] }),
        getBoundingClientRect: () => ({ left: 100, top: 200, right: 200, bottom: 224, width: 100, height: 24 }),
        getClientRects: () => [
          { left: 100, top: 200, right: 200, bottom: 224, width: 100, height: 24 },
          // Trailing collapsed caret rect produced by Chromium on triple-click.
          { left: 0, top: 230, right: 0, bottom: 250, width: 0, height: 20 },
        ],
      };
      return {
        isCollapsed: false,
        rangeCount: 1,
        getRangeAt: () => range,
        toString: () => params.selectedText,
      } as unknown as Selection;
    };

    // 1. Triple-click / double-click endContainer lands on footer button text at offset 0.
    const spilledToFooter = extractCleanSelection(
      makeSelection({
        common: row,
        start: bodyText,
        startOffset: 0,
        end: footerCopyText,
        endOffset: 0,
        selectedText: '你好世界',
      }),
    );
    expect(spilledToFooter?.text).toBe('你好世界');
    expect(spilledToFooter?.quotable).toBe(true);
    expect(spilledToFooter?.quoteSource).toBe('小助');
    // Anchors to the last visible rect rather than the trailing zero-width caret rect.
    expect(spilledToFooter?.tailRect.right).toBe(200);

    // 2. EndContainer is an ancestor wrapper Element ending right after `body` (before `footer`).
    const wrappedElementEnd = extractCleanSelection(
      makeSelection({
        common: row,
        start: bodyText,
        startOffset: 0,
        end: row,
        endOffset: 2,
        selectedText: '你好世界',
        compare: (node) => (node === footerCopyText ? 1 : 0),
      }),
    );
    expect(wrappedElementEnd?.text).toBe('你好世界');
    expect(wrappedElementEnd?.quotable).toBe(true);

    // 3. EndContainer spills into a code block header `[data-search-ignore="true"]`.
    const spilledToCodeHeader = extractCleanSelection(
      makeSelection({
        common: body,
        start: bodyText,
        startOffset: 2,
        end: codeHeaderText,
        endOffset: 0,
        selectedText: '世界',
      }),
    );
    expect(spilledToCodeHeader?.text).toBe('世界');
    expect(spilledToCodeHeader?.quotable).toBe(true);

    // 4. Genuine selection starting on visible timestamp text outside `[data-translatable]` is rejected.
    const outsideSelection = extractCleanSelection(
      makeSelection({
        common: row,
        start: timestampText,
        startOffset: 0,
        end: bodyText,
        endOffset: 2,
        selectedText: '14:05 你好',
      }),
    );
    expect(outsideSelection).toBeNull();
  });
});
