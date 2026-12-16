const INTERACTIVE_PROMPT_PATTERN =
  /回复序号|选项文本|回复「是」或「否」|直接回复这条消息|点击「允许」|允许或拒绝/;
const FENCED_CODE_PATTERN = /(?:^|\n)[ \t]{0,3}(?:`{3,}|~{3,})/;
const HEADING_PATTERN = /(?:^|\n)[ \t]{0,3}#{1,6}[ \t]+\S/;
const TABLE_SEPARATOR_PATTERN = /^\s*\|?\s*:?-{1,}:?\s*(?:\|\s*:?-{1,}:?\s*)+\|?\s*$/;

const LONG_TEXT_MIN_CHARS = 400;
const LONG_TEXT_MIN_LINES = 4;

function containsMarkdownTable(text: string): boolean {
  const lines = text.split(/\r?\n/);
  for (let index = 0; index < lines.length - 1; index += 1) {
    const header = lines[index] ?? '';
    const separator = lines[index + 1] ?? '';
    if (header.includes('|') && TABLE_SEPARATOR_PATTERN.test(separator)) {
      return true;
    }
  }
  return false;
}

export function shouldRenderMarkdownToImage(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (INTERACTIVE_PROMPT_PATTERN.test(trimmed)) return false;
  if (FENCED_CODE_PATTERN.test(trimmed)) return true;
  if (HEADING_PATTERN.test(trimmed)) return true;
  if (containsMarkdownTable(trimmed)) return true;
  if (Array.from(trimmed).length >= LONG_TEXT_MIN_CHARS) {
    const lines = trimmed.split(/\r?\n/);
    if (lines.length >= LONG_TEXT_MIN_LINES) return true;
  }
  return false;
}
