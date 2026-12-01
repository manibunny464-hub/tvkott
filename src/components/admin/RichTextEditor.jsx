'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Bold,
  Italic,
  Underline,
  List,
  ListOrdered,
  Link2,
  Quote,
  Undo2,
  Redo2,
  RemoveFormatting,
  Code2,
} from 'lucide-react';

export default function RichTextEditor({ value = '', onChange, placeholder = 'Write content here...' }) {
  const editorRef = useRef(null);
  const [sourceMode, setSourceMode] = useState(false);

  useEffect(() => {
    if (!sourceMode && editorRef.current && editorRef.current.innerHTML !== (value || '')) {
      editorRef.current.innerHTML = value || '';
    }
  }, [value, sourceMode]);

  function exec(command, arg = null) {
    if (sourceMode) return;
    editorRef.current?.focus();
    document.execCommand(command, false, arg);
    if (editorRef.current) {
      onChange?.(editorRef.current.innerHTML);
    }
  }

  function addLink() {
    if (sourceMode) return;
    const url = window.prompt('Enter URL (https://...)');
    if (url && url.trim()) {
      exec('createLink', url.trim());
    }
  }

  return (
    <div className="overflow-hidden rounded-lg border border-[var(--admin-border)] bg-[var(--admin-surface)]">
      <div className="flex flex-wrap items-center gap-1 border-b border-[var(--admin-border)] bg-[var(--admin-surface-2,rgba(255,255,255,0.03))] px-2 py-1.5">
        <select
          aria-label="Heading"
          disabled={sourceMode}
          onChange={(e) => {
            if (e.target.value) exec('formatBlock', e.target.value);
            e.target.value = '';
          }}
          defaultValue=""
          className="h-7 rounded border border-[var(--admin-border)] bg-transparent px-2 text-xs text-[var(--admin-foreground)]"
        >
          <option value="" disabled>Format</option>
          <option value="P">Paragraph</option>
          <option value="H1">Heading 1</option>
          <option value="H2">Heading 2</option>
          <option value="H3">Heading 3</option>
        </select>

        <ToolbarButton title="Bold" onClick={() => exec('bold')} disabled={sourceMode}>
          <Bold className="h-3.5 w-3.5" />
        </ToolbarButton>
        <ToolbarButton title="Italic" onClick={() => exec('italic')} disabled={sourceMode}>
          <Italic className="h-3.5 w-3.5" />
        </ToolbarButton>
        <ToolbarButton title="Underline" onClick={() => exec('underline')} disabled={sourceMode}>
          <Underline className="h-3.5 w-3.5" />
        </ToolbarButton>

        <span className="mx-1 h-4 w-px bg-[var(--admin-border)]" />

        <ToolbarButton title="Bullet List" onClick={() => exec('insertUnorderedList')} disabled={sourceMode}>
          <List className="h-3.5 w-3.5" />
        </ToolbarButton>
        <ToolbarButton title="Numbered List" onClick={() => exec('insertOrderedList')} disabled={sourceMode}>
          <ListOrdered className="h-3.5 w-3.5" />
        </ToolbarButton>
        <ToolbarButton title="Quote" onClick={() => exec('formatBlock', 'BLOCKQUOTE')} disabled={sourceMode}>
          <Quote className="h-3.5 w-3.5" />
        </ToolbarButton>
        <ToolbarButton title="Insert Link" onClick={addLink} disabled={sourceMode}>
          <Link2 className="h-3.5 w-3.5" />
        </ToolbarButton>

        <span className="mx-1 h-4 w-px bg-[var(--admin-border)]" />

        <ToolbarButton title="Undo" onClick={() => exec('undo')} disabled={sourceMode}>
          <Undo2 className="h-3.5 w-3.5" />
        </ToolbarButton>
        <ToolbarButton title="Redo" onClick={() => exec('redo')} disabled={sourceMode}>
          <Redo2 className="h-3.5 w-3.5" />
        </ToolbarButton>
        <ToolbarButton title="Clear Formatting" onClick={() => exec('removeFormat')} disabled={sourceMode}>
          <RemoveFormatting className="h-3.5 w-3.5" />
        </ToolbarButton>

        <div className="ml-auto">
          <button
            type="button"
            onClick={() => setSourceMode((v) => !v)}
            className={`inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium transition ${
              sourceMode
                ? 'bg-[var(--admin-primary)] text-black'
                : 'text-[var(--admin-muted)] hover:text-[var(--admin-foreground)]'
            }`}
          >
            <Code2 className="h-3.5 w-3.5" />
            {sourceMode ? 'Visual' : 'HTML'}
          </button>
        </div>
      </div>

      {sourceMode ? (
        <textarea
          rows={12}
          value={value}
          onChange={(e) => onChange?.(e.target.value)}
          placeholder={placeholder}
          className="w-full resize-y bg-transparent p-3 font-mono text-xs text-[var(--admin-foreground)] focus:outline-none"
        />
      ) : (
        <div
          ref={editorRef}
          contentEditable
          suppressContentEditableWarning
          onInput={(e) => onChange?.(e.currentTarget.innerHTML)}
          data-placeholder={placeholder}
          className="min-h-[260px] max-h-[520px] overflow-y-auto p-4 text-sm leading-relaxed text-[var(--admin-foreground)] focus:outline-none [&_h1]:text-xl [&_h1]:font-bold [&_h1]:mb-2 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:mb-2 [&_h3]:text-base [&_h3]:font-semibold [&_h3]:mb-1 [&_p]:mb-2 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:mb-2 [&_ol]:list-decimal [&_ol]:pl-5 [&_ol]:mb-2 [&_a]:text-sky-400 [&_a]:underline [&_blockquote]:border-l-2 [&_blockquote]:border-[var(--admin-primary)] [&_blockquote]:pl-3 [&_blockquote]:italic"
        />
      )}
    </div>
  );
}

function ToolbarButton({ title, onClick, disabled, children }) {
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      onClick={onClick}
      className="rounded p-1.5 text-[var(--admin-foreground)] transition hover:bg-white/10 disabled:opacity-40"
    >
      {children}
    </button>
  );
}
