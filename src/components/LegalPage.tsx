import React from 'react';
import { getLandingHref } from '../lib/studioRoute';

export type LegalKind = 'terms' | 'privacy';

interface LegalPageProps {
  kind: LegalKind;
}

export const LegalPage: React.FC<LegalPageProps> = ({ kind }) => {
  const home = getLandingHref(typeof window !== 'undefined' ? window.location.hostname : '');
  const title = kind === 'privacy' ? 'Polityka prywatności' : 'Regulamin';

  return (
    <div className="min-h-screen bg-[var(--bg-root)] px-5 py-12 text-[var(--text-primary)]">
      <article className="mx-auto max-w-2xl space-y-5">
        <p className="text-[12px] font-bold uppercase tracking-wider text-[var(--text-muted)]">Haraka Studio</p>
        <h1 className="font-display text-3xl font-bold">{title}</h1>
        <p className="text-sm text-[var(--text-secondary)]">Ostatnia zmiana: 25 grudnia 2026</p>

        {kind === 'privacy' ? (
          <div className="space-y-4 text-sm leading-relaxed text-[var(--text-secondary)]">
            <p>
              Haraka Studio to niezależne polskie studio fan-dubbingowe. Ta strona i bot Discorda służą ekipie do
              nagrywania, weryfikacji na serwerze i kontaktu.
            </p>
            <p>
              <strong className="text-[var(--text-primary)]">Co zbieramy.</strong> Nick, opcjonalne hasło do konta w
              studiu, nagrania i zgłoszenia, które sam wkleisz. Bot Discorda widzi Twoje publiczne ID i role na
              serwerze Haraka Studio — po to, żeby przywitać Cię i dać rolę ✅ po kliknięciu „Zweryfikuj”.
            </p>
            <p>
              <strong className="text-[var(--text-primary)]">Czego nie robimy.</strong> Nie sprzedajemy danych. Nie
              śledzimy Cię po innych stronach. Hasła są trzymane jako hash, nie otwartym tekstem.
            </p>
            <p>
              <strong className="text-[var(--text-primary)]">Jak długo.</strong> Dane zostają, dopóki jesteś w ekipie
              albo dopóki prowadzący studia ich nie usunie. Możesz napisać i poprosić o skasowanie nicku / zgłoszenia.
            </p>
            <p>
              Pytania: przez Discord Haraka Studio albo formularz kontaktowy na stronie głównej.
            </p>
          </div>
        ) : (
          <div className="space-y-4 text-sm leading-relaxed text-[var(--text-secondary)]">
            <p>
              Korzystając ze strony, studia albo bota Discorda Haraka Studio, zgadzasz się na te zasady.
            </p>
            <p>
              <strong className="text-[var(--text-primary)]">To fan-dubbing.</strong> Robimy polskie wersje dla
              przyjemności, nie na sprzedaż. Szanuj oryginalnych twórców i resztę ekipy.
            </p>
            <p>
              <strong className="text-[var(--text-primary)]">Zachowanie.</strong> Bez hejtu, bez kradzieży cudzych
              nagrań, bez wchodzenia na cudze konto. Na Discordzie najpierw weryfikacja (przycisk „Zweryfikuj”),
              potem czaty.
            </p>
            <p>
              <strong className="text-[var(--text-primary)]">Konto.</strong> Nick jest Twój. Hasło jest opcjonalne —
              ustaw je, jeśli nie chcesz, żeby ktoś wszedł na Twój nick. Prowadzący studia może usuwać treści, które
              łamią te zasady.
            </p>
            <p>
              Prowadzący może zmienić te zasady. Aktualna wersja zawsze jest pod tym adresem.
            </p>
          </div>
        )}

        <a href={home} className="inline-block text-sm font-semibold text-[var(--accent-text)] hover:underline">
          ← Wróć na stronę główną
        </a>
      </article>
    </div>
  );
};

export default LegalPage;
