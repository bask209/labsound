/// <reference lib="webworker" />
import { makeCdPair } from './cdVersion';

self.onmessage = ({ data }: MessageEvent<Parameters<typeof makeCdPair>>) => {
  const pair = makeCdPair(...data);
  self.postMessage(pair, [...pair.refs, ...pair.cds, ...pair.raised].map((channel) => channel.buffer));
};
