// Weaves a rug off the main thread; its pixels go back as a transferred buffer.
import { weaveRug } from './rugweave.js';

self.onmessage = (e) => {
  const { wm, hm, args } = e.data;
  const r = weaveRug(wm, hm, args);
  self.postMessage(r, [r.data.buffer]);
};
