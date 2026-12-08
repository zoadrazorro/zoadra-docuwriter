import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Underline from '@tiptap/extension-underline';
import TextAlign from '@tiptap/extension-text-align';
import Highlight from '@tiptap/extension-highlight';
import Placeholder from '@tiptap/extension-placeholder';
import CharacterCount from '@tiptap/extension-character-count';
import Typography from '@tiptap/extension-typography';
import Table from '@tiptap/extension-table';
import TableRow from '@tiptap/extension-table-row';
import TableCell from '@tiptap/extension-table-cell';
import TableHeader from '@tiptap/extension-table-header';
import Image from '@tiptap/extension-image';
import TextStyle from '@tiptap/extension-text-style';
import FontFamily from '@tiptap/extension-font-family';
import Subscript from '@tiptap/extension-subscript';
import Superscript from '@tiptap/extension-superscript';
import Color from '@tiptap/extension-color';
import { ParagraphIndent, PageBreak, FontSize } from './extensions.js';
import { useApp } from '../store.jsx';

const FONTS = [
  ['', 'Default'], ['"Times New Roman", Times, serif', 'Times New Roman'], ['Cormorant Garamond, Georgia, serif', 'Cormorant'],
  ['Georgia, serif', 'Georgia'], ['Inter, system-ui, sans-serif', 'Inter'], ['Helvetica, Arial, sans-serif', 'Helvetica'],
  ['"JetBrains Mono", monospace', 'Mono'],
];
const SIZES = ['', '10pt', '11pt', '12pt', '14pt', '16pt', '18pt', '24pt'];

function Btn({ on, active, title, children, disabled }) {
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      onMouseDown={(e) => { e.preventDefault(); on(); }}
      className={`h-7 min-w-[1.75rem] rounded px-1.5 text-[13px] transition disabled:opacity-30 ${active ? 'bg-aura-600/60 text-white shadow-aura' : 'text-parchment-200 hover:bg-void-600 hover:text-aether-100'}`}
    >
      {children}
    </button>
  );
}
const Sep = () => <span className="mx-1 h-5 w-px bg-void-500" />;

function Toolbar({ editor, mode, wikiConnected, onWikiLookup }) {
  const [, force] = useState(0);
  useEffect(() => {
    if (!editor) return undefined;
    const f = () => force((n) => n + 1);
    editor.on('transaction', f);
    return () => editor.off('transaction', f);
  }, [editor]);
  if (!editor) return null;
  const c = () => editor.chain().focus();
  const block = editor.isActive('heading', { level: 1 }) ? 'h1' : editor.isActive('heading', { level: 2 }) ? 'h2' : editor.isActive('heading', { level: 3 }) ? 'h3' : editor.isActive('blockquote') ? 'quote' : 'p';
  const setBlock = (v) => {
    if (v === 'p') c().setParagraph().run();
    else if (v === 'quote') c().toggleBlockquote().run();
    else c().setHeading({ level: Number(v[1]) }).run();
  };
  const ts = editor.getAttributes('textStyle');
  const full = mode === 'document';
  const inTable = editor.isActive('table');

  return (
    <div className="flex flex-wrap items-center gap-0.5 rounded-md border border-void-500 bg-void-850/95 px-1.5 py-1 backdrop-blur">
      <Btn title="Undo (Cmd/Ctrl Z)" on={() => c().undo().run()} disabled={!editor.can().undo()}>↶</Btn>
      <Btn title="Redo (Cmd/Ctrl Shift Z)" on={() => c().redo().run()} disabled={!editor.can().redo()}>↷</Btn>
      <Sep />
      <select value={block} onChange={(e) => setBlock(e.target.value)} className="h-7 rounded border border-void-500 bg-void-950 px-1 text-xs text-parchment-100" title="Paragraph style">
        <option value="p">Body text</option><option value="h1">Chapter (H1)</option><option value="h2">Section (H2)</option><option value="h3">Scene (H3)</option><option value="quote">Quotation</option>
      </select>
      {full && (
        <>
          <select value={ts.fontFamily || ''} onChange={(e) => (e.target.value ? c().setFontFamily(e.target.value).run() : c().unsetFontFamily().run())} className="ml-1 h-7 w-28 rounded border border-void-500 bg-void-950 px-1 text-xs text-parchment-100" title="Font">
            {FONTS.map(([v, l]) => <option key={l} value={v}>{l}</option>)}
          </select>
          <select value={ts.fontSize || ''} onChange={(e) => (e.target.value ? c().setFontSize(e.target.value).run() : c().unsetFontSize().run())} className="ml-1 h-7 w-[4.5rem] rounded border border-void-500 bg-void-950 px-1 text-xs text-parchment-100" title="Size">
            {SIZES.map((s) => <option key={s} value={s}>{s || 'Size'}</option>)}
          </select>
        </>
      )}
      <Sep />
      <Btn title="Bold (Cmd/Ctrl B)" active={editor.isActive('bold')} on={() => c().toggleBold().run()}><b>B</b></Btn>
      <Btn title="Italic (Cmd/Ctrl I)" active={editor.isActive('italic')} on={() => c().toggleItalic().run()}><i>I</i></Btn>
      <Btn title="Underline (Cmd/Ctrl U)" active={editor.isActive('underline')} on={() => c().toggleUnderline().run()}><u>U</u></Btn>
      <Btn title="Strikethrough" active={editor.isActive('strike')} on={() => c().toggleStrike().run()}><s>S</s></Btn>
      <Btn title="Highlight" active={editor.isActive('highlight')} on={() => c().toggleHighlight().run()}>▮</Btn>
      <Btn title="Clear formatting" on={() => c().unsetAllMarks().clearNodes().run()}>⌫</Btn>
      <Sep />
      <Btn title="Indent paragraph (Tab / Shift+Tab)" active={editor.isActive('paragraph', { indent: true })} on={() => c().toggleParagraphIndent().run()}>⇥</Btn>
      <Btn title="Bulleted list" active={editor.isActive('bulletList')} on={() => c().toggleBulletList().run()}>•</Btn>
      <Btn title="Numbered list" active={editor.isActive('orderedList')} on={() => c().toggleOrderedList().run()}>1.</Btn>
      <Sep />
      <Btn title="Scene break (# / * * *)" on={() => c().setHorizontalRule().run()}>⁂</Btn>
      <Btn title="Page break (Cmd/Ctrl Enter)" on={() => c().setPageBreak().run()}>⤓</Btn>
      {full && <Btn title="Insert table" on={() => c().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}>▦</Btn>}
      {inTable && (
        <>
          <Btn title="Add row" on={() => c().addRowAfter().run()}>+r</Btn>
          <Btn title="Add column" on={() => c().addColumnAfter().run()}>+c</Btn>
          <Btn title="Delete row" on={() => c().deleteRow().run()}>−r</Btn>
          <Btn title="Delete column" on={() => c().deleteColumn().run()}>−c</Btn>
          <Btn title="Delete table" on={() => c().deleteTable().run()}>✕▦</Btn>
        </>
      )}
      {wikiConnected && (
        <>
          <Sep />
          <Btn title="Look up selected phrase in the external wiki sidebar (adds no markup to your manuscript)" on={onWikiLookup}>🔍 Wiki</Btn>
        </>
      )}
    </div>
  );
}

const DocEditor = forwardRef(function DocEditor({ docKey, html, mode, settings, onChange, onWikiOpen, onContext, onStats, onTelemetry }, ref) {
  const { wikiStatus, resolveWiki } = useApp();
  const cb = useRef({});
  cb.current = { onChange, onWikiOpen, onContext, onStats, onTelemetry };

  const ctxTimer = useRef(null);
  const emitContext = (ed) => {
    clearTimeout(ctxTimer.current);
    ctxTimer.current = setTimeout(() => {
      const { $from } = ed.state.selection;
      let para = $from.parent.textContent;
      try {
        const idx = $from.index(0);
        if (idx > 0) para = `${ed.state.doc.child(idx - 1).textContent}\n${para}`;
      } catch { /* top level */ }
      cb.current.onContext?.({ paragraph: para, text: ed.state.doc.textContent });
    }, 450);
  };

  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3] } }),
      Underline, Highlight, Typography, TextStyle, FontFamily, FontSize, Color, Subscript, Superscript,
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
      Placeholder.configure({ placeholder: 'Begin drafting pure prose. Matching entries from your local wiki appear automatically in the left sidebar…' }),
      CharacterCount,
      Table.configure({ resizable: false }), TableRow, TableHeader, TableCell,
      Image.configure({ inline: false }),
      ParagraphIndent, PageBreak,
    ],
    content: html || '',
    editorProps: {
      attributes: { class: 'write-surface', spellcheck: 'true' },
      handleKeyDown: (_view, event) => {
        // Prevent Electron/Chromium focus traversal when pressing Tab inside the editor.
        if (event.key === 'Tab') {
          event.preventDefault();
        }
        return false;
      },
      handleDOMEvents: {
        // Non-invasive numeric counters only (never logs or stores key content).
        keydown: (_view, event) => {
          if (event.key === 'Backspace' || event.key === 'Delete') {
            cb.current.onTelemetry?.({ type: 'backspace' });
          } else if (!event.metaKey && !event.ctrlKey && !event.altKey && (event.key.length === 1 || event.key === 'Enter')) {
            cb.current.onTelemetry?.({ type: 'keystroke' });
          }
          return false;
        },
        paste: (_view, event) => {
          const txt = event.clipboardData?.getData('text/plain') || '';
          if (txt.length > 0) cb.current.onTelemetry?.({ type: 'paste', chars: txt.length });
          return false;
        },
        drop: (_view, event) => {
          const txt = event.dataTransfer?.getData('text/plain') || '';
          if (txt.length > 0) cb.current.onTelemetry?.({ type: 'drop', chars: txt.length });
          return false;
        },
      },
    },
    onUpdate: ({ editor: ed }) => {
      cb.current.onChange?.(ed.getHTML());
      emitContext(ed);
      cb.current.onStats?.({ words: ed.storage.characterCount.words(), chars: ed.storage.characterCount.characters() });
    },
    onSelectionUpdate: ({ editor: ed }) => { emitContext(ed); },
    onCreate: ({ editor: ed }) => {
      emitContext(ed);
      cb.current.onStats?.({ words: ed.storage.characterCount.words(), chars: ed.storage.characterCount.characters() });
    },
  }, [docKey]);

  useImperativeHandle(ref, () => ({
    editor,
    insertPlainText: (text) => {
      if (!editor || !text) return;
      editor.chain().focus().insertContent(String(text)).run();
    },
    getHTML: () => editor?.getHTML() ?? '',
  }), [editor]);

  const lookupWiki = () => {
    if (!editor) return;
    const sel = editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to, ' ').trim();
    if (!sel) {
      cb.current.onWikiOpen?.(null, { search: '' });
      return;
    }
    const hit = resolveWiki(sel);
    if (hit) cb.current.onWikiOpen?.(hit.title);
    else cb.current.onWikiOpen?.(null, { search: sel });
  };

  const st = settings || {};
  const docStyle = mode === 'document' ? {
    '--doc-font': st.font === 'sans' ? 'Helvetica, Arial, sans-serif' : '"Times New Roman", Times, serif',
    '--doc-size': `${st.fontSize || 12}pt`,
    '--doc-line': st.lineSpacing || 2,
    '--page-w': st.pageSize === 'a4' ? '210mm' : '8.5in',
    '--page-h': st.pageSize === 'a4' ? '297mm' : '11in',
  } : undefined;

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div className="sticky top-0 z-10 px-2 pb-1.5 pt-1 sm:px-3">
        <Toolbar editor={editor} mode={mode} wikiConnected={wikiStatus.connected} onWikiLookup={lookupWiki} />
      </div>
      <div className={`min-h-0 flex-1 overflow-y-auto ${mode === 'document' ? 'write-doc' : 'write-rich'}`} style={docStyle}>
        <div className={mode === 'document' ? 'doc-page' : 'rich-lane'}>
          <EditorContent editor={editor} />
        </div>
      </div>
    </div>
  );
});

export default DocEditor;
