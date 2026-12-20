# Dubbing Studio

Pełne, uniwersalne studio dubbingowe działające w 100% lokalnie w przeglądarce — inspirowane architekturą, silnikiem Web Audio i ergonomią projektu **ODLOTek Studio**.

**Live (GitHub Pages):** https://rejson59.github.io/dubbing-studio/

## Funkcje

- **100% lokalnie w przeglądarce**: start od całkowicie pustego projektu; zapis projektów, migawek (wersji), nagrań, wideo, muzyki i SFX w **IndexedDB** (`dubbing-studio-db-v1`). Brak wymaganego backendu.
- **Monitor wideo i scena poglądowa**:
  - Import dowolnego pliku wideo (MP4/WebM/MOV) lub audio z automatyczną ekstrakcją klatek (filmstrip) i fali dźwiękowej oryginału.
  - Tryb bez wideo z animowanym podglądem postaci, mówiącej buzi i poziomem głośności.
  - 5 stylów napisów (`Klasyczne`, `Shorts Pop`, `Dymek`, `Kino`, `Wyłączone`), bezpieczne kadry (`9:16` / `16:9`) oraz pasek **ADR Streamer** przed wejściem kwestii.
  - Kontrola tempa (0.5×–2×), pętla kwestii (**ADR Loop**), krok klatkowy, pełny ekran.
- **Wielościeżkowa oś czasu (Multi-Track Timeline)**:
  - Linijka czasu z markerami, filmstripem wideo, falą dźwiękową oryginału, ścieżkami postaci (drag-and-drop, przycinanie lewej/prawej krawędzi, fading, menu kontekstowe, M/S), ścieżką napisów, przeciąganymi klipami **SFX** oraz podkładem muzycznym z wizualizacją **krzywej duckingu SVG**.
  - Zoom, przyciąganie do siatki/krawędzi (Snap), auto-śledzenie kursora, Split (`S`), duplikowanie (`D`), blokowanie (`lock`).
- **Nagrywanie i Teleprompter**:
  - Nagrywanie dubli bezpośrednio z mikrofonu z podglądem poziomu VU, automatycznym przycinaniem ciszy (`detectSpeechBounds`) i wieloma dublami per kwestia (Take Manager).
  - **Teleprompter & Auto-Cięcie (1 Dubel)**: nagraj wszystkie kwestie w jednym ciągu, a algorytm programowania dynamicznego (`splitContinuousNarration`) potnie ciszę i przypisze duble z możliwością ręcznej korekty cięć.
  - **Brudnopis nagrań (Scratchpad)**: bank luźnych prób głosowych w IndexedDB z możliwością szybkiego przypisania do kwestii.
- **Silnik Web Audio DSP i Mikser**:
  - **17 presetów głosu** (`studio_pro`, `boss`, `radio`, `megaphone`, `phone`, `demon`, `robot`, `chipmunk`, `muffled`, `hall` i inne) + bank własnych presetów w `localStorage`.
  - Pełny łańcuch: **noise gate, kompresor, de-esser, 4-pasmowy EQ z wykresem SVG, pitch shift (OLA), prędkość, echo, pogłos (5 pomieszczeń), filtry pasmowe/robot, sub-warstwa, A/B bypass**.
  - **5 proceduralnych podkładów BGM** (`lofi`, `tension`, `elevator`, `action`, `ambient`) lub własny plik audio + automatyczny ducking pod dialogi.
  - **9 wbudowanych padów SFX** (`Vine Boom`, `Whoosh`, `Cenzura BEEP`, `Pop`, `Pukanie`, `Radio squelch`, `Alarm`, `Rimshot`, `Ding`) + upload własnych plików.
  - **Vocal-cut (M&E)**: tłumienie środka stereo w oryginalnej ścieżce dźwiękowej.
  - **Pomiar i normalizacja BS.1770 LUFS** (`-14` / `-16` / `-23` LUFS).
- **Scenariusz, Obsada, QA i Produktywność**:
  - **Auto-napisy i tłumaczenie PL pod dubbing** (`AutoDubModal`, `embeddedSubtitles.ts`, `aiDubbing.worker.ts`): po wgraniu klipu automatycznie sprawdza osadzone napisy (`MP4/MOV tx3g/wvtt` strumieniowo przez `Blob.slice()`, skan nagłówka `MKV/WebM`). Gdy napisów nie ma, uruchamia lokalnie w przeglądarce **Whisper AI** (`tiny`/`base`/`small` w Web Workerze przez `@huggingface/transformers`, WebGPU/WASM), grupuje wypowiedzi na **role postaci po wysokości głosu F0**, tłumaczy na polski (**NLLB-200** lub lżejszy **M2M-100**, oba zweryfikowane publicznie pod Transformers.js), zachowuje oryginał w `textAlt` i skraca zbyt długie kwestie pod tempo dubbingu (`≤ 21 zn./s`). Dostępny też szybki tryb offline (VAD po ciszy) oraz tłumaczenie wgranych plików `.SRT`/`.VTT`.
  - Widok **Scenariusz** z wyszukiwaniem, filtrami, edycją dwujęzyczną, wskaźnikiem CPS (znaki/s) oraz importem **SRT / VTT / TXT** (z automatycznym rozpoznawaniem mówców i reskalowaniem czasu do wideo).
  - Widok **Obsada** z kolorami, emotikonami, panoramą stereo, testem głosu i masowym nakładaniem presetów.
  - **Paleta poleceń** (`Ctrl/Cmd + K`) z wyszukiwaniem bez polskich znaków, **Kontrola jakości (QA)**, skróty klawiszowe (`?`), 45-krokowe **Undo/Redo** oraz **Historia wersji (migawki)**.
- **Eksport (100% w przeglądarce)**:
  - **Wideo MP4 (H.264/AAC via WebCodecs + `mp4-muxer`)** z automatycznym fallbackiem do **WebM (MediaRecorder)**, opcją wpalenia napisów, wyborem `720p`/`1080p` i `24/30/60 fps`.
  - **Audio Master WAV 48 kHz** oraz 4 osobne stemy (`dub`, `music`, `sfx`, `original`).
  - **Napisy `.SRT` / `.VTT`**, **Scenariusz `.TXT`** oraz **kopia projektu `.dubbing.json`**.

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

## Wdrożenie (GitHub Pages)

Repozytorium używa `base: './'` w `vite.config.ts` oraz workflow `.github/workflows/pages.yml`, które po wypchnięciu / merge do gałęzi `main` uruchamia typecheck, testy, build i publikuje `dist/` pod adresem `https://rejson59.github.io/dubbing-studio/`.
