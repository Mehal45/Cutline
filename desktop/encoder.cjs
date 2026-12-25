// The fast video writer's own processes (Electron utilityProcess), a few per export:
//   receivers (role 0, 1, …): take pictures from the page's copying threads, one each, and put them in shared memory.
//     Taking 3 MB out of a message is the slow part, so several share it.
//   "encoder": the Rust part (native/encoder) gives the pictures, in order, to the graphics card's encoder. Its news
//     goes back to the page through the receivers.
const SLOTS = 4; // pictures a receiver can hold: the page's threads never have more than this unanswered

process.parentPort.once("message", ({ data, ports }) => {
  const { Encoder, Shared } = require(data.addon);
  const bytes = ({ width, height }) => width * height * 1.5;
  const open = (cfg) => new Shared(data.name, bytes(cfg) * SLOTS * data.count);
  const listen = (port, fn) => {
    port.on("message", ({ data: m }) => { try { fn(m, port); } catch (e) { ports[0].postMessage({ error: String(e?.message || e) }); } });
    port.on("close", () => process.exit(0));
    port.start();
  };

  if (data.role !== "encoder") {
    const [page, link] = ports;
    let block = null, size = 0, turn = 0;
    listen(page, (m) => {
      if (m.picture) {
        const at = (data.role * SLOTS + (turn++ % SLOTS)) * size;
        block.put(at, m.picture);
        link.postMessage({ at, n: m.n, key: m.key });
        return;
      }
      if (m.start) { size = bytes(m.start); block = open(m.start); }
      link.postMessage(m);
    });
    listen(link, (m) => page.postMessage(m));
    return;
  }

  let enc = null, block = null, next = 0, ended = 0;
  const early = new Map(); // pictures that overtook the one before them: n -> [message, port]
  const asked = []; // the port of each picture given to the encoder, oldest first
  const news = (n) => {
    if (n.kind === "ack") asked.shift().postMessage({ ack: true });
    else if (n.kind === "packet") ports[0].postMessage({ data: n.data, key: n.key, n: n.n });
    else if (n.kind === "config") ports[0].postMessage({ config: n.data });
    else ports[0].postMessage({ [n.kind]: n.text || true });
  };
  for (const port of ports) listen(port, (m) => {
    if (m.n !== undefined) {
      early.set(m.n, [m, port]);
      while (early.has(next)) {
        const [x, from] = early.get(next);
        early.delete(next++);
        asked.push(from);
        enc.pushShared(block, x.at, x.key);
      }
    } else if (m.start && !enc) {
      const { width, height, fps, bitrate, codec } = m.start;
      block = open(m.start);
      enc = new Encoder(width, height, fps, bitrate, codec === "hevc", Math.max(1, Math.round(fps * 2)), news);
    } else if (m.end && ++ended === ports.length) enc.end();
  });
});
