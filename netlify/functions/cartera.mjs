import handler from "../../api/index.mjs";

export const config = {
  path: ["/login", "/logout", "/datos", "/invitacion", "/recuperar", "/verificar-correo",
    "/cambiar-clave", "/cambiar-correo", "/perfil", "/invitaciones", "/clientes", "/prestamos", "/pagos", "/ajustes"],
};

export default async function cartera(request) {
  const url = new URL(request.url);
  const headers = new Headers({"Cache-Control":"private, no-store"});
  if (!/^[a-f0-9]{64}$/i.test(process.env.SESSION_KEY || ""))
    return Response.json({error:"La aplicación no está disponible en este momento. Inténtalo más tarde."}, {status:503, headers});
  const req = {
    url: url.pathname, expectedOrigin: url.origin, method: request.method,
    headers: Object.fromEntries(request.headers),
    body: request.method === "POST" ? await request.text() : undefined,
  };
  let status = 200;
  const res = {
    setHeader(name, value) { headers.set(name, value); },
    writeHead(code) { status = code; return this; },
    end(body) { return new Response(body, {status, headers}); },
  };
  return handler(req, res);
}
