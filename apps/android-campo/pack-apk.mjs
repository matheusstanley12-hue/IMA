import fs from 'node:fs';
import zlib from 'node:zlib';

// Pure Node.js APK ZIP packer that guarantees true ZIP method 0 (STORED)
// for resources.arsc and image files, avoiding the .NET Framework 4.x
// ZipArchive bug in Windows PowerShell 5.1 where CompressionLevel::NoCompression
// still writes DEFLATE method 8 (rejected by Android 11+ / API 30+).

const [, , baseApkPath, dexPath, outputApkPath] = process.argv;
if (!baseApkPath || !dexPath || !outputApkPath) {
  console.error('Usage: node pack-apk.mjs <base.apk> <classes.dex> <unsigned.apk>');
  process.exit(1);
}

const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function shouldStoreUncompressed(name) {
  return name === 'resources.arsc' || /\.(png|jpg|jpeg|webp|gif|mp3|ogg|wav|mp4|webm)$/i.test(name);
}

function readZipEntries(zipBuf) {
  // Locate End of Central Directory (EOCD) scanning backwards
  const minOff = Math.max(0, zipBuf.length - 65557);
  let eocdOff = -1;
  for (let i = zipBuf.length - 22; i >= minOff; i--) {
    if (zipBuf.readUInt32LE(i) === 0x06054b50) {
      eocdOff = i;
      break;
    }
  }
  if (eocdOff < 0) {
    throw new Error('EOCD not found in base.apk');
  }

  const totalEntries = zipBuf.readUInt16LE(eocdOff + 10);
  const cdOffset = zipBuf.readUInt32LE(eocdOff + 16);
  const entries = [];
  let pos = cdOffset;

  for (let i = 0; i < totalEntries; i++) {
    if (zipBuf.readUInt32LE(pos) !== 0x02014b50) {
      throw new Error(`Invalid central directory signature at offset ${pos}`);
    }
    const method = zipBuf.readUInt16LE(pos + 10);
    const compSize = zipBuf.readUInt32LE(pos + 20);
    const uncompSize = zipBuf.readUInt32LE(pos + 24);
    const nameLen = zipBuf.readUInt16LE(pos + 28);
    const extraLen = zipBuf.readUInt16LE(pos + 30);
    const commentLen = zipBuf.readUInt16LE(pos + 32);
    const localHeaderOff = zipBuf.readUInt32LE(pos + 42);
    const rawName = zipBuf.toString('utf8', pos + 46, pos + 46 + nameLen);
    pos += 46 + nameLen + extraLen + commentLen;

    const normName = rawName.replace(/\\/g, '/');
    if (normName.endsWith('/')) continue;
    if (/^META-INF\/(MANIFEST\.MF|.*\.(SF|RSA|DSA|EC))$/i.test(normName)) continue;

    if (zipBuf.readUInt32LE(localHeaderOff) !== 0x04034b50) {
      throw new Error(`Invalid local header signature for ${normName}`);
    }
    const localNameLen = zipBuf.readUInt16LE(localHeaderOff + 26);
    const localExtraLen = zipBuf.readUInt16LE(localHeaderOff + 28);
    const dataOff = localHeaderOff + 30 + localNameLen + localExtraLen;
    const compData = zipBuf.subarray(dataOff, dataOff + compSize);

    let rawData;
    if (method === 0) {
      rawData = Buffer.from(compData);
    } else if (method === 8) {
      rawData = zlib.inflateRawSync(compData);
    } else {
      throw new Error(`Unsupported ZIP method ${method} for ${normName}`);
    }

    if (rawData.length !== uncompSize) {
      throw new Error(`Size mismatch inflating ${normName}: ${rawData.length} !== ${uncompSize}`);
    }
    entries.push({ name: normName, data: rawData });
  }

  return entries;
}

function buildApkZip(entries) {
  const localParts = [];
  const cdParts = [];
  let offset = 0;

  // Deterministic DOS timestamp: 2026-01-01 00:00:00
  const modTime = 0x0000;
  const modDate = ((2026 - 1980) << 9) | (1 << 5) | 1;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const isNonAscii = /[^\x00-\x7f]/.test(entry.name);
    const flags = isNonAscii ? 0x0800 : 0x0000;
    const data = entry.data;
    const crc = crc32(data);

    let method = 0;
    let payload = data;
    if (!shouldStoreUncompressed(entry.name)) {
      const deflated = zlib.deflateRawSync(data, { level: 9 });
      if (deflated.length < data.length) {
        method = 8;
        payload = deflated;
      }
    }

    // Local File Header
    const lfh = Buffer.alloc(30 + nameBuf.length);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4); // version needed to extract (2.0)
    lfh.writeUInt16LE(flags, 6);
    lfh.writeUInt16LE(method, 8);
    lfh.writeUInt16LE(modTime, 10);
    lfh.writeUInt16LE(modDate, 12);
    lfh.writeUInt32LE(crc, 14);
    lfh.writeUInt32LE(payload.length, 18);
    lfh.writeUInt32LE(data.length, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    lfh.writeUInt16LE(0, 28); // extra len (zipalign will pad STORED entries)
    nameBuf.copy(lfh, 30);

    // Central Directory Header
    const cdh = Buffer.alloc(46 + nameBuf.length);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(20, 4); // version made by
    cdh.writeUInt16LE(20, 6); // version needed
    cdh.writeUInt16LE(flags, 8);
    cdh.writeUInt16LE(method, 10);
    cdh.writeUInt16LE(modTime, 12);
    cdh.writeUInt16LE(modDate, 14);
    cdh.writeUInt32LE(crc, 16);
    cdh.writeUInt32LE(payload.length, 20);
    cdh.writeUInt32LE(data.length, 24);
    cdh.writeUInt16LE(nameBuf.length, 28);
    cdh.writeUInt16LE(0, 30); // extra len
    cdh.writeUInt16LE(0, 32); // comment len
    cdh.writeUInt16LE(0, 34); // disk number start
    cdh.writeUInt16LE(0, 36); // internal attrs
    cdh.writeUInt32LE(0, 38); // external attrs
    cdh.writeUInt32LE(offset, 42); // relative offset of local header
    nameBuf.copy(cdh, 46);

    localParts.push(lfh, payload);
    cdParts.push(cdh);
    offset += lfh.length + payload.length;
  }

  const cdBuf = Buffer.concat(cdParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, cdBuf, eocd]);
}

const baseBuf = fs.readFileSync(baseApkPath);
const entries = readZipEntries(baseBuf).filter((e) => e.name !== 'classes.dex');
entries.push({ name: 'classes.dex', data: fs.readFileSync(dexPath) });

// Verify resources.arsc is present and ensure clean deterministic ordering
const hasArsc = entries.some((e) => e.name === 'resources.arsc');
if (!hasArsc) {
  throw new Error('resources.arsc missing from base.apk');
}

const outBuf = buildApkZip(entries);
fs.writeFileSync(outputApkPath, outBuf);
console.log(`Packed ${entries.length} entries into ${outputApkPath} (${outBuf.length} bytes)`);
