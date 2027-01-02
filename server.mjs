import handler from "./api/index.mjs";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
process.chdir(fileURLToPath(new URL(".", import.meta.url)));
const port = Number(process.env.PORT || 3080);
const host = process.env.HOST || "127.0.0.1";
const allowLan = host === "0.0.0.0" || host === "::";
const isAllowedHost = (h) => {
  if (!h) return false;
  if (h === "127.0.0.1:" + port || h === "localhost:" + port) return true;
  if (!allowLan) return false;
  return new RegExp("^(?:192\\.168\\.\\d{1,3}\\.\\d{1,3}|10\\.\\d{1,3}\\.\\d{1,3}\\.\\d{1,3}|172\\.(?:1[6-9]|2\\d|3[01])\\.\\d{1,3}\\.\\d{1,3}):" + port + "$").test(h);
};
createServer(async (req, res) => {
  const path = req.url.split("?")[0];
  res.setHeader("Cache-Control", "no-store");
  if (!isAllowedHost(req.headers.host)) {
    res.writeHead(403).end();
    return;
  }
  if (allowLan && req.headers.host) {
    req.expectedOrigin = "http://" + req.headers.host;
  }
  if (req.method === "GET" && path === "/vista-previa") {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Content-Security-Policy", "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'");
    const html = readFileSync("public/index.html", "utf8");
    const meta = key => html.match(new RegExp('<meta property="og:' + key + '" content="([^"]+)"'))?.[1];
    const origin = new URL(meta("url"));
    const image = new URL(meta("image"));
    res.end(`<!doctype html><html lang="es"><meta charset="utf-8">
      <meta name="viewport" content="width=device-width,initial-scale=1">
      <title>Vista previa · Préstamos Moralba</title>
      <link rel="icon" href="/favicon.svg" type="image/svg+xml">
      <style>
        body{margin:0;min-height:100svh;display:grid;place-items:center;background:#081c30;color:#f0fcfe;font:16px/1.5 system-ui}
        main{width:min(90%,480px);padding:30px 0}h1{font-size:22px}article{background:#123446;border-radius:18px;overflow:hidden}
        img{display:block;width:100%}section{padding:18px}p{color:#bed5dc;margin:6px 0 12px}
        small,a{color:#89eddf}a{display:inline-block;margin-top:18px}
      </style><main><h1>Vista previa local</h1>
      <article><img src="${image.pathname}" alt="${meta("image:alt")}">
      <section><strong>${meta("title")}</strong><p>${meta("description")}</p>
      <small>${origin.hostname}</small></section></article>
      <p>Simulación con los datos de la portada. WhatsApp puede mostrarlos de otra forma.</p>
      <a href="/">Abrir la aplicación local</a></main></html>`);
    return;
  }
  if (
    req.method === "GET" &&
    ["/", "/favicon.svg", "/manifest.webmanifest", "/fonts/plus-jakarta-sans.woff2", "/cartera-social.png", "/logo-moralba.png", "/logo-moralba-dark.png", "/tema.js", "/app.js", "/style.css", "/calendario.mjs", "/cliente.mjs", "/correo.mjs", "/excel.mjs", "/interes.mjs", "/mapa.mjs"].includes(path)
  ) {
    res.setHeader(
      "Content-Type",
      {
        "/": "text/html",
        "/favicon.svg": "image/svg+xml",
        "/manifest.webmanifest": "application/manifest+json",
        "/fonts/plus-jakarta-sans.woff2": "font/woff2",
        "/cartera-social.png": "image/png",
        "/logo-moralba.png": "image/png",
        "/logo-moralba-dark.png": "image/png",
        "/tema.js": "text/javascript",
        "/app.js": "text/javascript",
        "/cliente.mjs": "text/javascript",
        "/correo.mjs": "text/javascript",
        "/excel.mjs": "text/javascript",
        "/calendario.mjs": "text/javascript",
        "/interes.mjs": "text/javascript",
        "/mapa.mjs": "text/javascript",
        "/style.css": "text/css",
      }[path] + (path.endsWith(".png") || path.endsWith(".jpg") || path.endsWith(".woff2") ? "" : "; charset=utf-8"),
    );
    const body = readFileSync(
      "public" + (path === "/" ? "/index.html" : path),
    );
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; img-src 'self' https://server.arcgisonline.com; connect-src 'self' https://nominatim.openstreetmap.org; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    );
    res.end(body);
    return;
  }
  return handler(req,res);
}).listen(port, host, () => console.log("http://" + host + ":" + port));
