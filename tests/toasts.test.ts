import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readableError } from '../src/lib/networkError.ts';
import { addToast, type ToastItem } from '../src/lib/toastQueue.ts';

test('browser network errors are said in Polish', () => {
  assert.equal(readableError('Failed to fetch'), 'Brak połączenia z serwerem');
  assert.equal(readableError('TypeError: Failed to fetch (abc.supabase.co)'), 'Brak połączenia z serwerem');
  assert.equal(readableError('Load failed'), 'Brak połączenia z serwerem');
  assert.equal(readableError('Nie wczytano: TypeError: Failed to fetch.'), 'Nie wczytano: brak połączenia z serwerem.');
  assert.equal(readableError('Plik jest pusty.'), 'Plik jest pusty.');
});

test('newer messages never push a warning out, and repeats do not pile up', () => {
  let list: ToastItem[] = addToast([], 'w', 'Failed to fetch', 'warn');
  for (let i = 0; i < 6; i += 1) list = addToast(list, `i${i}`, `Info ${i}`, 'info');
  assert.deepEqual(list.map((t) => t.id), ['w', 'i3', 'i4', 'i5']);
  list = addToast(list, 'w2', 'Failed to fetch', 'warn');
  assert.deepEqual(list.filter((t) => t.tone === 'warn').map((t) => t.id), ['w2']);
});
