import test from 'node:test';
import assert from 'node:assert/strict';
import { findForTarget, formatSize } from './core.js';

const fake = async (scale, quality) => ({ size: Math.round(scale * scale * quality * 1000) });

test('keeps full scale and takes the highest quality that fits', async () => {
  const out = await findForTarget(fake, 60000);
  assert.deepEqual([out.scale, out.quality, out.fits], [1, 60, true]);
});

test('scales down when the lowest quality is still too big', async () => {
  const out = await findForTarget(fake, 30000);
  assert.ok(out.fits && out.scale < 1 && out.result.size <= 30000);
});

test('reports an unreachable target', async () => {
  const out = await findForTarget(fake, 1);
  assert.equal(out.fits, false);
});

test('formats sizes', () => {
  assert.equal(formatSize(204800), '200.0 KB');
});
