'use client';

import { useState } from 'react';
import Link from 'next/link';
import { cx } from '@/components/ui';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { updateStory, deleteStory } from '../actions';

export interface StoryItem {
  id: string;
  title: string;
  body: string;
  competency: string | null;
  updatedAt: string;
  from: { href: string; label: string } | null;
}

function shortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).format(d);
}

export function StoryList({ stories }: { stories: StoryItem[] }) {
  const [items, setItems] = useState<StoryItem[]>(stories);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ title: string; competency: string; body: string }>({
    title: '',
    competency: '',
    body: '',
  });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  function startEdit(s: StoryItem) {
    setError(null);
    setEditingId(s.id);
    setDraft({ title: s.title, competency: s.competency ?? '', body: s.body });
  }

  async function save(id: string) {
    if (pending) return;
    const title = draft.title.trim();
    if (!title) {
      setError('A story needs a title.');
      return;
    }
    setPending(true);
    setError(null);
    const competency = draft.competency.trim() || null;
    const res = await updateStory(id, { title, body: draft.body, competency });
    setPending(false);
    if ('error' in res) {
      setError(res.error);
      return;
    }
    setItems((prev) =>
      prev.map((s) => (s.id === id ? { ...s, title, body: draft.body, competency } : s)),
    );
    setEditingId(null);
  }

  async function remove(id: string) {
    setConfirmDeleteId(null);
    setPending(true);
    setError(null);
    const res = await deleteStory(id);
    setPending(false);
    if ('error' in res) {
      setError(res.error);
      return;
    }
    setItems((prev) => prev.filter((s) => s.id !== id));
  }

  return (
    <div className="space-y-3">
      {error && (
        <p className="rounded-xl border border-danger/30 bg-bad-bg px-4 py-3 text-sm text-danger">{error}</p>
      )}

      {items.map((s) => {
        const editing = editingId === s.id;
        return (
          <div key={s.id} className="rounded-2xl border border-border bg-surface p-4">
            {editing ? (
              <div className="space-y-2.5">
                <input
                  value={draft.title}
                  onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))}
                  placeholder="Title"
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm font-semibold outline-none focus-visible:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                />
                <input
                  value={draft.competency}
                  onChange={(e) => setDraft((d) => ({ ...d, competency: e.target.value }))}
                  placeholder="Competency (optional), e.g. leadership"
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-[13px] outline-none focus-visible:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                />
                <textarea
                  value={draft.body}
                  onChange={(e) => setDraft((d) => ({ ...d, body: e.target.value }))}
                  rows={6}
                  placeholder="The story, in your own words."
                  className="w-full resize-y rounded-lg border border-border bg-background px-3 py-2 text-[13px] leading-relaxed outline-none focus-visible:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => save(s.id)}
                    disabled={pending || draft.title.trim() === ''}
                    className="rounded-lg bg-accent px-3 py-1.5 text-[13px] font-semibold text-accent-fg transition hover:opacity-90 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
                  >
                    {pending ? 'Saving…' : 'Save'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingId(null)}
                    className="rounded-lg border border-border bg-surface px-3 py-1.5 text-[13px] font-semibold text-foreground transition hover:bg-background"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="text-[15px] font-semibold text-foreground">{s.title}</h2>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[11.5px] text-muted">
                      {s.competency && (
                        <span className="rounded-full border border-border px-2 py-0.5 font-medium">
                          {s.competency}
                        </span>
                      )}
                      <span>Updated {shortDate(s.updatedAt)}</span>
                      {s.from && (
                        <Link href={s.from.href} className="font-medium text-accent hover:underline">
                          {s.from.label}
                        </Link>
                      )}
                    </div>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <button
                      type="button"
                      onClick={() => startEdit(s)}
                      className="rounded-lg border border-border bg-surface px-2.5 py-1 text-[12.5px] font-semibold text-foreground transition hover:bg-background focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(s.id)}
                      className="rounded-lg border border-danger/35 bg-transparent px-2.5 py-1 text-[12.5px] font-semibold text-danger transition hover:bg-bad-bg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
                    >
                      Delete
                    </button>
                  </div>
                </div>
                <p className={cx('mt-2.5 whitespace-pre-wrap text-[13.5px] leading-relaxed text-ink-2')}>
                  {s.body}
                </p>
              </>
            )}
          </div>
        );
      })}

      <ConfirmDialog
        open={confirmDeleteId !== null}
        title="Delete this story?"
        body="This removes it from your story bank. This cannot be undone."
        confirmLabel="Delete"
        cancelLabel="Keep it"
        tone="danger"
        onConfirm={() => confirmDeleteId && remove(confirmDeleteId)}
        onCancel={() => setConfirmDeleteId(null)}
      />
    </div>
  );
}
