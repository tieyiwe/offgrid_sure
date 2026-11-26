/**
 * Reader for the compact road graph written by pipeline/osm_extract.py (format version 1).
 * All arrays are typed-array views into one ArrayBuffer, so loading is a single read with no parsing.
 */

export const SEG_CAR_FWD = 1;
export const SEG_CAR_BWD = 2;
export const SEG_FOOT = 4;
/** Set on an edge's segment reference when the edge runs against the segment's direction. */
export const EDGE_REVERSED = 0x80000000;

export interface RoadGraph {
  nodeCount: number;
  segCount: number;
  nodeLat: Int32Array; // micro-degrees
  nodeLon: Int32Array;
  firstEdge: Uint32Array; // CSR offsets, length nodeCount + 1
  edgeTarget: Uint32Array;
  edgeSeg: Uint32Array; // segment index | EDGE_REVERSED
  segU: Uint32Array;
  segV: Uint32Array;
  segLength: Float32Array; // metres
  segSpeed: Uint8Array; // km/h for cars
  segFlags: Uint8Array;
  segClass: Uint8Array;
  segName: Uint32Array;
  segGeomStart: Uint32Array; // interior shape points, length segCount + 1
  geomLat: Int32Array;
  geomLon: Int32Array;
  names: string[];
}

const MAGIC = 0x4753474f; // 'OGSG' little endian

export function parseGraph(buffer: ArrayBuffer): RoadGraph {
  const header = new DataView(buffer, 0, 32);
  if (header.getUint32(0, true) !== MAGIC) throw new Error('Not an OffgridSure route graph');
  const version = header.getUint32(4, true);
  if (version !== 1) throw new Error(`Unsupported graph version ${version}`);
  const [N, S, E, G, K, B] = [8, 12, 16, 20, 24, 28].map((o) => header.getUint32(o, true));

  let offset = 32;
  const take = <T>(Ctor: new (b: ArrayBuffer, o: number, l: number) => T, count: number, bytes: number): T => {
    const view = new Ctor(buffer, offset, count);
    offset += count * bytes;
    return view;
  };
  const nodeLat = take(Int32Array, N, 4);
  const nodeLon = take(Int32Array, N, 4);
  const firstEdge = take(Uint32Array, N + 1, 4);
  const edgeTarget = take(Uint32Array, E, 4);
  const edgeSeg = take(Uint32Array, E, 4);
  const segU = take(Uint32Array, S, 4);
  const segV = take(Uint32Array, S, 4);
  const segLength = take(Float32Array, S, 4);
  const segSpeed = take(Uint8Array, S, 1);
  const segFlags = take(Uint8Array, S, 1);
  const segClass = take(Uint8Array, S, 1);
  offset += (4 - ((3 * S) % 4)) % 4;
  const segName = take(Uint32Array, S, 4);
  const segGeomStart = take(Uint32Array, S + 1, 4);
  const geomLat = take(Int32Array, G, 4);
  const geomLon = take(Int32Array, G, 4);
  const nameOffset = take(Uint32Array, K + 1, 4);
  const nameBytes = new Uint8Array(buffer, offset, B);

  const decoder = new TextDecoder();
  const names = new Array<string>(K);
  for (let i = 0; i < K; i++) names[i] = decoder.decode(nameBytes.subarray(nameOffset[i], nameOffset[i + 1]));

  return {
    nodeCount: N, segCount: S, nodeLat, nodeLon, firstEdge, edgeTarget, edgeSeg, segU, segV, segLength,
    segSpeed, segFlags, segClass, segName, segGeomStart, geomLat, geomLon, names,
  };
}

/** Shape of a segment as [lon, lat] pairs from segU to segV (endpoints included). */
export function segmentCoords(g: RoadGraph, seg: number): [number, number][] {
  const out: [number, number][] = [[g.nodeLon[g.segU[seg]] / 1e6, g.nodeLat[g.segU[seg]] / 1e6]];
  for (let i = g.segGeomStart[seg]; i < g.segGeomStart[seg + 1]; i++) out.push([g.geomLon[i] / 1e6, g.geomLat[i] / 1e6]);
  out.push([g.nodeLon[g.segV[seg]] / 1e6, g.nodeLat[g.segV[seg]] / 1e6]);
  return out;
}
