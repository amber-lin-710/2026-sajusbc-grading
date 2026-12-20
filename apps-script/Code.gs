/**
 * SAJUSBC grading: Apps Script for the PRIVATE grading Gsheet.
 *
 * Setup (once):
 *  1. Open the private grading Gsheet > Extensions > Apps Script.
 *  2. Replace the code there with this file and save.
 *  3. Run `setup` once (Run button). Approve the permission prompt.
 *     It adds the tabs Graders, Assignments and Grades if they're missing.
 *  4. Deploy > New deployment > Web app.
 *       Execute as: Me.   Who has access: Anyone.
 *     Copy the web app URL into config.js (scriptUrl) on the grading site.
 *
 * Tabs:
 *  Graders:     Token | Code | Name | Active (TRUE/FALSE)
 *  Assignments: Token | Session | Board | Table | Seats (e.g. NS, E, NSEW)
 *  Grades:      one row per grader + table + seat; resubmitting updates the row.
 *  Pair files:  Session | Pair | CC link | SSF link   (Pair = the pair's code letter, e.g. R)
 *               Links are only sent to graders who have that session, never put in the public code.
 *
 * Grader link: https://<site>/#k=<Token>
 * Use `newToken` (Run) to make a random token, shown in the log.
 */

const TABS = {
  Graders: ["Token", "Code", "Name", "Active"],
  Assignments: ["Token", "Session", "Board", "Table", "Seats"],
  Grades: ["Updated", "Token", "Grader", "Session", "Board", "Table", "Seat", "Bidding", "Declarer", "Defense", "Notes"],
  "Pair files": ["Session", "Pair", "CC link", "SSF link"],
};

function setup() {
  const ss = SpreadsheetApp.getActive();
  Object.keys(TABS).forEach((name) => {
    let sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name);
    if (sh.getLastRow() === 0) {
      sh.appendRow(TABS[name]);
      sh.setFrozenRows(1);
    }
  });
}

function newToken() {
  const chars = "abcdefghijkmnpqrstuvwxyz23456789";
  let t = "";
  for (let i = 0; i < 16; i++) t += chars[Math.floor(Math.random() * chars.length)];
  Logger.log(t);
  return t;
}

function doGet(e) {
  try {
    const p = e.parameter || {};
    if (p.action !== "load") return out({ ok: false, error: "Unknown request." });
    const g = grader(p.k);
    const its = items(g.token);
    return out({ ok: true, grader: { code: g.code, name: g.name }, items: its, grades: grades(g.token), pairs: pairFiles(its) });
  } catch (err) {
    return out({ ok: false, error: String(err.message || err) });
  }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    const body = JSON.parse(e.postData.contents);
    if (body.action !== "grade") return out({ ok: false, error: "Unknown request." });
    const g = grader(body.k);
    const item = items(g.token).find((i) => i.session === body.session && i.board === Number(body.board) && i.table === Number(body.table));
    if (!item) return out({ ok: false, error: "That table isn't on your list." });
    lock.waitLock(20000);
    const sh = SpreadsheetApp.getActive().getSheetByName("Grades");
    const data = sh.getDataRange().getValues();
    const now = new Date();
    Object.keys(body.grades || {}).forEach((seat) => {
      if (item.seats.indexOf(seat) < 0) return;
      const v = body.grades[seat] || {};
      const row = [now, g.token, g.code, item.session, item.board, item.table, seat,
        (v.bidding || []).join(", "), String(v.declarer || ""), (v.defense || []).join(", "), String(v.notes || "").slice(0, 2000)];
      let at = -1;
      for (let r = 1; r < data.length; r++) {
        if (data[r][1] === g.token && data[r][3] === item.session && Number(data[r][4]) === item.board && Number(data[r][5]) === item.table && data[r][6] === seat) { at = r + 1; break; }
      }
      if (at > 0) sh.getRange(at, 1, 1, row.length).setValues([row]);
      else sh.appendRow(row);
    });
    return out({ ok: true });
  } catch (err) {
    return out({ ok: false, error: String(err.message || err) });
  } finally {
    try { lock.releaseLock(); } catch (e2) { /* not held */ }
  }
}

function grader(token) {
  token = String(token || "").trim();
  if (token.length < 8) throw new Error("This grading link isn't recognized.");
  const rows = SpreadsheetApp.getActive().getSheetByName("Graders").getDataRange().getValues().slice(1);
  const r = rows.find((x) => String(x[0]).trim() === token && x[3] !== false && String(x[3]).toUpperCase() !== "FALSE");
  if (!r) throw new Error("This grading link isn't recognized.");
  return { token: token, code: String(r[1]), name: String(r[2]) };
}

function items(token) {
  const rows = SpreadsheetApp.getActive().getSheetByName("Assignments").getDataRange().getValues().slice(1);
  return rows.filter((x) => String(x[0]).trim() === token).map((x) => ({
    session: String(x[1]).trim(), board: Number(x[2]), table: Number(x[3]),
    seats: String(x[4] || "NSEW").toUpperCase().replace(/[^NSEW]/g, ""),
  }));
}

function grades(token) {
  const rows = SpreadsheetApp.getActive().getSheetByName("Grades").getDataRange().getValues().slice(1);
  const split = (s) => String(s || "").split(",").map((x) => x.trim()).filter(String);
  return rows.filter((x) => x[1] === token).map((x) => ({
    session: x[3], board: Number(x[4]), table: Number(x[5]), seat: x[6],
    bidding: split(x[7]), declarer: String(x[8] || ""), defense: split(x[9]), notes: String(x[10] || ""),
  }));
}

// CC / SSF links for the sessions on this grader's list: { session: { R: { cc, ssf } } }
function pairFiles(its) {
  const sh = SpreadsheetApp.getActive().getSheetByName("Pair files");
  if (!sh) return {};
  const want = {};
  its.forEach((i) => (want[i.session] = true));
  const res = {};
  sh.getDataRange().getValues().slice(1).forEach((x) => {
    const sess = String(x[0]).trim(), pair = String(x[1]).trim().toUpperCase();
    if (!want[sess] || !pair) return;
    const ok = (u) => (/^https:\/\/(drive|docs)\.google\.com\//.test(String(u).trim()) ? String(u).trim() : "");
    const txt = (v) => String(v == null ? "" : v).trim().slice(0, 800);
    // Columns: Session | Pair | CC link | SSF link | Defense vs suit | Defense vs NT
    (res[sess] = res[sess] || {})[pair] = { cc: ok(x[2]), ssf: ok(x[3]), suit: txt(x[4]), nt: txt(x[5]) };
  });
  return res;
}

function out(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
