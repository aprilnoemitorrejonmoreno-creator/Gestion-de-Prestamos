import handler from "./api/index.mjs";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
process.chdir(fileURLToPath(new URL(".", import.meta.url)));
const port = Number(process.env.PORT || 3080);
const host = "127.0.0.1";
createServer(async (req, res) => {
  const path = req.url.split("?")[0];
  res.setHeader("Cache-Control", "no-store");
  if (
    (req.headers.host !== "127.0.0.1:" + port && req.headers.host !== "localhost:" + port)
  ) {
    res.writeHead(403).end();
    return;
  }
  if (
    req.method === "GET" &&
    ["/", "/cartera-social.png", "/tema.js", "/app.js", "/style.css", "/calendario.mjs", "/correo.mjs"].includes(path)
  ) {
    res.setHeader(
      "Content-Type",
      {
        "/": "text/html",
        "/cartera-social.png": "image/png",
        "/tema.js": "text/javascript",
        "/app.js": "text/javascript",
        "/correo.mjs": "text/javascript",
        "/calendario.mjs": "text/javascript",
        "/style.css": "text/css",
      }[path] + (path.endsWith(".png") ? "" : "; charset=utf-8"),
    );
    const body = readFileSync(
      "public" + (path === "/" ? "/index.html" : path),
    );
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    );
    res.end(body);
    return;
  }
  return handler(req,res);
}).listen(port, host, () => console.log("http://" + host + ":" + port));
