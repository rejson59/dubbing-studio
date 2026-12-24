# Haraka Studio

Wspólne, przeglądarkowe studio dubbingowe z pokojami na żywo (link + PIN), wielościeżkową osią czasu, Auto-Dub AI oraz castingiem, który porównuje głosy ekipy z oryginałem.

**Aplikacja:** https://harakastudio.vercel.app (studio: `/studio`)
**Kopia na GitHub Pages:** https://rejson59.github.io/haraka-studio/

## Funkcje

- **Projekty w jednym miejscu**: przycisk „Wgraj filmy” przyjmuje kilka plików naraz i z każdego robi projekt. Pliki „Meet Ivy”, „Meet Mal”, „Meet Sox”, „Meet Rico” trafiają do projektu tej postaci razem z obsadą. Filmy do 300 MB dostaje cała ekipa w pokoju (większe niż 20 MB idą w częściach). Nowe projekty też trafiają do pokoju same.
- **Współpraca na żywo (jeden wspólny ekran + zapis głosów)**:
  - Tworzenie i dołączanie do prywatnych pokoi dubbingowych za pomocą **linku `?room=KOD`, nicku i PIN-u** (hashowanego przez `pgcrypto` bcrypt w Supabase).
  - **Obecność online (Presence)** — lista aktywnych osób w pokoju, ich widoki i oznaczenie reżysera.
  - **Synchronizacja na żywo (Realtime Broadcast)** — wszystkie zmiany scenariusza, osi czasu, obsady i efektów pojawiają się natychmiast u wszystkich uczestników.
  - **Tryb „Wspólny ekran / Śledź reżysera”** — uczestnicy automatycznie śledzą widok, zaznaczoną kwestię i kursor reżysera.
  - **Wspólne nagrania (`haraka-audio`)** — każdy nagrany dubel, własny SFX, muzyka i próbka castingowa trafiają do prywatnego bucketu przez autoryzowaną Edge Function `haraka-media` (z tokenem pokoju) i pobierają się automatycznie do lokalnego IndexedDB u pozostałych osób.
- **Casting**: porównuje głosy ekipy z oryginalnymi głosami postaci.
  - Oryginalny głos wycina się sam po wgraniu filmu „Meet (postać)”: studio bierze osobę, którą słychać najwięcej, i pomija ciszę, muzykę oraz innych rozmówców. Można też wyciąć głosy według scenariusza otwartego projektu albo wgrać próbkę ręcznie.
  - Postać bez oryginalnego głosu nie dostaje wyniku. Próbki jednej osoby są łączone, więc każdy ma jeden wynik i najwyżej jedną rolę.
  - Wynik to barwa (50%), wysokość (35%) i jasność (15%). Barwę mierzy w przeglądarce model głosu (`src/lib/voiceEmbedding.ts`, wagi w `public/voice-model.bin`, port [Resemblyzer](https://github.com/resemble-ai/Resemblyzer), licencja Apache 2.0 w `public/voice-model.LICENSE.txt`). Różne osoby zwykle mają 25–75%.
- **Pełne studio dubbingowe (DAW w przeglądarce)**:
  - Monitor wideo z filmstripem, napisami, bezpiecznymi kadrami (`9:16` / `16:9`), ADR Streamerem i pętlą kwestii.
  - Wielościeżkowa oś czasu (drag-and-drop, trim, fade, split, lock, markery, SFX, muzyka z krzywą duckingu).
  - Nagrywanie z mikrofonu z VU-metrem, auto-przycinaniem ciszy, Teleprompterem (1 ciągłe nagranie → auto-cięcie) i bankiem Scratchpad.
  - Głosy aktorów brzmią tak, jak je nagrano: bez efektów i bez zmiany tempa. Podczas nagrywania film odtwarza się bez dźwięku, a dubel zachowuje moment wypowiedzi względem obrazu. Zbyt długie duble rozsuwają się w miksie, żeby głosy się nie nakładały.
  - **Dubbing zamiast oryginalnego głosu**: pod nagraną kwestią znika głos z filmu, a efekty i muzyka zostają. Poza dubbingiem film gra jak w oryginale. Rozdziela to w przeglądarce sieć HTDemucs z [MVSEP-CDX23](https://github.com/ZFTurbo/MVSEP-CDX23-Cinematic-Sound-Demixing) (`src/lib/voiceRemover.ts`, wagi w `public/voice-remover.bin`, licencja MIT). Trwa to ok. 2 minut na minutę filmu, raz na film; wynik (`bg-<id dźwięku>`) dostaje cały pokój. Filmy do 4 minut robią się same na komputerze, dłuższe po kliknięciu w Mikserze.
  - Normalizacja głośności całego miksu BS.1770 LUFS.
  - **Auto-Dub AI**: wykrywanie osadzonych napisów (`MP4/MOV`, `MKV/WebM`), lokalny Whisper (`wasm`+`q8`), diaryzacja po F0 oraz tłumaczenie PL (`NLLB-200` / `M2M-100`).
  - Eksport: **MP4 (H.264/AAC via WebCodecs)** / **WebM**, **Master WAV 48 kHz** + stemy, **SRT/VTT/TXT** i `.dubbing.json`.
- **Tryb lokalny**: przycisk „Pracuj bez pokoju” na ekranie wejścia. Projekty zostają wtedy tylko w przeglądarce (IndexedDB `dubbing-studio-db-v1`).
- **Zapis bez strat**: każdy odcinek synchronizuje się osobno. Zmiany bez połączenia czekają w kolejce i wysyłają się same, a status widać obok tytułu projektu.

## Uruchomienie lokalne

```bash
npm install
npm run dev
```

## Testy i build

```bash
npm run typecheck   # src, tests, e2e i vite.config.ts
npm run lint
npm test            # testy jednostkowe
npm run build
npm run test:e2e    # scenariusze w przeglądarce (wymaga buildu i `npx playwright install chromium`)
```

## Backend (Supabase)

Aplikacja korzysta z odizolowanych zasobów z prefiksem **`haraka_`** w projekcie Supabase `rejson-widgets` (`eu-central-1`):
- Tabele z włączonym RLS (dostęp wyłącznie przez funkcje `SECURITY DEFINER` RPC): `haraka_rooms`, `haraka_room_attempts`, `haraka_media`, `haraka_voice_samples`.
- Prywatny bucket Storage: `haraka-audio` (limit 25 MB / plik).
- Edge Functions: `haraka-media` (token pokoju w nagłówku `x-room-token`), `haraka-ai`, `haraka-discord-bot`.
- Schemat, uprawnienia i sekrety opisuje [`supabase/README.md`](supabase/README.md).
- W przeglądarce używany jest wyłącznie publiczny klucz `anon` (nigdy `service_role`). Konfigurację można nadpisać zmiennymi `VITE_SUPABASE_URL` i `VITE_SUPABASE_ANON_KEY`.

## Wdrożenie (GitHub Pages)

Workflow `.github/workflows/pages.yml` po merge do gałęzi `main` uruchamia typecheck, testy, build i publikuje `dist/` pod adresem `https://rejson59.github.io/haraka-studio/`.

## Film z YouTube

W „Projektach” wystarczy wkleić link. Studio pobiera film w wybranej jakości i transkrypcję z czasami, tłumaczy ją pod dubbing (Gemini, Groq albo pula ekipy) i układa kwestie na osi. Gdy film nie ma napisów, rozpoznaje mowę.

YouTube odrzuca pobieranie z serwerów, więc robi to pomocnik na komputerze użytkownika: `public/pomocnik/` (Deno, yt-dlp i ffmpeg). Słucha tylko na `127.0.0.1:47811` i odpowiada tylko stronom studia (`STUDIO_ORIGINS`). `Haraka-Pomocnik.bat` pobiera kod pomocnika z produkcji, więc po zmianie adresu studia trzeba poprawić oba pliki. Do pokoju idzie film do 24 MB, a przy większym jego mniejsza kopia.

Dodawajcie tylko filmy, do których macie zgodę twórcy albo które robicie na własny użytek.
