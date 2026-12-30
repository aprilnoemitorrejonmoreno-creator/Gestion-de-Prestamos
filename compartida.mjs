import { correoValido, errorCorreo, errorAcceso } from "./public/correo.mjs";
import { createClient } from "@supabase/supabase-js";
import { createHash, randomBytes, createCipheriv, createDecipheriv } from "node:crypto";
import { dueDate, addDays } from "./public/calendario.mjs";
// Sesión opaca para el navegador, compartida entre instancias de Vercel.
const secret = process.env.SESSION_KEY
  ? Buffer.from(process.env.SESSION_KEY, "hex")
  : (process.env.VERCEL || process.env.NETLIFY) ? null : randomBytes(32);
function seal({access_token, refresh_token, expires_at}) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", secret, iv);
  const until = Math.min(expires_at * 1000, Date.now() + 3600000);
  const body = cipher.update(JSON.stringify({access_token, refresh_token, until}));
  return Buffer.concat([iv, body, cipher.final(), cipher.getAuthTag()]).toString("base64url");
}
function unseal(value) {
  try {
    if (!value || value.length > 7000) return null;
    const buf = Buffer.from(value, "base64url");
    const cipher = createDecipheriv("aes-256-gcm", secret, buf.subarray(0, 12));
    cipher.setAuthTag(buf.subarray(-16));
    const payload = JSON.parse(Buffer.concat([cipher.update(buf.subarray(12,-16)), cipher.final()]).toString());
    return payload.until > Date.now() ? payload : null;
  } catch { return null; }
}
function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}
export function expand(snapshot) {
  const { pagos, ...out } = snapshot;
  out.ajustes = { ...out.ajustes, simbolo: "BOB" };
  const groups = new Map();
  for (const x of pagos) {
    if (!groups.has(x.prestamo)) groups.set(x.prestamo, []);
    groups.get(x.prestamo).push(x);
  }
  for (const p of out.prestamos) {
    p.pagos = groups.get(p.id) || [];
    let rest = (p.abonado = p.pagos.reduce((n, x) => n + x.importe, 0));
    p.saldo = p.total - rest;
    p.vencido = 0;
    p.cuotas = Array.from({ length: p.numero }, (_, i) => {
      const fecha = dueDate(p.primera, i, p.plan);
      const limite = addDays(fecha, out.ajustes.dias);
      const importe =
        Math.floor(p.total / p.numero) + Number(i < p.total % p.numero);
      const saldo = Math.max(0, importe - rest);
      rest -= importe - saldo;
      if (limite < out.hoy) p.vencido += saldo;
      return { fecha, limite, importe, saldo };
    });
  }
  return out;
}
async function snapshot(client) {
  const { data, error } = await client.rpc("cartera_estado");
  if (error)
    fail(
      error.code === "PGRST303" ? 401 : 503,
      "No se pudo consultar la cartera. Vuelve a intentarlo en unos minutos.",
    );
  if (!data?.puesto)
    fail(403, "Esta cuenta no está autorizada para la cartera.");
  const { data: { session } } = await client.auth.getSession();
  const user = session?.user;
  return { ...expand(data), cuenta: {
    correo: user?.email, desde: user?.created_at, ingreso: user?.last_sign_in_at,
  } };
}
// Una clave temporal nunca crea una sesión ni se almacena en texto claro.
async function temporaryToken(url, apikey, correo, clave) {
  if (!/^TMP-[A-Za-z0-9_-]{22}$/.test(clave)) return null;
  const key = Buffer.from(clave.slice(4), "base64url");
  if (key.toString("base64url") !== clave.slice(4)) return null;
  const huella = createHash("sha256").update(key).digest("hex");
  const r = await fetch(url + "/functions/v1/segunda-prestamista", {
    method: "POST", headers: {apikey, "Content-Type":"application/json"},
    body: JSON.stringify({accion:"comprobar",correo,huella}),
  });
  if (!r.ok) fail(503,"No se pudo comprobar la contraseña temporal.");
  const {paquete} = await r.json();
  if (!paquete) return null;
  try {
    const [digest,iv,hex] = paquete.split(".");
    if (digest !== huella) return null;
    const body = Buffer.from(hex,"hex");
    const cipher = createDecipheriv("aes-128-gcm",key,Buffer.from(iv,"hex"));
    cipher.setAAD(Buffer.from(correo));
    cipher.setAuthTag(body.subarray(-16));
    return Buffer.concat([cipher.update(body.subarray(0,-16)),cipher.final()]).toString();
  } catch { return null; }
}

export async function shared(path, req, b, cents) {
  if (path === "/login" && !correoValido(b?.email)) fail(400, errorCorreo);
  if (path === "/invitaciones" && b?.accion === "invitar") {
    if (!correoValido(b.correo)) fail(400, errorCorreo);
    b = { ...b, correo: b.correo.trim() };
  }
  if (["/invitacion","/restablecer","/cambiar-clave"].includes(path) &&
      (typeof b?.password !== "string" || Array.from(b.password).length < 8))
    fail(400, "La contraseña debe tener al menos 8 caracteres");
  const key = req.headers.authorization?.replace(/^Bearer /, "");
  if (secret?.length !== 32) fail(503, "La aplicación no está disponible en este momento. Inténtalo más tarde.");
  const url = process.env.SUPABASE_URL,
    token = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (
    !url ||
    !token?.startsWith("sb_publishable_") ||
    !/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(url)
  )
    fail(503, "La aplicación no está disponible en este momento. Inténtalo más tarde.");
  const client = createClient(url, token, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
  if (["/login", "/restablecer", "/invitacion"].includes(path) && req.method === "POST") {
    const correo = String(b.email || "").trim().toLowerCase();
    if (path === "/login" && /^TMP-[A-Za-z0-9_-]{22}$/.test(String(b.password).trim())) {
      const valid = await temporaryToken(url,token,correo,String(b.password).trim());
      if (!valid) fail(401, errorAcceso);
      return { primerIngreso:true };
    }
    if (path === "/restablecer" || path === "/invitacion") {
      const invite = path === "/invitacion";
      if (invite && b.temporal) {
        if (typeof b.temporal !== "string" || String(b.password).trim() === b.temporal ||
            /^TMP-[A-Za-z0-9_-]{22}$/.test(String(b.password).trim()))
          fail(400,"Elige una contraseña personal diferente a la temporal.");
        b.token = await temporaryToken(url, token, correo, b.temporal);
        if (!b.token) fail(400,"Contraseña temporal inválida o vencida. Solicita otra.");
      }
      if (typeof b.token !== "string" || !b.token || b.token.length > 512)
        fail(400, "El enlace no es válido. Solicita uno nuevo.");
      const nombre = String(b.nombre || "").trim().replace(/\s+/g, " ");
      if (invite && (nombre.length < 2 || nombre.length > 80))
        fail(400, "Escribe tu nombre (de 2 a 80 caracteres).");
      const verified = await client.auth.verifyOtp({
        type: invite ? "invite" : "recovery",
        token_hash: b.token,
      });
      if (verified.error || !verified.data.session)
        fail(400, "El enlace no es válido o ha caducado. Solicita uno nuevo.");
      try {
        const { error } = await client.auth.updateUser({
          password: b.password,
          ...(invite ? { data: { nombre } } : {}),
        });
        if (error)
          fail(
            400,
            "No se pudo cambiar la contraseña. Solicita un enlace nuevo y elige una contraseña diferente.",
          );
        if (invite) {
          const result = await client.rpc("cartera_perfil", { nuevo: nombre });
          if (result.error || !result.data)
            fail(409, "Contraseña guardada. Inicia sesión para completar el alta o consulta con quien te invitó.");
        }
        return { ok: true };
      } finally {
        await client.auth.signOut({ scope: "local" });
      }
    }
    const { data: login, error } = await client.auth.signInWithPassword({
      email: String(b.email).trim(),
      password: String(b.password),
    });
    if (error)
      fail(401, errorAcceso);
    try {
      let result;
      try { result = await snapshot(client); }
      catch (e) {
        // Reintenta un alta interrumpida. La base verifica el UUID y el correo, no los metadatos.
        const nombre = login.user.user_metadata?.nombre;
        if (e.status !== 403 || !nombre) throw e;
        const activation = await client.rpc("cartera_perfil", { nuevo: nombre });
        if (!activation.data) throw e;
        result = await snapshot(client);
      }
      const session = seal(login.session);
      return { ...result, session };
    } catch (e) {
      await client.auth.signOut({ scope: "local" });
      if (e.status === 403 || e.status === 401) fail(401, errorAcceso);
      throw e;
    }
  }
  const saved = unseal(key);
  if (!saved || (await client.auth.getUser(saved.access_token)).error ||
      (await client.auth.setSession(saved)).error)
    fail(401, "Inicia sesión para continuar.");
  if (req.method === "POST" && path === "/logout") {
    await client.auth.signOut({ scope: "local" });
    return {};
  }
  if (req.method === "GET" && path === "/datos") return snapshot(client);
  if (req.method !== "POST") fail(405, "Método no permitido.");
  if (path === "/cambiar-clave") {
    const {data: identity} = await client.auth.getUser();
    if (!identity.user?.email || typeof b.actual !== "string" || !b.actual)
      fail(400, "Ingresa tu contraseña actual.");
    const check = createClient(url, token, {
      auth: {persistSession:false, autoRefreshToken:false, detectSessionInUrl:false}
    });
    const {error} = await check.auth.signInWithPassword({ email:identity.user.email, password:b.actual });
    if (error) fail(400, "No se pudo verificar la contraseña actual.");
    try {
      const result = await check.auth.updateUser({password:b.password, current_password:b.actual});
      if (result.error) fail(400,"No se pudo guardar. Elige una contraseña diferente de la actual.");
      return {ok:true};
    } finally {
      await check.auth.signOut({scope:"local"}).catch(() => {});
    }
  }
  if (path === "/perfil") {
    const nombre = String(b.nombre || "").trim().replace(/\s+/g, " ");
    if (nombre.length < 2 || nombre.length > 80) fail(400, "Revisa tu nombre.");
    const result = await client.rpc("cartera_perfil", { nuevo: nombre });
    if (!result.data || result.error) fail(400, "No se pudo actualizar el nombre.");
    return snapshot(client);
  }
  if (path === "/invitaciones") {
    const response = await fetch(url + "/functions/v1/segunda-prestamista", {
      method: "POST",
      headers: { apikey: token, Authorization: "Bearer " + saved.access_token, "Content-Type": "application/json" },
      body: JSON.stringify({ accion: b.accion, correo: b.correo, version: b.version }),
    });
    const result = await response.json();
    if (!response.ok) fail(response.status === 403 ? 400 : response.status,
      result.error || "No se pudo gestionar la invitación.");
    return result;
  }
  let query;
  switch (path) {
    case "/clientes":
      query = client.from("cartera_clientes").insert({
        nombre: b.nombre.trim(),
        documento: b.documento.trim().toUpperCase(),
        telefono: (b.telefono || "").trim(),
      });
      break;
    case "/prestamos":
      query = client.from("cartera_prestamos").insert({
        cliente: Number(b.cliente),
        capital: cents(b.capital),
        tasa: cents(b.tasa, 0),
        inicio: b.inicio,
        primera: b.primera,
        numero: Number(b.numero),
        plan: b.plan,
      });
      break;
    case "/pagos":
      query = client.from("cartera_pagos").insert({
        prestamo: Number(b.id),
        fecha: b.fecha,
        importe: cents(b.importe),
        repeticion: b.repeticion ?? 0,
        nota: (b.nota || "").trim(),
      });
      break;
    case "/ajustes":
      query = client
        .from("cartera_ajustes")
        .update({
          ...(b.tasa_inicial === undefined ? {} : { tasa_inicial: cents(b.tasa_inicial, 0) }),
          dias: Number(b.dias),
          metodo: b.metodo,
          plan: b.plan,
          simbolo: "BOB",
        })
        .eq("id", 1);
      break;
    default:
      fail(404, "Ruta desconocida.");
  }
  const { data, error } = await query.select("id").single();
  if (error)
    fail(
      400,
      error.code === "23505"
        ? path === "/pagos" ? "Pago coincidente. Actualiza la página y revisa el Kardex." : "Ya existe ese documento."
        : error.code === "P0001"
          ? error.message
          : "No se guardó el cambio. Revisa los datos y permisos.",
    );
  try {
    return { ...(await snapshot(client)), guardado: data.id };
  } catch {
    fail(503, "Cambio guardado. Recarga la página antes de continuar.");
  }
}
