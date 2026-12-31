import { shared } from "../compartida.mjs";
const check = (ok, msg) => {
  if (!ok) throw Error(msg);
};
function cents(v, min = 1) {
  check(
    /^\d{1,10}(\.\d{1,2})?$/.test(String(v)) && Number(v) * 100 >= min - 0.0001,
    "Importe o porcentaje inválido.",
  );
  return Math.round(Number(v) * 100);
}

export default async function handler(req,res) {
  const url = new URL(req.url, "http://localhost");
  const path = url.pathname.startsWith("/api") ? "/" + url.searchParams.get("route") : url.pathname;
  res.setHeader("Cache-Control","private, no-store");
  res.setHeader("Content-Type", "application/json");
  try {
    if (req.method === "POST") {
      check(
        req.headers["content-type"] === "application/json" &&
          (!req.headers.origin ||
            req.headers.origin === (req.expectedOrigin || (process.env.VERCEL ? "https://" : "http://") + req.headers.host)),
        "Solicitud inválida.",
      );
      if (req.body !== undefined) {
        const data = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
        check(JSON.stringify(data).length < 8192, "Datos demasiado largos.");
        return res.end(JSON.stringify(await shared(path, req, data, cents)));
      }
      let body = "";
      req.setEncoding("utf8");
      for await (const part of req) {
        body += part;
        check(body.length < 8192, "Datos demasiado largos.");
      }
      return res.end(JSON.stringify(await shared(path, req, JSON.parse(body), cents)));
    } else if (path !== "/datos" || req.method !== "GET") {
      return res.writeHead(404).end("{}");
    }
    return res.end(
      JSON.stringify(await shared(path, req, null, cents)),
    );
  } catch (e) {
    return res.writeHead(e.status || 400).end(
      JSON.stringify({
        ...(e.data || {}),
        error:
          !e.status ? "Revisa los datos y la conexión." : e.message,
      }),
    );
  }
}
