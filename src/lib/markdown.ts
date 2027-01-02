// A small Markdown subset for Explore articles, shared by the app and the web admin preview. No imports, no HTML:
// the result is plain data that each side renders with its own components, so nothing in an article can run code.
//   # / ## / ### heading   - or * list item   **bold**   [text](https://link)   bare https://links
// Everything else is plain text. Blank lines separate paragraphs; single line breaks are kept.

export type Inline = { type: 'text'; text: string } | { type: 'bold'; text: string } | { type: 'link'; text: string; url: string };
export type Block =
  | { type: 'heading'; level: 1 | 2 | 3; content: Inline[] }
  | { type: 'paragraph'; content: Inline[] }
  | { type: 'list'; items: Inline[][] };

const LINK = /\[([^\]\n]{1,200})\]\((https:\/\/[^\s)]{1,300})\)/y;
const BARE = /https:\/\/[^\s<>()]{1,300}/y;
const BOLD = /\*\*([^*\n]{1,500})\*\*/y;

/** Splits one line (or a paragraph with line breaks) into text, bold and link pieces. */
export function parseInline(src: string): Inline[] {
  const out: Inline[] = [];
  let text = '';
  const flush = () => {
    if (text) out.push({ type: 'text', text });
    text = '';
  };
  let i = 0;
  while (i < src.length) {
    let m: RegExpExecArray | null;
    LINK.lastIndex = i;
    if (src[i] === '[' && (m = LINK.exec(src))) {
      flush();
      out.push({ type: 'link', text: m[1], url: trimUrl(m[2]) });
      i = LINK.lastIndex;
      continue;
    }
    BOLD.lastIndex = i;
    if (src.startsWith('**', i) && (m = BOLD.exec(src))) {
      flush();
      out.push({ type: 'bold', text: m[1] });
      i = BOLD.lastIndex;
      continue;
    }
    BARE.lastIndex = i;
    if (src.startsWith('https://', i) && (i === 0 || /\s|\(/.test(src[i - 1])) && (m = BARE.exec(src))) {
      const url = trimUrl(m[0]);
      flush();
      out.push({ type: 'link', text: url, url });
      i += url.length;
      continue;
    }
    text += src[i];
    i++;
  }
  flush();
  return out;
}

/** A sentence often ends right after a link: do not take the full stop or comma into the address. */
function trimUrl(url: string): string {
  return url.replace(/[.,;:!?]+$/, '');
}

export function parseMarkdown(src: string): Block[] {
  const blocks: Block[] = [];
  let para: string[] = [];
  let list: Inline[][] = [];
  const endPara = () => {
    if (para.length) blocks.push({ type: 'paragraph', content: parseInline(para.join('\n')) });
    para = [];
  };
  const endList = () => {
    if (list.length) blocks.push({ type: 'list', items: list });
    list = [];
  };
  for (const raw of src.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trimEnd();
    const heading = /^(#{1,3})\s+(.+)$/.exec(line.trim());
    const item = /^\s*[-*]\s+(.+)$/.exec(line);
    if (!line.trim()) {
      endPara();
      endList();
    } else if (heading) {
      endPara();
      endList();
      blocks.push({ type: 'heading', level: heading[1].length as 1 | 2 | 3, content: parseInline(heading[2].trim()) });
    } else if (item && !line.trimStart().startsWith('**')) {
      endPara();
      list.push(parseInline(item[1].trim()));
    } else {
      endList();
      para.push(line.trim());
    }
  }
  endPara();
  endList();
  return blocks;
}

/** Plain text (for card previews and share text): no symbols. */
export function markdownToText(src: string): string {
  return parseMarkdown(src)
    .map((b) => (b.type === 'list' ? b.items.map((i) => i.map((x) => x.text).join('')).join(' · ') : b.content.map((x) => x.text).join('')))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}
