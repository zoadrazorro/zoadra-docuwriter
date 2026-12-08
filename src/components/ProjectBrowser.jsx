import { useMemo, useState } from 'react';
import { STATUS_COLORS, STAGE_BLURBS } from '../api.js';

function findNode(root, path) {
  if (!root) return null;
  if (root.path === path) return root;
  for (const f of root.folders) {
    const hit = findNode(f, path);
    if (hit) return hit;
  }
  return null;
}

const relTime = (s) => {
  if (!s) return '';
  const d = (Date.now() - new Date(s).getTime()) / 1000;
  if (d < 60) return 'just now';
  if (d < 3600) return `${Math.floor(d / 60)}m ago`;
  if (d < 86400) return `${Math.floor(d / 3600)}h ago`;
  return new Date(s).toLocaleDateString();
};

export default function ProjectBrowser({
  tree, stages, current, folder, setFolder, gitFiles = [],
  onOpen, onNewDoc, onNewFolder, onMove, onRename, onDelete, onCompile, onImport, onReorder,
}) {
  const [inspect, setInspect] = useState(() => localStorage.getItem('zdoc.inspect') === '1');
  const [dragOver, setDragOver] = useState(null);
  const [menu, setMenu] = useState(null);
  const stageOf = (p) => (p || '').split('/')[0];
  const stage = stageOf(folder) || stages[0];
  const node = useMemo(() => findNode(tree, folder) || findNode(tree, stage), [tree, folder, stage]);
  const crumbs = folder ? folder.split('/') : [];
  const otherTop = (tree?.folders || []).filter((f) => !stages.includes(f.name) && f.name !== 'Exports');

  const gitMap = useMemo(() => {
    const m = new Map();
    for (const f of gitFiles) m.set(f.path, f);
    return m;
  }, [gitFiles]);

  const toggleInspect = () => {
    const v = !inspect;
    setInspect(v);
    try { localStorage.setItem('zdoc.inspect', v ? '1' : '0'); } catch { /* ignore */ }
  };
  const countDocs = (n) => (n ? n.docs.length + n.folders.reduce((a, f) => a + countDocs(f), 0) : 0);

  const dropOn = (targetFolder) => (e) => {
    e.preventDefault();
    setDragOver(null);
    const from = e.dataTransfer.getData('text/zdoc-path');
    if (from && targetFolder !== from && !targetFolder.startsWith(`${from}/`)) onMove(from, targetFolder);
  };
  const dragProps = (target) => ({
    onDragOver: (e) => { if (e.dataTransfer.types.includes('text/zdoc-path')) { e.preventDefault(); setDragOver(target); } },
    onDragLeave: () => setDragOver((d) => (d === target ? null : d)),
    onDrop: dropOn(target),
  });

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* 7 Stage tabs */}
      <div className="grid grid-cols-4 gap-1 border-b border-void-600 p-2">
        {stages.map((s) => {
          const n = findNode(tree, s);
          const active = stage === s;
          return (
            <button key={s} title={`${s}: ${STAGE_BLURBS[s] || ''}`} onClick={() => setFolder(s)} {...dragProps(s)}
              className={`relative rounded border px-1 py-1 text-center transition ${active ? 'border-aura-400/70 bg-aura-800/40 text-aura-100 shadow-aura' : dragOver === s ? 'border-aether-400 bg-aether-700/30' : 'border-void-500 text-parchment-300 hover:border-brass-500/50'}`}>
              <div className="font-display text-base leading-none text-brass-300">{s.split(' ')[0]}</div>
              <div className="truncate text-[9px] uppercase tracking-wider">{s.split(' ').slice(1).join(' ')}</div>
              <span className="absolute right-1 top-0.5 font-mono text-[9px] text-parchment-400">{countDocs(n) || ''}</span>
            </button>
          );
        })}
        {otherTop.map((f) => (
          <button key={f.path} onClick={() => setFolder(f.path)} {...dragProps(f.path)}
            className={`rounded border px-1 py-1 text-center text-[10px] ${stage === f.name ? 'border-aura-400/70 bg-aura-800/40 text-aura-100' : 'border-void-500 text-parchment-400 hover:border-brass-500/50'}`}>
            {f.name}
          </button>
        ))}
      </div>

      <div className="flex items-center justify-between gap-1 border-b border-void-600 px-2 py-1.5">
        <nav className="flex min-w-0 flex-wrap items-center gap-0.5 text-xs">
          {crumbs.map((c, i) => {
            const p = crumbs.slice(0, i + 1).join('/');
            return (
              <span key={p} className="flex items-center" {...dragProps(p)}>
                {i > 0 && <span className="mx-0.5 text-void-500">/</span>}
                <button onClick={() => setFolder(p)} className={`truncate rounded px-1 ${i === crumbs.length - 1 ? 'text-brass-200' : 'text-aether-300 hover:text-aether-100'} ${dragOver === p ? 'bg-aether-700/40' : ''}`}>{c}</button>
              </span>
            );
          })}
        </nav>
        <button onClick={toggleInspect} title="Show opening lines of each .md file"
          className={`shrink-0 rounded border px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider ${inspect ? 'border-aether-400 bg-aether-700/30 text-aether-100' : 'border-void-500 text-parchment-400 hover:text-parchment-200'}`}>
          {inspect ? '◉' : '○'} Preview
        </button>
      </div>

      <div className="flex flex-wrap gap-1 border-b border-void-600 px-2 py-1.5">
        <button className="btn-primary btn-sm" onClick={() => onNewDoc(folder || stage)}>＋ Scene (.md)</button>
        <button className="btn btn-sm" onClick={() => onNewFolder(folder || stage)}>＋ Folder</button>
        <button className="btn btn-sm" onClick={() => onImport(folder || stage)} title="Import .md, .txt, .html, or .json">⇪ Import</button>
        <button className="btn-brass btn-sm" onClick={() => onCompile(folder || stage)} title="Compile folder into Manuscript DOCX or other formats">⎘ Compile</button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {node?.folders.map((f) => (
          <div key={f.path} draggable onDragStart={(e) => e.dataTransfer.setData('text/zdoc-path', f.path)} {...dragProps(f.path)}
            className={`group mb-1 flex items-center justify-between rounded border px-2 py-1.5 ${dragOver === f.path ? 'border-aether-400 bg-aether-700/20' : 'border-void-600 bg-void-900/60 hover:border-brass-500/40'}`}>
            <button onClick={() => setFolder(f.path)} className="flex min-w-0 items-center gap-2 text-left text-sm text-brass-200">
              <span>📁</span><span className="truncate">{f.name}</span><span className="font-mono text-[10px] text-parchment-400">{countDocs(f)}</span>
            </button>
            <span className="hidden gap-0.5 group-hover:flex">
              <button className="btn-ghost px-1 text-xs" title="Rename" onClick={() => onRename(f.path, f.name, true)}>✎</button>
              <button className="btn-ghost px-1 text-xs hover:text-ember-300" title="Move to trash" onClick={() => onDelete(f.path, f.name)}>✕</button>
            </span>
          </div>
        ))}

        {node && node.docs.length === 0 && node.folders.length === 0 && (
          <div className="mt-6 text-center text-sm text-parchment-400">
            <div className="font-display text-brass-300">{stage}</div>
            <p className="mt-1 text-xs">{STAGE_BLURBS[stage] || 'Empty folder.'}</p>
            <button className="btn-primary btn-sm mt-3" onClick={() => onNewDoc(folder || stage)}>＋ First .md scene</button>
          </div>
        )}

        {node?.docs.map((d, i) => {
          const active = d.path === current;
          const gf = gitMap.get(d.path);
          return (
            <div key={d.path} draggable onDragStart={(e) => e.dataTransfer.setData('text/zdoc-path', d.path)}
              className={`group mb-1 cursor-pointer rounded border px-2 py-1.5 transition ${active ? 'border-aura-400/70 bg-aura-800/30 shadow-aura' : 'border-void-600 bg-void-900/40 hover:border-aether-400/40'}`}
              onClick={() => onOpen(d.path)}>
              <div className="flex items-center justify-between gap-1.5">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: STATUS_COLORS[d.status] || '#636b9a' }} title={d.status} />
                  <span className={`truncate text-sm ${active ? 'text-white' : 'text-parchment-100'}`}>{d.title}</span>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {gf && (
                    <span
                      title={gf.untracked ? 'Untracked in Git' : gf.staged ? 'Staged in Git' : 'Modified in Git'}
                      className={`rounded px-1 font-mono text-[9px] font-semibold ${
                        gf.untracked ? 'bg-aether-700/40 text-aether-200' : gf.staged ? 'bg-verdigris-500/25 text-verdigris-300' : 'bg-brass-600/35 text-brass-200'
                      }`}
                    >
                      {gf.untracked ? 'NEW' : gf.staged ? 'STG' : 'MOD'}
                    </span>
                  )}
                  <span className="font-mono text-[10px] text-parchment-400">{d.words}w</span>
                </div>
              </div>
              {(d.label || inspect) && (
                <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-parchment-400">
                  {d.label && <span className="rounded bg-brass-700/40 px-1 text-brass-200">{d.label}</span>}
                  {inspect && <span>{d.status} · {relTime(d.updated)}</span>}
                </div>
              )}
              {inspect && (
                <div className="mt-1 border-l-2 border-void-500 pl-2 font-serif text-[13px] leading-snug text-parchment-300">
                  {d.synopsis ? <p className="italic text-brass-200/90">{d.synopsis}</p> : null}
                  <p className="line-clamp-4 whitespace-pre-line">{d.preview || <em className="text-parchment-400/60">Empty</em>}</p>
                </div>
              )}
              <div className="mt-1 hidden gap-0.5 group-hover:flex" onClick={(e) => e.stopPropagation()}>
                <button className="btn-ghost px-1 text-[11px]" title="Move up" disabled={i === 0} onClick={() => onReorder(node, i, -1)}>▲</button>
                <button className="btn-ghost px-1 text-[11px]" title="Move down" disabled={i === node.docs.length - 1} onClick={() => onReorder(node, i, 1)}>▼</button>
                <button className="btn-ghost px-1 text-[11px]" title="Rename" onClick={() => onRename(d.path, d.title, false)}>✎</button>
                <div className="relative">
                  <button className="btn-ghost px-1 text-[11px]" title="Move to stage" onClick={() => setMenu(menu === d.path ? null : d.path)}>⇄ Stage</button>
                  {menu === d.path && (
                    <div className="absolute right-0 z-20 mt-1 w-48 rounded border border-aura-500/50 bg-void-850 py-1 shadow-aura">
                      {stages.map((s) => (
                        <button key={s} className="block w-full px-2 py-1 text-left text-xs text-parchment-200 hover:bg-aura-700/50" onClick={() => { setMenu(null); onMove(d.path, s); }}>{s}</button>
                      ))}
                    </div>
                  )}
                </div>
                <button className="btn-ghost px-1 text-[11px] hover:text-ember-300" title="Move to trash" onClick={() => onDelete(d.path, d.title)}>✕</button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
