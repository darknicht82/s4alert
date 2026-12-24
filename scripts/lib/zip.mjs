import { readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function dosDateTime(input) {
  const d = input instanceof Date && !Number.isNaN(input.getTime()) ? input : new Date();
  const year = Math.max(1980, d.getFullYear());
  return {
    time: ((d.getHours() & 31) << 11) | ((d.getMinutes() & 63) << 5) | ((d.getSeconds() >> 1) & 31),
    date: (((year - 1980) & 127) << 9) | (((d.getMonth() + 1) & 15) << 5) | (d.getDate() & 31),
  };
}

function localHeader({ name, method, time, date, crc, compressedSize, uncompressedSize }) {
  const buf = Buffer.alloc(30);
  buf.writeUInt32LE(0x04034b50, 0);
  buf.writeUInt16LE(20, 4);
  buf.writeUInt16LE(0x0800, 6);
  buf.writeUInt16LE(method, 8);
  buf.writeUInt16LE(time, 10);
  buf.writeUInt16LE(date, 12);
  buf.writeUInt32LE(crc, 14);
  buf.writeUInt32LE(compressedSize, 18);
  buf.writeUInt32LE(uncompressedSize, 22);
  buf.writeUInt16LE(name.length, 26);
  buf.writeUInt16LE(0, 28);
  return Buffer.concat([buf, name]);
}

function centralHeader({ name, method, time, date, crc, compressedSize, uncompressedSize, offset }) {
  const buf = Buffer.alloc(46);
  buf.writeUInt32LE(0x02014b50, 0);
  buf.writeUInt16LE(20, 4);
  buf.writeUInt16LE(20, 6);
  buf.writeUInt16LE(0x0800, 8);
  buf.writeUInt16LE(method, 10);
  buf.writeUInt16LE(time, 12);
  buf.writeUInt16LE(date, 14);
  buf.writeUInt32LE(crc, 16);
  buf.writeUInt32LE(compressedSize, 20);
  buf.writeUInt32LE(uncompressedSize, 24);
  buf.writeUInt16LE(name.length, 28);
  buf.writeUInt16LE(0, 30);
  buf.writeUInt16LE(0, 32);
  buf.writeUInt16LE(0, 34);
  buf.writeUInt16LE(0, 36);
  buf.writeUInt32LE(0, 38);
  buf.writeUInt32LE(offset, 42);
  return Buffer.concat([buf, name]);
}

async function collectFiles(dir) {
  const out = [];
  const entries = await readdir(dir, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await collectFiles(full)));
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

export async function zipDirectory(dir, { overrides = {}, prefix = '' } = {}) {
  const files = await collectFiles(dir);
  const normalizedPrefix = prefix ? `${prefix.replace(/\/+$/, '')}/` : '';
  const chunks = [];
  const central = [];
  let offset = 0;

  for (const full of files) {
    const rel = path.relative(dir, full).split(path.sep).join('/');
    const override = overrides[rel];
    const content = override == null ? await readFile(full) : Buffer.from(override);
    const info = await stat(full);
    const name = Buffer.from(`${normalizedPrefix}${rel}`, 'utf8');
    const data = zlib.deflateRawSync(content, { level: 9 });
    const { time, date } = dosDateTime(info.mtime);
    const crc = crc32(content);
    const common = {
      name,
      method: 8,
      time,
      date,
      crc,
      compressedSize: data.length,
      uncompressedSize: content.length,
    };
    const local = localHeader(common);
    chunks.push(local, data);
    central.push(centralHeader({ ...common, offset }));
    offset += local.length + data.length;
  }

  const centralBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);

  return { buffer: Buffer.concat([...chunks, centralBuf, end]), count: files.length };
}
