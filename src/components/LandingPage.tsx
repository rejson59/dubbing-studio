import React, { useState } from 'react';
import {
  ArrowRight,
  ArrowUp,
  AudioWaveform,
  Check,
  CheckCircle2,
  ChevronDown,
  Clapperboard,
  Copy,
  Headphones,
  Loader2,
  MessageSquare,
  Mic2,
  Play,
  Send,
  Sparkles,
  Users,
  Wand2,
  X,
} from 'lucide-react';
import { APP_BUILD_ID, APP_RELEASE, formatAppBuildLabel } from '../lib/appBuild';
import { SUPABASE_ANON_KEY, SUPABASE_URL } from '../lib/supabaseConfig';
import { youtubeThumbnailUrls } from '../lib/youtube';
import { MicTestWidget } from './MicTestWidget';

const DISCORD_INVITE_URL = 'https://discord.gg/qXUQcr44EN';

const DiscordIcon: React.FC<{ className?: string }> = ({ className = 'h-4 w-4' }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
    <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.061 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z" />
  </svg>
);

const PROJECTS = [
  {
    id: 'paws-of-purity',
    title: 'Łapy Oczyszczenia — Zwiastun i Pilot',
    status: 'W produkcji · Priorytet #1',
    youtubeId: 'utFLIzgzaZo',
    roles: ['Mylo Weathers', 'Ivy Evergreen', 'Malachi (Mal)', 'Sox', 'Shiloh', 'Rico', 'Mr. Howl'],
    stage: 2,
    note: 'Startujemy od polskiego dubbingu zwiastuna, a równolegle szlifujemy pełny skrypt pilota (Paws of Purity) i kompletujemy obsadę.',
  },
  {
    id: 'calling-all-villains',
    title: 'Wzywam wszystkich złoczyńców — Pilot',
    status: 'Nowy serial · Casting',
    youtubeId: '3AFJtcP2cp0',
    roles: ['Mr. Puzzles', 'Mr. WPNZ', 'The Pink Thing', 'Lord General', 'Lady Killer', 'The Big Bad'],
    stage: 2,
    note: 'ZAMination / Glitch. Zwiastun i pilot jako puste sloty pod własny MP4 — obsada Batch Z już jest.',
  },
  {
    id: 'gameoverse',
    title: 'Gameoverse — Zwiastun i Pilot',
    status: 'Nowy serial · Casting',
    youtubeId: 'V2Gx9icNQiA',
    roles: ['Kit Bodega', 'Kaboodle', 'Gobbles', 'Flappers', 'Snappers', 'Fold'],
    stage: 2,
    note: 'Glitch / RubberRoss. Oficjalny zwiastun na YouTube, pilot pod własny MP4, obsada Farcade gotowa.',
  },
] as const;

const OfficialYtThumb: React.FC<{ videoId: string; className?: string }> = ({ videoId, className }) => {
  const urls = youtubeThumbnailUrls(videoId);
  const [index, setIndex] = useState(0);
  const src = urls[index];
  if (!src) return null;
  return (
    <img
      src={src}
      alt=""
      loading="lazy"
      onError={() => setIndex((i) => i + 1)}
      className={className}
    />
  );
};

/** Stages shown on the project cards; `stage` above is the number of the current one. */
const STAGES = ['Plany', 'Casting', 'Nagrania', 'Montaż', 'Premiera'] as const;

const OPEN_ROLES = [
  {
    icon: Mic2,
    title: 'Głosy / aktorzy dubbingowi',
    formRole: 'Dubbing / głos',
    desc: 'Role główne, poboczne i epizody. Nie musisz mieć „ładnego” głosu — dziwny, piskliwy albo chropawy tembr często nadaje postaci charakteru.',
  },
  {
    icon: Clapperboard,
    title: 'Tłumaczenie i adaptacja PL',
    formRole: 'Tłumaczenie i adaptacja PL',
    desc: 'Pomoc przy żywych dialogach, dopasowaniu tekstu pod ruch ust i wyłapywaniu zgrzytów.',
  },
  {
    icon: AudioWaveform,
    title: 'Montaż audio i realizacja',
    formRole: 'Montaż audio / realizacja',
    desc: 'Czyszczenie ścieżek, wyrównywanie głośności, drobne efekty i składanie odcinków w całość.',
  },
  {
    icon: Wand2,
    title: 'Grafika, napisy i pomoc wideo',
    formRole: 'Grafika / napisy / wideo',
    desc: 'Miniatury, napisy, proste montaże klipów albo po prostu ogarnięta głowa do organizacji.',
  },
] as const;

const ROLE_OPTIONS = [
  'Dubbing / głos',
  'Tłumaczenie i adaptacja PL',
  'Montaż audio / realizacja',
  'Grafika / napisy / wideo',
  'Inna sprawa / współpraca',
] as const;

const HOW_TO_JOIN_STEPS = [
  {
    num: '01',
    title: 'Wpadnij na Discorda lub napisz',
    desc: 'Dołącz na nasz serwer albo wyślij formularz niżej — bez stresu, bez CV i bez korporacyjnych rozmów.',
  },
  {
    num: '02',
    title: 'Zrób krótki test głosu',
    desc: 'Możesz użyć 5-sekundowego „Testu mikrofalówki” na tej stronie albo podesłać krótką próbkę w wiadomości.',
  },
  {
    num: '03',
    title: 'Wybierz rolę i nagrywamy',
    desc: 'Dobieramy pasującą postać (lub zadanie z tłumaczenia/montażu) i wspólnie składamy nasze pierwsze odcinki.',
  },
] as const;

const FAQ_ITEMS = [
  {
    q: 'Czy muszę mieć doświadczenie aktorskie albo profesjonalne studio?',
    a: 'Nie! Większość osób zaczyna od zera. Wystarczy zwykły mikrofon USB lub przyzwoity headset w miarę cichym pokoju i chęć poćwiczenia głosu.',
  },
  {
    q: 'Mój głos jest dziwny / wstydzę się go — mam w ogóle próbować?',
    a: 'Tak, i nie masz się czego wstydzić. W dubbingu nie szukamy jednego „ładnego” głosu. Każdy wyjątkowy tembr — chrypka, nosowość, pisk, niski pomruk — może być dokładnie tym, czego dana postać potrzebuje. Wstyd zostaw w domu, mikrofon nie gryzie.',
  },
  {
    q: 'Czy udział w Haraka Studio jest płatny?',
    a: 'To niezależny, hobbystyczny projekt fan-dubbingowy tworzony z pasji. Nikt nie wymaga tu pełnego etatu — działamy na spokojnie, w wolnym czasie.',
  },
  {
    q: 'Ile czasu tygodniowo trzeba poświęcić?',
    a: 'Tyle, ile akurat możesz — czasem wystarczy nagranie kilku kwestii raz w tygodniu albo pomoc przy krótkim fragmencie tekstu czy napisów.',
  },
  {
    q: 'Kiedy ukaże się pierwszy gotowy odcinek?',
    a: 'Startujemy od polskiego dubbingu finałowego zwiastuna „Łap Oczyszczenia”, a równolegle szlifujemy scenariusz pilota. Gdy tylko będzie gotowy — wrzucimy info na Discordzie.',
  },
  {
    q: 'Nie chcę podkładać głosu — mogę pomóc inaczej?',
    a: 'Jasne! Bardzo przydają się tłumacze/adaptatorzy PL, osoby do napisów, montażu audio/wideo, miniaturek oraz organizacji ekipy.',
  },
] as const;

export const LandingPage: React.FC = () => {
  const [nickname, setNickname] = useState('');
  const [contact, setContact] = useState('');
  const [role, setRole] = useState<string>(ROLE_OPTIONS[0]);
  const [sampleUrl, setSampleUrl] = useState('');
  const [message, setMessage] = useState('');
  const [noMicrowave, setNoMicrowave] = useState(false);
  const [honeypot, setHoneypot] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitState, setSubmitState] = useState<'idle' | 'success' | 'error'>('idle');
  const [errorText, setErrorText] = useState<string | null>(null);
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);
  const [copiedDiscord, setCopiedDiscord] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorText(null);

    if (honeypot.trim()) {
      setSubmitState('success');
      return;
    }

    const cleanNick = nickname.trim();
    const cleanContact = contact.trim();
    const cleanMsg = message.trim();
    const cleanSample = sampleUrl.trim();

    if (cleanNick.length < 2) {
      setErrorText('Podaj swój nick lub imię (min. 2 znaki).');
      return;
    }
    if (cleanContact.length < 3) {
      setErrorText('Podaj kontakt (nick na Discordzie albo e-mail), żebyśmy mogli odpisać.');
      return;
    }
    if (cleanMsg.length < 5) {
      setErrorText('Napisz choć krótką wiadomość (min. 5 znaków).');
      return;
    }
    if (!noMicrowave) {
      setErrorText('Zaznacz potwierdzenie, że nie gadasz przez mikrofalówkę.');
      return;
    }
    if (cleanSample && !/^https?:\/\//i.test(cleanSample)) {
      setErrorText('Link do próbki powinien zaczynać się od https:// albo http://.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/haraka_contact_messages`, {
        method: 'POST',
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
          'Content-Type': 'application/json',
          Prefer: 'return=minimal',
        },
        body: JSON.stringify({
          nickname: cleanNick.slice(0, 80),
          contact: cleanContact.slice(0, 160),
          role: role.slice(0, 80),
          message: cleanMsg.slice(0, 2000),
          sample_url: cleanSample ? cleanSample.slice(0, 300) : null,
          source: 'landing',
        }),
      });

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      setSubmitState('success');
      setNickname('');
      setContact('');
      setSampleUrl('');
      setMessage('');
      setNoMicrowave(false);
    } catch {
      setSubmitState('error');
      setErrorText('Nie udało się wysłać zgłoszenia — wbij bezpośrednio na naszego Discorda poniżej.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative min-h-screen overflow-x-clip bg-[var(--bg-root)] text-[var(--text-primary)]">
      {/* Subtle atmospheric Haraka Noir lighting */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
        <div className="absolute -top-48 right-[-10%] h-[640px] w-[640px] rounded-full bg-[var(--accent)]/[0.14] blur-[140px]" />
        <div className="absolute top-[40%] -left-56 h-[520px] w-[520px] rounded-full bg-[var(--accent)]/[0.11] blur-[150px]" />
        <div className="absolute bottom-[-120px] right-[18%] h-[420px] w-[420px] rounded-full bg-[var(--accent-hover)]/[0.07] blur-[130px]" />
        <div
          className="absolute inset-0 opacity-[0.03]"
          style={{
            backgroundImage: 'radial-gradient(rgba(246,238,238,0.85) 0.7px, transparent 0.7px)',
            backgroundSize: '28px 28px',
          }}
        />
      </div>

      {/* Header */}
      <header className="sticky top-0 z-40 border-b border-overlay/[0.065] bg-[var(--bg-root)]/82 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-5 sm:px-8">
          <a href="#top" className="group flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center overflow-hidden rounded-full border border-overlay/20 bg-[var(--bg-card)] shadow-[0_0_20px_rgba(0,0,0,0.55)] transition group-hover:border-[var(--accent)]/60">
              <img
                src="./haraka-logo.jpg"
                alt="Haraka Studio"
                className="h-full w-full object-cover"
              />
            </div>
            <div className="flex items-center gap-2.5">
              <span className="font-display text-base font-bold tracking-tight text-[var(--text-primary)]">
                Haraka Studio
              </span>
              <span className="hidden rounded-full border border-[var(--accent)]/35 bg-[var(--accent)]/15 px-2 py-0.5 font-mono-tabular text-[12px] font-semibold uppercase tracking-wider text-[var(--accent-ink)] sm:inline-flex">
                W rozwoju
              </span>
            </div>
          </a>

          <nav className="hidden items-center gap-7 text-[13px] font-medium text-[var(--text-secondary)] md:flex">
            <a href="#o-nas" className="transition hover:text-[var(--text-primary)]">
              O nas
            </a>
            <a href="#projekty" className="transition hover:text-[var(--text-primary)]">
              Projekty
            </a>
            <a href="#rekrutacja" className="transition hover:text-[var(--text-primary)]">
              Rekrutacja
            </a>
            <a href="#faq" className="transition hover:text-[var(--text-primary)]">
              FAQ
            </a>
            <a href="#kontakt" className="transition hover:text-[var(--text-primary)]">
              Kontakt
            </a>
          </nav>

          <a
            href={DISCORD_INVITE_URL}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-2 rounded-full bg-[var(--text-primary)] px-4 py-2 text-[13px] font-bold text-[var(--bg-canvas)] shadow-[0_4px_20px_rgba(246,238,238,0.12)] transition hover:brightness-95 active:scale-[0.98]"
          >
            <DiscordIcon className="h-4 w-4 text-[#5865F2]" />
            <span>Discord</span>
          </a>
        </div>
      </header>

      <main id="top" className="relative z-10">
        {/* Hero */}
        <section className="mx-auto grid max-w-6xl items-center gap-12 px-5 pt-14 pb-20 sm:px-8 sm:pt-20 sm:pb-24 lg:grid-cols-[1.15fr_0.85fr] lg:gap-16 lg:pt-24">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-[var(--accent)]/30 bg-[var(--bg-card)]/90 px-3.5 py-1.5 text-[12px] font-semibold tracking-wide text-[var(--accent-ink)]">
              <span className="h-2 w-2 rounded-full bg-[var(--accent-hover)] shadow-[0_0_10px_#f43f5e]" />
              Niezależne polskie studio fan-dubbingowe · w rozwoju
            </div>

            <h1 className="font-display mt-6 text-[2.45rem] font-extrabold leading-[1.06] tracking-[-0.03em] text-[var(--text-primary)] sm:text-5xl lg:text-[3.5rem]">
              Polskie głosy dla{' '}
              <span className="bg-gradient-to-r from-[var(--text-primary)] via-[var(--accent-hover)] to-[var(--accent-hover)] bg-clip-text text-transparent">
                historii, które kochamy.
              </span>
            </h1>

            <p className="mt-5 max-w-xl text-base leading-relaxed text-[var(--text-secondary)] sm:text-[1.06rem]">
              <strong className="font-semibold text-[var(--text-primary)]">Haraka Studio</strong> to świeża,
              niezależna ekipa fanów dubbingu i animacji. Dopiero się rozwijamy, kompletujemy skład
              i tworzymy nasze pierwsze polskie dubbingi — bez korporacyjnej otoczki, za to z sercem
              do klimatu i dźwięku.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3.5">
              <a
                href={DISCORD_INVITE_URL}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 rounded-xl bg-[var(--text-primary)] px-5 py-3 text-sm font-bold text-[var(--bg-canvas)] shadow-[0_10px_32px_rgba(0,0,0,0.55)] transition hover:brightness-95 active:scale-[0.99]"
              >
                <DiscordIcon className="h-4 w-4 text-[#5865F2]" />
                <span>Wbijaj na Discorda</span>
                <ArrowRight className="h-4 w-4" />
              </a>
              <a
                href="#kontakt"
                className="inline-flex items-center gap-2 rounded-xl border border-overlay/[0.12] bg-[var(--bg-card)]/90 px-5 py-3 text-sm font-semibold text-[var(--text-primary)] transition hover:border-[var(--accent)]/50 hover:bg-[var(--bg-elevated)]"
              >
                <MessageSquare className="h-4 w-4 text-[var(--accent-text)]" />
                <span>Napisz do nas</span>
              </a>
              <a
                href="/studio"
                className="inline-flex items-center gap-2 rounded-xl border border-[var(--accent)]/35 bg-[var(--accent)]/10 px-5 py-3 text-sm font-semibold text-[var(--accent-ink)] transition hover:border-[var(--accent)]/60 hover:bg-[var(--accent)]/20"
              >
                <Headphones className="h-4 w-4" />
                <span>Otwórz studio</span>
              </a>
            </div>

            <div className="mt-9 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-overlay/[0.065] pt-5 text-xs text-[var(--text-muted)]">
              <span className="inline-flex items-center gap-2">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                Dubbingi są dopiero tworzone
              </span>
              <span className="inline-flex items-center gap-2">
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent-hover)]" />
                Rekrutacja otwarta
              </span>
              <span className="inline-flex items-center gap-2">
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--text-primary)]" />
                Jedyne wymaganie: bez mikrofalówki
              </span>
            </div>
          </div>

          {/* Emblem card */}
          <div className="relative mx-auto w-full max-w-[360px] lg:max-w-[400px]">
            <div className="relative rounded-[2rem] border border-overlay/[0.09] bg-gradient-to-b from-[var(--bg-card)] via-[var(--bg-panel)] to-[var(--bg-root)] p-6 shadow-[0_30px_90px_rgba(0,0,0,0.72)]">
              <div className="flex items-center justify-between text-[12px] font-semibold uppercase tracking-[0.18em] text-[var(--text-secondary)]">
                <span className="inline-flex items-center gap-1.5 font-mono-tabular">
                  <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent-hover)]" />
                  PL Fan-Dub
                </span>
                <span className="font-mono-tabular text-[var(--text-secondary)]">Rekrutacja otwarta</span>
              </div>

              <div className="relative mx-auto my-6 aspect-square w-full max-w-[270px] overflow-hidden rounded-full border border-overlay/20 bg-[var(--bg-root)] p-2 shadow-[0_0_60px_rgba(0,0,0,0.55)]">
                <img
                  src="./haraka-logo.jpg"
                  alt="Logo Haraka Studio — karmazynowa róża w pierścieniu"
                  className="h-full w-full rounded-full object-cover"
                />
              </div>

              <div className="rounded-xl border border-overlay/[0.07] bg-[var(--bg-root)]/90 px-4 py-3 text-center">
                <p className="font-display text-sm font-bold text-[var(--text-primary)]">
                  „Nie mamy jeszcze Oscara.
                  <br className="hidden sm:block" /> Ale mamy zapał i mikrofony.”
                </p>
                <p className="mt-1 text-[12px] text-[var(--text-muted)]">
                  (I nie nagrywamy w kuchni przez mikrofalówkę.)
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* 01 · Kim jesteśmy */}
        <section id="o-nas" className="scroll-mt-20 border-t border-overlay/[0.06]">
          <div className="mx-auto max-w-6xl px-5 py-20 sm:px-8">
            <div className="max-w-2xl">
              <p className="font-mono-tabular text-[12px] font-semibold uppercase tracking-[0.2em] text-[var(--accent-text)]">
                01 · Kim jesteśmy
              </p>
              <h2 className="font-display mt-2.5 text-3xl font-bold tracking-tight text-[var(--text-primary)] sm:text-4xl">
                Dopiero się rozwijamy — i mówimy o tym wprost.
              </h2>
              <p className="mt-3.5 text-sm leading-relaxed text-[var(--text-secondary)] sm:text-base">
                Nie udajemy wielkiej wytwórni z budżetem, siedzibą i kolejką premier. Jesteśmy małą
                grupą, która właśnie stawia fundamenty, szlifuje warsztat i szuka ludzi na tej samej
                fali.
              </p>
            </div>

            <div className="mt-10 grid gap-5 md:grid-cols-3">
              <article className="rounded-2xl border border-overlay/[0.075] bg-[var(--bg-panel)]/95 p-6 transition hover:border-[var(--accent)]/35">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--accent)]/25 bg-[var(--accent)]/12 text-[var(--accent-ink)]">
                  <Sparkles className="h-5 w-5" />
                </div>
                <h3 className="font-display mt-4 text-lg font-bold text-[var(--text-primary)]">
                  Świeży start bez spinki
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)]">
                  Budujemy wszystko od podstaw. Każdy odcinek ma być lepszy od poprzedniego —
                  uczymy się razem i pomagamy sobie nawzajem zamiast oceniać z góry.
                </p>
              </article>

              <article className="rounded-2xl border border-overlay/[0.075] bg-[var(--bg-panel)]/95 p-6 transition hover:border-[var(--accent)]/35">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-overlay/15 bg-overlay/[0.05] text-[var(--text-primary)]">
                  <Headphones className="h-5 w-5" />
                </div>
                <h3 className="font-display mt-4 text-lg font-bold text-[var(--text-primary)]">
                  Dubbingi są w trakcie tworzenia
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)]">
                  Na ten moment nie mamy jeszcze gotowych premier do publikacji — właśnie
                  dopracowujemy scenariusze, synchronizację i obsadę do pierwszych produkcji.
                </p>
              </article>

              <article className="rounded-2xl border border-overlay/[0.075] bg-[var(--bg-panel)]/95 p-6 transition hover:border-[var(--accent)]/35">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-400/25 bg-emerald-400/10 text-emerald-400">
                  <Users className="h-5 w-5" />
                </div>
                <h3 className="font-display mt-4 text-lg font-bold text-[var(--text-primary)]">
                  Ekipa na pierwszym miejscu
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)]">
                  Wszystko koordynujemy w naszym małym, ogarniętym gronie na Discordzie — zero
                  chaosu i luźna atmosfera podczas pracy nad rolami.
                </p>
              </article>
            </div>
          </div>
        </section>

        {/* 02 · Nad czym pracujemy */}
        <section id="projekty" className="scroll-mt-20 border-t border-overlay/[0.06] bg-[var(--bg-root)]/70">
          <div className="mx-auto max-w-6xl px-5 py-20 sm:px-8">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
              <div className="max-w-2xl">
                <p className="font-mono-tabular text-[12px] font-semibold uppercase tracking-[0.2em] text-[var(--accent-text)]">
                  02 · Nad czym pracujemy
                </p>
                <h2 className="font-display mt-2.5 text-3xl font-bold tracking-tight text-[var(--text-primary)] sm:text-4xl">
                  Pierwsze dubbingi w przygotowaniu
                </h2>
              </div>
            </div>

            <div className="mt-10 grid gap-5 md:grid-cols-2">
              {PROJECTS.map((proj, i) => (
                <article
                  key={proj.id}
                  className={`overflow-hidden rounded-2xl bg-[var(--bg-panel)] ${i === 0 ? 'md:col-span-2 md:grid md:grid-cols-[1.25fr_1fr]' : ''}`}
                >
                  {proj.youtubeId && (
                    <a
                      href={`https://www.youtube.com/watch?v=${proj.youtubeId}`}
                      target="_blank"
                      rel="noreferrer"
                      className="group relative block aspect-video overflow-hidden bg-black md:aspect-auto md:min-h-80"
                    >
                      <OfficialYtThumb
                        videoId={proj.youtubeId}
                        className="absolute inset-0 h-full w-full object-cover transition duration-300 group-hover:scale-[1.02]"
                      />
                      <span className="absolute bottom-3 left-3 inline-flex items-center gap-2 rounded-full bg-black/80 px-3 py-1.5 text-sm font-semibold text-white">
                        <Play className="h-4 w-4 fill-current" /> Oryginalny zwiastun
                      </span>
                    </a>
                  )}
                  <div className="p-6">
                    <p className="text-sm font-semibold text-[var(--accent-text)]">{proj.status}</p>
                    <h3 className="font-display mt-1 text-2xl font-bold text-[var(--text-primary)]">{proj.title}</h3>
                    <p className="mt-2.5 text-sm leading-relaxed text-[var(--text-secondary)]">{proj.note}</p>
                    <div
                      role="img"
                      aria-label={`Etap ${proj.stage + 1} z ${STAGES.length}: ${STAGES[proj.stage]}`}
                      className="mt-5 grid grid-cols-5 gap-1 text-[12px]"
                    >
                      {STAGES.map((stage, n) => (
                        <span key={stage} className={n === proj.stage ? 'font-bold text-[var(--text-primary)]' : 'text-[var(--text-muted)]'}>
                          <span className={`mb-1.5 block h-1.5 rounded-full ${n <= proj.stage ? 'bg-[var(--accent)]' : 'bg-overlay/10'}`} />
                          {stage}
                        </span>
                      ))}
                    </div>
                    {proj.roles.length > 0 && (
                      <div className="mt-6">
                        <h4 className="text-sm font-bold text-[var(--text-primary)]">Role w pilocie</h4>
                        <p className="mt-1 text-sm text-[var(--text-secondary)]">Kliknij postać, żeby zgłosić się na próbę głosu.</p>
                        <div className="mt-3 flex flex-wrap gap-2">
                          {proj.roles.map((name) => (
                            <button
                              key={name}
                              type="button"
                              onClick={() => {
                                setRole('Dubbing / głos');
                                setMessage((m) => m || `Chcę spróbować roli: ${name}. `);
                                document.getElementById('kontakt')?.scrollIntoView({ behavior: 'smooth' });
                              }}
                              className="min-h-9 rounded-full border border-overlay/15 px-3 text-sm text-[var(--text-primary)] hover:border-[var(--accent)]"
                            >
                              {name}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* 03 · Rekrutacja */}
        <section id="rekrutacja" className="scroll-mt-20 border-t border-overlay/[0.06]">
          <div className="mx-auto max-w-6xl px-5 py-20 sm:px-8">
            <div className="max-w-2xl">
              <p className="font-mono-tabular text-[12px] font-semibold uppercase tracking-[0.2em] text-[var(--accent-text)]">
                03 · Rekrutacja
              </p>
              <h2 className="font-display mt-2.5 text-3xl font-bold tracking-tight text-[var(--text-primary)] sm:text-4xl">
                Szukamy nowych osób do ekipy
              </h2>
              <p className="mt-3.5 text-sm leading-relaxed text-[var(--text-secondary)] sm:text-base">
                Lubisz dubbing, lubisz tłumaczyć albo dłubać w audio? Wbijaj — nie musisz mieć
                papierów, doświadczenia ani profesjonalnego studia w domu. I nie wstydź się głosu:
                każdy wyjątkowy, nawet dziwny tembr może nadać postaci charakteru, którego
                „ładny” głos nie da.
              </p>
            </div>

            <div className="mt-10 grid gap-6 lg:grid-cols-[1.08fr_0.92fr]">
              <div className="relative overflow-hidden rounded-3xl border border-overlay/[0.08] bg-gradient-to-br from-[var(--bg-elevated)] via-[var(--bg-panel)] to-[var(--bg-root)] p-7 shadow-[0_24px_80px_rgba(0,0,0,0.55)] sm:p-10">
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -top-20 -right-20 h-60 w-60 rounded-full bg-[var(--accent-hover)]/20 blur-3xl"
                />
                <div className="relative">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--accent)]/45 bg-[var(--accent)]/20 px-3 py-1 font-mono-tabular text-[12px] font-bold uppercase tracking-[0.18em] text-[var(--accent-ink)]">
                    Jedyne wymaganie
                  </span>

                  <p className="mt-5 text-sm text-[var(--text-secondary)]">
                    Warunek, żeby dołączyć do Haraka Studio:
                  </p>

                  <blockquote className="font-display mt-2 text-3xl font-extrabold leading-[1.1] tracking-tight text-[var(--text-primary)] sm:text-4xl lg:text-[2.65rem]">
                    „Żebyś nie gadał przez mikrofalówkę.”
                  </blockquote>

                  <p className="mt-5 max-w-lg text-sm leading-relaxed text-[var(--text-secondary)]">
                    Nie musisz mieć mikrofonu za kilka tysięcy. Wystarczy zwykły, wyraźny głos bez
                    trzasków, dudnienia i echa jak z garażu — nawet sensowny headset albo mikrofon
                    USB spokojnie da radę. Liczą się chęci i to, żeby dało się Cię normalnie
                    zrozumieć.
                  </p>

                  <div className="mt-7 flex flex-wrap gap-2.5 text-xs font-medium">
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-3 py-1 text-emerald-200">
                      <Check className="h-3.5 w-3.5" /> Zwykły USB / dobry headset
                    </span>
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-3 py-1 text-emerald-200">
                      <Check className="h-3.5 w-3.5" /> W miarę cichy pokój
                    </span>
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--accent)]/40 bg-[var(--accent)]/15 px-3 py-1 text-[var(--accent-ink)]">
                      <X className="h-3.5 w-3.5" /> Głos z mikrofalówki
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-3">
                {OPEN_ROLES.map((roleItem) => {
                  const Icon = roleItem.icon;
                  return (
                    <button
                      type="button"
                      key={roleItem.title}
                      onClick={() => {
                        setRole(roleItem.formRole);
                        document.getElementById('kontakt')?.scrollIntoView({ behavior: 'smooth' });
                      }}
                      className="group flex w-full items-start gap-3.5 rounded-2xl border border-overlay/[0.075] bg-[var(--bg-panel)] p-4 text-left transition hover:border-[var(--accent)]/45 hover:bg-[var(--bg-card)]"
                    >
                      <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--accent)]/25 bg-[var(--accent)]/12 text-[var(--accent-ink)] transition group-hover:bg-[var(--accent)]/25">
                        <Icon className="h-4 w-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="font-display text-sm font-bold text-[var(--text-primary)]">
                            {roleItem.title}
                          </h3>
                          <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)] transition group-hover:translate-x-0.5 group-hover:text-[var(--accent-text)]" />
                        </div>
                        <p className="mt-0.5 text-xs leading-relaxed text-[var(--text-secondary)]">
                          {roleItem.desc}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* 03b · Jak dołączyć & FAQ */}
        <section id="faq" className="scroll-mt-20 border-t border-overlay/[0.06]">
          <div className="mx-auto max-w-6xl px-5 py-20 sm:px-8">
            <div className="grid gap-12 lg:grid-cols-[0.95fr_1.05fr]">
              <div>
                <p className="font-mono-tabular text-[12px] font-semibold uppercase tracking-[0.2em] text-[var(--accent-text)]">
                  Jak to działa
                </p>
                <h2 className="font-display mt-2.5 text-2xl font-bold tracking-tight text-[var(--text-primary)] sm:text-3xl">
                  3 proste kroki, żeby dołączyć
                </h2>
                <div className="mt-6 space-y-3">
                  {HOW_TO_JOIN_STEPS.map((step) => (
                    <div
                      key={step.num}
                      className="flex gap-4 rounded-2xl border border-overlay/[0.07] bg-[var(--bg-panel)] p-4"
                    >
                      <span className="font-mono-tabular flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--accent)]/35 bg-[var(--accent)]/15 text-xs font-bold text-[var(--accent-ink)]">
                        {step.num}
                      </span>
                      <div>
                        <h3 className="font-display text-sm font-bold text-[var(--text-primary)]">
                          {step.title}
                        </h3>
                        <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                          {step.desc}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <p className="font-mono-tabular text-[12px] font-semibold uppercase tracking-[0.2em] text-[var(--accent-text)]">
                  FAQ
                </p>
                <h2 className="font-display mt-2.5 text-2xl font-bold tracking-tight text-[var(--text-primary)] sm:text-3xl">
                  Najczęstsze pytania
                </h2>
                <div className="mt-6 space-y-2.5">
                  {FAQ_ITEMS.map((item, idx) => {
                    const isOpen = openFaqIdx === idx;
                    return (
                      <div
                        key={item.q}
                        className="overflow-hidden rounded-2xl border border-overlay/[0.07] bg-[var(--bg-panel)]"
                      >
                        <button
                          type="button"
                          aria-expanded={isOpen}
                          onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                          className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left text-sm font-semibold text-[var(--text-primary)] transition hover:bg-overlay/[0.03]"
                        >
                          <span>{item.q}</span>
                          <ChevronDown
                            className={`h-4 w-4 shrink-0 text-[var(--accent-text)] transition-transform ${
                              isOpen ? 'rotate-180' : ''
                            }`}
                          />
                        </button>
                        {isOpen && (
                          <div className="border-t border-overlay/[0.05] px-4 py-3 text-xs leading-relaxed text-[var(--text-secondary)]">
                            {item.a}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 04 · Kontakt i Discord */}
        <section id="kontakt" className="scroll-mt-20 border-t border-overlay/[0.06] bg-[var(--bg-root)]/75">
          <div className="mx-auto max-w-6xl px-5 py-20 sm:px-8">
            <div className="grid gap-8 lg:grid-cols-[0.88fr_1.12fr] lg:items-start">
              <div>
                <p className="font-mono-tabular text-[12px] font-semibold uppercase tracking-[0.2em] text-[var(--accent-text)]">
                  04 · Kontakt
                </p>
                <h2 className="font-display mt-2.5 text-3xl font-bold tracking-tight text-[var(--text-primary)] sm:text-4xl">
                  Napisz do nas albo wpadnij na Discorda
                </h2>
                <p className="mt-3.5 text-sm leading-relaxed text-[var(--text-secondary)]">
                  Chcesz wziąć udział w castingu, pomóc w montażu albo po prostu zapytać, co u nas
                  słychać? Wyślij wiadomość obok — albo od razu dołącz na nasz serwer Discord, tam
                  odpowiadamy najszybciej.
                </p>

                <div className="mt-7 rounded-2xl border border-[#5865F2]/35 bg-gradient-to-br from-[var(--bg-elevated)] to-[var(--bg-panel)] p-5">
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#5865F2] text-[var(--text-primary)] shadow-[0_0_24px_rgba(88,101,242,0.4)]">
                      <DiscordIcon className="h-5 w-5" />
                    </div>
                    <div>
                      <p className="font-display text-sm font-bold text-[var(--text-primary)]">
                        Serwer Discord Haraka Studio
                      </p>
                      <p className="text-xs text-[var(--text-secondary)]">
                        Castingi, rozmowy, ogłoszenia i luźna ekipa
                      </p>
                    </div>
                  </div>
                  <a
                    href={DISCORD_INVITE_URL}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#5865F2] px-4 py-2.5 text-sm font-bold text-[var(--text-primary)] transition hover:bg-[#4b57e0]"
                  >
                    <DiscordIcon className="h-4 w-4" />
                    <span>Dołącz na Discorda</span>
                    <ArrowRight className="h-4 w-4" />
                  </a>
                  <div className="mt-2.5 flex items-center justify-center gap-2">
                    <p className="font-mono-tabular text-[12px] text-[var(--text-secondary)]">
                      discord.gg/qXUQcr44EN
                    </p>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(DISCORD_INVITE_URL);
                          setCopiedDiscord(true);
                          window.setTimeout(() => setCopiedDiscord(false), 1800);
                        } catch {
                          /* ignore */
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-overlay/[0.1] bg-overlay/[0.04] px-2 py-0.5 text-[12px] font-semibold text-[var(--text-primary)] transition hover:bg-overlay/[0.09]"
                      title="Skopiuj link zaproszenia na Discorda"
                    >
                      {copiedDiscord ? (
                        <Check className="h-3 w-3 text-emerald-400" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      {copiedDiscord ? 'Skopiowano' : 'Kopiuj link'}
                    </button>
                  </div>
                </div>

                <MicTestWidget />
              </div>

              {/* Working Supabase Contact Form */}
              <div className="rounded-3xl border border-overlay/[0.085] bg-[var(--bg-panel)] p-6 shadow-[0_24px_70px_rgba(0,0,0,0.5)] sm:p-8">
                {submitState === 'success' ? (
                  <div className="flex flex-col items-center py-8 text-center">
                    <div className="flex h-14 w-14 items-center justify-center rounded-full border border-emerald-400/35 bg-emerald-400/12 text-emerald-400">
                      <CheckCircle2 className="h-7 w-7" />
                    </div>
                    <h3 className="font-display mt-4 text-xl font-bold text-[var(--text-primary)]">
                      Wiadomość poszła!
                    </h3>
                    <p className="mt-2 max-w-md text-sm leading-relaxed text-[var(--text-secondary)]">
                      Dzięki za zgłoszenie do Haraka Studio. Odezwemy się na podany kontakt — a jeśli
                      chcesz szybciej pogadać z ekipą, wbij od razu na naszego Discorda.
                    </p>
                    <div className="mt-6 flex flex-wrap justify-center gap-3">
                      <a
                        href={DISCORD_INVITE_URL}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-2 rounded-xl bg-[#5865F2] px-4 py-2.5 text-xs font-bold text-[var(--text-primary)] hover:bg-[#4b57e0]"
                      >
                        <DiscordIcon className="h-4 w-4" />
                        Otwórz Discorda
                      </a>
                      <button
                        type="button"
                        onClick={() => setSubmitState('idle')}
                        className="rounded-xl border border-overlay/[0.12] bg-[var(--bg-root)] px-4 py-2.5 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent)]/50"
                      >
                        Wyślij kolejną wiadomość
                      </button>
                    </div>
                  </div>
                ) : (
                  <form onSubmit={handleSubmit} className="space-y-4" noValidate>
                    <div>
                      <h3 className="font-display text-lg font-bold text-[var(--text-primary)]">
                        Formularz kontaktowy / zgłoszenie
                      </h3>
                      <p className="mt-1 text-xs text-[var(--text-muted)]">
                        Wszystkie pola z gwiazdką są wymagane. Zero spamu — trafia prosto do ekipy.
                      </p>
                    </div>

                    {/* Honeypot */}
                    <input
                      type="text"
                      name="website"
                      value={honeypot}
                      onChange={(e) => setHoneypot(e.target.value)}
                      tabIndex={-1}
                      autoComplete="off"
                      aria-hidden="true"
                      className="hidden"
                    />

                    <div className="grid gap-4 sm:grid-cols-2">
                      <label className="block">
                        <span className="text-[12px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                          Nick / Imię *
                        </span>
                        <input
                          type="text"
                          value={nickname}
                          onChange={(e) => setNickname(e.target.value)}
                          placeholder="np. Kuba / MyloFan"
                          maxLength={80}
                          required
                          className="mt-1.5 w-full rounded-xl border border-overlay/[0.1] bg-[var(--bg-root)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                        />
                      </label>

                      <label className="block">
                        <span className="text-[12px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                          Discord lub e-mail *
                        </span>
                        <input
                          type="text"
                          value={contact}
                          onChange={(e) => setContact(e.target.value)}
                          placeholder="np. @nick lub mail@domena.pl"
                          maxLength={160}
                          required
                          className="mt-1.5 w-full rounded-xl border border-overlay/[0.1] bg-[var(--bg-root)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                        />
                      </label>
                    </div>

                    <div className="grid gap-4 sm:grid-cols-2">
                      <label className="block">
                        <span className="text-[12px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                          Czym chcesz się zająć?
                        </span>
                        <select
                          value={role}
                          onChange={(e) => setRole(e.target.value)}
                          className="mt-1.5 w-full rounded-xl border border-overlay/[0.1] bg-[var(--bg-root)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                        >
                          {ROLE_OPTIONS.map((opt) => (
                            <option key={opt} value={opt} className="bg-[var(--bg-panel)] text-[var(--text-primary)]">
                              {opt}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="block">
                        <span className="text-[12px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                          Link do próbki (opcjonalnie)
                        </span>
                        <input
                          type="url"
                          value={sampleUrl}
                          onChange={(e) => setSampleUrl(e.target.value)}
                          placeholder="https://drive.google.com/…"
                          maxLength={300}
                          className="mt-1.5 w-full rounded-xl border border-overlay/[0.1] bg-[var(--bg-root)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                        />
                      </label>
                    </div>

                    <label className="block">
                      <span className="text-[12px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                        Wiadomość *
                      </span>
                      <textarea
                        value={message}
                        onChange={(e) => setMessage(e.target.value)}
                        placeholder="Napisz parę zdań o sobie, w czym chcesz pomóc albo jaki mikrofon masz pod ręką…"
                        rows={4}
                        maxLength={2000}
                        required
                        className="mt-1.5 w-full resize-y rounded-xl border border-overlay/[0.1] bg-[var(--bg-root)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                      />
                    </label>

                    <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-overlay/[0.07] bg-[var(--bg-root)] px-3.5 py-2.5 text-xs text-[var(--text-secondary)]">
                      <input
                        type="checkbox"
                        checked={noMicrowave}
                        onChange={(e) => setNoMicrowave(e.target.checked)}
                        className="mt-0.5 accent-[var(--accent)]"
                      />
                      <span>
                        Potwierdzam, że <strong className="text-[var(--text-primary)]">nie gadam przez mikrofalówkę</strong>{' '}
                        (zwykły headset lub mikrofon USB w cichym pokoju w zupełności wystarczy).
                      </span>
                    </label>

                    {errorText && (
                      <div className="rounded-xl border border-rose-500/40 bg-rose-950/50 px-3.5 py-2 text-xs text-rose-200">
                        {errorText}
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={submitting}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--text-primary)] px-5 py-3 text-sm font-bold text-[var(--bg-canvas)] transition hover:brightness-95 disabled:opacity-55"
                    >
                      {submitting ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Send className="h-4 w-4" />
                      )}
                      {submitting ? 'Wysyłam…' : 'Wyślij wiadomość'}
                    </button>
                  </form>
                )}
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="relative z-10 border-t border-overlay/[0.065] bg-[var(--bg-root)]">
        <div className="mx-auto flex max-w-6xl flex-col gap-6 px-5 py-10 sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <div className="flex items-center gap-3">
            <img
              src="./haraka-logo.jpg"
              alt="Haraka Studio"
              className="h-8 w-8 rounded-full border border-overlay/[0.15] object-cover"
            />
            <div>
              <p className="font-display text-sm font-bold text-[var(--text-primary)]">Haraka Studio</p>
              <p className="text-[12px] text-[var(--text-muted)]">
                Niezależne polskie studio fan-dubbingowe · w rozwoju
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-5 text-xs text-[var(--text-muted)]">
            <a
              href={DISCORD_INVITE_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 font-medium text-[var(--text-primary)] transition hover:text-[var(--text-secondary)]"
            >
              <DiscordIcon className="h-3.5 w-3.5 text-[#5865F2]" />
              Discord
            </a>
            <a href="#kontakt" className="transition hover:text-[var(--text-primary)]">
              Kontakt
            </a>
            <a href="/regulamin" className="transition hover:text-[var(--text-primary)]">
              Regulamin
            </a>
            <a href="/prywatnosc" className="transition hover:text-[var(--text-primary)]">
              Prywatność
            </a>
            <a
              href="#top"
              className="inline-flex items-center gap-1 rounded-full border border-overlay/[0.1] bg-overlay/[0.04] px-3 py-1 text-[12px] font-medium text-[var(--text-secondary)] transition hover:border-[var(--accent)]/50 hover:text-[var(--text-primary)]"
            >
              <ArrowUp className="h-3 w-3" /> Góra
            </a>
            <span className="font-mono-tabular text-[var(--text-muted)]" title={`Wersja v${APP_RELEASE} · ${APP_BUILD_ID}`}>
              © 2026 · {formatAppBuildLabel(APP_BUILD_ID)}
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
};

export default LandingPage;
