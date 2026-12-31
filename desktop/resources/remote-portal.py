#!/usr/bin/env python3
"""Wayland RemoteDesktop portal: one session, a screen stream, then JSON input."""
import json
import os
import struct
import subprocess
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
stream_size = (0, 0)
stream_pos = (0, 0)
loop = GLib.MainLoop()
pending = {}
frames = os.environ.get("LOKI_PORTAL_FRAMES") == "1"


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
        waiter["answered"] = True
        waiter["loop"].quit()


bus.signal_subscribe(None, REQ, "Response", None, None, Gio.DBusSignalFlags.NONE, on_response)


def wait_request(handle_token):
    path = request_path(handle_token)
    waiter = {"loop": GLib.MainLoop(), "code": 1, "results": {}, "answered": False}
    pending[path] = waiter
    GLib.timeout_add_seconds(120, waiter["loop"].quit)
    waiter["loop"].run()
    return waiter


def stream_info(results):
    streams = results.get("streams") if isinstance(results, dict) else None
    if not streams:
        return 0, (0, 0), (0, 0)
    first = streams[0]
    if not (isinstance(first, (list, tuple)) and first):
        return 0, (0, 0), (0, 0)
    props = first[1] if len(first) > 1 and isinstance(first[1], dict) else {}
    size = props.get("size") or (0, 0)
    pos = props.get("position") or (0, 0)
    return int(first[0]), (int(size[0]), int(size[1])), (int(pos[0]), int(pos[1]))


MODE = "control" if len(sys.argv) < 2 or sys.argv[1] != "view" else "view"
RESTORE = os.environ.get("LOKI_PORTAL_RESTORE", "").strip()
restore_out = ""


def refused(waiter, message):
    # Response code 1 is the person saying no. A wait that ends with no
    # response is the dialog timing out.
    if waiter.get("results") == {} and waiter.get("code") == 1 and not waiter.get("answered"):
        raise RuntimeError("timed-out")
    raise RuntimeError(message)


def control_granted(results):
    return (int(results.get("devices", 0)) & 3) == 3


def start_session():
    global session, stream, stream_size, stream_pos, restore_out
    ht = token + "c"
    if MODE == "view":
        call(SCREEN, "CreateSession", "(a{sv})", ({"session_handle_token": GLib.Variant("s", token + "s"), "handle_token": GLib.Variant("s", ht)},))
    else:
        call(IFACE, "CreateSession", "(a{sv})", ({"session_handle_token": GLib.Variant("s", token + "s"), "handle_token": GLib.Variant("s", ht)},))
    created = wait_request(ht)
    if created["code"] != 0:
        refused(created, "declined")
    session = created["results"].get("session_handle")
    if MODE != "view":
        ht = token + "d"
        device_opts = {
            "types": GLib.Variant("u", 3),
            "handle_token": GLib.Variant("s", ht),
            "persist_mode": GLib.Variant("u", 2),
        }
        if RESTORE:
            device_opts["restore_token"] = GLib.Variant("s", RESTORE)
        call(IFACE, "SelectDevices", "(oa{sv})", (session, device_opts))
        selected = wait_request(ht)
        if selected["code"] != 0:
            refused(selected, "declined")
    ht = token + "s"
    source_opts = {
        "types": GLib.Variant("u", 1),
        "multiple": GLib.Variant("b", False),
        "handle_token": GLib.Variant("s", ht),
    }
    if MODE == "view":
        source_opts["persist_mode"] = GLib.Variant("u", 2)
        if RESTORE:
            source_opts["restore_token"] = GLib.Variant("s", RESTORE)
    call(SCREEN, "SelectSources", "(oa{sv})", (session, source_opts))
    sources = wait_request(ht)
    if sources["code"] != 0:
        refused(sources, "declined")
    ht = token + "e"
    start_iface = SCREEN if MODE == "view" else IFACE
    call(start_iface, "Start", "(osa{sv})", (session, "", {"handle_token": GLib.Variant("s", ht)}))
    started = wait_request(ht)
    if started["code"] != 0:
        refused(started, "declined")
    # A successful Start can grant a subset of the requested devices.
    if MODE == "control" and not control_granted(started["results"]):
        raise RuntimeError("declined")
    stream, stream_size, stream_pos = stream_info(started["results"])
    token_back = started["results"].get("restore_token") if isinstance(started["results"], dict) else None
    if isinstance(token_back, str):
        restore_out = token_back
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


def unix_fd(iface, method, signature, args):
    """A portal fd comes back beside the reply. call_sync returns only the GVariant."""
    reply, fd_list = bus.call_with_unix_fd_list_sync(
        BUS,
        PATH,
        iface,
        method,
        GLib.Variant(signature, args),
        GLib.VariantType.new("(h)"),
        Gio.DBusCallFlags.NONE,
        -1,
        None,
        None,
    )
    if fd_list is None:
        raise RuntimeError("the portal gave no file descriptor")
    index = reply.unpack()[0]
    return fd_list.get(index)


def pipewire_fd():
    return unix_fd(SCREEN, "OpenPipeWireRemote", "(oa{sv})", (session, {}))


def pump_frames():
    if not frames:
        return
    print("Opening PipeWire remote", file=sys.stderr, flush=True)
    fd = pipewire_fd()
    print("Starting GStreamer", file=sys.stderr, flush=True)
    gst = subprocess.Popen(
        [
            "gst-launch-1.0",
            "-q",
            "pipewiresrc",
            "fd=%d" % fd,
            "path=%d" % stream,
            "do-timestamp=true",
            "!",
            "videoconvert",
            "!",
            "jpegenc",
            "!",
            "fdsink",
            "fd=1",
        ],
        stdout=subprocess.PIPE,
        pass_fds=(fd,),
        stdin=subprocess.DEVNULL,
    )

    os.close(fd)

    def copy():
        assert gst.stdout is not None
        buf = b""
        while True:
            chunk = gst.stdout.read1(65536)
            if not chunk:
                print("GStreamer output closed, exit:", gst.wait(), file=sys.stderr, flush=True)
                GLib.idle_add(loop.quit)
                return
            buf += chunk
            while True:
                start = buf.find(b"\xff\xd8")
                end = buf.find(b"\xff\xd9", start + 2) if start >= 0 else -1
                if start < 0 or end < 0:
                    if start > 0:
                        buf = buf[start:]
                    break
                jpeg = buf[start : end + 2]
                buf = buf[end + 2 :]
                sys.stdout.buffer.write(struct.pack(">I", len(jpeg)))
                sys.stdout.buffer.write(jpeg)
                sys.stdout.buffer.flush()

    import threading

    threading.Thread(target=copy, daemon=True).start()


input_tail = bytearray()


def read_input(source, condition):
    # TextIOWrapper.readline can buffer the release behind a press. GLib
    # only wakes for bytes still in the kernel pipe. Drain every complete
    # event from this read and keep a split UTF-8 line for the next one.
    try:
        chunk = os.read(source.fileno(), 65536)
        if not chunk:
            loop.quit()
            return False
        input_tail.extend(chunk)
        lines = input_tail.split(b"\n")
        input_tail[:] = lines.pop()
        if len(input_tail) > 65536:
            raise ValueError("incomplete input")
        for line in lines:
            msg = json.loads(line)
            if msg.get("kind") == "quit":
                loop.quit()
                return False
            if MODE == "control":
                handle(msg)
    except Exception:
        # A closed or revoked portal must stop accepting input immediately.
        sys.stderr.write("Remote input stopped.\n")
        loop.quit()
        return False
    return True


def main():
    start_session()
    ready = {
        "stream": stream,
        "width": stream_size[0],
        "height": stream_size[1],
        "x": stream_pos[0],
        "y": stream_pos[1],
    }
    if restore_out:
        ready["restore"] = restore_out
    sys.stdout.write("metadata " + json.dumps(ready) + "\n")
    sys.stdout.flush()
    # After metadata, stdout is binary only. Never splice status text
    # into a length prefix, even when opening PipeWire itself fails.
    try:
        GLib.io_add_watch(sys.stdin, GLib.IO_IN | GLib.IO_HUP | GLib.IO_ERR, read_input)
        pump_frames()
        loop.run()
    except Exception as exc:
        print("status %s" % exc, file=sys.stderr, flush=True)
        sys.exit(1)


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        sys.stderr.write("%s\n" % exc)
        sys.stdout.write("status %s\n" % exc)
        sys.stdout.flush()
        sys.exit(1)
