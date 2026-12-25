// The reader of the form for what a buyer's own server does today (brief.json, digest d3965be399a2eaa8). It is written from that form
// alone and names no engine, model or number of its own: change the form and its cases, never this file by itself.
// opened(raw) counts the bytes before anything is parsed. check(brief) says what stands in the way. complete(brief) says what is
// taken where nobody could say. measure(lines, now) reads an engine's own page or stored requests.
export function reader(FORM) {
  const FACTS = new Map(FORM.facts.map((f) => [f.fact, f])), RULES = new Map(FORM.rules.map((r) => [r.word, r]));
  const isMap = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const split = (fact) => { const n = fact.lastIndexOf("."); return n < 0 ? ["", fact] : [fact.slice(0, n), fact.slice(n + 1)]; };
  const at = (brief, fact) => { const [home, name] = split(fact), r = home ? brief[home] : brief; return isMap(r) && has(r, name) ? [true, r[name]] : [false, null]; };
  const put = (brief, fact, value) => { const [home, name] = split(fact); (home ? (brief[home] ??= {}) : brief)[name] = value; };
  const whole = (v) => (typeof v === "number" && Number.isInteger(v) ? v : null);
  const of = (brief, one) => { if (!Array.isArray(one)) return one ?? null; const v = at(brief, one[0])[1]; return v === null || one.length === 1 ? v : v[one[1]]; };
  const digits = (v) => String(v).replace(/0+$/, "").length;

  // true, false, or null: a fact that decides it is not known
  function holds(when, brief, off = new Set()) {
    if (Array.isArray(when)) { const s = when.map((w) => holds(w, brief, off)); return s.includes(true) ? true : s.includes(null) ? null : false; }
    const said = [];
    for (const [fact, test] of Object.entries(when)) {
      const value = at(brief, fact)[1];
      if (off.has(fact) || value === null) said.push(off.has(fact) ? false : null);
      else if (Array.isArray(test)) said.push(test.includes(value));
      else for (const [how, wants] of Object.entries(test)) {
        if (how === "not") { said.push(!wants.includes(value)); continue; }
        if (how === "empty") { said.push((Array.isArray(value) ? value.length === 0 : isMap(value) ? Object.keys(value).length === 0 : !value) === wants); continue; }
        if (how === "has" || how === "lacks") { said.push(value.some((one) => wants.some((w) => one.includes(w))) === (how === "has")); continue; }
        const than = of(brief, wants); said.push(than === null ? null : how === "over" ? value > than : value < than);
      }
    }
    return said.includes(false) ? false : said.includes(null) ? null : true;
  }

  function say(word, fact, more = {}) {
    const row = FACTS.get(fact) ?? {}, how = FORM.problems[word] ?? RULES.get(word), names = Array.isArray(row.of) ? row.of : Object.keys(row.of ?? {});
    const kind = row.kind ?? FORM.kinds[row.type ?? "record"].replace("{of}", names.join(", "));
    const all = { fact, kind, hint: "", ...Object.fromEntries(["asks", "hint", "least", "most"].filter((k) => has(row, k)).map((k) => [k, row[k]])), ...more };
    const says = (row[word] ?? how.says).replace(/\{(\w+)\}/g, (m, k) => (has(all, k) ? String(all[k]) : m));
    return { word, fact, says: says.replace(/ +/g, " ").trim(), stops: how.stops };
  }

  function speeds(row, value, brief) {
    const loads = [...new Set(row.loads.map((one) => of(brief, one)))].filter(Boolean), out = [];
    if (!Array.isArray(value) || value.length < 1 || value.length > row.most) return [null, "wrong_kind"];
    let asks = Object.entries(row.of);
    if (isMap(value[0]) && !asks.some(([name, one]) => one.may_lack && has(value[0], name))) asks = asks.filter(([, one]) => !one.may_lack);
    for (const [n, one] of value.entries()) {
      if (!isMap(one) || Object.keys(one).some((k) => !asks.some(([name]) => name === k))) return [null, "wrong_kind"];
      const kept = {};
      for (const [name, how] of asks) {
        const many = how.many ?? 1, some = (many > 1 ? (Array.isArray(one[name]) ? one[name] : []) : [one[name]]).map(whole);
        if (some.length !== many || some.includes(null) || some.some((v) => v < how.least || v > how.most) || some.some((v, i) => i && v < some[i - 1]) || (how.digits && some.some((v) => digits(v) > how.digits)))
          return [null, "speeds_off", { value: n + 1, name, wants: `${many === 1 ? "a whole number" : `${many} whole numbers that do not fall, each`} from ${how.least} to ${how.most}${how.digits ? `, with at most ${how.digits} digits that count` : ""}` }];
        kept[name] = many === 1 ? some[0] : some;
      }
      out.push(kept);
    }
    for (const one of out) if (!loads.includes(one.open) || out.filter((r) => r.open === one.open).length > 1) return [null, "speeds_load", { value: one.open, wants: loads.join(", ") }];
    return [out];
  }

  function read(row, value, brief) {
    if (row.type === "whole" || row.type === "lengths") {
      const many = (Array.isArray(value) ? value : [value]).map(whole), list = row.type === "lengths";
      if (many.includes(null) || Array.isArray(value) !== list || (list && many.length !== row.many)) return [null, "wrong_kind"];
      if (Math.min(...many) < row.least) return [null, "too_low", { value: Math.min(...many) }];
      if (Math.max(...many) > row.most) return [null, "too_high", { value: Math.max(...many) }];
      if (many.some((v, i) => i && v < many[i - 1])) return [null, "lengths_fall"];
      const long = many.find((v) => digits(v) > (row.digits ?? 99));
      if (long !== undefined) return [null, "too_exact", { value: long, digits: row.digits }];
      return [list ? many : many[0]];
    }
    if (row.type === "word") return typeof value === "string" && row.of.includes(value) ? [value] : [null, "wrong_kind"];
    if (row.type === "name") return typeof value === "string" && new RegExp(`^(?:${row.like})$`).test(value) ? [value] : [null, "wrong_kind"];
    if (row.type === "some") return Array.isArray(value) && value.every((v) => row.of.includes(v)) && new Set(value).size === value.length ? [row.of.filter((w) => value.includes(w))] : [null, "wrong_kind"];
    if (row.type === "speeds") return speeds(row, value, brief);
    if (row.type === "known") return isMap(value) && Object.entries(value).every(([k, v]) => has(row.of, k) && row.words.includes(v)) ? [Object.fromEntries(Object.keys(row.of).filter((k) => has(value, k)).map((k) => [k, value[k]]))] : [null, "wrong_kind"];
    throw new Error(`no such type: ${row.type}`);
  }

  function look(given) {
    const brief = isMap(given) ? given : {}, out = { schema: FORM.schema }, assumed = [], problems = [], off = new Set();
    const homes = new Set([...FACTS.keys()].filter((f) => f.includes(".")).map((f) => f.split(".")[0]));
    if (brief.schema !== FORM.schema) problems.push(say("wrong_schema", "schema", { value: FORM.schema }));
    for (const [n, [name, value]] of Object.entries(brief).entries()) {
      if (homes.has(name) && isMap(value)) Object.keys(value).forEach((one, k) => FACTS.has(`${name}.${one}`) || problems.push(say("unknown", name, { value: k + 1 })));
      else if (homes.has(name)) problems.push(say("wrong_kind", name));
      else if (!FACTS.has(name) && name !== "schema") problems.push(say("unknown", "brief", { value: n + 1 }));
    }
    for (const [fact, row] of FACTS) {
      const [there, value] = at(brief, fact), asks = holds(row.when ?? {}, out, off);
      if (asks === null) continue;
      if (!asks) { off.add(fact); if (value !== null) problems.push(say("not_asked", fact)); continue; }
      if (value !== null) {
        const own = structuredClone(out);
        for (const one of assumed) put(own, one.fact, null);
        const [good, bad, more] = read(row, value, own);
        if (bad) { problems.push(say(bad, fact, more)); continue; }
        put(out, fact, good);
        if (row.type === "known") for (const [name, one] of Object.entries(row.of)) if (!has(good, name) && at(out, one)[1] !== null && at(brief, one)[1] !== null) problems.push(say("known_missing", fact, { name }));
        continue;
      }
      if ((!there && !row.may_lack) || !row.unsaid) problems.push(say(there ? "needed" : "missing", fact, { find: row.find.any, null: row.unsaid ? FORM.null : "" }));
      if (row.unsaid) {
        const one = row.unsaid.find((r) => holds(r.when ?? {}, out)), stands = one.same_as ? at(out, one.same_as)[1] : structuredClone(one.value);
        put(out, fact, stands); assumed.push({ fact, value: stands, says: one.says });
      }
    }
    return [out, assumed, problems];
  }

  // A brief as it came, a Buffer or a text: [record, []], or [null, [why nothing in it was looked at]]. The bytes are counted first.
  function opened(raw) {
    const many = Buffer.byteLength(raw);
    if (many > FORM.bytes) return [null, [say("too_large", "brief", { value: many, most: FORM.bytes })]];
    let said = null;
    try { said = JSON.parse(typeof raw === "string" ? raw : new TextDecoder("utf-8", { fatal: true }).decode(raw)); } catch { /* said below */ }
    return isMap(said) ? [said, []] : [null, [say("not_json", "brief")]];
  }

  function check(brief) {
    const [out, , problems] = look(brief), order = ["schema", "brief", ...FACTS.keys()].map((f) => `${f}.`);
    for (const row of FORM.rules) if (holds(row.when, out)) problems.push(say(row.word, row.fact, { value: at(out, row.fact)[1], other: row.other ? of(out, row.other) : null }));
    const place = (p) => order.findIndex((one) => one.startsWith(`${p.fact}.`));
    return problems.map((p, n) => [place(p), n, p]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((x) => x[2]);
  }

  // ------------------------------------------------------------------------------------------ what was measured
  const M = FORM.measure, D = FACTS.get("traffic.prompt").digits, FIGURE = String.raw`[-+]?(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][-+]?[0-9]+)?`;
  const rounded = (v) => { const step = 10 ** Math.max(0, String(v).length - D); return Math.floor((v + Math.floor(step / 2)) / step) * step; };
  const within = (fact, v) => { const r = FACTS.get(fact); return v >= r.least ? Math.min(v, r.most) : null; };
  const lengths = (some) => { const s = [...some].sort((a, b) => a - b); return s.length < M.from ? null : M.shares.map((p) => rounded(s[Math.ceil((s.length * p) / 100) - 1])); };
  const first = (row, names) => { for (const n of names) { const q = [row]; while (q.length) { const r = q.shift(); if (isMap(r)) { if (has(r, n) && r[n] !== null) return r[n]; q.push(...Object.values(r)); } else if (Array.isArray(r)) q.push(...r); } } return null; };
  const ms = (v) => { if (typeof v === "number") return Math.round(v < 1e11 ? v * 1000 : v < 1e14 ? v : v / 1000); if (typeof v === "string") { const t = Date.parse(v); return Number.isNaN(t) ? null : t; } return null; };

  function histogram(page, names) {
    const counts = names.map((n) => page.get(`${n}_bucket`)).find((c) => c && [...c.values()].some(Boolean));
    const same = new Map(); for (const [k, v] of counts ?? []) { const n = k === "+Inf" ? Infinity : k === "" ? NaN : Number(k); if (!Number.isNaN(n)) same.set(n, (same.get(n) ?? 0) + v); }
    const bounds = [...same].sort((a, b) => a[0] - b[0]), total = bounds.at(-1)?.[1] ?? 0;
    if (total < M.from) return null;
    return M.shares.map((share) => {
      const want = Math.ceil((total * share) / 100); let low = 0, below = 0;
      for (const [bound, there] of bounds) { if (there >= want) { const high = bound === Infinity ? low : bound; return rounded(Math.max(1, Math.floor(low + ((high - low) * (want - below)) / (there - below) + 0.5))); } [low, below] = [bound, there]; }
    });
  }

  function measure(lines, now) {
    const rows = [], page = new Map(), last = new Map(), samples = [], works = new Map(), told = { prompt: [], answer: [] }, entire = [], list = [];
    let unread = 0; const log = Object.entries(M.log).map(([k, some]) => [k, some.map((p) => new RegExp(p))]);
    const row = (one) => {
      if (!isMap(one)) { unread += 1; return; }
      const [p, a] = [first(one, M.row.prompt_tokens), first(one, M.row.answer_tokens)].map((v) => whole(v) || null), begin = ms(first(one, M.row.start));
      const t = first(one, M.row.took_ms), s = first(one, M.row.took_s), end = ms(first(one, M.row.end)) ?? (begin === null ? null : typeof t === "number" ? begin + Math.round(t) : typeof s === "number" ? begin + Math.round(1000 * s) : null);
      rows.push({ p, a, begin, open: begin === null || end === null ? null : [begin, end] });
    };
    for (const line of lines) {
      const text = line.trim();
      if (list.length || (!rows.length && !samples.length && !page.size && /^\[\s*($|\{|\[)/.test(text))) { list.push(line); continue; }
      if (text.startsWith("{")) { try { row(JSON.parse(text)); } catch { unread += 1; } continue; }
      const m = new RegExp(String.raw`^([a-zA-Z_:][a-zA-Z0-9_:]*)(\{.*\})? (${FIGURE})( [0-9]+)?$`).exec(text);
      if (m) {
        const [, name, labels = "", figure] = m, value = Number(figure), by = /le="([^"]*)"/.exec(labels)?.[1] ?? "";
        if ([...M.page.took, M.page.since].includes(name)) last.set(`${name} ${labels}`, [name, value]);
        const one = page.get(name) ?? page.set(name, new Map()).get(name); one.set(by, (one.get(by) ?? 0) + value);
        if (M.page.open.includes(name)) samples.push(Math.trunc(value)); else if (M.page.waits.includes(name) && samples.length) samples[samples.length - 1] += Math.trunc(value);
        continue;
      }
      const found = Object.fromEntries(log.map(([k, some]) => [k, some.map((p) => p.exec(text)).find(Boolean)?.slice(1).map(Number)]));
      if (found.open) samples.push(found.open[0] + (found.waits?.[0] ?? 0));
      else if (found.wrote) works.set(found.wrote[0], found.wrote[1]);
      else if (found.begins) { works.set(found.begins[0], 0); samples.push(works.size); }
      else if (found.ends) { const [id, long] = found.ends, wrote = works.get(id) ?? 0; works.delete(id); if (wrote > 0 && wrote <= long) { told.answer.push(wrote); told.prompt.push(long - wrote + 1); entire.push(long + 1); } }
      else if (text && !text.startsWith("#")) unread += 1;
    }
    if (list.length) { try { for (const one of JSON.parse(list.join(""))) row(one); } catch { unread += list.length; } }
    const traffic = {}; let tokens = rows.some((r) => r.p || r.a) ? "counted" : null;
    const set = (name, v) => { if (v !== null && v !== undefined) traffic[name] = v; };
    const begins = rows.map((r) => r.begin).filter((v) => v !== null), span = Math.floor((Math.max(...begins) - Math.min(...begins)) / 1000 / M.day);
    if (begins.length && span >= 1) set("days", within("traffic.days", span));
    const marks = rows.filter((r) => r.open && r.open[1] > r.open[0]).flatMap((r) => [[r.open[0], 1], [r.open[1], -1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]), lasted = new Map();
    let many = 0; marks.slice(0, -1).forEach(([t, step], i) => { many += step; if (many) lasted.set(many, (lasted.get(many) ?? 0) + marks[i + 1][0] - t); });
    const busyFor = [...lasted.values()].reduce((a, b) => a + b, 0); let before = 0;
    for (const level of [...lasted.keys()].sort((a, b) => a - b)) { before += lasted.get(level); if (busyFor && 2 * before >= busyFor) { set("open_usual", level); set("open_peak", Math.max(...[...lasted].filter(([, f]) => f).map(([n]) => n))); break; } }
    for (const [name, k] of [["prompt", "p"], ["answer", "a"]]) set(name, lengths(rows.map((r) => r[k]).filter(Boolean)));
    set("longest", within("traffic.longest", Math.max(0, ...rows.filter((r) => r.p && r.a).map((r) => r.p + r.a))) ?? within("traffic.longest", Math.max(0, ...entire)));
    for (const name of ["prompt", "answer"]) if (!traffic[name] && told[name].length) { const l = lengths(told[name]); if (l) { set(name, l); tokens ??= "counted"; } }
    for (const name of ["prompt", "answer"]) if (!traffic[name]) { const l = histogram(page, M.page[name]); if (l) { set(name, l); tokens ??= "counted"; } }
    const busy = samples.filter(Boolean).sort((a, b) => a - b);
    if (busy.length >= M.samples) { traffic.open_usual = busy[Math.floor((busy.length - 1) / 2)]; traffic.open_peak = busy.at(-1); }
    const seen = [...last.values()], began = Math.min(now, ...seen.filter(([n]) => n === M.page.since).map(([, v]) => v)), up = now - began, took = seen.filter(([n]) => M.page.took.includes(n)).reduce((a, [, v]) => a + v, 0);
    if (took && up >= M.day) {
      traffic.open_usual = Math.min(FACTS.get("traffic.open_usual").most, Math.max(1, Math.floor(took / up + 0.5), traffic.open_usual ?? 0));
      if (traffic.open_peak) traffic.open_peak = Math.max(traffic.open_peak, traffic.open_usual);
      traffic.days ??= within("traffic.days", Math.floor(up / M.day));
    }
    const names = [...FACTS.keys()].filter((f) => f.startsWith("traffic.")).map((f) => f.slice(8));
    return { traffic: Object.fromEntries(names.filter((n) => has(traffic, n)).map((n) => [n, traffic[n]])), seen: { requests: rows.length + told.answer.length, looks: samples.length, page: [...page.keys()].some((n) => n.endsWith("_bucket")), unread, tokens } };
  }
  return { opened, check, complete: (brief) => look(brief).slice(0, 2), measure };
}
