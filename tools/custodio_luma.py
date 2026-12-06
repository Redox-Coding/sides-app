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
5-dic (Redox: NO Gmail): Dentro's Luma account is the PROTON custody mailbox getdentro@proton.me. The code is read through
hydroxide (127.0.0.1:1143, credentials ~/.config/chain-detective/sides/custody-proton.env, the same the mailbox reader uses);
Gmail (custody-gmail.env) only as a fallback if that file is missing. The code is used once, never printed, logged or stored.
The browser profile (cookies) lives in ~/.local/share/sides-privado/luma-perfil (700).

LUMA CLAIM GATE (server SIDES_LUMA_CLAIM_GATE=1): with Proton the transfer email's DKIM can't be checked, so the proof that
the ticket is real is ACCEPTING it on luma.com and SEEING it in Dentro's account. After "Claim" the worker reads the public
event JSON with Dentro's session (api.lu.ma/event/get?event_api_id=<evt>, same call the event page makes): guest_data must
show approval_status "approved" and at least one ticket. Only then it reports done {verified:true, evt}; the server refuses
a claim "done" without it (claim_not_verified / claim_wrong_event) and the task goes to Admin > Transfers.

NOT VERIFIED (no real account yet, Redox 5-dic): the exact buttons/labels of the transfer and claim screens, whether Luma asks a
"Confirm Access" code for transfers (help.luma.com/p/confirming-sensitive-actions lists exports, sign-in changes and payouts),
bot checks on sign-in, and the subject/sender of the transfer email. That is why the default is --simular (prints the plan,
touches nothing). --ejecutar exists for the first supervised run with Redox; every selector below is marked VERIFY.

Config: ~/.config/chain-detective/sides/luma-worker.env (600):
  DENTRO_APP=https://sides-preview.vercel.app
  DENTRO_INBOUND_SECRET_FILE=~/.config/chain-detective/sides/custody-inbound-preview.env
  LUMA_ACCOUNT_EMAIL=getdentro@proton.me
  LUMA_WORKER_ENABLED=1            (without it the script exits in silence, like the mailbox reader)
Usage: python3 custodio_luma.py [--simular | --ejecutar] [--una ID]
       python3 custodio_luma.py --comprobar-sesion   (read-only: GET api.lu.ma/user with Dentro's saved session cookie;
                                                      prints OK + account name, never the cookie. Sign-in: docs/luma.md § 3)
       python3 custodio_luma.py --comprobar-codigo   (read-only: can the worker reach the mailbox and see Luma code emails?
                                                      prints how many, never a code; works with the worker OFF)
"""
import json, os, re, sys, time, urllib.request, urllib.error

CFG = os.path.expanduser("~/.config/chain-detective/sides/luma-worker.env")
PERFIL = os.path.expanduser("~/.local/share/sides-privado/luma-perfil")
# Dentro's Luma session (Playwright storage_state, 600, outside the repo; cookie luma.auth-session-key for .luma.com and .lu.ma).
# 6-dic: no Turnstile token needed. Redox asks for the code at luma.com/signin on his phone and stops at the code screen; the server
# reads the code from the Proton mailbox and signs in (proyectos/sides/tools/luma_entrar_con_codigo.py). The worker reuses it.
SESION = os.path.expanduser("~/.config/chain-detective/sides/luma-session.json")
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
PROTON_ENV = os.path.expanduser("~/.config/chain-detective/sides/custody-proton.env")
GMAIL_ENV = os.path.expanduser("~/.config/chain-detective/sides/custody-gmail.env")
LUMA_CODE_FROM = "support@luma.com"
CODE_RE = re.compile(r"^\s*(\d{6}) is your Luma sign-in code")


def mailbox():
    """IMAP connection to the custody mailbox: Proton through hydroxide (plain IMAP, ONLY on 127.0.0.1) or, if there is no
    Proton file, Gmail over TLS. Same files as tools/leer_buzon_custodia.py; nothing is printed."""
    import imaplib
    p = env_file(PROTON_ENV)
    if p.get("PROTON_ADDRESS"):
        host, port = p.get("IMAP_HOST", "127.0.0.1"), int(p.get("IMAP_PORT", "1143"))
        if host not in ("127.0.0.1", "localhost"):
            raise RuntimeError("hydroxide IMAP must be local")
        M = imaplib.IMAP4(host, port)
        M.login(p.get("IMAP_USER", ""), p.get("IMAP_PASSWORD", ""))
        return M, "proton"
    g = env_file(GMAIL_ENV)
    user, pw = g.get("GMAIL_ADDRESS", ""), (g.get("GMAIL_APP_PASSWORD") or "").replace(" ", "")
    if not user or not pw:
        raise RuntimeError("no custody mailbox credentials")
    M = imaplib.IMAP4_SSL("imap.gmail.com", 993)
    M.login(user, pw)
    return M, "gmail"


def pick_code(headers, since):
    """headers = [(from, subject, date_ts)] oldest first -> the newest Luma sign-in code sent after since, or None."""
    for frm, subj, when in reversed(headers):
        if (frm or "").strip().lower() != LUMA_CODE_FROM:
            continue
        m = CODE_RE.match(subj or "")
        if m and when >= since - 60:
            return m.group(1)
    return None


def recent_headers(M, n=25):
    """last n messages of INBOX (no SEARCH: hydroxide's is limited) -> [(from, subject, ts)], oldest first."""
    import email as em
    import email.utils as eu
    typ, d = M.select("INBOX", readonly=True)
    total = int((d[0] or b"0").decode() or 0) if typ == "OK" else 0
    out = []
    if not total:
        return out
    rng = "%d:%d" % (max(1, total - n + 1), total)
    typ, data = M.fetch(rng, "(BODY.PEEK[HEADER.FIELDS (FROM SUBJECT DATE)])")
    for part in data or []:
        if not isinstance(part, tuple):
            continue
        h = em.message_from_bytes(part[1])
        try:
            dt = eu.parsedate_to_datetime(h.get("Date"))
            if dt.tzinfo is None:  # "-0000" / no zone -> UTC, not the host's local time
                dt = dt.replace(tzinfo=__import__("datetime").timezone.utc)
            when = dt.timestamp()
        except Exception:
            when = 0
        out.append((eu.parseaddr(str(h.get("From", "")))[1], str(h.get("Subject", "")), when))
    return out


def luma_code(cfg, since):
    """6-digit sign-in code from the custody mailbox (subject '<code> is your Luma sign-in code'). Never printed or stored."""
    for _ in range(30):
        M, _kind = mailbox()
        try:
            code = pick_code(recent_headers(M), since)
        finally:
            try:
                M.logout()
            except Exception:
                pass
        if code:
            return code
        time.sleep(4)
    raise RuntimeError("sign-in code did not arrive")

def seen_in_account(page, evt):
    """the ticket is in Dentro's Luma account for THIS event: the public event JSON read with Dentro's session.  # VERIFY
    -> (ok, detail) ; detail never contains names or emails."""
    if not re.match(r"^evt-[A-Za-z0-9]{6,40}$", evt or ""):
        return False, "no_event"
    r = page.request.get("https://api.lu.ma/event/get?event_api_id=" + evt, headers={"accept": "application/json"})
    if not r.ok:
        return False, "http_%s" % r.status
    g = (r.json() or {}).get("guest_data") or {}
    n = len(g.get("event_tickets") or [])
    return (g.get("approval_status") == "approved" and n > 0), "approval=%s tickets=%d" % (g.get("approval_status"), n)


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
        ok, why = seen_in_account(page, t.get("luma_evt"))
        if not ok:
            raise RuntimeError("claim_not_seen_in_account " + why)
        ref = page.url if re.match(r"^https://(luma\.com|lu\.ma)/", page.url) else None
        return {"ref": ref, "verified": True, "evt": t.get("luma_evt")}
    if not t.get("platform_ref"):
        raise RuntimeError("no_event_page")
    page.goto(t["platform_ref"], wait_until="domcontentloaded")
    page.get_by_role("button", name=re.compile("transfer", re.I)).click()               # VERIFY
    page.fill("input[type=email]", t["to_email"])                                        # VERIFY
    page.get_by_role("button", name=re.compile("complete transfer", re.I)).click()      # VERIFY
    page.wait_for_timeout(3000)
    return None


UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
LUMA_DOMINIOS = (".luma.com", ".lu.ma")


def sesion_cookies():
    """Dentro's saved Luma session cookies {name: value} (never printed). 6-dic: the session file holds luma.auth-session-key for
    .luma.com AND .lu.ma (same value) plus a stale Cloudflare __cf_bm; the old check joined everything (key twice + stale __cf_bm)
    and sent no browser user-agent -> Cloudflare answered 403. Here: one value per name, __cf_bm dropped. Falls back to the
    .raw file (600) written by luma_entrar_con_codigo.py. -> dict (empty if there is no session)"""
    out = {}
    for p in (SESION, SESION + ".raw"):
        try:
            if os.stat(p).st_mode & 0o077:
                sys.exit("permisos demasiado abiertos en " + p + " (usa chmod 600)")
            j = json.load(open(p))
        except FileNotFoundError:
            continue
        if isinstance(j, dict) and "cookies" in j:
            pares = [(c.get("name"), c.get("value")) for c in j.get("cookies", [])
                     if "lu.ma" in c.get("domain", "") or "luma.com" in c.get("domain", "")]
        else:
            pares = [(n, v) for n, v in (j or {}).items() if not str(n).startswith("__body_")]
        for n, v in pares:
            if n and v and n != "__cf_bm":
                out.setdefault(n, v)
    return out


def cargar_sesion(ctx):
    """inject Dentro's Luma session cookies into the browser context for BOTH .luma.com and .lu.ma (never printed).
    -> number of cookies added"""
    ck = sesion_cookies()
    cs = [{"name": n, "value": v, "domain": d, "path": "/", "expires": -1, "httpOnly": True, "secure": True, "sameSite": "Lax"}
          for n, v in ck.items() for d in LUMA_DOMINIOS]
    if cs:
        ctx.add_cookies(cs)
    return len(cs)


def luma_user(ck):
    """GET https://api.lu.ma/user with the session cookie (the call luma.com itself makes; /user/profile does not exist -> 400).
    -> (http status, json)"""
    hdr = "; ".join("%s=%s" % (n, v) for n, v in ck.items())
    rq = urllib.request.Request("https://api.lu.ma/user", headers={
        "cookie": hdr, "accept": "application/json", "origin": "https://luma.com", "referer": "https://luma.com/", "user-agent": UA})
    try:
        r = OP.open(rq, timeout=20)
        return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        try:
            return e.code, json.loads(e.read() or b"{}")
        except Exception:
            return e.code, {}


def comprobar_sesion():
    """read-only (works with the worker OFF): is there a saved Luma session and is it signed in as Dentro? Prints no secret."""
    ck = sesion_cookies()
    if not ck.get("luma.auth-session-key"):
        print("sin sesión de Luma guardada (" + SESION + "): falta el inicio de sesión (docs/luma.md § Iniciar sesión)"); return 1
    st, j = luma_user(ck)
    if st != 200:
        print("sesión NO válida: HTTP %s" % st); return 1
    u = j.get("user") or j
    if not (u.get("api_id") or u.get("email") or u.get("name")):
        print("sesión NO válida: /user sin usuario (¿sesión caducada?)"); return 1
    mail = str(u.get("email") or "").lower()
    quien = "de Dentro" if mail == "getdentro@proton.me" or (not mail and u.get("name") == "Dentro") else "OTRA"
    print("OK · sesión válida · cuenta %s · nombre %r" % (quien, u.get("name")))
    return 0 if quien == "de Dentro" else 1


def comprobar_codigo():
    """read-only check of the code path (works with the worker OFF): mailbox reachable + how many Luma code emails it sees."""
    M, kind = mailbox()
    try:
        hs = recent_headers(M)
    finally:
        try:
            M.logout()
        except Exception:
            pass
    n = sum(1 for f, s, _ in hs if (f or "").strip().lower() == LUMA_CODE_FROM and CODE_RE.match(s or ""))
    print("buzón %s accesible · %d mensajes recientes leídos · %d correos de código de Luma (no se muestra ninguno)" % (kind, len(hs), n))
    return 0


def main():
    if "--comprobar-codigo" in sys.argv:
        return comprobar_codigo()
    if "--comprobar-sesion" in sys.argv:
        return comprobar_sesion()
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
        cargar_sesion(ctx)
        page = ctx.new_page()
        for t in tasks:
            if t["status"] != "pending":
                continue
            if api(cfg, sec, "/api/listings?custody_task=working", {"id": t["id"]})[0] != 200:
                continue
            try:
                res = run_task(cfg, t, page)
                body = {"id": t["id"]}
                if isinstance(res, dict):
                    body.update(dict((k, v) for k, v in res.items() if v is not None))
                st, _j = api(cfg, sec, "/api/listings?custody_task=done", body)
                print("#%s %s" % (t["id"], "hecho" if st == 200 else "rechazado por el servidor (HTTP %s)" % st))
            except Exception as e:  # anything unexpected -> an admin does it (Admin > Transfers)
                api(cfg, sec, "/api/listings?custody_task=fail", {"id": t["id"], "error": str(e)[:200]})
                print("#%s fallo: %s" % (t["id"], str(e)[:120]))
        ctx.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
