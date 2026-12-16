const FENCE_RE = /^\s{0,3}(`{3,}|~{3,})\s*([^\s`]*)\s*$/;
const HEADING_RE = /^\s{0,3}(#{1,6})\s+(.*)$/;
const HR_RE = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/;
const QUOTE_RE = /^\s{0,3}>\s?(.*)$/;
const UNORDERED_LIST_RE = /^(\s*)([-*+])\s+(.*)$/;
const ORDERED_LIST_RE = /^(\s*)(\d{1,9})[.)]\s+(.*)$/;
const TABLE_SEPARATOR_RE = /^\s*\|?\s*:?-{1,}:?\s*(?:\|\s*:?-{1,}:?\s*)+\|?\s*$/;

export const MARKDOWN_IMAGE_LOGICAL_WIDTH = 560;
export const MARKDOWN_IMAGE_SCALE = 2;
export const MARKDOWN_IMAGE_PIXEL_WIDTH = MARKDOWN_IMAGE_LOGICAL_WIDTH * MARKDOWN_IMAGE_SCALE;

function px(value: number): string {
  return `${value * MARKDOWN_IMAGE_SCALE}px`;
}

const PAGE_STYLE = `
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: #ffffff; overflow: hidden; }
html::-webkit-scrollbar, body::-webkit-scrollbar, #root::-webkit-scrollbar { display: none; }
body {
  width: ${px(MARKDOWN_IMAGE_LOGICAL_WIDTH)};
  color: #1f2328;
  font-family: "Microsoft YaHei", "Microsoft YaHei UI", "Noto Sans SC", "PingFang SC", "Segoe UI", sans-serif;
  font-size: ${px(20)};
  line-height: 1.6;
  -webkit-font-smoothing: antialiased;
}
#root {
  width: ${px(MARKDOWN_IMAGE_LOGICAL_WIDTH)};
  padding: ${px(20)};
  background: #ffffff;
  overflow-wrap: anywhere;
  word-break: break-word;
}
#root > :first-child { margin-top: 0; }
#root > :last-child { margin-bottom: 0; }
h1, h2, h3, h4, h5, h6 { margin: ${px(20)} 0 ${px(12)}; font-weight: 700; line-height: 1.35; }
h1 { font-size: ${px(30)}; padding-bottom: ${px(8)}; border-bottom: ${px(1)} solid #d8dee4; }
h2 { font-size: ${px(26)}; padding-bottom: ${px(6)}; border-bottom: ${px(1)} solid #d8dee4; }
h3 { font-size: ${px(23)}; }
h4 { font-size: ${px(21)}; }
h5, h6 { font-size: ${px(20)}; color: #57606a; }
p { margin: ${px(12)} 0; }
ul, ol { margin: ${px(12)} 0; padding-left: ${px(30)}; }
li { margin: ${px(5)} 0; }
li > ul, li > ol { margin: ${px(5)} 0; }
blockquote {
  margin: ${px(12)} 0;
  padding: ${px(12)} ${px(16)};
  border-left: ${px(5)} solid #0969da;
  border-radius: ${px(10)};
  background: #f6f8fa;
  color: #1f2328;
}
blockquote > :first-child { margin-top: 0; }
blockquote > :last-child { margin-bottom: 0; }
code {
  font-family: Consolas, "Cascadia Mono", "SFMono-Regular", Menlo, "Microsoft YaHei", monospace;
  font-size: ${px(18)};
  background: #eff1f3;
  padding: ${px(2)} ${px(6)};
  border-radius: ${px(5)};
}
pre.code-block {
  margin: ${px(14)} 0;
  padding: ${px(14)} ${px(16)};
  background: #f6f8fa;
  border: ${px(1)} solid #d0d7de;
  border-radius: ${px(10)};
  overflow: hidden;
  white-space: pre-wrap;
}
pre.code-block .code-lang {
  margin-bottom: ${px(8)};
  font-family: Consolas, "Cascadia Mono", monospace;
  font-size: ${px(14)};
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: #6e7781;
}
pre.code-block code {
  display: block;
  background: transparent;
  padding: 0;
  border-radius: 0;
  font-size: ${px(18)};
  line-height: 1.55;
  white-space: pre-wrap;
  word-break: break-word;
  overflow-wrap: anywhere;
}
table {
  width: 100%;
  margin: ${px(14)} 0;
  border-collapse: collapse;
  table-layout: fixed;
  font-size: ${px(18)};
  line-height: 1.5;
}
th, td {
  padding: ${px(8)} ${px(10)};
  border: ${px(1)} solid #d0d7de;
  vertical-align: top;
  word-break: break-all;
  overflow-wrap: anywhere;
}
th { background: #f3f5f7; font-weight: 600; }
tbody tr:nth-child(even) td { background: #fafbfc; }
hr { margin: ${px(20)} 0; border: 0; border-top: ${px(1)} solid #d8dee4; }
strong { font-weight: 700; }
del { color: #6e7781; }
.link { color: #0969da; }
.url { color: #6e7781; font-size: ${px(17)}; word-break: break-all; }
.inline-image { color: #57606a; }
`;

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderInlineText(raw: string): string {
  let out = escapeHtml(raw);

  out = out.replace(
    /!\[([^\]]*)\]\(([^)\s]+)(?:\s+&quot;[^&]*&quot;)?\)/g,
    (_match, alt: string) => {
      const label = alt.trim() ? alt.trim() : '图片';
      return `<span class="inline-image">[图片: ${label}]</span>`;
    },
  );

  out = out.replace(
    /\[([^\]]+)\]\(([^)\s]+)(?:\s+&quot;[^&]*&quot;)?\)/g,
    (_match, label: string, url: string) => {
      const target = url.trim();
      if (!target) return label;
      if (label.trim() === target) return `<span class="link">${target}</span>`;
      return `<span class="link">${label}</span><span class="url"> (${target})</span>`;
    },
  );

  out = out.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/__([^_\n]+)__/g, '<strong>$1</strong>');
  out = out.replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
  out = out.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');
  out = out.replace(/(^|[^_\w])_([^_\n]+)_(?!\w)/g, '$1<em>$2</em>');

  return out.replace(/\n/g, '<br>');
}

function renderInline(raw: string): string {
  const segments = raw.split(/(`+[^`\n]+`+)/g);
  return segments
    .map((segment) => {
      const codeMatch = /^(`+)([^`\n]+)\1$/.exec(segment);
      if (codeMatch) {
        return `<code>${escapeHtml(codeMatch[2] ?? '')}</code>`;
      }
      return renderInlineText(segment);
    })
    .join('');
}

interface ListLine {
  indent: number;
  ordered: boolean;
  text: string;
}

function expandIndent(raw: string): number {
  let width = 0;
  for (const ch of raw) {
    width += ch === '\t' ? 2 : 1;
  }
  return width;
}

function matchListItem(line: string): ListLine | null {
  const unordered = UNORDERED_LIST_RE.exec(line);
  if (unordered) {
    return {
      indent: expandIndent(unordered[1] ?? ''),
      ordered: false,
      text: unordered[3] ?? '',
    };
  }
  const ordered = ORDERED_LIST_RE.exec(line);
  if (ordered) {
    return {
      indent: expandIndent(ordered[1] ?? ''),
      ordered: true,
      text: ordered[3] ?? '',
    };
  }
  return null;
}

function collectListItems(lines: string[], start: number): { items: ListLine[]; next: number } {
  const items: ListLine[] = [];
  let index = start;
  while (index < lines.length) {
    const line = lines[index] ?? '';
    const item = matchListItem(line);
    if (item) {
      items.push(item);
      index += 1;
      continue;
    }
    if (line.trim() === '') {
      const nextLine = lines[index + 1];
      if (nextLine === undefined) break;
      if (matchListItem(nextLine) || /^\s{2,}\S/.test(nextLine)) {
        index += 1;
        continue;
      }
      break;
    }
    const previous = items[items.length - 1];
    if (previous && /^\s{2,}\S/.test(line)) {
      previous.text += `\n${line.trim()}`;
      index += 1;
      continue;
    }
    break;
  }
  return { items, next: index };
}

function renderListItems(
  items: ListLine[],
  start: number,
  baseIndent: number,
): { html: string; next: number } {
  const parts: string[] = [];
  let index = start;
  while (index < items.length) {
    const first = items[index];
    if (!first || first.indent < baseIndent) break;
    const levelIndent = first.indent;
    const ordered = first.ordered;
    const tag = ordered ? 'ol' : 'ul';
    let html = `<${tag}>`;
    while (index < items.length) {
      const item = items[index];
      if (!item || item.indent !== levelIndent || item.ordered !== ordered) break;
      let content = renderInline(item.text);
      index += 1;
      const child = items[index];
      if (child && child.indent > levelIndent) {
        const nested = renderListItems(items, index, child.indent);
        content += nested.html;
        index = nested.next;
      }
      html += `<li>${content}</li>`;
    }
    html += `</${tag}>`;
    parts.push(html);
  }
  return { html: parts.join(''), next: index };
}

function isTableStart(lines: string[], index: number): boolean {
  const header = lines[index];
  const separator = lines[index + 1];
  if (header === undefined || separator === undefined) return false;
  return header.includes('|') && TABLE_SEPARATOR_RE.test(separator);
}

function splitTableRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|')) trimmed = trimmed.slice(0, -1);
  const cells: string[] = [];
  let current = '';
  for (let index = 0; index < trimmed.length; index += 1) {
    const ch = trimmed[index] ?? '';
    if (ch === '\\' && trimmed[index + 1] === '|') {
      current += '|';
      index += 1;
      continue;
    }
    if (ch === '|') {
      cells.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  cells.push(current.trim());
  return cells;
}

function parseAlignment(cell: string): string {
  const trimmed = cell.trim();
  const left = trimmed.startsWith(':');
  const right = trimmed.endsWith(':');
  if (left && right) return 'center';
  if (right) return 'right';
  if (left) return 'left';
  return '';
}

function renderTable(lines: string[], start: number): { html: string; next: number } {
  const headerCells = splitTableRow(lines[start] ?? '');
  const separatorCells = splitTableRow(lines[start + 1] ?? '');
  const alignments = headerCells.map((_, index) => parseAlignment(separatorCells[index] ?? ''));
  const alignAttr = (index: number): string => {
    const alignment = alignments[index];
    return alignment ? ` style="text-align:${alignment}"` : '';
  };

  let index = start + 2;
  const rows: string[][] = [];
  while (index < lines.length) {
    const line = lines[index] ?? '';
    if (line.trim() === '' || !line.includes('|')) break;
    rows.push(splitTableRow(line));
    index += 1;
  }

  const head = `<thead><tr>${headerCells
    .map((cell, column) => `<th${alignAttr(column)}>${renderInline(cell)}</th>`)
    .join('')}</tr></thead>`;
  const body = rows.length
    ? `<tbody>${rows
        .map(
          (row) =>
            `<tr>${headerCells
              .map((_, column) => `<td${alignAttr(column)}>${renderInline(row[column] ?? '')}</td>`)
              .join('')}</tr>`,
        )
        .join('')}</tbody>`
    : '';

  return { html: `<table>${head}${body}</table>`, next: index };
}

function renderBlocks(lines: string[]): string {
  const out: string[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index] ?? '';

    if (line.trim() === '') {
      index += 1;
      continue;
    }

    const fence = FENCE_RE.exec(line);
    if (fence) {
      const marker = fence[1] ?? '```';
      const fenceChar = marker.startsWith('~') ? '~' : '`';
      const lang = (fence[2] ?? '').trim();
      const closePattern = new RegExp(`^\\s{0,3}${fenceChar === '`' ? '`' : '~'}{${marker.length},}\\s*$`);
      const codeLines: string[] = [];
      index += 1;
      while (index < lines.length) {
        const current = lines[index] ?? '';
        if (closePattern.test(current)) {
          index += 1;
          break;
        }
        codeLines.push(current);
        index += 1;
      }
      const langHtml = lang ? `<div class="code-lang">${escapeHtml(lang)}</div>` : '';
      out.push(
        `<pre class="code-block">${langHtml}<code>${escapeHtml(codeLines.join('\n'))}</code></pre>`,
      );
      continue;
    }

    const heading = HEADING_RE.exec(line);
    if (heading) {
      const level = (heading[1] ?? '#').length;
      const text = (heading[2] ?? '').trim().replace(/\s+#+\s*$/, '');
      out.push(`<h${level}>${renderInline(text)}</h${level}>`);
      index += 1;
      continue;
    }

    if (HR_RE.test(line)) {
      out.push('<hr>');
      index += 1;
      continue;
    }

    if (isTableStart(lines, index)) {
      const table = renderTable(lines, index);
      out.push(table.html);
      index = table.next;
      continue;
    }

    if (QUOTE_RE.test(line)) {
      const quoteLines: string[] = [];
      while (index < lines.length) {
        const current = lines[index] ?? '';
        const quote = QUOTE_RE.exec(current);
        if (!quote) break;
        quoteLines.push(quote[1] ?? '');
        index += 1;
      }
      out.push(`<blockquote>${renderBlocks(quoteLines)}</blockquote>`);
      continue;
    }

    if (matchListItem(line)) {
      const collected = collectListItems(lines, index);
      const firstItem = collected.items[0];
      if (firstItem) {
        out.push(renderListItems(collected.items, 0, firstItem.indent).html);
      }
      index = collected.next;
      continue;
    }

    const paragraphLines: string[] = [line];
    index += 1;
    while (index < lines.length) {
      const next = lines[index] ?? '';
      if (next.trim() === '') break;
      if (
        FENCE_RE.test(next) ||
        HEADING_RE.test(next) ||
        HR_RE.test(next) ||
        QUOTE_RE.test(next) ||
        matchListItem(next) ||
        isTableStart(lines, index)
      ) {
        break;
      }
      paragraphLines.push(next);
      index += 1;
    }
    out.push(`<p>${renderInline(paragraphLines.join('\n'))}</p>`);
  }

  return out.join('\n');
}

export function renderMarkdownToHtml(markdown: string): string {
  return renderBlocks(markdown.replace(/\r\n?/g, '\n').split('\n'));
}

export function buildMarkdownImageHtml(markdown: string): string {
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:;">
<title>markdown</title>
<style>${PAGE_STYLE}</style>
</head>
<body><div id="root">${renderMarkdownToHtml(markdown)}</div></body>
</html>`;
}
