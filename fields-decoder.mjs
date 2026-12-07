// Inverse of fields.py. Produces the native SPM file at its usual path.
export function restoreFields(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 16 || view.getUint32(0) !== 0x47574631) throw Error("Invalid GWF1 header");
  const size = view.getUint32(4, true), blocks = view.getUint32(8, true);
  const mm = view.getUint32(12, true);
  const out = new Uint8Array(size), outView = new DataView(out.buffer);
  let p = 16, dst = 0;
  function values(count, width) {
    const decoded = width === 1 ? new Uint8Array(count) : width === 2 ? new Uint16Array(count) : new Uint32Array(count);
    if (p + count * width > bytes.length) throw Error("Truncated fields");
    let last = 0;
    for (let i = 0; i < count; i++) {
      let delta = bytes[p+i];
      if (width >= 2) delta |= bytes[p+count+i] << 8;
      if (width === 4) delta |= (bytes[p+count*2+i] << 16) | (bytes[p+count*3+i] << 24);
      last = (last + delta) | 0; decoded[i] = last;
    }
    p += count * width;
    return decoded;
  }
  for (let i = 0; i < blocks; i++) {
    const gap = view.getUint32(p, true), n = view.getUint32(p+4, true), stride = view.getUint16(p+8, true);
    const index = bytes[p+10], mirror = bytes[p+11]; p += 12;
    if (dst + gap + n*stride > size || p + gap > bytes.length) throw Error("Invalid GWF1 block");
    out.set(bytes.subarray(p, p+gap), dst); dst += gap; p += gap;
    if (index) {
      const count = n / (mirror ? 6 : 3);
      if ((stride !== 1 && stride !== 2) || !Number.isInteger(count)) throw Error("Invalid SPM indices");
      const a = values(count,stride), b = values(count,stride), c = values(count,stride);
      let front = dst, back = dst + count*3*stride;
      const write = stride === 1 ? (pos,v)=>{out[pos]=v;} : (pos,v)=>{outView.setUint16(pos,v,true);};
      for (let k=0;k<count;k++) {
        const x=a[k], y=x+b[k], z=x+c[k];
        write(front,x); write(front+stride,y); write(front+2*stride,z);
        if (mirror) { write(back,z); write(back+stride,y); write(back+2*stride,x); back+=3*stride; }
        front+=3*stride;
      }
    } else {
      if (![20,24,28].includes(stride)) throw Error("Invalid SPM vertex stride");
      for (let col=0;col<stride;) {
        const w=col<20?4:2, dictCount=view.getUint16(p,true), idWidth=bytes[p+2]; p+=3;
        const dict=dictCount?values(dictCount,w):null, ids=values(n,dictCount?idWidth:w);
        for(let v=0, offset=dst+col;v<n;v++,offset+=stride) {
          const value=dict?dict[ids[v]]:ids[v];
          if (col<12 && mm) outView.setFloat32(offset,(value|0)*mm/1000,true);
          else if(w===4) outView.setUint32(offset,value,true);
          else outView.setUint16(offset,value,true);
        }
        col+=w;
      }
    }
    dst+=n*stride;
  }
  if (bytes.length-p !== size-dst) throw Error("Trailing SPM data");
  out.set(bytes.subarray(p),dst);
  return out;
}
