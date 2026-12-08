// Custom TipTap extensions: paragraph indent (Tab / Shift-Tab), page breaks, and font sizes.
// Zero wiki-specific markup is stored in manuscript documents.
import { Node, Extension, mergeAttributes } from '@tiptap/core';

export const ParagraphIndent = Extension.create({
  name: 'paragraphIndent',
  addOptions() {
    return { types: ['paragraph'] };
  },
  addGlobalAttributes() {
    return [{
      types: this.options.types,
      attributes: {
        indent: {
          default: false,
          keepOnSplit: false,
          parseHTML: (el) => el.hasAttribute('data-indent') && el.getAttribute('data-indent') !== 'false',
          renderHTML: (attrs) => (attrs.indent ? { 'data-indent': 'true' } : {}),
        },
      },
    }];
  },
  addCommands() {
    return {
      indentParagraph: () => ({ commands }) => commands.updateAttributes('paragraph', { indent: true }),
      outdentParagraph: () => ({ commands }) => commands.updateAttributes('paragraph', { indent: false }),
      toggleParagraphIndent: () => ({ editor, commands }) => {
        const cur = Boolean(editor.getAttributes('paragraph')?.indent);
        return commands.updateAttributes('paragraph', { indent: !cur });
      },
    };
  },
  addKeyboardShortcuts() {
    return {
      Tab: () => {
        if (this.editor.isActive('table')) {
          this.editor.commands.goToNextCell();
          return true;
        }
        if (this.editor.isActive('listItem')) {
          this.editor.commands.sinkListItem('listItem');
          return true;
        }
        this.editor.commands.indentParagraph();
        return true;
      },
      'Shift-Tab': () => {
        if (this.editor.isActive('table')) {
          this.editor.commands.goToPreviousCell();
          return true;
        }
        if (this.editor.isActive('listItem')) {
          this.editor.commands.liftListItem('listItem');
          return true;
        }
        this.editor.commands.outdentParagraph();
        return true;
      },
      Backspace: () => {
        const { state } = this.editor;
        const { selection } = state;
        if (!selection.empty) return false;
        const { $from } = selection;
        if ($from.parentOffset === 0 && $from.parent.type.name === 'paragraph' && $from.parent.attrs.indent) {
          return this.editor.commands.outdentParagraph();
        }
        return false;
      },
    };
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
