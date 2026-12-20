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
  // [value, label, color]. "|" in a label is a line break.
  const BID_GRADES = [
    ["PT", "Pass|throughout", "gray"], ["S", "Star", "green"], ["NG", "Normal|good", "lgreen"],
    ["N", "Normal", "gray"], ["SE", "Small|error", "yellow"], ["LE", "Large|error", "red"],
  ];
  const DEF_GRADES = [
    ["S", "Star", "green"], ["NG", "Normal|good", "lgreen"], ["N", "Normal /|unclear", "gray"],
    ["SE", "Small|error", "yellow"], ["LE", "Large|error", "red"], ["NTD", "Nothing|to do", "gray"],
  ];
  // Declarer play, 1-5 per the rubric (5 best)
  const DECL_GRADES = [
    ["1", "Large|error", "red"], ["2", "Small|errors", "yellow"], ["3", "Solid", "gray"],
    ["4", "Advanced", "lgreen"], ["5", "Very|strong", "green"],
  ];

  const app = document.getElementById("app");
  const st = { token: "", grader: null, items: [], sessions: {}, grades: {}, view: null, demo: false };
  const live = () => !!CFG.scriptUrl && !st.demo;

  // ---------- helpers ----------
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const next = (seat, n = 1) => ORDER[(ORDER.indexOf(seat) + n + 400) % 4];
  const side = (seat) => (seat === "N" || seat === "S" ? "NS" : "EW");
  const key = (s, b, t, seat) => `${s}|${b}|${t}|${seat}`;
  const suitHtml = (s) => `<span class="su su-${s}">${SYM[s]}</span>`;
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
    return `${m[1]}${suitHtml(m[2])}${m[3]} by ${SEAT_NAME[t.declarer]}, ${t.result === "=" ? "made" : t.result}`;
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
  async function start() {
    const p = params();
    st.token = p.k;
    if (!st.token) return fail("This page needs your personal grading link. Please use the link you were sent.");
    try {
      st.demo = !!(CFG.demo && st.token === CFG.demo.token);
      if (CFG.scriptUrl && !st.demo) {
        const d = await api("GET", null, { action: "load", k: st.token });
        st.grader = d.grader;
        st.items = d.items;
        st.grades = loadLocal();
        (d.grades || []).forEach((g) => {
          const k = key(g.session, g.board, g.table, g.seat);
          const local = st.grades[k];
          if (!local || !local.dirty) st.grades[k] = { bidding: g.bidding || [], declarer: g.declarer || "", defense: g.defense || [], notes: g.notes || "", sent: true };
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
    } catch (e) {
      return fail(`Couldn't load your boards: ${esc(e.message)}`);
    }
    document.getElementById("who").innerHTML = `${esc(st.grader.name || st.grader.code)}${live() ? "" : ' <span class="tag">practice link: grades stay in this browser</span>'}`;
    window.addEventListener("hashchange", route);
    document.addEventListener("keydown", onKey);
    route();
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
    const started = gs.some((g) => g && (g.bidding?.length || g.declarer || g.defense?.length || g.notes));
    if (done && sent) return "sent";
    if (done) return "ready";
    return started ? "started" : "todo";
  }
  const STATUS_TEXT = { sent: "Submitted", ready: "Done, not submitted", started: "In progress", todo: "To do" };

  // ---------- list view ----------
  function showList() {
    st.view = null;
    const counts = { sent: 0, ready: 0, started: 0, todo: 0 };
    const bySession = {};
    st.items.forEach((it) => { (bySession[it.session] = bySession[it.session] || []).push(it); counts[itemStatus(it)]++; });
    let html = `<section class="intro"><h1>Your boards</h1>
      <p>${st.items.length} tables to grade · <b>${counts.sent}</b> submitted${counts.ready ? ` · ${counts.ready} done but not submitted` : ""}.
      Click a table to see the board and grade it. Opening leads are not graded.</p></section>`;
    for (const [sid, items] of Object.entries(bySession)) {
      const sess = st.sessions[sid];
      const rub = CFG.rubrics[sess.category];
      html += `<section class="sess"><h2>${esc(sess.label)}${rub ? ` <a class="rub" href="${esc(rub)}" target="_blank" rel="noopener">Rubric</a>` : ""}</h2><div class="grid">`;
      const boards = {};
      items.forEach((it) => (boards[it.board] = boards[it.board] || []).push(it));
      for (const [b, its] of Object.entries(boards)) {
        html += `<div class="bcard"><div class="bnum">Board ${b}</div>`;
        its.sort((a, c) => a.table - c.table).forEach((it) => {
          const { table } = tableOf(it);
          const s = itemStatus(it);
          html += `<a class="trow st-${s}" href="#${new URLSearchParams({ k: st.token, s: sid, b: it.board, t: it.table })}">
            <span>Table ${it.table}</span><span class="pairs">${esc(pairName(table, "NS"))} v ${esc(pairName(table, "EW"))}</span>
            <span class="badge">${STATUS_TEXT[s]}</span></a>`;
        });
        html += "</div>";
      }
      html += "</div></section>";
    }
    app.innerHTML = html;
  }
  function pairName(t, sd) {
    const a = sd === "NS" ? [t.players.N, t.players.S] : [t.players.E, t.players.W];
    const p = a.map((x) => x.replace(/\d+$/, ""));
    return p[0] === p[1] ? p[0] : a.join("/");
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
    const rub = CFG.rubrics[st.sessions[sid].category];
    app.innerHTML = `
      <div class="crumbs"><a href="#${new URLSearchParams({ k: st.token })}">← All boards</a>
        <span>${esc(st.sessions[sid].label)} · Board ${b} · Table ${t}</span>
        <span class="spacer"></span>${link(prev, "‹ Previous")}${link(nxt, "Next ›")}</div>
      <div class="split">
        <section class="left"><div id="viewer"></div></section>
        <section class="right"><form id="gform" autocomplete="off"></form>
          ${rub ? `<p class="small"><a href="${esc(rub)}" target="_blank" rel="noopener">Open the rubric</a></p>` : ""}</section>
      </div>`;
    drawViewer();
    drawForm();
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
    const left = {};
    ORDER.forEach((s) => { left[s] = {}; SUITS.forEach((x) => (left[s][x] = board.hands[s][x])); });
    let who = table.declarer ? next(table.declarer) : null;
    played.forEach((c, i) => {
      if (i % 4 === 0 && i) who = tricks[i / 4 - 1].winner;
      const seat = next(who, i % 4);
      left[seat][c[0]] = left[seat][c[0]].replace(c[1], "");
    });
    const toPlay = n < table.play.length ? (rest.length ? next(leader, rest.length) : leader) : null;
    return { left, shown, ns, ew, n, toPlay, done: tricks.length };
  }

  function drawViewer() {
    const v = st.view;
    const { board, table, item, step, max } = v;
    const ps = playState(v);
    const graded = item.seats;
    const hand = (seat) => {
      const vulSide = board.vul === "Both" || board.vul === side(seat);
      const tag = [seat === table.declarer ? "Declarer" : "", table.declarer && seat === next(table.declarer, 2) ? "Dummy" : "", graded.includes(seat) ? "Grading" : ""].filter(Boolean);
      return `<div class="hand h-${seat}${ps.toPlay === seat ? " turn" : ""}">
        <div class="hname"><span class="seat${vulSide ? " vul" : ""}">${seat}</span><span class="pname">${esc(table.players[seat])}</span>${tag.map((x) => `<span class="htag">${x}</span>`).join("")}</div>
        <div class="cards">${SUITS.map((s) => `<div class="hs">${suitHtml(s)}<span class="rk">${ps.left[seat][s] || ""}</span></div>`).join("")}</div>
      </div>`;
    };
    const trick = ps.shown ? ps.shown.cards.map((c, i) => `<div class="tc tc-${next(ps.shown.leader, i)}">${cardHtml(c)}</div>`).join("") : "";
    // auction grid, BBO order W N E S
    const cols = ["W", "N", "E", "S"];
    const calls = table.auction;
    const pad = cols.indexOf(board.dealer);
    const cells = Array(pad).fill('<td></td>').concat(calls.map((c) => `<td${c.alert ? ` class="alerted" title="${esc(c.alert)}"` : ""}>${callHtml(c.call)}${c.alert ? "*" : ""}</td>`));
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
        <button type="button" data-go="start" title="Before the opening lead">⏮</button>
        <button type="button" data-go="prevtrick" title="Previous trick">«</button>
        <button type="button" data-go="prev" title="Back one (←)">‹</button>
        <span class="where">${where}</span>
        <button type="button" data-go="next" title="Forward one (→)">›</button>
        <button type="button" data-go="nexttrick" title="Next trick">»</button>
        <button type="button" data-go="end" title="End of play">⏭</button>
      </div>
      ${alerts.length ? `<div class="alerts"><b>Alerts</b>${alerts.map((c) => `<div>${callHtml(c.call)}: ${esc(c.alert)}</div>`).join("")}</div>` : ""}
      ${table.claim != null && step === max ? `<p class="small center-text">Ended by claim: declarer took ${table.claim} tricks.</p>` : ""}
      ${CFG.showBboLink ? `<p class="small"><a href="https://www.bridgebase.com/tools/handviewer.html?lin=${encodeURIComponent(lin(board, table))}" target="_blank" rel="noopener">Open this table in BBO's hand viewer</a></p>` : ""}`;
    document.querySelectorAll("[data-go]").forEach((b) => b.addEventListener("click", () => move(b.dataset.go)));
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
    let html = `<h2>Grades <span class="small">Pick every rating that applies. Opening leads are not graded.</span></h2>`;
    seats.forEach((seat) => {
      const g = st.grades[key(item.session, item.board, item.table, seat)] || {};
      const isDecl = table.declarer === seat;
      const isDummy = table.declarer && seat === next(table.declarer, 2);
      const isDef = table.declarer && side(seat) !== side(table.declarer);
      const chips = (field, opts, multi) => `<div class="chips" data-field="${field}" data-seat="${seat}" data-multi="${multi ? 1 : 0}">${opts.map(([v, label, color]) => {
        const on = multi ? (g[field] || []).includes(v) : g[field] === v;
        return `<button type="button" class="chip c-${color}${on ? " on" : ""}" data-v="${v}" aria-pressed="${on}" title="${esc(label.replace("|", " "))}">${v}<small>${label.split("|").map(esc).join("<br>")}</small></button>`;
      }).join("")}</div>`;
      html += `<fieldset class="seat"><legend>${SEAT_NAME[seat]} · ${esc(table.players[seat])}${isDecl ? " · declarer" : isDummy ? " · dummy" : isDef ? " · defender" : ""}</legend>
        <div class="row"><label>Bidding</label>${chips("bidding", BID_GRADES, true)}</div>
        ${isDecl ? `<div class="row"><label>Declarer play</label>${chips("declarer", DECL_GRADES, false)}</div>` : ""}
        ${isDef ? `<div class="row"><label>Defense</label>${chips("defense", DEF_GRADES, true)}</div>` : ""}
        <div class="row"><label for="n-${seat}">Notes</label><textarea id="n-${seat}" data-seat="${seat}" rows="1" placeholder="Optional">${esc(g.notes || "")}</textarea></div>
      </fieldset>`;
    });
    html += `<div class="submit"><button type="submit" class="primary">${live() ? "Submit board" : "Save board"}</button><span id="sstat" class="small"></span></div>`;
    form.innerHTML = html;
    form.querySelectorAll(".chip").forEach((c) => c.addEventListener("click", () => {
      const box = c.parentElement, seat = box.dataset.seat, field = box.dataset.field;
      const k = key(item.session, item.board, item.table, seat);
      const g = (st.grades[k] = st.grades[k] || { bidding: [], declarer: "", defense: [], notes: "" });
      if (box.dataset.multi === "1") {
        const arr = g[field] || (g[field] = []);
        const i = arr.indexOf(c.dataset.v);
        i >= 0 ? arr.splice(i, 1) : arr.push(c.dataset.v);
        c.classList.toggle("on", i < 0);
        c.setAttribute("aria-pressed", String(i < 0));
      } else {
        g[field] = g[field] === c.dataset.v ? "" : c.dataset.v;
        box.querySelectorAll(".chip").forEach((x) => { x.classList.toggle("on", x.dataset.v === g[field]); x.setAttribute("aria-pressed", String(x.dataset.v === g[field])); });
      }
      g.dirty = true; g.sent = false; saveLocal(); status();
    }));
    const fit = (ta) => { ta.style.height = "auto"; ta.style.height = ta.scrollHeight + 2 + "px"; };
    form.querySelectorAll("textarea").forEach((ta) => { if (ta.value) fit(ta); });
    form.querySelectorAll("textarea").forEach((ta) => ta.addEventListener("input", () => {
      fit(ta);
      const k = key(item.session, item.board, item.table, ta.dataset.seat);
      const g = (st.grades[k] = st.grades[k] || { bidding: [], declarer: "", defense: [], notes: "" });
      g.notes = ta.value; g.dirty = true; g.sent = false; saveLocal(); status();
    }));
    form.addEventListener("submit", submit);
    status();
  }

  function status(msg) {
    const el = document.getElementById("sstat");
    if (!el) return;
    if (msg) { el.textContent = msg; return; }
    const s = itemStatus(st.view.item);
    el.textContent = { sent: live() ? "Submitted." : "Saved in this browser.", ready: "All grades filled in, not submitted yet.", started: "Saved in this browser as you go.", todo: "" }[s];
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
