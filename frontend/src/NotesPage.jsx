import { useEffect, useMemo, useRef, useState } from 'react';
import { api, clearSession } from './api';
import { useAuth } from './AuthContext';
import { Spinner, useDialogFocus } from './ui';

const NOTE_THEMES = [
  { id: 'default', name: 'Classic', light: '#FFFFFF', dark: '#1E293B', borderLight: '#E2E8F0', borderDark: '#334155', swatch: '#94A3B8' },
  { id: 'sky', name: 'Sky', light: '#EFF6FF', dark: '#172554', borderLight: '#BFDBFE', borderDark: '#1E40AF', swatch: '#3B82F6' },
  { id: 'amber', name: 'Amber', light: '#FFFBEB', dark: '#451A03', borderLight: '#FDE68A', borderDark: '#92400E', swatch: '#F59E0B' },
  { id: 'mint', name: 'Mint', light: '#F0FDF4', dark: '#052E16', borderLight: '#BBF7D0', borderDark: '#166534', swatch: '#10B981' },
  { id: 'lavender', name: 'Lavender', light: '#F5F3FF', dark: '#2E1065', borderLight: '#DDD6FE', borderDark: '#5B21B6', swatch: '#8B5CF6' },
  { id: 'rose', name: 'Rose', light: '#FFF1F2', dark: '#4C0519', borderLight: '#FECDD3', borderDark: '#9F1239', swatch: '#F43F5E' },
  { id: 'peach', name: 'Peach', light: '#FFF7ED', dark: '#431407', borderLight: '#FED7AA', borderDark: '#9A3412', swatch: '#F97316' },
];
const FOLDERS = ['Personal', 'Work', 'Study', 'Ideas'];
const FONT_FAMILIES = [
  { label: 'Sans', value: 'Inter, system-ui, sans-serif' },
  { label: 'Serif', value: 'Georgia, Times New Roman, serif' },
  { label: 'Mono', value: 'ui-monospace, SFMono-Regular, monospace' },
  { label: 'Display', value: '"Trebuchet MS", "Segoe UI", sans-serif' },
];
const FONT_SIZES = [
  { label: 'Small', value: '2' },
  { label: 'Normal', value: '3' },
  { label: 'Large', value: '4' },
  { label: 'Heading', value: '5' },
];
const TEXT_COLORS = ['#1e293b', '#1d4ed8', '#059669', '#d97706', '#dc2626', '#7c3aed', '#db2777', '#ffffff'];

function loadJSON(key, fallback) { try { const v = JSON.parse(localStorage.getItem(key)); return v ?? fallback; } catch { return fallback; } }
function saveJSON(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage unavailable */ } }
function safeGetItem(key) { try { return localStorage.getItem(key); } catch { return null; } }
function safeSetItem(key, value) { try { localStorage.setItem(key, value); } catch { /* storage unavailable */ } }
function formatDate(value) { if (!value) return ''; const d = new Date(value); if (Number.isNaN(d.getTime())) return ''; return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }); }
function stripHtml(html) { const doc = new DOMParser().parseFromString(html || '', 'text/html'); return (doc.body.textContent || '').trim(); }
function avatarFor(name) { return (name || 'U').trim().charAt(0).toUpperCase(); }
function themeFor(id) { return NOTE_THEMES.find((t) => t.id === id) || NOTE_THEMES[0]; }
function isLocalId(id) { return typeof id === 'string' && id.startsWith('local-'); }

const ALLOWED_TAGS = new Set(['A', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'BR', 'P', 'DIV', 'SPAN', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'PRE', 'CODE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'INPUT', 'FONT', 'MARK', 'HR']);
const ALLOWED_ATTRS = { A: ['href', 'title', 'target', 'rel'], INPUT: ['type', 'checked', 'disabled'], FONT: ['color', 'face', 'size'], '*': ['style'] };
const SAFE_STYLE_PROPS = new Set(['color', 'background-color', 'text-align', 'font-family', 'font-size', 'font-weight', 'font-style', 'text-decoration', 'text-decoration-line', 'display', 'gap', 'align-items', 'margin', 'margin-top', 'margin-bottom', 'margin-left', 'margin-right', 'padding', 'padding-top', 'padding-bottom', 'padding-left', 'padding-right', 'list-style-type']);

function sanitizeStyle(value) {
  return String(value || '')
    .split(';')
    .map((declaration) => declaration.trim())
    .filter(Boolean)
    .filter((declaration) => {
      const [rawName, ...rest] = declaration.split(':');
      const name = rawName.trim().toLowerCase();
      const styleValue = rest.join(':').trim().toLowerCase();
      if (!SAFE_STYLE_PROPS.has(name) || !styleValue) return false;
      return !/(url\s*\(|expression\s*\(|javascript:|@import|behavior\s*:)/i.test(styleValue);
    })
    .join('; ');
}

function sanitizeHtml(html) {
  if (typeof window === 'undefined' || typeof window.DOMParser === 'undefined') return stripHtml(html);
  const doc = new DOMParser().parseFromString(`<body>${html || ''}</body>`, 'text/html');
  const walk = (parent) => {
    for (const child of Array.from(parent.childNodes)) {
      if (child.nodeType === 8) { child.remove(); continue; }
      if (child.nodeType !== 1) continue;
      const tag = child.tagName;
      if (!ALLOWED_TAGS.has(tag)) {
        if (['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'LINK', 'META'].includes(tag)) {
          child.remove();
        } else {
          child.replaceWith(document.createTextNode(child.textContent || ''));
        }
        continue;
      }
      const allowedForTag = ALLOWED_ATTRS[tag] || [];
      for (const attr of Array.from(child.attributes)) {
        const name = attr.name.toLowerCase();
        if (!allowedForTag.includes(name) && !ALLOWED_ATTRS['*'].includes(name)) {
          child.removeAttribute(attr.name);
          continue;
        }
        if (name === 'style') {
          const safeStyle = sanitizeStyle(attr.value);
          if (safeStyle) child.setAttribute('style', safeStyle);
          else child.removeAttribute('style');
        }
        if (name === 'href') {
          const href = attr.value.trim();
          if (/^(https?:|mailto:|#|\/)/i.test(href)) {
            child.setAttribute('rel', 'noopener noreferrer');
            child.setAttribute('target', '_blank');
          } else {
            child.removeAttribute('href');
          }
        }
        if (name === 'type' && tag === 'INPUT' && attr.value.toLowerCase() !== 'checkbox') {
          child.removeAttribute('type');
        }
      }
      walk(child);
    }
  };
  walk(doc.body);
  return doc.body.innerHTML;
}

function normalizeNote(note) {
  return { ...note, content: note.content ?? '', updated_at: note.updated_at || note.created_at || new Date().toISOString() };
}

function mergeNoteMetadata(remoteNote, localNote) {
  const pendingUpdate = localNote?.pending === 'update';
  return {
    ...localNote,
    ...remoteNote,
    title: pendingUpdate ? localNote.title : (remoteNote.title ?? localNote?.title ?? 'Untitled note'),
    content: pendingUpdate ? localNote.content : (remoteNote.content ?? localNote?.content ?? ''),
    theme: localNote?.theme ?? remoteNote.theme ?? 'default',
    folder: localNote?.folder ?? remoteNote.folder ?? 'Personal',
    pinned: pendingUpdate ? localNote.pinned : (localNote?.pinned ?? remoteNote.pinned ?? false),
    starred: pendingUpdate ? localNote.starred : (localNote?.starred ?? remoteNote.starred ?? false),
    archived: pendingUpdate ? localNote.archived : (localNote?.archived ?? remoteNote.archived ?? false),
    trashed: pendingUpdate ? localNote.trashed : (localNote?.trashed ?? remoteNote.trashed ?? false),
    localOnly: false,
    synced: !pendingUpdate,
    pending: pendingUpdate ? 'update' : null,
    updated_at: pendingUpdate ? (localNote.updated_at || remoteNote.updated_at) : (remoteNote.updated_at || localNote?.updated_at || new Date().toISOString()),
  };
}

function mergeRemoteNotes(remoteNotes, prevNotes) {
  const prevById = new Map(prevNotes.map((note) => [note.id, note]));
  const remoteIds = new Set(remoteNotes.map((note) => note.id));
  const merged = remoteNotes.map((note) => mergeNoteMetadata(note, prevById.get(note.id)));
  const pendingExtras = prevNotes.filter((note) => !remoteIds.has(note.id) && (note.localOnly || note.pending));
  return [...pendingExtras, ...merged];
}

function mergeCachedNotes(cachedNotes, prevNotes) {
  if (!prevNotes.length) return cachedNotes;
  const prevIds = new Set(prevNotes.map((note) => note.id));
  const missing = cachedNotes.filter((note) => !prevIds.has(note.id));
  return missing.length ? [...prevNotes, ...missing] : prevNotes;
}
function Icon({ children, className = 'h-5 w-5' }) { return <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>; }

function ColorSwatches({ value, onChange, small = false }) {
  return (
    <div className={`flex flex-wrap ${small ? 'gap-1.5' : 'gap-2'}`}>
      {NOTE_THEMES.map((t) => (
        <button key={t.id} type="button" title={t.name} onClick={() => onChange(t.id)} className={`${small ? 'h-5 w-5' : 'h-6 w-6'} rounded-full border-2 transition ${value === t.id ? 'scale-110 border-white ring-2 ring-slate-900 ring-offset-2 ring-offset-white dark:ring-white dark:ring-offset-slate-800' : 'border-white/80 hover:scale-105'}`} style={{ background: t.swatch, boxShadow: 'inset 0 0 0 1px rgba(15,23,42,0.18)' }} aria-label={`Set color ${t.name}`} />
      ))}
    </div>
  );
}

function NoteEditorModal({ open, initial, onClose, onSave, saving }) {
  const editorRef = useRef(null);
  const dialogRef = useRef(null);
  const [title, setTitle] = useState('');
  const [theme, setTheme] = useState('default');
  const [folder, setFolder] = useState('Personal');
  const [pinned, setPinned] = useState(false);
  const [err, setErr] = useState('');

  useDialogFocus({ open, onClose, containerRef: dialogRef });

  useEffect(() => {
    if (!open) return;
    setTitle(initial?.title || ''); setTheme(initial?.theme || 'default'); setFolder(initial?.folder || 'Personal'); setPinned(!!initial?.pinned); setErr('');
    const html = initial?.content || '';
    requestAnimationFrame(() => { if (editorRef.current) editorRef.current.innerHTML = html; });
  }, [open, initial]);
  if (!open) return null;
  const cmd = (command, value = null) => { document.execCommand(command, false, value); editorRef.current?.focus(); };
  const insertChecklist = () => { document.execCommand('insertHTML', false, '<div style="display:flex;gap:8px;align-items:flex-start;margin:4px 0;"><input type="checkbox" style="margin-top:4px" /><span>Checklist item</span></div>'); editorRef.current?.focus(); };
  const submit = (e) => { e.preventDefault(); const content = editorRef.current?.innerHTML?.trim() || ''; if (!title.trim()) { setErr('Please add a title.'); return; } onSave({ title: title.trim(), content, theme, folder, pinned }); };
  const toolBtn = 'rounded-lg border border-slate-200/80 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={initial ? 'Edit note' : 'Create note'}>
      <div className="absolute inset-0 bg-slate-950/45 backdrop-blur-[2px]" onClick={onClose} />
      <div ref={dialogRef} tabIndex={-1} className="relative flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200/80 px-5 py-4 dark:border-slate-800 sm:px-6">
          <div><h2 className="text-xl font-semibold text-slate-900 dark:text-white">{initial ? 'Edit note' : 'Create a new note'}</h2><p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Write, format, and style your note.</p></div>
          <button type="button" onClick={onClose} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label="Close"><Icon><path d="M6 6l12 12M18 6 6 18"/></Icon></button>
        </div>
        <form onSubmit={submit} className="overflow-y-auto px-5 py-5 sm:px-6">
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Note title" aria-label="Note title" aria-required="true" aria-invalid={!!err} aria-describedby={err ? 'note-title-error' : undefined} aria-errormessage={err ? 'note-title-error' : undefined} className="w-full border-0 bg-transparent text-2xl font-bold tracking-tight text-slate-900 placeholder:text-slate-300 outline-none dark:text-white dark:placeholder:text-slate-600 sm:text-3xl" />
          {err ? <p id="note-title-error" className="mt-2 text-sm text-red-600">{err}</p> : null}
          <div className="mt-5 rounded-xl border border-slate-200/80 bg-slate-50/80 p-3 dark:border-slate-800 dark:bg-slate-800/50">
            <div className="flex flex-wrap items-center gap-2">
              <select onChange={(e) => cmd('fontName', e.target.value)} defaultValue="" className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 outline-none focus:border-blue-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"><option value="" disabled>Font</option>{FONT_FAMILIES.map((f) => <option key={f.label} value={f.value}>{f.label}</option>)}</select>
              <select onChange={(e) => cmd('fontSize', e.target.value)} defaultValue="3" className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 outline-none focus:border-blue-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">{FONT_SIZES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</select>
              <span className="mx-1 hidden h-5 w-px bg-slate-200 dark:bg-slate-700 sm:block" />
              <button type="button" className={toolBtn} onClick={() => cmd('bold')}><span className="font-bold">B</span></button>
              <button type="button" className={toolBtn} onClick={() => cmd('italic')}><span className="italic">I</span></button>
              <button type="button" className={toolBtn} onClick={() => cmd('underline')}><span className="underline">U</span></button>
              <button type="button" className={toolBtn} onClick={() => cmd('strikeThrough')}><span className="line-through">S</span></button>
              <button type="button" className={toolBtn} onClick={() => cmd('hiliteColor', '#FEF08A')}>Highlight</button>
              <span className="mx-1 hidden h-5 w-px bg-slate-200 dark:bg-slate-700 sm:block" />
              <div className="flex items-center gap-1.5 pl-1"><span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Color</span>{TEXT_COLORS.map((c) => (<button key={c} type="button" onClick={() => cmd('foreColor', c)} className="h-5 w-5 rounded-full border border-slate-300 transition hover:scale-110" style={{ background: c }} aria-label={`Text color ${c}`} />))}</div>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button type="button" className={toolBtn} onClick={() => cmd('justifyLeft')}>Left</button>
              <button type="button" className={toolBtn} onClick={() => cmd('justifyCenter')}>Center</button>
              <button type="button" className={toolBtn} onClick={() => cmd('justifyRight')}>Right</button>
              <button type="button" className={toolBtn} onClick={() => cmd('justifyFull')}>Justify</button>
              <span className="mx-1 hidden h-5 w-px bg-slate-200 dark:bg-slate-700 sm:block" />
              <button type="button" className={toolBtn} onClick={() => cmd('insertUnorderedList')}>• Bullet</button>
              <button type="button" className={toolBtn} onClick={() => cmd('insertOrderedList')}>1. Numbered</button>
              <button type="button" className={toolBtn} onClick={insertChecklist}>☑ Checklist</button>
              <button type="button" className={toolBtn} onClick={() => cmd('formatBlock', 'blockquote')}>Quote</button>
              <button type="button" className={toolBtn} onClick={() => cmd('formatBlock', 'pre')}>{'</>'} Code</button>
              <button type="button" className={toolBtn} onClick={() => cmd('removeFormat')}>Clear</button>
            </div>
          </div>
          <div className="mt-4"><div ref={editorRef} contentEditable suppressContentEditableWarning data-placeholder="Write your note here... Use the toolbar to format text, add lists, and highlight ideas." className="note-editor-content min-h-[260px] w-full rounded-xl border border-slate-200/80 bg-white px-4 py-4 text-[15px] leading-7 text-slate-800 outline-none transition focus:border-[#2563EB] focus:ring-4 focus:ring-blue-500/10 dark:border-slate-800 dark:bg-[#0F172A] dark:text-slate-100" /></div>
          <div className="mt-5 grid gap-5 border-t border-slate-200/80 pt-5 dark:border-slate-800 sm:grid-cols-2">
            <div><p className="mb-2 text-sm font-medium text-slate-700 dark:text-slate-200">Note card color</p><ColorSwatches value={theme} onChange={setTheme} /></div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block"><span className="mb-2 block text-sm font-medium text-slate-700 dark:text-slate-200">Folder</span><select value={folder} onChange={(e) => setFolder(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-700 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">{FOLDERS.map((f) => <option key={f} value={f}>{f}</option>)}</select></label>
              <label className="flex items-center gap-3 self-end rounded-lg border border-slate-200/80 px-3 py-2.5 text-sm text-slate-700 dark:border-slate-700 dark:text-slate-200"><input type="checkbox" checked={pinned} onChange={(e) => setPinned(e.target.checked)} className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500" />Pin this note</label>
            </div>
          </div>
          <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <button type="button" onClick={onClose} className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700">Cancel</button>
            <button type="submit" disabled={saving} className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#2563EB] px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-[#1D4ED8] disabled:opacity-70">{saving ? <><Spinner className="h-4 w-4 text-white" /> Saving...</> : (initial ? 'Save Changes' : 'Save Note')}</button>
          </div>
        </form>
      </div>
    </div>
  );
}
function ProfileModal({ open, onClose, profile, onSave, onLogout }) {
  const [draft, setDraft] = useState(profile);
  const dialogRef = useRef(null);
  useDialogFocus({ open, onClose, containerRef: dialogRef });
  useEffect(() => { if (open) setDraft(profile); }, [open, profile]);
  if (!open) return null;
  const set = (k) => (e) => setDraft((p) => ({ ...p, [k]: e.target.value }));
  const onAvatar = (e) => { const file = e.target.files?.[0]; if (!file) return; const reader = new FileReader(); reader.onload = () => setDraft((p) => ({ ...p, avatar: String(reader.result || '') })); reader.readAsDataURL(file); };
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Edit profile">
      <div className="absolute inset-0 bg-slate-950/45 backdrop-blur-[2px]" onClick={onClose} />
      <div ref={dialogRef} tabIndex={-1} className="relative w-full max-w-lg rounded-2xl border border-slate-200/80 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-start justify-between gap-4">
          <div><h2 className="text-xl font-semibold text-slate-900 dark:text-white">Edit profile</h2><p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Update how you appear in CloudNotes.</p></div>
          <button type="button" onClick={onClose} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label="Close"><Icon><path d="M6 6l12 12M18 6 6 18"/></Icon></button>
        </div>
        <div className="mt-6 flex items-center gap-4">
          <div className="flex h-16 w-16 items-center justify-center overflow-hidden rounded-full bg-indigo-100 text-xl font-semibold text-indigo-700 dark:bg-indigo-900/50 dark:text-indigo-200">{draft.avatar ? <img src={draft.avatar} alt="Avatar preview" className="h-full w-full object-cover" /> : avatarFor(draft.name)}</div>
          <div><label className="inline-flex cursor-pointer items-center rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">Change photo<input type="file" accept="image/*" className="hidden" onChange={onAvatar} /></label>{draft.avatar ? <button type="button" onClick={() => setDraft((p) => ({ ...p, avatar: '' }))} className="ml-3 text-sm text-slate-500 hover:text-red-600">Remove</button> : null}</div>
        </div>
        <div className="mt-5 grid gap-4">
          <label className="block"><span className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-200">Full name</span><input value={draft.name} onChange={set('name')} aria-required="true" className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10 dark:border-slate-700 dark:bg-slate-800 dark:text-white" /></label>
          <label className="block"><span className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-200">Email</span><input value={draft.email} onChange={set('email')} type="email" aria-required="true" className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10 dark:border-slate-700 dark:bg-slate-800 dark:text-white" /></label>
          <label className="block"><span className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-200">Bio</span><textarea value={draft.bio} onChange={set('bio')} rows={3} placeholder="A little about you" className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10 dark:border-slate-700 dark:bg-slate-800 dark:text-white" /></label>
          <label className="block"><span className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-200">New password <span className="font-normal text-slate-400">(local demo)</span></span><input value={draft.password || ''} onChange={set('password')} type="password" placeholder="Leave blank to keep current" className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10 dark:border-slate-700 dark:bg-slate-800 dark:text-white" /></label>
        </div>
        <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
          <button type="button" onClick={onLogout} className="text-sm font-medium text-red-600 hover:text-red-700">Log out</button>
          <div className="flex gap-3">
            <button type="button" onClick={onClose} className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">Cancel</button>
            <button type="button" onClick={() => onSave(draft)} className="rounded-xl bg-[#2563EB] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1D4ED8]">Save profile</button>
          </div>
        </div>
      </div>
    </div>
  );
}

function NoteCard({ note, isDark, view, onOpen, onEdit, onDelete, onTogglePin, onToggleStar, onDuplicate, onChangeColor }) {
  const t = themeFor(note.theme);
  const bg = isDark ? t.dark : t.light;
  const border = isDark ? t.borderDark : t.borderLight;
  const [showPalette, setShowPalette] = useState(false);
  const isList = view === 'list';
  const preview = stripHtml(note.content || '');
  return (
    <article onClick={() => { setShowPalette(false); onOpen(note); }} className={`group relative flex cursor-pointer rounded-2xl border p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition duration-200 hover:-translate-y-0.5 hover:shadow-[0_10px_24px_rgba(15,23,42,0.08)] ${isList ? 'flex-col gap-4 sm:flex-row sm:items-start' : 'flex-col'}`} style={{ background: bg, borderColor: border }}>
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2">
            {note.pinned ? <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300" title="Pinned"><Icon className="h-3.5 w-3.5"><path d="m9 4 1 1v4l-2 2v1h3.5v5l.5 1 .5-1v-5H16v-1l-2-2V5l1-1z"/></Icon></span> : null}
            <h3 className="truncate text-base font-semibold text-slate-900 dark:text-slate-100"><button type="button" onClick={(e) => { e.stopPropagation(); setShowPalette(false); onOpen(note); }} className="max-w-full truncate text-left transition hover:underline focus:outline-none focus-visible:underline" aria-label={`Open note: ${note.title || 'Untitled note'}`}>{note.title || 'Untitled note'}</button></h3>
          </div>
          <button type="button" onClick={(e) => { e.stopPropagation(); onToggleStar(note.id); }} className={`shrink-0 rounded-lg p-1.5 transition ${note.starred ? 'text-amber-500' : 'text-slate-400 hover:text-amber-500'}`} aria-label={note.starred ? 'Unstar note' : 'Star note'}>
            <Icon className="h-4 w-4"><path d="m12 17 5 3-1.2-5.6L20 10l-5.8-.5L12 4 9.8 9.5 4 10l4.2 4.4L7 20z" fill={note.starred ? 'currentColor' : 'none'} /></Icon>
          </button>
        </div>
        <div className={`note-card-preview mt-3 text-sm leading-6 text-slate-600 dark:text-slate-300 ${isList ? 'line-clamp-2 sm:line-clamp-2' : 'line-clamp-5'}`}>{preview || <span className="opacity-60">No content yet.</span>}</div>
        <div className="mt-4 flex flex-wrap items-center gap-2 text-[11px] font-medium text-slate-500 dark:text-slate-400">
          <span className="rounded-full bg-black/5 px-2.5 py-1 dark:bg-white/10">{note.folder || 'Personal'}</span>
          <span>{formatDate(note.updated_at || note.created_at) || 'Just now'}</span>
          {note.localOnly ? <span className="rounded-full bg-amber-50 px-2 py-1 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300">Local draft</span> : null}
        </div>
      </div>
      <div onClick={(e) => e.stopPropagation()} className={`flex items-center justify-between gap-2 border-black/5 pt-3 dark:border-white/10 ${isList ? 'border-t sm:w-[220px] sm:shrink-0 sm:flex-col sm:items-end sm:justify-center sm:border-t-0 sm:pt-0' : 'mt-4 border-t'}`}>
        <div className="relative flex items-center gap-1">
          <button type="button" onClick={() => setShowPalette((v) => !v)} className="rounded-lg p-2 text-slate-500 hover:bg-black/5 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white" aria-label="Change note color" title="Change color"><Icon className="h-4 w-4"><circle cx="13.5" cy="6.5" r=".5" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".5" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".5" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".5" fill="currentColor"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z"/></Icon></button>
          <button type="button" onClick={() => onTogglePin(note.id)} className={`rounded-lg p-2 hover:bg-black/5 dark:hover:bg-white/10 ${note.pinned ? 'text-amber-600' : 'text-slate-500 dark:text-slate-400'}`} aria-label="Pin note" title="Pin"><Icon className="h-4 w-4"><path d="m9 4 1 1v4l-2 2v1h3.5v5l.5 1 .5-1v-5H16v-1l-2-2V5l1-1z"/></Icon></button>
          <button type="button" onClick={() => onEdit(note)} className="rounded-lg p-2 text-slate-500 hover:bg-black/5 hover:text-[#2563EB] dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-blue-300" aria-label="Edit note" title="Edit"><Icon className="h-4 w-4"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 1 1 3 3L7 19l-4 1 1-4Z"/></Icon></button>
          <button type="button" onClick={() => onDuplicate(note)} className="rounded-lg p-2 text-slate-500 hover:bg-black/5 dark:text-slate-400 dark:hover:bg-white/10" aria-label="Duplicate note" title="Duplicate"><Icon className="h-4 w-4"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></Icon></button>
          <button type="button" onClick={() => onDelete(note)} className="rounded-lg p-2 text-slate-500 hover:bg-red-50 hover:text-red-600 dark:text-slate-400 dark:hover:bg-red-950/40 dark:hover:text-red-400" aria-label="Delete note" title="Delete"><Icon className="h-4 w-4"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></Icon></button>
          {showPalette && (<div className="absolute bottom-11 left-0 z-10 rounded-xl border border-slate-200 bg-white p-2 shadow-lg dark:border-slate-700 dark:bg-slate-800"><ColorSwatches value={note.theme} onChange={(c) => { onChangeColor(note.id, c); setShowPalette(false); }} small /></div>)}
        </div>
      </div>
    </article>
  );
}
function NoteReaderModal({ note, isDark, onClose, onEdit, onDelete, onTogglePin, onToggleStar, onDuplicate, onChangeColor }) {
  const dialogRef = useRef(null);
  useDialogFocus({ open: !!note, onClose, containerRef: dialogRef });
  if (!note) return null;

  const t = themeFor(note.theme);
  const bg = isDark ? t.dark : t.light;
  const border = isDark ? t.borderDark : t.borderLight;
  const safeContent = sanitizeHtml(note.content || '');
  const actionBtn = 'inline-flex items-center gap-1.5 rounded-lg border border-black/5 bg-white/70 px-2.5 py-1.5 text-xs font-semibold text-slate-600 transition hover:bg-white dark:border-white/10 dark:bg-white/10 dark:text-slate-200 dark:hover:bg-white/15';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={`View note: ${note.title || 'Untitled note'}`}>
      <div className="absolute inset-0 bg-slate-950/45 backdrop-blur-[2px]" onClick={onClose} />
      <div ref={dialogRef} tabIndex={-1} className="relative flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border shadow-2xl" style={{ background: bg, borderColor: border }}>
        <div className="flex items-start justify-between gap-4 border-b border-black/5 px-5 py-4 dark:border-white/10 sm:px-6">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium text-slate-500 dark:text-slate-400">
              <span className="rounded-full bg-black/5 px-2.5 py-1 dark:bg-white/10">{note.folder || 'Personal'}</span>
              <span>{formatDate(note.updated_at || note.created_at) || 'Just now'}</span>
              {note.localOnly ? <span className="rounded-full bg-amber-50 px-2 py-1 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300">Local note</span> : null}
            </div>
            <h2 className="mt-2 break-words text-xl font-semibold tracking-tight text-slate-900 dark:text-white sm:text-2xl">{note.title || 'Untitled note'}</h2>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-2 text-slate-500 transition hover:bg-black/5 dark:text-slate-400 dark:hover:bg-white/10" aria-label="Close note view"><Icon><path d="M6 6l12 12M18 6 6 18"/></Icon></button>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-b border-black/5 px-5 py-2.5 dark:border-white/10 sm:px-6">
          <button type="button" onClick={() => onToggleStar(note.id)} aria-pressed={!!note.starred} className={`${actionBtn} ${note.starred ? 'text-amber-600 dark:text-amber-300' : ''}`}>
            <Icon className="h-3.5 w-3.5"><path d="m12 17 5 3-1.2-5.6L20 10l-5.8-.5L12 4 9.8 9.5 4 10l4.2 4.4L7 20z" fill={note.starred ? 'currentColor' : 'none'} /></Icon>
            {note.starred ? 'Starred' : 'Star'}
          </button>
          <button type="button" onClick={() => onTogglePin(note.id)} aria-pressed={!!note.pinned} className={`${actionBtn} ${note.pinned ? 'text-amber-600 dark:text-amber-300' : ''}`}>
            <Icon className="h-3.5 w-3.5"><path d="m9 4 1 1v4l-2 2v1h3.5v5l.5 1 .5-1v-5H16v-1l-2-2V5l1-1z" fill={note.pinned ? 'currentColor' : 'none'} /></Icon>
            {note.pinned ? 'Pinned' : 'Pin'}
          </button>
          <button type="button" onClick={() => onDuplicate(note)} className={actionBtn}>
            <Icon className="h-3.5 w-3.5"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></Icon>
            Duplicate
          </button>
          <button type="button" onClick={() => onDelete(note)} className="inline-flex items-center gap-1.5 rounded-lg border border-red-200/70 bg-red-50/80 px-2.5 py-1.5 text-xs font-semibold text-red-600 transition hover:bg-red-50 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-950/50">
            <Icon className="h-3.5 w-3.5"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></Icon>
            Delete
          </button>
          <div className="ml-auto flex items-center gap-2">
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Color</span>
            <ColorSwatches value={note.theme} onChange={(color) => onChangeColor(note.id, color)} small />
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6 sm:py-6">
          {safeContent ? (
            <div className="note-editor-content break-words text-[15px] leading-7 text-slate-800 dark:text-slate-100" dangerouslySetInnerHTML={{ __html: safeContent }} />
          ) : (
            <p className="text-sm text-slate-500 dark:text-slate-400">No content yet. Use Edit note to add something.</p>
          )}
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-black/5 px-5 py-3 dark:border-white/10 sm:px-6">
          <button type="button" onClick={onClose} className="rounded-xl border border-slate-300/80 bg-white/80 px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700">Close</button>
          <button type="button" onClick={() => onEdit(note)} className="rounded-xl bg-[#2563EB] px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-[#1D4ED8]">Edit note</button>
        </div>
      </div>
    </div>
  );
}

export function NotesPage() {
  const { user, logout, updateProfile } = useAuth();
  const userCacheId = user?.id || user?.email || 'guest';
  const profileKey = `cloudnotes_profile_${user?.email || 'guest'}`;
  const notesKey = `cloudnotes_notes_${userCacheId}`;
  const themeKey = 'cloudnotes_theme';

  const [profile, setProfile] = useState(() => loadJSON(profileKey, { name: user?.username || 'User', email: user?.email || '', bio: 'Capturing ideas, one note at a time.', avatar: '', password: '' }));
  const [notes, setNotes] = useState(() => {
    const cached = loadJSON(notesKey, null);
    if (Array.isArray(cached)) return cached;
    const legacyKey = user?.email ? `cloudnotes_notes_${user.email}` : null;
    if (legacyKey && legacyKey !== notesKey) {
      const legacy = loadJSON(legacyKey, null);
      if (Array.isArray(legacy)) { saveJSON(notesKey, legacy); return legacy; }
    }
    return [];
  });
  const hydratedNotesKey = useRef(notesKey);
  const editorSessionRef = useRef(0);
  const flushingRef = useRef(false);
  const deleteDialogRef = useRef(null);
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine === false : false));
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');
  const [query, setQuery] = useState('');
  const [activeNav, setActiveNav] = useState('all');
  const [viewMode, setViewMode] = useState(() => safeGetItem('cloudnotes_view') || 'grid');
  const [darkMode, setDarkMode] = useState(() => safeGetItem(themeKey) === 'dark');
  const [editor, setEditor] = useState({ open: false, note: null, session: null });
  const [readerId, setReaderId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [showProfile, setShowProfile] = useState(false);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const profileMenuRef = useRef(null);

  useDialogFocus({ open: !!confirmDelete, onClose: () => setConfirmDelete(null), containerRef: deleteDialogRef });

  useEffect(() => { saveJSON(profileKey, profile); }, [profile, profileKey]);
  useEffect(() => {
    if (hydratedNotesKey.current !== notesKey) return;
    saveJSON(notesKey, notes);
  }, [notes, notesKey]);
  useEffect(() => { document.documentElement.classList.toggle('dark', darkMode); safeSetItem(themeKey, darkMode ? 'dark' : 'light'); }, [darkMode]);
  useEffect(() => { safeSetItem('cloudnotes_view', viewMode); }, [viewMode]);
  useEffect(() => { if (!notice) return; const t = setTimeout(() => setNotice(''), 2800); return () => clearTimeout(t); }, [notice]);
  useEffect(() => { const onDoc = (e) => { if (profileMenuRef.current && !profileMenuRef.current.contains(e.target)) setShowProfileMenu(false); }; document.addEventListener('mousedown', onDoc); return () => document.removeEventListener('mousedown', onDoc); }, []);
  useEffect(() => {
    const goOnline = () => setOffline(false);
    const goOffline = () => setOffline(true);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => { window.removeEventListener('online', goOnline); window.removeEventListener('offline', goOffline); };
  }, []);
  useEffect(() => {
    setProfile((p) => ({ ...p, name: user?.username || p.name || 'User', email: user?.email || p.email || '', avatar: user?.avatar ?? p.avatar ?? '', bio: user?.bio ?? p.bio ?? '' }));
  }, [user?.username, user?.email, user?.avatar, user?.bio]);

  useEffect(() => {
    let active = true;
    const keyChanged = hydratedNotesKey.current !== notesKey;
    hydratedNotesKey.current = notesKey;
    (async () => {
      setLoading(true); setActionError('');
      const cached = loadJSON(notesKey, []);
      const local = Array.isArray(cached) ? cached : [];
      if (active) setNotes((prev) => (keyChanged ? local : mergeCachedNotes(local, prev)));
      try {
        const data = await api.getNotes();
        const remote = (Array.isArray(data.notes) ? data.notes : []).map(normalizeNote);
        if (active) setNotes((prev) => mergeRemoteNotes(remote, prev));
      } catch (err) {
        if (err.status === 401 || err.status === 403) { clearSession(); logout(); return; }
      } finally { if (active) setLoading(false); }
    })();
    return () => { active = false; };
  }, [logout, notesKey]);

  useEffect(() => {
    if (loading || offline) return;
    const pendingNotes = notes.filter((n) => n.pending && !n.trashed);
    if (!pendingNotes.length || flushingRef.current) return;
    flushingRef.current = true;
    (async () => {
      try {
        for (const note of pendingNotes) {
          try {
            if (note.pending === 'create' || note.localOnly || isLocalId(note.id)) {
              const data = await api.createNote({ title: note.title, content: note.content });
              const remoteId = data.note?.id || data.noteId;
              setNotes((prev) => prev.map((n) => (n.id === note.id
                ? { ...n, ...(remoteId ? { id: remoteId } : {}), localOnly: !remoteId, synced: !!remoteId, pending: remoteId ? null : 'create' }
                : n)));
            } else if (note.pending === 'update') {
              await api.updateNote(note.id, { title: note.title, content: note.content });
              setNotes((prev) => prev.map((n) => (n.id === note.id ? { ...n, pending: null, synced: true } : n)));
            }
          } catch { /* keep this note pending and retry on the next reconnect */ }
        }
      } finally { flushingRef.current = false; }
    })();
  }, [notes, loading, offline]);

  const syncStatus = useMemo(() => {
    if (loading) return { state: 'syncing', message: 'Syncing notes...' };
    const unsynced = notes.filter((n) => n.localOnly || n.pending).length;
    if (unsynced) return { state: 'local', message: `${unsynced} note${unsynced > 1 ? 's' : ''} saved locally` };
    if (offline) return { state: 'local', message: 'Offline - working locally' };
    return { state: 'synced', message: 'All notes synced' };
  }, [notes, loading, offline]);


  const counts = useMemo(() => ({ all: notes.filter((n) => !n.trashed && !n.archived).length, starred: notes.filter((n) => n.starred && !n.trashed).length, archive: notes.filter((n) => n.archived && !n.trashed).length, trash: notes.filter((n) => n.trashed).length, local: notes.filter((n) => n.localOnly).length }), [notes]);
  const visibleNotes = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = [...notes];
    if (activeNav === 'all') list = list.filter((n) => !n.trashed && !n.archived);
    else if (activeNav === 'starred') list = list.filter((n) => n.starred && !n.trashed);
    else if (activeNav === 'archive') list = list.filter((n) => n.archived && !n.trashed);
    else if (activeNav === 'trash') list = list.filter((n) => n.trashed);
    else if (activeNav.startsWith('folder:')) { const folder = activeNav.slice(7); list = list.filter((n) => n.folder === folder && !n.trashed && !n.archived); }
    if (q) list = list.filter((n) => (n.title || '').toLowerCase().includes(q) || stripHtml(n.content || '').toLowerCase().includes(q) || (n.folder || '').toLowerCase().includes(q));
    list.sort((a, b) => { if (!!b.pinned !== !!a.pinned) return Number(!!b.pinned) - Number(!!a.pinned); return new Date(b.updated_at || b.created_at || 0) - new Date(a.updated_at || a.created_at || 0); });
    return list;
  }, [notes, query, activeNav]);
  const activeTitle = ({ all: 'All Notes', starred: 'Favorites', archive: 'Archive', trash: 'Trash' }[activeNav]) || (activeNav.startsWith('folder:') ? activeNav.slice(7) : 'Notes');
  const readerNote = readerId ? notes.find((n) => n.id === readerId) || null : null;

  function patchNote(id, patch) { setNotes((prev) => prev.map((n) => (n.id === id ? { ...n, ...patch, updated_at: new Date().toISOString() } : n))); }
  function openEditor(note) { editorSessionRef.current += 1; setReaderId(null); setEditor({ open: true, note, session: editorSessionRef.current }); }
  function closeEditor() { editorSessionRef.current += 1; setEditor({ open: false, note: null, session: null }); }
  function requestDelete(note) { setReaderId(null); setConfirmDelete(note); }
  function changeNoteColor(id, color) { patchNote(id, { theme: color }); setNotice('Note color updated.'); }

  async function handleSave(payload) {
    const session = editor.session;
    setSaving(true); setActionError('');
    try {
      if (editor.note) {
        const target = editor.note;
        const unsyncedDraft = target.localOnly || target.pending === 'create' || isLocalId(target.id);
        let patch = { ...payload, pending: unsyncedDraft ? 'create' : null, localOnly: unsyncedDraft, synced: false };
        if (!unsyncedDraft) {
          try {
            await api.updateNote(target.id, { title: payload.title, content: payload.content });
            patch = { ...payload, pending: null, localOnly: false, synced: true };
          } catch {
            patch = { ...payload, pending: 'update', localOnly: false, synced: false };
          }
        }
        if (editorSessionRef.current === session) {
          patchNote(target.id, patch);
          setNotice(patch.synced ? 'Note saved.' : 'Changes saved on this device.');
          closeEditor();
        }
      } else {
        let created; let localOnly = false; let pending = null;
        try {
          const data = await api.createNote({ title: payload.title, content: payload.content });
          created = normalizeNote({ ...(data.note || {}), id: data.note?.id || data.noteId || `local-${Date.now()}`, title: payload.title, content: payload.content, created_at: data.note?.created_at || new Date().toISOString() });
        } catch {
          localOnly = true;
          pending = 'create';
          created = normalizeNote({ id: `local-${Date.now()}`, title: payload.title, content: payload.content, created_at: new Date().toISOString() });
        }
        if (editorSessionRef.current === session) {
          setNotes((prev) => [{ ...created, ...payload, theme: payload.theme || 'default', folder: payload.folder || 'Personal', pinned: !!payload.pinned, starred: false, archived: false, trashed: false, localOnly, synced: !localOnly, pending, updated_at: new Date().toISOString() }, ...prev]);
          setNotice(localOnly ? 'Note saved on this device.' : 'Note created.');
          closeEditor();
        }
      }
    } catch (err) {
      setActionError(err?.message || 'Could not save the note. Please try again.');
    } finally { setSaving(false); }
  }


  async function handleDelete() {
    if (!confirmDelete) return;
    const target = confirmDelete;
    setConfirmDelete(null);
    setActionError('');
    if (activeNav === 'trash' || target.trashed) {
      if (!target.localOnly && !isLocalId(target.id)) {
        try { await api.deleteNote(target.id); }
        catch (err) {
          setActionError(err?.message || 'Could not delete the note. Please try again.');
          return;
        }
      }
      setNotes((prev) => prev.filter((n) => n.id !== target.id));
      setNotice('Note deleted permanently.');
      return;
    }
    patchNote(target.id, { trashed: true, archived: false });
    setNotice('Note moved to Trash.');
  }

  function duplicateNote(note) {
    const copy = { ...note, id: `local-${Date.now()}`, title: `${note.title} (Copy)`, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), localOnly: true, synced: false, pending: 'create', pinned: false };
    setNotes((prev) => [copy, ...prev]);
    setNotice('Note duplicated.');
  }

  const navItem = (id, label, icon, count) => {
    const active = activeNav === id;
    return (
      <button key={id} onClick={() => { setActiveNav(id); setSidebarOpen(false); }} className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium transition ${active ? 'bg-white/16 text-white shadow-sm ring-1 ring-white/10' : 'text-blue-100/90 hover:bg-white/8 hover:text-white'}`}>
        <span className="shrink-0">{icon}</span><span className="flex-1 truncate">{label}</span>
        {typeof count === 'number' ? <span className={`rounded-full px-2 py-0.5 text-[11px] ${active ? 'bg-white/20 text-white' : 'bg-white/10 text-blue-100'}`}>{count}</span> : null}
      </button>
    );
  };

  const displayName = profile.name || user?.username || 'User';
  const displayEmail = profile.email || user?.email || '';

  const sidebar = (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-3 px-5 pt-6">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white text-[#1D4ED8] shadow-sm"><Icon className="h-5 w-5"><path d="M8 3.5h7.5A2.5 2.5 0 0 1 18 6v13l-2.2-1.3L13.5 19l-2.25-1.3L9 19l-2.25-1.3L4.5 19V6A2.5 2.5 0 0 1 7 3.5h1Z"/><path d="M8 3.5V17"/></Icon></div>
        <div><p className="text-lg font-semibold tracking-tight text-white">CloudNotes</p><p className="text-[11px] uppercase tracking-[0.2em] text-blue-100/70">Workspace</p></div>
      </div>
      <div className="px-4 pt-6">
        <div className="relative">
          <Icon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-blue-100/70"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></Icon>
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search notes, tags..." className="w-full rounded-xl border border-white/10 bg-white/10 py-2.5 pl-9 pr-3 text-sm text-white placeholder:text-blue-100/60 outline-none transition focus:border-white/25 focus:bg-white/14" />
        </div>
      </div>
      <nav className="mt-6 flex-1 space-y-1 overflow-y-auto px-3">
        {navItem('all', 'All Notes', <Icon className="h-4.5 w-4.5"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M16 13H8M16 17H8"/></Icon>, counts.all)}
        {navItem('starred', 'Favorites', <Icon className="h-4.5 w-4.5"><path d="m12 17 5 3-1.2-5.6L20 10l-5.8-.5L12 4 9.8 9.5 4 10l4.2 4.4L7 20z"/></Icon>, counts.starred)}
        <div className="px-3 pb-1 pt-4 text-[11px] font-semibold uppercase tracking-[0.2em] text-blue-100/55">Folders</div>
        {FOLDERS.map((f) => navItem(`folder:${f}`, f, <Icon className="h-4.5 w-4.5"><path d="M3 7.5A1.5 1.5 0 0 1 4.5 6H9l2 2h8.5A1.5 1.5 0 0 1 21 9.5v8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z"/></Icon>, notes.filter((n) => n.folder === f && !n.trashed && !n.archived).length))}
        <div className="px-3 pb-1 pt-4 text-[11px] font-semibold uppercase tracking-[0.2em] text-blue-100/55">More</div>
        {navItem('archive', 'Archive', <Icon className="h-4.5 w-4.5"><path d="M3 4h18v4H3z"/><path d="M5 8v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8"/><path d="M10 12h4"/></Icon>, counts.archive)}
        {navItem('trash', 'Trash', <Icon className="h-4.5 w-4.5"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></Icon>, counts.trash)}
      </nav>
      <div className="px-4 pb-5 pt-4">
        <button onClick={() => { openEditor(null); setSidebarOpen(false); }} className="flex w-full items-center justify-center gap-2 rounded-xl bg-white px-4 py-3 text-sm font-semibold text-[#1D4ED8] shadow-sm transition hover:bg-blue-50"><Icon className="h-4 w-4"><path d="M12 5v14M5 12h14"/></Icon>New Note</button>
        <div className="mt-4 flex items-center justify-between rounded-2xl border border-white/10 bg-white/8 px-3 py-2.5">
          <div className="flex items-center gap-2 text-xs text-blue-100/85">
            <span className={`h-2 w-2 rounded-full ${syncStatus.state !== 'synced' ? 'bg-amber-300' : 'bg-emerald-400'}`} />
            <span>{syncStatus.message}</span>
          </div>
          {counts.local > 0 ? <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-blue-100">{counts.local} local</span> : null}
        </div>
        <div className="mt-3 rounded-2xl border border-white/10 bg-white/8 p-3">
          <div className="flex items-center gap-3">
            <button onClick={() => { setShowProfile(true); setSidebarOpen(false); }} className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-white/20 text-sm font-semibold text-white ring-1 ring-white/15">{profile.avatar ? <img src={profile.avatar} alt="Avatar" className="h-full w-full object-cover" /> : avatarFor(displayName)}</button>
            <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium text-white">{displayName}</p><p className="truncate text-xs text-blue-100/70">{displayEmail || 'Personal workspace'}</p></div>
            <button onClick={logout} className="rounded-lg p-2 text-blue-100/80 transition hover:bg-white/10 hover:text-white" aria-label="Log out" title="Log out"><Icon className="h-4 w-4"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/></Icon></button>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900 transition-colors dark:bg-[#0B1120] dark:text-slate-100">
      <div className="flex min-h-screen">
        <aside className="hidden w-[272px] shrink-0 bg-gradient-to-b from-[#1D4ED8] via-[#2747C7] to-[#4338CA] lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col">{sidebar}</aside>
        {sidebarOpen && (<div className="fixed inset-0 z-40 lg:hidden"><div className="absolute inset-0 bg-slate-950/45" onClick={() => setSidebarOpen(false)} /><aside className="absolute inset-y-0 left-0 w-[292px] max-w-[86vw] bg-gradient-to-b from-[#1D4ED8] via-[#2747C7] to-[#4338CA] shadow-2xl">{sidebar}</aside></div>)}
        <div className="min-w-0 flex-1">
          <header className="sticky top-0 z-20 border-b border-slate-200/80 bg-[#F8FAFC]/88 backdrop-blur-md dark:border-slate-800 dark:bg-[#0B1120]/88">
            <div className="flex items-center justify-between gap-4 px-4 py-4 sm:px-6 lg:px-8">
              <div className="flex min-w-0 items-center gap-3">
                <button type="button" onClick={() => setSidebarOpen(true)} className="inline-flex rounded-xl border border-slate-200 bg-white p-2 text-slate-700 shadow-sm hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 lg:hidden" aria-label="Open menu"><Icon><path d="M4 6h16M4 12h16M4 18h16"/></Icon></button>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
                    <span>Workspace</span>
                    <span className="text-slate-300 dark:text-slate-600">/</span>
                    <span className="truncate text-slate-600 dark:text-slate-300">{activeTitle}</span>
                  </div>
                  <div className="mt-1 flex items-center gap-3">
                    <h1 className="truncate text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">{activeTitle}</h1>
                    <span className={`hidden items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium sm:inline-flex ${syncStatus.state !== 'synced' ? 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300' : 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300'}`}>
                      <span className={`h-1.5 w-1.5 rounded-full ${syncStatus.state !== 'synced' ? 'bg-amber-500' : 'bg-emerald-500'}`} />
                      {syncStatus.message}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 sm:gap-3">
                <button type="button" onClick={() => setDarkMode((v) => !v)} className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 shadow-sm transition hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800" aria-label="Toggle theme" title={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}>
                  {darkMode ? <Icon className="h-5 w-5"><circle cx="12" cy="12" r="4"/><path d="M12 2v2.5M12 19.5V22M4.22 4.22l1.77 1.77M17.01 17.01l1.77 1.77M2 12h2.5M19.5 12H22M4.22 19.78l1.77-1.77M17.01 6.99l1.77-1.77"/></Icon> : <Icon className="h-5 w-5"><path d="M21 12.79A9 9 0 1 1 11.21 3c.2 0 .4 0 .6.02A7 7 0 0 0 21 12.17c0 .21 0 .42-.01.62Z"/></Icon>}
                </button>
                <div className="inline-flex items-center rounded-xl border border-slate-200 bg-white p-1 shadow-sm dark:border-slate-800 dark:bg-slate-900">
                  <button type="button" onClick={() => setViewMode('grid')} className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition ${viewMode === 'grid' ? 'bg-blue-50 text-blue-600 shadow-sm dark:bg-blue-950/40 dark:text-blue-300' : 'text-slate-500 hover:bg-slate-50 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200'}`} aria-label="Grid view" aria-pressed={viewMode === 'grid'} title="Grid view">
                    <Icon className="h-4 w-4"><path d="M3 3h7v7H3zM14 3h7v7h-7zM14 14h7v7h-7zM3 14h7v7H3z"/></Icon><span className="hidden sm:inline">Grid</span>
                  </button>
                  <button type="button" onClick={() => setViewMode('list')} className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition ${viewMode === 'list' ? 'bg-blue-50 text-blue-600 shadow-sm dark:bg-blue-950/40 dark:text-blue-300' : 'text-slate-500 hover:bg-slate-50 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200'}`} aria-label="List view" aria-pressed={viewMode === 'list'} title="List view">
                    <Icon className="h-4 w-4"><path d="M4 6h16M4 12h16M4 18h16"/></Icon><span className="hidden sm:inline">List</span>
                  </button>
                </div>
                <div className="relative" ref={profileMenuRef}>
                  <button type="button" onClick={() => setShowProfileMenu((v) => !v)} className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-full bg-gradient-to-br from-blue-500 to-indigo-600 text-sm font-semibold text-white shadow-sm ring-2 ring-white transition hover:scale-[1.02] dark:ring-slate-900" aria-label="Open profile menu">
                    {profile.avatar ? <img src={profile.avatar} alt="Profile" className="h-full w-full object-cover" /> : avatarFor(displayName)}
                  </button>
                  {showProfileMenu && (
                    <div className="absolute right-0 mt-2 w-60 rounded-2xl border border-slate-200/80 bg-white p-2 shadow-xl dark:border-slate-800 dark:bg-slate-900">
                      <div className="px-3 py-2.5"><p className="truncate text-sm font-semibold text-slate-900 dark:text-white">{displayName}</p><p className="truncate text-xs text-slate-500 dark:text-slate-400">{displayEmail}</p></div>
                      <div className="my-1 h-px bg-slate-100 dark:bg-slate-800" />
                      <button onClick={() => { setShowProfile(true); setShowProfileMenu(false); }} className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-sm text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800"><Icon className="h-4 w-4"><path d="M20 21a8 8 0 0 0-16 0"/><circle cx="12" cy="7" r="4"/></Icon>Edit profile</button>
                      <button onClick={() => { setDarkMode((v) => !v); setShowProfileMenu(false); }} className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-sm text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800"><Icon className="h-4 w-4"><path d="M21 12.79A9 9 0 1 1 11.21 3c.2 0 .4 0 .6.02A7 7 0 0 0 21 12.17c0 .21 0 .42-.01.62Z"/></Icon>{darkMode ? 'Light mode' : 'Dark mode'}</button>
                      <button onClick={logout} className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-sm text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"><Icon className="h-4 w-4"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/></Icon>Log out</button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </header>

          <main className="px-4 py-6 sm:px-6 lg:px-8">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <p className="text-sm text-slate-500 dark:text-slate-400">Welcome back, {displayName.split(' ')[0] || 'there'}. Keep your ideas organized.</p>
                <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span className="rounded-full border border-slate-200/80 bg-white px-2.5 py-1 shadow-sm dark:border-slate-800 dark:bg-slate-900">{counts.all} active</span>
                  <span className="rounded-full border border-slate-200/80 bg-white px-2.5 py-1 shadow-sm dark:border-slate-800 dark:bg-slate-900">{counts.starred} starred</span>
                  <span className="rounded-full border border-slate-200/80 bg-white px-2.5 py-1 shadow-sm dark:border-slate-800 dark:bg-slate-900">{visibleNotes.length} showing</span>
                </div>
              </div>
                <button type="button" onClick={() => openEditor(null)} className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#2563EB] px-5 py-3 text-sm font-semibold text-white shadow-[0_8px_20px_rgba(37,99,235,0.22)] transition hover:-translate-y-0.5 hover:bg-[#1D4ED8]">
                <Icon className="h-4 w-4"><path d="M12 5v14M5 12h14"/></Icon>
                Create Note
              </button>
            </div>

            {(notice || actionError) && (
              <div className="mt-5 space-y-3">
                {notice ? <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200/80 bg-emerald-50/90 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300"><span>{notice}</span><button onClick={() => setNotice('')} className="text-emerald-600 hover:text-emerald-800 dark:text-emerald-400">Dismiss</button></div> : null}
                {actionError ? <div className="flex items-center justify-between gap-3 rounded-xl border border-red-200/80 bg-red-50/90 px-4 py-3 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300"><span>{actionError}</span><button onClick={() => setActionError('')} className="text-red-600 hover:text-red-800 dark:text-red-400">Dismiss</button></div> : null}
              </div>
            )}

            {loading ? (
              <div className="mt-20 flex flex-col items-center justify-center text-slate-500 dark:text-slate-400"><Spinner className="h-8 w-8 text-[#2563EB]" /><p className="mt-3 text-sm">Loading your notes...</p></div>
            ) : visibleNotes.length === 0 ? (
              <div className="mt-8 rounded-3xl border border-slate-200/80 bg-white px-6 py-16 text-center shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:border-slate-800 dark:bg-slate-900/70">
                <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-blue-50 text-[#2563EB] ring-1 ring-blue-100 dark:bg-blue-950/40 dark:text-blue-300 dark:ring-blue-900/50">
                  <Icon className="h-8 w-8"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M12 18v-6M9 15h6"/></Icon>
                </div>
                <h2 className="mt-5 text-xl font-semibold tracking-tight text-slate-900 dark:text-white">{query ? 'No matching notes' : activeNav === 'trash' ? 'Trash is empty' : 'No notes here yet'}</h2>
                <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-500 dark:text-slate-400">{query ? 'Try a different search, switch folders, or clear your filters.' : activeNav === 'trash' ? 'Deleted notes will appear here before they are permanently removed.' : 'Create your first note to capture an idea, plan, or checklist. It will show up here instantly.'}</p>
                <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                  {!query && activeNav !== 'trash' ? <button type="button" onClick={() => openEditor(null)} className="inline-flex items-center gap-2 rounded-xl bg-[#2563EB] px-5 py-3 text-sm font-semibold text-white shadow-sm hover:bg-[#1D4ED8]"><Icon className="h-4 w-4"><path d="M12 5v14M5 12h14"/></Icon>Create your first note</button> : null}
                  {query ? <button type="button" onClick={() => setQuery('')} className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">Clear search</button> : null}
                </div>
              </div>
            ) : (
              <div className={viewMode === 'grid' ? 'mt-6 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3' : 'mt-6 flex flex-col gap-4'}>
                {visibleNotes.map((note) => (
                  <NoteCard key={note.id} note={note} isDark={darkMode} view={viewMode} onOpen={(n) => setReaderId(n.id)} onEdit={openEditor} onDelete={requestDelete} onTogglePin={() => patchNote(note.id, { pinned: !note.pinned })} onToggleStar={() => patchNote(note.id, { starred: !note.starred })} onDuplicate={duplicateNote} onChangeColor={changeNoteColor} />
                ))}
              </div>
            )}
          </main>
        </div>
      </div>

      <NoteEditorModal open={editor.open} initial={editor.note} onClose={closeEditor} onSave={handleSave} saving={saving} />
      <NoteReaderModal
        note={readerNote}
        isDark={darkMode}
        onClose={() => setReaderId(null)}
        onEdit={openEditor}
        onDelete={requestDelete}
        onTogglePin={() => readerNote && patchNote(readerNote.id, { pinned: !readerNote.pinned })}
        onToggleStar={() => readerNote && patchNote(readerNote.id, { starred: !readerNote.starred })}
        onDuplicate={duplicateNote}
        onChangeColor={changeNoteColor}
      />
      <ProfileModal open={showProfile} onClose={() => setShowProfile(false)} profile={profile} onSave={(p) => { const next = { ...p, password: '' }; setProfile(next); updateProfile({ username: next.name, email: next.email, bio: next.bio, avatar: next.avatar, newPassword: p.password || undefined }); setShowProfile(false); setNotice('Profile updated.'); }} onLogout={logout} />
      {confirmDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Delete note">
          <div className="absolute inset-0 bg-slate-950/45 backdrop-blur-[2px]" onClick={() => setConfirmDelete(null)} />
          <div ref={deleteDialogRef} tabIndex={-1} className="relative w-full max-w-md rounded-2xl border border-slate-200/80 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <h2 className="text-lg font-semibold text-slate-900 dark:text-white">{activeNav === 'trash' || confirmDelete.trashed ? 'Delete permanently?' : 'Move to Trash?'}</h2>
            <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-400">{activeNav === 'trash' || confirmDelete.trashed ? `"${confirmDelete.title || 'This note'}" will be permanently removed.` : `"${confirmDelete.title || 'This note'}" will be moved to Trash. You can delete it permanently from there.`}</p>
            <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <button type="button" onClick={() => setConfirmDelete(null)} className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">Cancel</button>
              <button type="button" onClick={handleDelete} className="rounded-xl bg-red-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-700">{activeNav === 'trash' || confirmDelete.trashed ? 'Delete permanently' : 'Move to Trash'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}


