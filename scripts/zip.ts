/**
 * A ZIP writer that gives the same bytes every time for the same entries: the
 * PyPI wheels are ZIP files, and a wheel packed twice from the same signed release must be byte-identical. Every entry is
 * deflated, dated 1980-01-01 00:00, carries its Unix mode, and has a UTF-8 name; the local and central headers agree;
 * there is one end record and no comment. Sizes stay under 4 GiB, so no ZIP64 record is written. unzip() reads back what
 * zip() writes (the tests, and nothing that trusts outside input).
 */
import { crc32, deflateRawSync, inflateRawSync } from "node:zlib";

export type ZipEntry = { path: string; bytes: Uint8Array; /** The Unix mode, such as 0o644 or 0o755. */ mode: number };

const DOS_TIME = 0; // 00:00:00
const DOS_DATE = (0 << 9) | (1 << 5) | 1; // 1980-01-01
const UTF8 = 0x0800;
const DEFLATE = 8;
const LIMIT = 0xffffffff;

export function zip(entries: readonly ZipEntry[]): Buffer {
  const seen = new Set<string>();
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    if (!e.path || e.path.startsWith("/") || e.path.split("/").includes("..") || e.path.includes("\\")) throw new Error(`zip: bad path ${JSON.stringify(e.path)}`);
    if (seen.has(e.path)) throw new Error(`zip: ${e.path} twice`);
    seen.add(e.path);
    const name = Buffer.from(e.path, "utf8");
    const data = deflateRawSync(e.bytes, { level: 9 });
    const crc = crc32(e.bytes);
    if (e.bytes.length >= LIMIT || data.length >= LIMIT || offset >= LIMIT) throw new Error(`zip: ${e.path} needs ZIP64`);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(UTF8, 6);
    local.writeUInt16LE(DEFLATE, 8);
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(e.bytes.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE((3 << 8) | 20, 4); // made by Unix, ZIP 2.0
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(UTF8, 8);
    central.writeUInt16LE(DEFLATE, 10);
    central.writeUInt16LE(DOS_TIME, 12);
    central.writeUInt16LE(DOS_DATE, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(e.bytes.length, 24);
    central.writeUInt16LE(name.length, 28);
    // extra 0, comment 0, disk 0, internal attributes 0
    central.writeUInt32LE((((0o100000 | (e.mode & 0o7777)) << 16) >>> 0), 38); // a regular file with its mode
    central.writeUInt32LE(offset, 42);
    locals.push(local, name, data);
    centrals.push(central, name);
    offset += local.length + name.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

/** The entries of a ZIP that zip() wrote: path, bytes (checked against the CRC) and mode, from the central directory. */
export function unzip(buf: Buffer): ZipEntry[] {
  const endAt = buf.length - 22;
  if (endAt < 0 || buf.readUInt32LE(endAt) !== 0x06054b50) throw new Error("unzip: no end record where zip() writes it");
  const count = buf.readUInt16LE(endAt + 10);
  let at = buf.readUInt32LE(endAt + 16);
  const out: ZipEntry[] = [];
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(at) !== 0x02014b50) throw new Error("unzip: bad central header");
    const csize = buf.readUInt32LE(at + 20);
    const nameLen = buf.readUInt16LE(at + 28);
    const extra = buf.readUInt16LE(at + 30);
    const comment = buf.readUInt16LE(at + 32);
    const mode = (buf.readUInt32LE(at + 38) >>> 16) & 0o7777;
    const local = buf.readUInt32LE(at + 42);
    const path = buf.subarray(at + 46, at + 46 + nameLen).toString("utf8");
    const dataAt = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const bytes = inflateRawSync(buf.subarray(dataAt, dataAt + csize));
    if (crc32(bytes) !== buf.readUInt32LE(at + 16)) throw new Error(`unzip: ${path} fails its CRC`);
    out.push({ path, bytes, mode });
    at += 46 + nameLen + extra + comment;
  }
  return out;
}
