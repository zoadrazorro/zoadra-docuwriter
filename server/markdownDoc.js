// Clean, line-by-line auditable Markdown + YAML frontmatter <-> TipTap HTML serializer.
// Chapters and scenes are stored on disk as readable .md files so git diffs show pure prose edits.
import YAML from 'yaml';
import { Marked } from 'marked';

const FM_RE = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---\r?\n?/;
const PAGE_BREAK_MARKER = '<!-- pagebreak -->';
const INDENT_MARKER = '<!-- indent -->';
const INDENT_SENTINEL = 'ZDOCPARAGRAPHINDENTTOKEN';

const decodeEntities = (s) =>
  String(s || '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'");

const escAttr = (s) => String(s || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function htmlToText(html) {
  return decodeEntities(
    String(html || '')
      .replace(/<!--\s*(?:indent|pagebreak)\s*-->/gi, '')
      .replace(/<\/(p|h[1-6]|li|blockquote|tr|div)>/gi, '\n')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, ''),
  )
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export const countWords = (htmlOrMd) => {
  const plain = htmlToText(htmlOrMd);
  return (plain.match(/[\p{L}\p{N}'’-]+/gu) || []).length;
};

// Strip any legacy [[Target]] or [[Target|Label]] wiki bracket syntax down to pure prose text.
export function stripWikiFormatting(text) {
  return String(text || '')
    .replace(/\[\[([^\]|\n]+)(?:\|([^\]\n]+))?\]\]/g, (_m, target, label) => (label || target).trim())
    .replace(/!\[([^\]]*)\]\(\/api\/wiki\/media\/[^)]+\)/g, '');
}

// ---------- HTML -> clean auditable Markdown ----------
// Lightweight recursive DOM-free parser tailored to TipTap HTML output.
function parseAttrs(str) {
  const attrs = {};
  const re = /([a-zA-Z0-9_-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
  let m;
  while ((m = re.exec(str))) {
    attrs[m[1].toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '');
  }
  return attrs;
}

const VOID_TAGS = new Set(['br', 'hr', 'img', 'input', 'meta', 'link']);

function parseHtmlTree(html) {
  const root = { tag: 'root', attrs: {}, children: [] };
  const stack = [root];
  const tokenRe = /<!--[\s\S]*?-->|<\/([a-zA-Z0-9]+)\s*>|<([a-zA-Z0-9]+)([^>]*?)(\/?)\s*>|([^<]+)/g;
  let m;
  while ((m = tokenRe.exec(String(html || '')))) {
    const parent = stack[stack.length - 1];
    if (m[0].startsWith('<!--')) continue;
    if (m[1]) {
      const closing = m[1].toLowerCase();
      for (let i = stack.length - 1; i > 0; i--) {
        if (stack[i].tag === closing) {
          stack.length = i;
          break;
        }
      }
    } else if (m[2]) {
      const tag = m[2].toLowerCase();
      const selfClose = Boolean(m[4]) || VOID_TAGS.has(tag);
      const node = { tag, attrs: parseAttrs(m[3] || ''), children: [] };
      parent.children.push(node);
      if (!selfClose) stack.push(node);
    } else if (m[5]) {
      parent.children.push({ text: decodeEntities(m[5]) });
    }
  }
  return root;
}

function renderInline(nodes) {
  let out = '';
  for (const n of nodes || []) {
    if (n.text !== undefined) {
      out += n.text;
      continue;
    }
    const inner = renderInline(n.children);
    switch (n.tag) {
      case 'br':
        out += '  \n';
        break;
      case 'strong':
      case 'b':
        out += inner.trim() ? wrapDelim(inner, '**') : inner;
        break;
      case 'em':
      case 'i':
        out += inner.trim() ? wrapDelim(inner, '*') : inner;
        break;
      case 's':
      case 'del':
      case 'strike':
        out += inner.trim() ? wrapDelim(inner, '~~') : inner;
        break;
      case 'u':
        out += inner.trim() ? `<u>${inner}</u>` : inner;
        break;
      case 'mark':
        out += inner.trim() ? `<mark>${inner}</mark>` : inner;
        break;
      case 'sup':
        out += inner.trim() ? `<sup>${inner}</sup>` : inner;
        break;
      case 'sub':
        out += inner.trim() ? `<sub>${inner}</sub>` : inner;
        break;
      case 'code':
        out += inner ? `\`${inner.replace(/`/g, '\\`')}\`` : '';
        break;
      case 'a': {
        if (n.attrs['data-wiki-title']) {
          // Never write wiki link syntax into auditable manuscript Markdown; preserve pure prose text only.
          out += inner || n.attrs['data-wiki-title'].trim();
        } else if (n.attrs.href) {
          out += `[${inner || n.attrs.href}](${n.attrs.href})`;
        } else {
          out += inner;
        }
        break;
      }
      case 'img': {
        const alt = n.attrs.alt || '';
        const src = n.attrs.src || '';
        // Never embed local external-wiki proxy image URLs into auditable manuscript files.
        if (src && !src.startsWith('/api/wiki/media/')) out += `![${alt}](${src})`;
        break;
      }
      default:
        out += inner;
    }
  }
  return out;
}

function wrapDelim(text, delim) {
  const lead = text.match(/^\s*/)[0];
  const trail = text.match(/\s*$/)[0];
  const core = text.slice(lead.length, text.length - trail.length);
  return `${lead}${delim}${core}${delim}${trail}`;
}

function renderList(node, indent = '') {
  const ordered = node.tag === 'ol';
  const lines = [];
  let idx = Number(node.attrs.start || 1);
  for (const child of node.children) {
    if (child.tag !== 'li') continue;
    const prefix = ordered ? `${idx++}. ` : '- ';
    const parts = [];
    const sublists = [];
    for (const c of child.children) {
      if (c.tag === 'ul' || c.tag === 'ol') sublists.push(renderList(c, `${indent}  `));
      else if (c.tag === 'p') parts.push(renderInline(c.children).trim());
      else if (c.text !== undefined) {
        if (c.text.trim()) parts.push(c.text.trim());
      } else {
        parts.push(renderInline([c]).trim());
      }
    }
    const text = parts.filter(Boolean).join(' ');
    lines.push(`${indent}${prefix}${text}`);
    for (const sub of sublists) if (sub) lines.push(sub);
  }
  return lines.join('\n');
}

function renderTable(node) {
  const rows = [];
  const collect = (n) => {
    for (const c of n.children || []) {
      if (c.tag === 'tr') {
        const cells = [];
        let isHeader = false;
        for (const cell of c.children) {
          if (cell.tag === 'th' || cell.tag === 'td') {
            if (cell.tag === 'th') isHeader = true;
            const txt = renderInline(cell.children).replace(/\n+/g, ' ').replace(/\|/g, '\\|').trim();
            cells.push(txt);
          }
        }
        if (cells.length) rows.push({ cells, isHeader });
      } else if (c.tag === 'thead' || c.tag === 'tbody' || c.tag === 'tfoot') {
        collect(c);
      }
    }
  };
  collect(node);
  if (!rows.length) return '';
  const cols = Math.max(...rows.map((r) => r.cells.length));
  const pad = (cells) => Array.from({ length: cols }, (_, i) => cells[i] || '');
  const lines = [
    `| ${pad(rows[0].cells).join(' | ')} |`,
    `| ${Array.from({ length: cols }, () => '---').join(' | ')} |`,
  ];
  for (const r of rows.slice(1)) lines.push(`| ${pad(r.cells).join(' | ')} |`);
  return lines.join('\n');
}

function renderBlocks(nodes) {
  const blocks = [];
  for (const n of nodes || []) {
    if (n.text !== undefined) {
      const t = n.text.trim();
      if (t) blocks.push(t);
      continue;
    }
    switch (n.tag) {
      case 'h1':
      case 'h2':
      case 'h3':
      case 'h4':
      case 'h5':
      case 'h6': {
        const lvl = Number(n.tag[1]);
        const t = renderInline(n.children).trim();
        if (t) blocks.push(`${'#'.repeat(lvl)} ${t}`);
        break;
      }
      case 'p': {
        const t = renderInline(n.children).replace(/[ \t]+\n/g, '  \n').trim();
        const isIndented = 'data-indent' in n.attrs && n.attrs['data-indent'] !== 'false';
        if (t) blocks.push(isIndented ? `${INDENT_MARKER}${t}` : t);
        break;
      }
      case 'blockquote': {
        const inner = renderBlocks(n.children);
        if (inner) {
          blocks.push(inner.split('\n').map((l) => (l ? `> ${l}` : '>')).join('\n'));
        }
        break;
      }
      case 'ul':
      case 'ol': {
        const lst = renderList(n);
        if (lst) blocks.push(lst);
        break;
      }
      case 'hr':
        blocks.push('---');
        break;
      case 'div':
        if ('data-page-break' in n.attrs || (n.attrs.class || '').includes('page-break')) {
          blocks.push(PAGE_BREAK_MARKER);
        } else {
          const inner = renderBlocks(n.children);
          if (inner) blocks.push(inner);
        }
        break;
      case 'pre': {
        const codeNode = n.children.find((c) => c.tag === 'code');
        const txt = codeNode ? renderInline(codeNode.children) : renderInline(n.children);
        blocks.push(`\`\`\`\n${txt.replace(/\n$/, '')}\n\`\`\``);
        break;
      }
      case 'table': {
        const tbl = renderTable(n);
        if (tbl) blocks.push(tbl);
        break;
      }
      case 'img': {
        const src = n.attrs.src || '';
        const alt = n.attrs.alt || '';
        if (src && !src.startsWith('/api/wiki/media/')) blocks.push(`![${alt}](${src})`);
        break;
      }
      default: {
        const inner = renderBlocks(n.children);
        if (inner) blocks.push(inner);
      }
    }
  }
  return blocks.join('\n\n');
}

export function htmlToMarkdown(html) {
  const tree = parseHtmlTree(html);
  const md = stripWikiFormatting(renderBlocks(tree.children)).trim();
  return md ? `${md}\n` : '';
}

// ---------- Markdown -> TipTap HTML ----------
const markedInstance = new Marked({ gfm: true, breaks: false });

export function markdownToHtml(md) {
  const src = stripWikiFormatting(String(md || '').replace(/\r\n/g, '\n'));
  if (!src.trim()) return '';
  const pre = src
    .replace(/^[ \t]*<!--\s*pagebreak\s*-->[ \t]*$/gm, '<div data-page-break="true" class="page-break"></div>')
    .replace(/^[ \t]*<!--\s*indent\s*-->[ \t]*(.+)$/gm, `${INDENT_SENTINEL} $1`);
  return String(markedInstance.parse(pre))
    .replace(new RegExp(`<p>${INDENT_SENTINEL}\\s*`, 'g'), '<p data-indent="true">')
    .replace(new RegExp(`${INDENT_SENTINEL}\\s*`, 'g'), '')
    .trim();
}

// ---------- Frontmatter + Markdown document file ----------
const FM_ORDER = ['title', 'status', 'label', 'synopsis', 'notes', 'target', 'order', 'mode', 'author', 'created', 'updated', 'words', 'settings'];

export function parseMarkdownDoc(raw, fallbackTitle = 'Untitled') {
  const text = String(raw || '');
  const m = text.match(FM_RE);
  let data = {};
  let body = text;
  if (m) {
    try { data = YAML.parse(m[1]) || {}; } catch { data = {}; }
    body = text.slice(m[0].length);
  }
  if (typeof data !== 'object' || Array.isArray(data)) data = {};
  const markdown = body.replace(/^\r?\n/, '');
  const html = markdownToHtml(markdown);
  const words = countWords(html);
  return {
    title: data.title || fallbackTitle,
    status: data.status || 'To do',
    label: data.label || '',
    synopsis: data.synopsis || '',
    notes: data.notes || '',
    target: Number(data.target || 0),
    order: data.order ?? null,
    mode: data.mode === 'document' ? 'document' : 'rich',
    author: data.author || '',
    created: data.created || '',
    updated: data.updated || '',
    settings: data.settings && typeof data.settings === 'object' ? data.settings : {},
    markdown,
    html,
    words,
  };
}

export function serializeMarkdownDoc(doc) {
  const md = doc.markdown !== undefined && doc.html === undefined
    ? stripWikiFormatting(String(doc.markdown))
    : htmlToMarkdown(doc.html || '');
  const words = countWords(doc.html !== undefined ? doc.html : markdownToHtml(md));
  const fm = {};
  const source = { ...doc, words };
  for (const k of FM_ORDER) {
    const v = source[k];
    if (v === undefined || v === null || v === '') continue;
    if (k === 'target' && Number(v) === 0) continue;
    if (k === 'settings' && (!v || typeof v !== 'object' || !Object.keys(v).length)) continue;
    fm[k] = v;
  }
  const yamlStr = YAML.stringify(fm, { lineWidth: 0 }).trimEnd();
  const body = md.trimEnd();
  return `---\n${yamlStr}\n---\n\n${body ? `${body}\n` : ''}`;
}
