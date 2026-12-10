#!/usr/bin/env node
/**
 * TCP proxy between the browser and the backend that the e2e tests can "unplug".
 *
 * Chromium's offline emulation does not interrupt an SSE stream that is already
 * open, so it cannot reproduce a mobile connection that dies. This proxy can:
 *
 *   POST /down   blackhole: stop forwarding bytes in both directions and hold new
 *                connections without answering (a silently dead mobile network);
 *   POST /up     drop every connection held during the outage (as the phone's
 *                network stack would) and forward normally again.
 *
 * Usage: node net-switch.mjs <listen port> <target port> <control port>
 */
import { createServer as createHttpServer } from "node:http";
import { connect, createServer } from "node:net";

const [listenPort, targetPort, controlPort] = process.argv.slice(2).map(Number);
let down = false;
const held = new Set();

const proxy = createServer((client) => {
  const upstream = connect(targetPort, "127.0.0.1");
  const pair = { client, upstream };
  const forward = (from, to) =>
    from.on("data", (chunk) => {
      if (!down) to.write(chunk);
      else held.add(pair); // bytes are lost, like on a dead network
    });
  forward(client, upstream);
  forward(upstream, client);
  const close = () => {
    client.destroy();
    upstream.destroy();
    held.delete(pair);
  };
  client.on("error", close).on("close", close);
  upstream.on("error", close).on("close", close);
  if (down) held.add(pair);
});

const control = createHttpServer((req, res) => {
  if (req.method === "POST" && req.url === "/down") {
    down = true;
  } else if (req.method === "POST" && req.url === "/up") {
    down = false;
    for (const { client, upstream } of [...held]) {
      client.destroy();
      upstream.destroy();
    }
    held.clear();
  } else if (!(req.method === "GET" && req.url === "/health")) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ down }));
});

proxy.listen(listenPort, "127.0.0.1");
control.listen(controlPort, "127.0.0.1", () =>
  console.log(`net switch: 127.0.0.1:${listenPort} -> :${targetPort}, control on :${controlPort}`),
);
