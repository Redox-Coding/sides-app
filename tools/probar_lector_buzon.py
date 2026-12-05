#!/usr/bin/env python3
r"""Pruebas offline del lector del buzón de custodia (tools/leer_buzon_custodia.py). Sin cuenta real, sin red externa:
  · buzón simulado con ficheros .eml (--eml-dir) y un webhook falso en 127.0.0.1 que registra lo que recibe;
  · un servidor IMAP falso (estilo Gmail: \All/\Junk, X-GM-RAW, X-GM-LABELS, literales en FETCH) para la clase BuzonGmail;
  · otro estilo hydroxide (Proton: sin TLS en 127.0.0.1, All Mail/Spam, sin etiquetas) para la clase BuzonProton.
Uso: python3 tools/probar_lector_buzon.py   -> una línea por caso, sale con 1 si alguno falla.
"""
import http.server, importlib.util, json, os, re, secrets, socket, socketserver, subprocess, sys, tempfile, threading

AQUI = os.path.dirname(os.path.abspath(__file__))
LECTOR = os.path.join(AQUI, "leer_buzon_custodia.py")
spec = importlib.util.spec_from_file_location("lector", LECTOR); L = importlib.util.module_from_spec(spec); spec.loader.exec_module(L)
BUZON = "dentro.tickets.custody@gmail.com"
SECRETO = secrets.token_urlsafe(24)
CASOS, MAL = [], 0


def caso(nombre, ok):
    global MAL
    CASOS.append(nombre); MAL += 0 if ok else 1
    print(("ok   " if ok else "FAIL ") + nombre, flush=True)


def eml(to, delivered=None, extra=b"", asunto="Your TOKEN2049 ticket", tam=0):
    cab = []
    if delivered:
        cab.append("Delivered-To: " + delivered)
    cab += ["Authentication-Results: mx.google.com; dkim=pass header.i=@token2049.com; dmarc=pass header.from=token2049.com",
            "From: TOKEN2049 <tickets@token2049.com>", "To: " + to, "Subject: " + asunto,
            "Message-ID: <" + secrets.token_hex(8) + "@token2049.com>", "MIME-Version: 1.0", "Content-Type: text/plain", ""]
    return ("\r\n".join(cab) + "\r\nYou received a ticket transfer for TOKEN2049.\r\n").encode() + extra + (b"x" * tam)


# ---------------------------------------------------------------- webhook falso
class Hook(http.server.BaseHTTPRequestHandler):
    recibidos, respuestas = [], []
    def do_POST(self):
        n = int(self.headers.get("content-length", "0")); body = self.rfile.read(n)
        Hook.recibidos.append({"path": self.path, "secreto": self.headers.get("x-dentro-secret"), "rcpt": self.headers.get("x-dentro-rcpt"),
                               "ct": self.headers.get("content-type"), "body": body})
        st = Hook.respuestas.pop(0) if Hook.respuestas else 200
        if self.headers.get("x-dentro-secret") != SECRETO: st = 401
        out = json.dumps({"ok": st == 200, "verdict": "unmatched", "reason": "unknown_alias"}).encode()
        self.send_response(st); self.send_header("content-type", "application/json"); self.send_header("content-length", str(len(out))); self.end_headers(); self.wfile.write(out)
    def log_message(self, *a): pass


srv = socketserver.ThreadingTCPServer(("127.0.0.1", 0), Hook); srv.daemon_threads = True
threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = "http://127.0.0.1:%d/api/custody-inbound/raw" % srv.server_address[1]

tmp = tempfile.mkdtemp(prefix="buzon-")
cfg = os.path.join(tmp, "custody-gmail.env"); sec = os.path.join(tmp, "secret.env"); est = os.path.join(tmp, "estado.json")
open(sec, "w").write("# prueba\nSIDES_CUSTODY_INBOUND_SECRET=%s\n" % SECRETO)
open(cfg, "w").write("GMAIL_ADDRESS=%s\nGMAIL_APP_PASSWORD=abcd efgh ijkl mnop\nDENTRO_INBOUND_URL=%s\nDENTRO_INBOUND_SECRET_FILE=%s\n" % (BUZON, URL, sec))
os.chmod(cfg, 0o600); os.chmod(sec, 0o600)
d = os.path.join(tmp, "eml"); os.makedirs(d)
A1 = "dentro.tickets.custody+t-0123456789ab@gmail.com"
A2 = "dentrotickets.custody+t-abcdefabcdef@googlemail.com"
files = {
  "01-valido.eml": eml("Seller <" + A1 + ">", delivered=A1),
  "02-puntos-googlemail.eml": eml(A2),
  "03-google-bienvenida.eml": eml(BUZON, asunto="Welcome to Gmail"),
  "04-otra-cuenta.eml": eml("someone.else+t-0123456789ab@gmail.com"),
  "05-sin-t.eml": eml("dentro.tickets.custody+hola@gmail.com"),
  "06-grande.eml": eml("dentro.tickets.custody+t-00000000000f@gmail.com", tam=4_500_000),
  "07-bcc-solo-delivered.eml": eml("undisclosed-recipients:;", delivered="dentro.tickets.custody+t-111111111111@gmail.com"),
  "08-reintento.eml": eml("dentro.tickets.custody+t-222222222222@gmail.com"),
}
for n, b in files.items(): open(os.path.join(d, n), "wb").write(b)
run = lambda *a: L.main(["--config", cfg, "--estado", est, "--eml-dir", d, "--buzon", BUZON, "--forzar"] + list(a))

# ---------------------------------------------------------------- casos del buzón simulado
caso("alias_de: To con nombre, Gmail sin puntos/googlemail, Delivered-To (BCC)", L.alias_de(files["01-valido.eml"], BUZON) == A1 and L.alias_de(files["02-puntos-googlemail.eml"], BUZON) == A2
     and L.alias_de(files["07-bcc-solo-delivered.eml"], BUZON) == "dentro.tickets.custody+t-111111111111@gmail.com")
caso("alias_de: otra cuenta, sin +t-, correo de Google -> None", all(L.alias_de(files[k], BUZON) is None for k in ("03-google-bienvenida.eml", "04-otra-cuenta.eml", "05-sin-t.eml")))
caso("alias_de: buzón de otro dominio exige la cuenta exacta", L.alias_de(eml("box+t-0123456789ab@example.com"), "box@example.com") == "box+t-0123456789ab@example.com"
     and L.alias_de(eml("b.ox+t-0123456789ab@example.com"), "box@example.com") is None)
caso("ventana 04:30-04:55 UTC: no hace nada", L.main(["--config", cfg, "--estado", est, "--eml-dir", d, "--ahora", "04:40"]) == 0 and not Hook.recibidos and not os.path.exists(os.path.join(d, ".buzon.json")))
caso("sin fichero de cuenta: sale 0 en silencio (cron puesto antes de crear el Gmail)", L.main(["--config", os.path.join(tmp, "no-existe.env"), "--estado", est, "--forzar"]) == 0)
os.chmod(cfg, 0o644)
caso("fichero de cuenta con permisos abiertos -> se niega (exige 600)", L.main(["--config", cfg, "--estado", est, "--forzar"]) == 1)
os.chmod(cfg, 0o600)
caso("--dry-run no envía ni etiqueta", run("--dry-run") == 0 and not Hook.recibidos and not os.path.exists(os.path.join(d, ".buzon.json")))
Hook.respuestas = [200, 200, 200, 503]   # el 4.º envío (08-reintento) falla una vez
rc = run()
etq = json.load(open(os.path.join(d, ".buzon.json")))
rec = {r["rcpt"]: r for r in Hook.recibidos}
caso("pasada 1: envía solo los +t- de NUESTRA cuenta (4), en crudo, con secreto y destinatario", rc == 0 and len(Hook.recibidos) == 4
     and rec[A1]["body"] == files["01-valido.eml"] and all(r["secreto"] == SECRETO and r["ct"] == "application/octet-stream" and r["path"].endswith("/custody-inbound/raw") for r in Hook.recibidos))
caso("pasada 1: etiquetas procesado / ignorado / error (grande, sin enviar)", etq.get("01-valido.eml") == "dentro-procesado" and etq.get("02-puntos-googlemail.eml") == "dentro-procesado"
     and etq.get("07-bcc-solo-delivered.eml") == "dentro-procesado" and all(etq.get(k) == "dentro-ignorado" for k in ("03-google-bienvenida.eml", "04-otra-cuenta.eml", "05-sin-t.eml"))
     and etq.get("06-grande.eml") == "dentro-error" and "08-reintento.eml" not in etq)
caso("pasada 1: el 503 queda para reintentar (intentos=1 en el estado)", json.load(open(est))["intentos"].get("08-reintento.eml") == 1)
n0 = len(Hook.recibidos); rc = run(); etq = json.load(open(os.path.join(d, ".buzon.json")))
caso("pasada 2: solo reenvía el pendiente y lo etiqueta; estado limpio", rc == 0 and len(Hook.recibidos) == n0 + 1 and etq.get("08-reintento.eml") == "dentro-procesado" and not json.load(open(est))["intentos"])
n0 = len(Hook.recibidos); caso("pasada 3: nada nuevo -> nada enviado", run() == 0 and len(Hook.recibidos) == n0)
open(os.path.join(d, "09-secreto-malo.eml"), "wb").write(eml("dentro.tickets.custody+t-333333333333@gmail.com"))
open(sec, "w").write("SIDES_CUSTODY_INBOUND_SECRET=%s\n" % ("z" * 30))
rc = run(); etq = json.load(open(os.path.join(d, ".buzon.json")))
caso("secreto incorrecto (401): para con código 2 y NO etiqueta", rc == 2 and "09-secreto-malo.eml" not in etq)
open(sec, "w").write("SIDES_CUSTODY_INBOUND_SECRET=%s\n" % SECRETO)
for i in range(L.MAX_INTENTOS): Hook.respuestas = [500]; run()
etq = json.load(open(os.path.join(d, ".buzon.json")))
caso("20 fallos temporales seguidos -> dentro-error (no reintenta para siempre)", etq.get("09-secreto-malo.eml") == "dentro-error")
out = subprocess.run([sys.executable, LECTOR, "--config", cfg, "--estado", est, "--eml-dir", d, "--buzon", BUZON, "--forzar", "--comprobar"], capture_output=True, text=True)
caso("--comprobar y logs no muestran secreto ni contraseña", out.returncode == 0 and SECRETO not in out.stdout + out.stderr and "abcd" not in out.stdout + out.stderr)


# ---------------------------------------------------------------- IMAP falso estilo Gmail
class Imap(socketserver.StreamRequestHandler):
    msgs = {}  # uid -> {"raw":bytes, "carpeta":str, "labels":set}
    def w(self, s): self.wfile.write(s if isinstance(s, bytes) else s.encode()); self.wfile.flush()
    def handle(self):
        self.w("* OK Gimap ready\r\n"); sel = None
        while True:
            line = self.rfile.readline()
            if not line: return
            t = line.decode().rstrip("\r\n"); tag, cmd, rest = (t.split(" ", 2) + ["", ""])[:3]; C = cmd.upper()
            if C == "CAPABILITY": self.w("* CAPABILITY IMAP4rev1 X-GM-EXT-1 UIDPLUS\r\n%s OK done\r\n" % tag)
            elif C == "LOGIN":
                ok = rest.split(" ", 1)[1].strip('"') == "abcdefghijklmnop"
                self.w("%s OK logged in\r\n" % tag if ok else "%s NO [AUTHENTICATIONFAILED] Invalid credentials\r\n" % tag)
            elif C == "LIST": self.w('* LIST (\\HasNoChildren) "/" "INBOX"\r\n* LIST (\\All \\HasNoChildren) "/" "[Gmail]/Todos"\r\n* LIST (\\HasNoChildren \\Junk) "/" "[Gmail]/Spam"\r\n%s OK done\r\n' % tag)
            elif C == "CREATE": self.w("%s OK done\r\n" % tag)
            elif C == "SELECT": sel = rest.strip('"'); self.w("* %d EXISTS\r\n%s OK [READ-WRITE] done\r\n" % (len(Imap.msgs), tag))
            elif C == "UID":
                sub, arg = (rest.split(" ", 1) + [""])[:2]; S = sub.upper()
                if S == "SEARCH":
                    excl = set(re.findall(r"-label:([\w-]+)", arg))
                    u = [str(k) for k, m in sorted(Imap.msgs.items()) if m["carpeta"] == sel and not (m["labels"] & excl)]
                    self.w("* SEARCH %s\r\n%s OK done\r\n" % (" ".join(u), tag))
                elif S == "FETCH":
                    uid = int(arg.split(" ")[0]); raw = Imap.msgs[uid]["raw"]
                    self.w(("* 1 FETCH (UID %d BODY[] {%d}\r\n" % (uid, len(raw))).encode() + raw + b")\r\n" + ("%s OK done\r\n" % tag).encode())
                elif S == "STORE":
                    uid = int(arg.split(" ")[0]); lab = re.search(r"\(([^)]*)\)", arg).group(1); Imap.msgs[uid]["labels"].add(lab)
                    self.w("* 1 FETCH (UID %d X-GM-LABELS (%s))\r\n%s OK done\r\n" % (uid, lab, tag))
                else: self.w("%s BAD no\r\n" % tag)
            elif C == "LOGOUT": self.w("* BYE\r\n%s OK done\r\n" % tag); return
            else: self.w("%s BAD unknown\r\n" % tag)


isrv = socketserver.ThreadingTCPServer(("127.0.0.1", 0), Imap); isrv.daemon_threads = True
threading.Thread(target=isrv.serve_forever, daemon=True).start()
IP = ("127.0.0.1", isrv.server_address[1])
Imap.msgs = {1: {"raw": files["01-valido.eml"], "carpeta": "[Gmail]/Todos", "labels": set()},
             2: {"raw": files["03-google-bienvenida.eml"], "carpeta": "[Gmail]/Todos", "labels": set()},
             3: {"raw": files["07-bcc-solo-delivered.eml"], "carpeta": "[Gmail]/Spam", "labels": set()},
             4: {"raw": files["02-puntos-googlemail.eml"], "carpeta": "[Gmail]/Todos", "labels": {"dentro-procesado"}}}
try:
    L.BuzonGmail(BUZON, "mala", servidor=IP); caso("IMAP: contraseña mala -> error de login", False)
except L.imaplib.IMAP4.error:
    caso("IMAP: contraseña mala -> error de login", True)
b = L.BuzonGmail(BUZON, "abcdefghijklmnop", servidor=IP)
caso("IMAP: carpetas por bandera \\All y \\Junk (nombres localizados)", b.carpetas() == ['"[Gmail]/Todos"', '"[Gmail]/Spam"'])
Hook.recibidos.clear(); estado = {}
c = L.pasada(b, BUZON, URL, SECRETO, estado); b.cerrar()
caso("IMAP: lee Todos + Spam, literal FETCH íntegro, etiqueta con X-GM-LABELS", c["enviados"] == 2 and c["ignorados"] == 1 and len(Hook.recibidos) == 2
     and Hook.recibidos[0]["body"] == files["01-valido.eml"] and Imap.msgs[1]["labels"] == {"dentro-procesado"} and Imap.msgs[2]["labels"] == {"dentro-ignorado"} and Imap.msgs[3]["labels"] == {"dentro-procesado"})
b = L.BuzonGmail(BUZON, "abcdefghijklmnop", servidor=IP); n0 = len(Hook.recibidos); c = L.pasada(b, BUZON, URL, SECRETO, {}); b.cerrar()
caso("IMAP: segunda pasada no repite nada (las etiquetas excluyen)", len(Hook.recibidos) == n0 and c["enviados"] == 0)


# ---------------------------------------------------------------- 5-dic · Proton por hydroxide (IMAP falso estilo hydroxide)
PBUZON = "getdentro@proton.me"
P1, P2 = "getdentro+t-aaaaaaaaaaaa@proton.me", "getdentro+t-bbbbbbbbbbbb@protonmail.com"
caso("alias_de Proton: proton.me / protonmail.com valen; otra cuenta o sin +t- no", L.alias_de(eml(P1), PBUZON) == P1 and L.alias_de(eml(P2), PBUZON) == P2
     and L.alias_de(eml("otra+t-aaaaaaaaaaaa@proton.me"), PBUZON) is None and L.alias_de(eml("getdentro+hola@proton.me"), PBUZON) is None
     and L.alias_de(eml(P1), BUZON) is None)


class Hydroxide(socketserver.StreamRequestHandler):
    """Como hydroxide: sin TLS, LIST sin banderas especiales salvo nombres, SEARCH sí, STORE de etiquetas NO."""
    msgs = {}      # (carpeta, uid) -> raw
    stores = []
    def w(self, s): self.wfile.write(s if isinstance(s, bytes) else s.encode()); self.wfile.flush()
    def handle(self):
        self.w("* OK [CAPABILITY IMAP4rev1 LITERAL+ SASL-IR CHILDREN UNSELECT MOVE IDLE APPENDLIMIT AUTH=PLAIN] IMAP4rev1 Service Ready\r\n"); sel = None
        while True:
            line = self.rfile.readline()
            if not line: return
            t = line.decode().rstrip("\r\n"); tag, cmd, rest = (t.split(" ", 2) + ["", ""])[:3]; C = cmd.upper()
            if C == "CAPABILITY": self.w("* CAPABILITY IMAP4rev1 LITERAL+ CHILDREN UNSELECT MOVE IDLE\r\n%s OK done\r\n" % tag)
            elif C == "LOGIN":
                ok = rest.split(" ", 1)[1].strip('"') == "bridge-pass-123"
                self.w("%s OK logged in\r\n" % tag if ok else "%s NO Invalid username or password\r\n" % tag)
            elif C == "LIST":
                self.w("".join('* LIST (%s) "/" %s\r\n' % (f, n) for f, n in [("", "INBOX"), ("\\HasNoChildren", '"All Mail"'), ("\\HasNoChildren", "Archive"),
                       ("\\Drafts", "Drafts"), ("\\Sent", "Sent"), ("\\HasNoChildren", "Spam"), ("\\Trash", "Trash")]) + "%s OK done\r\n" % tag)
            elif C in ("SELECT", "EXAMINE"):
                sel = rest.strip('"'); n = sum(1 for k in Hydroxide.msgs if k[0] == sel)
                self.w("* %d EXISTS\r\n* OK [UIDVALIDITY 7] ok\r\n%s OK [READ-ONLY] done\r\n" % (n, tag))
            elif C == "UID":
                sub, arg = (rest.split(" ", 1) + [""])[:2]; S = sub.upper()
                if S == "SEARCH":
                    u = [str(k[1]) for k in sorted(Hydroxide.msgs) if k[0] == sel]
                    self.w("* SEARCH %s\r\n%s OK done\r\n" % (" ".join(u), tag))
                elif S == "FETCH":
                    uid = int(arg.split(" ")[0]); raw = Hydroxide.msgs[(sel, uid)]
                    self.w(("* 1 FETCH (UID %d BODY[] {%d}\r\n" % (uid, len(raw))).encode() + raw + b")\r\n" + ("%s OK done\r\n" % tag).encode())
                else:
                    Hydroxide.stores.append(t); self.w("%s NO not supported\r\n" % tag)
            elif C == "LOGOUT": self.w("* BYE\r\n%s OK done\r\n" % tag); return
            else: self.w("%s BAD unknown\r\n" % tag)


hsrv = socketserver.ThreadingTCPServer(("127.0.0.1", 0), Hydroxide); hsrv.daemon_threads = True
threading.Thread(target=hsrv.serve_forever, daemon=True).start()
HP = hsrv.server_address[1]
m1, m2, m3 = eml(P1), eml(P2, asunto="spam-filed ticket"), eml(PBUZON, asunto="Welcome to Proton")
Hydroxide.msgs = {("INBOX", 1): m1, ("INBOX", 2): m3, ("Spam", 1): m2, ("All Mail", 1): m1, ("Spam", 2): m1, ("Sent", 1): eml("getdentro+t-dddddddddddd@proton.me")}  # m1 repetido en Spam; Sent no se lee
try:
    L.BuzonProton("getdentro", "bridge-pass-123", "10.0.0.1", HP, {}); caso("Proton: IMAP sin TLS solo contra 127.0.0.1", False)
except ValueError:
    caso("Proton: IMAP sin TLS solo contra 127.0.0.1", True)
try:
    L.BuzonProton("getdentro", "mala", "127.0.0.1", HP, {}); caso("Proton: contraseña del bridge mala -> error de login", False)
except L.imaplib.IMAP4.error:
    caso("Proton: contraseña del bridge mala -> error de login", True)
pest = {}
b = L.BuzonProton("getdentro", "bridge-pass-123", "127.0.0.1", HP, pest)
caso("Proton: carpetas = INBOX + Archive + Spam (nunca All Mail/Sent/Drafts: la copia enviada lleva el mismo Message-ID)", b.carpetas() == ['"INBOX"', '"Archive"', '"Spam"'])
Hook.recibidos.clear()
c = L.pasada(b, PBUZON, URL, SECRETO, pest); b.cerrar()
caso("Proton: envía los +t- (INBOX y Spam), el repetido por Message-ID una sola vez, ignora el resto, no lee Sent; nunca STORE",
     c["enviados"] == 2 and c["ignorados"] == 1 and len(Hook.recibidos) == 2 and {r["rcpt"] for r in Hook.recibidos} == {P1, P2}
     and Hook.recibidos[0]["body"] == m1 and not Hydroxide.stores and pest["procesados"].get("INBOX:7:2", [""])[0] == "dentro-ignorado")
b = L.BuzonProton("getdentro", "bridge-pass-123", "127.0.0.1", HP, pest); n0 = len(Hook.recibidos); c = L.pasada(b, PBUZON, URL, SECRETO, pest); b.cerrar()
caso("Proton: segunda pasada no repite nada (estado local por carpeta+UIDVALIDITY+UID y Message-ID)", len(Hook.recibidos) == n0 and c["enviados"] == 0)
pcfg = os.path.join(tmp, "custody-proton.env"); pest_f = os.path.join(tmp, "estado-proton.json")
open(pcfg, "w").write("PROTON_ADDRESS=%s\nIMAP_HOST=127.0.0.1\nIMAP_PORT=%d\nIMAP_USER=getdentro\nIMAP_PASSWORD=bridge-pass-123\nDENTRO_INBOUND_URL=%s\nDENTRO_INBOUND_SECRET_FILE=%s\n" % (PBUZON, HP, URL, sec))
os.chmod(pcfg, 0o600)
Hydroxide.msgs[("Archive", 3)] = eml("getdentro+t-cccccccccccc@proton.me"); n0 = len(Hook.recibidos)
rc = L.main(["--config", pcfg, "--estado", pest_f, "--forzar"])
caso("Proton: el modo lo decide el fichero (PROTON_ADDRESS) -> lee por hydroxide y guarda estado 600", rc == 0 and len(Hook.recibidos) == n0 + 3
     and os.stat(pest_f).st_mode & 0o077 == 0 and "Archive:7:3" in json.load(open(pest_f))["procesados"])
out = subprocess.run([sys.executable, LECTOR, "--config", pcfg, "--estado", pest_f, "--forzar", "--comprobar"], capture_output=True, text=True)
caso("Proton: --comprobar dice proton/hydroxide y no muestra la contraseña del bridge", out.returncode == 0 and "proton/hydroxide" in out.stdout and "bridge-pass-123" not in out.stdout + out.stderr)

print("%d/%d" % (len(CASOS) - MAL, len(CASOS)))
sys.exit(1 if MAL else 0)
