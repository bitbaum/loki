"""Load remote-portal.py against a fake Gio bus and read the PipeWire fd."""
import importlib.util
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
