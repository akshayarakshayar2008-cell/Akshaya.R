const zlib = require('node:zlib');

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16)
  ];
}

function generateStudentAvatarPngDataUrl({
  bgHex,
  shirtHex,
  hairHex,
  skinHex,
  accentHex = '#f472b6',
  isGirl = true,
  hasGlasses = false,
  hasRibbon = false
}) {
  const size = 128;
  const raw = Buffer.alloc(size * (size * 4 + 1));
  const bg = hexToRgb(bgHex);
  const shirt = hexToRgb(shirtHex);
  const hair = hexToRgb(hairHex);
  const skin = hexToRgb(skinHex);
  const accent = hexToRgb(accentHex);
  const eye = [30, 27, 75];
  const collar = [255, 255, 255];

  const cx = size / 2;

  for (let y = 0; y < size; y += 1) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0;

    for (let x = 0; x < size; x += 1) {
      const px = rowStart + 1 + x * 4;
      let r = bg[0];
      let g = bg[1];
      let b = bg[2];

      const dx = x - cx;
      const dyHead = y - 50;
      const distHead = Math.hypot(dx, dyHead);
      const distTorso = Math.hypot(dx * 0.82, (y - 122) * 1.08);

      // Subtle decorative ring in background
      const distCenter = Math.hypot(dx, y - cx);
      if (distCenter >= 56 && distCenter <= 60) {
        r = Math.round(bg[0] * 0.9 + accent[0] * 0.1);
        g = Math.round(bg[1] * 0.9 + accent[1] * 0.1);
        b = Math.round(bg[2] * 0.9 + accent[2] * 0.1);
      }

      // Shoulders / uniform
      if (distTorso <= 45) {
        r = shirt[0];
        g = shirt[1];
        b = shirt[2];
        // White collar V
        if (y >= 84 && y <= 104 && Math.abs(dx) <= (108 - y) * 0.55) {
          r = collar[0];
          g = collar[1];
          b = collar[2];
        }
      }

      // Long hair back for girl
      if (isGirl && Math.abs(dx) <= 31 && y >= 36 && y <= 92) {
        r = hair[0];
        g = hair[1];
        b = hair[2];
      }

      // Neck
      if (Math.abs(dx) <= 9 && y >= 70 && y <= 88) {
        r = skin[0];
        g = skin[1];
        b = skin[2];
      }

      // Face
      if (distHead <= 25) {
        r = skin[0];
        g = skin[1];
        b = skin[2];
      }

      // Rosy cheeks
      if (
        Math.hypot(x - (cx - 13), y - 58) <= 4.2 ||
        Math.hypot(x - (cx + 13), y - 58) <= 4.2
      ) {
        r = Math.min(255, Math.round(skin[0] * 0.78 + 244 * 0.22));
        g = Math.round(skin[1] * 0.78 + 114 * 0.22);
        b = Math.round(skin[2] * 0.78 + 182 * 0.22);
      }

      // Top hair cap & side bangs
      if (distHead <= 27 && y <= 43) {
        r = hair[0];
        g = hair[1];
        b = hair[2];
      }
      if (isGirl && distHead <= 28 && y <= 54 && Math.abs(dx) >= 17) {
        r = hair[0];
        g = hair[1];
        b = hair[2];
      }

      // Optional hair ribbon / bow
      if (hasRibbon && isGirl) {
        if (
          Math.hypot(x - (cx - 18), y - 28) <= 5 ||
          Math.hypot(x - (cx + 18), y - 28) <= 5
        ) {
          r = accent[0];
          g = accent[1];
          b = accent[2];
        }
      }

      // Eyes
      if (
        Math.hypot(x - (cx - 9), y - 51) <= 2.7 ||
        Math.hypot(x - (cx + 9), y - 51) <= 2.7
      ) {
        r = eye[0];
        g = eye[1];
        b = eye[2];
      }

      // Optional glasses
      if (hasGlasses) {
        const leftRim = Math.hypot(x - (cx - 9), y - 51);
        const rightRim = Math.hypot(x - (cx + 9), y - 51);
        if ((leftRim >= 5.5 && leftRim <= 7.2) || (rightRim >= 5.5 && rightRim <= 7.2)) {
          r = 59;
          g = 7;
          b = 100;
        }
        if (y >= 50 && y <= 52 && Math.abs(dx) <= 3) {
          r = 59;
          g = 7;
          b = 100;
        }
      }

      // Smile
      const smileDist = Math.hypot(dx, y - 59);
      if (smileDist >= 6.5 && smileDist <= 9.2 && y >= 61 && y <= 69 && Math.abs(dx) <= 8) {
        r = 190;
        g = 24;
        b = 93;
      }

      raw[px] = r;
      raw[px + 1] = g;
      raw[px + 2] = b;
      raw[px + 3] = 255;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw);
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0))
  ]);

  return `data:image/png;base64,${png.toString('base64')}`;
}

module.exports = { generateStudentAvatarPngDataUrl };
