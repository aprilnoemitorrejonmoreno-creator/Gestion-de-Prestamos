import assert from "node:assert/strict";
import { shared } from "./compartida.mjs";
import { errorCorreo, errorAcceso } from "./public/correo.mjs";

process.env.SUPABASE_URL = "https://local-test.supabase.co";
process.env.SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test";
const solicitudes = [];
const original = globalThis.fetch;
globalThis.fetch = async (_, opts) => {
  solicitudes.push(JSON.parse(opts.body));
  return Response.json({ message: "Detalle interno" }, { status: 400 });
};
try {
  assert.equal(errorCorreo, "Ingresa un correo electrónico válido");
  const login = email => shared("/login", { method: "POST", headers: {} }, { email, password: "local" });
  for (const valor of [null, "", "  ", "nombre", "a@", "a@b", "@b.com", "a@b..com", "a@@b.com", "a b@c.com"]) {
    await assert.rejects(login(valor), { status: 400, message: errorCorreo });
    await assert.rejects(shared("/invitaciones", {method:"POST", headers:{}},
      {accion:"invitar", correo:valor}), {status:400, message:errorCorreo});
  }
  for (const path of ["/invitacion", "/recuperar", "/cambiar-clave"]) {
    for (const password of ["", "abcdefg", "1234567", "abc1234", "😀".repeat(7)]) {
      await assert.rejects(shared(path, { method: "POST", headers: {} }, { accion:"guardar", password }), {
        status: 400, message: "La contraseña debe tener al menos 8 caracteres",
      });
    }
  }
  for (const password of [" clave1234", "clave1234 ", "cla ve1234", "clave\t1234", "clave\u00a01234"]) {
    for (const path of ["/login", "/invitacion", "/recuperar", "/cambiar-clave"]) {
      await assert.rejects(shared(path, {method:"POST", headers:{}}, {accion:"guardar",email:"ana@example.com", password}),
        {status:400, message:"La contraseña no admite espacios."});
    }
  }
  for (const codigo of ["", "12345", "1234567", "12345a", "abcdef", "12 456", " 123456", "123456 ", "12-456", "123.56", "١٢٣٤٥٦", 123456, null, undefined]) {
    await assert.rejects(shared("/recuperar", {method:"POST", headers:{}},
      {accion:"verificar", email:"ana@example.com", codigo}), {status:400, message:"Ingresa los seis dígitos del código."});
  }
  assert.equal(solicitudes.length, 0);
  await assert.rejects(shared("/recuperar", {method:"POST", headers:{}},
    {accion:"verificar", email:"ana@example.com", codigo:"123456"}), {status:400});
  assert.equal(solicitudes.length, 1);
  assert.equal(solicitudes[0].token, "123456");
  assert.equal(solicitudes[0].type, "recovery");
  solicitudes.length = 0;
  await assert.rejects(login("  ana+1@sub.dominio.com  "), { status: 401, message: errorAcceso });
  assert.equal(solicitudes.length, 1);
  assert.equal(solicitudes[0].email, "ana+1@sub.dominio.com");
  const prevLoginFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => Response.json({ message: "Too Many Requests" }, { status: 429 });
    await assert.rejects(login("ana@example.com"), { status: 429 });
    globalThis.fetch = async () => Response.json({ message: "Bad Gateway" }, { status: 502 });
    await assert.rejects(login("ana@example.com"), { status: 503 });
    globalThis.fetch = async () => new Response("<html>Blocked</html>", { status: 403, headers: { "content-type": "text/html" } });
    await assert.rejects(login("ana@example.com"), e => e.status === 503 && e.message.includes("HTTP 403"));
    await assert.rejects(
      shared("/recuperar", { method: "POST", headers: {} }, { accion: "verificar", email: "ana@example.com", codigo: "123456" }),
      e => e.status === 503 && e.message.includes("HTTP 403"),
    );
  } finally {
    globalThis.fetch = prevLoginFetch;
  }
  console.log("OK: formato, espacios y rechazo de credenciales");

  // Flujo de recuperación: contraseña igual a la actual sin pedir otro código y sin extender los 5 minutos.
  const hashes = new Set();
  const calls = [];
  const fakeSession = {
    access_token:
      Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url") + "." +
      Buffer.from(JSON.stringify({ sub: "user-1", exp: Math.floor(Date.now() / 1000) + 3600 })).toString("base64url") + ".sig",
    refresh_token: "rt-1",
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    expires_in: 3600,
    token_type: "bearer",
    user: { id: "user-1", email: "ana@example.com" },
  };
  let nextUpdateError = null;
  globalThis.fetch = async (url, opts = {}) => {
    const u = String(url);
    const body = opts.body ? JSON.parse(opts.body) : null;
    calls.push({ u, method: opts.method || "GET", body });
    if (u.endsWith("/auth/v1/verify")) {
      return Response.json(fakeSession);
    }
    if (u.endsWith("/auth/v1/user") && (opts.method === "GET" || !opts.method)) {
      return Response.json(fakeSession.user);
    }
    if (u.endsWith("/auth/v1/user") && opts.method === "PUT") {
      if (nextUpdateError) return Response.json(nextUpdateError, { status: 422 });
      return Response.json(fakeSession.user);
    }
    if (u.includes("/auth/v1/logout")) {
      return new Response(null, { status: 204 });
    }
    if (u.endsWith("/rest/v1/rpc/cartera_permiso_recuperacion")) {
      if (body.consumir) {
        const ok = hashes.delete(body.huella_in);
        return Response.json(ok);
      }
      hashes.clear();
      hashes.add(body.huella_in);
      return Response.json(true);
    }
    return Response.json({ message: "Ruta inesperada: " + u }, { status: 500 });
  };

  const realNow = Date.now;
  let now = realNow();
  Date.now = () => now;
  try {
    const req = { method: "POST", headers: {} };
    const { permiso: p1 } = await shared("/recuperar", req, { accion: "verificar", email: "ana@example.com", codigo: "123456" });
    assert.ok(p1);

    nextUpdateError = { error_code: "same_password", msg: "New password should be different from the old password." };
    let err1;
    await assert.rejects(
      shared("/recuperar", req, { accion: "guardar", permiso: p1, password: "ActualPassword1" }),
      e => { err1 = e; return true; },
    );
    assert.equal(err1.status, 409);
    assert.equal(err1.message, "La nueva contraseña no puede ser igual a tu contraseña actual. Ingresa una contraseña diferente.");
    assert.equal(err1.data.codigo, "same_password");
    assert.ok(err1.data.permiso && err1.data.permiso !== p1);
    assert.equal(calls.some(c => c.u.includes("/logout")), false, "no debe cerrar la sesión en same_password");

    // El permiso anterior queda consumido.
    await assert.rejects(
      shared("/recuperar", req, { accion: "guardar", permiso: p1, password: "OtraPassword2" }),
      e => e.status === 400 && e.data?.requiereCodigo === true,
    );

    // Avanza 4m59s: el nuevo permiso sigue válido y no extiende el plazo original.
    now += 299000;
    let err2;
    await assert.rejects(
      shared("/recuperar", req, { accion: "guardar", permiso: err1.data.permiso, password: "ActualPassword1" }),
      e => { err2 = e; return true; },
    );
    assert.equal(err2.status, 409);
    assert.equal(err2.data.codigo, "same_password");

    // Avanza 2s más (5m01s desde verifyOtp): debe vencer y exigir nuevo código.
    now += 2000;
    await assert.rejects(
      shared("/recuperar", req, { accion: "guardar", permiso: err2.data.permiso, password: "NuevaPassword2" }),
      e => e.status === 400 && e.data?.requiereCodigo === true,
    );

    // Nuevo flujo completo dentro de los 5 minutos.
    now = realNow();
    calls.length = 0;
    const { permiso: p3 } = await shared("/recuperar", req, { accion: "verificar", email: "ana@example.com", codigo: "654321" });
    nextUpdateError = { error_code: "same_password", msg: "New password should be different from the old password." };
    let err3;
    await assert.rejects(
      shared("/recuperar", req, { accion: "guardar", permiso: p3, password: "ActualPassword1" }),
      e => { err3 = e; return true; },
    );
    assert.equal(err3.status, 409);
    nextUpdateError = null;
    const ok = await shared("/recuperar", req, { accion: "guardar", permiso: err3.data.permiso, password: "NuevaPassword2" });
    assert.deepEqual(ok, { ok: true });
    assert.equal(calls.some(c => c.u.includes("/logout")), true, "debe cerrar la sesión al guardar");
    await assert.rejects(
      shared("/recuperar", req, { accion: "guardar", permiso: err3.data.permiso, password: "OtraPassword3" }),
      e => e.status === 400 && e.data?.requiereCodigo === true,
    );

    // Cuenta existente en Auth pero sin acceso activo en cartera_priv.accesos:
    // verifyOtp responde 200, la RPC devuelve false -> debe cerrar sesión y devolver 403 claro.
    calls.length = 0;
    const prevFetch = globalThis.fetch;
    globalThis.fetch = async (url, opts) => {
      if (String(url).endsWith("/rest/v1/rpc/cartera_permiso_recuperacion")) {
        calls.push({ u: String(url), method: opts?.method || "POST" });
        return Response.json(false);
      }
      return prevFetch(url, opts);
    };
    try {
      await assert.rejects(
        shared("/recuperar", req, { accion: "verificar", email: "huerfana@example.com", codigo: "123456" }),
        e => e.status === 403 && e.message.includes("no tiene acceso activo"),
      );
      assert.equal(calls.some(c => c.u.includes("/logout")), true, "debe revocar la sesión si la cuenta no tiene acceso");
    } finally {
      globalThis.fetch = prevFetch;
    }
  } finally {
    Date.now = realNow;
  }
  console.log("OK: recuperación conserva intento ante misma contraseña y respeta 5 minutos");
} finally {
  globalThis.fetch = original;
}
