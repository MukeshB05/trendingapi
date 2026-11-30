import { createServer } from "node:http";
import { handle } from "./app.js";

const port = Number(process.env.PORT) || 3000;

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host ?? "localhost"}`);
    const response = await handle(new Request(url, { method: req.method, headers: req.headers }), process.env);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch {
    res.writeHead(500, { "content-type": "application/json" });
    res.end('{"error":"internal_error"}');
  }
}).listen(port, () => console.log(`Listening on http://localhost:${port}`));
