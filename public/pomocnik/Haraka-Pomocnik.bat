@echo off
setlocal
chcp 65001 >nul
title Haraka Pomocnik
set "DIR=%LOCALAPPDATA%\HarakaPomocnik"
set "BIN=%DIR%\bin"
set "HARAKA_POMOCNIK_DIR=%DIR%"
if not exist "%BIN%" mkdir "%BIN%"
cd /d "%BIN%" || goto :fail

if not exist "deno.exe" (
  echo Pobieram Deno, okolo 45 MB...
  curl.exe -fL --retry 3 -o deno.zip "https://github.com/denoland/deno/releases/latest/download/deno-x86_64-pc-windows-msvc.zip" || goto :fail
  tar.exe -xf deno.zip || goto :fail
  del deno.zip
)
if not exist "yt-dlp.exe" (
  echo Pobieram yt-dlp, okolo 25 MB...
  curl.exe -fL --retry 3 -o yt-dlp.part "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe" || goto :fail
  move /y yt-dlp.part yt-dlp.exe >nul || goto :fail
) else (
  echo Sprawdzam, czy jest nowszy yt-dlp...
  yt-dlp.exe -U
)
if not exist "ffmpeg.exe" (
  echo Pobieram ffmpeg, okolo 95 MB...
  curl.exe -fL --retry 3 -o ffmpeg.zip "https://github.com/yt-dlp/FFmpeg-Builds/releases/latest/download/ffmpeg-master-latest-win64-gpl-shared.zip" || goto :fail
  if exist ffmpeg-tmp rmdir /s /q ffmpeg-tmp
  mkdir ffmpeg-tmp
  tar.exe -xf ffmpeg.zip -C ffmpeg-tmp --strip-components=1 || goto :fail
  copy /y "ffmpeg-tmp\bin\*.dll" . >nul || goto :fail
  copy /y "ffmpeg-tmp\bin\ffprobe.exe" . >nul || goto :fail
  copy /y "ffmpeg-tmp\bin\ffmpeg.exe" . >nul || goto :fail
  rmdir /s /q ffmpeg-tmp
  del ffmpeg.zip
)

set "PATH=%BIN%;%PATH%"
deno.exe run --reload --no-prompt --allow-import=harakastudio.vercel.app --allow-net=127.0.0.1 --allow-run --allow-env --allow-read="%DIR%" --allow-write="%DIR%" "https://harakastudio.vercel.app/pomocnik/start.js"
if errorlevel 1 goto :fail
goto :eof

:fail
echo.
echo Cos poszlo nie tak. Sprawdz internet i uruchom plik jeszcze raz.
echo Jesli to nie pomoze, wyslij zrzut tego okna na czat ekipy.
pause
exit /b 1
