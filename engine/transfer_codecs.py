"""Prepare lossless transfer representations for the Gwanak scenery (NumPy and Pillow)."""

import io
import struct

import numpy as np
from PIL import Image


TRACK = "tracks/gwanak-loop/"
BLOCK = struct.Struct("<IIBB")  # Original offset, record count, stride, word width.


def sector_blocks(data):
    """Read the fixed vertex layout written by tools-win/campus_details.py."""
    offset = 28

    def read(fmt):
        nonlocal offset
        values = struct.unpack_from("<" + fmt, data, offset)
        offset += struct.calcsize("<" + fmt)
        return values

    vertex_strides = []
    for _ in range(read("H")[0]):
        stride = 20
        for _ in range(2):
            length, = read("B")
            offset += length
            if length:
                stride += 4
        vertex_strides.append(stride)
    for _ in range(read("H")[0]):
        for _ in range(read("H")[0]):
            vertices, indices, material = read("IIH")
            stride = vertex_strides[material]
            yield offset, vertices, stride, 4
            offset += vertices * stride
            width = 1 if vertices <= 255 else 2
            yield offset, indices, width, width
            offset += indices * width
    if offset != len(data):
        raise ValueError("Unexpected Gwanak SPM vertex layout")


def encode_sector(data):
    blocks = list(sector_blocks(data))
    output = bytearray(data)
    for offset, count, stride, width in blocks:
        if not count:
            continue
        words = np.ndarray((count, stride // width), dtype=f"<u{width}", buffer=data, offset=offset)
        deltas = np.empty_like(words)
        deltas[0] = words[0]
        np.subtract(words[1:], words[:-1], out=deltas[1:])
        # Group each byte position across consecutive vertices so ZIP can compress it.
        output[offset:offset + count * stride] = deltas.view("u1").T.tobytes()
    return b"".join([struct.pack("<4sI", b"SPL1", len(blocks)),
                     *(BLOCK.pack(*block) for block in blocks), output])


def encode_asset(name, data):
    if name.startswith(TRACK + "campus-sector-") and name.endswith(".spm") and data[:4] == b"SP\x0a\x03":
        return name + ".lanes", encode_sector(data)
    if name.startswith(TRACK + "gwanak-ground-") and name.endswith(".png"):
        with Image.open(io.BytesIO(data)) as image:
            # These terrain tiles have opaque RGB pixels and no embedded colour profile.
            if image.mode == "RGB" and not image.info:
                output = io.BytesIO()
                image.save(output, "WEBP", lossless=True, exact=True, method=3)
                return name + ".webp", output.getvalue()
    return name, data
