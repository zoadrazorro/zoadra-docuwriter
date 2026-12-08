// Custom TipTap extensions: external wiki links, page breaks, and font sizes.
import { Mark, Node, Extension, InputRule, mergeAttributes } from '@tiptap/core';

export const WikiLink = Mark.create({
  name: 'wikiLink',
  inclusive: false,
  excludes: '',
  addAttributes() {
    return {
      title: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-wiki-title'),
        renderHTML: (a) => ({ 'data-wiki-title': a.title }),
      },
    };
  },
  parseHTML() { return [{ tag: 'a[data-wiki-title]' }]; },
  renderHTML({ HTMLAttributes }) { return ['a', mergeAttributes({ class: 'wl' }, HTMLAttributes), 0]; },
  addCommands() {
    return {
      setWikiLink: (title) => ({ commands }) => commands.setMark(this.name, { title }),
      unsetWikiLink: () => ({ commands }) => commands.unsetMark(this.name, { extendEmptyMarkRange: true }),
      insertWikiLink: (title, label) => ({ chain }) => chain()
        .insertContent({ type: 'text', text: label || title, marks: [{ type: this.name, attrs: { title } }] })
        .unsetMark(this.name).run(),
    };
  },
  addInputRules() {
    return [
      new InputRule({
        find: /\[\[([^\]|\n]+)(?:\|([^\]\n]+))?\]\]$/,
        handler: ({ state, range, match }) => {
          const title = match[1].trim();
          const label = (match[2] || match[1]).trim();
          const mark = state.schema.marks.wikiLink.create({ title });
          state.tr.replaceWith(range.from, range.to, state.schema.text(label, [mark]));
          state.tr.removeStoredMark(state.schema.marks.wikiLink);
        },
      }),
    ];
  },
});

export const PageBreak = Node.create({
  name: 'pageBreak',
  group: 'block',
  atom: true,
  selectable: true,
  parseHTML() { return [{ tag: 'div[data-page-break]' }]; },
  renderHTML({ HTMLAttributes }) { return ['div', mergeAttributes(HTMLAttributes, { 'data-page-break': 'true', class: 'page-break' })]; },
  addCommands() {
    return { setPageBreak: () => ({ chain }) => chain().insertContent({ type: this.name }).createParagraphNear().run() };
  },
  addKeyboardShortcuts() {
    return { 'Mod-Enter': () => this.editor.commands.setPageBreak() };
  },
});

export const FontSize = Extension.create({
  name: 'fontSize',
  addOptions() { return { types: ['textStyle'] }; },
  addGlobalAttributes() {
    return [{
      types: this.options.types,
      attributes: {
        fontSize: {
          default: null,
          parseHTML: (el) => el.style.fontSize || null,
          renderHTML: (a) => (a.fontSize ? { style: `font-size: ${a.fontSize}` } : {}),
        },
      },
    }];
  },
  addCommands() {
    return {
      setFontSize: (size) => ({ chain }) => chain().setMark('textStyle', { fontSize: size }).run(),
      unsetFontSize: () => ({ chain }) => chain().setMark('textStyle', { fontSize: null }).removeEmptyTextStyle().run(),
    };
  },
});
