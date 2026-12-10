#!/usr/bin/env node
/**
 * Local HTTP stand-in for the pey API, used only by the end-to-end tests.
 * The e2e backend points PEY_API_BASE here, so no test ever reaches api.pey.mx.
 *
 *   POST /codi/qr              create a QR (201), or fail if a failure is armed
 *   POST /__stub/fail-next     {"status": 500} arms one failure for the next QR
 *   GET  /__stub/qrs           every QR created so far (id, request body)
 *   GET  /transaction/codi/qr/{id}   the QR's listed transactions, newest first,
 *                              20 per page with `nextToken` (as docs.pey.mx says)
 *   POST /__stub/transactions  {"qrId", "item"} lists a transaction for a QR
 *                              without sending any webhook (a lost webhook)
 *   GET  /__stub/health        readiness probe
 */
import { createServer } from "node:http";

const port = Number(process.argv[2] ?? process.env.E2E_PEY_STUB_PORT ?? 8766);
const apiKey = process.env.PEY_API_KEY ?? "e2e-pey-api-key";

const created = [];
/** qrId -> transaction items, newest first. */
const transactions = new Map();
const PAGE_SIZE = 20;
let failNext = null;
let counter = 0;

function send(res, status, body) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

async function readJson(req) {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  return raw ? JSON.parse(raw) : {};
}

/** Synthetic CoDi-shaped QR payload (same structure and density as a real one). */
function qrString(id) {
  return JSON.stringify({
    TYP: 20,
    v: { DEV: `00000000000000000000-${id}` },
    ic: { IDC: id, SER: 1234567890, ENC: "E2ESTUBENCRYPTEDPAYLOADNOTAREALCHARGE0000000000" },
    CRY: "E2ESTUBSIGNATURE00000000000000000000000000000000",
  });
}

const server = createServer(async (req, res) => {
  try {
    if (req.method === "GET" && req.url === "/__stub/health") return send(res, 200, { ok: true });
    if (req.method === "GET" && req.url === "/__stub/qrs") return send(res, 200, created);
    if (req.method === "POST" && req.url === "/__stub/transactions") {
      const { qrId, item } = await readJson(req);
      transactions.set(qrId, [item, ...(transactions.get(qrId) ?? [])]);
      return send(res, 200, { listed: transactions.get(qrId).length });
    }
    const url = new URL(req.url, "http://stub");
    const listMatch = url.pathname.match(/^\/transaction\/codi\/qr\/([^/]+)$/);
    if (req.method === "GET" && listMatch) {
      if (req.headers.authorization !== `Bearer ${apiKey}`) {
        return send(res, 401, { error: { message: "Unauthorized", type: "UNAUTHORIZED", requestId: "stub" } });
      }
      const items = transactions.get(decodeURIComponent(listMatch[1])) ?? [];
      const start = Number(url.searchParams.get("nextToken") ?? 0);
      const end = start + PAGE_SIZE;
      return send(res, 200, { items: items.slice(start, end), nextToken: end < items.length ? String(end) : null });
    }
    if (req.method === "POST" && req.url === "/__stub/fail-next") {
      failNext = (await readJson(req)).status ?? 500;
      return send(res, 200, { armed: failNext });
    }
    if (req.method === "POST" && req.url === "/codi/qr") {
      if (req.headers.authorization !== `Bearer ${apiKey}`) {
        return send(res, 401, { error: { message: "Unauthorized", type: "UNAUTHORIZED", requestId: "stub" } });
      }
      const body = await readJson(req);
      if (failNext !== null) {
        const status = failNext;
        failNext = null;
        return send(res, status, { error: { message: "stub failure", type: "STUB_FAILURE", requestId: "stub" } });
      }
      counter += 1;
      const id = `E2EQR${String(counter).padStart(6, "0")}${Date.now().toString(36).toUpperCase()}`;
      created.push({ id, body });
      return send(res, 201, { id, qrString: qrString(id), qrImage: null });
    }
    send(res, 404, { error: { message: "Not found", type: "NOT_FOUND", requestId: "stub" } });
  } catch (err) {
    send(res, 500, { error: { message: String(err), type: "STUB_ERROR", requestId: "stub" } });
  }
});

server.listen(port, "127.0.0.1", () => console.log(`pey stub listening on http://127.0.0.1:${port}`));
