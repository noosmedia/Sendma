#!/usr/bin/env python3
# Sendma – eigenes Programmfenster (GTK + WebKit), aufgebaut wie Medina und Cleana.
# Startet bei Bedarf den Server-Dienst, merkt sich Größe, Position und „maximiert“.
# Symbol neben der Uhr (wie Cleana): Zahl der ungelesenen Mails, Menü, Schließen = verkleinern.
#   ./sendma-app.py          Fenster öffnen
#   ./sendma-app.py --tray   nur das Symbol neben der Uhr (Fenster bei Klick)
import json
import os
import signal
import subprocess
import sys
import time
import urllib.request

import gi
gi.require_version("Gtk", "3.0")
gi.require_version("Gdk", "3.0")
gi.require_version("WebKit2", "4.1")
from gi.repository import Gdk, Gio, GLib, Gtk, WebKit2  # noqa: E402

try:
    gi.require_version("AyatanaAppIndicator3", "0.1")
    from gi.repository import AyatanaAppIndicator3 as Indicator  # noqa: E402
except (ValueError, ImportError):
    Indicator = None

DIR = os.path.dirname(os.path.dirname(os.path.realpath(__file__)))
PORT = int(os.environ.get("SENDMA_PORT", "7796"))
URL = f"http://127.0.0.1:{PORT}/"
ICON = os.path.join(DIR, "assets", "sendma-icon.svg")
ICON_UNREAD = os.path.join(DIR, "assets", "sendma-icon-unread.svg")
CONFIG = os.path.expanduser(os.environ.get("SENDMA_CONFIG", "~/.config/sendma"))
STATE_FILE = os.path.join(CONFIG, "window.json")
TOKEN_FILE = os.path.join(CONFIG, "token")
LOG = os.path.expanduser("~/.cache/sendma/server.log")
DEFAULT_W, DEFAULT_H = 1440, 920


def token():
    try:
        with open(TOKEN_FILE) as f:
            return f.read().strip()
    except Exception:
        return ""


def api(path, method="GET", body=None, timeout=4):
    req = urllib.request.Request(URL + "api" + path, method=method,
                                 data=json.dumps(body).encode() if body is not None else None,
                                 headers={"Cookie": f"sendma_t={token()}", "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode() or "{}")


def server_ok():
    try:
        with urllib.request.urlopen(URL + "api/ping", timeout=2) as r:
            return r.status == 200
    except Exception:
        return False


def ensure_server():
    if server_ok():
        return True
    # bevorzugt als Benutzerdienst (läuft unabhängig vom Fenster, startet bei Absturz neu)
    if subprocess.run(["systemctl", "--user", "cat", "sendma.service"], capture_output=True).returncode == 0:
        subprocess.run(["systemctl", "--user", "start", "sendma.service"], capture_output=True)
    else:
        os.makedirs(os.path.dirname(LOG), exist_ok=True)
        # Paket (.deb): mitgeliefertes Node unter <Programmordner>/node/bin/node
        node = os.path.join(DIR, "node", "bin", "node")
        if not os.access(node, os.X_OK):
            node = subprocess.run(["bash", "-lc", "command -v node"], capture_output=True, text=True).stdout.strip() or os.path.expanduser("~/.local/bin/node")
        subprocess.Popen([node, os.path.join(DIR, "server", "index.js")], cwd=DIR, stdout=open(LOG, "a"), stderr=subprocess.STDOUT, start_new_session=True)
    for _ in range(75):
        if server_ok():
            return True
        time.sleep(0.2)
    return False


def load_state():
    try:
        with open(STATE_FILE) as f:
            return json.load(f)
    except Exception:
        return {}


def save_state(st):
    st = {**load_state(), **st}  # andere Einträge (z. B. Schreibfenster) behalten
    try:
        os.makedirs(os.path.dirname(STATE_FILE), exist_ok=True)
        tmp = STATE_FILE + ".tmp"
        with open(tmp, "w") as f:
            json.dump(st, f)
        os.replace(tmp, STATE_FILE)
    except Exception:
        pass


def on_screen(x, y, w, h):
    """Liegt das Fenster (zumindest größtenteils) auf einem vorhandenen Bildschirm?"""
    display = Gdk.Display.get_default()
    for i in range(display.get_n_monitors()):
        g = display.get_monitor(i).get_geometry()
        cx, cy = x + w // 2, y + 40
        if g.x <= cx < g.x + g.width and g.y <= cy < g.y + g.height:
            return True
    return False


# Mindestgröße: darunter wird die Oberfläche gequetscht (Knopfleiste im Lesebereich bricht um).
# Maße bei WebKit-Faktor 1. Sendmas 100 % entsprechen Faktor 0,9 (1260 × 684).
MIN_W, MIN_H = 1400, 760


def window_zoom(settings):
    """WebKit-Faktor vom Server, auch beim Start ohne Verbindung wie in zoom.js."""
    try:
        zoom = float(settings.get("zoom"))
        if 0.5 <= zoom <= 2:
            return zoom
    except (TypeError, ValueError):
        pass
    return 0.9


def min_size(zoom):
    """Mindestgröße passend zur Ansichtsgröße, nie größer als der kleinste Bildschirm (Arbeitsfläche)."""
    w, h = round(MIN_W * zoom), round(MIN_H * zoom)
    display = Gdk.Display.get_default()
    for i in range(display.get_n_monitors()):
        a = display.get_monitor(i).get_workarea()
        w, h = min(w, a.width - 40), min(h, a.height - 40)
    return max(w, 800), max(h, 560)


def notify(title, body):
    try:
        subprocess.Popen(["notify-send", "-a", "Sendma", "-i", ICON, title, body], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    except Exception:
        pass


def main():
    start_hidden = "--tray" in sys.argv
    GLib.set_prgname("sendma")
    GLib.set_application_name("Sendma")
    Gdk.set_program_class("Sendma")  # Fensterklasse „Sendma“ → passt zum Startmenü-Eintrag (Symbol in der Taskleiste)
    app = Gtk.Application(application_id="de.noosmedia.sendma", flags=Gio.ApplicationFlags.FLAGS_NONE)
    app.register(None)
    if app.get_is_remote():
        if not start_hidden:
            app.activate()  # Sendma läuft schon → vorhandenes Fenster nach vorne holen
        return 0

    state = {"win": None, "view": None, "quitting": False, "settings": {"tray": True, "closeToTray": True}, "geo": None}
    server_ready = ensure_server()

    def refresh_settings():
        try:
            state["settings"] = api("/settings")
        except Exception:
            pass

    refresh_settings()

    def tray_active():
        return Indicator is not None and state.get("ind") is not None and state["settings"].get("tray", True)

    def build_window():
        st = load_state()
        win = Gtk.ApplicationWindow(application=app, title="Sendma")
        zoom0 = window_zoom(state["settings"])
        mw, mh = min_size(zoom0)
        win.set_size_request(mw, mh)
        try:
            win.set_icon_from_file(ICON)
        except Exception:
            pass

        # zuletzt verwendete Größe/Position; sonst groß und mittig
        w, h = st.get("width", DEFAULT_W), st.get("height", DEFAULT_H)
        win.set_default_size(max(mw, w), max(mh, h))
        if "x" in st and "y" in st and on_screen(st["x"], st["y"], w, h):
            win.move(st["x"], st["y"])
        else:
            win.set_position(Gtk.WindowPosition.CENTER)
        if st.get("maximized"):
            win.maximize()

        ws = WebKit2.Settings()
        ws.set_enable_developer_extras("--dev" in sys.argv)
        ws.set_hardware_acceleration_policy(WebKit2.HardwareAccelerationPolicy.ALWAYS)
        ws.set_enable_smooth_scrolling(True)
        ws.set_enable_fullscreen(True)
        ws.set_enable_webaudio(True)  # Hinweiston bei neuen Mails
        ws.set_javascript_can_access_clipboard(True)
        # Links aus E-Mails (target=_blank) kommen über on_create/on_policy und werden im normalen Browser geöffnet
        ws.set_javascript_can_open_windows_automatically(True)
        ws.set_enable_back_forward_navigation_gestures(False)
        # Ansichtsgröße: die Oberfläche meldet den Zoom-Wert, das Fenster stellt ihn ein (wie Strg+/- in Chrome)
        ucm = WebKit2.UserContentManager()
        ucm.register_script_message_handler("sendma")

        def on_msg(_m, js_result):
            try:
                data = json.loads(js_result.get_js_value().to_string())
                if data.get("restart"):
                    GLib.idle_add(restart_app)
                    return
                if data.get("composeWindow"):
                    open_compose_window(str(data["composeWindow"]))
                    return
                if data.get("viewWindow"):
                    open_view_window(str(data["viewWindow"]), str(data.get("title") or "Anhang"))
                    return
                if data.get("mailWindow"):
                    open_mail_window(data["mailWindow"])
                    return
                if data.get("saveAs"):
                    GLib.idle_add(save_attachment_as, win, view, data["saveAs"])
                    return
                if "zoom" in data:
                    z = window_zoom(data)
                    state["settings"]["zoom"] = z
                    view.set_zoom_level(z)
                    win.set_size_request(*min_size(z))
            except Exception:
                pass

        ucm.connect("script-message-received::sendma", on_msg)
        view = WebKit2.WebView.new_with_user_content_manager(ucm)
        view.set_settings(ws)
        view.set_zoom_level(zoom0)
        view.set_background_color(Gdk.RGBA(0.027, 0.024, 0.102, 1))

        def open_external(uri):
            try:
                Gtk.show_uri_on_window(win, uri, Gtk.get_current_event_time())
            except Exception:
                subprocess.Popen(["xdg-open", uri])

        def on_policy(v, decision, dtype):
            if dtype == WebKit2.PolicyDecisionType.NEW_WINDOW_ACTION:
                open_external(decision.get_navigation_action().get_request().get_uri())
                decision.ignore()
                return True
            if dtype == WebKit2.PolicyDecisionType.NAVIGATION_ACTION:
                uri = decision.get_navigation_action().get_request().get_uri()
                # eingebettete Mail-Inhalte (srcdoc) und interne Adressen bleiben in Sendma
                if uri.startswith(("about:", "data:", "blob:")):
                    return False
                if not uri.startswith(f"http://127.0.0.1:{PORT}"):
                    open_external(uri)
                    decision.ignore()
                    return True
            return False

        view.connect("decide-policy", on_policy)

        # window.open() / Links mit target=_blank → im normalen Browser öffnen, kein neues Sendma-Fenster
        def on_create(v, action):
            uri = action.get_request().get_uri()
            if uri and not uri.startswith("about:"):
                open_external(uri)
            return None

        view.connect("create", on_create)
        # Standard-Kontextmenü von WebKit unterdrücken – Sendma zeigt ein eigenes (außer mit --dev)
        view.connect("context-menu", lambda *a: "--dev" not in sys.argv)

        # Größe/Position merken (nur im normalen Zustand, nicht maximiert/Vollbild)
        geo = {"maximized": bool(st.get("maximized")), "fullscreen": False, "width": w, "height": h, "x": st.get("x"), "y": st.get("y"),
               "trayHint": bool(st.get("trayHint"))}
        state["geo"] = geo

        def on_configure(widget, event):
            if not geo["maximized"] and not geo["fullscreen"]:
                ww, hh = widget.get_size()
                xx, yy = widget.get_position()
                geo.update(width=ww, height=hh, x=xx, y=yy)
            return False

        def on_state(widget, event):
            s = event.new_window_state
            geo["maximized"] = bool(s & Gdk.WindowState.MAXIMIZED)
            geo["fullscreen"] = bool(s & Gdk.WindowState.FULLSCREEN)
            return False

        def save_geo():
            save_state({k: geo[k] for k in ("width", "height", "x", "y", "maximized", "trayHint") if geo.get(k) is not None})

        def on_delete(widget, event):
            save_geo()
            refresh_settings()
            if tray_active() and state["settings"].get("closeToTray", True) and not state["quitting"]:
                widget.hide()  # nur verstecken – Sendma bleibt neben der Uhr
                if not geo.get("trayHint"):
                    geo["trayHint"] = True
                    save_geo()
                    notify("Sendma läuft im Hintergrund weiter", "Über das Symbol neben der Uhr öffnest du Sendma wieder. Ganz beenden: Rechtsklick auf das Symbol → Beenden.")
                return True
            # kein Symbol neben der Uhr → Schließen beendet Sendma (sonst liefe es unsichtbar weiter)
            GLib.idle_add(app.quit)
            return False

        win.connect("configure-event", on_configure)
        win.connect("window-state-event", on_state)
        win.connect("delete-event", on_delete)

        if server_ready or ensure_server():
            # Zugangsschlüssel (nur für diesen Benutzer lesbar) mitgeben → Server setzt ein Cookie
            t = token()
            view.load_uri(URL + ("?t=" + t if t else ""))
        else:
            view.load_html(
                "<body style='background:#07061a;color:#f4f2ff;font-family:sans-serif;display:grid;place-items:center;height:100vh;margin:0'>"
                "<div style='text-align:center'><h2>Der Sendma-Server konnte nicht gestartet werden.</h2>"
                f"<p>Protokoll: {LOG}</p></div></body>", None)
        win.add(view)
        state["win"] = win
        state["view"] = view
        return win

    # ---------------------------------------------- Eigenes Schreibfenster
    # Neue E-Mail / Antworten öffnen sich in einem eigenen Desktop-Fenster (frei verschiebbar, auch neben Sendma).
    def open_compose_window(key):
        main_win = state["win"]
        z = window_zoom(state["settings"])
        geo = load_state().get("compose", {})
        cw = Gtk.ApplicationWindow(application=app, title="Neue E-Mail")
        try:
            cw.set_icon_from_file(ICON)
        except Exception:
            pass
        cw.set_size_request(round(620 * z), round(520 * z))
        w, h = geo.get("width", round(900 * z)), geo.get("height", round(820 * z))
        cw.set_default_size(w, h)
        if "x" in geo and "y" in geo and on_screen(geo["x"], geo["y"], w, h):
            cw.move(geo["x"], geo["y"])
        elif main_win is not None and main_win.get_visible():
            mx, my = main_win.get_position()
            mw, mh = main_win.get_size()
            cw.move(mx + max(0, (mw - w) // 2), my + max(0, (mh - h) // 2))
        else:
            cw.set_position(Gtk.WindowPosition.CENTER)

        ucm = WebKit2.UserContentManager()
        ucm.register_script_message_handler("sendma")
        view = WebKit2.WebView.new_with_user_content_manager(ucm)
        ws = WebKit2.Settings()
        ws.set_enable_developer_extras("--dev" in sys.argv)
        ws.set_hardware_acceleration_policy(WebKit2.HardwareAccelerationPolicy.ALWAYS)
        ws.set_enable_smooth_scrolling(True)
        ws.set_javascript_can_access_clipboard(True)
        ws.set_enable_back_forward_navigation_gestures(False)
        view.set_settings(ws)
        view.set_zoom_level(z)
        view.set_background_color(Gdk.RGBA(0.027, 0.024, 0.102, 1))
        cgeo = {"width": w, "height": h, "x": geo.get("x"), "y": geo.get("y")}

        def close_compose():
            save_state({"compose": {k: v for k, v in cgeo.items() if v is not None}})
            cw.destroy()

        def on_cmsg(_m, js_result):
            try:
                data = json.loads(js_result.get_js_value().to_string())
            except Exception:
                return
            if data.get("closeWindow"):
                GLib.idle_add(close_compose)
            elif "toMain" in data and state["view"] is not None:
                code = "window.sendmaFromCompose && window.sendmaFromCompose(%s)" % json.dumps(data["toMain"])
                state["view"].run_javascript(code, None, None, None)
            elif data.get("composeWindow"):
                open_compose_window(str(data["composeWindow"]))
            elif "zoom" in data:
                try:
                    zz = float(data["zoom"])
                    if 0.5 <= zz <= 2:
                        view.set_zoom_level(zz)
                except Exception:
                    pass

        ucm.connect("script-message-received::sendma", on_cmsg)

        def open_external(uri):
            try:
                Gtk.show_uri_on_window(cw, uri, Gtk.get_current_event_time())
            except Exception:
                subprocess.Popen(["xdg-open", uri])

        def on_policy(v, decision, dtype):
            if dtype == WebKit2.PolicyDecisionType.NEW_WINDOW_ACTION:
                open_external(decision.get_navigation_action().get_request().get_uri())
                decision.ignore()
                return True
            if dtype == WebKit2.PolicyDecisionType.NAVIGATION_ACTION:
                uri = decision.get_navigation_action().get_request().get_uri()
                if uri.startswith(("about:", "data:", "blob:")):
                    return False
                if not uri.startswith(f"http://127.0.0.1:{PORT}"):
                    open_external(uri)
                    decision.ignore()
                    return True
            return False

        def on_create(v, action):
            uri = action.get_request().get_uri()
            if uri and not uri.startswith("about:"):
                open_external(uri)
            return None

        view.connect("decide-policy", on_policy)
        view.connect("create", on_create)
        view.connect("context-menu", lambda *a: "--dev" not in sys.argv)
        view.connect("notify::title", lambda v, _p: cw.set_title(v.get_title() or "Neue E-Mail"))

        def on_cconf(widget, _e):
            ww, hh = widget.get_size()
            xx, yy = widget.get_position()
            cgeo.update(width=ww, height=hh, x=xx, y=yy)
            return False

        # Fenster-X: erst die Abfrage im Schreibfenster (Weiter bearbeiten / Verwerfen / Als Entwurf speichern)
        def on_cdelete(_w, _e):
            def done(v, res):
                try:
                    ok = v.run_javascript_finish(res).get_js_value().to_boolean()
                except Exception:
                    ok = False
                if not ok:
                    close_compose()
            view.run_javascript("typeof window.sendmaRequestClose === 'function' ? (window.sendmaRequestClose(), true) : false", None, done, None)
            return True

        cw.connect("configure-event", on_cconf)
        cw.connect("delete-event", on_cdelete)
        view.load_uri(URL + "?compose=" + key)
        cw.add(view)
        cw.show_all()
        cw.present()

    # ---------------------------------------------- Speichern-Dialog für Anhänge
    # Fragt nach Ort und Namen (statt still in den Downloads-Ordner), merkt sich den zuletzt gewählten Ordner.
    def save_attachment_as(parent, view, info):
        from urllib.parse import quote
        try:
            mid = int(info.get("m"))
        except Exception:
            return
        part = str(info.get("p") or "")
        name = os.path.basename(str(info.get("n") or "Anhang").replace("\0", "")) or "Anhang"
        dlg = Gtk.FileChooserDialog(title="Anhang speichern", transient_for=parent, action=Gtk.FileChooserAction.SAVE)
        dlg.add_buttons("Abbrechen", Gtk.ResponseType.CANCEL, "Speichern", Gtk.ResponseType.ACCEPT)
        dlg.set_default_response(Gtk.ResponseType.ACCEPT)
        dlg.set_do_overwrite_confirmation(True)
        folder = load_state().get("saveDir") or GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_DOWNLOAD) or os.path.expanduser("~")
        if os.path.isdir(folder):
            dlg.set_current_folder(folder)
        dlg.set_current_name(name)
        resp = dlg.run()
        path = dlg.get_filename() if resp == Gtk.ResponseType.ACCEPT else None
        dlg.destroy()
        if not path:
            return
        result = {"name": os.path.basename(path), "path": path}
        try:
            req = urllib.request.Request(f"{URL}api/messages/{mid}/attachment/{quote(part, safe='')}?download=1",
                                         headers={"Cookie": f"sendma_t={token()}"})
            with urllib.request.urlopen(req, timeout=60) as r:
                data = r.read()
            with open(path, "wb") as f:
                f.write(data)
            save_state({"saveDir": os.path.dirname(path)})
        except Exception as e:
            result = {"error": str(e)}
        try:
            view.run_javascript("window.sendmaSaved && window.sendmaSaved(%s)" % json.dumps(result), None, None, None)
        except Exception:
            pass

    # ---------------------------------------------- Zusatzfenster (PDF-Anhang, einzelne E-Mail)
    # Eigene, frei verschiebbare Desktop-Fenster wie das Schreibfenster.
    def open_child_window(kind, path_query, title, geo_key, size, fixed_zoom=None):
        main_win = state["win"]
        z = window_zoom(state["settings"])
        geo = load_state().get(geo_key, {})
        cw = Gtk.ApplicationWindow(application=app, title=title)
        try:
            cw.set_icon_from_file(ICON)
        except Exception:
            pass
        cw.set_size_request(round(480 * z), round(400 * z))
        w, h = geo.get("width", round(size[0] * z)), geo.get("height", round(size[1] * z))
        cw.set_default_size(w, h)
        if "x" in geo and "y" in geo and on_screen(geo["x"], geo["y"], w, h):
            cw.move(geo["x"], geo["y"])
        elif main_win is not None and main_win.get_visible():
            mx, my = main_win.get_position()
            mw, mh = main_win.get_size()
            cw.move(mx + max(0, (mw - w) // 2), my + max(0, (mh - h) // 2))
        else:
            cw.set_position(Gtk.WindowPosition.CENTER)

        ucm = WebKit2.UserContentManager()
        ucm.register_script_message_handler("sendma")
        view = WebKit2.WebView.new_with_user_content_manager(ucm)
        ws = WebKit2.Settings()
        ws.set_enable_developer_extras("--dev" in sys.argv)
        ws.set_hardware_acceleration_policy(WebKit2.HardwareAccelerationPolicy.ALWAYS)
        ws.set_enable_smooth_scrolling(True)
        ws.set_javascript_can_access_clipboard(True)
        ws.set_enable_back_forward_navigation_gestures(False)
        view.set_settings(ws)
        view.set_zoom_level(fixed_zoom if fixed_zoom else z)
        view.set_background_color(Gdk.RGBA(0.027, 0.024, 0.102, 1))
        cgeo = {"width": w, "height": h, "x": geo.get("x"), "y": geo.get("y")}

        def close_child():
            save_state({geo_key: {k: v for k, v in cgeo.items() if v is not None}})
            cw.destroy()

        def on_msg(_m, js_result):
            try:
                data = json.loads(js_result.get_js_value().to_string())
            except Exception:
                return
            if data.get("closeWindow"):
                GLib.idle_add(close_child)
            elif data.get("saveAs"):
                GLib.idle_add(save_attachment_as, cw, view, data["saveAs"])
            elif data.get("composeWindow"):
                open_compose_window(str(data["composeWindow"]))
            elif data.get("viewWindow"):
                open_view_window(str(data["viewWindow"]), str(data.get("title") or "Anhang"))
            elif data.get("mailWindow"):
                open_mail_window(data["mailWindow"])
            elif "zoom" in data and not fixed_zoom:
                try:
                    zz = float(data["zoom"])
                    if 0.5 <= zz <= 2:
                        view.set_zoom_level(zz)
                except Exception:
                    pass

        ucm.connect("script-message-received::sendma", on_msg)

        def open_external(uri):
            try:
                Gtk.show_uri_on_window(cw, uri, Gtk.get_current_event_time())
            except Exception:
                subprocess.Popen(["xdg-open", uri])

        def on_policy(v, decision, dtype):
            if dtype == WebKit2.PolicyDecisionType.NEW_WINDOW_ACTION:
                open_external(decision.get_navigation_action().get_request().get_uri())
                decision.ignore()
                return True
            if dtype == WebKit2.PolicyDecisionType.NAVIGATION_ACTION:
                uri = decision.get_navigation_action().get_request().get_uri()
                if uri.startswith(("about:", "data:", "blob:")):
                    return False
                if not uri.startswith(f"http://127.0.0.1:{PORT}"):
                    open_external(uri)
                    decision.ignore()
                    return True
            return False

        def on_create(v, action):
            uri = action.get_request().get_uri()
            if uri and not uri.startswith("about:"):
                open_external(uri)
            return None

        def on_conf(widget, _e):
            if widget.is_maximized():
                return False
            ww, hh = widget.get_size()
            xx, yy = widget.get_position()
            cgeo.update(width=ww, height=hh, x=xx, y=yy)
            return False

        def on_delete(_w, _e):
            save_state({geo_key: {k: v for k, v in cgeo.items() if v is not None}})
            return False

        view.connect("decide-policy", on_policy)
        view.connect("create", on_create)
        view.connect("context-menu", lambda *a: "--dev" not in sys.argv)
        view.connect("notify::title", lambda v, _p: cw.set_title(v.get_title() or title))
        cw.connect("configure-event", on_conf)
        cw.connect("delete-event", on_delete)
        view.load_uri(URL + "?" + path_query)
        cw.add(view)
        cw.show_all()
        cw.present()

    def open_view_window(query, title):
        from urllib.parse import parse_qs, urlencode
        q = parse_qs(query)
        params = {k: q[k][0] for k in ("m", "p", "n", "s", "t") if k in q}  # nur bekannte Felder
        if not params.get("m", "").isdigit():
            return
        # Zoom 1: der PDF-Betrachter von WebKit füllt bei anderem Zoom den Rahmen nicht (gemessen 09.12.2026);
        # die Kopfzeile wird in der Seite selbst auf die Ansichtsgröße gebracht.
        open_child_window("view", "view=1&" + urlencode(params), title, "viewer", (1000, 900), fixed_zoom=1.0)

    def open_mail_window(mid):
        try:
            mid = int(mid)
        except Exception:
            return
        open_child_window("mail", f"mailwin={mid}", "E-Mail", "mailwin", (1000, 900))

    def show_window(*_):
        if state["win"] is None:
            build_window()
        state["win"].show_all()
        state["win"].present()

    def run_js(code, delay=0):
        def go():
            if state["view"] is not None:
                state["view"].run_javascript(code, None, None, None)
            return False
        GLib.timeout_add(delay, go)

    def new_mail(*_):
        fresh = state["win"] is None
        show_window()
        run_js("document.getElementById('compose-btn')?.click()", 1800 if fresh else 50)

    def sync_all(*_):
        try:
            api("/sync", "POST", {})
        except Exception:
            pass

    def quit_all(*_):
        state["quitting"] = True
        if state.get("geo") and state["win"] is not None:
            g = state["geo"]
            save_state({k: g[k] for k in ("width", "height", "x", "y", "maximized", "trayHint") if g.get(k) is not None})
        app.quit()

    def restart_app():
        """Nach einem Update: alles beenden und mit der neuen Version wieder starten."""
        pids = [str(os.getpid())]
        try:
            pids.append(str(int(api("/update")["pid"])))
        except Exception:
            pass
        # warten, bis Fenster und Server beendet sind, sonst würde der alte Server weiter benutzt
        subprocess.Popen(["/bin/sh", "-c", 'f="$1"; shift; for p in "$@"; do while kill -0 "$p" 2>/dev/null; do sleep 0.2; done; done; exec "$f"',
                          "sendma", os.path.join(DIR, "bin", "sendma"), *pids], cwd=os.path.expanduser("~"), start_new_session=True)
        quit_all()
        return False

    def on_activate(*_):
        if state.pop("skip_first", False):
            return  # Start mit --tray: Fenster erst bei Klick aufs Symbol
        show_window()

    app.connect("activate", on_activate)

    # ---------------------------------------------- Symbol neben der Uhr
    if Indicator is not None:
        ind = Indicator.Indicator.new("sendma", ICON, Indicator.IndicatorCategory.COMMUNICATIONS)
        ind.set_title("Sendma")
        menu = Gtk.Menu()
        status_item = Gtk.MenuItem(label="Sendma")
        status_item.set_sensitive(False)
        menu.append(status_item)
        menu.append(Gtk.SeparatorMenuItem())

        def item(label, cb):
            mi = Gtk.MenuItem(label=label)
            mi.connect("activate", cb)
            menu.append(mi)
            return mi

        open_item = item("Sendma öffnen", show_window)
        item("Neue E-Mail", new_mail)
        item("Alle Konten abrufen", sync_all)
        menu.append(Gtk.SeparatorMenuItem())
        item("Beenden", quit_all)
        menu.show_all()
        ind.set_menu(menu)
        ind.set_secondary_activate_target(open_item)  # Mittelklick / Klick öffnet Sendma
        state["ind"] = ind
        last = {"unread": None, "tray": None}

        def refresh_tray():
            refresh_settings()
            on = state["settings"].get("tray", True)
            if on != last["tray"]:
                last["tray"] = on
                ind.set_status(Indicator.IndicatorStatus.ACTIVE if on else Indicator.IndicatorStatus.PASSIVE)
                # Symbol ausgeschaltet und Fenster versteckt → Fenster wieder zeigen, sonst wäre Sendma unerreichbar
                if not on and (state["win"] is None or not state["win"].get_visible()):
                    show_window()
            try:
                n = int(api("/state").get("counts", {}).get("inbox", 0))
            except Exception:
                n = None
            if n is not None and n != last["unread"]:
                last["unread"] = n
                ind.set_icon_full(ICON_UNREAD if n else ICON, f"{n} ungelesen" if n else "Sendma")
                ind.set_label(str(n) if n else "", "999")
                status_item.set_label(f"{n} ungelesene E-Mail{'s' if n != 1 else ''} im Posteingang" if n else "Keine ungelesenen E-Mails")
            return True

        GLib.timeout_add_seconds(1, lambda: (refresh_tray(), False)[1])
        GLib.timeout_add_seconds(10, refresh_tray)

    app.hold()  # weiterlaufen, auch wenn das Fenster versteckt ist
    if start_hidden and Indicator is not None and state["settings"].get("tray", True):
        state["skip_first"] = True
    signal.signal(signal.SIGINT, signal.SIG_DFL)
    return app.run([sys.argv[0]])


if __name__ == "__main__":
    sys.exit(main())
