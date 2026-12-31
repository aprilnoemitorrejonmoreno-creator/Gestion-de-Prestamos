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
  assert.equal(solicitudes.length, 0);
  await assert.rejects(login("  ana+1@sub.dominio.com  "), { status: 401, message: errorAcceso });
  assert.equal(solicitudes.length, 1);
  assert.equal(solicitudes[0].email, "ana+1@sub.dominio.com");
  console.log("OK: formato, espacios y rechazo de credenciales");
} finally {
  globalThis.fetch = original;
}
