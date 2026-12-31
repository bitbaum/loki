"""Load remote-portal.py against a fake Gio bus: the PipeWire fd, input, and
how it decides where frames are encoded."""
import importlib.util
import io
import struct
import sys
import types

calls = []


class FakeFdList:
    def get(self, index):
        if index != 7:
            raise AssertionError("fd index %s" % index)
        return 42


class FakeReply:
    def unpack(self):
        return (7,)

    def get_unix_fd_list(self):
        raise AttributeError("call_sync returns only a GVariant")


class FakeBus:
    def get_unique_name(self):
        return ":1.9"

    def signal_subscribe(self, *args, **kwargs):
        return 1

    def call_sync(self, *args, **kwargs):
        raise AssertionError("a file descriptor must not be read from call_sync")

    def call_with_unix_fd_list_sync(self, *args):
        calls.append(args)
        return FakeReply(), FakeFdList()


class FakeVariant:
    def __init__(self, signature, args):
        self.signature = signature
        self.args = args


class FakeVariantType:
    @staticmethod
    def new(signature):
        return signature


gio = types.ModuleType("gi.repository.Gio")
gio.BusType = types.SimpleNamespace(SESSION=1)
gio.DBusCallFlags = types.SimpleNamespace(NONE=0)
gio.DBusSignalFlags = types.SimpleNamespace(NONE=0)
gio.bus_get_sync = lambda *args, **kwargs: FakeBus()

glib = types.ModuleType("gi.repository.GLib")
glib.Variant = FakeVariant
glib.VariantType = FakeVariantType
glib.get_monotonic_time = lambda: 1
glib.MainLoop = object
glib.timeout_add_seconds = lambda *args, **kwargs: 1
glib.IO_IN = 1
glib.io_add_watch = lambda *args, **kwargs: 1

repository = types.ModuleType("gi.repository")
repository.Gio = gio
repository.GLib = glib
gi = types.ModuleType("gi")
gi.require_version = lambda *args, **kwargs: None
gi.repository = repository
sys.modules["gi"] = gi
sys.modules["gi.repository"] = repository
sys.modules["gi.repository.Gio"] = gio
sys.modules["gi.repository.GLib"] = glib

spec = importlib.util.spec_from_file_location("remote_portal", "desktop/resources/remote-portal.py")
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
# Loading the file must not touch the session bus: probe and selftest run
# where there is none.
if mod.bus is not None:
    raise SystemExit("the bus was opened at import")
mod.open_bus()
mod.session = "/org/freedesktop/portal/desktop/session/1"
fd = mod.pipewire_fd()
if fd != 42:
    raise SystemExit("expected fd 42, got %r" % fd)
if not calls or calls[0][3] != "OpenPipeWireRemote":
    raise SystemExit("OpenPipeWireRemote was not called with the fd API")
print("remote-portal-fd: ok")

# No next key should be needed to flush a release. Use an actual pipe.
import os
assert mod.control_granted({"devices": 3})
for devices in ({}, {"devices": 1}, {"devices": 2}):
    assert not mod.control_granted(devices)
events = []
mod.MODE = "control"
mod.notify = lambda method, signature, args: events.append((method, args[-1]))
r, w = os.pipe()
with os.fdopen(r, "rb") as source, os.fdopen(w, "wb", buffering=0) as sink:
    sink.write(b'{"kind":"key","keysym":65,"down":true}\n{"kind":"key","keysym":65,"down":false}\n{"ki')
    assert mod.read_input(source, None)
    assert events == [("NotifyKeyboardKeysym", 1), ("NotifyKeyboardKeysym", 0)]
    sink.write(b'nd":"tap","x":2,"y":1}\n')
    assert mod.read_input(source, None)
    assert events[-2:] == [("NotifyPointerButton", 1), ("NotifyPointerButton", 0)]
    mod.MODE = "view"
    events.clear()
    sink.write(b'{"kind":"tap","x":2,"y":1}\n')
    assert mod.read_input(source, None)
    assert not events

# Frames are encoded in this process when GStreamer's Python binding is there.
# The gst-launch-1.0 command is the fallback, never a requirement: a stock
# Kubuntu has the binding and not the command.


class FakeFactory:
    present = set()

    @staticmethod
    def find(name):
        return object() if name in FakeFactory.present else None


fake_gst = types.SimpleNamespace(ElementFactory=FakeFactory)
everything = {"pipewiresrc", "queue", "videoconvert", "jpegenc", "appsink", "fdsink"}
nowhere = lambda name: None
launcher_only = lambda name: "/usr/bin/" + name

FakeFactory.present = set(everything)
plan = mod.capture_plan(load=lambda: fake_gst, which=nowhere)
assert plan["path"] == "in-process" and plan["missing"] == [], plan

FakeFactory.present = everything - {"pipewiresrc"}
plan = mod.capture_plan(load=lambda: fake_gst, which=launcher_only)
assert plan["path"] is None and plan["missing"] == ["gst-pipewire"], plan

FakeFactory.present = everything - {"jpegenc", "appsink"}
plan = mod.capture_plan(load=lambda: fake_gst, which=nowhere)
assert plan["path"] is None and plan["missing"] == ["gst-base", "gst-good"], plan

plan = mod.capture_plan(load=lambda: None, which=launcher_only, has=lambda inspector, name: True)
assert plan["path"] == "command" and plan["launcher"] == "/usr/bin/gst-launch-1.0", plan

plan = mod.capture_plan(load=lambda: None, which=launcher_only, has=lambda inspector, name: name != "jpegenc")
assert plan["path"] is None and plan["missing"] == ["gst-good"], plan

plan = mod.capture_plan(load=lambda: None, which=nowhere)
assert plan["path"] is None and plan["missing"] == ["gst-typelib"], plan

# One frame is a 4-byte big-endian length and the JPEG, nothing else.
mod.out = io.BytesIO()
mod.note = lambda text: None
jpeg = b"\xff\xd8picture\xff\xd9"
mod.send_frame(jpeg)
mod.send_frame(jpeg)
assert mod.out.getvalue() == (struct.pack(">I", len(jpeg)) + jpeg) * 2
assert mod.sent == 2

# No answer is a timeout. An answer that is not yes is a no.
for waiter, code in (
    ({"results": {}, "code": 1, "answered": False}, "timed-out"),
    ({"results": {}, "code": 1, "answered": True}, "declined"),
    ({"results": {}, "code": 2, "answered": True}, "declined"),
):
    try:
        mod.refused(waiter)
    except mod.Stopped as stop:
        assert stop.code == code, (waiter, stop.code)
    else:
        raise SystemExit("refused() returned")
print("remote-portal-capture: ok")
