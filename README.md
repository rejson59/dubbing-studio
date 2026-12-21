# Haraka Studio

Wspólne, przeglądarkowe studio dubbingowe z pokojami na żywo (link + PIN), wielościeżkową osią czasu, DSP, Auto-Dub AI oraz matcherem głosów do castingu **Hazbin Hotel**.

**Live (GitHub Pages):** https://rejson59.github.io/dubbing-studio/

## Funkcje

- **Współpraca na żywo (jeden wspólny ekran + zapis głosów)**:
  - Tworzenie i dołączanie do prywatnych pokoi dubbingowych za pomocą **linku `?room=KOD`, nicku i PIN-u** (hashowanego przez `pgcrypto` bcrypt w Supabase).
  - **Obecność online (Presence)** — lista aktywnych osób w pokoju, ich widoki i oznaczenie reżysera.
  - **Synchronizacja na żywo (Realtime Broadcast)** — wszystkie zmiany scenariusza, osi czasu, obsady i efektów pojawiają się natychmiast u wszystkich uczestników.
  - **Tryb „Wspólny ekran / Śledź reżysera”** — uczestnicy automatycznie śledzą widok, zaznaczoną kwestię i kursor reżysera.
  - **Zapis nagrań głosów w chmurze (`haraka-audio`)** — każdy nagrany dubel, własny SFX, muzyka i próbka castingowa trafiają do prywatnego bucketu przez autoryzowaną Edge Function `haraka-media` (z tokenem pokoju) i pobierają się automatycznie do lokalnego IndexedDB u pozostałych osób.
- **Casting Matcher (*Hazbin Hotel*)**:
  - Gotowa lista **16 postaci z *Hazbin Hotel*** (+ możliwość dodawania własnych postaci).
  - Zbieranie krótkich próbek głosu każdego współpracownika (nagranie z mikrofonu z polską kwestią próbną lub upload pliku) oraz próbek oryginalnych głosów postaci (wgrywanych samodzielnie lokalnie lub do prywatnego pokoju — aplikacja nie pobiera chronionych nagrań z internetu).
  - Matematyczna analiza akustyczna w przeglądarce (`src/lib/voiceMatcher.ts`): **wysokość F0 (30%)**, **barwa MFCC + 12 pasm Log-Mel (35%)**, **zakres/ekspresja (12%)**, **jasność widmowa / ZCR (13%)** oraz **dynamika (10%)**.
  - Macierz dopasowań **0–100%**, szczegółowy rozkład składowych, sugerowana korekta **Pitch / EQ / Preset DSP**, optymalne **Auto-przypisanie ról** i przycisk **„Wrzuć obsadę do Studia”**.
- **Pełne studio dubbingowe (DAW w przeglądarce)**:
  - Monitor wideo z filmstripem, napisami, bezpiecznymi kadrami (`9:16` / `16:9`), ADR Streamerem i pętlą kwestii.
  - Wielościeżkowa oś czasu (drag-and-drop, trim, fade, split, lock, markery, SFX, muzyka z krzywą duckingu).
  - Nagrywanie z mikrofonu z VU-metrem, auto-przycinaniem ciszy, Teleprompterem (1 ciągłe nagranie → auto-cięcie) i bankiem Scratchpad.
  - Silnik Web Audio DSP: 17 presetów, noise gate, kompresor, de-esser, 4-pasmowy EQ, pitch shift (OLA), echo, pogłos (5 pomieszczeń), filtry, vocal-cut (M&E), normalizacja BS.1770 LUFS.
  - **Auto-Dub AI**: wykrywanie osadzonych napisów (`MP4/MOV`, `MKV/WebM`), lokalny Whisper (`wasm`+`q8`), diaryzacja po F0 oraz tłumaczenie PL (`NLLB-200` / `M2M-100`).
  - Eksport: **MP4 (H.264/AAC via WebCodecs)** / **WebM**, **Master WAV 48 kHz** + stemy, **SRT/VTT/TXT** i `.dubbing.json`.
- **Tryb lokalny / offline**: działa także całkowicie bez pokoju (IndexedDB `dubbing-studio-db-v1`, wersja 2 z dodatkowym magazynem `voice_samples` dla próbek castingu).

## Uruchomienie lokalne

```bash
npm install
npm run dev
```

## Testy i build

```bash
npm run typecheck
npm test
npm run build
```

## Backend (Supabase)

Aplikacja korzysta z odizolowanych zasobów z prefiksem **`haraka_`** w projekcie Supabase `rejson-widgets` (`eu-central-1`):
- Tabele z włączonym RLS (dostęp wyłącznie przez funkcje `SECURITY DEFINER` RPC): `haraka_rooms`, `haraka_room_attempts`, `haraka_media`, `haraka_voice_samples`.
- Prywatny bucket Storage: `haraka-audio` (limit 25 MB / plik).
- Edge Function: `haraka-media` (autoryzacja tokenem pokoju w `x-room-token` / query).
- W przeglądarce używany jest wyłącznie publiczny klucz `anon` (nigdy `service_role`). Konfigurację można nadpisać zmiennymi `VITE_SUPABASE_URL` i `VITE_SUPABASE_ANON_KEY`.

## Wdrożenie (GitHub Pages)

Workflow `.github/workflows/pages.yml` po merge do gałęzi `main` uruchamia typecheck, testy, build i publikuje `dist/` pod adresem `https://rejson59.github.io/dubbing-studio/`.
