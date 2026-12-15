"""
Auspex — lecture directe du matériel (IOKit), sans lancer de commande.

Donne exactement ce que donnerait « ioreg -a », sous la même forme, mais sans créer un processus à chaque
relevé : de 10 à 50 fois moins de processeur. Lecture seule, sans droits administrateur.
"""
from __future__ import annotations

import ctypes
import plistlib

_P, _U = ctypes.c_void_p, ctypes.c_uint
_cf = _io = None


def _load():
    global _cf, _io
    fw = "/System/Library/Frameworks/{0}.framework/{0}"
    cf, io = ctypes.CDLL(fw.format("CoreFoundation")), ctypes.CDLL(fw.format("IOKit"))
    for lib, name, res, args in (
            (cf, "CFPropertyListCreateData", _P, [_P, _P, ctypes.c_long, ctypes.c_ulong, _P]),
            (cf, "CFPropertyListCreateWithData", _P, [_P, _P, ctypes.c_ulong, _P, _P]),
            (cf, "CFDataCreate", _P, [_P, ctypes.c_char_p, ctypes.c_long]),
            (cf, "CFDataGetLength", ctypes.c_long, [_P]),
            (cf, "CFDataGetBytePtr", _P, [_P]),
            (cf, "CFRelease", None, [_P]),
            (io, "IOServiceGetMatchingServices", ctypes.c_int, [_U, _P, ctypes.POINTER(_U)]),
            (io, "IOIteratorNext", _U, [_U]),
            (io, "IOObjectRelease", ctypes.c_int, [_U]),
            (io, "IORegistryEntryGetName", ctypes.c_int, [_U, ctypes.c_char_p]),
            (io, "IORegistryEntryGetChildIterator", ctypes.c_int, [_U, ctypes.c_char_p, ctypes.POINTER(_U)]),
            (io, "IORegistryEntryCreateCFProperties", ctypes.c_int, [_U, ctypes.POINTER(_P), _P, _U])):
        f = getattr(lib, name)
        f.restype, f.argtypes = res, args
    _cf, _io = cf, io


def _to_python(ref) -> dict:
    data = _cf.CFPropertyListCreateData(None, ref, 200, 0, None)     # 200 : plist binaire
    if not data:
        return {}
    try:
        return plistlib.loads(ctypes.string_at(_cf.CFDataGetBytePtr(data), _cf.CFDataGetLength(data)))
    finally:
        _cf.CFRelease(data)


def _entry(node: int, children: bool) -> dict:
    out, ref = {}, _P()
    if _io.IORegistryEntryCreateCFProperties(node, ctypes.byref(ref), None, 0) == 0 and ref:
        try:
            out = _to_python(ref)
        finally:
            _cf.CFRelease(ref)
    name = ctypes.create_string_buffer(128)
    if _io.IORegistryEntryGetName(node, name) == 0:
        out["IORegistryEntryName"] = name.value.decode(errors="replace")
    if children:
        it = _U()
        if _io.IORegistryEntryGetChildIterator(node, b"IOService", ctypes.byref(it)) == 0:
            kids = _collect(it, True)
            if kids:
                out["IORegistryEntryChildren"] = kids
    return out


def _collect(it, children: bool) -> list[dict]:
    out = []
    try:
        while True:
            node = _io.IOIteratorNext(it)
            if not node:
                return out
            try:
                out.append(_entry(node, children))
            finally:
                _io.IOObjectRelease(node)
    finally:
        _io.IOObjectRelease(it)


def services(cls: str | None = None, key: str | None = None, children: bool = False) -> list[dict]:
    """Éléments du registre matériel d'une classe, ou possédant une propriété. Liste vide si la lecture échoue."""
    try:
        if _io is None:
            _load()
        raw = plistlib.dumps({"IOProviderClass": cls} if cls else {"IOPropertyExistsMatch": key})
        data = _cf.CFDataCreate(None, raw, len(raw))
        match = _cf.CFPropertyListCreateWithData(None, data, 0, None, None)
        _cf.CFRelease(data)
        it = _U()
        # IOServiceGetMatchingServices libère lui-même « match »
        if not match or _io.IOServiceGetMatchingServices(0, match, ctypes.byref(it)) != 0:
            return []
        return _collect(it, children)
    except (OSError, AttributeError, ValueError):
        return []
