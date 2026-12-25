#!/usr/bin/env python3
"""Rewrite an APK's zip container so every stored entry starts on a 4-byte boundary.

Android 11+ requires resources.arsc (and native libraries) to be stored
uncompressed and aligned; aapt2 already stores them uncompressed, this adds
the padding zipalign would normally insert. Run before apksigner.
"""
import struct
import sys
import zipfile

src, dst = sys.argv[1], sys.argv[2]
zin = zipfile.ZipFile(src)
zout = zipfile.ZipFile(dst, 'w')
for info in zin.infolist():
    data = zin.read(info.filename)
    zi = zipfile.ZipInfo(info.filename, date_time=info.date_time)
    zi.external_attr = info.external_attr
    zi.internal_attr = info.internal_attr
    zi.create_system = info.create_system
    zi.comment = info.comment
    stored = info.compress_type == zipfile.ZIP_STORED
    zi.compress_type = zipfile.ZIP_STORED if stored else zipfile.ZIP_DEFLATED
    if stored:
        base = zout.fp.tell() + 30 + len(info.filename.encode('utf-8'))
        need = (4 - (base % 4)) % 4
        extra_len = 4 + need
        # Well-formed alignment extra field (id 0xD935), zero padded.
        zi.extra = struct.pack('<HH', 0xD935, extra_len - 4) + b'\x00' * (extra_len - 4)
    else:
        zi.extra = b''
    if stored:
        zout.writestr(zi, data)
    else:
        zout.writestr(zi, data, compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
zout.close()
print('aligned:', dst)
