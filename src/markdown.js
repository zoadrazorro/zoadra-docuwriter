// Lightweight Markdown renderer for previewing external wiki pages inside the left reference panel.
import { Marked } from 'marked';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const IMG_EXT = /\.(png|jpe?g|gif|webp|svg|avif)$/i;
const CALLOUT_ICONS = {
  note: '✦', info: '✦', lore: '☽', myth: '☽', quote: '❝', warning: '⚠', danger: '☠', tip: '✧', secret: '⚿',
  canon: '⚜', decree: '⚜',
};

export function plainLinks(s) {
  return String(s ?? '')
    .replace(/!\[\[[^\]\n]*\]\]/g, '')
    .replace(/\[\[([^\]|#\n]+)(?:#([^\]|\n]*))?(?:\|([^\]\n]+))?\]\]/g, (_, t, _sec, label) => (label || t).trim());
}

function escapeTablePipes(md) {
  return md.replace(/^[ \t]*\|.*$/gm, (row) => row.replace(/(!?\[\[[^\]\n]*?)(?<!\\)\|([^\]\n]*\]\])/g, '$1\\|$2'));
}

export function wikiMediaUrl(p) {
  const s = String(p || '').trim();
  if (!s) return '';
  if (/^(https?:|data:)/.test(s)) return s;
  if (s.startsWith('/api/wiki/media/')) return s;
  if (s.startsWith('/media/')) return `/api/wiki/media/${s.slice(7)}`;
  return `/api/wiki/media/${s.split('/').map(encodeURIComponent).join('/')}`;
}

export function renderWikiMarkdown(md, resolve) {
  const marked = new Marked({ gfm: true, breaks: false });
  marked.use({
    extensions: [
      {
        name: 'wikiEmbed',
        level: 'inline',
        start: (src) => src.indexOf('![['),
        tokenizer(src) {
          const m = /^!\[\[([^\]|\n]+)(?:\|([^\]\n]+))?\]\]/.exec(src);
          if (m) return { type: 'wikiEmbed', raw: m[0], target: m[1].trim(), label: (m[2] || '').trim() };
          return undefined;
        },
        renderer(t) {
          if (IMG_EXT.test(t.target)) {
            return `<figure class="my-2"><img src="${esc(wikiMediaUrl(t.target))}" alt="${esc(t.label || t.target)}" class="mx-auto max-w-full rounded border border-brass-500/20" loading="lazy"/></figure>`;
          }
          return `<a class="wikilink" href="#" data-wiki-ref="${esc(t.target)}">${esc(t.label || t.target)}</a>`;
        },
      },
      {
        name: 'wikiLink',
        level: 'inline',
        start: (src) => src.indexOf('[['),
        tokenizer(src) {
          const m = /^\[\[([^\]|#\n]+)(?:#([^\]|\n]*))?(?:\|([^\]\n]+))?\]\]/.exec(src);
          if (m) return { type: 'wikiLink', raw: m[0], target: m[1].trim(), label: (m[3] || '').trim() };
          return undefined;
        },
        renderer(t) {
          const hit = resolve?.(t.target);
          const text = esc(t.label || t.target);
          if (!hit) return `<span class="redlink">${text}</span>`;
          return `<a class="wikilink" href="#" data-wiki-ref="${esc(hit.title)}">${text}</a>`;
        },
      },
    ],
    renderer: {
      blockquote({ tokens }) {
        const body = this.parser.parse(tokens);
        const m = /^<p>\[!([\w-]+)\]([+-]?)([^\n<]*)(?:\n|<br>)?/.exec(body);
        if (!m) return `<blockquote>\n${body}</blockquote>\n`;
        const kind = m[1].toLowerCase();
        const title = m[3].trim() || kind.charAt(0).toUpperCase() + kind.slice(1);
        let rest = body.slice(m[0].length);
        rest = rest.startsWith('</p>') ? rest.slice(4) : `<p>${rest}`;
        return `<div class="callout callout-${esc(kind)}"><div class="callout-title"><span>${CALLOUT_ICONS[kind] || '✦'}</span>${esc(title)}</div>${rest}</div>\n`;
      },
      image({ href, text }) {
        return `<img src="${esc(wikiMediaUrl(href))}" alt="${esc(text)}" class="mx-auto max-w-full rounded" loading="lazy"/>`;
      },
      html({ text }) {
        return String(text).replace(/<!--[\s\S]*?-->/g, '');
      },
    },
  });

  const raw = marked.parse(escapeTablePipes(String(md || '').replace(/<!--[\s\S]*?-->/g, '')));
  return raw
    .replace(/<table(\b[^>]*)>/g, '<div class="table-wrap"><table$1>')
    .replace(/<\/table>/g, '</table></div>');
}
