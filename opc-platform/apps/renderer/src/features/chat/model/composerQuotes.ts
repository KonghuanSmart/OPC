export interface ComposerQuoteItem {
  id: string;
  text: string;
  /** Optional display label for the quoted source (e.g. assistant or user name). */
  sourceLabel?: string;
}

export const MAX_COMPOSER_QUOTE_CHARS = 1200;

let nextQuoteSeq = 1;

function createQuoteId(): string {
  nextQuoteSeq += 1;
  return `quote-${Date.now().toString(36)}-${nextQuoteSeq.toString(36)}`;
}

export function normalizeQuoteText(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function clipQuoteText(text: string, maxChars = MAX_COMPOSER_QUOTE_CHARS): string {
  const chars = Array.from(text);
  if (chars.length <= maxChars) return text;
  return `${chars.slice(0, maxChars).join('').trimEnd()}…`;
}

/** Creates a normalized single quote item, or `null` when the input is blank. */
export function createComposerQuote(
  rawText: string,
  sourceLabel?: string,
): ComposerQuoteItem | null {
  const normalized = normalizeQuoteText(rawText);
  if (!normalized) return null;
  const cleanSource = sourceLabel?.trim() || undefined;
  return {
    id: createQuoteId(),
    text: clipQuoteText(normalized),
    ...(cleanSource ? { sourceLabel: cleanSource } : {}),
  };
}

/**
 * Replaces the composer's single active quote with a new excerpt.
 * Blank input leaves the current quote untouched; identical text preserves the item id.
 */
export function replaceComposerQuote(
  current: ComposerQuoteItem | null,
  rawText: string,
  sourceLabel?: string,
): ComposerQuoteItem | null {
  const normalized = normalizeQuoteText(rawText);
  if (!normalized) return current;

  const clipped = clipQuoteText(normalized);
  const cleanSource = sourceLabel?.trim() || undefined;
  if (current && current.text === clipped) {
    if (!cleanSource || current.sourceLabel === cleanSource) return current;
    return { ...current, sourceLabel: cleanSource };
  }

  return {
    id: createQuoteId(),
    text: clipped,
    ...(cleanSource ? { sourceLabel: cleanSource } : {}),
  };
}

/** Formats a single quote excerpt as standard Markdown blockquote lines. */
export function formatQuoteAsMarkdown(text: string): string {
  const normalized = normalizeQuoteText(text);
  if (!normalized) return '';
  return normalized
    .split('\n')
    .map((line) => (line.length > 0 ? `> ${line}` : '>'))
    .join('\n');
}

/** Composes the optional attached quote and the user's question into one outbound message. */
export function composeMessageWithQuote(
  quote: ComposerQuoteItem | null,
  bodyText: string,
): string {
  const formattedQuote = quote ? formatQuoteAsMarkdown(quote.text) : '';
  const trimmedBody = bodyText.trim();
  if (!formattedQuote) return trimmedBody;
  if (!trimmedBody) return formattedQuote;
  return `${formattedQuote}\n\n${trimmedBody}`;
}

export interface ParsedQuotedMessage {
  quote: string | null;
  body: string;
}

/**
 * Splits a single leading Markdown blockquote block (`> ...`) from the trailing
 * message body so user bubbles and recalled composer history can render it as a
 * distinct card without losing any subsequent text.
 */
export function extractLeadingQuote(rawText: string): ParsedQuotedMessage {
  if (!rawText.startsWith('>')) {
    return { quote: null, body: rawText };
  }

  const lines = rawText.replace(/\r\n?/g, '\n').split('\n');
  const blockLines: string[] = [];
  let index = 0;

  while (index < lines.length && lines[index]?.startsWith('>')) {
    blockLines.push(lines[index]!.replace(/^> ?/, ''));
    index += 1;
  }

  const quote = blockLines.join('\n').trim();
  if (!quote) {
    return { quote: null, body: rawText };
  }

  while (index < lines.length && lines[index]?.trim() === '') {
    index += 1;
  }

  const body = lines.slice(index).join('\n').trimStart();
  return { quote, body };
}
