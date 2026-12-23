import React, { useState } from 'react';
import {
  Bot,
  Check,
  Copy,
  ExternalLink,
  Send,
  Sparkles,
  Terminal,
  Webhook,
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

interface DiscordViewProps {
  currentProject?: DubbingProject | null;
  onNotify?: (text: string, tone?: 'ok' | 'warn' | 'info') => void;
}

const REGISTER_CMD =
  'DISCORD_APP_ID=TWOJE_APP_ID DISCORD_BOT_TOKEN=TWOJ_TOKEN node supabase/functions/haraka-discord-bot/register-commands.mjs';

export const DiscordView: React.FC<DiscordViewProps> = ({
  currentProject = null,
  onNotify,
}) => {
  const [tab, setTab] = useState<'webhook' | 'slash'>('webhook');
  const [webhookUrl, setWebhookUrl] = useState(loadDiscordWebhookUrl);
  const [sending, setSending] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'warn'; text: string } | null>(null);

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
    <div className="h-full overflow-y-auto bg-[var(--bg-root)] p-4 sm:p-6">
      <div className="mx-auto grid max-w-4xl gap-4">
        <h1 className="font-display text-2xl font-bold text-[var(--text-primary)]">Discord</h1>
        <p className="max-w-2xl text-sm text-[var(--text-secondary)]">
          Webhook działa od razu: wkleisz adres kanału i wyślesz na niego status projektu. Bot z komendami nie jest jeszcze uruchomiony.
        </p>

        {/* Tabs */}
        <div className="flex flex-wrap gap-2 text-sm">
          <button
            type="button"
            onClick={() => setTab('webhook')}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 min-h-11 font-semibold ${
              tab === 'webhook'
                ? 'bg-[var(--accent-hover)]/20 text-[var(--accent-ink)] ring-1 ring-[var(--accent)]/45'
                : 'text-[var(--text-secondary)] hover:bg-overlay/[0.04] hover:text-[var(--text-primary)]'
            }`}
          >
            <Webhook className="h-3.5 w-3.5" /> Webhook
          </button>
          <button
            type="button"
            onClick={() => setTab('slash')}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 min-h-11 font-semibold ${
              tab === 'slash'
                ? 'bg-[#5865F2]/25 text-[var(--text-secondary)] ring-1 ring-[#5865F2]/45'
                : 'text-[var(--text-secondary)] hover:bg-overlay/[0.04] hover:text-[var(--text-primary)]'
            }`}
          >
            <Terminal className="h-3.5 w-3.5" /> Bot z komendami
          </button>
        </div>

        <div className="space-y-4 rounded-2xl bg-[var(--bg-panel)] p-4 text-sm sm:p-5">
          {tab === 'slash' ? (
            <>
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-[var(--text-primary)]">
                <p className="font-bold">Bot czeka na dokończenie</p>
                <p className="mt-1 text-[12px] leading-relaxed text-[var(--text-secondary)]">
                  Komendy są przygotowane, ale funkcja <code className="font-mono-tabular text-[var(--text-primary)]">haraka-discord-bot</code> na serwerze jeszcze nie startuje. Najpierw trzeba ją naprawić, dopiero potem warto wykonać kroki poniżej.
                </p>
              </div>

              {/* Endpoint URL */}
              <div className="space-y-1.5">
                <label className="block text-[12px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                  1. Interactions Endpoint URL (wklej w Discord Developer Portal)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    readOnly
                    value={HARAKA_DISCORD_BOT_FUNCTION_URL}
                    className="font-mono-tabular min-w-0 flex-1 rounded-xl border border-overlay/[0.1] bg-[var(--bg-panel)] px-3 py-2 text-[12px] text-[var(--text-primary)]"
                  />
                  <button
                    type="button"
                    onClick={() => handleCopy('endpoint', HARAKA_DISCORD_BOT_FUNCTION_URL, 'Endpoint URL')}
                    className="flex shrink-0 items-center gap-1 rounded-xl border border-overlay/[0.12] bg-[var(--bg-elevated)] px-3 py-2 font-semibold text-[var(--text-primary)] hover:border-[#5865F2]"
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
              <div className="space-y-2 rounded-xl border border-overlay/[0.08] bg-[var(--bg-root)] p-3.5">
                <p className="text-[12px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                  Podpięcie bota
                </p>
                <ol className="list-decimal space-y-1.5 pl-4 text-[12px] leading-relaxed text-[var(--text-secondary)]">
                  <li>
                    Wejdź na{' '}
                    <a
                      href="https://discord.com/developers/applications"
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-0.5 font-semibold text-[var(--accent-text)] hover:underline"
                    >
                      Discord Developer Portal <ExternalLink className="h-3 w-3" />
                    </a>{' '}
                    → <strong>New Application</strong> (np. <em>Haraka Studio Bot</em>).
                  </li>
                  <li>
                    Skopiuj <strong>Public Key</strong> i zapisz go jako sekret{' '}
                    <code className="font-mono-tabular text-[var(--text-primary)]">DISCORD_PUBLIC_KEY</code> w{' '}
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
                  <code className="font-mono-tabular min-w-0 flex-1 overflow-x-auto rounded-lg border border-overlay/[0.08] bg-[var(--bg-root)] px-2.5 py-2 text-[12px] text-emerald-200">
                    {REGISTER_CMD}
                  </code>
                  <button
                    type="button"
                    onClick={() => handleCopy('register', REGISTER_CMD, 'Polecenie rejestracji')}
                    className="shrink-0 rounded-lg border border-overlay/[0.1] bg-[var(--bg-card)] px-2.5 py-2 text-[12px] font-bold text-[var(--text-primary)] hover:border-emerald-400"
                  >
                    {copiedKey === 'register' ? 'OK' : 'Kopiuj'}
                  </button>
                </div>
                <p className="text-[12px] text-[var(--text-muted)]">
                  Dodatkowo możesz podać <code className="font-mono-tabular text-[var(--text-secondary)]">DISCORD_GUILD_ID=ID_SERWERA</code>, żeby komendy pojawiły się w sekundę zamiast do 1 godziny.
                </p>
              </div>

              {/* Commands list */}
              <div className="space-y-1.5">
                <p className="text-[12px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                  Dostępne komendy ({DISCORD_SLASH_COMMANDS.length})
                </p>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {DISCORD_SLASH_COMMANDS.map((cmd) => (
                    <div
                      key={cmd.name}
                      className="rounded-xl border border-overlay/[0.07] bg-overlay/[0.025] px-3 py-2"
                    >
                      <code className="font-mono-tabular text-[12px] font-bold text-emerald-400">
                        {cmd.usage}
                      </code>
                      <p className="mt-0.5 text-[12px] leading-snug text-[var(--text-secondary)]">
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
                <label className="block text-[12px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                  Adres Discord Webhook kanału
                </label>
                <div className="flex gap-2">
                  <input
                    value={webhookUrl}
                    onChange={(e) => setWebhookUrl(e.target.value)}
                    placeholder="https://discord.com/api/webhooks/..."
                    className="font-mono-tabular min-w-0 flex-1 rounded-xl border border-overlay/[0.1] bg-[var(--bg-panel)] px-3 py-2 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleSaveWebhook}
                    className="shrink-0 rounded-xl border border-overlay/[0.12] bg-[var(--bg-elevated)] px-3.5 py-2 font-bold text-[var(--text-primary)] hover:border-[var(--accent)]"
                  >
                    Zapisz
                  </button>
                </div>
                <p className="text-[12px] text-[var(--text-muted)]">
                  W Discordzie: <em>Edytuj kanał → Integracje → Webhooki → Nowy Webhook → Kopiuj URL</em>. Adres
                  zapisuje się wyłącznie lokalnie w Twojej przeglądarce.
                </p>
              </div>

              {feedback && (
                <div
                  className={`rounded-xl border px-3 py-2 text-[12px] ${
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
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-overlay/[0.1] bg-[var(--bg-card)] px-3 py-2.5 font-bold text-[var(--text-primary)] hover:border-[var(--accent)] disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5 text-[var(--accent-text)]" />
                  {sending === 'test' ? 'Wysyłanie…' : 'Wyślij test'}
                </button>
                <button
                  type="button"
                  disabled={sending !== null || !currentProject}
                  onClick={() => void handleSend('project')}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-[#5865F2]/40 bg-[#5865F2]/15 px-3 py-2.5 font-bold text-[var(--text-primary)] hover:bg-[#5865F2]/25 disabled:opacity-50"
                >
                  <Bot className="h-3.5 w-3.5" />
                  {sending === 'project' ? 'Wysyłanie…' : 'Status projektu'}
                </button>
                <button
                  type="button"
                  disabled={sending !== null}
                  onClick={() => void handleSend('warmup')}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-emerald-400/40 bg-emerald-400/15 px-3 py-2.5 font-bold text-[var(--text-primary)] hover:bg-emerald-400/25 disabled:opacity-50"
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
