"""Deterministic asphalt grain shared by the track baker and web transport."""
import zlib

import numpy as np


def road_seed(tile_name):
    return zlib.crc32(tile_name.encode("ascii"))


def road_grain(shape, seed):
    # The browser mirrors these uint32 operations with Math.imul.
    h = np.arange(np.prod(shape), dtype=np.uint32) + np.uint32(seed)
    h = (h ^ (h >> 16)) * np.uint32(0x7feb352d)
    h = (h ^ (h >> 15)) * np.uint32(0x846ca68b)
    h ^= h >> 16
    total = sum(((h >> shift) & 255).astype(np.int16) for shift in (0, 8, 16, 24))
    return ((total - 510 + 25) // 50).reshape(shape)
