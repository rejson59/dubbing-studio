import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createBlankProject } from '../src/lib/demoProject.ts';
import { isWrongCopy, joinParts, localOnlyFilmNotice, partsForUpload, partsInRoom } from '../src/lib/roomFiles.ts';
import { selectUnshared } from '../src/lib/sharedProjects.ts';

describe('files and projects of the whole crew', () => {
  it('sends a big film in parts that give the same film back', async () => {
    const film = new Blob([Uint8Array.from({ length: 25 }, (_, i) => i)], { type: 'video/mp4' });
    const parts = partsForUpload('vid-1', film, 10);
    assert.deepEqual(parts.map((p) => p.blob.size), [10, 10, 5]);
    const ids = parts.map((p) => p.id);
    assert.deepEqual(partsInRoom('vid-1', [...ids].reverse()), ids);
    const back = new Blob(partsInRoom('vid-1', ids)!.map((id) => parts.find((p) => p.id === id)!.blob));
    assert.deepEqual(await back.bytes(), await film.bytes());
    assert.deepEqual(partsForUpload('vid-1', film, 25).map((p) => p.id), ['vid-1']);
  });

  it('lists a film as one item and only when all its parts arrived', () => {
    const items = [
      { id: 'a.part-1-of-2', size_bytes: 10 },
      { id: 'take-1', size_bytes: 3 },
      { id: 'a.part-2-of-2', size_bytes: 5 },
      { id: 'b.part-1-of-2', size_bytes: 10 },
    ];
    assert.deepEqual(joinParts(items), [{ id: 'a', size_bytes: 15 }, { id: 'take-1', size_bytes: 3 }]);
    assert.equal(partsInRoom('b', items.map((i) => i.id)), null);
  });

  it('finds copies that hold another file, but keeps a full film next to its light copy', () => {
    const room = [
      { id: 'ref_mylo', kind: 'ref_sample', size_bytes: 100 },
      { id: 'ref_sox', kind: 'ref_sample', size_bytes: 120 },
      { id: 'vid-1', kind: 'original', size_bytes: 5000 },
      { id: 'vid-2', kind: 'original', size_bytes: 7000 },
    ];
    assert.equal(isWrongCopy(100, 'ref_mylo', room), false);
    assert.equal(isWrongCopy(100, 'ref_sox', room), true);
    assert.equal(isWrongCopy(120, 'only-here', room), false);
    assert.deepEqual([5000, 7000, 90, 90_000].map((size) => isWrongCopy(size, 'vid-1', room)), [false, true, true, false]);
  });

  it('tells the crew when a 4K film stays on this computer', () => {
    const known = localOnlyFilmNotice('Paws of Purity - Pilot_2160p.mp4', 'Pilot');
    assert.equal(known.tone, 'info');
    assert.match(known.text, /Pilot/);
    assert.match(known.text, /YouTube/);
    const unknown = localOnlyFilmNotice('huge.mp4');
    assert.equal(unknown.tone, 'warn');
    assert.match(unknown.text, /lżejszą kopię/);
  });

  it('picks projects the crew has never had, but not deleted or empty ones', () => {
    const make = (id: string, createdAt = Date.UTC(2026, 11, 30)) => ({ ...createBlankProject(id), id, createdAt, seriesId: 'x' });
    const empty = { ...make('empty'), seriesId: undefined };
    const picked = selectUnshared([make('new'), make('in-room'), make('deleted'), make('old', 1), empty], ['in-room'], new Set(['deleted']));
    assert.deepEqual(picked.map((p) => p.id), ['new']);
  });
});
