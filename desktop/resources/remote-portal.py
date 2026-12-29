#!/usr/bin/env python3
"""Wayland RemoteDesktop portal: one session, a screen stream, then JSON input."""
import json
import sys

try:
    import gi
    gi.require_version("Gio", "2.0")
    from gi.repository import Gio, GLib
except Exception as exc:
    sys.stderr.write("portal unavailable: %s\n" % exc)
    sys.exit(2)

BUS = "org.freedesktop.portal.Desktop"
PATH = "/org/freedesktop/portal/desktop"
IFACE = "org.freedesktop.portal.RemoteDesktop"
SCREEN = "org.freedesktop.portal.ScreenCast"
REQ = "org.freedesktop.portal.Request"

bus = Gio.bus_get_sync(Gio.BusType.SESSION, None)
token = "loki%d" % (GLib.get_monotonic_time() % 100000)
session = None
stream = 0
loop = GLib.MainLoop()
pending = {}


def request_path(handle_token):
    sender = bus.get_unique_name()[1:].replace(".", "_")
    return "/org/freedesktop/portal/desktop/request/%s/%s" % (sender, handle_token)


def call(iface, method, signature, args):
    return bus.call_sync(BUS, PATH, iface, method, GLib.Variant(signature, args), None, Gio.DBusCallFlags.NONE, -1, None)


def on_response(conn, sender, path, iface, signal, params):
    code, results = params.unpack()
    waiter = pending.pop(path, None)
    if waiter:
        waiter["code"] = code
        waiter["results"] = results
        waiter["loop"].quit()


bus.signal_subscribe(None, REQ, "Response", None, None, Gio.DBusSignalFlags.NONE, on_response)


def wait_request(handle_token):
    path = request_path(handle_token)
    waiter = {"loop": GLib.MainLoop(), "code": 1, "results": {}}
    pending[path] = waiter
    GLib.timeout_add_seconds(120, waiter["loop"].quit)
    waiter["loop"].run()
    return waiter


def stream_id(results):
    streams = results.get("streams") if isinstance(results, dict) else None
    if not streams:
        return 0
    first = streams[0]
    if isinstance(first, (list, tuple)) and first:
        return int(first[0])
    return 0


def start_session():
    global session, stream
    ht = token + "c"
    call(IFACE, "CreateSession", "(a{sv})", ({"session_handle_token": GLib.Variant("s", token + "s"), "handle_token": GLib.Variant("s", ht)},))
    created = wait_request(ht)
    if created["code"] != 0:
        raise RuntimeError("the computer did not allow remote control")
    session = created["results"].get("session_handle")
    ht = token + "d"
    call(
        IFACE,
        "SelectDevices",
        "(oa{sv})",
        (session, {"types": GLib.Variant("u", 3), "handle_token": GLib.Variant("s", ht)}),
    )
    selected = wait_request(ht)
    if selected["code"] != 0:
        raise RuntimeError("the computer did not allow keyboard and mouse")
    ht = token + "s"
    call(
        SCREEN,
        "SelectSources",
        "(oa{sv})",
        (
            session,
            {
                "types": GLib.Variant("u", 1),
                "multiple": GLib.Variant("b", False),
                "handle_token": GLib.Variant("s", ht),
            },
        ),
    )
    sources = wait_request(ht)
    if sources["code"] != 0:
        raise RuntimeError("the computer did not share a screen for control")
    ht = token + "e"
    call(IFACE, "Start", "(osa{sv})", (session, "", {"handle_token": GLib.Variant("s", ht)}))
    started = wait_request(ht)
    if started["code"] != 0:
        raise RuntimeError("remote control was not allowed")
    stream = stream_id(started["results"])
    if stream <= 0:
        raise RuntimeError("the portal gave no screen stream")


def notify(method, signature, args):
    bus.call_sync(BUS, PATH, IFACE, method, GLib.Variant(signature, args), None, Gio.DBusCallFlags.NONE, -1, None)


def handle(msg):
    kind = msg.get("kind")
    if kind == "move":
        notify("NotifyPointerMotionAbsolute", "(oa{sv}udd)", (session, {}, stream, float(msg["x"]), float(msg["y"])))
    elif kind in ("down", "up", "tap"):
        button = {"left": 272, "right": 273, "middle": 274}.get(msg.get("button") or "left", 272)
        notify("NotifyPointerMotionAbsolute", "(oa{sv}udd)", (session, {}, stream, float(msg["x"]), float(msg["y"])))
        if kind == "tap":
            notify("NotifyPointerButton", "(oa{sv}iu)", (session, {}, button, 1))
            notify("NotifyPointerButton", "(oa{sv}iu)", (session, {}, button, 0))
        else:
            notify("NotifyPointerButton", "(oa{sv}iu)", (session, {}, button, 1 if kind == "down" else 0))
    elif kind == "scroll":
        notify("NotifyPointerAxis", "(oa{sv}dd)", (session, {}, float(msg.get("dx") or 0), float(msg.get("dy") or 0)))
    elif kind == "key":
        notify("NotifyKeyboardKeysym", "(oa{sv}iu)", (session, {}, int(msg["keysym"]), 1 if msg.get("down", True) else 0))
    elif kind == "quit":
        loop.quit()


def main():
    start_session()
    sys.stdout.write("ready\n")
    sys.stdout.flush()

    def read_line():
        line = sys.stdin.readline()
        if not line:
            loop.quit()
            return False
        try:
            handle(json.loads(line))
        except Exception as exc:
            sys.stderr.write("%s\n" % exc)
        return True

    GLib.io_add_watch(sys.stdin, GLib.IO_IN, lambda *_: read_line())
    loop.run()


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        sys.stderr.write("%s\n" % exc)
        sys.exit(1)
