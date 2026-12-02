const BITRATES = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const RATES = [44100, 48000, 32000];

/** Duration in seconds of an MPEG-1 Layer III stream (skips a leading ID3v2 tag). */
export function mp3Duration(buf: Uint8Array): number {
  let i = 0;
  if (buf.length >= 10 && buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) {
    i = 10 + ((buf[6] & 0x7f) << 21 | (buf[7] & 0x7f) << 14 | (buf[8] & 0x7f) << 7 | (buf[9] & 0x7f));
  }
  let frames = 0;
  let rate = 0;
  while (i + 4 <= buf.length) {
    const b1 = buf[i + 1], b2 = buf[i + 2];
    const br = BITRATES[b2 >> 4];
    const sr = RATES[(b2 >> 2) & 3];
    // sync, MPEG-1 (0x18), Layer III (0x02)
    if (buf[i] === 0xff && (b1 & 0xfe) === 0xfa && (b1 & 0x18) === 0x18 && br && sr) {
      rate = sr;
      frames++;
      i += Math.floor((144 * br * 1000) / sr) + ((b2 >> 1) & 1);
    } else {
      i++;
    }
  }
  return rate ? (frames * 1152) / rate : 0;
}
