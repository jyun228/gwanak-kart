// Split static SPM buffers on triangle boundaries. No position, normal,
// texture coordinate, colour or material is resampled.
export function splitMesh(bytes) {
  if (bytes.length <= 48000) return [];
  const input = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes[0] !== 83 || bytes[1] !== 80 || bytes[2] !== 10 || bytes[3] !== 3)
    throw Error("Unexpected streaming mesh layout");
  let cursor = 28;
  function u16() { const n=input.getUint16(cursor,true); cursor+=2; return n; }
  function u32() { const n=input.getUint32(cursor,true); cursor+=4; return n; }
  const materials = [];
  const numMaterials = u16();
  for (let i=0;i<numMaterials;i++) {
    const begin=cursor;
    let stride=20;
    for (let j=0;j<2;j++) {
      const n=bytes[cursor++]; cursor+=n;
      if (n) stride+=4;
    }
    materials.push({table:bytes.subarray(begin,cursor),stride});
  }
  if (u16()!==1) throw Error("Unexpected number of mesh sectors");
  const count=u16();
  const parts=[];
  for (let b=0;b<count;b++) {
    const vertices=u32(), indices=u32(), material=materials[u16()];
    const stride=material.stride, width=vertices<=255?1:2;
    const vo=cursor, io=vo+vertices*stride;
    cursor=io+indices*width;
    const read=width===1?i=>bytes[io+i]:i=>input.getUint16(io+i*2,true);
    const half=indices/2;
    let mirror=indices%6===0;
    for (let i=0;mirror && i<half;i+=3)
      mirror=read(i)===read(half+i+2) && read(i+1)===read(half+i+1) && read(i+2)===read(half+i);
    const end=mirror?half:indices;
    const remap=new Int32Array(vertices);
    remap.fill(-1);
    for (let begin=0;begin<end;begin+=9000) {
      const n=Math.min(9000,end-begin);
      const order=[], local=new Uint16Array(n);
      for (let i=0;i<n;i++) {
        const id=read(begin+i);
        if (id>=vertices) throw Error("Invalid SPM index");
        if (remap[id]===-1) { remap[id]=order.length; order.push(id); }
        local[i]=remap[id];
      }
      const table=material.table, indexWidth=order.length<=255?1:2;
      const header=44+table.length, totalIndices=mirror?n*2:n;
      const out=new Uint8Array(header+order.length*stride+totalIndices*indexWidth);
      const view=new DataView(out.buffer);
      out.set(bytes.subarray(0,28));
      view.setUint16(28,1,true); out.set(table,30);
      let pos=30+table.length;
      view.setUint16(pos,1,true); view.setUint16(pos+2,1,true);
      view.setUint32(pos+4,order.length,true); view.setUint32(pos+8,totalIndices,true);
      // Material index is zero in this single-material mesh.
      let write=header;
      const lo=[Infinity,Infinity,Infinity], hi=[-Infinity,-Infinity,-Infinity];
      for (const old of order) {
        const off=vo+old*stride;
        out.set(bytes.subarray(off,off+stride),write);
        for (let j=0;j<3;j++) {
          const v=input.getFloat32(off+4*j,true);
          lo[j]=Math.min(lo[j],v);hi[j]=Math.max(hi[j],v);
        }
        write+=stride; remap[old]=-1;
      }
      for (let j=0;j<3;j++) {view.setFloat32(4+j*4,lo[j],true);view.setFloat32(16+j*4,hi[j],true);}
      const put=indexWidth===1 ? id=>{out[write++]=id;} : id=>{view.setUint16(write,id,true);write+=2;};
      for (const id of local) put(id);
      if (mirror) for (let i=0;i<n;i+=3) {put(local[i+2]);put(local[i+1]);put(local[i]);}
      parts.push(out);
    }
  }
  if (cursor!==bytes.length) throw Error("Incomplete SPM geometry");
  return parts;
}
