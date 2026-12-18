import { renderToStaticMarkup } from 'react-dom/server';
import { I18nextProvider } from 'react-i18next';
import { describe, expect, it, vi } from 'vitest';
import i18n from '@/shared/i18n';
import type { ComposerQuoteItem } from '../model/composerQuotes';
import { ComposerQuoteTray } from './Composer';

function renderTray(
  quote: ComposerQuoteItem | null,
  locale: 'zh-CN' | 'en-US' = 'zh-CN',
): string {
  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n.cloneInstance({ lng: locale })}>
      <ComposerQuoteTray quote={quote} onRemove={vi.fn()} />
    </I18nextProvider>,
  );
}

describe('ComposerQuoteTray UI', () => {
  it('renders nothing when there is no active quote', () => {
    expect(renderTray(null)).toBe('');
  });

  it('renders a single 3-line-clamped quote card with source label and remove control', () => {
    const html = renderTray({
      id: 'q-1',
      text: '这是一段被划选的 Markdown 内容',
      sourceLabel: '小助',
    });

    expect(html).toContain('data-testid="composer-quote-tray"');
    expect(html).toContain('data-testid="composer-quote-card"');
    expect(html).toContain('data-testid="composer-quote-text"');
    expect(html).toContain('buddy-quote-clamp');
    expect(html).toContain('data-testid="composer-quote-remove"');
    expect(html).toContain('引用自 小助');
    expect(html).toContain('这是一段被划选的 Markdown 内容');
    expect(html).not.toContain('data-testid="composer-quote-clear-all"');
    expect(html).not.toContain('aria-expanded');
  });

  it('renders long multi-line quotes in a non-button clamped paragraph with hover title', () => {
    const longText = 'Line 1\nLine 2\nLine 3\nLine 4\nLine 5';
    const html = renderTray({ id: 'q-2', text: longText, sourceLabel: 'Assistant' }, 'en-US');

    expect(html).toContain('<p data-testid="composer-quote-text"');
    expect(html).toContain('buddy-quote-clamp');
    expect(html).toContain('title="Line 1\nLine 2\nLine 3\nLine 4\nLine 5"');
    expect(html).toContain('Quoted from Assistant');
    expect(html).not.toContain('aria-expanded');
    expect(html).not.toContain('Clear all');
  });
});
