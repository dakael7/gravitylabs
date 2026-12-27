'use client';

import { useEffect, useState } from 'react';
import { MessagesSquare, NotebookPen, StickyNote } from 'lucide-react';
import { ChatsPanel } from './ChatsPanel';
import { NotebooksPanel } from './NotebooksPanel';
import { NotesPanel } from './NotesPanel';
import { wsListOperators } from './actions';

type Tab = 'chats' | 'cuadernos' | 'notas';

const TABS: { id: Tab; label: string; icon: typeof MessagesSquare }[] = [
  { id: 'chats', label: 'Chats', icon: MessagesSquare },
  { id: 'cuadernos', label: 'Cuadernos', icon: NotebookPen },
  { id: 'notas', label: 'Notas', icon: StickyNote },
];

interface OpOption {
  id: string;
  name: string;
  email: string;
}

export function WorkspaceClient({ meId }: { meId: string }) {
  const [tab, setTab] = useState<Tab>('chats');
  const [operators, setOperators] = useState<OpOption[]>([]);

  useEffect(() => {
    wsListOperators().then((r) => {
      if (r.ok) setOperators(r.data);
    });
  }, []);

  return (
    <div className="space-y-4">
      <div className="flex gap-1 rounded-xl border border-space-border bg-space-deep/60 p-1 w-fit">
        {TABS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${
              tab === id
                ? 'bg-indigo-primary/25 text-bone'
                : 'text-muted hover:text-bone'
            }`}
          >
            <Icon size={15} /> {label}
          </button>
        ))}
      </div>

      {tab === 'chats' && <ChatsPanel operators={operators} meId={meId} />}
      {tab === 'cuadernos' && <NotebooksPanel operators={operators} meId={meId} />}
      {tab === 'notas' && <NotesPanel operators={operators} meId={meId} />}
    </div>
  );
}
