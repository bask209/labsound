/// <reference lib="webworker" />
import { digitalVolumePath } from './digitalVolumePath';

self.onmessage = ({ data }: MessageEvent<Parameters<typeof digitalVolumePath>>) => {
  const result = digitalVolumePath(...data);
  self.postMessage(result, result.out.map((channel) => channel.buffer));
};
