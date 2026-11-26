/**
 * Registers an on-device PMTiles file with MapLibre. Tiles are read with random-access
 * Blob.slice() calls straight from OPFS, so the whole archive is never loaded into memory.
 */
import { addProtocol } from 'maplibre-gl';
import { PMTiles, Protocol, type RangeResponse, type Source } from 'pmtiles';

class BlobSource implements Source {
  constructor(private readonly key: string, private readonly blob: Blob) {}
  getKey(): string {
    return this.key;
  }
  async getBytes(offset: number, length: number): Promise<RangeResponse> {
    return { data: await this.blob.slice(offset, offset + length).arrayBuffer() };
  }
}

const protocol = new Protocol();
let registered = false;

/** Returns the `pmtiles://` URL to use as a vector source. */
export function registerPmtiles(key: string, file: Blob): string {
  if (!registered) {
    addProtocol('pmtiles', protocol.tile);
    registered = true;
  }
  protocol.add(new PMTiles(new BlobSource(key, file)));
  return `pmtiles://${key}`;
}
