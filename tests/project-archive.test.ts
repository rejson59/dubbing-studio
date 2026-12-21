import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { buildZip, crc32, parseZip } from '../src/lib/projectArchive.ts';

describe('projectArchive ZIP helpers', () => {
  it('computes standard IEEE CRC-32 checksum', () => {
    const sample = new TextEncoder().encode('123456789');
    assert.equal(crc32(sample), 0xcbf43926);
  });

  it('round-trips JSON, binary audio payloads, and UTF-8 filenames losslessly', () => {
    const json = new TextEncoder().encode(JSON.stringify({ title: 'Zażółć gęślą jaźń' }));
    const audio = new Uint8Array(256);
    for (let i = 0; i < audio.length; i += 1) audio[i] = (i * 37) & 0xff;

    const zip = buildZip([
      { name: 'manifest.json', data: json },
      { name: 'media/dubel-łódź.wav', data: audio },
      { name: 'empty.bin', data: new Uint8Array(0) },
    ]);

    const parsed = parseZip(zip);
    assert.equal(parsed.length, 3);
    assert.equal(parsed[0].name, 'manifest.json');
    assert.deepEqual(parsed[0].data, json);
    assert.equal(parsed[1].name, 'media/dubel-łódź.wav');
    assert.deepEqual(parsed[1].data, audio);
    assert.equal(parsed[2].name, 'empty.bin');
    assert.equal(parsed[2].data.length, 0);
  });

  it('rejects corrupted CRC-32 and truncated archives', () => {
    const zip = buildZip([{ name: 'a.txt', data: new TextEncoder().encode('hello') }]);
    const corrupted = zip.slice();
    // Flip a byte inside the stored payload (immediately after 30-byte header + 5-byte name)
    corrupted[35] ^= 0xff;
    assert.throws(() => parseZip(corrupted), /CRC-32/);
    assert.throws(() => parseZip(zip.subarray(0, 12)), /krótki|uszkodzony/);
  });
});
