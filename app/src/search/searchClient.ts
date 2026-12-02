/** Main-thread handle to the search worker. */
import { client } from '../lib/rpc';
import type { PackFile } from '../pack/manifest';
import type { handlers } from './search.worker';
import SearchWorker from './search.worker?worker';

const call = client<typeof handlers>(new SearchWorker());

export const search = {
  /** Download + verify + import; `onBytes` gets each chunk size for progress. */
  install: (packId: string, base: string, file: PackFile, onBytes: (n: number) => void, token: string | null = null) =>
    call('install', { packId, base, file, token }, [], onBytes),
  open: (packId: string) => call('open', packId),
  remove: (packId: string) => call('remove', packId),
  prune: (keep: string[]) => call('prune', keep),
  query: (text: string, near: [number, number] | null) => call('search', { text, near }),
  nearby: (args: Parameters<typeof handlers.nearby>[0]) => call('nearby', args),
  mapPlaces: () => call('mapPlaces', undefined as never),
};
