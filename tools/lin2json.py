#!/usr/bin/env python3
"""Turn a LoveBridge/BBO .lin file (one record per table per board) into the
grading site's session JSON. Player names in the file are kept as they are,
so feed it files that already use code names.

Usage: lin2json.py FILE.lin SESSION_ID "Session label" OUT.json
"""
import json
import re
import sys

SEATS = "SWNE"          # order of pn| and md| in a LIN file
ORDER = "NESW"          # clockwise from North
STRAINS = "CDHSN"
RANKS = "23456789TJQKA"


def tokens(text):
    parts = text.replace("\r", "").replace("\n", "").split("|")
    return [(parts[i].strip(), parts[i + 1] if i + 1 < len(parts) else "")
            for i in range(0, len(parts) - 1, 2)]


def parse_hand(s):
    hand, suit = {"S": "", "H": "", "D": "", "C": ""}, None
    for ch in s:
        if ch in "SHDC":
            suit = ch
        elif suit:
            hand[suit] += ch.upper()
    return hand


def full_deck_rest(hands):
    rest = {}
    for suit in "SHDC":
        used = "".join(h[suit] for h in hands)
        rest[suit] = "".join(r for r in reversed(RANKS) if r not in used)
    return rest


def next_seat(seat, n=1):
    return ORDER[(ORDER.index(seat) + n) % 4]


def contract_of(auction, dealer):
    """Return (level, strain, risk, declarer) or None for a pass-out."""
    last, last_by, risk = None, None, ""
    first_named = {}
    seat = dealer
    for call in auction:
        c = call["call"]
        if c[0].isdigit():
            last, last_by, risk = c, seat, ""
            side = "NS" if seat in "NS" else "EW"
            first_named.setdefault((side, c[1]), seat)
        elif c == "X":
            risk = "X"
        elif c == "XX":
            risk = "XX"
        seat = next_seat(seat)
    if not last:
        return None
    side = "NS" if last_by in "NS" else "EW"
    return int(last[0]), last[1], risk, first_named[(side, last[1])]


def trick_winner(trick, leader, trump):
    lead_suit = trick[0][0]
    best_i = 0
    for i, card in enumerate(trick):
        b = trick[best_i]
        if card[0] == b[0]:
            if RANKS.index(card[1]) > RANKS.index(b[1]):
                best_i = i
        elif trump != "N" and card[0] == trump:
            best_i = i
    del lead_suit
    return next_seat(leader, best_i)


def norm_call(c):
    c = c.strip().upper().rstrip("!")
    if c in ("P", "PASS"):
        return "P"
    if c in ("D", "X", "DBL"):
        return "X"
    if c in ("R", "XX", "RDBL"):
        return "XX"
    return c.replace("NT", "N")


def parse_record(toks):
    rec = {"players": {}, "auction": [], "play": [], "claim": None}
    for key, val in toks:
        if key == "pn":
            names = val.split(",")
            for i, seat in enumerate(SEATS):
                rec["players"][seat] = names[i] if i < len(names) else ""
        elif key == "qx":
            rec["qx"] = val.split(",")[0]
        elif key == "ah":
            m = re.search(r"(\d+)", val)
            if m:
                rec["board"] = int(m.group(1))
        elif key == "md":
            dealer_code, rest = val[0], val[1:]
            rec["dealer"] = {"1": "S", "2": "W", "3": "N", "4": "E"}[dealer_code]
            hands = [parse_hand(h) for h in rest.split(",") if h]
            while len(hands) < 4:
                hands.append(full_deck_rest(hands))
            rec["hands"] = {seat: hands[i] for i, seat in enumerate(SEATS)}
        elif key == "sv":
            rec["vul"] = {"0": "None", "o": "None", "n": "NS", "e": "EW", "b": "Both"}.get(val.lower(), "None")
        elif key == "mb":
            alerted = val.strip().endswith("!")
            rec["auction"].append({"call": norm_call(val), "alert": "" if not alerted else "(alerted)"})
        elif key == "an" and rec["auction"]:
            rec["auction"][-1]["alert"] = val.strip()
        elif key == "pc":
            card = val.strip().upper()
            rec["play"].append(card[0] + card[1:].replace("10", "T"))
        elif key == "mc":
            rec["claim"] = int(val)
    return rec


def finish(rec):
    c = contract_of(rec["auction"], rec["dealer"])
    if not c:
        rec["contract"], rec["declarer"], rec["result"] = "Passed out", None, None
        return rec
    level, strain, risk, declarer = c
    rec["contract"] = f"{level}{strain}{risk}"
    rec["declarer"] = declarer
    # count tricks from the play, then let a claim settle the total
    leader, won, tricks = next_seat(declarer), 0, rec["play"]
    full = len(tricks) // 4
    for t in range(full):
        trick = tricks[4 * t:4 * t + 4]
        w = trick_winner(trick, leader, strain)
        if w in (declarer, next_seat(declarer, 2)):
            won += 1
        leader = w
    total = rec["claim"] if rec["claim"] is not None else won
    rec["tricks"] = total
    diff = total - (level + 6)
    rec["result"] = "=" if diff == 0 else (f"+{diff}" if diff > 0 else str(diff))
    return rec


def main(path, session_id, label, out):
    text = open(path, encoding="utf-8", errors="replace").read()
    records = []
    for line in re.split(r"\r?\n", text):
        if "md|" not in line:
            continue
        rec = finish(parse_record(tokens(line)))
        records.append(rec)
    # table numbers: order of first appearance of each N/S pair line-up
    tables = {}
    boards = {}
    for rec in records:
        key = (rec["players"]["N"], rec["players"]["S"], rec["players"]["E"], rec["players"]["W"])
        tables.setdefault(key, len(tables) + 1)
        b = rec["board"]
        boards.setdefault(b, {"board": b, "dealer": rec["dealer"], "vul": rec["vul"], "hands": rec["hands"], "tables": []})
        boards[b]["tables"].append({
            "table": tables[key],
            "players": rec["players"],
            "auction": rec["auction"],
            "play": rec["play"],
            "claim": rec["claim"],
            "contract": rec["contract"],
            "declarer": rec["declarer"],
            "tricks": rec.get("tricks"),
            "result": rec["result"],
        })
    for b in boards.values():
        b["tables"].sort(key=lambda t: t["table"])
    data = {"id": session_id, "label": label, "boards": [boards[k] for k in sorted(boards)]}
    with open(out, "w") as f:
        json.dump(data, f, separators=(",", ":"))
    print(f"{len(data['boards'])} boards, {len(tables)} tables, {len(records)} records -> {out}")


if __name__ == "__main__":
    main(*sys.argv[1:5])
