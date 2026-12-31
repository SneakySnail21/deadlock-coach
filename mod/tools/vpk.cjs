// Reads Valve VPK v2 archives, single-file or split.
const fs = require("fs");
exports.open = (file) => {
  const fd = fs.openSync(file, "r"), head = Buffer.alloc(28); fs.readSync(fd, head, 0, 28, 0);
  const size = head.readUInt32LE(8), tree = Buffer.alloc(size); fs.readSync(fd, tree, 0, size, 28);
  const files = new Map(); let p = 0;
  const str = () => { const e = tree.indexOf(0, p), t = tree.toString("utf8", p, e); p = e + 1; return t; };
  for (let x; (x = str());) for (let d; (d = str());) for (let n; (n = str());) {
    const pre = tree.readUInt16LE(p + 4), e = { arc: tree.readUInt16LE(p + 6), off: tree.readUInt32LE(p + 8), len: tree.readUInt32LE(p + 12), pre: tree.subarray(p + 18, p + 18 + pre) };
    p += 18 + pre; files.set((d === " " ? "" : d + "/") + n + "." + x, e);
  }
  return { list: [...files.keys()], read(name) {
    const e = files.get(name); if (!e) return null;
    const b = Buffer.alloc(e.len), inDir = e.arc === 0x7fff, f = inDir ? fd : fs.openSync(file.replace("_dir.vpk", "_" + String(e.arc).padStart(3, "0") + ".vpk"), "r");
    fs.readSync(f, b, 0, e.len, inDir ? 28 + size + e.off : e.off); if (!inDir) fs.closeSync(f);
    return Buffer.concat([e.pre, b]);
  } };
};
// Resource container: list its blocks.
exports.blocks = (b) => { const o = b.readUInt32LE(8), n = b.readUInt32LE(12), out = []; for (let i = 0; i < n; i++) { const q = 8 + o + i * 12; out.push({ type: b.toString("latin1", q, q + 4), at: q + 4 + b.readUInt32LE(q + 4), len: b.readUInt32LE(q + 8) }); } return { size: b.readUInt32LE(0), header: b.readUInt16LE(4), version: b.readUInt16LE(6), blocks: out }; };

const zlib = require("zlib"), crypto = require("crypto");
// Builds a resource container from blocks: [[type, bytes], ...]
exports.resource = (version, blocks) => {
  const table = 16 + blocks.length * 12; let at = Math.ceil(table / 16) * 16; const parts = [], head = Buffer.alloc(at);
  head.writeUInt16LE(12, 4); head.writeUInt16LE(version, 6); head.writeUInt32LE(8, 8); head.writeUInt32LE(blocks.length, 12);
  blocks.forEach(([type, data], i) => { const q = 16 + i * 12; head.write(type, q, "latin1"); head.writeUInt32LE(at - (q + 4), q + 4); head.writeUInt32LE(data.length, q + 8);
    const last = i === blocks.length - 1, pad = last ? 0 : (16 - (data.length % 16)) % 16; parts.push(data, Buffer.alloc(pad)); at += data.length + pad; });
  head.writeUInt32LE(at, 0); return Buffer.concat([head, ...parts]);
};
exports.block = (file, type) => { const b = exports.blocks(file).blocks.find((x) => x.type === type); return file.subarray(b.at, b.at + b.len); };
// Text resources other than scripts start with a checksum and an empty image list.
exports.text = (s) => { const b = Buffer.from(s, "utf8"), h = Buffer.alloc(6); h.writeUInt32LE(zlib.crc32(b), 0); return Buffer.concat([h, b]); };
// Writes a single-file VPK v2 from {path: bytes}.
exports.write = (out, files) => {
  const tree = [], data = []; let off = 0; const z = (s) => tree.push(Buffer.from(s + "\0", "utf8")); const by = {};
  for (const f of Object.keys(files).sort()) { const m = f.match(/^(?:(.*)\/)?([^/]+)\.([^.\/]+)$/); ((by[m[3]] ??= {})[m[1] || " "] ??= []).push([m[2], files[f]]); }
  for (const x in by) { z(x); for (const d in by[x]) { z(d); for (const [n, b] of by[x][d]) { z(n); const e = Buffer.alloc(18); e.writeUInt32LE(zlib.crc32(b), 0); e.writeUInt16LE(0x7fff, 6); e.writeUInt32LE(off, 8); e.writeUInt32LE(b.length, 12); e.writeUInt16LE(0xffff, 16); tree.push(e); data.push(b); off += b.length; } z(""); } z(""); } z("");
  const t = Buffer.concat(tree), body = Buffer.concat(data), h = Buffer.alloc(28); [0x55aa1234, 2, t.length, body.length, 0, 48, 0].forEach((v, i) => h.writeUInt32LE(v, i * 4));
  const md = (b) => crypto.createHash("md5").update(b).digest(), a = Buffer.concat([md(t), md(Buffer.alloc(0))]);
  fs.writeFileSync(out, Buffer.concat([h, t, body, a, md(Buffer.concat([h, t, body, a]))]));
};
