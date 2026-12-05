#!/usr/bin/env python3
"""Dentro · flow A worker for Luma (5-dic-2026, Redox). OFF until Redox wires a real Dentro Luma account. Zero-AI.

What it does (one pass, cron */2 when enabled):
  GET  <app>/api/listings?custody_tasks=1      (shared secret = SIDES_CUSTODY_INBOUND_SECRET; the server answers 404 unless
                                                 SIDES_LUMA_AUTOMATION=1 is set in that Vercel project)
  for each task:
    claim   -> open the private claim link in Dentro's Luma session, "Claim Your Tickets", answer the registration questions
               Luma asks (only known, generic ones; anything else -> fail "registration_questions" for an admin)
               -> POST ?custody_task=done {id, ref:<event page url>}   (the listing goes live)
    deliver -> open the event page (ref) signed in as Dentro, "Transfer" -> buyer email -> "Complete Transfer" -> done
    return  -> same, to the seller's email -> done
  any doubt -> POST ?custody_task=fail {id, error}: the task shows up in Admin > Transfers for a person.

Luma sign-in: email + 6-digit code ("123456 is your Luma sign-in code", from support@luma.com, help.luma.com/p/signing-in).
The code is read from Dentro's custody mailbox (the same IMAP the reader tools/leer_buzon_custodia.py uses), used once and
never stored. The browser profile (cookies) lives in ~/.local/share/sides-privado/luma-perfil (700).

NOT VERIFIED (no real account yet, Redox 5-dic): the exact buttons/labels of the transfer and claim screens, whether Luma asks a
"Confirm Access" code for transfers (help.luma.com/p/confirming-sensitive-actions lists exports, sign-in changes and payouts),
bot checks on sign-in, and the subject/sender of the transfer email. That is why the default is --simular (prints the plan,
touches nothing). --ejecutar exists for the first supervised run with Redox; every selector below is marked VERIFY.

Config: ~/.config/chain-detective/sides/luma-worker.env (600):
  DENTRO_APP=https://sides-preview.vercel.app
  DENTRO_INBOUND_SECRET_FILE=~/.config/chain-detective/sides/custody-inbound-preview.env
  LUMA_ACCOUNT_EMAIL=send.dentro@gmail.com
  LUMA_WORKER_ENABLED=1            (without it the script exits in silence, like the mailbox reader)
Usage: python3 custodio_luma.py [--simular | --ejecutar] [--una ID]
"""
import json, os, re, sys, time, urllib.request, urllib.error

CFG = os.path.expanduser("~/.config/chain-detective/sides/luma-worker.env")
PERFIL = os.path.expanduser("~/.local/share/sides-privado/luma-perfil")
OP = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def env_file(p):
    out = {}
    try:
        st = os.stat(p)
        if st.st_mode & 0o077:
            sys.exit("permisos demasiado abiertos en " + p + " (usa chmod 600)")
        for line in open(p):
            m = re.match(r"^([A-Z0-9_]+)=(.*)$", line.strip())
            if m:
                out[m.group(1)] = m.group(2).strip().strip('"')
    except FileNotFoundError:
        pass
    return out


def secret(cfg):
    f = os.path.expanduser(cfg.get("DENTRO_INBOUND_SECRET_FILE", ""))
    v = env_file(f).get("SIDES_CUSTODY_INBOUND_SECRET", "") if f else ""
    if len(v) < 24:
        sys.exit("falta el secreto del webhook (DENTRO_INBOUND_SECRET_FILE)")
    return v


def api(cfg, sec, path, body=None):
    req = urllib.request.Request(cfg["DENTRO_APP"].rstrip("/") + path, method="POST" if body is not None else "GET",
                                 data=json.dumps(body).encode() if body is not None else None,
                                 headers={"x-dentro-secret": sec, "content-type": "application/json", "user-agent": "dentro-luma-worker"})
    try:
        r = OP.open(req, timeout=30)
        return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        return e.code, {}


def plan(t):
    if t["action"] == "claim":
        return "ACEPTAR en Luma el enlace de reclamación (anuncio %s)" % t["listing_id"][:8]
    dest = "comprador" if t["action"] == "deliver" else "vendedor"
    return "TRANSFERIR en Luma a %s (%s) desde %s" % (t.get("to_email"), dest, t.get("platform_ref") or "¿evento?")


# ---------------------------------------------------------------- browser steps (VERIFY with the first real run)
def luma_code(cfg, since):
    """6-digit sign-in code from the custody mailbox (subject '<code> is your Luma sign-in code'). Never printed or stored."""
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import imaplib, email as em
    g = env_file(os.path.expanduser("~/.config/chain-detective/sides/custody-gmail.env"))
    user, pw = g.get("GMAIL_ADDRESS", ""), (g.get("GMAIL_APP_PASSWORD") or "").replace(" ", "")
    if not user or not pw:
        raise RuntimeError("no custody mailbox credentials")
    for _ in range(30):
        M = imaplib.IMAP4_SSL("imap.gmail.com", 993)
        M.login(user, pw); M.select("INBOX", readonly=True)
        typ, ids = M.search(None, '(FROM "support@luma.com" SUBJECT "Luma sign-in code")')
        for i in reversed((ids[0] or b"").split()[-5:]):
            typ, d = M.fetch(i, "(BODY.PEEK[HEADER.FIELDS (SUBJECT DATE)])")
            h = em.message_from_bytes(d[0][1]); s = str(h.get("Subject", ""))
            try:
                when = em.utils.parsedate_to_datetime(h.get("Date")).timestamp()
            except Exception:
                when = 0
            m = re.match(r"^\s*(\d{6}) is your Luma sign-in code", s)
            if m and when >= since - 60:
                M.logout(); return m.group(1)
        M.logout(); time.sleep(4)
    raise RuntimeError("sign-in code did not arrive")


def run_task(cfg, t, page):
    from playwright.sync_api import TimeoutError as PWTimeout  # noqa
    def ensure_login():
        page.goto("https://luma.com/home", wait_until="domcontentloaded")
        if "signin" not in page.url:
            return
        since = time.time()
        page.fill("input[type=email]", cfg["LUMA_ACCOUNT_EMAIL"])                      # VERIFY
        page.get_by_role("button", name=re.compile("continue|email", re.I)).click()      # VERIFY
        code = luma_code(cfg, since)
        page.locator("input[inputmode=numeric], input[autocomplete=one-time-code]").first.fill(code)  # VERIFY
        page.wait_for_url(re.compile(r"luma\.com/(home|discover)"), timeout=30000)
    ensure_login()
    if t["action"] == "claim":
        page.goto(t["claim_link"], wait_until="domcontentloaded")
        page.get_by_role("button", name=re.compile("claim", re.I)).click()               # VERIFY
        if page.locator("form [required]").count():
            raise RuntimeError("registration_questions")
        page.wait_for_timeout(3000)
        return page.url if re.match(r"^https://(luma\.com|lu\.ma)/", page.url) else None
    if not t.get("platform_ref"):
        raise RuntimeError("no_event_page")
    page.goto(t["platform_ref"], wait_until="domcontentloaded")
    page.get_by_role("button", name=re.compile("transfer", re.I)).click()               # VERIFY
    page.fill("input[type=email]", t["to_email"])                                        # VERIFY
    page.get_by_role("button", name=re.compile("complete transfer", re.I)).click()      # VERIFY
    page.wait_for_timeout(3000)
    return None


def main():
    cfg = env_file(CFG)
    if cfg.get("LUMA_WORKER_ENABLED") != "1":
        return 0  # off (default): exit in silence
    for k in ("DENTRO_APP", "LUMA_ACCOUNT_EMAIL"):
        if not cfg.get(k):
            sys.exit("falta " + k + " en " + CFG)
    sec = secret(cfg)
    st, j = api(cfg, sec, "/api/listings?custody_tasks=1")
    if st == 404:
        print("servidor con SIDES_LUMA_AUTOMATION apagado: nada que hacer"); return 0
    if st != 200:
        sys.exit("tareas: HTTP %s" % st)
    tasks = j.get("tasks", [])
    if "--una" in sys.argv:
        tasks = [t for t in tasks if str(t["id"]) == sys.argv[sys.argv.index("--una") + 1]]
    if "--ejecutar" not in sys.argv:
        for t in tasks:
            print("[simular] #%s %s" % (t["id"], plan(t)))
        return 0
    from playwright.sync_api import sync_playwright
    os.makedirs(PERFIL, mode=0o700, exist_ok=True)
    with sync_playwright() as p:
        ctx = p.chromium.launch_persistent_context(PERFIL, headless=True, args=["--no-proxy-server", "--disable-dev-shm-usage"])
        page = ctx.new_page()
        for t in tasks:
            if t["status"] != "pending":
                continue
            if api(cfg, sec, "/api/listings?custody_task=working", {"id": t["id"]})[0] != 200:
                continue
            try:
                ref = run_task(cfg, t, page)
                api(cfg, sec, "/api/listings?custody_task=done", {"id": t["id"], "ref": ref} if ref else {"id": t["id"]})
                print("#%s hecho" % t["id"])
            except Exception as e:  # anything unexpected -> an admin does it (Admin > Transfers)
                api(cfg, sec, "/api/listings?custody_task=fail", {"id": t["id"], "error": str(e)[:200]})
                print("#%s fallo: %s" % (t["id"], str(e)[:120]))
        ctx.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
