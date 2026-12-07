"""Lossless model transport and full-resolution web terrain for the campus release."""
import io
import struct
import numpy as np
from PIL import Image
from transfer_codecs import sector_blocks, BLOCK
from road_grain import road_grain, road_seed


FIELDS = struct.Struct("<IIHBB")
COLUMN = struct.Struct("<HB")


def delta_planes(values):
    values = np.ascontiguousarray(values)
    if not values.size:
        return b""
    deltas = np.empty_like(values)
    deltas[0] = values[0]
    np.subtract(values[1:], values[:-1], out=deltas[1:])
    return deltas.view("u1").reshape(len(values), -1).T.tobytes()


def encode_fields(data):
    blocks = list(sector_blocks(data))
    parts = [struct.pack("<4sIII", b"GWF1", len(data), len(blocks), 0)]
    end = 0
    for idx, (off, count, stride, width) in enumerate(blocks):
        is_index = idx % 2
        mirror = False
        if is_index:
            tris = np.frombuffer(data, dtype=f"<u{width}", count=count, offset=off).reshape(-1, 3)
            half = len(tris)//2
            mirror = len(tris)%2 == 0 and np.array_equal(tris[:half], tris[half:, ::-1])
            if mirror:
                tris = tris[:half]
        parts.extend((FIELDS.pack(off-end, count, stride, is_index, mirror), data[end:off]))
        if is_index:
            parts.extend((delta_planes(tris[:,0]), delta_planes(tris[:,1]-tris[:,0]), delta_planes(tris[:,2]-tris[:,0])))
        else:
            # Native XYZ, normal and RGBA use four bytes each. The remaining
            # texture coordinate components are half precision.
            for byte in [0,4,8,12,16,*range(20,stride,2)]:
                field_width = 4 if byte<20 else 2
                v = np.ndarray((count,), dtype=f"<u{field_width}", buffer=data, offset=off+byte, strides=(stride,))
                table, ids = np.unique(v, return_inverse=True)
                id_width = 1 if len(table)<=256 else 2
                if len(table)<=65535 and len(table)*field_width+count*id_width<count*field_width*.98:
                    parts.extend((COLUMN.pack(len(table),id_width),delta_planes(table),delta_planes(ids.astype(f"<u{id_width}"))))
                else:
                    parts.extend((COLUMN.pack(0,field_width),delta_planes(v)))
        end = off+count*stride
    return b"".join([*parts,data[end:]])


def b3d_arrays(data, start, end):
    while start < end:
        kind = data[start:start+4]
        length, = struct.unpack_from("<I",data,start+4)
        body, stop = start+8, start+8+length
        if stop>end:
            raise ValueError("Invalid B3D chunk length")
        if kind in (b"BB3D", b"MESH"):
            yield from b3d_arrays(data,body+4,stop)
        elif kind==b"NODE":
            yield from b3d_arrays(data,data.index(0,body,stop)+41,stop)
        elif kind==b"VRTS":
            flags,sets,dims = struct.unpack_from("<III",data,body)
            stride = 4*(3+3*bool(flags&1)+4*bool(flags&2)+sets*dims)
            count,rem=divmod(length-12,stride)
            if rem or stride>255:
                raise ValueError("Unsupported B3D vertex layout")
            yield body+12,count,stride,4
        elif kind==b"TRIS":
            count,rem=divmod(length-4,12)
            if rem:
                raise ValueError("Invalid B3D triangle list")
            yield body+4,count,12,4
        start=stop


def encode_b3d(data):
    blocks=list(b3d_arrays(data,0,len(data)))
    payload=bytearray(data)
    for offset,count,stride,_ in blocks:
        if not count:continue
        words=np.ndarray((count,stride//4),dtype="<u4",buffer=data,offset=offset)
        deltas=np.empty_like(words)
        deltas[0]=words[0]
        np.subtract(words[1:],words[:-1],out=deltas[1:])
        payload[offset:offset+count*stride]=deltas.view("u1").T.tobytes()
    return b"".join([struct.pack("<4sI",b"SPL1",len(blocks)),*(BLOCK.pack(*row) for row in blocks),payload])


def encode_course(name, data):
    base=name.rsplit("/",1)[-1]
    if base.startswith("campus-sector-") and base.endswith(".spm") and data[:4]==b"SP\x0a\x03":
        return name+".fields",encode_fields(data)
    if base.endswith(".b3d") and data[:4]==b"BB3D":
        return name+".lanes",encode_b3d(data)
    is_terrain=base.startswith("gwanak-ground-")
    if (is_terrain or base.startswith("gwanak-road-")) and base.endswith(".png"):
        with Image.open(io.BytesIO(data)) as image:
            if image.mode=="RGB" and not image.info:
                stream=io.BytesIO()
                if is_terrain:image.save(stream,"WEBP",quality=85,method=5)
                else:
                    image.save(stream,"WEBP",lossless=True,exact=True,method=3)
                    seed=road_seed(base[:-4])
                    pixels=np.asarray(image)
                    grain=road_grain(pixels.shape[:2],seed)
                    smooth=(pixels.astype(np.int16)-grain[:,:,None]).astype(np.uint8)
                    filtered=io.BytesIO()
                    Image.fromarray(smooth).save(filtered,"WEBP",lossless=True,exact=True,method=3)
                    frame=struct.pack("<I",seed)+filtered.getvalue()
                    if len(frame)<stream.tell():
                        return name+".grit",frame
                return name+".webp",stream.getvalue()
    return name,data
