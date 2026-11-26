/** Main-thread handle to the search worker. */
import { client } from '../lib/rpc';
import type { handlers } from './search.worker';
import SearchWorker from './search.worker?worker';

const call = client<typeof handlers>(new SearchWorker());

export const search = {
  install: (packId: string, file: Blob) => call('install', { packId, file }),
  isInstalled: (packId: string) => call('isInstalled', packId),
  open: (packId: string) => call('open', packId),
  remove: (packId: string) => call('remove', packId),
  query: (text: string, near: [number, number] | null) => call('search', { text, near }),
};
