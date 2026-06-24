// image-optim.mjs
//
// shared webp (re)encoder used by both prepare-collection.mjs (compress card art
// as it's downloaded) and optimize-images.mjs (the one-time / re-runnable bulk
// pass over everything already in public/). keeping the encode settings in one
// place means the download pipeline and the bulk pass never drift apart.

import sharp from "sharp";

// default visual-quality target. 82 is the sweet spot for graded card / comic
// scans: no visible holo banding, but a big drop from the near-lossless source
// webp that collectr's cdn (and some comic scans) ship.
export const DEFAULT_QUALITY = 82;

// re-encode an image buffer to webp and return a Buffer. `effort: 5` trades a
// little cpu for noticeably smaller files than sharp's default (4). metadata is
// dropped - these are catalog scans, there's no exif worth keeping.
export async function toWebp(buf, { quality = DEFAULT_QUALITY, effort = 5 } = {}) {
  return sharp(buf).webp({ quality, effort }).toBuffer();
}

// re-encode, but only adopt the result when it's at least `minGainRatio` smaller
// than the source. the default (20%) sits deliberately above webp's re-encode
// "noise floor": re-encoding an already-q82 file at q82 still shaves ~10-13%
// (the codec isn't a fixed point), so a lower threshold would let repeat runs
// nibble the same files forever, piling on generations of lossy artifacts. at
// 20% a second pass is a true no-op while the big first-pass wins (40-95% on the
// near-lossless source scans) still sail through. returns { buf, changed,
// before, after } where `before`/`after` are byte counts (equal when unchanged).
export async function shrinkWebp(
  buf,
  { quality = DEFAULT_QUALITY, effort = 5, minGainRatio = 0.2 } = {},
) {
  let out;
  try {
    out = await toWebp(buf, { quality, effort });
  } catch {
    // not a decodable image (or an unsupported codec) - leave the bytes as-is.
    return { buf, changed: false, before: buf.length, after: buf.length };
  }
  const before = buf.length;
  const changed = out.length <= before * (1 - minGainRatio);
  return {
    buf: changed ? out : buf,
    changed,
    before,
    after: changed ? out.length : before,
  };
}
