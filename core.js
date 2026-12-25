// Pure logic, no DOM, so it can be tested with Node.
export const SCALES = [1, 0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.33, 0.25, 0.18, 0.12];
export const MIN_Q = 40;
export const MAX_Q = 92;

export function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

// Find the largest scale, then the highest quality, that fits within `target` bytes.
// `encode(scale, quality)` resolves to an object with a `size` property.
export async function findForTarget(encode, target, scales = SCALES) {
  let smallest = null;
  for (const scale of scales) {
    const floor = await encode(scale, MIN_Q);
    if (!smallest || floor.size < smallest.result.size) {
      smallest = { scale, quality: MIN_Q, result: floor };
    }
    if (floor.size > target) continue;
    let best = { scale, quality: MIN_Q, result: floor };
    let lo = MIN_Q + 1;
    let hi = MAX_Q;
    while (lo <= hi) {
      const quality = (lo + hi) >> 1;
      const result = await encode(scale, quality);
      if (result.size <= target) {
        best = { scale, quality, result };
        lo = quality + 1;
      } else hi = quality - 1;
    }
    return { ...best, fits: true };
  }
  return { ...smallest, fits: false };
}
