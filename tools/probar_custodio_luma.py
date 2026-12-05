#!/usr/bin/env python3
"""Offline test of tools/custodio_luma.py (5-dic): the Luma sign-in code is picked from the Proton mailbox (hydroxide) by
sender + subject + time, never from look-alikes; the worker is silent when OFF. No network. Usage: python3 tools/probar_custodio_luma.py"""
import os, sys, email.utils as eu
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import custodio_luma as c

def hdr(frm, subj, ts):
    return ("From: %s\r\nSubject: %s\r\nDate: %s\r\n\r\n" % (frm, subj, eu.formatdate(ts))).encode()

class FakeIMAP:
    def __init__(self, msgs): self.msgs = msgs
    def select(self, box, readonly=False): return "OK", [str(len(self.msgs)).encode()]
    def fetch(self, rng, what):
        a, b = map(int, rng.split(":"))
        out = []
        for i in range(a, b + 1): out += [(b"%d (BODY[HEADER] {1}" % i, self.msgs[i - 1]), b")"]
        return "OK", out

cases = []
T = lambda n, ok: cases.append((n, ok))
now = 1_800_000_000
M = FakeIMAP([hdr("Luma <support@luma.com>", "111111 is your Luma sign-in code", now - 3600),
              hdr("Evil <support@luma.com.evil.example>", "999999 is your Luma sign-in code", now + 5),
              hdr("Someone <x@example.org>", "222222 is your Luma sign-in code", now + 6),
              hdr("Luma <support@luma.com>", "333333 is your Luma sign-in code", now + 2),
              hdr("Luma <noreply@luma-mail.com>", "You have been sent tickets", now + 9)])
hs = c.recent_headers(M)
T("headers read oldest first, sender parsed from the display name", len(hs) == 5 and hs[0][0] == "support@luma.com")
T("the newest code from support@luma.com after the request", c.pick_code(hs, now) == "333333")
T("an old code (before the request) is never used", c.pick_code(hs[:1], now) is None)
T("look-alike sender domains are ignored", c.pick_code([hs[1]], now) is None)
T("other senders with the same subject are ignored", c.pick_code([hs[2]], now) is None)
os.environ["HOME_BAK"] = "1"
c.CFG = "/nonexistent/luma-worker.env"
T("worker OFF (no config) -> exits 0 in silence", c.main() == 0)
ok = sum(1 for _, x in cases if x)
for n, x in cases: print(("ok   " if x else "FAIL ") + n)
print("%d/%d" % (ok, len(cases))); sys.exit(0 if ok == len(cases) else 1)
