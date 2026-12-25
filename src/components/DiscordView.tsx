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
import {
  DISCORD_DEVELOPER_APPS_URL,
  DISCORD_SLASH_COMMANDS,
  buildProjectWebhookPayload,
  buildTestWebhookPayload,
  buildWarmupWebhookPayload,
  discordBotInviteUrl,
  isValidDiscordWebhookUrl,
  loadDiscordApplicationId,
  loadDiscordWebhookUrl,
  saveDiscordApplicationId,
  saveDiscordWebhookUrl,
  sendDiscordWebhookMessage,
} from '../lib/discordBot';
import { DISCORD_APP_ID_KNOWN, DISCORD_PORTAL_TAGS, getDiscordPortalFields } from '../lib/discordPortal';

interface DiscordViewProps {
  currentProject?: DubbingProject | null;
  onNotify?: (text: string, tone?: 'ok' | 'warn' | 'info') => void;
}

export const DiscordView: React.FC<DiscordViewProps> = ({
  currentProject = null,
  onNotify,
}) => {
  const [tab, setTab] = useState<'webhook' | 'slash'>('slash');
  const [appId, setAppId] = useState(loadDiscordApplicationId);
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
          Bot: trzy krótkie kroki, nazwy pól jak w Discord Developer Portal. Webhook jest osobno, gdy chcesz tylko wysłać status na kanał.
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
              <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
                Masz już aplikację. Wklej poniższe pola 1:1 na stronie <em>Informacje ogólne</em>, potem zielone{' '}
                <strong className="text-[var(--text-primary)]">Zapisz zmiany</strong>. Nic nie zgaduj.
              </p>
              <a
                href={`${DISCORD_DEVELOPER_APPS_URL}/${DISCORD_APP_ID_KNOWN}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[12px] font-semibold text-[var(--accent-text)] hover:underline"
              >
                Otwórz formularz Haraka Bot <ExternalLink className="h-3 w-3" />
              </a>

              <div className="space-y-2">
                {getDiscordPortalFields().map((field) => (
                  <div key={field.id} className="rounded-xl border border-[#5865F2]/25 bg-[#5865F2]/8 p-3">
                    <p className="text-[12px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">{field.label}</p>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--text-muted)]">{field.hint}</p>
                    {field.copyable ? (
                      <div className="mt-2 flex items-center gap-2">
                        <input
                          readOnly
                          value={field.value}
                          className="font-mono-tabular min-w-0 flex-1 rounded-lg border border-overlay/[0.1] bg-[var(--bg-panel)] px-3 py-2 text-[12px] text-[var(--text-primary)]"
                        />
                        <button
                          type="button"
                          onClick={() => void handleCopy(field.id, field.value, field.label)}
                          className="flex shrink-0 items-center gap-1 rounded-lg border border-overlay/[0.12] bg-[var(--bg-elevated)] px-3 py-2 font-semibold text-[var(--text-primary)] hover:border-[#5865F2]"
                        >
                          {copiedKey === field.id ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                          Kopiuj
                        </button>
                      </div>
                    ) : (
                      <p className="mt-1.5 text-xs font-semibold text-[var(--text-primary)]">
                        {field.value ? field.value : 'Zostaw puste'}
                      </p>
                    )}
                    {field.id === 'tags' && (
                      <p className="mt-1.5 text-[11px] text-[var(--text-muted)]">
                        Kolejno: {DISCORD_PORTAL_TAGS.map((t) => `„${t}”`).join(' · ')}
                      </p>
                    )}
                  </div>
                ))}
              </div>

              <div className="space-y-2 rounded-xl border border-overlay/[0.08] bg-[var(--bg-root)] p-3.5">
                <p className="text-[12px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                  Krok 2 · Zaproś bota (z uprawnieniem do ról)
                </p>
                <p className="text-[12px] leading-relaxed text-[var(--text-secondary)]">
                  ID jest już wpisane. Kliknij zaproszenie, wybierz serwer <strong className="text-[var(--text-primary)]">HARAKA STUDIO</strong> i zaakceptuj uprawnienia (wysyłanie wiadomości + zarządzanie rolami).
                </p>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    value={appId}
                    onChange={(e) => {
                      setAppId(e.target.value);
                      saveDiscordApplicationId(e.target.value);
                    }}
                    placeholder="ID aplikacji (same cyfry)"
                    inputMode="numeric"
                    className="font-mono-tabular min-w-0 flex-1 rounded-xl border border-overlay/[0.1] bg-[var(--bg-panel)] px-3 py-2 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[#5865F2] focus:outline-none"
                  />
                  {discordBotInviteUrl(appId) ? (
                    <a
                      href={discordBotInviteUrl(appId)}
                      target="_blank"
                      rel="noreferrer"
                      className="flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#5865F2] px-3.5 py-2 text-[12px] font-bold text-white hover:bg-[#4752c4]"
                    >
                      Zaproś bota na serwer <ExternalLink className="h-3 w-3" />
                    </a>
                  ) : (
                    <span className="self-center text-[12px] text-[var(--text-muted)]">
                      {appId.trim() ? 'ID powinno mieć 17–20 cyfr.' : 'Najpierw wklej ID.'}
                    </span>
                  )}
                </div>
              </div>

              <div className="space-y-2 rounded-xl border border-overlay/[0.08] bg-[var(--bg-root)] p-3.5">
                <p className="text-[12px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                  Krok 3 · Komendy
                </p>
                <p className="text-[12px] leading-relaxed text-[var(--text-secondary)]">
                  Na serwerze zrób rolę o nazwie <strong className="text-[var(--text-primary)]">✅</strong> (albo bot ją zrobi przy /setup). Przeciągnij rolę bota <em>powyżej</em> roli ✅. Potem na kanale #weryfikacja wpisz <code className="text-emerald-400">/setup</code>. Tokenu bota nie wklejaj tutaj — jak formularz będzie zapisany, daj znać, włączę komendy.
                </p>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {DISCORD_SLASH_COMMANDS.map((cmd) => (
                    <div key={cmd.name} className="rounded-xl border border-overlay/[0.07] bg-overlay/[0.025] px-3 py-2">
                      <code className="font-mono-tabular text-[12px] font-bold text-emerald-400">{cmd.usage}</code>
                      <p className="mt-0.5 text-[12px] leading-snug text-[var(--text-secondary)]">{cmd.description}</p>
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
