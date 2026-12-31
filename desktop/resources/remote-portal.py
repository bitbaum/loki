#!/usr/bin/env python3
"""Screen and input on Wayland for Loki Desktop, through the desktop portal.

Modes
  view      A ScreenCast session: a screen stream, no input.
  control   A RemoteDesktop session: a screen stream, then JSON input on stdin.
  probe     Report whether this computer can produce frames. It asks the
            desktop for nothing and shows no dialog.
  selftest  Run the frame path on a test picture. It needs no desktop.

Standard output
  Before a session exists, at most one line "status <code> [detail]", then exit.
  For a session, one line "metadata {json}" and after it only frames: a 4-byte
  big-endian length, then one JPEG.

Standard error, one line each
  stage <name> <milliseconds since start> [detail]
  capture-error <code> [detail]

Codes: declined, timed-out, no-stream, portal-unavailable, missing-parts,
pipewire, pipeline. Frames, input and restore tokens are never written there.

Frames are encoded inside this process with GStreamer's Python binding. A
stock Kubuntu or Ubuntu desktop has that binding and no gst-launch-1.0, so
the command is only the fallback for a system with the reverse.
"""
import json
import os
import shutil
import struct
import subprocess
import sys
import threading
import time

STARTED = time.monotonic()

try:
    import gi

    gi.require_version("Gio", "2.0")
    from gi.repository import Gio, GLib

    GI_ERROR = None
except Exception as exc:  # no PyGObject: only probe can still answer
    gi = Gio = GLib = None
    GI_ERROR = exc

BUS = "org.freedesktop.portal.Desktop"
PATH = "/org/freedesktop/portal/desktop"
IFACE = "org.freedesktop.portal.RemoteDesktop"
SCREEN = "org.freedesktop.portal.ScreenCast"
REQ = "org.freedesktop.portal.Request"
PROPS = "org.freedesktop.DBus.Properties"

MODES = ("view", "control", "probe", "selftest")
MODE = sys.argv[1] if len(sys.argv) > 1 and sys.argv[1] in MODES else "control"
RESTORE = os.environ.get("LOKI_PORTAL_RESTORE", "").strip()
frames = os.environ.get("LOKI_PORTAL_FRAMES") == "1"

bus = None
token = ""
session = None
stream = 0
stream_size = (0, 0)
stream_pos = (0, 0)
loop = None
pending = {}
restore_out = ""
out = None
sent = 0
failed = False

# The part of the system each element comes from. The names are Loki's own:
# the screen that explains a failure turns them into packages for that system.
IN_PROCESS = (
    ("pipewiresrc", "gst-pipewire"),
    ("queue", "gst-core"),
    ("videoconvert", "gst-base"),
    ("jpegenc", "gst-good"),
    ("appsink", "gst-base"),
)
BY_COMMAND = (
    ("pipewiresrc", "gst-pipewire"),
    ("videoconvert", "gst-base"),
    ("jpegenc", "gst-good"),
    ("fdsink", "gst-core"),
)


class Stopped(Exception):
    """The session cannot start. `code` is one of the codes in the header."""

    def __init__(self, code, detail=""):
        super().__init__(code)
        self.code = code
        self.detail = detail


def one_line(value, limit=200):
    return " ".join(str(value).split())[:limit]


def note(text):
    sys.stderr.write(text + "\n")
    sys.stderr.flush()


def stage(name, detail=""):
    elapsed = int((time.monotonic() - STARTED) * 1000)
    note(("stage %s %d %s" % (name, elapsed, detail)).rstrip())


def capture_error(code, detail=""):
    global failed
    failed = True
    note(("capture-error %s %s" % (code, one_line(detail))).rstrip())


def send_line(text):
    out.write((text + "\n").encode("utf-8"))
    out.flush()


def send_frame(jpeg):
    global sent
    out.write(struct.pack(">I", len(jpeg)))
    out.write(jpeg)
    out.flush()
    sent += 1
    if sent == 1:
        stage("first-frame")


def own_standard_output():
    """Frames own the real standard output. Whatever a library prints to file
    descriptor 1 from here on goes to the log, never into a frame."""
    global out
    out = os.fdopen(os.dup(1), "wb")
    os.dup2(2, 1)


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


def open_bus():
    global bus, token, loop
    bus = Gio.bus_get_sync(Gio.BusType.SESSION, None)
    token = "loki%d" % (GLib.get_monotonic_time() % 100000)
    loop = GLib.MainLoop()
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


def refused(waiter):
    # Response code 1 is the person saying no. A wait that ends with no
    # response is the dialog timing out.
    if waiter.get("results") == {} and waiter.get("code") == 1 and not waiter.get("answered"):
        raise Stopped("timed-out")
    raise Stopped("declined")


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
        refused(created)
    session = created["results"].get("session_handle")
    stage("portal-session")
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
            refused(selected)
        stage("portal-devices")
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
        refused(sources)
    stage("portal-sources")
    ht = token + "e"
    start_iface = SCREEN if MODE == "view" else IFACE
    call(start_iface, "Start", "(osa{sv})", (session, "", {"handle_token": GLib.Variant("s", ht)}))
    started = wait_request(ht)
    if started["code"] != 0:
        refused(started)
    # The person's answer, or the permission saved from an earlier yes.
    stage("portal-start")
    # A successful Start can grant a subset of the requested devices.
    if MODE == "control" and not control_granted(started["results"]):
        raise Stopped("declined")
    stream, stream_size, stream_pos = stream_info(started["results"])
    token_back = started["results"].get("restore_token") if isinstance(started["results"], dict) else None
    if isinstance(token_back, str):
        restore_out = token_back
    if stream <= 0:
        raise Stopped("no-stream", "the portal gave no screen stream")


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


def load_gst():
    """GStreamer inside this process, or None when its Python binding is absent."""
    try:
        gi.require_version("Gst", "1.0")
        from gi.repository import Gst

        Gst.init(None)
        return Gst
    except Exception:
        return None


def command_has(inspector, element):
    try:
        done = subprocess.run(
            [inspector, "--exists", element],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            stdin=subprocess.DEVNULL,
            timeout=30,
        )
        return done.returncode == 0
    except Exception:
        return False


def capture_plan(load=None, which=shutil.which, has=None):
    """How frames are produced on this computer, and what is missing when
    they cannot be: {"path": "in-process" | "command" | None, "missing": [...]}."""
    if GI_ERROR is not None:
        return {"path": None, "missing": ["python-gi"], "gst": None, "launcher": None}
    gst = (load or load_gst)()
    if gst is not None:
        missing = sorted({part for name, part in IN_PROCESS if gst.ElementFactory.find(name) is None})
        return {"path": None if missing else "in-process", "missing": missing, "gst": gst, "launcher": None}
    launcher = which("gst-launch-1.0")
    if not launcher:
        return {"path": None, "missing": ["gst-typelib"], "gst": None, "launcher": None}
    inspector = which("gst-inspect-1.0")
    missing = []
    if inspector:
        missing = sorted({part for name, part in BY_COMMAND if not (has or command_has)(inspector, name)})
    return {"path": None if missing else "command", "missing": missing, "gst": None, "launcher": launcher}


def screen_source(gst, fd, node):
    source = gst.ElementFactory.make("pipewiresrc", "screen")
    source.set_property("fd", fd)
    # `path` takes the node id the portal returned. Its replacement,
    # target-object, takes a name or a serial and would not find this node.
    source.set_property("path", str(node))
    source.set_property("do-timestamp", True)
    return source


def pump_in_process(gst, source, limit=0):
    """source, newest picture only, JPEG, then this process. With `limit`,
    stop after that many frames."""
    pipeline = gst.parse_launch(
        "queue name=newest leaky=downstream max-size-buffers=1 max-size-bytes=0 max-size-time=0"
        " ! videoconvert ! jpegenc"
        " ! appsink name=frames emit-signals=true sync=false max-buffers=1 drop=true"
    )
    pipeline.add(source)
    if not source.link(pipeline.get_by_name("newest")):
        raise RuntimeError("the capture elements did not link")

    def on_sample(sink):
        if limit and sent >= limit:
            return gst.FlowReturn.EOS
        # GstApp's typelib is not on a stock desktop. The action signal is.
        sample = sink.emit("pull-sample")
        if sample is None:
            return gst.FlowReturn.EOS
        buf = sample.get_buffer()
        try:
            send_frame(buf.extract_dup(0, buf.get_size()))
        except (OSError, ValueError):
            # Loki Desktop closed the pipe. There is nobody to tell.
            GLib.idle_add(loop.quit)
            return gst.FlowReturn.EOS
        if limit and sent >= limit:
            GLib.idle_add(loop.quit)
            return gst.FlowReturn.EOS
        return gst.FlowReturn.OK

    def on_error(_bus, message):
        err, _debug = message.parse_error()
        capture_error("pipeline", err.message)
        loop.quit()

    def on_end(_bus, _message):
        if not limit:
            capture_error("pipeline", "the screen stream ended")
        loop.quit()

    pipeline.get_by_name("frames").connect("new-sample", on_sample)
    watch = pipeline.get_bus()
    watch.add_signal_watch()
    watch.connect("message::error", on_error)
    watch.connect("message::eos", on_end)
    if pipeline.set_state(gst.State.PLAYING) == gst.StateChangeReturn.FAILURE:
        pipeline.set_state(gst.State.NULL)
        raise RuntimeError("the capture pipeline did not start")
    stage("pipeline-playing", "in-process")
    return pipeline


def pump_by_command(launcher, fd, node):
    child = subprocess.Popen(
        [
            launcher,
            "-q",
            "pipewiresrc",
            "fd=%d" % fd,
            "path=%d" % node,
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
    stage("pipeline-playing", "command")

    def copy():
        assert child.stdout is not None
        buf = b""
        while True:
            chunk = child.stdout.read1(65536)
            if not chunk:
                capture_error("pipeline", "the capture program stopped with exit %s" % child.wait())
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
                try:
                    send_frame(jpeg)
                except (OSError, ValueError):
                    GLib.idle_add(loop.quit)
                    return

    threading.Thread(target=copy, daemon=True).start()
    return child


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


def run_session():
    own_standard_output()
    if GI_ERROR is not None:
        note("portal unavailable: %s" % one_line(GI_ERROR))
        send_line("status missing-parts python-gi")
        return 2
    plan = {"path": None, "missing": [], "gst": None, "launcher": None}
    if frames:
        plan = capture_plan()
        if plan["path"] is None:
            # Say so before the desktop asks anybody anything: a yes here
            # could not lead to a picture.
            send_line("status missing-parts %s" % ",".join(plan["missing"]))
            return 3
        stage("capture-ready", plan["path"])
    try:
        open_bus()
        start_session()
    except Stopped as stop:
        if stop.detail:
            note(stop.detail)
        send_line("status %s" % stop.code)
        return 1
    except Exception as exc:
        note(one_line(exc))
        send_line("status portal-unavailable")
        return 1
    ready = {
        "stream": stream,
        "width": stream_size[0],
        "height": stream_size[1],
        "x": stream_pos[0],
        "y": stream_pos[1],
    }
    if restore_out:
        ready["restore"] = restore_out
    send_line("metadata " + json.dumps(ready))
    # After metadata, standard output is frames only. Never splice status
    # text into a length prefix, even when opening PipeWire itself fails.
    pipeline = None
    child = None
    try:
        GLib.io_add_watch(sys.stdin, GLib.IO_IN | GLib.IO_HUP | GLib.IO_ERR, read_input)
        if frames:
            try:
                fd = pipewire_fd()
            except Exception as exc:
                capture_error("pipewire", exc)
                return 1
            stage("pipewire-remote")
            if plan["path"] == "in-process":
                pipeline = pump_in_process(plan["gst"], screen_source(plan["gst"], fd, stream))
            else:
                child = pump_by_command(plan["launcher"], fd, stream)
        loop.run()
    except Exception as exc:
        capture_error("pipeline", exc)
    finally:
        if pipeline is not None:
            pipeline.set_state(plan["gst"].State.NULL)
        if child is not None and child.poll() is None:
            child.terminate()
    return 1 if failed else 0


def portal_version(interface):
    """The version of one portal interface, or 0 when the desktop does not offer it."""
    try:
        reply = bus.call_sync(
            BUS,
            PATH,
            PROPS,
            "Get",
            GLib.Variant("(ss)", (interface, "version")),
            None,
            Gio.DBusCallFlags.NONE,
            3000,
            None,
        )
        return int(reply.unpack()[0])
    except Exception:
        return 0


def run_probe():
    global bus
    plan = capture_plan()
    report = {
        "ok": plan["path"] is not None,
        "path": plan["path"],
        "missing": plan["missing"],
        "screencast": 0,
        "remote": 0,
    }
    if GI_ERROR is None:
        try:
            bus = Gio.bus_get_sync(Gio.BusType.SESSION, None)
            report["screencast"] = portal_version(SCREEN)
            report["remote"] = portal_version(IFACE)
        except Exception:
            pass
    sys.stdout.write(json.dumps(report) + "\n")
    sys.stdout.flush()
    return 0


def run_selftest():
    global loop
    plan = capture_plan()
    if plan["path"] != "in-process":
        note(
            "selftest: frames are not encoded in this process here (path %s, missing %s)"
            % (plan["path"], ",".join(plan["missing"]) or "nothing")
        )
        return 1
    gst = plan["gst"]
    source = gst.ElementFactory.make("videotestsrc", "screen")
    if source is None:
        note("selftest: no test picture source")
        return 1
    # Live, like a screen: frames arrive at their own pace.
    source.set_property("is-live", True)
    source.set_property("num-buffers", 90)
    own_standard_output()
    loop = GLib.MainLoop()

    def too_slow():
        capture_error("pipeline", "no three frames within 30 seconds")
        loop.quit()
        return False

    GLib.timeout_add_seconds(30, too_slow)
    pipeline = pump_in_process(gst, source, limit=3)
    loop.run()
    pipeline.set_state(gst.State.NULL)
    return 0 if sent >= 3 and not failed else 1


def main():
    if MODE == "probe":
        return run_probe()
    if MODE == "selftest":
        return run_selftest()
    return run_session()


if __name__ == "__main__":
    sys.exit(main())
