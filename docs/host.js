"use strict";
// Runs coach.wasm, the review engine, against this browser: files and settings live in the given store, requests go through fetch.
// The engine is synchronous and requests are not, so a command that needs the network is abandoned, the answer is fetched, and the
// command starts again. Nothing it wrote counts until it has finished.
globalThis.createCoach = function (bytes, store, fetchText) {
  const module = new WebAssembly.Module(bytes), encoder = new TextEncoder(), decoder = new TextDecoder();
  const KEEP = 150; // full reviews; the list itself keeps 1000 lines
  class Need extends Error { constructor(url) { super("needs " + url); this.url = url; } }
  const fail = (code, message) => { throw { code, message: message || code }; };

  function once(command, payload, answers) {
    const changes = new Map();
    const get = (k) => (changes.has(k) ? changes.get(k) : store.get(k));
    const keys = (prefix) => [...new Set([...store.keys(), ...changes.keys()])].filter((k) => k.startsWith(prefix) && get(k) != null);
    const host = {
      "grants.get": () => ({ permissions: [], file: { name: "data", kind: "folder" }, profile: null }),
      "files.info": ({ path }) => { const file = get("f:" + path) != null, folder = path === "matches" || keys(`f:${path}/`).length > 0; return { exists: file || folder, kind: folder ? "folder" : "file", size: null, modifiedAt: null }; },
      "files.list": ({ path }) => ({ truncated: false, entries: keys(`f:${path}/`).map((k) => ({ name: k.slice(path.length + 3), kind: "file", size: null, modifiedAt: null })) }),
      "files.read": ({ path, offset }) => { const text = get("f:" + path); if (text == null) fail("not_found"); const b = encoder.encode(text); return { data: decoder.decode(b.subarray(offset || 0)), size: b.length, eof: true }; },
      "files.write": ({ path, data }) => { changes.set("f:" + path, data); return { size: data.length }; },
      "storage.get": ({ key }) => ({ value: JSON.parse(get("s:" + key) ?? "null") }),
      "storage.set": ({ key, value }) => { changes.set("s:" + key, value == null ? null : JSON.stringify(value)); return null; },
      "http.fetch": ({ url }) => { const a = answers.get(url); if (!a) throw new Need(url); if (a.error) fail("network_error", a.error); return { status: a.status, headers: {}, body: a.body, bodyEncoding: "utf8" }; },
      "events.snapshot": () => ({ latest: [], cursor: "0" }), "events.read": () => ({ events: [], cursor: "0", hasMore: false }), "notifications.show": () => null,
    };
    let memory, pending = null;
    const instance = new WebAssembly.Instance(module, { dmm: { host_call(inAt, inLen, outAt, outCap) {
      const text = decoder.decode(new Uint8Array(memory.buffer, inAt, inLen)); let out;
      if (pending && pending.text === text) out = pending.out;
      else {
        const { method, params } = JSON.parse(text); let envelope;
        try { envelope = { ok: true, value: host[method](params) }; } catch (e) { if (e instanceof Need) throw e; envelope = { ok: false, error: { code: e.code || "host_error", message: String(e.message || e) } }; }
        out = encoder.encode(JSON.stringify(envelope));
      }
      if (out.length > outCap) { pending = { text, out }; return -out.length; }
      pending = null; new Uint8Array(memory.buffer).set(out, outAt); return out.length;
    } } });
    memory = instance.exports.memory;
    const input = encoder.encode(JSON.stringify({ command, payload })), at = instance.exports.alloc(input.length);
    new Uint8Array(memory.buffer).set(input, at);
    const packed = BigInt.asUintN(64, instance.exports.call(at, input.length));
    const result = JSON.parse(decoder.decode(new Uint8Array(memory.buffer, Number(packed >> 32n), Number(packed & 0xffffffffn))));
    commit(changes);
    return result;
  }

  function commit(changes) {
    for (const [k, v] of changes) {
      if (v == null) { store.delete(k); continue; }
      for (;;) try { store.set(k, v); break; } catch (e) { if (!trim(1)) throw e; } // storage is full: the oldest reviews go first
    }
    const extra = store.keys().filter((k) => k.startsWith("f:matches/")).length - KEEP;
    if (extra > 0) trim(extra);
  }
  function trim(n) {
    const old = store.keys().filter((k) => k.startsWith("f:matches/")).sort((a, b) => parseInt(a.slice(10)) - parseInt(b.slice(10))).slice(0, n);
    old.forEach((k) => store.delete(k));
    return old.length;
  }

  return async function call(command, payload = {}) {
    const answers = new Map();
    for (let i = 0; i < 8; i++) {
      try {
        const r = once(command, payload, answers);
        if (!r.ok) throw Object.assign(new Error(r.error.message), { code: r.error.code });
        return r.value;
      } catch (e) {
        if (!(e instanceof Need)) throw e;
        answers.set(e.url, await fetchText(e.url));
      }
    }
    throw Object.assign(new Error("too many requests"), { code: "service_error" });
  };
};
