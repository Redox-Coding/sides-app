#!/usr/bin/env python3
"""Lector del buzón de custodia de Dentro (modo «plus», 4-dic-2026). Zero-AI, solo biblioteca estándar.

Dos proveedores; el modo lo decide el FICHERO DE CREDENCIALES (sin tocar código ni cron):
  - Proton (activo desde el 5-dic): ~/.config/chain-detective/sides/custody-proton.env con PROTON_ADDRESS, IMAP_HOST,
    IMAP_PORT, IMAP_USER, IMAP_PASSWORD. Lee INBOX + Archive + Spam a través de hydroxide (bridge IMAP NO oficial, 127.0.0.1:1143, servicio
    trackers/vigilar_hydroxide.sh). hydroxide no guarda etiquetas propias: el estado de procesados va a un fichero local
    (~/.local/share/sides-privado/custodia-proton-estado.json) por carpeta+UIDVALIDITY+UID y por Message-ID.
    Guía: docs/custodia/proton-buzon.md.
  - Gmail: ~/.config/chain-detective/sides/custody-gmail.env (GMAIL_ADDRESS + GMAIL_APP_PASSWORD), descrito abajo.
  Sin --config se usa el de Proton si existe; si no, el de Gmail; si no hay ninguno, sale en silencio.

Una cuenta de correo GRATIS (Gmail dedicado) recibe todas las entradas en <cuenta>+t-<12 hex>@gmail.com (una dirección por
anuncio: SIDES_CUSTODY_ADDRESS_MODE=plus + SIDES_CUSTODY_MAILBOX en Vercel). Este script, lanzado por cron cada 2 min:
  1. entra por IMAP (imap.gmail.com, contraseña de aplicación) y busca correos nuevos en «Todos» y «Spam»
     (los que aún no llevan ninguna etiqueta dentro-*; solo los de los últimos 30 días);
  2. se queda solo con los que van a una dirección <cuenta>+t-<12 hex>@ (el resto: etiqueta dentro-ignorado, no sale nada);
  3. entrega el correo EN CRUDO al webhook existente /api/custody-inbound/raw con el secreto (x-dentro-secret) y la
     dirección (x-dentro-rcpt). El servidor verifica DKIM por su cuenta; el «Authentication-Results: mx.google.com» que
     Gmail pone arriba es una señal extra (DMARC fail -> revisión), nunca sustituye a nuestra verificación;
  4. etiqueta el correo en Gmail: dentro-procesado (respuesta 200), dentro-error (correo inválido/demasiado grande, o
     20 intentos fallidos). Ante 401/403/404 (secreto o webhook mal) para y no etiqueta nada: se reintentará.

Configuración (fichero privado 600, NUNCA en el repo ni por chat): ~/.config/chain-detective/sides/custody-gmail.env
  GMAIL_ADDRESS=dentro.tickets.custody@gmail.com
  GMAIL_APP_PASSWORD=<16 letras de la contraseña de aplicación>
  DENTRO_INBOUND_URL=https://sides-preview.vercel.app/api/custody-inbound/raw        (opcional; por defecto app de pruebas)
  DENTRO_INBOUND_SECRET_FILE=~/.config/chain-detective/sides/custody-inbound-preview.env (opcional; ese es el defecto)
Sin ese fichero el script termina en silencio (la cuenta aún no existe): el cron puede estar puesto desde ya.

Uso:
  python3 tools/leer_buzon_custodia.py                  una pasada (cron */2 con flock)
  python3 tools/leer_buzon_custodia.py --comprobar      solo prueba la configuración y el login IMAP (no procesa)
  python3 tools/leer_buzon_custodia.py --eml-dir DIR    buzón SIMULADO: los .eml de DIR (etiquetas en DIR/.buzon.json)
  opciones: --config FICHERO · --estado FICHERO · --dry-run (no envía ni etiqueta) · --forzar (ignora la ventana 04:30-04:55)
Nunca imprime la contraseña ni el secreto.
"""
import argparse, datetime as dt, email.parser, email.policy, imaplib, json, os, re, sys, urllib.request, urllib.error

HOME = os.path.expanduser("~")
CONFIG = os.path.join(HOME, ".config/chain-detective/sides/custody-gmail.env")
CONFIG_PROTON = os.path.join(HOME, ".config/chain-detective/sides/custody-proton.env")
ESTADO_PROTON = os.path.join(HOME, ".local/share/sides-privado/custodia-proton-estado.json")
SECRET_FILE = os.path.join(HOME, ".config/chain-detective/sides/custody-inbound-preview.env")
ESTADO = os.path.join(HOME, ".local/share/sides-privado/custodia-gmail-estado.json")
URL_DEFECTO = "https://sides-preview.vercel.app/api/custody-inbound/raw"
L_OK, L_IGN, L_ERR = "dentro-procesado", "dentro-ignorado", "dentro-error"
MAX_BYTES = 4_400_000      # Vercel acepta cuerpos de hasta 4,5 MB
MAX_INTENTOS = 20          # fallos temporales (5xx/red) antes de dejarlo en dentro-error
POR_PASADA = 25            # correos como mucho por pasada (cron cada 2 min)
GMAIL = ("gmail.com", "googlemail.com")
PROTON = ("proton.me", "protonmail.com", "protonmail.ch", "pm.me")  # Proton entrega cualquiera de ellos al mismo buzón
DIAS = 30                  # solo correos de los últimos 30 días


def log(*a):
    print(dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d %H:%M:%S"), *a, flush=True)


def leer_env(path):
    out = {}
    try:
        with open(os.path.expanduser(path), encoding="utf-8") as f:
            for line in f:
                if line.lstrip().startswith("#"):
                    continue
                m = re.match(r"^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$", line)
                if m:
                    out[m.group(1)] = m.group(2).strip('"').strip("'")
    except FileNotFoundError:
        return None
    return out


def en_ventana_reinicio(ahora):
    """04:30-04:55 UTC: el gateway se reinicia a las 04:40; no trabajar en esa ventana."""
    m = ahora.hour * 60 + ahora.minute
    return 4 * 60 + 30 <= m < 4 * 60 + 55


# ------------------------------------------------------------------ direcciones
def normal_local(local, dominio):
    return local.replace(".", "") if dominio in GMAIL else local


def alias_de(raw, buzon):
    """Primera dirección <cuenta>+t-<12 hex>@dominio del buzón en Delivered-To / X-Original-To / To / Cc, o None."""
    local, dom = buzon.lower().split("@")
    h = email.parser.BytesHeaderParser(policy=email.policy.compat32).parsebytes(raw)
    vistos = []
    for k in ("Delivered-To", "X-Original-To", "To", "Cc"):
        for v in h.get_all(k) or []:
            vistos += re.findall(r"[^\s<>\"',;:()]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", str(v))
    for a in vistos:
        a = a.lower()
        m = re.match(r"^([^@+\s]+)\+t-([0-9a-f]{12})@([a-z0-9.-]+)$", a)
        if not m:
            continue
        if dom in GMAIL:
            if m.group(3) in GMAIL and normal_local(m.group(1), dom) == normal_local(local, dom):
                return a
        elif dom in PROTON:
            if m.group(3) in PROTON and m.group(1) == local:
                return a
        elif m.group(3) == dom and m.group(1) == local:
            return a
    return None


# ------------------------------------------------------------------ buzones
class BuzonGmail:
    """Gmail por IMAP con contraseña de aplicación. Etiquetas = X-GM-LABELS; búsqueda = X-GM-RAW."""

    def __init__(self, direccion, password, servidor=None):
        # servidor=(host, puerto) solo en las pruebas (IMAP falso sin TLS en 127.0.0.1); en real siempre Gmail con TLS
        self.im = imaplib.IMAP4(*servidor, timeout=10) if servidor else imaplib.IMAP4_SSL("imap.gmail.com", 993, timeout=40)
        self.im.login(direccion, password)

    def carpetas(self):
        typ, data = self.im.list()
        todos, spam = None, None
        for line in data or []:
            s = line.decode("utf-8", "replace") if isinstance(line, bytes) else str(line)
            m = re.match(r'^\((?P<f>[^)]*)\) "(?P<d>[^"]*)" (?P<n>.+)$', s)
            if not m:
                continue
            nombre = m.group("n").strip()
            nombre = nombre if nombre.startswith('"') else '"' + nombre + '"'
            if "\\All" in m.group("f"):
                todos = nombre
            if "\\Junk" in m.group("f"):
                spam = nombre
        return [c for c in (todos or '"[Gmail]/All Mail"', spam) if c]

    def pendientes(self):
        for lab in (L_OK, L_IGN, L_ERR):
            try:
                self.im.create(lab)
            except Exception:
                pass  # ya existe
        consulta = '"newer_than:30d -label:%s -label:%s -label:%s"' % (L_OK, L_IGN, L_ERR)
        for carpeta in self.carpetas():
            typ, _ = self.im.select(carpeta)
            if typ != "OK":
                continue
            typ, data = self.im.uid("SEARCH", "X-GM-RAW", consulta)
            uids = (data[0] or b"").split() if typ == "OK" and data else []
            for uid in uids:
                typ, d = self.im.uid("FETCH", uid, "(BODY.PEEK[])")
                raw = None
                for part in d or []:
                    if isinstance(part, tuple) and len(part) >= 2:
                        raw = part[1]
                if raw:
                    yield {"clave": "%s:%s" % (carpeta, uid.decode()), "uid": uid, "raw": raw}

    def etiquetar(self, msg, etiqueta):
        typ, _ = self.im.uid("STORE", msg["uid"], "+X-GM-LABELS", "(%s)" % etiqueta)
        if typ != "OK":
            raise RuntimeError("no se pudo etiquetar")

    def cerrar(self):
        try:
            self.im.logout()
        except Exception:
            pass


class BuzonProton:
    """Proton por hydroxide (IMAP plano, SOLO en 127.0.0.1). hydroxide no soporta etiquetas/keywords propias, así que lo
    procesado se apunta en el estado local: "procesados" = {"<carpeta>:<uidvalidity>:<uid>" | "mid:<message-id>": [etiqueta, fecha]}.
    El mismo correo en INBOX y en «All Mail» se reconoce por Message-ID (y el servidor también es idempotente por Message-ID)."""

    LOCAL = ("127.0.0.1", "localhost", "::1")

    def __init__(self, usuario, password, host, puerto, estado):
        if host not in self.LOCAL:
            raise ValueError("IMAP sin TLS solo contra el bridge local")
        self.im = imaplib.IMAP4(host, int(puerto), timeout=90)
        self.im.login(usuario, password)
        self.proc = estado.setdefault("procesados", {})
        limite = (dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=DIAS + 10)).isoformat(timespec="seconds")
        for k in [k for k, v in self.proc.items() if not isinstance(v, list) or len(v) < 2 or v[1] < limite]:
            self.proc.pop(k, None)  # poda: lo que tiene más de 40 días ya no lo devuelve la búsqueda

    def carpetas(self):
        typ, data = self.im.list()
        nombres, spam = [], None
        for line in data or []:
            s = line.decode("utf-8", "replace") if isinstance(line, bytes) else str(line)
            m = re.match(r'^\((?P<f>[^)]*)\) (?:"[^"]*"|NIL) (?P<n>.+)$', s)
            if not m:
                continue
            n = m.group("n").strip().strip('"')
            nombres.append(n)
            if "\\Junk" in m.group("f") or n.lower() == "spam":
                spam = n
        # NO «All Mail»: en Proton incluye Enviados y Borradores (una copia enviada lleva el mismo Message-ID y el mismo To +t-:
        # si llegara antes al webhook, el correo real quedaría como repetido). Bandeja de entrada + Archivo + Spam.
        archivo = next((n for n in nombres if n.lower() == "archive"), None)
        return ['"%s"' % c for c in ("INBOX", archivo, spam) if c]

    def pendientes(self):
        desde = (dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=DIAS)).strftime("%d-%b-%Y")
        for carpeta in self.carpetas():
            typ, _ = self.im.select(carpeta, readonly=True)
            if typ != "OK":
                continue
            uv = (self.im.untagged_responses.get("UIDVALIDITY") or [b"0"])[-1]
            uv = uv.decode() if isinstance(uv, bytes) else str(uv)
            typ, data = self.im.uid("SEARCH", None, "SINCE", desde)
            uids = (data[0] or b"").split() if typ == "OK" and data else []
            for uid in uids:
                clave = "%s:%s:%s" % (carpeta.strip('"'), uv, uid.decode())
                if clave in self.proc:
                    continue
                typ, d = self.im.uid("FETCH", uid, "(BODY.PEEK[])")
                raw = None
                for part in d or []:
                    if isinstance(part, tuple) and len(part) >= 2:
                        raw = part[1]
                if not raw:
                    continue
                h = email.parser.BytesHeaderParser(policy=email.policy.compat32).parsebytes(raw)
                mid = str(h.get("Message-ID") or "").strip().lower()
                if mid and "mid:" + mid in self.proc:
                    self.proc[clave] = self.proc["mid:" + mid]  # mismo correo visto en otra carpeta
                    continue
                yield {"clave": clave, "uid": uid, "mid": mid, "raw": raw}

    def etiquetar(self, msg, etiqueta):
        v = [etiqueta, dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")]
        self.proc[msg["clave"]] = v
        if msg.get("mid"):
            self.proc["mid:" + msg["mid"]] = v

    def cerrar(self):
        try:
            self.im.logout()
        except Exception:
            pass


class BuzonEml:
    """Buzón SIMULADO para pruebas: cada .eml de la carpeta es un correo; las etiquetas van a DIR/.buzon.json."""

    def __init__(self, carpeta):
        self.dir = carpeta
        self.f = os.path.join(carpeta, ".buzon.json")
        self.etq = json.load(open(self.f)) if os.path.exists(self.f) else {}

    def pendientes(self):
        for n in sorted(os.listdir(self.dir)):
            if n.endswith(".eml") and n not in self.etq:
                with open(os.path.join(self.dir, n), "rb") as fh:
                    yield {"clave": n, "raw": fh.read()}

    def etiquetar(self, msg, etiqueta):
        self.etq[msg["clave"]] = etiqueta
        with open(self.f, "w") as fh:
            json.dump(self.etq, fh, indent=1)

    def cerrar(self):
        pass


# ------------------------------------------------------------------ entrega al webhook
SIN_PROXY = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def entregar(url, secreto, raw, rcpt):
    req = urllib.request.Request(url, data=raw, method="POST", headers={
        "content-type": "application/octet-stream", "x-dentro-secret": secreto, "x-dentro-rcpt": rcpt,
        "user-agent": "dentro-custody-mailbox/1"})
    try:
        with SIN_PROXY.open(req, timeout=45) as r:
            return r.status, r.read(4000)
    except urllib.error.HTTPError as e:
        return e.code, e.read(2000)
    except Exception as e:  # red, DNS, timeout
        return 0, type(e).__name__.encode()


def pasada(buzon, direccion, url, secreto, estado, dry=False):
    """Procesa los correos pendientes. -> contadores. SystemExit(2) si el webhook rechaza el secreto o no existe."""
    c = {"enviados": 0, "ignorados": 0, "errores": 0, "reintentar": 0}
    intentos = estado.setdefault("intentos", {})
    for i, msg in enumerate(buzon.pendientes()):
        if i >= POR_PASADA:
            break
        raw, clave = msg["raw"], msg["clave"]
        rcpt = alias_de(raw, direccion)
        if not rcpt:
            c["ignorados"] += 1
            if not dry:
                buzon.etiquetar(msg, L_IGN)
            continue
        if len(raw) > MAX_BYTES:
            log("ERROR correo demasiado grande", len(raw), "bytes ->", rcpt)
            c["errores"] += 1
            if not dry:
                buzon.etiquetar(msg, L_ERR)
            continue
        if dry:
            log("dry-run: enviaría", len(raw), "bytes ->", rcpt)
            c["enviados"] += 1
            continue
        st, cuerpo = entregar(url, secreto, raw, rcpt)
        if st == 200:
            try:
                j = json.loads(cuerpo.decode("utf-8", "replace"))
            except Exception:
                j = {}
            log("ok", rcpt, "->", j.get("verdict"), j.get("reason") or "", "(repetido)" if j.get("duplicate_delivery") else "")
            buzon.etiquetar(msg, L_OK)
            intentos.pop(clave, None)
            c["enviados"] += 1
        elif st in (400, 413):
            log("ERROR webhook", st, "correo inválido ->", rcpt)
            buzon.etiquetar(msg, L_ERR)
            c["errores"] += 1
        elif st in (401, 403, 404):
            log("ERROR webhook", st, "(secreto o URL mal / custodia apagada): paro sin etiquetar")
            raise SystemExit(2)
        else:
            n = intentos.get(clave, 0) + 1
            intentos[clave] = n
            log("reintentar", rcpt, "estado", st, "intento", n)
            if n >= MAX_INTENTOS:
                buzon.etiquetar(msg, L_ERR)
                intentos.pop(clave, None)
                c["errores"] += 1
            else:
                c["reintentar"] += 1
    return c


def main(argv=None):
    ap = argparse.ArgumentParser(description="Lector del buzón de custodia de Dentro (zero-AI)")
    ap.add_argument("--config", help="credenciales (por defecto custody-proton.env si existe, si no custody-gmail.env)")
    ap.add_argument("--estado", help="estado local (por defecto uno por proveedor)")
    ap.add_argument("--eml-dir")
    ap.add_argument("--buzon", help="con --eml-dir: dirección del buzón simulado")
    ap.add_argument("--url")
    ap.add_argument("--comprobar", action="store_true")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--forzar", action="store_true")
    ap.add_argument("--ahora", help="pruebas: hora UTC HH:MM")
    a = ap.parse_args(argv)

    ahora = dt.datetime.now(dt.timezone.utc)
    if a.ahora:
        hh, mm = map(int, a.ahora.split(":"))
        ahora = ahora.replace(hour=hh, minute=mm)
    if en_ventana_reinicio(ahora) and not a.forzar:
        return 0

    if not a.config:
        a.config = CONFIG_PROTON if os.path.exists(CONFIG_PROTON) else CONFIG
    cfg = leer_env(a.config)
    proton = bool(cfg and cfg.get("PROTON_ADDRESS"))
    if not a.estado:
        a.estado = ESTADO_PROTON if proton else ESTADO
    if cfg is None and not a.eml_dir:
        if a.comprobar:
            log("sin cuenta todavía: falta", a.config)
            return 1
        return 0  # la cuenta aún no existe: silencio
    if cfg is not None and (os.stat(os.path.expanduser(a.config)).st_mode & 0o077):
        log("ERROR", a.config, "debe tener permisos 600 (chmod 600)")
        return 1
    cfg = cfg or {}
    direccion = (a.buzon or cfg.get("PROTON_ADDRESS") or cfg.get("GMAIL_ADDRESS") or "dentro.sample.mailbox@example.com").strip().lower()
    url = a.url or cfg.get("DENTRO_INBOUND_URL") or URL_DEFECTO
    sec_env = leer_env(cfg.get("DENTRO_INBOUND_SECRET_FILE") or SECRET_FILE) or {}
    secreto = cfg.get("DENTRO_INBOUND_SECRET") or sec_env.get("SIDES_CUSTODY_INBOUND_SECRET") or ""
    if not re.match(r"^[a-z0-9][a-z0-9._-]*@[a-z0-9.-]+\.[a-z]{2,}$", direccion):
        log("ERROR PROTON_ADDRESS/GMAIL_ADDRESS no válida (sin «+», solo la cuenta)")
        return 1
    if len(secreto) < 24 and not a.dry_run:
        log("ERROR falta el secreto del webhook (SIDES_CUSTODY_INBOUND_SECRET)")
        return 1

    try:
        estado = json.load(open(a.estado)) if os.path.exists(a.estado) else {}
    except Exception:
        estado = {}
    try:
        if a.eml_dir:
            buzon = BuzonEml(a.eml_dir)
        elif proton:
            if not cfg.get("IMAP_USER") or not cfg.get("IMAP_PASSWORD"):
                log("ERROR faltan IMAP_USER / IMAP_PASSWORD en", a.config)
                return 1
            buzon = BuzonProton(cfg["IMAP_USER"], cfg["IMAP_PASSWORD"], cfg.get("IMAP_HOST") or "127.0.0.1",
                                cfg.get("IMAP_PORT") or "1143", estado)
        else:
            pw = (cfg.get("GMAIL_APP_PASSWORD") or "").replace(" ", "")
            if not pw:
                log("ERROR falta GMAIL_APP_PASSWORD en", a.config)
                return 1
            buzon = BuzonGmail(direccion, pw)
    except imaplib.IMAP4.error:
        log("ERROR login IMAP rechazado" + (" (¿hydroxide autenticado? ¿IMAP_PASSWORD = contraseña del bridge?)" if proton else
            " (¿contraseña de aplicación correcta? ¿verificación en 2 pasos activa?)"))
        return 1
    except Exception as e:
        log("ERROR conexión IMAP:", type(e).__name__ + (" (¿está hydroxide escuchando en 127.0.0.1:1143? trackers/vigilar_hydroxide.sh)" if proton else ""))
        return 1

    if a.comprobar:
        try:
            if isinstance(buzon, (BuzonGmail, BuzonProton)):
                log("login IMAP ok (%s) · carpetas:" % ("proton/hydroxide" if proton else "gmail"), ", ".join(buzon.carpetas()))
            n = sum(1 for m in buzon.pendientes() if alias_de(m["raw"], direccion))
        finally:
            buzon.cerrar()
        log("pendientes de custodia:", n, "· webhook:", url, "· secreto:", "sí" if len(secreto) >= 24 else "NO")
        return 0

    codigo = 0
    try:
        c = pasada(buzon, direccion, url, secreto, estado, dry=a.dry_run)
    except SystemExit as e:
        c, codigo = {"parado": True}, int(e.code or 2)
    finally:
        buzon.cerrar()
    estado["ultima"] = ahora.isoformat(timespec="seconds")
    estado["ultimo_resultado"] = c
    if not a.dry_run:
        os.makedirs(os.path.dirname(os.path.abspath(a.estado)), exist_ok=True)
        tmp = a.estado + ".tmp"
        with open(tmp, "w") as fh:
            json.dump(estado, fh, indent=1)
        os.chmod(tmp, 0o600)
        os.replace(tmp, a.estado)
    if any(c.get(k) for k in ("enviados", "errores", "reintentar")):
        log("pasada:", json.dumps(c))
    return codigo


if __name__ == "__main__":
    sys.exit(main())
