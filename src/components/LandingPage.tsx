import React from 'react';
import {
  ArrowRight,
  AudioWaveform,
  Check,
  Clapperboard,
  ExternalLink,
  Headphones,
  Layers,
  Mic2,
  Radio,
  Sparkles,
  Users,
  Wand2,
  X,
} from 'lucide-react';

interface LandingPageProps {
  studioHref: string;
  onNavigateStudio: (e: React.MouseEvent<HTMLAnchorElement>) => void;
}

const PROJECTS = [
  {
    id: 'paws-of-purity',
    title: 'Paws of Purity — Pilot',
    status: 'W produkcji · Priorytet #1',
    accent: '#63e6be',
    note: 'Polski skrypt zsynchronizowany z oryginalnym angielskim SRT (404 kwestie, 8 ról). Trwa przygotowanie obsady i pierwsze nagrania.',
  },
  {
    id: 'hazbin-hotel',
    title: 'Hazbin Hotel',
    status: 'Casting i testy głosów',
    accent: '#e35b64',
    note: 'Kompletujemy bazę postaci i testujemy barwy głosów. Nie ma jeszcze gotowych odcinków — wszystko dopiero się buduje.',
  },
  {
    id: 'helluva-boss',
    title: 'Helluva Boss',
    status: 'W planach',
    accent: '#d0bfff',
    note: 'Kolejna seria na naszej liście po dopięciu pierwszych pilotażowych produkcji i ustabilizowaniu zespołu.',
  },
] as const;

const OPEN_ROLES = [
  {
    icon: Mic2,
    title: 'Głosy / aktorzy dubbingowi',
    desc: 'Role główne, poboczne i epizody — liczy się zaangażowanie, naturalność i chęć spróbowania.',
  },
  {
    icon: Clapperboard,
    title: 'Tłumaczenie i adaptacja PL',
    desc: 'Pomoc przy naturalnych dialogach, dopasowaniu tekstu pod ruch ust i wyłapywaniu zgrzytów.',
  },
  {
    icon: AudioWaveform,
    title: 'Montaż audio i realizacja',
    desc: 'Czyszczenie ścieżek, wyrównywanie głośności, drobne efekty i składanie odcinków w całość.',
  },
  {
    icon: Wand2,
    title: 'Grafika, napisy i pomoc wideo',
    desc: 'Miniatury, poprawki napisów, proste montaże klipów albo po prostu ogarnięta głowa do organizacji.',
  },
] as const;

const STUDIO_FEATURES = [
  {
    icon: Mic2,
    title: 'Kabina Aktora & DSP',
    desc: 'Nagrywanie kwestii w przeglądarce z presetami efektów, podglądem tekstu i wieloma ujęciami.',
  },
  {
    icon: Layers,
    title: 'Wielościeżkowa oś czasu',
    desc: 'Podgląd wideo 4K, ścieżki postaci, markery rozdziałów, napisy i eksport w jednym miejscu.',
  },
  {
    icon: Radio,
    title: 'Pokoje na żywo',
    desc: 'Wspólna praca całej ekipy przez kod pokoju, z synchronizacją projektu w chmurze.',
  },
  {
    icon: Users,
    title: 'Casting i matcher głosu',
    desc: 'Porównywanie próbek głosowych i dobieranie ról dla seriali z naszego katalogu.',
  },
] as const;

export const LandingPage: React.FC<LandingPageProps> = ({ studioHref, onNavigateStudio }) => {
  return (
    <div className="relative min-h-screen overflow-x-clip bg-[#070405] text-[#f6eeee]">
      {/* Subtle atmospheric Haraka Noir lighting */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
      >
        <div className="absolute -top-48 right-[-10%] h-[640px] w-[640px] rounded-full bg-[#c93b44]/[0.14] blur-[140px]" />
        <div className="absolute top-[38%] -left-56 h-[520px] w-[520px] rounded-full bg-[#7f1d28]/[0.11] blur-[150px]" />
        <div className="absolute bottom-[-120px] right-[18%] h-[420px] w-[420px] rounded-full bg-[#e35b64]/[0.07] blur-[130px]" />
        <div
          className="absolute inset-0 opacity-[0.035]"
          style={{
            backgroundImage:
              'radial-gradient(rgba(246,238,238,0.85) 0.7px, transparent 0.7px)',
            backgroundSize: '28px 28px',
          }}
        />
      </div>

      {/* Header */}
      <header className="sticky top-0 z-40 border-b border-white/[0.065] bg-[#070405]/80 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-5 sm:px-8">
          <a href="#top" className="group flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center overflow-hidden rounded-full border border-[#f6eeee]/20 bg-[#14080c] shadow-[0_0_20px_rgba(201,59,68,0.32)] transition group-hover:border-[#e35b64]/60">
              <img
                src="./haraka-logo.jpg"
                alt="Haraka Studio"
                className="h-full w-full object-cover"
              />
            </div>
            <div className="flex items-center gap-2.5">
              <span className="font-display text-base font-bold tracking-tight text-[#f6eeee]">
                Haraka Studio
              </span>
              <span className="hidden rounded-full border border-[#e35b64]/35 bg-[#c93b44]/15 px-2 py-0.5 font-mono-tabular text-[10px] font-semibold uppercase tracking-wider text-[#ffc9ce] sm:inline-flex">
                W rozwoju
              </span>
            </div>
          </a>

          <nav className="hidden items-center gap-7 text-[13px] font-medium text-[#b99ca0] md:flex">
            <a href="#o-nas" className="transition hover:text-[#f6eeee]">
              O nas
            </a>
            <a href="#projekty" className="transition hover:text-[#f6eeee]">
              Projekty
            </a>
            <a href="#rekrutacja" className="transition hover:text-[#f6eeee]">
              Rekrutacja
            </a>
            <a href="#narzedzia" className="transition hover:text-[#f6eeee]">
              Narzędzia
            </a>
          </nav>

          <a
            href={studioHref}
            onClick={onNavigateStudio}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#f6eeee] px-4 py-2 text-[13px] font-bold text-[#14070a] shadow-[0_4px_20px_rgba(246,238,238,0.12)] transition hover:brightness-95 active:scale-[0.98]"
          >
            <span>Wejdź do studia</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </a>
        </div>
      </header>

      <main id="top" className="relative z-10">
        {/* Hero */}
        <section className="mx-auto grid max-w-6xl items-center gap-12 px-5 pt-14 pb-20 sm:px-8 sm:pt-20 sm:pb-24 lg:grid-cols-[1.15fr_0.85fr] lg:gap-16 lg:pt-24">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-[#e35b64]/30 bg-[#180a0e]/90 px-3.5 py-1.5 text-[11px] font-semibold tracking-wide text-[#f0cdd0]">
              <span className="h-2 w-2 rounded-full bg-[#e35b64] shadow-[0_0_10px_#e35b64]" />
              Niezależne polskie studio dubbingowe · w budowie
            </div>

            <h1 className="font-display mt-6 text-[2.45rem] font-extrabold leading-[1.06] tracking-[-0.03em] text-[#f6eeee] sm:text-5xl lg:text-[3.5rem]">
              Polskie głosy dla{' '}
              <span className="bg-gradient-to-r from-[#f6eeee] via-[#f2b8bc] to-[#e35b64] bg-clip-text text-transparent">
                historii, które kochamy.
              </span>
            </h1>

            <p className="mt-5 max-w-xl text-base leading-relaxed text-[#c9afb3] sm:text-[1.06rem]">
              <strong className="font-semibold text-[#f6eeee]">Haraka Studio</strong> to świeża,
              niezależna ekipa fanów dubbingu i animacji. Dopiero się rozwijamy, kompletujemy skład
              i pracujemy nad pierwszymi odcinkami — bez korporacyjnej otoczki, za to z sercem do
              klimatu i dźwięku.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3.5">
              <a
                href={studioHref}
                onClick={onNavigateStudio}
                className="inline-flex items-center gap-2 rounded-xl bg-[#f6eeee] px-5 py-3 text-sm font-bold text-[#14070a] shadow-[0_10px_32px_rgba(201,59,68,0.22)] transition hover:brightness-95 active:scale-[0.99]"
              >
                <span>Wejdź do studia</span>
                <ArrowRight className="h-4 w-4" />
              </a>
              <a
                href="#rekrutacja"
                className="inline-flex items-center gap-2 rounded-xl border border-white/[0.12] bg-[#14090c]/90 px-5 py-3 text-sm font-semibold text-[#f6eeee] transition hover:border-[#e35b64]/50 hover:bg-[#1e0d12]"
              >
                <Users className="h-4 w-4 text-[#e35b64]" />
                <span>Dołącz do ekipy</span>
              </a>
            </div>

            <div className="mt-9 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-white/[0.065] pt-5 text-xs text-[#a5858a]">
              <span className="inline-flex items-center gap-2">
                <span className="h-1.5 w-1.5 rounded-full bg-[#63e6be]" />
                Dubbingi są dopiero tworzone
              </span>
              <span className="inline-flex items-center gap-2">
                <span className="h-1.5 w-1.5 rounded-full bg-[#e35b64]" />
                Rekrutacja otwarta
              </span>
              <span className="inline-flex items-center gap-2">
                <span className="h-1.5 w-1.5 rounded-full bg-[#f6eeee]" />
                Własne narzędzie pod <code className="font-mono-tabular text-[#f6eeee]">/studio</code>
              </span>
            </div>
          </div>

          {/* Emblem card */}
          <div className="relative mx-auto w-full max-w-[360px] lg:max-w-[400px]">
            <div className="relative rounded-[2rem] border border-white/[0.09] bg-gradient-to-b from-[#1a0a0f] via-[#11070a] to-[#0a0406] p-6 shadow-[0_30px_90px_rgba(0,0,0,0.72)]">
              <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-[0.18em] text-[#b39498]">
                <span className="inline-flex items-center gap-1.5 font-mono-tabular">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#e35b64]" />
                  PL Fan-Dub
                </span>
                <span className="font-mono-tabular text-[#d9a0a4]">v0.1 · W budowie</span>
              </div>

              <div className="relative mx-auto my-6 aspect-square w-full max-w-[270px] overflow-hidden rounded-full border border-[#f6eeee]/20 bg-[#070405] p-2 shadow-[0_0_60px_rgba(201,59,68,0.28)]">
                <img
                  src="./haraka-logo.jpg"
                  alt="Logo Haraka Studio — karmazynowa róża w pierścieniu"
                  className="h-full w-full rounded-full object-cover"
                />
              </div>

              <div className="rounded-xl border border-white/[0.07] bg-[#0b0507]/90 px-4 py-3 text-center">
                <p className="font-display text-sm font-bold text-[#f6eeee]">
                  „Nie mamy jeszcze Oscara.
                  <br className="hidden sm:block" /> Ale mamy zapał i mikrofony.”
                </p>
                <p className="mt-1 text-[11px] text-[#a5858a]">
                  (A przynajmniej nie nagrywamy w kuchni przez mikrofalówkę.)
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Kim jesteśmy */}
        <section id="o-nas" className="scroll-mt-20 border-t border-white/[0.06]">
          <div className="mx-auto max-w-6xl px-5 py-20 sm:px-8">
            <div className="max-w-2xl">
              <p className="font-mono-tabular text-[11px] font-semibold uppercase tracking-[0.2em] text-[#e35b64]">
                01 · Kim jesteśmy
              </p>
              <h2 className="font-display mt-2.5 text-3xl font-bold tracking-tight text-[#f6eeee] sm:text-4xl">
                Dopiero się rozwijamy — i mówimy o tym wprost.
              </h2>
              <p className="mt-3.5 text-sm leading-relaxed text-[#bfa3a7] sm:text-base">
                Nie udajemy wielkiej wytwórni z budżetem, siedzibą i kolejką premier. Jesteśmy małą
                grupą, która właśnie stawia fundamenty, szlifuje warsztat i szuka ludzi na tej samej
                fali.
              </p>
            </div>

            <div className="mt-10 grid gap-5 md:grid-cols-3">
              <article className="rounded-2xl border border-white/[0.075] bg-[#10080b]/95 p-6 transition hover:border-[#e35b64]/35">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#e35b64]/25 bg-[#c93b44]/12 text-[#f0a8ae]">
                  <Sparkles className="h-5 w-5" />
                </div>
                <h3 className="font-display mt-4 text-lg font-bold text-[#f6eeee]">
                  Świeży start bez spinki
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-[#b6989d]">
                  Budujemy wszystko od podstaw. Każdy odcinek ma być lepszy od poprzedniego —
                  uczymy się razem i pomagamy sobie nawzajem zamiast oceniać z góry.
                </p>
              </article>

              <article className="rounded-2xl border border-white/[0.075] bg-[#10080b]/95 p-6 transition hover:border-[#e35b64]/35">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#f6eeee]/15 bg-white/[0.05] text-[#f6eeee]">
                  <Headphones className="h-5 w-5" />
                </div>
                <h3 className="font-display mt-4 text-lg font-bold text-[#f6eeee]">
                  Dubbingi są w trakcie tworzenia
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-[#b6989d]">
                  Na ten moment nie mamy jeszcze gotowych premier do publikacji — właśnie
                  dopracowujemy scenariusze, synchronizację i obsadę do pierwszych produkcji.
                </p>
              </article>

              <article className="rounded-2xl border border-white/[0.075] bg-[#10080b]/95 p-6 transition hover:border-[#e35b64]/35">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#63e6be]/25 bg-[#63e6be]/10 text-[#63e6be]">
                  <Layers className="h-5 w-5" />
                </div>
                <h3 className="font-display mt-4 text-lg font-bold text-[#f6eeee]">
                  Własne studio w przeglądarce
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-[#b6989d]">
                  Żeby nie gubić nagrań na dziesięciu dyskach, postawiliśmy własne narzędzie pod{' '}
                  <a
                    href={studioHref}
                    onClick={onNavigateStudio}
                    className="font-medium text-[#f6eeee] underline decoration-[#e35b64]/60 underline-offset-4 hover:text-[#ffd2d6]"
                  >
                    /studio
                  </a>
                  .
                </p>
              </article>
            </div>
          </div>
        </section>

        {/* Projekty */}
        <section id="projekty" className="scroll-mt-20 border-t border-white/[0.06] bg-[#0a0507]/70">
          <div className="mx-auto max-w-6xl px-5 py-20 sm:px-8">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
              <div className="max-w-2xl">
                <p className="font-mono-tabular text-[11px] font-semibold uppercase tracking-[0.2em] text-[#e35b64]">
                  02 · Nad czym pracujemy
                </p>
                <h2 className="font-display mt-2.5 text-3xl font-bold tracking-tight text-[#f6eeee] sm:text-4xl">
                  Pierwsze dubbingi w przygotowaniu
                </h2>
              </div>
              <span className="inline-flex w-fit items-center gap-2 rounded-full border border-white/[0.1] bg-[#160c0f] px-3.5 py-1.5 text-xs font-medium text-[#d8c0c3]">
                <span className="h-2 w-2 rounded-full bg-[#ffa94d]" />
                Brak gotowych premier — trwa produkcja
              </span>
            </div>

            <div className="mt-10 grid gap-5 md:grid-cols-3">
              {PROJECTS.map((proj) => (
                <article
                  key={proj.id}
                  className="flex flex-col justify-between rounded-2xl border border-white/[0.075] bg-[#12080c] p-6 transition hover:border-white/[0.16]"
                >
                  <div>
                    <div className="inline-flex items-center gap-2 rounded-full border border-white/[0.09] bg-[#0a0507] px-3 py-1 text-[11px] font-semibold text-[#d8c0c3]">
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: proj.accent }}
                      />
                      {proj.status}
                    </div>
                    <h3 className="font-display mt-4 text-xl font-bold text-[#f6eeee]">
                      {proj.title}
                    </h3>
                    <p className="mt-2.5 text-sm leading-relaxed text-[#b6989d]">{proj.note}</p>
                  </div>
                  <div className="mt-6 h-px w-full bg-gradient-to-r from-white/[0.12] to-transparent" />
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* Rekrutacja — „mikrofalówka” */}
        <section id="rekrutacja" className="scroll-mt-20 border-t border-white/[0.06]">
          <div className="mx-auto max-w-6xl px-5 py-20 sm:px-8">
            <div className="max-w-2xl">
              <p className="font-mono-tabular text-[11px] font-semibold uppercase tracking-[0.2em] text-[#e35b64]">
                03 · Rekrutacja
              </p>
              <h2 className="font-display mt-2.5 text-3xl font-bold tracking-tight text-[#f6eeee] sm:text-4xl">
                Szukamy nowych osób do ekipy
              </h2>
              <p className="mt-3.5 text-sm leading-relaxed text-[#bfa3a7] sm:text-base">
                Lubisz dubbing, masz fajny głos, lubisz tłumaczyć albo dłubać w audio? Wbijaj —
                nie musisz mieć papierów, doświadczenia ani profesjonalnego studia w domu.
              </p>
            </div>

            {/* Hero Poster Card with the ONE requirement */}
            <div className="mt-10 grid gap-6 lg:grid-cols-[1.08fr_0.92fr]">
              <div className="relative overflow-hidden rounded-3xl border border-[#e35b64]/35 bg-gradient-to-br from-[#270c14] via-[#14080c] to-[#0b0406] p-7 shadow-[0_24px_80px_rgba(201,59,68,0.14)] sm:p-10">
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -top-20 -right-20 h-60 w-60 rounded-full bg-[#e35b64]/20 blur-3xl"
                />
                <div className="relative">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[#e35b64]/45 bg-[#c93b44]/20 px-3 py-1 font-mono-tabular text-[10px] font-bold uppercase tracking-[0.18em] text-[#ffd2d6]">
                    Jedyne wymaganie
                  </span>

                  <p className="mt-5 text-sm text-[#c9afb3]">
                    Warunek, żeby dołączyć do Haraka Studio:
                  </p>

                  <blockquote className="font-display mt-2 text-3xl font-extrabold leading-[1.1] tracking-tight text-[#f6eeee] sm:text-4xl lg:text-[2.65rem]">
                    „Żebyś nie gadał przez mikrofalówkę.”
                  </blockquote>

                  <p className="mt-5 max-w-lg text-sm leading-relaxed text-[#cbb0b4]">
                    Nie musisz mieć mikrofonu za kilka tysięcy. Wystarczy zwykły, wyraźny głos bez
                    trzasków, dudnienia i echa jak z garażu — nawet sensowny headset albo mikrofon
                    USB spokojnie da radę. Liczą się chęci i to, żeby dało się Cię normalnie
                    zrozumieć.
                  </p>

                  <div className="mt-7 flex flex-wrap gap-2.5 text-xs font-medium">
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-[#63e6be]/30 bg-[#63e6be]/10 px-3 py-1 text-[#b7f5e1]">
                      <Check className="h-3.5 w-3.5" /> Zwykły USB / dobry headset
                    </span>
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-[#63e6be]/30 bg-[#63e6be]/10 px-3 py-1 text-[#b7f5e1]">
                      <Check className="h-3.5 w-3.5" /> W miarę cichy pokój
                    </span>
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-[#e35b64]/40 bg-[#c93b44]/15 px-3 py-1 text-[#ffc9ce]">
                      <X className="h-3.5 w-3.5" /> Głos z mikrofalówki
                    </span>
                  </div>
                </div>
              </div>

              {/* Open Roles + Join CTA */}
              <div className="flex flex-col justify-between gap-4">
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
                  {OPEN_ROLES.map((role) => {
                    const Icon = role.icon;
                    return (
                      <div
                        key={role.title}
                        className="flex items-start gap-3.5 rounded-2xl border border-white/[0.075] bg-[#10080b] p-4 transition hover:border-white/[0.15]"
                      >
                        <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#e35b64]/25 bg-[#c93b44]/12 text-[#f0a8ae]">
                          <Icon className="h-4 w-4" />
                        </div>
                        <div>
                          <h3 className="font-display text-sm font-bold text-[#f6eeee]">
                            {role.title}
                          </h3>
                          <p className="mt-0.5 text-xs leading-relaxed text-[#b29398]">{role.desc}</p>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="rounded-2xl border border-white/[0.08] bg-[#140a0d] p-5">
                  <p className="font-display text-sm font-bold text-[#f6eeee]">
                    Chcesz dołączyć albo się przywitać?
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-[#b29398]">
                    Napisz krótkie zgłoszenie na GitHubie projektu (czym chcesz się zająć i czy masz
                    próbkę głosu) albo — jeśli masz już kod pokoju od ekipy — wbij prosto do studia.
                  </p>
                  <div className="mt-4 flex flex-wrap gap-2.5">
                    <a
                      href="https://github.com/rejson59/haraka-studio/issues/new?title=Rekrutacja%20%E2%80%94%20Haraka%20Studio"
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#c93b44] px-4 py-2 text-xs font-bold text-[#fff7f7] transition hover:bg-[#d9464f]"
                    >
                      <span>Zgłoś się</span>
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                    <a
                      href={studioHref}
                      onClick={onNavigateStudio}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.12] bg-[#0b0507] px-4 py-2 text-xs font-semibold text-[#f6eeee] transition hover:border-[#e35b64]/50"
                    >
                      <span>Mam kod — otwórz /studio</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </a>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Studio Preview Banner */}
        <section id="narzedzia" className="scroll-mt-20 border-t border-white/[0.06] bg-[#0a0507]/70">
          <div className="mx-auto max-w-6xl px-5 py-20 sm:px-8">
            <div className="rounded-3xl border border-white/[0.085] bg-gradient-to-b from-[#15090d] to-[#0d0608] p-7 sm:p-10">
              <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
                <div className="max-w-2xl">
                  <p className="font-mono-tabular text-[11px] font-semibold uppercase tracking-[0.2em] text-[#e35b64]">
                    04 · Własne narzędzie
                  </p>
                  <h2 className="font-display mt-2.5 text-3xl font-bold tracking-tight text-[#f6eeee]">
                    Wszystko składamy pod <code className="font-mono-tabular text-[#f0a8ae]">/studio</code>
                  </h2>
                  <p className="mt-2.5 text-sm leading-relaxed text-[#b6989d]">
                    Stworzyliśmy własne przeglądarkowe studio dla ekipy, żeby nagrywać, ciąć i
                    dopasowywać role bez miliona luźnych plików. Wejście do środka wymaga kodu
                    pokoju.
                  </p>
                </div>
                <a
                  href={studioHref}
                  onClick={onNavigateStudio}
                  className="inline-flex w-fit items-center gap-2 rounded-xl bg-[#f6eeee] px-5 py-3 text-sm font-bold text-[#14070a] transition hover:brightness-95"
                >
                  <span>Otwórz Haraka Studio</span>
                  <ArrowRight className="h-4 w-4" />
                </a>
              </div>

              <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {STUDIO_FEATURES.map((feat) => {
                  const Icon = feat.icon;
                  return (
                    <div
                      key={feat.title}
                      className="rounded-2xl border border-white/[0.065] bg-[#0b0507]/85 p-4"
                    >
                      <Icon className="h-4 w-4 text-[#e35b64]" />
                      <h3 className="font-display mt-3 text-sm font-bold text-[#f6eeee]">
                        {feat.title}
                      </h3>
                      <p className="mt-1 text-xs leading-relaxed text-[#a5858a]">{feat.desc}</p>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="relative z-10 border-t border-white/[0.065] bg-[#070405]">
        <div className="mx-auto flex max-w-6xl flex-col gap-6 px-5 py-10 sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <div className="flex items-center gap-3">
            <img
              src="./haraka-logo.jpg"
              alt="Haraka Studio"
              className="h-8 w-8 rounded-full border border-white/[0.15] object-cover"
            />
            <div>
              <p className="font-display text-sm font-bold text-[#f6eeee]">Haraka Studio</p>
              <p className="text-[11px] text-[#96777c]">
                Niezależne polskie studio fan-dubbingowe · w rozwoju
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-5 text-xs text-[#a5858a]">
            <a
              href={studioHref}
              onClick={onNavigateStudio}
              className="font-medium text-[#f6eeee] transition hover:text-[#ffd2d6]"
            >
              Studio (/studio)
            </a>
            <a
              href="https://github.com/rejson59/haraka-studio"
              target="_blank"
              rel="noreferrer"
              className="transition hover:text-[#f6eeee]"
            >
              GitHub
            </a>
            <span className="font-mono-tabular text-[#7a5d62]">© 2026 Haraka Studio</span>
          </div>
        </div>
      </footer>
    </div>
  );
};

export default LandingPage;
