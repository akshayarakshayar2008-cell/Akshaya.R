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

function generateStudentAvatarPngDataUrl({ bgHex, shirtHex, hairHex, skinHex, isGirl }) {
  const size = 96;
  const raw = Buffer.alloc(size * (size * 4 + 1));
  const bg = hexToRgb(bgHex);
  const shirt = hexToRgb(shirtHex);
  const hair = hexToRgb(hairHex);
  const skin = hexToRgb(skinHex);
  const eye = [30, 27, 75];

  const cx = size / 2;

  for (let y = 0; y < size; y += 1) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0; // filter type 0

    for (let x = 0; x < size; x += 1) {
      const px = rowStart + 1 + x * 4;
      let r = bg[0];
      let g = bg[1];
      let b = bg[2];

      const dx = x - cx;
      const dyHead = y - 38;
      const distHead = Math.hypot(dx, dyHead);
      const distTorso = Math.hypot(dx * 0.85, (y - 92) * 1.1);

      // Shoulders / uniform
      if (distTorso <= 34) {
        r = shirt[0];
        g = shirt[1];
        b = shirt[2];
      }

      // Long hair back for girl
      if (isGirl && Math.abs(dx) <= 23 && y >= 28 && y <= 68) {
        r = hair[0];
        g = hair[1];
        b = hair[2];
      }

      // Neck
      if (Math.abs(dx) <= 7 && y >= 52 && y <= 66) {
        r = skin[0];
        g = skin[1];
        b = skin[2];
      }

      // Face
      if (distHead <= 19) {
        r = skin[0];
        g = skin[1];
        b = skin[2];
      }

      // Top hair cap
      if (distHead <= 20.5 && y <= 33) {
        r = hair[0];
        g = hair[1];
        b = hair[2];
      }
      if (isGirl && distHead <= 21 && y <= 40 && Math.abs(dx) >= 13) {
        r = hair[0];
        g = hair[1];
        b = hair[2];
      }

      // Eyes
      if ((Math.hypot(x - (cx - 7), y - 39) <= 2.1 || Math.hypot(x - (cx + 7), y - 39) <= 2.1)) {
        r = eye[0];
        g = eye[1];
        b = eye[2];
      }

      // Smile
      const smileDist = Math.hypot(dx, y - 45);
      if (smileDist >= 5 && smileDist <= 7.2 && y >= 46 && y <= 52 && Math.abs(dx) <= 6) {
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
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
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
