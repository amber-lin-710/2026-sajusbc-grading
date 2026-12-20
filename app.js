// SAJUSBC grading site. Plain JavaScript, no build step.
// Link format: index.html#k=GRADER_TOKEN  (board view adds &s=SESSION&b=BOARD&t=TABLE)
(() => {
  "use strict";
  const CFG = window.GRADING_CONFIG;
  const ORDER = ["N", "E", "S", "W"];
  const SEAT_NAME = { N: "North", E: "East", S: "South", W: "West" };
  const SUITS = ["S", "H", "D", "C"];
  const SYM = { S: "♠", H: "♥", D: "♦", C: "♣", N: "NT" };
  const RANKS = "23456789TJQKA";
  // [value, label, color]; null = empty slot. Six columns: column 1 is PT / NTD,
  // columns 2-6 run best to worst so the rows line up. "|" in a label is a line break.
  const BID_GRADES = [
    ["PT", "Pass|throughout", "gray"], ["S", "Star", "green"], ["NG", "Normal|good", "lgreen"],
    ["N", "Normal /|unclear", "gray"], ["SE", "Small|error(s)", "yellow"], ["LE", "Large|error", "red"],
  ];
  const DEF_GRADES = [
    ["NTD", "Nothing|to do", "gray"], ["S", "Star", "green"], ["NG", "Normal|good", "lgreen"],
    ["N", "Normal /|unclear", "gray"], ["SE", "Small|error(s)", "yellow"], ["LE", "Large|error", "red"],
  ];
  // Declarer play, 1-5 per the rubric (5 best)
  const DECL_GRADES = [
    null, ["5", "Very|strong", "green"], ["4", "Advanced", "lgreen"], ["3", "Solid", "gray"],
    ["2", "Small|error(s)", "yellow"], ["1", "Large|error", "red"],
  ];

  const app = document.getElementById("app");
  const st = { token: "", grader: null, items: [], sessions: {}, grades: {}, pairs: {}, view: null, demo: false, practice: false,
    showPlayed: (() => { try { return localStorage.getItem("sajusbc-showPlayed") !== "0"; } catch (e) { return true; } })() };
  // Practice: a grader row whose Code is SAMPLE (set in the private sheet) gets the real
  // boards and CC links, but grades stay in the browser and are never sent to the sheet.
  const live = () => !!CFG.scriptUrl && !st.demo && !st.practice;

  // ---------- helpers ----------
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const next = (seat, n = 1) => ORDER[(ORDER.indexOf(seat) + n + 400) % 4];
  const side = (seat) => (seat === "N" || seat === "S" ? "NS" : "EW");
  const key = (s, b, t, seat) => `${s}|${b}|${t}|${seat}`;
  const suitHtml = (s) => s === "N" ? `<span class="nt">NT</span>` : `<span class="su su-${s}">${SYM[s]}</span>`;
  const cardHtml = (c) => `${suitHtml(c[0])}<span class="rk">${c[1]}</span>`;
  const callHtml = (c) => {
    if (c === "P") return "Pass";
    if (c === "X") return '<span class="dbl">X</span>';
    if (c === "XX") return '<span class="rdbl">XX</span>';
    return `${c[0]}${suitHtml(c[1])}`;
  };
  const contractHtml = (t) => {
    if (!t.declarer) return "Passed out";
    const m = /^(\d)([CDHSN])(X{0,2})$/.exec(t.contract);
    return `${m[1]}${suitHtml(m[2])}${m[3]} by ${SEAT_NAME[t.declarer]}, ${t.result}`;
  };

  function params() {
    const h = new URLSearchParams(location.hash.replace(/^#/, ""));
    return { k: h.get("k") || "", s: h.get("s"), b: h.get("b") && +h.get("b"), t: h.get("t") && +h.get("t") };
  }
  function go(p) {
    const h = new URLSearchParams({ k: st.token });
    if (p) { h.set("s", p.s); h.set("b", p.b); h.set("t", p.t); }
    location.hash = h.toString();
  }

  // ---------- storage ----------
  const LS = () => `sajusbc-grading:${st.token}`;
  function loadLocal() {
    try { return JSON.parse(localStorage.getItem(LS()) || "{}"); } catch { return {}; }
  }
  function saveLocal() {
    try { localStorage.setItem(LS(), JSON.stringify(st.grades)); } catch { /* full or blocked */ }
  }

  async function api(method, body, query) {
    const url = new URL(CFG.scriptUrl);
    Object.entries(query || {}).forEach(([k, v]) => url.searchParams.set(k, v));
    const res = await fetch(url, method === "GET" ? {} : {
      method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || "The grading sheet refused the request.");
    return data;
  }

  // ---------- start ----------
  document.getElementById("home")?.addEventListener("click", (e) => { e.preventDefault(); if (st.token) go(null); });

  async function start() {
    const p = params();
    st.token = p.k;
    if (!st.token) return fail("This page needs your personal grading link. Please use the link you were sent.");
    try {
      st.demo = !!(CFG.demo && st.token === CFG.demo.token);
      if (CFG.scriptUrl && !st.demo) {
        const d = await api("GET", null, { action: "load", k: st.token });
        st.grader = d.grader;
        st.practice = String(d.grader.code || "").toUpperCase() === (CFG.practiceCode || "SAMPLE");
        st.items = d.items;
        st.pairs = d.pairs || {};
        st.grades = loadLocal();
        (d.grades || []).forEach((g) => {
          const k = key(g.session, g.board, g.table, g.seat);
          const local = st.grades[k];
          if (!st.practice && (!local || !local.dirty)) st.grades[k] = { bidding: g.bidding || [], declarer: g.declarer || "", defense: g.defense || [], notes: g.notes || "", sent: true };
        });
      } else if (st.demo) {
        st.grader = CFG.demo.grader;
        st.grades = loadLocal();
        const sess = await session(CFG.demo.session);
        st.items = [];
        sess.boards.forEach((b) => b.tables.forEach((t) => st.items.push({ session: sess.id, board: b.board, table: t.table, seats: "NSEW" })));
      } else {
        return fail("This grading link isn't recognized. Please check you used the whole link.");
      }
      await Promise.all([...new Set(st.items.map((i) => i.session))].map(session));
      prefill();
    } catch (e) {
      return fail(`Couldn't load your boards: ${esc(e.message)}`);
    }
    document.getElementById("who").innerHTML = `<div>${esc(st.grader.name || st.grader.code)}${live() ? "" : ' <span class="tag">practice link: grades stay in this browser</span>'}</div><div class="prog" id="prog"></div>`;
    window.addEventListener("hashchange", route);
    document.addEventListener("keydown", onKey);
    route();
  }

  // Pre-fill PT for a seat that only passed, unless that seat already has grades
  function prefill() {
    st.items.forEach((item) => {
      const { board, table } = tableOf(item);
      seatsToGrade(item).forEach((seat) => {
        const k = key(item.session, item.board, item.table, seat);
        if (st.grades[k]) return;
        const calls = table.auction.filter((c, i) => next(board.dealer, i) === seat);
        if (calls.length && calls.every((c) => c.call === "P")) st.grades[k] = { bidding: ["PT"], declarer: "", defense: [], notes: "", auto: true };
      });
    });
  }

  async function session(id) {
    if (st.sessions[id]) return st.sessions[id];
    const meta = CFG.sessions[id];
    if (!meta) throw new Error(`unknown session ${id}`);
    const res = await fetch(meta.file, { cache: "no-cache" });
    const data = await res.json();
    data.category = meta.category;
    st.sessions[id] = data;
    return data;
  }

  function fail(msg) { app.innerHTML = `<p class="msg err">${msg}</p>`; }

  function route() {
    const p = params();
    if (p.k !== st.token) { location.reload(); return; }
    if (p.s && p.b && p.t) showBoard(p.s, p.b, p.t);
    else showList();
    window.scrollTo(0, 0);
  }

  // ---------- grading status ----------
  function tableOf(item) {
    const b = st.sessions[item.session].boards.find((x) => x.board === item.board);
    return { board: b, table: b && b.tables.find((t) => t.table === item.table) };
  }
  function seatsToGrade(item) { return ["N", "S", "E", "W"].filter((s) => item.seats.includes(s)); }
  function seatDone(item, seat, t) {
    const g = st.grades[key(item.session, item.board, item.table, seat)];
    if (!g) return false;
    if (!g.bidding || !g.bidding.length) return false;
    if (t.declarer === seat && !g.declarer) return false;
    if (t.declarer && side(seat) !== side(t.declarer) && (!g.defense || !g.defense.length)) return false;
    return true;
  }
  function itemStatus(item) {
    const { table } = tableOf(item);
    const seats = seatsToGrade(item);
    const gs = seats.map((s) => st.grades[key(item.session, item.board, item.table, s)]);
    const done = seats.every((s) => seatDone(item, s, table));
    const sent = gs.every((g) => g && g.sent && !g.dirty);
    const started = gs.some((g) => g && !g.auto && (g.bidding?.length || g.declarer || g.defense?.length || g.notes));
    if (done && sent) return "sent";
    if (done) return "ready";
    if (sent && started) return "partial";
    return started ? "started" : "todo";
  }
  const STATUS_TEXT = { sent: "✓ Complete", ready: "Filled in, not submitted", partial: "Submitted, grades missing", started: "In progress", todo: "To do" };
  function flash() {
    const f = st.flash; st.flash = null;
    return f ? `<div class="flash ${f.ok ? "ok" : "warn"}" role="status">${esc(f.text)}</div>` : "";
  }
  // Progress shown at the top of every page
  function progress() {
    const n = st.items.length, done = st.items.filter((i) => itemStatus(i) === "sent").length;
    const el = document.getElementById("prog");
    if (el) el.innerHTML = `<span class="pbar"><span style="width:${n ? (100 * done) / n : 0}%"></span></span><span><b>${done}</b> of ${n} complete</span>`;
    return { n, done };
  }

  // ---------- list view ----------
  function showList() {
    st.view = null;
    const counts = { sent: 0, ready: 0, partial: 0, started: 0, todo: 0 };
    const bySession = {};
    st.items.forEach((it) => { (bySession[it.session] = bySession[it.session] || []).push(it); counts[itemStatus(it)]++; });
    let html = `${flash()}<section class="intro"><h1>Your boards</h1>
      <p><b>${counts.sent}</b> of ${st.items.length} tables complete${counts.ready ? ` · ${counts.ready} filled in but not submitted` : ""}${counts.partial ? ` · ${counts.partial} submitted with grades missing` : ""}.
      Click a table to see the board and grade it.</p></section>`;
    for (const [sid, items] of Object.entries(bySession)) {
      const sess = st.sessions[sid];
      const rub = CFG.rubrics[sess.category];
      html += `<section class="sess"><h2>${esc(sess.label)}${rub ? ` <a class="rub" href="${esc(rub)}" target="_blank" rel="noopener">Rubric</a>` : ""}</h2><div class="grid">`;
      const boards = {};
      items.forEach((it) => (boards[it.board] = boards[it.board] || []).push(it));
      for (const [b, its] of Object.entries(boards)) {
        html += `<div class="bcard"><div class="bnum">Board ${b}</div>`;
        its.sort((a, c) => a.table - c.table).forEach((it) => {
          const s = itemStatus(it);
          html += `<a class="trow st-${s}" href="#${new URLSearchParams({ k: st.token, s: sid, b: it.board, t: it.table })}">
            <span>Table ${it.table}</span><span class="badge">${STATUS_TEXT[s]}</span></a>`;
        });
        html += "</div>";
      }
      html += "</div></section>";
    }
    app.innerHTML = html;
    progress();
  }

  // ---------- board view ----------
  function showBoard(sid, b, t) {
    const item = st.items.find((i) => i.session === sid && i.board === b && i.table === t);
    if (!item) { showList(); return; }
    const { board, table } = tableOf(item);
    st.view = { item, board, table, step: 0, max: table.play.length };
    const idx = st.items.indexOf(item);
    const prev = st.items[idx - 1], nxt = st.items[idx + 1];
    const link = (it, label) => it ? `<a class="nav" href="#${new URLSearchParams({ k: st.token, s: it.session, b: it.board, t: it.table })}">${label}</a>` : `<span class="nav off">${label}</span>`;
    // Drop-downs to jump to another board or another table of this board (with each one's status)
    const mark = (it) => ({ sent: " ✓", ready: " (filled in)", partial: " (grades missing)", started: " (in progress)", todo: "" }[itemStatus(it)]);
    const inSess = st.items.filter((i) => i.session === sid);
    const boards = [...new Set(inSess.map((i) => i.board))];
    const boardOpts = boards.map((bb) => {
      const its = inSess.filter((i) => i.board === bb);
      const done = its.filter((i) => itemStatus(i) === "sent").length;
      return `<option value="${bb}"${bb === b ? " selected" : ""}>${bb} (${done}/${its.length} done)</option>`;
    }).join("");
    const tableOpts = inSess.filter((i) => i.board === b).map((i) => `<option value="${i.table}"${i.table === t ? " selected" : ""}>${i.table}${mark(i)}</option>`).join("");
    app.innerHTML = `
      ${flash()}<div class="crumbs"><a href="#${new URLSearchParams({ k: st.token })}">← All boards</a>
        <span>${esc(st.sessions[sid].label)}</span>
        <label class="jump">Board <select id="jb">${boardOpts}</select></label>
        <label class="jump">Table <select id="jt">${tableOpts}</select></label>
        <span id="tstat" class="badge"></span>
        <span class="spacer"></span>${link(prev, "‹ Previous")}${link(nxt, "Next ›")}</div>
      <div class="split">
        <section class="left"><div id="howto"></div><div id="viewer"></div></section>
        <section class="right"><form id="gform" autocomplete="off"></form></section>
      </div>`;
    drawViewer();
    drawForm();
    progress();
    document.getElementById("jb").addEventListener("change", (e) => {
      const nb = +e.target.value;
      const first = inSess.filter((i) => i.board === nb);
      const pick = first.find((i) => itemStatus(i) !== "sent") || first[0];
      go({ s: sid, b: nb, t: pick.table });
    });
    document.getElementById("jt").addEventListener("change", (e) => go({ s: sid, b, t: +e.target.value }));
  }

  function lin(board, t) {
    const dealerCode = { S: 1, W: 2, N: 3, E: 4 }[board.dealer];
    const h = (s) => SUITS.map((x) => x + board.hands[s][x]).join("");
    const vul = { None: "o", NS: "n", EW: "e", Both: "b" }[board.vul];
    let s = `pn|${t.players.S},${t.players.W},${t.players.N},${t.players.E}|st||md|${dealerCode}${h("S")},${h("W")},${h("N")}|sv|${vul}|ah|Board ${board.board}|`;
    t.auction.forEach((c) => { s += `mb|${c.call === "P" ? "p" : c.call === "X" ? "d" : c.call === "XX" ? "r" : c.call}${c.alert ? "!" : ""}|${c.alert ? `an|${c.alert}|` : ""}`; });
    for (let i = 0; i < t.play.length; i += 4) s += t.play.slice(i, i + 4).map((c) => `pc|${c}|`).join("") + "pg||";
    if (t.claim != null) s += `mc|${t.claim}|`;
    return s;
  }

  function playState(view) {
    const { board, table, step } = view;
    const n = step;
    const played = table.play.slice(0, n);
    const strain = table.contract[1];
    let leader = table.declarer ? next(table.declarer) : null;
    let ns = 0, ew = 0;
    const tricks = [];
    for (let i = 0; i + 4 <= played.length; i += 4) {
      const tr = played.slice(i, i + 4);
      let best = 0;
      tr.forEach((c, j) => {
        const b = tr[best];
        if (c[0] === b[0]) { if (RANKS.indexOf(c[1]) > RANKS.indexOf(b[1])) best = j; }
        else if (strain !== "N" && c[0] === strain) best = j;
      });
      const winner = next(leader, best);
      tricks.push({ leader, cards: tr, winner });
      side(winner) === "NS" ? ns++ : ew++;
      leader = winner;
    }
    const rest = played.slice(tricks.length * 4);
    let shown;
    if (rest.length) shown = { leader, cards: rest };
    else if (tricks.length) shown = tricks[tricks.length - 1];
    else shown = null;
    const left = {}, gone = {};
    ORDER.forEach((s) => { left[s] = {}; gone[s] = {}; SUITS.forEach((x) => { left[s][x] = board.hands[s][x]; gone[s][x] = ""; }); });
    let who = table.declarer ? next(table.declarer) : null;
    played.forEach((c, i) => {
      if (i % 4 === 0 && i) who = tricks[i / 4 - 1].winner;
      const seat = next(who, i % 4);
      left[seat][c[0]] = left[seat][c[0]].replace(c[1], "");
      gone[seat][c[0]] += c[1];
    });
    const toPlay = n < table.play.length ? (rest.length ? next(leader, rest.length) : leader) : null;
    return { left, gone, shown, ns, ew, n, toPlay, done: tricks.length };
  }

  function drawViewer() {
    const v = st.view;
    const { board, table, item, step, max } = v;
    const ps = playState(v);
    const graded = item.seats;
    // Played cards stay in the hand, greyed, when "Show played cards" is on (as in BBO)
    const ranksHtml = (seat, s) => {
      if (!st.showPlayed) return ps.left[seat][s] || "";
      const g = ps.gone[seat][s];
      return [...board.hands[seat][s]].map((r) => g.includes(r) ? `<span class="pl">${r}</span>` : r).join("");
    };
    const hand = (seat) => {
      const vulSide = board.vul === "Both" || board.vul === side(seat);
      const tag = [seat === table.declarer ? "Declarer" : "", table.declarer && seat === next(table.declarer, 2) ? "Dummy" : "", graded.includes(seat) ? "Grading" : ""].filter(Boolean);
      return `<div class="hand h-${seat}${ps.toPlay === seat ? " turn" : ""}">
        <div class="hname"><span class="seat${vulSide ? " vul" : ""}">${seat}</span><span class="pname">${SEAT_NAME[seat]}</span>${tag.map((x) => `<span class="htag">${x}</span>`).join("")}</div>
        <div class="cards">${SUITS.map((s) => `<div class="hs">${suitHtml(s)}<span class="rk">${ranksHtml(seat, s)}</span></div>`).join("")}</div>
      </div>`;
    };
    const trick = ps.shown ? ps.shown.cards.map((c, i) => `<div class="tc tc-${next(ps.shown.leader, i)}">${cardHtml(c)}</div>`).join("") : "";
    // auction grid, BBO order W N E S
    const cols = ["W", "N", "E", "S"];
    const calls = table.auction;
    const pad = cols.indexOf(board.dealer);
    const cells = Array(pad).fill('<td></td>').concat(calls.map((c) => `<td${c.alert ? ` class="alerted" data-tip="${esc(c.alert)}"` : ""}>${callHtml(c.call)}${c.alert ? "*" : ""}</td>`));
    let rows = "";
    for (let i = 0; i < cells.length; i += 4) rows += `<tr>${cells.slice(i, i + 4).join("")}</tr>`;
    const alerts = calls.filter((c) => c.alert);
    const where = ps.n ? `Trick ${Math.ceil(ps.n / 4)}, card ${((ps.n - 1) % 4) + 1}` : "Opening lead next";
    const vulOf = (c) => board.vul === "Both" || board.vul === side(c);
    document.getElementById("viewer").innerHTML = `
      <div class="table">
        <div class="bbox"><div class="bdealer">Dealer ${SEAT_NAME[board.dealer]}</div><div class="bno">${board.board}</div><div class="bvul">Vul: ${board.vul}</div></div>
        ${hand("N")}
        <div class="auction"><table><thead><tr>${cols.map((c) => `<th${vulOf(c) ? ' class="vul"' : ""}>${c}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table></div>
        ${hand("W")}
        <div class="center"><div class="trick">${trick}</div></div>
        ${hand("E")}
        ${hand("S")}
        <div class="score"><b>${contractHtml(table)}</b><div>NS ${ps.ns} · EW ${ps.ew}</div></div>
      </div>
      <div class="controls">
        <button type="button" data-go="start" data-tip="Before the opening lead" aria-label="Before the opening lead">⏮</button>
        <button type="button" data-go="prevtrick" data-tip="Previous trick" aria-label="Previous trick">«</button>
        <button type="button" data-go="prev" data-tip="Back one (←)" aria-label="Back one (←)">‹</button>
        <span class="where">${where}</span>
        <button type="button" data-go="next" data-tip="Forward one (→)" aria-label="Forward one (→)">›</button>
        <button type="button" data-go="nexttrick" data-tip="Next trick" aria-label="Next trick">»</button>
        <button type="button" data-go="end" data-tip="End of play" aria-label="End of play">⏭</button>
        <button type="button" class="tgl${st.showPlayed ? " on" : ""}" id="showpl" aria-pressed="${st.showPlayed}" data-tip="Keep played cards in the hands, greyed">Show played cards</button>
      </div>
      ${ccLinks(table, item.session)}
      ${defenseNotes(table, item.session)}
      ${alerts.length ? `<div class="alerts"><b>Alerts</b>${alerts.map((c) => `<div>${callHtml(c.call)}: ${esc(c.alert)}</div>`).join("")}</div>` : ""}
      ${table.claim != null && step === max ? `<p class="small center-text">Ended by claim: declarer took ${table.claim} tricks.</p>` : ""}
      ${CFG.showBboLink ? `<p class="small"><a href="https://www.bridgebase.com/tools/handviewer.html?lin=${encodeURIComponent(lin(board, table))}" target="_blank" rel="noopener">Open this table in BBO's hand viewer</a></p>` : ""}`;
    document.querySelectorAll("[data-go]").forEach((b) => b.addEventListener("click", () => move(b.dataset.go)));
    document.getElementById("showpl").addEventListener("click", () => {
      st.showPlayed = !st.showPlayed;
      try { localStorage.setItem("sajusbc-showPlayed", st.showPlayed ? "1" : "0"); } catch (e) {}
      drawViewer();
    });
  }

  // Convention card / SSF links for each pair, from the private sheet
  function ccLinks(table, sid) {
    const pf = st.pairs[sid] || {};
    const code = (seat) => String(table.players[seat] || "").replace(/\d+$/, "").toUpperCase();
    const a = (u, label) => u ? `<a class="ccbtn" href="${esc(u)}" target="_blank" rel="noopener">${label}</a>` : `<span class="ccbtn na" data-tip="Not uploaded yet">${label}</span>`;
    const line = (label, seat) => { const f = pf[code(seat)] || {}; return `<div class="ccbox"><b>${label}:</b> ${a(f.cc, "CC")} ${a(f.ssf, "SSF")}</div>`; };
    if (st.demo) return `<div class="ccs"><span class="small">CC and SSF links show on graders' own links.</span></div>`;
    return `<div class="ccs">${line("NS", "N")}${line("EW", "E")}</div>`;
  }

  // Defenders' leads and carding (from their CC), only the suit or NT part that fits the contract
  function defenseNotes(table, sid) {
    if (!table.declarer || st.demo) return "";
    const pf = st.pairs[sid] || {};
    const defSeat = next(table.declarer);
    const code = String(table.players[defSeat] || "").replace(/\d+$/, "").toUpperCase();
    const nt = /^\dN/.test(table.contract);
    const txt = (pf[code] || {})[nt ? "nt" : "suit"];
    if (!txt) return "";
    const side = defSeat === "N" || defSeat === "S" ? "NS" : "EW";
    return `<div class="defn"><b>Defenders (${side}) vs ${nt ? "NT" : "suit"}:</b> ${esc(txt)}</div>`;
  }

  function move(how) {
    const v = st.view;
    if (!v) return;
    const n = v.step;
    if (how === "next") v.step = Math.min(v.max, v.step + 1);
    else if (how === "prev") v.step = Math.max(0, v.step - 1);
    else if (how === "start") v.step = 0;
    else if (how === "end") v.step = v.max;
    else if (how === "nexttrick") v.step = Math.min(v.max, (Math.floor(n / 4) + 1) * 4);
    else if (how === "prevtrick") v.step = Math.max(0, (Math.ceil(n / 4) - 1) * 4);
    drawViewer();
  }
  function onKey(e) {
    if (!st.view || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
    if (e.key === "ArrowRight") { move("next"); e.preventDefault(); }
    if (e.key === "ArrowLeft") { move("prev"); e.preventDefault(); }
  }

  // ---------- grading form ----------
  function drawForm() {
    const { item, table } = st.view;
    const form = document.getElementById("gform");
    const seats = seatsToGrade(item);
    const rub = CFG.rubrics[st.sessions[item.session].category];
    // Instructions sit above the hand diagram (left column) to balance the two sides
    document.getElementById("howto").innerHTML = `<p class="howto">Pick one rating per row. Opening leads are not graded. Pass Throughout (PT) is pre-filled out but should be changed to an error if applicable. Rubric for reference${rub ? ` <a href="${esc(rub)}" target="_blank" rel="noopener">here</a>` : " here"}.</p>`;
    let html = "";
    seats.forEach((seat) => {
      const g = st.grades[key(item.session, item.board, item.table, seat)] || {};
      const isDecl = table.declarer === seat;
      const isDummy = table.declarer && seat === next(table.declarer, 2);
      const isDef = table.declarer && side(seat) !== side(table.declarer);
      const chips = (field, opts, multi) => `<div class="chips" data-field="${field}" data-seat="${seat}" data-multi="${multi ? 1 : 0}">${opts.map((o) => {
        if (!o) return '<span class="chip-gap"></span>';
        const [v, label, color] = o;
        const on = multi ? (g[field] || []).includes(v) : g[field] === v;
        return `<button type="button" class="chip c-${color}${on ? " on" : ""}" data-v="${v}" aria-pressed="${on}" data-tip="${esc(label.replace("|", " "))}"><b>${v}</b><small>${label.split("|").map(esc).join("<br>")}</small></button>`;
      }).join("")}</div>`;
      html += `<fieldset class="seat"><legend>${SEAT_NAME[seat]}${isDecl ? " · declarer" : isDummy ? " · dummy" : isDef ? " · defender" : ""}</legend>
        <div class="row"><label>Bidding</label>${chips("bidding", BID_GRADES, true)}</div>
        ${isDecl ? `<div class="row"><label>Declarer play</label>${chips("declarer", DECL_GRADES, false)}</div>` : ""}
        ${isDef ? `<div class="row"><label>Defense</label>${chips("defense", DEF_GRADES, true)}</div>` : ""}
        <div class="row"><label for="n-${seat}">Notes</label><textarea id="n-${seat}" data-seat="${seat}" rows="1" placeholder="Optional - type here">${esc(g.notes || "")}</textarea></div>
      </fieldset>`;
    });
    html += `<div class="submit"><button type="submit" class="primary">Submit board<br>&amp; move on</button><span id="sstat" class="small"></span></div>`;
    form.innerHTML = html;
    form.querySelectorAll(".chip").forEach((c) => c.addEventListener("click", () => {
      const box = c.parentElement, seat = box.dataset.seat, field = box.dataset.field;
      const k = key(item.session, item.board, item.table, seat);
      const g = (st.grades[k] = st.grades[k] || { bidding: [], declarer: "", defense: [], notes: "" });
      if (box.dataset.multi === "1") {
        // one rating per row; tap the chosen one again to clear it
        const was = (g[field] || [])[0];
        g[field] = was === c.dataset.v ? [] : [c.dataset.v];
        box.querySelectorAll(".chip").forEach((x) => { const on = g[field][0] === x.dataset.v; x.classList.toggle("on", on); x.setAttribute("aria-pressed", String(on)); });
      } else {
        g[field] = g[field] === c.dataset.v ? "" : c.dataset.v;
        box.querySelectorAll(".chip").forEach((x) => { x.classList.toggle("on", x.dataset.v === g[field]); x.setAttribute("aria-pressed", String(x.dataset.v === g[field])); });
      }
      g.dirty = true; g.sent = false; g.auto = false; saveLocal(); status(); progress();
    }));
    const fit = (ta) => { ta.style.height = "auto"; ta.style.height = ta.scrollHeight + 2 + "px"; };
    form.querySelectorAll("textarea").forEach((ta) => { if (ta.value) fit(ta); });
    form.querySelectorAll("textarea").forEach((ta) => ta.addEventListener("input", () => {
      fit(ta);
      const k = key(item.session, item.board, item.table, ta.dataset.seat);
      const g = (st.grades[k] = st.grades[k] || { bidding: [], declarer: "", defense: [], notes: "" });
      g.notes = ta.value; g.dirty = true; g.sent = false; g.auto = false; saveLocal(); status();
    }));
    form.addEventListener("submit", submit);
    status();
  }

  function status(msg) {
    const el = document.getElementById("sstat");
    if (!el) return;
    if (msg) { el.textContent = msg; return; }
    const s = itemStatus(st.view.item);
    const tb = document.getElementById("tstat");
    if (tb) { tb.textContent = STATUS_TEXT[s]; tb.className = `badge b-${s}`; }
    el.textContent = "You can come back and re-submit if you\u2019d like to change any grades later on.";
  }

  async function submit(e) {
    e.preventDefault();
    const { item, table } = st.view;
    const seats = seatsToGrade(item);
    const missing = seats.filter((s) => !seatDone(item, s, table));
    if (missing.length && !confirm(`Some grades are still blank (${missing.map((s) => SEAT_NAME[s]).join(", ")}). Submit anyway?`)) return;
    const grades = {};
    seats.forEach((s) => {
      const g = st.grades[key(item.session, item.board, item.table, s)] || {};
      grades[s] = { bidding: g.bidding || [], declarer: g.declarer || "", defense: g.defense || [], notes: g.notes || "" };
    });
    try {
      if (live()) {
        status("Submitting…");
        await api("POST", { action: "grade", k: st.token, session: item.session, board: item.board, table: item.table, grades });
      }
      seats.forEach((s) => {
        const k = key(item.session, item.board, item.table, s);
        st.grades[k] = Object.assign(st.grades[k] || {}, grades[s], { sent: true, dirty: false });
      });
      saveLocal();
      const st8 = itemStatus(item);
      st.flash = st8 === "sent"
        ? { ok: true, text: `✓ Board ${item.board}, table ${item.table} is complete.` }
        : { ok: false, text: `Board ${item.board}, table ${item.table} was submitted, but some grades are blank. You can go back to it from All boards.` };
      const idx = st.items.indexOf(item);
      const nextItem = st.items.slice(idx + 1).find((i) => itemStatus(i) !== "sent");
      if (nextItem) go({ s: nextItem.session, b: nextItem.board, t: nextItem.table });
      else { status(); go(null); }
    } catch (err) {
      status(`Not submitted: ${err.message} Your grades are still saved in this browser; please try again.`);
    }
  }

  start();
})();
