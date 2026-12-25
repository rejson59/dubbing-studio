import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { ALL_FORMATS, BufferSource, EncodedPacketSink, Input } from 'mediabunny';
import { createPawsPilotProject, createPawsTrailerProject } from '../src/lib/pawsOfPurityTrailerProject';
import { createMeetProject, matchMeetClip } from '../src/lib/meetClips';
import { extractVoiceFeatures } from '../src/lib/voiceMatcher';
import { FakeRoom, isolate, makeProject, storedProjects } from './fakeRoom';

const nav = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).first().click();
const saved = (room: FakeRoom, id = 'ep-room') => room.projects.get(id)!.project;

/** The room's episode opens by itself in a browser that has never edited anything. */
async function openRoom(page: Page): Promise<void> {
  await page.goto('/?view=studio');
  await expect(page.getByText('Odcinek z pokoju').first()).toBeVisible();
}

/** The choice to work alone appears only when the room does not answer. */
async function workWithoutRoom(page: Page): Promise<void> {
  await page.goto('/?view=studio');
  await expect(page.getByRole('button', { name: 'Pracuj bez pokoju' })).toHaveCount(0);
  await page.getByPlaceholder(/np. Ala/).fill('Ala');
  await page.getByPlaceholder(/HS-/).fill('HS-TEST');
  await page.getByRole('button', { name: 'Wejdź do Haraka Studio' }).click();
  await page.getByRole('button', { name: 'Pracuj bez pokoju' }).click({ timeout: 30_000 });
}

async function editLine(page: Page, from: string, to: string): Promise<void> {
  await nav(page, 'Scenariusz');
  await page.getByRole('button', { name: from }).click();
  await page.getByRole('textbox', { name: 'Tekst kwestii' }).fill(to);
}

test('working without a room keeps edits after a reload', async ({ page, context }) => {
  await isolate(context);
  await workWithoutRoom(page);
  await nav(page, 'Scenariusz');
  await page.getByRole('button', { name: 'Dodaj kwestię' }).first().click();
  await page.getByRole('button', { name: 'Edytuj kwestię' }).first().click();
  await page.getByRole('textbox', { name: 'Tekst kwestii' }).fill('Zmiana lokalna');
  await expect.poll(async () => JSON.stringify(await storedProjects(page))).toContain('Zmiana lokalna');
  await page.reload();
  await nav(page, 'Scenariusz');
  await expect(page.getByText('Zmiana lokalna')).toBeVisible();
});

test('two people editing different lines both keep their work', async ({ browser }) => {
  const room = new FakeRoom(makeProject());
  const a = await browser.newContext();
  const b = await browser.newContext();
  await room.connect(a, 'Ala');
  await room.connect(b, 'Bartek');
  const [pa, pb] = [await a.newPage(), await b.newPage()];
  await openRoom(pa);
  await openRoom(pb);
  await editLine(pa, 'Kwestia numer 1', 'Tekst Ali');
  await expect.poll(() => JSON.stringify(saved(room).cues)).toContain('Tekst Ali');
  await editLine(pb, 'Kwestia numer 2', 'Tekst Bartka');
  await expect.poll(() => JSON.stringify(saved(room).cues)).toContain('Tekst Bartka');
  expect(saved(room).cues.map((c) => c.text)).toEqual(['Tekst Ali', 'Tekst Bartka', 'Kwestia numer 3']);
  await a.close();
  await b.close();
});

test('an edit made offline reaches the room after the connection returns', async ({ page, context }) => {
  const room = new FakeRoom(makeProject());
  await room.connect(context, 'Ala');
  await openRoom(page);
  await expect(page.getByText('Zapisane w pokoju').first()).toBeVisible();
  room.offline = true;
  await editLine(page, 'Kwestia numer 1', 'Bez internetu');
  await expect(page.getByText('Zapisane w pokoju')).toHaveCount(0);
  await expect.poll(async () => JSON.stringify(await storedProjects(page))).toContain('Bez internetu');
  room.offline = false;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect.poll(() => JSON.stringify(saved(room).cues), { timeout: 15_000 }).toContain('Bez internetu');
});

test('joining a room does not mix its episode with a local project', async ({ page, context }) => {
  await isolate(context);
  await workWithoutRoom(page);
  await nav(page, 'Scenariusz');
  await page.getByRole('button', { name: 'Dodaj kwestię' }).first().click();
  await page.getByRole('button', { name: 'Edytuj kwestię' }).first().click();
  await page.getByRole('textbox', { name: 'Tekst kwestii' }).fill('Tylko moje');
  await expect.poll(async () => JSON.stringify(await storedProjects(page))).toContain('Tylko moje');
  const mine = (await storedProjects(page)).find((p) => JSON.stringify(p).includes('Tylko moje'))!;

  const room = new FakeRoom(makeProject());
  await room.connect(context, 'Ala');
  await page.reload();
  // What was made without the room goes to the crew by itself.
  await expect.poll(() => room.projects.has(mine.id), { timeout: 15_000 }).toBe(true);
  expect(saved(room).cues).toHaveLength(3);
  expect(saved(room, mine.id).cues).toHaveLength(mine.cues.length);
});

test('actor records on a phone and the director sends the line back', async ({ browser }) => {
  const room = new FakeRoom(makeProject());
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, permissions: ['microphone'] });
  await room.connect(phone, 'Kuba');
  const page = await phone.newPage();
  await openRoom(page);
  await nav(page, 'Zadania');
  await expect(page.getByText('Zatwierdzone: 0 z 2').first()).toBeVisible();
  await page.getByRole('button', { name: 'Nagrywaj', exact: true }).click();

  const booth = page.getByRole('region', { name: 'Kabina' });
  await expect(booth.getByText('Kwestia numer 1')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await booth.getByRole('button', { name: 'Nagraj kwestię' }).click();
  await booth.getByRole('button', { name: 'Zatrzymaj nagrywanie' }).click({ timeout: 15_000, delay: 100 });
  await expect(booth.getByText('Do sprawdzenia')).toBeVisible({ timeout: 15_000 });
  await booth.getByRole('button', { name: 'Wyjdź z kabiny' }).click();

  await nav(page, 'Zadania');
  await page.getByRole('button', { name: 'Recenzja (1)' }).click();
  await page.getByRole('textbox', { name: 'Uwaga dla aktora' }).fill('Ciszej na końcu');
  await page.getByRole('button', { name: 'Do poprawki' }).click();
  await expect(page.getByText('Nie ma nagrań do sprawdzenia.')).toBeVisible();
  await page.getByRole('button', { name: 'Moje kwestie' }).click();
  await expect(page.getByText('Ciszej na końcu')).toBeVisible();
  await expect.poll(() => saved(room).cues[0].reviewStatus).toBe('retake');
  expect(saved(room).cues[0].takes).toHaveLength(1);
  await phone.close();
});

test('an older version can be restored and the restore undone', async ({ page, context }) => {
  const room = new FakeRoom(makeProject());
  await room.connect(context, 'Ala');
  await openRoom(page);
  await editLine(page, 'Kwestia numer 1', 'Nowy tekst');
  await expect.poll(() => JSON.stringify(saved(room).cues)).toContain('Nowy tekst');
  await nav(page, 'Zadania');
  await page.getByRole('button', { name: 'Starsze wersje' }).click();
  const dialog = page.getByRole('dialog', { name: 'Starsze wersje' });
  await dialog.getByRole('button', { name: /Ola/ }).last().click();
  await expect(dialog.getByText('Ivy: „Kwestia numer 1” → „Nowy tekst”')).toBeVisible();
  await dialog.getByRole('button', { name: 'Przywróć tę wersję' }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(() => saved(room).cues[0].text, { timeout: 15_000 }).toBe('Kwestia numer 1');
  await page.keyboard.press('Control+z');
  await expect.poll(() => saved(room).cues[0].text, { timeout: 15_000 }).toBe('Nowy tekst');
});

test('a deleted line stays deleted and undo brings it back', async ({ page, context }) => {
  const room = new FakeRoom(makeProject());
  await room.connect(context, 'Ala');
  await openRoom(page);
  await nav(page, 'Scenariusz');
  await page.getByRole('button', { name: 'Kwestia numer 2' }).click();
  await page.getByRole('button', { name: 'Usuń kwestię' }).click();
  await expect.poll(() => saved(room).cues.length).toBe(2);
  await page.reload();
  await nav(page, 'Scenariusz');
  await expect(page.getByText('Kwestia numer 3')).toBeVisible();
  await expect(page.getByText('Kwestia numer 2')).toHaveCount(0);
  await page.getByRole('button', { name: 'Kwestia numer 3' }).click();
  await page.getByRole('button', { name: 'Usuń kwestię' }).click();
  await expect.poll(() => saved(room).cues.length).toBe(1);
  await page.keyboard.press('Control+z');
  await expect.poll(() => saved(room).cues.map((c) => c.id)).toEqual(['q1', 'q3']);
});

const clip = readFileSync(new URL('./clip.mp4', import.meta.url));
const video = (name: string) => ({ name, mimeType: 'video/mp4', buffer: clip });
const list = (page: Page) => page.getByRole('list', { name: 'Lista projektów' });

test('four Meet clips become four projects that the crew can watch', async ({ browser }) => {
  const room = new FakeRoom(makeProject());
  // The crew already has Meet Ivy, under an id made by an older version of the app.
  const ivy = { ...createMeetProject(matchMeetClip('Meet Ivy.mp4')!), id: 'proj-old-ivy', updatedAt: Date.UTC(2026, 0, 2) };
  room.projects.set(ivy.id, { version: 1, project: ivy });
  const a = await browser.newContext();
  const b = await browser.newContext();
  await room.connect(a, 'Ala');
  await room.connect(b, 'Bartek');

  const page = await a.newPage();
  await openRoom(page);
  await nav(page, 'Projekty');
  await expect(list(page).getByRole('listitem')).toHaveCount(2);
  await page.getByLabel('Pliki wideo').setInputFiles(['Meet Ivy.mp4', 'Meet Mal.mp4', 'Meet (Sox).mp4', 'Meet_Rico.mp4'].map(video));
  await expect(page.getByText('Filmy w Projektach: 4', { exact: false })).toBeVisible({ timeout: 25_000 });
  await expect(list(page).getByRole('listitem')).toHaveCount(5);
  expect(room.projects.size).toBe(5);
  expect(room.media.size).toBe(4);
  const updated = saved(room, 'proj-old-ivy');
  expect(updated.cues.map((c) => c.id)).toEqual(ivy.cues.map((c) => c.id));
  expect(updated.video.fileName).toBe('Meet Ivy.mp4');

  const other = await b.newPage();
  await openRoom(other);
  await nav(other, 'Projekty');
  // Bartek sees a picture of every film before he opens any of them (YouTube is blocked here).
  for (const code of ['Ivy', 'Mal', 'Sox', 'Rico']) {
    const picture = list(other).getByRole('listitem').filter({ hasText: `Meet ${code}` }).locator('img[src^="data:"]');
    await picture.scrollIntoViewIfNeeded();
    await expect(picture).toHaveJSProperty('naturalWidth', 192);
  }
  const before = structuredClone([...room.projects.values()].map((r) => r.version));
  await list(other).getByRole('button', { name: /^Łapy Oczyszczenia — Meet Mal/ }).click();
  await expect(other.locator('video').first()).toHaveJSProperty('videoWidth', 160, { timeout: 15_000 });
  // The film from the room gets frames on the timeline, and that alone is not an edit.
  await expect(other.locator('img[src^="data:image/jpeg"]').first()).toBeVisible({ timeout: 15_000 });
  expect([...room.projects.values()].map((r) => r.version)).toEqual(before);
  await a.close();
  await b.close();
});

test('an old Meet Rico draft gets the lines set by the film and saves them in the room', async ({ page, context }) => {
  const fresh = createMeetProject(matchMeetClip('Meet Rico.mp4')!);
  const starts = [2, 7.5, 11.2, 14.3, 18.8, 23.2, 28, 30.5, 32.5, 38.6, 41.8, 45.4, 48.6];
  const old = {
    ...fresh,
    updatedAt: 2,
    cues: starts.map((startSec, i) => ({ ...fresh.cues[i], id: `meet-rico-cue-${i + 1}`, startSec, text: `Stary szkic ${i + 1}`, updatedAt: 1 })),
  };
  const room = new FakeRoom(old);
  await room.connect(context, 'Ala');
  await page.goto('/?view=studio');
  await expect.poll(() => saved(room, old.id).cues.map((c) => c.id), { timeout: 15_000 }).toEqual(fresh.cues.map((c) => c.id));
  await page.reload();
  await expect(page.getByText('Nie znacie się już na żartach?').first()).toBeVisible();
  await expect(page.getByText('Stary szkic', { exact: false })).toHaveCount(0);
  expect(saved(room, old.id).cues).toHaveLength(fresh.cues.length);
});

test('files that did not reach the room are reported until closed and sent later', async ({ page, context }) => {
  test.slow();
  const room = new FakeRoom(makeProject());
  room.mediaDown = true;
  await room.connect(context, 'Ala');
  await openRoom(page);
  await nav(page, 'Projekty');
  await page.getByLabel('Pliki wideo').setInputFiles({
    name: 'Meet Rico.mp4',
    mimeType: 'video/mp4',
    buffer: readFileSync(new URL('./speech.mp4', import.meta.url)),
  });
  const problem = page.getByRole('alert').filter({ hasText: 'Nie wysłano „Rico” do pokoju. Brak połączenia z serwerem.' });
  await expect(problem).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(7000);
  await expect(problem).toBeVisible();
  await expect(page.getByText('Failed to fetch')).toHaveCount(0);
  await expect.poll(() => room.voices.size).toBe(1);
  expect(room.media.size).toBe(0);
  await problem.getByRole('button', { name: 'Zamknij komunikat' }).click();
  await expect(problem).toHaveCount(0);

  room.mediaDown = false;
  await page.reload();
  // The film of the open project and the voice sample from Casting.
  await expect.poll(() => [...room.media.keys()].map((id) => id.slice(0, 3)).sort(), { timeout: 20_000 }).toEqual(['ref', 'vid']);
});

test('a film too big for one request reaches the rest of the crew whole', async ({ browser }) => {
  test.slow();
  const small = readFileSync(new URL('./clip.mp4', import.meta.url));
  // An empty box at the end makes the file bigger and changes nothing in the film.
  const padding = Buffer.alloc(21 * 1024 * 1024);
  padding.writeUInt32BE(padding.length, 0);
  padding.write('free', 4);
  const film = Buffer.concat([small, padding]);
  const dir = mkdtempSync(join(tmpdir(), 'film-'));
  writeFileSync(join(dir, 'Nowy odcinek.mp4'), film);

  const room = new FakeRoom(makeProject());
  const [a, b] = [await browser.newContext(), await browser.newContext()];
  await room.connect(a, 'Ala');
  await room.connect(b, 'Bartek');
  const [pa, pb] = [await a.newPage(), await b.newPage()];
  await openRoom(pa);
  await nav(pa, 'Projekty');
  await pa.getByLabel('Pliki wideo').setInputFiles(join(dir, 'Nowy odcinek.mp4'));
  await expect.poll(() => [...room.media.keys()].filter((id) => /part-\d-of-2$/.test(id)).length, { timeout: 60_000 }).toBe(2);

  await openRoom(pb);
  await nav(pb, 'Projekty');
  await list(pb).getByText('Nowy odcinek').click();
  const size = () =>
    pb.evaluate(async () => {
      const src = document.querySelector('video')?.src;
      return src ? (await (await fetch(src)).blob()).size : 0;
    });
  await expect.poll(size, { timeout: 60_000 }).toBe(film.length);
  await a.close();
  await b.close();
});

test('projects can be renamed, copied and deleted from one list', async ({ page, context }) => {
  const room = new FakeRoom(makeProject());
  await room.connect(context, 'Ala');
  await openRoom(page);
  await nav(page, 'Projekty');
  const menu = async (title: string, item: string) => {
    await page.getByRole('button', { name: `Więcej: ${title}`, exact: true }).click();
    await page.getByRole('button', { name: item }).click();
  };
  await menu('Odcinek z pokoju', 'Zmień nazwę');
  await page.getByRole('textbox', { name: 'Nazwa projektu' }).fill('Nowa nazwa');
  await page.getByRole('button', { name: 'Zapisz', exact: true }).click();
  await expect.poll(() => saved(room).title).toBe('Nowa nazwa');
  await menu('Nowa nazwa', 'Duplikuj');
  await expect(list(page).getByRole('listitem')).toHaveCount(2);
  await menu('Nowa nazwa', 'Usuń');
  await page.getByRole('button', { name: 'Usuń projekt' }).click();
  await expect(list(page).getByRole('listitem')).toHaveCount(1);
  expect(room.projects.has('ep-room')).toBe(false);
  // The deleted project must not come back with a late save.
  await page.waitForTimeout(1500);
  expect(room.projects.has('ep-room')).toBe(false);
  expect((await storedProjects(page)).some((p) => p.id === 'ep-room')).toBe(false);
});

test('casting compares the crew with the original voice from a Meet clip', async ({ page, context }) => {
  test.slow();
  const file = (name: string) => readFileSync(new URL(`./${name}`, import.meta.url));
  const room = new FakeRoom(makeProject());
  // Samples sent before voices were measured: no voiceprint yet. "Zgodna" is the person from the clip.
  const { voiceprint: _, ...features } = extractVoiceFeatures(new Float32Array(16000), 16000);
  for (const [name, audio] of [['Zgodna', 'voice-same.mp3'], ['Inna', 'voice-other.mp3']]) {
    room.media.set(`audio-${name}`, file(audio));
    room.voices.set(name, {
      id: name, kind: 'collaborator', subject_name: name, audio_id: `audio-${name}`, mime_type: 'audio/mpeg', duration_sec: 7,
      features_json: features, waveform_json: [], uploaded_by: 'Ola', notes: '', created_at: '2026-12-01T10:00:00Z',
    });
  }
  await room.connect(context, 'Ala');
  await openRoom(page);
  await nav(page, 'Casting');
  await expect(page.getByText('Wgraj film „Meet” albo próbkę tej postaci').first()).toBeVisible();
  await expect(page.getByRole('button', { name: /^\d+%$/ })).toHaveCount(0);

  await nav(page, 'Projekty');
  await page.getByLabel('Pliki wideo').setInputFiles({ name: 'Meet Rico.mp4', mimeType: 'video/mp4', buffer: file('speech.mp4') });
  const rico = () => [...room.voices.values()].find((v) => v.character_key === 'rico');
  await expect.poll(rico, { timeout: 60_000 }).toBeTruthy();
  expect(rico()!.duration_sec as number).toBeGreaterThan(8);
  // 20 s clip: tone, the person, someone else for 4 s, the person again.
  expect(rico()!.duration_sec as number).toBeLessThan(17);

  await nav(page, 'Casting');
  const row = page.getByRole('row').filter({ hasText: 'Rico' });
  await expect(row.getByRole('button', { name: /^\d+%$/ })).toHaveCount(2, { timeout: 60_000 });
  const people = await page.getByRole('columnheader').allInnerTexts();
  const scores = await row.getByRole('button', { name: /^\d+%$/ }).allInnerTexts();
  const score = (name: string) => parseInt(scores[people.findIndex((p) => p.includes(name)) - 1]);
  expect(score('Zgodna')).toBeGreaterThan(75);
  expect(score('Zgodna')).toBeGreaterThan(score('Inna') + 15);
  await expect(page.getByRole('button', { name: /^\d+%$/ })).toHaveCount(2);
});

/** The helper program on the computer, with a real film from the disk. */
async function fakeHelper(context: BrowserContext, subtitles: unknown): Promise<{ on: boolean; deleted: boolean }> {
  const state = { on: false, deleted: false };
  const film = readFileSync('e2e/speech.mp4');
  await context.route('http://127.0.0.1:47811/**', async (route) => {
    if (!state.on) return route.abort('connectionrefused');
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    const method = route.request().method();
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (method === 'DELETE') state.deleted = true;
    if (route.request().url().endsWith('/video')) return route.fulfill({ body: film, contentType: 'video/mp4', headers });
    return route.fulfill({
      headers,
      json: { id: 'j1', stage: 'done', percent: 100, error: null, info: { title: 'Fajna animacja', author: 'Kanał', language: 'en' }, subtitles, files: { video: film.length } },
    });
  });
  return state;
}

const CAPTIONS = {
  language: 'en',
  automatic: false,
  json3: {
    events: [
      { tStartMs: 1000, dDurationMs: 2000, segs: [{ utf8: 'RICO: Hello there.' }] },
      { tStartMs: 4000, dDurationMs: 2000, segs: [{ utf8: 'IVY: Go away!' }] },
    ],
  },
};

test('a YouTube link becomes a project with translated lines', async ({ page, context }) => {
  const room = new FakeRoom(makeProject());
  await room.connect(context, 'Ala');
  const helper = await fakeHelper(context, CAPTIONS);
  await context.addInitScript(() => localStorage.setItem('haraka_gemini_api_key_v1', 'test-key'));
  await context.route(/generativelanguage\.googleapis\.com/, (route) =>
    route.fulfill({ json: { candidates: [{ content: { parts: [{ text: JSON.stringify({ translations: ['No cześć.', 'Idź stąd!'] }) }] } }] } })
  );
  await openRoom(page);
  await nav(page, 'Projekty');
  const link = page.getByRole('textbox', { name: 'Link do filmu na YouTube' });
  await link.fill('https://youtu.be/AbCdEfGhIjk?si=x');
  await page.getByRole('button', { name: 'Dodaj film', exact: true }).click();
  await expect(page.getByText('Uruchom pomocnika.')).toBeVisible();

  helper.on = true;
  await page.getByRole('button', { name: 'Dodaj film', exact: true }).click();
  const added = () => [...room.projects.values()].map((r) => r.project).find((p) => p.title === 'Fajna animacja');
  await expect.poll(() => added()?.cues.map((c) => [c.startSec, c.text, c.textAlt]), { timeout: 30_000 }).toEqual([
    [1, 'No cześć.', 'Hello there.'],
    [4, 'Idź stąd!', 'Go away!'],
  ]);
  expect(added()!.characters).toHaveLength(2);
  expect(added()!.video.youtubeId).toBe('AbCdEfGhIjk');
  await expect.poll(() => room.media.has(added()!.video.videoId!)).toBe(true);
  await expect.poll(() => helper.deleted).toBe(true);
});

test('films of the trailer and the Pilot join the projects that wait for them', async ({ page, context }) => {
  const room = new FakeRoom(makeProject());
  const trailer = createPawsTrailerProject();
  const pilot = createPawsPilotProject();
  for (const p of [trailer, pilot]) room.projects.set(p.id, { version: 1, project: p });
  await room.connect(context, 'Ala');
  // Every line is said 3 s later than the draft has it.
  const events = trailer.cues.map((c) => ({ tStartMs: (c.startSec + 3) * 1000, dDurationMs: c.durationSec * 1000, segs: [{ utf8: c.textAlt! }] }));
  (await fakeHelper(context, { language: 'en', automatic: false, json3: { events } })).on = true;
  await openRoom(page);
  await nav(page, 'Projekty');
  await page.getByRole('textbox', { name: 'Link do filmu na YouTube' }).fill('https://youtu.be/utFLIzgzaZo');
  await page.getByRole('button', { name: 'Dodaj film', exact: true }).click();
  await expect(page.getByText('kwestie są ustawione według niego', { exact: false })).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => saved(room, trailer.id).cues.length && saved(room, trailer.id).cues[0].startSec).toBeCloseTo(trailer.cues[0].startSec + 3, 1);
  expect(saved(room, trailer.id).cues.map((c) => c.text)).toEqual(trailer.cues.map((c) => c.text));

  await nav(page, 'Projekty');
  await page.getByLabel('Pliki wideo').setInputFiles(video('Paws of Purity - Pilot.mp4'));
  await expect.poll(() => saved(room, pilot.id).video.fileName, { timeout: 30_000 }).toBe('Paws of Purity - Pilot.mp4');
  expect(saved(room, pilot.id).cues).toHaveLength(404);
  expect(room.projects.size).toBe(3);
  await nav(page, 'Studio');
  await expect(page.locator('video').first()).toHaveJSProperty('videoWidth', 160, { timeout: 15_000 });
});

test('without a translator key the film is still added and the studio says what is missing', async ({ page, context }) => {
  await isolate(context);
  (await fakeHelper(context, CAPTIONS)).on = true;
  await workWithoutRoom(page);
  await nav(page, 'Projekty');
  await page.getByRole('textbox', { name: 'Link do filmu na YouTube' }).fill('https://www.youtube.com/watch?v=AbCdEfGhIjk');
  await page.getByRole('button', { name: 'Dodaj film', exact: true }).click();
  await expect(page.getByText('Film jest w studiu, zostało tłumaczenie.')).toBeVisible({ timeout: 30_000 });
});

test('the film runs in silence while recording and the take starts with the picture', async ({ page, context }) => {
  test.slow();
  const room = new FakeRoom(makeProject());
  await room.connect(context, 'Ala');
  await page.addInitScript(() => {
    const starts: number[] = [];
    Object.assign(window, { bufferStarts: starts });
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args: Parameters<typeof start>) {
      starts.push(performance.now());
      return start.apply(this, args);
    };
    // An actor who speaks for 0.8 s, 2.2 s after the microphone is on.
    navigator.mediaDevices.getUserMedia = async () => {
      const ctx = new AudioContext();
      await ctx.resume();
      const voice = new OscillatorNode(ctx, { type: 'sawtooth', frequency: 140 });
      const level = new GainNode(ctx, { gain: 0 });
      level.gain.setValueAtTime(0.4, ctx.currentTime + 2.2);
      level.gain.setValueAtTime(0, ctx.currentTime + 3);
      const out = ctx.createMediaStreamDestination();
      voice.connect(level).connect(out);
      voice.start();
      return out.stream;
    };
  });
  await openRoom(page);
  await nav(page, 'Projekty');
  await page.getByLabel('Pliki wideo').setInputFiles({
    name: 'Meet Rico.mp4',
    mimeType: 'video/mp4',
    buffer: readFileSync(new URL('./speech.mp4', import.meta.url)),
  });
  // One film opens its project by itself.
  await expect(page.getByRole('button', { name: /Meet Rico \(PL\) Zapisane na tym urządzeniu i w pokoju/ })).toBeVisible({ timeout: 25_000 });
  const film = page.locator('video[data-picture]');
  const state = () => film.evaluate((v: HTMLVideoElement) => ({ at: v.currentTime, paused: v.paused, muted: v.muted }));
  const starts = () => page.evaluate(() => (window as unknown as { bufferStarts: number[] }).bufferStarts.length);
  const rico = () => [...room.projects.values()].find((r) => r.project.episodeCode === 'MEET-RICO')!.project;
  const line = rico().cues.find((c) => c.text.includes('DOBRA'))!;

  let oldTake = '';
  for (const [view, record] of [['Kabina', /^Nagraj/], ['Studio', 'Nagraj dubel']] as const) {
    await nav(page, view);
    await expect(film).toHaveCount(1);
    if (view === 'Kabina') {
      await page.getByText(line.text).first().click();
      await expect.poll(async () => Math.abs((await state()).at - line.startSec), { timeout: 15_000 }).toBeLessThan(0.3);
    } else {
      // The booth leaves the film where the actor stopped, so Studio does not jump back to 0.
      await expect.poll(async () => (await state()).at, { timeout: 15_000 }).toBeGreaterThan(line.startSec - 0.4);
    }
    const before = await starts();
    await page.getByRole('button', { name: record }).first().click();
    const stop = page.getByRole('button', { name: /^(Zatrzymaj|Stop)/ }).first();
    await expect(stop).toBeVisible({ timeout: 15_000 });
    const first = await state();
    await page.waitForTimeout(1500);
    const later = await state();
    expect([first.paused, later.paused, later.muted]).toEqual([false, false, true]);
    expect(first.at).toBeGreaterThan(line.startSec - 0.7);
    expect(later.at - first.at).toBeGreaterThan(0.9);
    await stop.click();
    expect(await starts()).toBe(before);
    await expect.poll(async () => (await state()).paused).toBe(true);
    const takes = () => rico().cues.find((c) => c.id === line.id)!.takes;
    // The new take replaces the one from the booth.
    await expect.poll(() => takes().length === 1 && takes()[0].id !== oldTake, { timeout: 20_000 }).toBe(true);
    oldTake = takes()[0].id;
    // The silence before and after the voice is cut. The voice itself is not sped up or slowed down.
    const { trimStart = 0, trimEnd = 0 } = takes()[0];
    expect(trimStart).toBeGreaterThan(1.9);
    expect(trimStart).toBeLessThan(2.5);
    expect(trimEnd - trimStart).toBeGreaterThan(0.65);
    expect(trimEnd - trimStart).toBeLessThan(1.05);
    if (view === 'Kabina') {
      // The actor hears the take together with a silent picture.
      await page.getByText(line.text).first().click();
      await page.getByRole('button', { name: 'Odsłuchaj dubel' }).click();
      await expect.poll(async () => { const s = await state(); return !s.paused && s.muted && s.at >= line.startSec; }, { intervals: [50] }).toBe(true);
      expect(await starts()).toBe(before + 1);
      await expect.poll(async () => (await state()).paused).toBe(true);
    }
  }
});

test('the film stays on the same line when you leave the booth', async ({ page, context }) => {
  const room = new FakeRoom(makeProject());
  await room.connect(context, 'Ala');
  await openRoom(page);
  await nav(page, 'Projekty');
  await page.getByLabel('Pliki wideo').setInputFiles({
    name: 'Meet Rico.mp4',
    mimeType: 'video/mp4',
    buffer: readFileSync(new URL('./speech.mp4', import.meta.url)),
  });
  const film = page.locator('video[data-picture]');
  await expect(film).toHaveJSProperty('videoWidth', 160, { timeout: 25_000 });
  const rico = () => [...room.projects.values()].find((r) => r.project.episodeCode === 'MEET-RICO')!.project;
  await expect.poll(() => rico()?.cues.length ?? 0).toBeGreaterThan(5);
  const line = rico().cues.find((c) => c.text.includes('DOBRA'))!;
  await nav(page, 'Kabina');
  await page.getByText(line.text).first().click();
  await nav(page, 'Studio');
  await expect.poll(async () => film.evaluate((v: HTMLVideoElement) => v.currentTime), { timeout: 15_000 }).toBeCloseTo(line.startSec, 0);
});

test('studio can listen to the dub or to the original film', async ({ page, context }) => {
  const room = new FakeRoom(makeProject());
  await room.connect(context, 'Ala');
  await openRoom(page);
  await nav(page, 'Projekty');
  await page.getByLabel('Pliki wideo').setInputFiles({ name: 'Scena.mp4', mimeType: 'video/mp4', buffer: readFileSync(new URL('./speech.mp4', import.meta.url)) });
  await nav(page, 'Studio');
  const film = page.locator('video[data-picture]');
  await expect(film).toHaveJSProperty('videoWidth', 160, { timeout: 15_000 });
  const scene = () => [...room.projects.values()].find((r) => r.project.video.fileName === 'Scena.mp4')?.project;
  await expect.poll(() => Boolean(scene()?.originalAudio.audioId), { timeout: 20_000 }).toBe(true);
  await expect(film).toHaveJSProperty('muted', true);
  await page.getByRole('button', { name: 'Odsłuch: oryginał' }).click();
  await expect(film).toHaveJSProperty('muted', false);
  await expect(page.getByText('Odsłuch oryginału').first()).toBeVisible();
  expect(scene()?.originalAudio.muted).toBe(false);
  await page.getByRole('button', { name: 'Odsłuch: dubbing' }).click();
  await expect(film).toHaveJSProperty('muted', true);
  await page.keyboard.press('o');
  await expect(film).toHaveJSProperty('muted', false);
});

test('watching goes on when somebody adds a take: the original stays muted and the film is not reloaded', async ({ page, context }) => {
  test.slow();
  const room = new FakeRoom(makeProject());
  await room.connect(context, 'Ala');
  // Like an iPhone: no film data before play().
  await page.addInitScript(() => {
    const played = new WeakSet<HTMLMediaElement>();
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      played.add(this);
      return play.call(this);
    };
    const ready = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'readyState')!;
    Object.defineProperty(HTMLMediaElement.prototype, 'readyState', {
      get() {
        return this.isConnected && !played.has(this) ? Math.min(1, ready.get!.call(this)) : ready.get!.call(this);
      },
    });
  });
  await openRoom(page);
  await nav(page, 'Projekty');
  const speech = readFileSync(new URL('./speech.mp4', import.meta.url));
  await page.getByLabel('Pliki wideo').setInputFiles({ name: 'Meet Rico.mp4', mimeType: 'video/mp4', buffer: speech });
  await expect(page.getByRole('button', { name: /Meet Rico \(PL\) Zapisane na tym urządzeniu i w pokoju/ })).toBeVisible({ timeout: 25_000 });
  await nav(page, 'Studio');
  const film = page.locator('video[data-picture]');
  await expect(film).toHaveCount(1);
  const src = await film.getAttribute('src');
  await page.keyboard.press('Space');
  await expect.poll(() => film.evaluate((v: HTMLVideoElement) => !v.paused && v.currentTime > 0.2), { timeout: 15_000 }).toBe(true);

  // Meanwhile Bartek records a line; his copy has the original switched on.
  const [id, row] = [...room.projects].find(([, r]) => r.project.episodeCode === 'MEET-RICO')!;
  const at = Date.now() + 5000;
  const take = { id: 'take-bartek', label: 'Dubel', audioId: 'take-aud-bartek', durationSec: 1, waveform: [], createdAt: at, source: 'mic' as const };
  const theirs = structuredClone(row.project);
  theirs.updatedAt = at;
  theirs.cues[0] = { ...theirs.cues[0], takes: [take], activeTakeId: take.id, updatedAt: at };
  room.projects.set(id, { version: row.version + 1, project: theirs });
  room.media.set(take.audioId, speech);

  await page.getByTitle('Wycisz oryginalne audio wideo').click();
  // Both edits meet in the room.
  await expect.poll(() => { const p = saved(room, id); return [p.cues[0].takes.length, p.originalAudio.muted]; }, { timeout: 20_000 }).toEqual([1, true]);
  await expect(page.getByTitle('Włącz oryginalne audio wideo')).toBeVisible();
  // The file of the take comes by itself, and the film stays in the player.
  const hasFile = () =>
    page.evaluate(
      (key) =>
        new Promise<boolean>((resolve) => {
          const open = indexedDB.open('dubbing-studio-db-v1');
          open.onsuccess = () => {
            const get = open.result.transaction('media_blobs').objectStore('media_blobs').get(key);
            get.onsuccess = () => { open.result.close(); resolve(Boolean(get.result)); };
          };
        }),
      take.audioId
    );
  await expect.poll(hasFile, { timeout: 20_000 }).toBe(true);
  expect(await film.getAttribute('src')).toBe(src);
});

/** Loudness of a part of a 16-bit stereo WAV. */
function rms(wav: Buffer, from: number, to: number): number {
  const rate = wav.readUInt32LE(24);
  let sum = 0;
  let count = 0;
  for (let at = 44 + Math.floor(from * rate) * 4; at < 44 + Math.floor(to * rate) * 4; at += 4, count += 1) sum += wav.readInt16LE(at) ** 2;
  return Math.sqrt(sum / count);
}

test('the voice disappears from a film and its effects stay', async ({ page, context }) => {
  test.setTimeout(240_000);
  const room = new FakeRoom(makeProject());
  await room.connect(context, 'Ala');
  await openRoom(page);
  await nav(page, 'Projekty');
  await page.getByLabel('Pliki wideo').setInputFiles({ name: 'Scena.mp4', mimeType: 'video/mp4', buffer: readFileSync(process.env.SCENE ?? 'e2e/scene.mp4') });
  await expect(page.locator('video[data-picture]')).toBeVisible({ timeout: 25_000 });
  await page.getByRole('button', { name: 'Mikser' }).first().click();
  await page.getByRole('button', { name: /^Oddziel głosy od efektów/ }).click();
  await expect(page.getByText(/^Oddzielam głosy od efektów/)).toBeVisible();
  await expect(page.getByText('Zamieniaj oryginalny głos na dubbing, zostaw efekty i muzykę')).toBeVisible({ timeout: 200_000 });

  // The whole crew gets it.
  const background = () => [...room.media].find(([id]) => id.startsWith('bg-vid-'))?.[1];
  await expect.poll(() => background()?.length ?? 0, { timeout: 20_000 }).toBeGreaterThan(1_000_000);
  if (process.env.SCENE) return writeFileSync('/tmp/w/bg.wav', background()!);
  // In the film a voice speaks for 4 s, then somebody knocks for 4 s, both equally loud.
  const wav = background()!;
  expect(20 * Math.log10(rms(wav, 4.2, 7.5) / rms(wav, 0.2, 3.8))).toBeGreaterThan(12);
});

/** Every packet of the picture, exactly as it lies in the file. */
async function pictureOf(file: Buffer): Promise<string[]> {
  const input = new Input({ source: new BufferSource(new Uint8Array(file)), formats: ALL_FORMATS });
  const track = (await input.getPrimaryVideoTrack())!;
  const packets: string[] = [];
  for await (const p of new EncodedPacketSink(track).packets()) {
    packets.push(`${p.type} ${p.timestamp.toFixed(3)} ${createHash('sha1').update(p.data).digest('hex')}`);
  }
  return [`${await track.getCodec()} ${await track.getDisplayWidth()}x${await track.getDisplayHeight()}`, ...packets];
}

test('the finished film has the picture of the uploaded file and only the sound is new', async ({ page, context }) => {
  test.slow();
  const room = new FakeRoom(makeProject());
  await room.connect(context, 'Ala');
  await openRoom(page);
  await nav(page, 'Projekty');
  const film = readFileSync(new URL('./scene.mp4', import.meta.url));
  await page.getByLabel('Pliki wideo').setInputFiles({ name: 'Meet Rico.mp4', mimeType: 'video/mp4', buffer: film });
  await expect(page.getByRole('button', { name: /Meet Rico \(PL\) Zapisane na tym urządzeniu i w pokoju/ })).toBeVisible({ timeout: 25_000 });

  // Someone dubs seconds 1-2 with silence, and the film without voices is silent too.
  const silence = (sec: number) => {
    const wav = Buffer.alloc(44 + sec * 8000 * 2);
    wav.write('RIFF', 0);
    wav.writeUInt32LE(wav.length - 8, 4);
    wav.write('WAVEfmt ', 8);
    wav.writeUInt32LE(16, 16);
    wav.writeUInt16LE(1, 20);
    wav.writeUInt16LE(1, 22);
    wav.writeUInt32LE(8000, 24);
    wav.writeUInt32LE(16000, 28);
    wav.writeUInt16LE(2, 32);
    wav.writeUInt16LE(16, 34);
    wav.write('data', 36);
    wav.writeUInt32LE(wav.length - 44, 40);
    return wav;
  };
  const [id, row] = [...room.projects].find(([, r]) => r.project.episodeCode === 'MEET-RICO')!;
  const at = Date.now() + 5000;
  const take = { id: 'take-bartek', label: 'Dubel', audioId: 'take-aud-bartek', durationSec: 1, waveform: [], createdAt: at, source: 'mic' as const };
  const theirs = structuredClone(row.project);
  theirs.updatedAt = at;
  theirs.cues[0] = { ...theirs.cues[0], startSec: 1, durationSec: 1, takes: [take], activeTakeId: take.id, updatedAt: at };
  room.media.set(take.audioId, silence(1));
  room.media.set(`bg-${theirs.originalAudio.audioId}`, silence(8));
  room.projects.set(id, { version: row.version + 1, project: theirs });

  // Whatever Ala mutes for herself, the finished film has the whole sound.
  await nav(page, 'Studio');
  await page.getByTitle('Wycisz oryginalne audio wideo').click();
  await expect.poll(() => [saved(room, id).cues[0].takes.length, saved(room, id).originalAudio.muted], { timeout: 20_000 }).toEqual([1, true]);
  await page.getByRole('button', { name: /^Eksport/ }).first().click();
  await expect(page.getByText(`Bez dubbingu: ${theirs.cues.length - 1} z ${theirs.cues.length} kwestii`)).toBeVisible({ timeout: 30_000 });
  const download = page.waitForEvent('download', { timeout: 60_000 });
  await page.getByRole('button', { name: 'Pobierz zdubbingowany film' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.mp4$/);
  const result = readFileSync(await file.path());
  expect(await pictureOf(result)).toEqual(await pictureOf(film));

  const level = await page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const sound = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(bytes.buffer);
    const loud = (from: number, to: number) => {
      const part = sound.getChannelData(0).slice(from * 48000, to * 48000);
      return Math.sqrt(part.reduce((sum, v) => sum + v * v, 0) / part.length);
    };
    return { length: sound.duration, dubbed: loud(1.1, 1.9), rest: loud(2.5, 3.8), knocking: loud(4.2, 7.5) };
  }, result.toString('base64'));
  expect(Math.abs(level.length - 8)).toBeLessThan(0.3);
  expect(level.dubbed).toBeLessThan(level.rest / 30);
  expect(level.knocking).toBeGreaterThan(level.rest / 10);
});
