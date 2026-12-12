"""Encode exact APK bytes using unchanged ZIP entries and literal ranges."""
import gzip
import io
import struct
import zipfile


def entries(apk):
    with zipfile.ZipFile(io.BytesIO(apk)) as archive:
        for entry in archive.infolist():
            header = entry.header_offset
            name_size, extra_size = struct.unpack_from("<HH", apk, header + 26)
            start = header + 30 + name_size + extra_size
            yield entry.filename, start, entry.compress_size


def make_delta(base, target):
    previous = {name: (start, size) for name, start, size in entries(base)}
    base_view, target_view = memoryview(base), memoryview(target)
    instructions = io.BytesIO()
    instructions.write(b"JKD1")
    cursor = 0

    def literal(end):
        if end > cursor:
            instructions.write(struct.pack(">BI", 1, end - cursor))
            instructions.write(target_view[cursor:end])

    for name, start, size in sorted(entries(target), key=lambda entry: entry[1]):
        offset, old_size = previous.get(name, (0, 0))
        if (size < 32 or size != old_size or start < cursor
                or base_view[offset:offset + size] != target_view[start:start + size]):
            continue
        literal(start)
        instructions.write(struct.pack(">BII", 2, size, offset))
        cursor = start + size
    literal(len(target))
    instructions.write(b"\x00")
    return gzip.compress(instructions.getvalue(), compresslevel=6, mtime=0)
