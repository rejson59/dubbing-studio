import React, { useEffect, useState } from 'react';
import {
  Bot,
  Check,
  Copy,
  ExternalLink,
  Send,
  Sparkles,
  Terminal,
  Webhook,
  X,
} from 'lucide-react';
import type { DubbingProject } from '../types/dubbing';
import { HARAKA_DISCORD_BOT_FUNCTION_URL } from '../lib/supabaseConfig';
import {
  DISCORD_SLASH_COMMANDS,
  buildProjectWebhookPayload,
  buildTestWebhookPayload,
  buildWarmupWebhookPayload,
  isValidDiscordWebhookUrl,
  loadDiscordWebhookUrl,
  saveDiscordWebhookUrl,
  sendDiscordWebhookMessage,
} from '../lib/discordBot';

interface DiscordBotModalProps {
  open: boolean;
  currentProject?: DubbingProject | null;
  onClose: () => void;
  onNotify?: (text: string, tone?: 'ok' | 'warn' | 'info') => void;
}

const REGISTER_CMD =
  'DISCORD_APP_ID=TWOJE_APP_ID DISCORD_BOT_TOKEN=TWOJ_TOKEN node supabase/functions/haraka-discord-bot/register-commands.mjs';

export const DiscordBotModal: React.FC<DiscordBotModalProps> = ({
  open,
  currentProject = null,
  onClose,
  onNotify,
}) => {
  const [tab, setTab] = useState<'webhook' | 'slash'>('slash');
  const [webhookUrl, setWebhookUrl] = useState('');
  const [sending, setSending] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'warn'; text: string } | null>(null);

  useEffect(() => {
    if (open) {
      setWebhookUrl(loadDiscordWebhookUrl());
      setFeedback(null);
    }
  }, [open]);

  if (!open) return null;

  const validWebhook = isValidDiscordWebhookUrl(webhookUrl);

  const handleCopy = async (key: string, value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
      onNotify?.(`Skopiowano: ${label}.`, 'ok');
    } catch {
      onNotify?.('Nie udało się skopiować do schowka.', 'warn');
    }
  };

  const handleSaveWebhook = () => {
    saveDiscordWebhookUrl(webhookUrl);
    if (!webhookUrl.trim()) {
      setFeedback({ tone: 'ok', text: 'Usunięto zapisany adres webhooka.' });
    } else if (!validWebhook) {
      setFeedback({
        tone: 'warn',
        text: 'Nieprawidłowy URL. Powinien zaczynać się od https://discord.com/api/webhooks/…',
      });
    } else {
      setFeedback({ tone: 'ok', text: 'Zapisano webhook w tej przeglądarce.' });
    }
  };

  const handleSend = async (kind: 'test' | 'project' | 'warmup') => {
    if (!validWebhook) {
      setFeedback({
        tone: 'warn',
        text: 'Wklej najpierw poprawny adres Discord Webhook (Ustawienia kanału → Integracje → Webhooki).',
      });
      return;
    }
    saveDiscordWebhookUrl(webhookUrl);
    setSending(kind);
    setFeedback(null);
    try {
      const payload =
        kind === 'test'
          ? buildTestWebhookPayload()
          : kind === 'warmup'
          ? buildWarmupWebhookPayload()
          : currentProject
          ? buildProjectWebhookPayload(currentProject)
          : buildTestWebhookPayload();
      await sendDiscordWebhookMessage(webhookUrl, payload);
      setFeedback({ tone: 'ok', text: 'Wysłano wiadomość na Discorda!' });
      onNotify?.('Wysłano wiadomość przez Discord Webhook!', 'ok');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Nie udało się wysłać wiadomości.';
      setFeedback({ tone: 'warn', text: msg });
    } finally {
      setSending(null);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-white/[0.1] bg-[#14090c] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#5865F2]/20 text-[#9aa4ff] ring-1 ring-[#5865F2]/40">
              <Bot className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[#f6eeee]">Bot Discord — Haraka Studio</h2>
              <p className="text-[11px] text-[#b39498]">
                Komendy slash na Supabase Edge Functions + szybka wysyłka webhookiem
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-[#b39498] hover:bg-[#29141b] hover:text-white"
            aria-label="Zamknij"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex gap-2 border-b border-white/[0.06] bg-[#10070a] px-5 py-2.5 text-xs">
          <button
            type="button"
            onClick={() => setTab('slash')}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-bold transition ${
              tab === 'slash'
                ? 'bg-[#5865F2]/25 text-[#d7dcff] ring-1 ring-[#5865F2]/45'
                : 'text-[#b39498] hover:bg-white/[0.04] hover:text-white'
            }`}
          >
            <Terminal className="h-3.5 w-3.5" /> Bot Slash Commands (24/7)
          </button>
          <button
            type="button"
            onClick={() => setTab('webhook')}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-bold transition ${
              tab === 'webhook'
                ? 'bg-[#e35b64]/20 text-[#ffd3d6] ring-1 ring-[#e35b64]/45'
                : 'text-[#b39498] hover:bg-white/[0.04] hover:text-white'
            }`}
          >
            <Webhook className="h-3.5 w-3.5" /> Szybki Webhook (od ręki)
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
          {tab === 'slash' ? (
            <>
              <div className="rounded-xl border border-[#5865F2]/30 bg-[#5865F2]/10 p-3.5 text-[#dce0ff]">
                <p className="font-bold">Zero serwera VPS — bot działa w Supabase Edge Function!</p>
                <p className="mt-1 text-[11px] leading-relaxed text-[#bfc6ff]">
                  Endpoint <code className="font-mono-tabular text-white">haraka-discord-bot</code> czyta na żywo
                  projekty, obsadę, próbki głosowe v2 i zgłoszenia z pokoju{' '}
                  <code className="font-mono-tabular text-white">HARUKA-STUDIO</code> i weryfikuje podpis Ed25519
                  Discorda.
                </p>
              </div>

              {/* Endpoint URL */}
              <div className="space-y-1.5">
                <label className="block text-[10px] font-bold uppercase tracking-wider text-[#b39498]">
                  1. Interactions Endpoint URL (wklej w Discord Developer Portal)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    readOnly
                    value={HARAKA_DISCORD_BOT_FUNCTION_URL}
                    className="font-mono-tabular min-w-0 flex-1 rounded-xl border border-white/[0.1] bg-[#0c0508] px-3 py-2 text-[11px] text-[#f6eeee]"
                  />
                  <button
                    type="button"
                    onClick={() => handleCopy('endpoint', HARAKA_DISCORD_BOT_FUNCTION_URL, 'Endpoint URL')}
                    className="flex shrink-0 items-center gap-1 rounded-xl border border-white/[0.12] bg-[#1e0e13] px-3 py-2 font-semibold text-white hover:border-[#5865F2]"
                  >
                    {copiedKey === 'endpoint' ? (
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    Kopiuj
                  </button>
                </div>
              </div>

              {/* Setup steps */}
              <div className="space-y-2 rounded-xl border border-white/[0.08] bg-[#0d0609] p-3.5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#c7a9ae]">
                  Podpięcie w 3 minuty
                </p>
                <ol className="list-decimal space-y-1.5 pl-4 text-[11px] leading-relaxed text-[#d9c3c7]">
                  <li>
                    Wejdź na{' '}
                    <a
                      href="https://discord.com/developers/applications"
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-0.5 font-semibold text-[#a5b4fc] hover:underline"
                    >
                      Discord Developer Portal <ExternalLink className="h-3 w-3" />
                    </a>{' '}
                    → <strong>New Application</strong> (np. <em>Haraka Studio Bot</em>).
                  </li>
                  <li>
                    Skopiuj <strong>Public Key</strong> i zapisz go jako sekret{' '}
                    <code className="font-mono-tabular text-white">DISCORD_PUBLIC_KEY</code> w{' '}
                    <em>Supabase → Edge Functions → Secrets</em>.
                  </li>
                  <li>
                    W Discord → <em>General Information</em> wklej powyższy{' '}
                    <strong>Interactions Endpoint URL</strong> i kliknij <strong>Save Changes</strong> (bot
                    automatycznie przejdzie test <code className="font-mono-tabular">PING</code>).
                  </li>
                  <li>
                    Zarejestruj 7 komend slash po polsku poniższym poleceniem (z zakładki <em>Bot → Reset Token</em>):
                  </li>
                </ol>
                <div className="mt-2 flex items-center gap-2">
                  <code className="font-mono-tabular min-w-0 flex-1 overflow-x-auto rounded-lg border border-white/[0.08] bg-[#070305] px-2.5 py-2 text-[10px] text-[#b7f5e1]">
                    {REGISTER_CMD}
                  </code>
                  <button
                    type="button"
                    onClick={() => handleCopy('register', REGISTER_CMD, 'Polecenie rejestracji')}
                    className="shrink-0 rounded-lg border border-white/[0.1] bg-[#1b0d12] px-2.5 py-2 text-[10px] font-bold text-white hover:border-[#63e6be]"
                  >
                    {copiedKey === 'register' ? 'OK' : 'Kopiuj'}
                  </button>
                </div>
                <p className="text-[10px] text-[#9e8086]">
                  Dodatkowo możesz podać <code className="font-mono-tabular text-[#cbb0b5]">DISCORD_GUILD_ID=ID_SERWERA</code>, żeby komendy pojawiły się w sekundę zamiast do 1 godziny.
                </p>
              </div>

              {/* Commands list */}
              <div className="space-y-1.5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#b39498]">
                  Dostępne komendy ({DISCORD_SLASH_COMMANDS.length})
                </p>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {DISCORD_SLASH_COMMANDS.map((cmd) => (
                    <div
                      key={cmd.name}
                      className="rounded-xl border border-white/[0.07] bg-white/[0.025] px-3 py-2"
                    >
                      <code className="font-mono-tabular text-[11px] font-bold text-[#63e6be]">
                        {cmd.usage}
                      </code>
                      <p className="mt-0.5 text-[10px] leading-snug text-[#c7aeb2]">
                        {cmd.description}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="space-y-1.5">
                <label className="block text-[10px] font-bold uppercase tracking-wider text-[#b39498]">
                  Adres Discord Webhook kanału
                </label>
                <div className="flex gap-2">
                  <input
                    value={webhookUrl}
                    onChange={(e) => setWebhookUrl(e.target.value)}
                    placeholder="https://discord.com/api/webhooks/..."
                    className="font-mono-tabular min-w-0 flex-1 rounded-xl border border-white/[0.1] bg-[#0c0508] px-3 py-2 text-[11px] text-white placeholder:text-[#785a5f] focus:border-[#e35b64] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleSaveWebhook}
                    className="shrink-0 rounded-xl border border-white/[0.12] bg-[#1e0e13] px-3.5 py-2 font-bold text-white hover:border-[#e35b64]"
                  >
                    Zapisz
                  </button>
                </div>
                <p className="text-[10px] text-[#9e8086]">
                  W Discordzie: <em>Edytuj kanał → Integracje → Webhooki → Nowy Webhook → Kopiuj URL</em>. Adres
                  zapisuje się wyłącznie lokalnie w Twojej przeglądarce.
                </p>
              </div>

              {feedback && (
                <div
                  className={`rounded-xl border px-3 py-2 text-[11px] ${
                    feedback.tone === 'ok'
                      ? 'border-emerald-500/40 bg-emerald-500/12 text-emerald-200'
                      : 'border-amber-500/40 bg-amber-500/12 text-amber-200'
                  }`}
                >
                  {feedback.text}
                </div>
              )}

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <button
                  type="button"
                  disabled={sending !== null}
                  onClick={() => void handleSend('test')}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-white/[0.1] bg-[#1a0d11] px-3 py-2.5 font-bold text-[#f6eeee] hover:border-[#e35b64] disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5 text-[#e35b64]" />
                  {sending === 'test' ? 'Wysyłanie…' : 'Wyślij test'}
                </button>
                <button
                  type="button"
                  disabled={sending !== null || !currentProject}
                  onClick={() => void handleSend('project')}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-[#5865F2]/40 bg-[#5865F2]/15 px-3 py-2.5 font-bold text-[#dce0ff] hover:bg-[#5865F2]/25 disabled:opacity-50"
                >
                  <Bot className="h-3.5 w-3.5" />
                  {sending === 'project' ? 'Wysyłanie…' : 'Status projektu'}
                </button>
                <button
                  type="button"
                  disabled={sending !== null}
                  onClick={() => void handleSend('warmup')}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-[#63e6be]/40 bg-[#63e6be]/15 px-3 py-2.5 font-bold text-[#d8fff2] hover:bg-[#63e6be]/25 disabled:opacity-50"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {sending === 'warmup' ? 'Wysyłanie…' : 'Lista „Meet …”'}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
