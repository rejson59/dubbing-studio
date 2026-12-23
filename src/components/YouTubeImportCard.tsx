import React, { useRef, useState } from 'react';
import { Download, Loader2 } from 'lucide-react';
import type { YouTubeImportState } from '../hooks/useYouTubeImport';

export interface YouTubeImportCardProps extends YouTubeImportState {
  busy: boolean;
  onStart: (link: string, maxHeight?: number) => Promise<boolean>;
  onCancel: () => void;
  /** The film was downloaded in another way; the rest still happens by itself. */
  onFile: (file: File, link: string) => void;
}

const QUALITIES: Array<[string, string]> = [
  ['', 'Najlepsza jakość'],
  ['1080', 'Do 1080p'],
  ['720', 'Do 720p'],
];
const MAC_COMMAND =
  'brew install deno yt-dlp ffmpeg && deno run --reload --allow-import=harakastudio.vercel.app --allow-net=127.0.0.1 --allow-run --allow-env --allow-read --allow-write https://harakastudio.vercel.app/pomocnik/start.js';

const field = 'min-h-12 rounded-xl border border-overlay/15 bg-[var(--bg-elevated)] text-base text-[var(--text-primary)]';
const secondary =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-overlay/15 bg-[var(--bg-card)] px-4 text-sm font-semibold text-[var(--text-primary)] hover:border-overlay/30';

const HelperSteps: React.FC<{ blocked: boolean; onFile: () => void }> = ({ blocked, onFile }) => {
  const mac = /mac/i.test(navigator.userAgent) && !/iphone|ipad/i.test(navigator.userAgent);
  const phone = /android|iphone|ipad/i.test(navigator.userAgent);
  return (
    <div role="status" className="grid gap-3 rounded-xl bg-[var(--bg-elevated)] p-4 text-sm text-[var(--text-primary)]">
      {blocked && !phone && (
        <p>
          <strong>Odblokuj połączenie.</strong> Przeglądarka ma zablokowany dostęp do pomocnika. Kliknij ikonę po lewej stronie adresu studia, zezwól na dostęp do urządzeń lub aplikacji na tym komputerze i spróbuj ponownie.
        </p>
      )}
      {phone ? (
        <p>Film z linku pobierzesz na komputerze. Tutaj możesz wgrać plik, który masz już w telefonie.</p>
      ) : (
        <>
          <p>
            <strong>Uruchom pomocnika.</strong> YouTube nie wydaje filmów serwerom, więc film pobiera mały program na Twoim komputerze.
          </p>
          {mac ? (
            <>
              <p>Wklej to w Terminalu (potrzebny jest Homebrew):</p>
              <code className="block overflow-x-auto rounded-lg bg-[var(--bg-root)] p-3 text-[12px] whitespace-nowrap select-all">{MAC_COMMAND}</code>
            </>
          ) : (
            <ol className="grid list-decimal gap-1 pl-5">
              <li>
                <a href={`${import.meta.env.BASE_URL}pomocnik/Haraka-Pomocnik.bat`} download className="font-semibold text-[var(--accent-text)] underline">
                  Pobierz Haraka-Pomocnik.bat
                </a>{' '}
                i otwórz go dwoma kliknięciami.
              </li>
              <li>Windows może ostrzec przed nieznanym plikiem. Wybierz „Więcej informacji”, potem „Uruchom mimo to”.</li>
              <li>Za pierwszym razem pobierze ok. 165 MB narzędzi. Gdy napisze „Pomocnik działa”, zostaw okno otwarte.</li>
            </ol>
          )}
          <p>Potem kliknij „Dodaj film” jeszcze raz. Jeśli przeglądarka zapyta o dostęp do tego komputera, zezwól.</p>
        </>
      )}
      <button type="button" className={`${secondary} justify-self-start`} onClick={onFile}>Mam już plik z filmem</button>
    </div>
  );
};

export const YouTubeImportCard: React.FC<YouTubeImportCardProps> = ({ progress, error, helper, busy, onStart, onCancel, onFile }) => {
  const [link, setLink] = useState('');
  const [quality, setQuality] = useState('');
  const fileInput = useRef<HTMLInputElement | null>(null);
  const working = progress !== null;

  return (
    <section aria-label="Film z YouTube" className="grid gap-3 rounded-2xl bg-[var(--bg-panel)] p-4 sm:p-5">
      <div>
        <h2 className="text-lg font-semibold text-[var(--text-primary)]">Film z YouTube</h2>
        <p className="mt-0.5 text-sm text-[var(--text-secondary)]">
          Wklej link. Studio pobierze film i transkrypcję, przetłumaczy ją pod dubbing i ułoży kwestie na osi.
        </p>
      </div>
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void onStart(link, quality ? Number(quality) : undefined).then((ok) => ok && setLink(''));
        }}
      >
        <input
          type="text"
          inputMode="url"
          autoComplete="off"
          aria-label="Link do filmu na YouTube"
          aria-invalid={error ? true : undefined}
          placeholder="https://youtu.be/…"
          value={link}
          disabled={working}
          onChange={(e) => setLink(e.target.value)}
          className={`${field} min-w-0 flex-1 basis-64 px-3 placeholder:text-[var(--text-muted)]`}
        />
        <select aria-label="Jakość filmu" value={quality} disabled={working} onChange={(e) => setQuality(e.target.value)} className={`${field} px-2 text-sm`}>
          {QUALITIES.map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
        {working ? (
          <button type="button" className={`${secondary} min-h-12`} onClick={onCancel}>Przerwij</button>
        ) : (
          <button
            type="submit"
            disabled={busy || !link.trim()}
            className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-5 text-base font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
          >
            <Download className="h-5 w-5" /> Dodaj film
          </button>
        )}
      </form>

      {progress && (
        <div className="grid gap-2">
          <p role="status" className="flex items-center gap-2 text-sm text-[var(--text-primary)]">
            <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" /> {progress.label}
            {progress.percent !== null && <span className="font-mono-tabular text-[var(--text-secondary)]">{progress.percent}%</span>}
          </p>
          {progress.percent !== null && <progress aria-label={progress.label} max={100} value={progress.percent} className="h-1.5 w-full accent-[var(--accent)]" />}
        </div>
      )}
      {error && <p role="alert" className="text-sm text-amber-300">{error}</p>}
      {helper && <HelperSteps blocked={helper === 'blocked'} onFile={() => fileInput.current?.click()} />}
      <input
        ref={fileInput}
        type="file"
        accept="video/*,.mkv"
        aria-label="Plik pobranego filmu"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) onFile(file, link);
        }}
      />
      <p className="text-[12px] text-[var(--text-muted)]">
        Dodawaj filmy, na których dubbing macie zgodę twórcy albo które robicie tylko dla siebie.
      </p>
    </section>
  );
};
