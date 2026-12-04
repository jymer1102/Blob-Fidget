#!/usr/bin/env python3
"""
Window tracker for Linux (X11 / XWayland). No packages needed: it talks to libX11 through ctypes.

Prints one JSON line about 30 times a second:
  {"aware": true, "down": false, "wins": [[x, y, w, h], ...]}
x/y/w/h are screen pixels. `down` is the left mouse button.

Usage: linux.py [--exclude <xid>]   (the overlay's own window is left out)
"""
import ctypes
import ctypes.util
import json
import sys
import time

EXCLUDE = 0
if "--exclude" in sys.argv:
    try:
        EXCLUDE = int(sys.argv[sys.argv.index("--exclude") + 1])
    except (ValueError, IndexError):
        pass

lib = ctypes.util.find_library("X11")
if not lib:
    print(json.dumps({"error": "libX11 not found"}), flush=True)
    sys.exit(1)
x = ctypes.CDLL(lib)

Window = ctypes.c_ulong


class Attrs(ctypes.Structure):  # XWindowAttributes
    _fields_ = [
        ("x", ctypes.c_int), ("y", ctypes.c_int), ("width", ctypes.c_int), ("height", ctypes.c_int),
        ("border_width", ctypes.c_int), ("depth", ctypes.c_int), ("visual", ctypes.c_void_p),
        ("root", Window), ("cls", ctypes.c_int), ("bit_gravity", ctypes.c_int),
        ("win_gravity", ctypes.c_int), ("backing_store", ctypes.c_int),
        ("backing_planes", ctypes.c_ulong), ("backing_pixel", ctypes.c_ulong),
        ("save_under", ctypes.c_int), ("colormap", ctypes.c_ulong), ("map_installed", ctypes.c_int),
        ("map_state", ctypes.c_int), ("all_event_masks", ctypes.c_long),
        ("your_event_mask", ctypes.c_long), ("do_not_propagate_mask", ctypes.c_long),
        ("override_redirect", ctypes.c_int), ("screen", ctypes.c_void_p),
    ]


x.XOpenDisplay.restype = ctypes.c_void_p
x.XOpenDisplay.argtypes = [ctypes.c_char_p]
x.XDefaultRootWindow.restype = Window
x.XDefaultRootWindow.argtypes = [ctypes.c_void_p]
x.XQueryTree.restype = ctypes.c_int
x.XQueryTree.argtypes = [ctypes.c_void_p, Window, ctypes.POINTER(Window), ctypes.POINTER(Window),
                         ctypes.POINTER(ctypes.POINTER(Window)), ctypes.POINTER(ctypes.c_uint)]
x.XGetWindowAttributes.restype = ctypes.c_int
x.XGetWindowAttributes.argtypes = [ctypes.c_void_p, Window, ctypes.POINTER(Attrs)]
x.XFree.argtypes = [ctypes.c_void_p]
x.XInternAtom.restype = ctypes.c_ulong
x.XInternAtom.argtypes = [ctypes.c_void_p, ctypes.c_char_p, ctypes.c_int]
x.XGetWindowProperty.restype = ctypes.c_int
x.XGetWindowProperty.argtypes = [
    ctypes.c_void_p, Window, ctypes.c_ulong, ctypes.c_long, ctypes.c_long, ctypes.c_int, ctypes.c_ulong,
    ctypes.POINTER(ctypes.c_ulong), ctypes.POINTER(ctypes.c_int), ctypes.POINTER(ctypes.c_ulong),
    ctypes.POINTER(ctypes.c_ulong), ctypes.POINTER(ctypes.c_void_p)]
x.XQueryPointer.restype = ctypes.c_int
x.XQueryPointer.argtypes = [ctypes.c_void_p, Window, ctypes.POINTER(Window), ctypes.POINTER(Window),
                            ctypes.POINTER(ctypes.c_int), ctypes.POINTER(ctypes.c_int),
                            ctypes.POINTER(ctypes.c_int), ctypes.POINTER(ctypes.c_int),
                            ctypes.POINTER(ctypes.c_uint)]

# A window that vanishes mid-query must not kill the process (the default handler exits).
ErrHandler = ctypes.CFUNCTYPE(ctypes.c_int, ctypes.c_void_p, ctypes.c_void_p)
_quiet = ErrHandler(lambda display, event: 0)
x.XSetErrorHandler.argtypes = [ErrHandler]
x.XSetErrorHandler(_quiet)

dpy = x.XOpenDisplay(None)
if not dpy:
    print(json.dumps({"error": "no X11 display (Wayland without XWayland?)"}), flush=True)
    sys.exit(1)
root = x.XDefaultRootWindow(dpy)

A_TYPE = x.XInternAtom(dpy, b"_NET_WM_WINDOW_TYPE", 0)
A_DESKTOP = x.XInternAtom(dpy, b"_NET_WM_WINDOW_TYPE_DESKTOP", 0)
XA_ATOM = 4


def children(win):
    r, p = Window(), Window()
    kids = ctypes.POINTER(Window)()
    n = ctypes.c_uint()
    if not x.XQueryTree(dpy, win, ctypes.byref(r), ctypes.byref(p), ctypes.byref(kids), ctypes.byref(n)):
        return []
    out = [kids[i] for i in range(n.value)]
    if kids:
        x.XFree(kids)
    return out


def contains(win, target, depth=3):
    """True if `target` is `win` or sits inside it (the window manager wraps clients in frames)."""
    if win == target:
        return True
    if depth == 0:
        return False
    return any(contains(k, target, depth - 1) for k in children(win))


def is_desktop(win):
    """True if the window (or its client inside a frame) declares itself the desktop background."""
    for w in [win] + children(win):
        actual, fmt = ctypes.c_ulong(), ctypes.c_int()
        n, after = ctypes.c_ulong(), ctypes.c_ulong()
        data = ctypes.c_void_p()
        status = x.XGetWindowProperty(dpy, w, A_TYPE, 0, 16, 0, XA_ATOM, ctypes.byref(actual),
                                      ctypes.byref(fmt), ctypes.byref(n), ctypes.byref(after),
                                      ctypes.byref(data))
        if status == 0 and data.value:
            atoms = ctypes.cast(data, ctypes.POINTER(ctypes.c_ulong))
            found = any(atoms[i] == A_DESKTOP for i in range(n.value))
            x.XFree(data)
            if found:
                return True
    return False


def snapshot():
    wins = []
    attrs = Attrs()
    for w in children(root):
        if not x.XGetWindowAttributes(dpy, w, ctypes.byref(attrs)):
            continue
        if attrs.map_state != 2:  # IsViewable: skips minimised / hidden windows
            continue
        if attrs.width < 24 or attrs.height < 24:
            continue
        if EXCLUDE and contains(w, EXCLUDE):
            continue
        if is_desktop(w):
            continue
        wins.append([attrs.x, attrs.y, attrs.width + 2 * attrs.border_width,
                     attrs.height + 2 * attrs.border_width])
    r, c = Window(), Window()
    rx, ry, wx, wy = ctypes.c_int(), ctypes.c_int(), ctypes.c_int(), ctypes.c_int()
    mask = ctypes.c_uint()
    x.XQueryPointer(dpy, root, ctypes.byref(r), ctypes.byref(c), ctypes.byref(rx), ctypes.byref(ry),
                    ctypes.byref(wx), ctypes.byref(wy), ctypes.byref(mask))
    return {"aware": True, "down": bool(mask.value & 0x100), "wins": wins}  # 0x100 = Button1Mask


while True:
    try:
        sys.stdout.write(json.dumps(snapshot(), separators=(",", ":")) + "\n")
        sys.stdout.flush()
    except (BrokenPipeError, OSError):
        break
    time.sleep(0.033)
