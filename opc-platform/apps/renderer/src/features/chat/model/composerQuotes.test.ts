import { describe, expect, it } from 'vitest';
import {
  MAX_COMPOSER_QUOTE_CHARS,
  clipQuoteText,
  composeMessageWithQuote,
  createComposerQuote,
  extractLeadingQuote,
  formatQuoteAsMarkdown,
  replaceComposerQuote,
} from './composerQuotes';

describe('composerQuotes helpers', () => {
  it('normalizes, clips unicode safely, and keeps only one active quote by replacing', () => {
    const emojiOverLimit = '🚀'.repeat(MAX_COMPOSER_QUOTE_CHARS + 10);
    const clipped = clipQuoteText(emojiOverLimit);
    expect(Array.from(clipped)).toHaveLength(MAX_COMPOSER_QUOTE_CHARS + 1);
    expect(clipped.endsWith('…')).toBe(true);

    const first = createComposerQuote('  First snippet \r\n\r\n\r\nnext line  ', '助理');
    expect(first).not.toBeNull();
    expect(first?.text).toBe('First snippet\n\nnext line');
    expect(first?.sourceLabel).toBe('助理');

    // Blank input creates null and leaves the active quote unchanged when replacing.
    expect(createComposerQuote('   \n\t  ')).toBeNull();
    expect(replaceComposerQuote(first, '   \n\t  ')).toBe(first);

    // Same text keeps the same id and updates sourceLabel only when provided.
    const sameRef = replaceComposerQuote(first, 'First snippet\n\nnext line', '助理');
    expect(sameRef).toBe(first);
    const updatedSource = replaceComposerQuote(first, 'First snippet\n\nnext line', '林工');
    expect(updatedSource?.id).toBe(first?.id);
    expect(updatedSource?.sourceLabel).toBe('林工');

    // Quoting a new passage replaces the previous quote rather than accumulating multiple.
    const replaced = replaceComposerQuote(updatedSource, 'Second snippet', '助理');
    expect(replaced?.id).not.toBe(first?.id);
    expect(replaced?.text).toBe('Second snippet');
    expect(replaced?.sourceLabel).toBe('助理');
  });

  it('formats a single multi-paragraph quote into Markdown and preserves indentation on round-trip', () => {
    const raw = 'Para 1\n\nconst value = 42;\n  return value;';
    const quote = createComposerQuote(raw);

    expect(formatQuoteAsMarkdown(raw)).toBe('> Para 1\n>\n> const value = 42;\n>   return value;');

    const composed = composeMessageWithQuote(quote, '请解释一下这段代码');
    expect(composed).toBe('> Para 1\n>\n> const value = 42;\n>   return value;\n\n请解释一下这段代码');

    const parsed = extractLeadingQuote(composed);
    expect(parsed.quote).toBe(raw);
    expect(parsed.body).toBe('请解释一下这段代码');
  });

  it('handles quote-only, nested blockquote, plain text, empty quote, and multiple leading blocks', () => {
    const quoteOnly = composeMessageWithQuote(createComposerQuote('> nested quote line'), '   ');
    expect(quoteOnly).toBe('> > nested quote line');
    expect(extractLeadingQuote(quoteOnly)).toEqual({
      quote: '> nested quote line',
      body: '',
    });

    expect(composeMessageWithQuote(null, '  普通消息内容  ')).toBe('普通消息内容');
    expect(extractLeadingQuote('普通消息内容')).toEqual({
      quote: null,
      body: '普通消息内容',
    });

    expect(extractLeadingQuote('>   \n>')).toEqual({
      quote: null,
      body: '>   \n>',
    });

    // Only the first leading blockquote is parsed as the single quote; remaining text is preserved.
    expect(extractLeadingQuote('> First\n\n> Second\n\nQuestion')).toEqual({
      quote: 'First',
      body: '> Second\n\nQuestion',
    });
  });
});
