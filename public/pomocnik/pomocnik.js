// Haraka Pomocnik: downloads one YouTube video on this computer and hands it to the studio.
// Runs in Deno (and in Node, for the tests). It listens only on 127.0.0.1 and answers only the studio.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import process from 'node:process';

export const VERSION = 1;
export const PORT = 47811;
/** The room takes files up to 24 MB. */
const ROOM_BYTES = 23 * 1024 * 1024;
const MAX_JOBS = 2;
const JOB_TTL_MS = 60 * 60 * 1000;
const STUDIO_ORIGINS = ['https://harakastudio.vercel.app', 'https://rejson59.github.io'];

export function isStudioOrigin(origin) {
  return STUDIO_ORIGINS.includes(origin) || /^http:\/\/(localhost|127\.0\.0\.1):\d{2,5}$/.test(origin);
}

const sizeOf = (f) => f.filesize ?? f.filesize_approx ?? Infinity;
const has = (codec) => Boolean(codec) && codec !== 'none';

/** The sharpest H.264 copy that still fits in the room, as a yt-dlp format string. */
export function pickRoomFormat(info, limit = ROOM_BYTES) {
  const formats = info.formats ?? [];
  const audio = formats
    .filter((f) => has(f.acodec) && !has(f.vcodec) && f.ext === 'm4a')
    .sort((a, b) => sizeOf(b) - sizeOf(a))
    .find((f) => sizeOf(f) < limit * 0.4);
  if (!audio) return null;
  const video = formats
    .filter((f) => has(f.vcodec) && !has(f.acodec) && f.vcodec.startsWith('avc1') && f.height >= 240 && f.height <= 1080)
    .filter((f) => sizeOf(f) + sizeOf(audio) <= limit)
    .sort((a, b) => b.height - a.height || sizeOf(b) - sizeOf(a))[0];
  return video ? `${video.format_id}+${audio.format_id}` : null;
}

/** Subtitles in the language people speak in the video. Written by a person first, automatic ones second. */
export function pickSubtitles(info) {
  const manual = Object.keys(info.subtitles ?? {}).filter((k) => k !== 'live_chat');
  const automatic = Object.keys(info.automatic_captions ?? {});
  const original = automatic.find((k) => k.endsWith('-orig'));
  const spoken = (info.language ?? original?.replace(/-orig$/, '') ?? 'en').split('-')[0].toLowerCase();
  const matches = (key) => key.split('-')[0].toLowerCase() === spoken;

  const written = manual.find((k) => k.toLowerCase() === spoken) ?? manual.find(matches) ?? (info.language ? undefined : manual[0]);
  if (written) return { key: written, automatic: false, language: written.split('-')[0].toLowerCase() };
  // Every other automatic track is a machine translation of the original one.
  const heard = original ?? automatic.find((k) => k.toLowerCase() === spoken) ?? automatic.find(matches);
  return heard ? { key: heard, automatic: true, language: spoken } : null;
}

export function explainError(stderr) {
  const known = [
    [/sign in to confirm you.?re not a bot|HTTP Error 429/i, 'YouTube chwilowo blokuje pobieranie z tego łącza. Wyłącz VPN i spróbuj za kilka minut.'],
    [/sign in to confirm your age|age.restricted/i, 'Ten film ma ograniczenie wiekowe, więc nie da się go pobrać bez logowania.'],
    [/private video/i, 'Ten film jest prywatny.'],
    [/members.only|join this channel/i, 'Ten film jest tylko dla wspierających kanał.'],
    [/not (made this video )?available in your country|geo.?restrict/i, 'Ten film jest zablokowany w Twoim kraju.'],
    [/video unavailable|has been removed|does not exist/i, 'Tego filmu nie ma już na YouTube.'],
    [/premieres in|live event will begin/i, 'Ten film jeszcze nie miał premiery.'],
    [/no space left|not enough space/i, 'Brakuje miejsca na dysku.'],
    [/ffmpeg.*(not found|not installed)/i, 'Brakuje programu ffmpeg. Uruchom pomocnika jeszcze raz z pliku, który pobrałeś ze studia.'],
    [/failed to resolve|getaddrinfo|timed out|unable to connect|connection refused/i, 'Brak połączenia z YouTube. Sprawdź internet.'],
  ];
  const hit = known.find(([pattern]) => pattern.test(stderr));
  if (hit) return hit[1];
  const last = stderr.split(/\r?\n/).filter((l) => l.startsWith('ERROR')).pop() ?? '';
  return `Nie udało się pobrać filmu. Zamknij i uruchom pomocnika ponownie, wtedy sam się zaktualizuje.${last ? ` (${last.slice(0, 200)})` : ''}`;
}

/** Runs yt-dlp and resolves with its output. */
function runYtDlp(command, args, { signal, onLine }) {
  return new Promise((resolve, reject) => {
    const child = spawn(command[0], [...command.slice(1), ...args], { signal, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const out = [];
    let err = '';
    let rest = '';
    child.stdout.on('data', (chunk) => {
      if (!onLine) {
        out.push(chunk);
        return;
      }
      const lines = (rest + chunk).split(/\r?\n|\r/);
      rest = lines.pop();
      lines.forEach(onLine);
    });
    child.stderr.on('data', (chunk) => {
      err = (err + chunk).slice(-20_000);
    });
    child.on('error', (e) => {
      if (e.name === 'AbortError') reject(e);
      else reject(new Error('Brakuje programu yt-dlp. Uruchom pomocnika jeszcze raz z pliku, który pobrałeś ze studia.'));
    });
    child.on('close', (code) => (code === 0 ? resolve(Buffer.concat(out).toString('utf8')) : reject(new Error(explainError(err)))));
  });
}

async function downloadJob(job, { command, dir }) {
  const folder = join(dir, job.id);
  await mkdir(folder, { recursive: true });
  const { signal } = job.abort;
  const url = `https://www.youtube.com/watch?v=${job.videoId}`;
  const base = ['--no-playlist', '--no-warnings', '--ignore-config'];
  const step = (stage, percent = null) => Object.assign(job, { stage, percent });

  step('info');
  const raw = await runYtDlp(command, [...base, '-J', '--', url], { signal });
  const info = JSON.parse(raw);
  if (info.is_live) throw new Error('To transmisja na żywo. Poczekaj, aż się skończy.');
  const infoFile = join(folder, 'info.json');
  await writeFile(infoFile, raw);
  job.info = { id: job.videoId, title: info.title ?? '', author: info.uploader ?? info.channel ?? '', durationSec: info.duration ?? 0, language: info.language ?? null };

  const load = [...base, '--load-info-json', infoFile, '--force-overwrites', '--newline', '--progress', '--progress-template', 'download:@%(progress._percent_str)s'];
  const fetchFile = async (name, args) => {
    let part = 0;
    let before = 0;
    await runYtDlp(command, [...load, ...args, '-o', join(folder, `${name}.%(ext)s`)], {
      signal,
      onLine: (line) => {
        const now = /^@\s*([\d.]+)%/.exec(line);
        if (!now) return;
        const value = Number(now[1]);
        // The picture comes first, the sound second; the counter starts again for it.
        if (value < before - 20) part += 1;
        before = value;
        job.percent = Math.min(99, Math.round(part === 0 ? value * 0.9 : 90 + value * 0.09));
      },
    });
    const file = (await readdir(folder)).find((n) => n.startsWith(`${name}.`) && !n.endsWith('.part') && !n.endsWith('.ytdl'));
    if (!file) throw new Error('Film pobrał się, ale nie ma go na dysku. Spróbuj ponownie.');
    const path = join(folder, file);
    job.files[name] = { path, bytes: (await stat(path)).size };
    return job.files[name];
  };

  step('subtitles');
  const subs = pickSubtitles(info);
  if (subs) {
    try {
      await runYtDlp(
        command,
        [...load, '--skip-download', subs.automatic ? '--write-auto-subs' : '--write-subs', '--sub-langs', subs.key, '--sub-format', 'json3', '-o', join(folder, 'subs')],
        { signal, onLine: () => {} },
      );
      const file = (await readdir(folder)).find((n) => n.startsWith('subs.') && n.endsWith('.json3'));
      if (file) job.subtitles = { language: subs.language, automatic: subs.automatic, json3: JSON.parse(await readFile(join(folder, file), 'utf8')) };
    } catch (e) {
      if (e.name === 'AbortError') throw e;
      // The studio listens to the video instead.
      job.subtitles = null;
    }
  }

  step('video', 0);
  const cap = job.maxHeight ? `[height<=${job.maxHeight}]` : '';
  const video = await fetchFile('video', [
    '-f', `bv*${cap}+ba[ext=m4a]/bv*${cap}+ba/b${cap}/b`,
    // Sharpest first; among equals the format every browser plays smoothly.
    '-S', 'res,fps,vcodec:h264,acodec:aac',
    '--merge-output-format', 'mp4', '--remux-video', 'mp4',
  ]);

  if (video.bytes > ROOM_BYTES) {
    step('room', 0);
    const small = pickRoomFormat(info);
    // Extras: the main film is already here, so a problem with them must not lose it.
    const optional = (work) => work.catch((e) => {
      if (e.name === 'AbortError') throw e;
    });
    if (small) await optional(fetchFile('room', ['-f', small, '--merge-output-format', 'mp4']));
    if (job.files.room?.bytes > 24 * 1024 * 1024) delete job.files.room;
    await optional(fetchFile('audio', ['-f', 'ba[ext=m4a]/ba']));
  }
  step('done', 100);
}

const publicJob = (job) => ({
  id: job.id,
  stage: job.stage,
  percent: job.percent,
  error: job.error,
  info: job.info,
  subtitles: job.stage === 'done' ? job.subtitles : undefined,
  files: Object.fromEntries(Object.entries(job.files).map(([k, f]) => [k, f.bytes])),
});

async function readJson(req) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 4096) throw new Error('too long');
  }
  return JSON.parse(body);
}

/** `command` is the yt-dlp program with its fixed arguments, `dir` a folder for unfinished work. */
export async function startHelper({ port = PORT, command = ['yt-dlp'], dir, log = () => {} }) {
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  const jobs = new Map();
  const drop = async (job) => {
    jobs.delete(job.id);
    job.abort.abort();
    await job.done;
    await rm(join(dir, job.id), { recursive: true, force: true }).catch(() => {});
  };

  const server = createServer((req, res) => {
    void handle(req, res).catch(() => {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  });

  async function handle(req, res) {
    const origin = req.headers.origin;
    const reply = (status, data) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(data));
    };
    // Another website, or a foreign domain pointed at this computer, gets nothing.
    const actualPort = server.address().port;
    if (![`127.0.0.1:${actualPort}`, `localhost:${actualPort}`].includes(req.headers.host ?? '') || (origin && !isStudioOrigin(origin))) {
      reply(403, { error: 'Pomocnik rozmawia tylko ze studiem.' });
      return;
    }
    res.setHeader('Vary', 'Origin');
    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      res.setHeader('Access-Control-Allow-Private-Network', 'true');
      res.setHeader('Access-Control-Max-Age', '600');
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }
    const [, area, id, file] = new URL(req.url, 'http://127.0.0.1').pathname.split('/');
    if (req.method === 'GET' && area === 'health') {
      reply(200, { app: 'haraka-pomocnik', version: VERSION });
      return;
    }
    // Everything else needs the studio, so a plain link on some page cannot start a download.
    if (!origin) {
      reply(403, { error: 'Pomocnik rozmawia tylko ze studiem.' });
      return;
    }
    if (req.method === 'POST' && area === 'jobs' && !id) {
      const body = await readJson(req).catch(() => ({}));
      if (typeof body.videoId !== 'string' || !/^[A-Za-z0-9_-]{11}$/.test(body.videoId)) {
        reply(400, { error: 'To nie jest link do filmu na YouTube.' });
        return;
      }
      const running = [...jobs.values()].filter((j) => j.stage !== 'done' && !j.error).length;
      if (running >= MAX_JOBS) {
        reply(429, { error: 'Pomocnik pobiera już dwa filmy. Poczekaj, aż skończy.' });
        return;
      }
      const maxHeight = Number.isInteger(body.maxHeight) && body.maxHeight > 0 ? body.maxHeight : null;
      const job = { id: randomUUID(), videoId: body.videoId, maxHeight, stage: 'info', percent: null, error: null, info: null, subtitles: null, files: {}, abort: new AbortController() };
      jobs.set(job.id, job);
      log(`Pobieram ${job.videoId}`);
      job.done = downloadJob(job, { command, dir }).then(
        () => log(`Gotowe: ${job.info.title}`),
        (e) => {
          job.error = e.name === 'AbortError' ? 'Przerwano.' : e.message;
          log(`Nie wyszło: ${job.error}`);
        },
      );
      setTimeout(() => void drop(job), JOB_TTL_MS).unref?.();
      reply(202, publicJob(job));
      return;
    }
    const job = area === 'jobs' ? jobs.get(id) : undefined;
    if (!job) {
      reply(404, { error: 'Pomocnik nie zna już tego pobierania. Wklej link jeszcze raz.' });
      return;
    }
    if (req.method === 'DELETE') {
      await drop(job);
      reply(200, { ok: true });
      return;
    }
    const wanted = file && Object.hasOwn(job.files, file) && job.stage === 'done' ? job.files[file] : null;
    if (req.method === 'GET' && wanted) {
      res.writeHead(200, { 'Content-Type': file === 'audio' ? 'audio/mp4' : 'video/mp4', 'Content-Length': wanted.bytes, 'Cache-Control': 'no-store' });
      createReadStream(wanted.path).on('error', () => res.destroy()).pipe(res);
      return;
    }
    if (req.method === 'GET' && !file) reply(200, publicJob(job));
    else reply(404, { error: 'Nie ma takiego pliku.' });
  }

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  return {
    port: server.address().port,
    async stop() {
      await Promise.all([...jobs.values()].map(drop));
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

/** Called by start.js. */
export async function main() {
  const home = process.env.HARAKA_POMOCNIK_DIR ?? join(process.env.LOCALAPPDATA ?? process.env.HOME ?? '.', 'HarakaPomocnik');
  try {
    await startHelper({ dir: join(home, 'pobieranie'), log: (text) => console.log(`${new Date().toLocaleTimeString('pl-PL')}  ${text}`) });
  } catch (e) {
    console.error(e.code === 'EADDRINUSE' ? 'Pomocnik działa już w innym oknie. To możesz zamknąć.' : `Pomocnik nie ruszył: ${e.message}`);
    process.exit(1);
  }
  console.log('\nPomocnik działa. Wróć do studia i wklej link.\nZostaw to okno otwarte, a po pracy po prostu je zamknij.\n');
}
