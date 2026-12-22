import React, { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  Check,
  Copy,
  ExternalLink,
  FileSpreadsheet,
  Inbox,
  Loader2,
  RefreshCw,
  Search,
  UserCheck,
  X,
} from 'lucide-react';
import type { CollabSession } from '../types/dubbing';
import { SUPABASE_ANON_KEY, SUPABASE_URL } from '../lib/supabaseConfig';
import { exportInboxToCsv, filterInboxMessages } from '../lib/studioGuide';
import { triggerBlobDownload } from '../lib/audioEngine';

export interface ContactMessage {
  id: string;
  nickname: string;
  contact: string;
  role: string;
  message: string;
  sample_url: string | null;
  status: 'new' | 'invited' | 'archived';
  created_at: string;
}

interface InboxModalProps {
  open: boolean;
  session: CollabSession | null;
  onClose: () => void;
  onNewCountChange?: (count: number) => void;
}

const STATUS_META: Record<ContactMessage['status'], { label: string; badge: string }> = {
  new: { label: 'Nowe', badge: 'bg-[#e35b64]/20 text-[#ffc9ce] ring-1 ring-[#e35b64]/45' },
  invited: { label: 'Zaproszony', badge: 'bg-[#63e6be]/15 text-[#b7f5e1] ring-1 ring-[#63e6be]/40' },
  archived: { label: 'Archiwum', badge: 'bg-white/[0.06] text-[#9e8086] ring-1 ring-white/[0.1]' },
};

async function callInboxRpc<T>(fn: string, body: Record<string, unknown>): Promise<T> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export const InboxModal: React.FC<InboxModalProps> = ({
  open,
  session,
  onClose,
  onNewCountChange,
}) => {
  const [items, setItems] = useState<ContactMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | ContactMessage['status']>('all');
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedDmId, setCopiedDmId] = useState<string | null>(null);
  const [copiedAllNew, setCopiedAllNew] = useState(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const loadMessages = useCallback(async () => {
    if (!session) return;
    setLoading(true);
    setError(null);
    try {
      const rows = await callInboxRpc<ContactMessage[]>('haraka_list_contact_messages', {
        p_room_id: session.roomId,
        p_token: session.token,
      });
      setItems(rows);
      onNewCountChange?.(rows.filter((r) => r.status === 'new').length);
    } catch {
      setError('Nie udało się pobrać zgłoszeń. Upewnij się, że jesteś w głównym pokoju zespołu.');
    } finally {
      setLoading(false);
    }
  }, [session, onNewCountChange]);

  useEffect(() => {
    if (open && session) {
      void loadMessages();
    }
  }, [open, session, loadMessages]);

  const handleStatus = async (id: string, status: ContactMessage['status']) => {
    if (!session) return;
    setUpdatingId(id);
    try {
      await callInboxRpc<boolean>('haraka_update_contact_message_status', {
        p_room_id: session.roomId,
        p_token: session.token,
        p_id: id,
        p_status: status,
      });
      setItems((prev) => {
        const next = prev.map((it) => (it.id === id ? { ...it, status } : it));
        onNewCountChange?.(next.filter((r) => r.status === 'new').length);
        return next;
      });
    } catch {
      setError('Nie udało się zmienić statusu zgłoszenia.');
    } finally {
      setUpdatingId(null);
    }
  };

  const handleCopyContact = async (item: ContactMessage) => {
    try {
      await navigator.clipboard.writeText(item.contact);
      setCopiedId(item.id);
      setTimeout(() => setCopiedId((cur) => (cur === item.id ? null : cur)), 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleCopyDm = async (item: ContactMessage) => {
    const dmText = `Hej ${item.nickname}! Dzięki za zgłoszenie do Haraka Studio (${item.role}). Wbijaj na naszego Discorda — tam ogarniamy castingi i nagrania: https://discord.gg/qXUQcr44EN`;
    try {
      await navigator.clipboard.writeText(dmText);
      setCopiedDmId(item.id);
      setTimeout(() => setCopiedDmId((cur) => (cur === item.id ? null : cur)), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  if (!open) return null;

  const uniqueRoles = Array.from(new Set(items.map((it) => it.role).filter(Boolean))).sort((a, b) =>
    a.localeCompare(b, 'pl')
  );
  const visible = filterInboxMessages(items, {
    status: filter,
    role: roleFilter,
    query: searchQuery,
  });
  const counts = {
    all: items.length,
    new: items.filter((i) => i.status === 'new').length,
    invited: items.filter((i) => i.status === 'invited').length,
    archived: items.filter((i) => i.status === 'archived').length,
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Skrzynka zgłoszeń ze strony"
    >
      <div
        className="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-white/[0.1] bg-[#10080b] shadow-[0_28px_90px_rgba(0,0,0,0.8)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-white/[0.08] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#c93b44]/20 text-[#f0a8ae] ring-1 ring-[#e35b64]/35">
              <Inbox className="h-4 w-4" />
            </div>
            <div>
              <h2 className="font-display text-sm font-bold text-[#f6eeee]">
                Skrzynka zgłoszeń
              </h2>
              <p className="text-[11px] text-[#a5858a]">
                Wiadomości z formularza kontaktowego na stronie głównej
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void loadMessages()}
              disabled={loading || !session}
              className="rounded-lg p-1.5 text-[#b99ca0] transition hover:bg-white/[0.08] hover:text-white disabled:opacity-40"
              title="Odśwież"
              aria-label="Odśwież zgłoszenia"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-[#b99ca0] transition hover:bg-white/[0.08] hover:text-white"
              aria-label="Zamknij"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="space-y-2 border-b border-white/[0.06] bg-[#0c0508] px-5 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ['all', 'Wszystkie'],
                  ['new', 'Nowe'],
                  ['invited', 'Zaproszeni'],
                  ['archived', 'Archiwum'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilter(key)}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                    filter === key
                      ? 'bg-[#f6eeee] text-[#14070a]'
                      : 'bg-white/[0.04] text-[#c3a8ad] hover:bg-white/[0.09] hover:text-white'
                  }`}
                >
                  {label} <span className="font-mono-tabular opacity-70">{counts[key]}</span>
                </button>
              ))}
            </div>
            {items.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                {counts.new > 0 && (
                  <button
                    type="button"
                    onClick={async () => {
                      const contacts = items
                        .filter((i) => i.status === 'new')
                        .map((i) => `${i.nickname} (${i.role}): ${i.contact}`)
                        .join('\n');
                      try {
                        await navigator.clipboard.writeText(contacts);
                        setCopiedAllNew(true);
                        window.setTimeout(() => setCopiedAllNew(false), 1800);
                      } catch {
                        /* ignore */
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-white/[0.1] bg-white/[0.04] px-2 py-1 text-[10px] font-semibold text-[#d9c0c4] hover:text-white"
                  >
                    {copiedAllNew ? <Check className="h-3 w-3 text-[#63e6be]" /> : <Copy className="h-3 w-3" />}
                    {copiedAllNew ? 'Skopiowano!' : 'Kopiuj nowe'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const csv = exportInboxToCsv(visible);
                    triggerBlobDownload(
                      new Blob([csv], { type: 'text/csv;charset=utf-8' }),
                      'haraka-zgloszenia.csv'
                    );
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-white/[0.1] bg-white/[0.04] px-2 py-1 text-[10px] font-semibold text-[#d9c0c4] hover:border-[#63e6be]/45 hover:text-white"
                >
                  <FileSpreadsheet className="h-3 w-3 text-[#63e6be]" /> CSV
                </button>
              </div>
            )}
          </div>
          {items.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-0 flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#8d6f74]" />
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Szukaj po nicku, kontakcie lub treści…"
                  className="w-full rounded-lg border border-white/[0.08] bg-[#140a0e] py-1 pr-2.5 pl-8 text-xs text-white placeholder:text-[#74575c] focus:border-[#e35b64] focus:outline-none"
                />
              </div>
              {uniqueRoles.length > 1 && (
                <select
                  value={roleFilter}
                  onChange={(e) => setRoleFilter(e.target.value)}
                  className="rounded-lg border border-white/[0.08] bg-[#140a0e] px-2.5 py-1 text-xs text-white"
                >
                  <option value="all">Wszystkie role</option>
                  {uniqueRoles.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {!session ? (
            <div className="rounded-xl border border-amber-400/30 bg-amber-950/30 px-4 py-6 text-center text-xs text-amber-200">
              Zaloguj się do pokoju zespołu, aby przeglądać zgłoszenia.
            </div>
          ) : error ? (
            <div className="rounded-xl border border-rose-500/35 bg-rose-950/35 px-4 py-4 text-xs text-rose-200">
              {error}
            </div>
          ) : loading && items.length === 0 ? (
            <div className="flex items-center justify-center py-12 text-xs text-[#a5858a]">
              <Loader2 className="mr-2 h-4 w-4 animate-spin text-[#e35b64]" /> Ładuję zgłoszenia…
            </div>
          ) : visible.length === 0 ? (
            <div className="py-12 text-center text-xs text-[#9e8086]">
              Brak zgłoszeń w tym filtrze.
            </div>
          ) : (
            <div className="space-y-3">
              {visible.map((item) => {
                const meta = STATUS_META[item.status];
                const isSafeSample =
                  item.sample_url && /^https?:\/\//i.test(item.sample_url.trim());
                return (
                  <article
                    key={item.id}
                    className="rounded-xl border border-white/[0.08] bg-[#160b0f] p-4 transition hover:border-white/[0.14]"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-display text-sm font-bold text-[#f6eeee]">
                            {item.nickname}
                          </span>
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${meta.badge}`}>
                            {meta.label}
                          </span>
                          <span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-[10px] font-medium text-[#d9c0c4]">
                            {item.role}
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-[#b99ca0]">
                          <button
                            type="button"
                            onClick={() => void handleCopyContact(item)}
                            className="inline-flex items-center gap-1 rounded bg-white/[0.05] px-1.5 py-0.5 font-mono-tabular text-[#f0dede] hover:bg-white/[0.1]"
                            title="Kopiuj kontakt"
                          >
                            {copiedId === item.id ? (
                              <Check className="h-3 w-3 text-[#63e6be]" />
                            ) : (
                              <Copy className="h-3 w-3 text-[#e35b64]" />
                            )}
                            {item.contact}
                          </button>
                          <span className="text-[#7f6368]">
                            {new Date(item.created_at).toLocaleString('pl-PL', {
                              day: '2-digit',
                              month: '2-digit',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void handleCopyDm(item)}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#5865F2]/20 px-2 py-1 text-[10px] font-semibold text-[#d3d8ff] ring-1 ring-[#5865F2]/40 hover:bg-[#5865F2]/35"
                          title="Kopiuj gotową odpowiedź powitalną z linkiem do Discorda"
                        >
                          {copiedDmId === item.id ? (
                            <Check className="h-3 w-3 text-[#63e6be]" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          {copiedDmId === item.id ? 'Skopiowano' : 'Kopiuj DM'}
                        </button>
                        {item.status !== 'invited' && (
                          <button
                            type="button"
                            disabled={updatingId === item.id}
                            onClick={() => void handleStatus(item.id, 'invited')}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#63e6be]/14 px-2 py-1 text-[10px] font-semibold text-[#b7f5e1] ring-1 ring-[#63e6be]/30 hover:bg-[#63e6be]/24 disabled:opacity-40"
                            title="Oznacz jako zaproszony"
                          >
                            <UserCheck className="h-3 w-3" /> Zaproszony
                          </button>
                        )}
                        {item.status !== 'archived' && (
                          <button
                            type="button"
                            disabled={updatingId === item.id}
                            onClick={() => void handleStatus(item.id, 'archived')}
                            className="inline-flex items-center gap-1 rounded-lg bg-white/[0.05] px-2 py-1 text-[10px] font-medium text-[#b99ca0] hover:bg-white/[0.12] hover:text-white disabled:opacity-40"
                            title="Archiwizuj"
                          >
                            <Archive className="h-3 w-3" /> Archiwum
                          </button>
                        )}
                      </div>
                    </div>

                    <p className="mt-2.5 whitespace-pre-wrap text-xs leading-relaxed text-[#e6d5d8]">
                      {item.message}
                    </p>

                    {isSafeSample && (
                      <a
                        href={item.sample_url!}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-2.5 inline-flex items-center gap-1 text-[11px] font-semibold text-[#9af2d7] hover:underline"
                      >
                        <ExternalLink className="h-3 w-3" /> Próbka głosu
                      </a>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
