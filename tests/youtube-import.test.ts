import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildDubbingItems, translateInParts } from '../src/lib/dubbingPrompt.ts';
import { parseYouTubeCaptions } from '../src/lib/youtubeCaptions.ts';
// @ts-expect-error plain JavaScript, it is served to Deno as it is
import { explainError, isStudioOrigin, pickRoomFormat, pickSubtitles, startHelper } from '../public/pomocnik/pomocnik.js';

const words = (start: number, dur: number, text: string, step = 300) => ({
  tStartMs: start,
  dDurationMs: dur,
  segs: text.split(' ').map((w, i) => ({ utf8: (i ? ' ' : '') + w, tOffsetMs: i * step })),
});

describe('YouTube captions', () => {
  it('puts automatic captions together into lines at pauses, without sounds', () => {
    const cues = parseYouTubeCaptions(
      {
        events: [
          { tStartMs: 0, dDurationMs: 30000 },
          words(500, 4000, 'hello there my friend'),
          { tStartMs: 1700, aAppend: 1, segs: [{ utf8: '\n' }] },
          { tStartMs: 3000, dDurationMs: 1000, segs: [{ utf8: '[Music]' }] },
          words(6000, 3000, 'who are you'),
          words(7000, 3000, '>> nobody'),
        ],
      },
      true
    );
    assert.deepEqual(cues.map((c) => c.text), ['hello there my friend', 'who are you', 'nobody']);
    assert.equal(cues[0].start, 0.5);
    assert.ok(cues[0].end > 1.4 && cues[0].end < 2.6);
    assert.equal(cues[2].start, 7);
  });

  it('starts a new line after a sentence', () => {
    const cues = parseYouTubeCaptions({ events: [words(0, 5000, 'Stop right there. Why should I?')] }, true);
    assert.deepEqual(cues.map((c) => c.text), ['Stop right there.', 'Why should I?']);
  });

  it('keeps the times of written subtitles, reads names and splits two people', () => {
    const cues = parseYouTubeCaptions(
      {
        events: [
          { tStartMs: 1000, dDurationMs: 2000, segs: [{ utf8: 'RICO: Hey,\nyou!' }] },
          { tStartMs: 4000, dDurationMs: 2000, segs: [{ utf8: '- Hi.\n- Bye.' }] },
          { tStartMs: 7000, dDurationMs: 1000, segs: [{ utf8: '[door slams]' }] },
        ],
      },
      false
    );
    assert.deepEqual(cues.map((c) => [c.start, c.end, c.text]), [[1, 3, 'Hey, you!'], [4, 4.857, 'Hi.'], [4.857, 6, 'Bye.']]);
    assert.equal(cues[0].speaker?.toLowerCase(), 'rico');
  });

  it('returns nothing for broken data', () => {
    assert.deepEqual(parseYouTubeCaptions(null, true), []);
  });
});

describe('translation in parts', () => {
  const lines = Array.from({ length: 90 }, (_, i) => ({ start: i, end: i + 1, text: `line ${i}` }));

  it('sends long scripts in parts with context and keeps the order', async () => {
    const sizes: number[] = [];
    const out = await translateInParts(lines, async (part, previous) => {
      sizes.push(part.length);
      if (sizes.length > 1) assert.equal(previous.at(-1)?.polish, `PL line ${Number(part[0].text.slice(5)) - 1}`);
      return part.map((l) => `PL ${l.text}`);
    });
    assert.deepEqual(sizes, [40, 40, 10]);
    assert.deepEqual(out, lines.map((l) => `PL ${l.text}`));
  });

  it('halves a part when the model loses lines, and gives up only on a single one', async () => {
    const out = await translateInParts(lines.slice(0, 20), async (part) => part.slice(0, 6).map((l) => l.text.toUpperCase()));
    assert.deepEqual(out, lines.slice(0, 20).map((l) => l.text.toUpperCase()));
    await assert.rejects(translateInParts(lines.slice(0, 2), async () => []), /niepełne/);
    await assert.rejects(translateInParts(lines.slice(0, 2), async () => { throw new Error('HTTP 429'); }), /429/);
  });

  it('tells the model how much an actor can say', () => {
    const [item] = JSON.parse(buildDubbingItems([{ start: 0, end: 2, text: 'Hi', speaker: 'Rico' }], true));
    assert.deepEqual(item, { id: 0, speaker: 'Rico', durSec: 2, maxChars: 30, text: 'Hi' });
  });
});

describe('YouTube helper: choices', () => {
  it('picks the sharpest copy that fits in the room', () => {
    const MB = 1024 * 1024;
    const video = (format_id: string, height: number, filesize: number, vcodec = 'avc1.64') => ({ format_id, height, filesize, vcodec, acodec: 'none' });
    const formats = [
      { format_id: '140', ext: 'm4a', acodec: 'mp4a', vcodec: 'none', filesize: 2 * MB },
      video('134', 360, 6 * MB), video('136', 720, 18 * MB), video('137', 1080, 60 * MB), video('247', 1080, 10 * MB, 'vp9'),
    ];
    assert.equal(pickRoomFormat({ formats }), '136+140');
    assert.equal(pickRoomFormat({ formats: formats.slice(0, 1) }), null);
  });

  it('prefers subtitles written by a person, then the original automatic ones, never a machine translation', () => {
    const automatic_captions = { pl: [], 'en-orig': [], en: [] };
    assert.deepEqual(pickSubtitles({ language: 'en', subtitles: { pl: [], 'en-GB': [] }, automatic_captions }), { key: 'en-GB', automatic: false, language: 'en' });
    assert.deepEqual(pickSubtitles({ language: 'en', subtitles: { live_chat: [], pl: [] }, automatic_captions }), { key: 'en-orig', automatic: true, language: 'en' });
    assert.equal(pickSubtitles({}), null);
  });

  it('knows the studio and explains errors in Polish', () => {
    assert.ok(isStudioOrigin('https://harakastudio.vercel.app') && isStudioOrigin('http://localhost:5173'));
    assert.ok(!isStudioOrigin('https://harakastudio.vercel.app.evil.com') && !isStudioOrigin('null'));
    assert.match(explainError("ERROR: Sign in to confirm you're not a bot"), /VPN/);
    assert.match(explainError('ERROR: something new'), /something new/);
  });
});

describe('YouTube helper: server', () => {
  const ORIGIN = 'https://harakastudio.vercel.app';
  let dir: string;
  let helper: { port: number; stop: () => Promise<void> };

  before(async () => {
    dir = await mkdtemp(join(tmpdir(), 'pomocnik-'));
    const fake = join(dir, 'yt-dlp.mjs');
    await writeFile(
      fake,
      `import { writeFileSync } from 'node:fs';
const a = process.argv.slice(2);
if (a.includes('-J')) {
  if (a.at(-1).endsWith('aaaaaaaaaaa')) { console.error('ERROR: Private video'); process.exit(1); }
  if (a.at(-1).endsWith('bbbbbbbbbbb')) await new Promise((r) => setTimeout(r, 20000));
  console.log(JSON.stringify({ title: 'Film', uploader: 'Kanał', duration: 3, language: 'en', formats: [], automatic_captions: { 'en-orig': [] } }));
} else {
  const out = a[a.indexOf('-o') + 1];
  if (a.includes('--skip-download')) writeFileSync(out + '.en-orig.json3', '{"events":[]}');
  else { console.log('@ 50.0%'); writeFileSync(out.replace('%(ext)s', 'mp4'), 'FILM'); }
}`
    );
    helper = await startHelper({ port: 0, command: [process.execPath, fake], dir: join(dir, 'work') });
  });
  after(async () => {
    await helper.stop();
    await rm(dir, { recursive: true, force: true });
  });

  const call = (path: string, init: { method?: string; body?: string; headers?: Record<string, string> } = {}) =>
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    new Promise<{ status: number; text: string; json: () => any }>((resolve, reject) => {
      const req = request({ host: '127.0.0.1', port: helper.port, path, method: init.method ?? 'GET', headers: { Origin: ORIGIN, ...init.headers } }, (res) => {
        let text = '';
        res.on('data', (c) => (text += c));
        res.on('end', () => resolve({ status: res.statusCode!, text, json: () => JSON.parse(text) }));
      });
      req.on('error', reject);
      req.end(init.body);
    });
  const start = (videoId: string) => call('/jobs', { method: 'POST', body: JSON.stringify({ videoId }) });
  const finish = async (id: string) => {
    for (;;) {
      const job = (await call(`/jobs/${id}`)).json();
      if (job.stage === 'done' || job.error) return job;
      await new Promise((r) => setTimeout(r, 30));
    }
  };

  it('refuses other websites, foreign domains and wrong ids', async () => {
    assert.equal((await call('/health')).status, 200);
    assert.equal((await call('/health', { headers: { Origin: 'https://evil.com' } })).status, 403);
    assert.equal((await call('/health', { headers: { Host: 'evil.com' } })).status, 403);
    assert.equal((await start('--exec=rm')).status, 400);
  });

  it('downloads, hands over the file and cleans up', async () => {
    const job = await finish((await start('RPJgTE521w0')).json().id);
    assert.equal(job.error, null);
    assert.deepEqual(job.files, { video: 4 });
    assert.equal(job.subtitles.automatic, true);
    assert.equal((await call(`/jobs/${job.id}/video`)).text, 'FILM');
    assert.equal((await call(`/jobs/${job.id}`, { method: 'DELETE' })).status, 200);
    assert.deepEqual(await readdir(join(dir, 'work')), []);
    assert.equal((await call(`/jobs/${job.id}`)).status, 404);
  });

  it('reports a private film and stops a download on request', async () => {
    assert.equal((await finish((await start('aaaaaaaaaaa')).json().id)).error, 'Ten film jest prywatny.');
    const slow = (await start('bbbbbbbbbbb')).json().id;
    assert.equal((await call(`/jobs/${slow}`, { method: 'DELETE' })).status, 200);
  });
});
