import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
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
import { WikiLink, PageBreak, FontSize } from './extensions.js';
import { useApp } from '../store.jsx';
import { api } from '../api.js';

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

function Toolbar({ editor, mode, wikiConnected, onWikiPick, onImage }) {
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
      {wikiConnected && <Btn title="Insert image from connected wiki media" on={onImage}>🖼</Btn>}
      <Sep />
      <Btn title="Link selection to external wiki page (or type [[ )" active={editor.isActive('wikiLink')} on={onWikiPick}>[[ ]]</Btn>
      {editor.isActive('wikiLink') && <Btn title="Remove wiki link" on={() => c().unsetWikiLink().run()}>⊘</Btn>}
    </div>
  );
}

const DocEditor = forwardRef(function DocEditor({ docKey, html, mode, settings, onChange, onWikiOpen, onContext, onStats }, ref) {
  const { wikiPages, wikiStatus, resolveWiki } = useApp();
  const [pop, setPop] = useState(null);
  const popRef = useRef(null);
  popRef.current = pop;
  const [mediaPick, setMediaPick] = useState(null);
  const cb = useRef({});
  cb.current = { onChange, onWikiOpen, onContext, onStats };

  const matches = useMemo(() => {
    if (!pop || !wikiPages.length) return [];
    const s = pop.query.trim().toLowerCase();
    const list = wikiPages.filter((p) => !s || p.title.toLowerCase().includes(s) || (p.aliases || []).some((a) => a.toLowerCase().includes(s)));
    list.sort((a, b) => (a.title.toLowerCase().startsWith(s) ? 0 : 1) - (b.title.toLowerCase().startsWith(s) ? 0 : 1) || a.title.localeCompare(b.title));
    return list.slice(0, 8).map((p) => ({ title: p.title, p }));
  }, [pop, wikiPages]);
  const matchesRef = useRef(matches);
  matchesRef.current = matches;

  const choose = (ed, m) => {
    const p = popRef.current;
    if (!p || !m) return;
    let to = p.to;
    if (ed.state.doc.textBetween(to, Math.min(to + 2, ed.state.doc.content.size), '') === ']]') to += 2;
    ed.chain().focus().deleteRange({ from: p.from, to }).insertWikiLink(m.title).run();
    setPop(null);
  };

  const checkPopup = (ed) => {
    if (!wikiPages.length) { setPop(null); return; }
    const { state, view } = ed;
    const { $from, empty } = state.selection;
    if (!empty) { setPop(null); return; }
    const before = $from.parent.textBetween(Math.max(0, $from.parentOffset - 80), $from.parentOffset, '\n', '￼');
    const m = /\[\[([^\][\n|]*)$/.exec(before);
    if (!m) { if (popRef.current) setPop(null); return; }
    const coords = view.coordsAtPos($from.pos);
    setPop((old) => ({ query: m[1], from: $from.pos - m[0].length, to: $from.pos, x: coords.left, y: coords.bottom, sel: old && old.query === m[1] ? old.sel : 0 }));
  };

  const ctxTimer = useRef(null);
  const emitContext = (ed) => {
    clearTimeout(ctxTimer.current);
    ctxTimer.current = setTimeout(() => {
      const { $from } = ed.state.selection;
      let para = $from.parent.textContent;
      const linked = new Set();
      $from.parent.forEach((n) => n.marks.forEach((mk) => { if (mk.type.name === 'wikiLink' && mk.attrs.title) linked.add(mk.attrs.title); }));
      try {
        const idx = $from.index(0);
        if (idx > 0) para = `${ed.state.doc.child(idx - 1).textContent}\n${para}`;
      } catch { /* top level */ }
      const allLinks = new Set();
      ed.state.doc.descendants((n) => { n.marks?.forEach((mk) => { if (mk.type.name === 'wikiLink' && mk.attrs.title) allLinks.add(mk.attrs.title); }); });
      cb.current.onContext?.({ paragraph: para, links: [...linked], allLinks: [...allLinks], text: ed.state.doc.textContent });
    }, 450);
  };

  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3] } }),
      Underline, Highlight, Typography, TextStyle, FontFamily, FontSize, Color, Subscript, Superscript,
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
      Placeholder.configure({ placeholder: 'Begin drafting. Type [[ to reference your local wiki…' }),
      CharacterCount,
      Table.configure({ resizable: false }), TableRow, TableHeader, TableCell,
      Image.configure({ inline: false }),
      WikiLink, PageBreak,
    ],
    content: html || '',
    editorProps: {
      attributes: { class: 'write-surface', spellcheck: 'true' },
      handleKeyDown: (_view, event) => {
        const p = popRef.current;
        if (!p) return false;
        const list = matchesRef.current;
        if (event.key === 'ArrowDown') { setPop({ ...p, sel: Math.min(p.sel + 1, list.length - 1) }); return true; }
        if (event.key === 'ArrowUp') { setPop({ ...p, sel: Math.max(p.sel - 1, 0) }); return true; }
        if ((event.key === 'Enter' || event.key === 'Tab') && list[p.sel]) { choose(editorRef.current, list[p.sel]); return true; }
        if (event.key === 'Escape') { setPop(null); return true; }
        return false;
      },
      handleClick: (_view, _pos, event) => {
        const a = event.target.closest?.('a[data-wiki-title]');
        if (a) { cb.current.onWikiOpen?.(a.getAttribute('data-wiki-title')); return true; }
        return false;
      },
    },
    onUpdate: ({ editor: ed }) => {
      cb.current.onChange?.(ed.getHTML());
      checkPopup(ed);
      emitContext(ed);
      cb.current.onStats?.({ words: ed.storage.characterCount.words(), chars: ed.storage.characterCount.characters() });
    },
    onSelectionUpdate: ({ editor: ed }) => { checkPopup(ed); emitContext(ed); },
    onCreate: ({ editor: ed }) => {
      emitContext(ed);
      cb.current.onStats?.({ words: ed.storage.characterCount.words(), chars: ed.storage.characterCount.characters() });
    },
  }, [docKey]);
  const editorRef = useRef(null);
  editorRef.current = editor;

  useImperativeHandle(ref, () => ({
    editor,
    insertLink: (title, label) => editor?.chain().focus().insertWikiLink(title, label).run(),
    linkSelectionOrInsert: (title) => {
      if (!editor) return;
      if (editor.state.selection.empty) editor.chain().focus().insertWikiLink(title).run();
      else editor.chain().focus().setWikiLink(title).run();
    },
    linkMention: (text, title) => {
      if (!editor) return false;
      const { $from } = editor.state.selection;
      const start = $from.start();
      const para = $from.parent;
      const idx = para.textContent.toLowerCase().indexOf(text.toLowerCase());
      if (idx < 0) return false;
      let offset = 0;
      let from = null;
      para.forEach((n, pos) => {
        if (from !== null || !n.isText) { offset += n.isText ? n.text.length : 1; return; }
        if (idx >= offset && idx < offset + n.text.length) from = start + pos + (idx - offset);
        offset += n.text.length;
      });
      if (from === null) return false;
      editor.chain().focus().setTextSelection({ from, to: from + text.length }).setWikiLink(title).run();
      return true;
    },
    getHTML: () => editor?.getHTML() ?? '',
  }), [editor]);

  const openMedia = async () => {
    try { setMediaPick(await api.wikiMediaList()); } catch { setMediaPick([]); }
  };

  const pickWiki = () => {
    if (!editor) return;
    const sel = editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to, ' ');
    const hit = sel && resolveWiki(sel);
    if (hit) { editor.chain().focus().setWikiLink(hit.title).run(); return; }
    if (!editor.state.selection.empty) {
      cb.current.onWikiOpen?.(null, { search: sel });
      return;
    }
    editor.chain().focus().insertContent('[[').run();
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
        <Toolbar editor={editor} mode={mode} wikiConnected={wikiStatus.connected} onWikiPick={pickWiki} onImage={openMedia} />
      </div>
      <div className={`min-h-0 flex-1 overflow-y-auto ${mode === 'document' ? 'write-doc' : 'write-rich'}`} style={docStyle}>
        <div className={mode === 'document' ? 'doc-page' : 'rich-lane'}>
          <EditorContent editor={editor} />
        </div>
      </div>

      {pop && matches.length > 0 && (
        <div className="fixed z-50 w-72 overflow-hidden rounded-md border border-aura-500/50 bg-void-850 shadow-aura" style={{ left: Math.min(pop.x, window.innerWidth - 300), top: pop.y + 6 }}>
          <div className="border-b border-void-600 px-3 py-1 font-mono text-[10px] uppercase tracking-widest text-aether-400">Link to external wiki</div>
          {matches.map((m, i) => (
            <button key={m.title} type="button" onMouseDown={(e) => { e.preventDefault(); choose(editor, m); }}
              className={`flex w-full items-baseline justify-between gap-2 px-3 py-1.5 text-left text-sm ${i === pop.sel ? 'bg-aura-700/60 text-white' : 'text-parchment-200 hover:bg-void-700'}`}>
              <span className="truncate">{m.title}</span>
              <span className="shrink-0 font-mono text-[10px] text-brass-400">{m.p?.category}</span>
            </button>
          ))}
        </div>
      )}

      {mediaPick && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-void-950/80 p-6" onClick={() => setMediaPick(null)}>
          <div className="panel hud flex max-h-[80vh] w-full max-w-2xl flex-col p-4" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <div className="hud-title flex-1">Insert image from external wiki</div>
              <button className="btn btn-sm" onClick={() => setMediaPick(null)}>Close</button>
            </div>
            <div className="grid min-h-0 flex-1 grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-4">
              {mediaPick.map((m) => (
                <button key={m.path} className="rounded border border-void-600 bg-void-950 p-1.5 text-left hover:border-aether-400"
                  onClick={() => { editor?.chain().focus().setImage({ src: m.url, alt: m.path }).run(); setMediaPick(null); }}>
                  <img src={m.url} alt="" className="h-20 w-full object-contain" />
                  <div className="mt-1 truncate font-mono text-[10px] text-parchment-300">{m.path.split('/').pop()}</div>
                </button>
              ))}
              {mediaPick.length === 0 && <div className="col-span-full py-8 text-center text-sm text-parchment-400">No media files found on external wiki.</div>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
});

export default DocEditor;
