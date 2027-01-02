import { erroresCliente, camposExtendidosCliente, erroresDuplicadosCliente } from "./public/cliente.mjs";
import { esTipoInteresValido, plazoSugeridoMeses } from "./public/interes.mjs";
import { correoValido, errorCorreo, errorAcceso, sugerirCorreo, errorCorreoDominio } from "./public/correo.mjs";
import { createClient } from "@supabase/supabase-js";
import { createHash, randomBytes, createCipheriv, createDecipheriv } from "node:crypto";
import { dueDate, addDays } from "./public/calendario.mjs";
import {
  notificarBienvenidaCliente,
  notificarPrestamoNuevo,
  notificarPagoNuevo,
  notificarPrestamoActualizado,
  notificarPrestamoAnulado,
  notificarPagoActualizado,
  notificarPagoAnulado,
} from "./correo-clientes.mjs";
// Sesión opaca para el navegador, compartida entre instancias de Vercel.
const secret = process.env.SESSION_KEY
  ? Buffer.from(process.env.SESSION_KEY, "hex")
  : (process.env.VERCEL || process.env.NETLIFY) ? null : randomBytes(32);
function seal({access_token, refresh_token, expires_at}, recovery = false, deadline = null) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", secret, iv);
  const exp = expires_at ? expires_at * 1000 : Infinity;
  const until = Math.min(exp, Date.now() + (recovery ? 300000 : 3600000), deadline ?? Infinity);
  const body = cipher.update(JSON.stringify({access_token, refresh_token, until, recovery}));
  return Buffer.concat([iv, body, cipher.final(), cipher.getAuthTag()]).toString("base64url");
}
function unseal(value, recovery = false) {
  try {
    if (!value || value.length > 7000) return null;
    const buf = Buffer.from(value, "base64url");
    const cipher = createDecipheriv("aes-256-gcm", secret, buf.subarray(0, 12));
    cipher.setAuthTag(buf.subarray(-16));
    const payload = JSON.parse(Buffer.concat([cipher.update(buf.subarray(12,-16)), cipher.final()]).toString());
    return Boolean(payload.recovery) === recovery && payload.until > Date.now() ? payload : null;
  } catch { return null; }
}
function fail(status, message, data) {
  throw Object.assign(new Error(message), { status, ...(data ? { data } : {}) });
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

async function recoveryPermission(client, permiso, consumir) {
  const {data,error} = await client.rpc("cartera_permiso_recuperacion", {
    huella_in:createHash("sha256").update(permiso).digest("hex"), consumir
  });
  if (error) fail(503,"No se pudo comprobar el permiso de recuperación.");
  return data === true;
}
const invalidCode = "El código es incorrecto o ha vencido. Usa el último código recibido o pulsa Reenviar código.";
const samePasswordMessage = "La nueva contraseña no puede ser igual a tu contraseña actual. Ingresa una contraseña diferente.";
const isSamePasswordError = error =>
  error?.code === "same_password" ||
  /different from the old password/i.test(error?.message || "");
function makeSupabaseClient(url, token) {
  let lastNonJsonStatus = null;
  const client = createClient(url, token, {
    global: {
      fetch: async (input, init) => {
        const response = await fetch(input, init);
        if (!response.ok) {
          const contentType = response.headers.get("content-type") || "";
          if (!contentType.includes("application/json")) {
            lastNonJsonStatus = response.status;
            const target = typeof input === "string" ? input : input instanceof URL ? input.href : input?.url || "";
            let pathName = "";
            try { pathName = new URL(target).pathname; } catch {}
            console.error("supabase_non_json", {
              status: response.status,
              contentType,
              cfRay: response.headers.get("cf-ray"),
              server: response.headers.get("server"),
              path: pathName,
            });
          }
        }
        return response;
      },
    },
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
  return { client, nonJsonStatus: () => lastNonJsonStatus };
}

const mxCache = new Map();
const MX_TTL_MS = 5 * 60 * 1000;
const errorDominioInvalido = "Este dominio de correo no existe o no puede recibir mensajes. Usa un proveedor real (ej. gmail.com, hotmail.com, outlook.com, yahoo.com).";

async function consultarDominioMx(correo) {
  const dominio = String(correo || "").trim().toLowerCase().split("@")[1] || "";
  if (!dominio || /^(?:example\.(?:com|org|net)|localhost)$/.test(dominio) || /\.(?:test|local|invalid)$/.test(dominio))
    return true;
  const cached = mxCache.get(dominio);
  if (cached && cached.expira > Date.now()) return cached.valido;
  let resp;
  try {
    resp = await fetch(
      `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(dominio)}&type=MX`,
      { headers: { accept: "application/dns-json" }, signal: AbortSignal.timeout(2500) },
    );
  } catch {
    return true; // Si DNS no responde, no bloquear correos legítimos.
  }
  if (!resp?.ok) return true;
  let data;
  try {
    data = await resp.json();
  } catch {
    return true;
  }
  if (typeof data?.Status !== "number") return true;
  const tieneMx = Array.isArray(data.Answer) && data.Answer.some(a => a?.type === 15);
  const valido = !(data.Status === 3 || (data.Status === 0 && !tieneMx));
  if (mxCache.size > 500) mxCache.clear();
  mxCache.set(dominio, { valido, expira: Date.now() + MX_TTL_MS });
  return valido;
}

async function verificarDominioMx(correo) {
  if (!await consultarDominioMx(correo)) fail(400, errorDominioInvalido);
}
async function recoverAccount(client, body, nonJsonStatus = () => null) {
  if (body.accion === "guardar") {
    if (typeof body.password !== "string" || Array.from(body.password).length < 8)
      fail(400, "La contraseña debe tener al menos 8 caracteres");
    if (/\s/.test(body.password)) fail(400, "La contraseña no admite espacios.");
    const grant = unseal(body.permiso,true);
    const expired = "La verificación ha vencido. Solicita un código nuevo.";
    if (!grant) fail(400, expired, { requiereCodigo: true });
    const {data:sessionData, error} = await client.auth.setSession(grant);
    if (error || !await recoveryPermission(client,body.permiso,true)) fail(400, expired, { requiereCodigo: true });
    const activeSession = sessionData?.session ?? grant;
    let keepSession = false;
    try {
      const result = await client.auth.updateUser({password:body.password});
      if (result.error) {
        if (isSamePasswordError(result.error)) {
          if (grant.until <= Date.now()) fail(400, expired, { requiereCodigo: true });
          const nextPermiso = seal(activeSession, true, grant.until);
          if (!await recoveryPermission(client, nextPermiso, false))
            fail(400, expired, { requiereCodigo: true });
          keepSession = true;
          fail(409, samePasswordMessage, { codigo: "same_password", permiso: nextPermiso });
        }
        fail(400, "No se pudo guardar la contraseña. Solicita otro código y elige una contraseña diferente.", { requiereCodigo: true });
      }
      return {ok:true};
    } finally {
      if (!keepSession) await client.auth.signOut({scope:"local"});
    }
  }
  if (!correoValido(body.email)) fail(400, errorCorreo);
  const email = body.email.trim();
  if (body.accion === "enviar") {
    const {error} = await client.auth.resetPasswordForEmail(email);
    if (error?.status === 429) fail(429, "Espera unos minutos antes de solicitar otro código.");
    if (error && error.code !== "user_not_found")
      fail(503, "No se pudo enviar el código. Inténtalo más tarde.");
    return {ok:true};
  }
  if (body.accion !== "verificar" || typeof body.codigo !== "string" || !/^[0-9]{6}$/.test(body.codigo))
    fail(400, "Ingresa los seis dígitos del código.");
  const {data,error} = await client.auth.verifyOtp({email,token:body.codigo,type:"recovery"});
  if (error?.name === "AuthUnknownError")
    fail(503, `El servicio de autenticación rechazó temporalmente la solicitud (HTTP ${nonJsonStatus() || "desconocido"}). Vuelve a intentarlo en unos segundos.`);
  if (error?.status === 429) fail(429, "Demasiados intentos. Vuelve a intentarlo más tarde.");
  if (error?.status >= 500 || error?.status === 0)
    fail(503, "No se pudo verificar el código. Vuelve a intentarlo.");
  if (error || !data.session || !data.user) fail(400, invalidCode);
  const permiso = seal(data.session,true);
  if (!await recoveryPermission(client,permiso,false)) {
    await client.auth.signOut({scope:"local"}).catch(() => {});
    fail(403, "Esta cuenta no tiene acceso activo a la cartera. Si fue bloqueada o su invitación fue cancelada, comunícate con la administradora.");
  }
  return {permiso};
}

export async function shared(path, req, b, cents) {
  if ((path === "/login" || (path === "/invitacion" && b?.temporal)) && !correoValido(b?.email))
    fail(400, errorCorreo);
  if (["/login", "/invitacion", "/cambiar-clave", "/cambiar-correo"].includes(path) &&
      [b?.password, b?.actual, b?.temporal].some(value => typeof value === "string" && /\s/.test(value)))
    fail(400, "La contraseña no admite espacios.");
  if (path === "/invitaciones" && b?.accion === "invitar") {
    if (!correoValido(b.correo)) fail(400, errorCorreo);
    b = { ...b, correo: b.correo.trim() };
  }
  if (["/invitacion","/cambiar-clave"].includes(path) &&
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
  const { client, nonJsonStatus } = makeSupabaseClient(url, token);
  if (path === "/recuperar" && req.method === "POST") return recoverAccount(client, b, nonJsonStatus);
  if (["/login", "/invitacion"].includes(path) && req.method === "POST") {
    const correo = String(b.email || "").trim().toLowerCase();
    if (path === "/login" && /^TMP-[A-Za-z0-9_-]{22}$/.test(String(b.password))) {
      const valid = await temporaryToken(url,token,correo,String(b.password));
      if (!valid) fail(401, errorAcceso);
      return { primerIngreso:true };
    }
    if (path === "/invitacion") {
      if (b.temporal) {
        if (typeof b.temporal !== "string" || String(b.password) === b.temporal ||
            /^TMP-[A-Za-z0-9_-]{22}$/.test(String(b.password)))
          fail(400,"Elige una contraseña personal diferente a la temporal.");
        b.token = await temporaryToken(url, token, correo, b.temporal);
        if (!b.token) fail(400,"Contraseña temporal inválida o vencida. Solicita otra.");
      }
      if (typeof b.token !== "string" || !b.token || b.token.length > 512)
        fail(400, "El enlace no es válido. Solicita uno nuevo.");
      const nombre = String(b.nombre || "").trim().replace(/\s+/g, " ");
      if (nombre.length < 2 || nombre.length > 80)
        fail(400, "Escribe tu nombre (de 2 a 80 caracteres).");
      const verified = await client.auth.verifyOtp({
        type: "invite",
        token_hash: b.token,
      });
      if (verified.error || !verified.data.session)
        fail(400, "El enlace no es válido o ha caducado. Solicita uno nuevo.");
      try {
        const { error } = await client.auth.updateUser({
          password: b.password,
          data: { nombre },
        });
        if (error)
          fail(
            400,
            "No se pudo cambiar la contraseña. Solicita un enlace nuevo y elige una contraseña diferente.",
          );
        const result = await client.rpc("cartera_perfil", { nuevo: nombre });
        if (result.error || !result.data)
          fail(409, "Contraseña guardada. Inicia sesión para completar el alta o consulta con quien te invitó.");
        return { ok: true };
      } finally {
        await client.auth.signOut({ scope: "local" });
      }
    }
    const { data: login, error } = await client.auth.signInWithPassword({
      email: String(b.email).trim(),
      password: String(b.password),
    });
    if (error) {
      if (error.name === "AuthUnknownError")
        fail(503, `El servicio de autenticación rechazó temporalmente la solicitud (HTTP ${nonJsonStatus() || "desconocido"}). Vuelve a intentarlo en unos segundos.`);
      if (error.status === 429)
        fail(429, "Demasiados intentos de acceso. Espera unos minutos e inténtalo de nuevo.");
      if (error.name === "AuthRetryableFetchError" || error.status === 0 || error.status >= 500) {
        console.error("login_auth_error", { name: error.name, status: error.status, code: error.code });
        fail(503, "No se pudo conectar con el servicio de autenticación. Vuelve a intentarlo en unos segundos.");
      }
      if (error.code !== "invalid_credentials") {
        console.error("login_rejected", { name: error.name, status: error.status, code: error.code });
      }
      fail(401, errorAcceso);
    }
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
  const authUser = saved ? await client.auth.getUser(saved.access_token) : null;
  if (!saved || authUser.error || (await client.auth.setSession(saved)).error)
    fail(401, "Inicia sesión para continuar.");
  if (req.method === "POST" && path === "/logout") {
    await client.auth.signOut({ scope: "local" });
    return {};
  }
  if (req.method === "GET" && path === "/datos") return snapshot(client);
  if (req.method !== "POST") fail(405, "Método no permitido.");
  if (path === "/verificar-correo") {
    const correo = typeof b?.correo === "string" ? b.correo.trim().toLowerCase() : "";
    const sug = sugerirCorreo(correo);
    if (sug) return { valido: false, sugerencia: sug, error: errorCorreoDominio(sug) };
    if (!correoValido(correo)) return { valido: false, error: errorCorreo };
    const mxOk = await consultarDominioMx(correo);
    if (!mxOk) return { valido: false, error: errorDominioInvalido };
    return { valido: true };
  }
  if (path === "/cambiar-clave") {
    const {data: identity} = await client.auth.getUser();
    if (!identity.user?.email || typeof b.actual !== "string" || !b.actual)
      fail(400, "Ingresa tu contraseña actual.");
    if (b.password === b.actual) fail(400, samePasswordMessage);
    const { client: check, nonJsonStatus: checkNonJsonStatus } = makeSupabaseClient(url, token);
    const {error} = await check.auth.signInWithPassword({ email:identity.user.email, password:b.actual });
    if (error?.name === "AuthUnknownError")
      fail(503, `El servicio de autenticación rechazó temporalmente la solicitud (HTTP ${checkNonJsonStatus() || "desconocido"}). Vuelve a intentarlo en unos segundos.`);
    if (error) fail(400, "No se pudo verificar la contraseña actual.");
    try {
      const result = await check.auth.updateUser({password:b.password, current_password:b.actual});
      if (result.error) {
        if (result.error.name === "AuthUnknownError")
          fail(503, `El servicio de autenticación rechazó temporalmente la solicitud (HTTP ${checkNonJsonStatus() || "desconocido"}). Vuelve a intentarlo en unos segundos.`);
        fail(400, isSamePasswordError(result.error) ? samePasswordMessage : "No se pudo guardar la contraseña. Revisa los requisitos e inténtalo de nuevo.");
      }
      return {ok:true};
    } finally {
      await check.auth.signOut({scope:"local"}).catch(() => {});
    }
  }
  if (path === "/cambiar-correo") {
    const { data: identity } = await client.auth.getUser();
    const currentEmail = identity.user?.email;
    if (!currentEmail || !identity.user?.id) fail(401, "Inicia sesión para continuar.");
    if (b.accion === "solicitar") {
      if (typeof b.actual !== "string" || !b.actual)
        fail(400, "Ingresa tu contraseña actual.");
      const sug = sugerirCorreo(b.correo);
      if (sug) fail(400, errorCorreoDominio(sug));
      if (!correoValido(b.correo)) fail(400, errorCorreo);
      const nuevo = b.correo.trim().toLowerCase();
      if (nuevo === currentEmail.toLowerCase())
        fail(400, "El nuevo correo debe ser diferente al actual.");
      await verificarDominioMx(nuevo);
      const { client: check, nonJsonStatus: checkNonJsonStatus } = makeSupabaseClient(url, token);
      const { error: authErr } = await check.auth.signInWithPassword({ email: currentEmail, password: b.actual });
      if (authErr?.name === "AuthUnknownError")
        fail(503, `El servicio de autenticación rechazó temporalmente la solicitud (HTTP ${checkNonJsonStatus() || "desconocido"}). Vuelve a intentarlo en unos segundos.`);
      if (authErr?.status === 429)
        fail(429, "Demasiados intentos. Espera unos minutos e inténtalo de nuevo.");
      if (authErr) fail(400, "No se pudo verificar la contraseña actual.");
      try {
        const result = await check.auth.updateUser({ email: nuevo });
        if (result.error) {
          if (result.error.name === "AuthUnknownError")
            fail(503, `El servicio de autenticación rechazó temporalmente la solicitud (HTTP ${checkNonJsonStatus() || "desconocido"}). Vuelve a intentarlo en unos segundos.`);
          if (result.error.status === 429)
            fail(429, "Espera unos minutos antes de solicitar otro cambio de correo.");
          if (["email_exists", "user_already_exists"].includes(result.error.code) ||
              /already.*(?:registered|exists)/i.test(result.error.message || ""))
            fail(409, "Ese correo ya está en uso por otra cuenta.");
          fail(400, "No se pudo iniciar el cambio de correo. Revisa los datos e inténtalo más tarde.");
        }
        return { ok: true, correo: nuevo };
      } finally {
        await check.auth.signOut({ scope: "local" }).catch(() => {});
      }
    }
    if (b.accion === "confirmar") {
      if (!correoValido(b.correo)) fail(400, errorCorreo);
      if (typeof b.codigo !== "string" || !/^[0-9]{6}$/.test(b.codigo))
        fail(400, "Ingresa los seis dígitos del código.");
      const destino = b.correo.trim().toLowerCase();
      const { client: verifier, nonJsonStatus: verifyNonJsonStatus } = makeSupabaseClient(url, token);
      const { data: verified, error: verifyErr } = await verifier.auth.verifyOtp({
        email: destino, token: b.codigo, type: "email_change",
      });
      if (verifyErr?.name === "AuthUnknownError")
        fail(503, `El servicio de autenticación rechazó temporalmente la solicitud (HTTP ${verifyNonJsonStatus() || "desconocido"}). Vuelve a intentarlo en unos segundos.`);
      if (verifyErr?.status === 429)
        fail(429, "Demasiados intentos. Vuelve a intentarlo más tarde.");
      if (verifyErr?.status >= 500 || verifyErr?.status === 0)
        fail(503, "No se pudo verificar el código. Vuelve a intentarlo.");
      if (verifyErr || !verified?.user)
        fail(400, "El código es incorrecto o ha vencido. Usa el último código recibido.");
      if (verified.user.id !== identity.user.id) {
        await verifier.auth.signOut({ scope: "local" }).catch(() => {});
        fail(403, "El código no corresponde a tu cuenta.");
      }
      if (!verified.session) {
        return {
          ok: true,
          completado: false,
          mensaje: "Código verificado, pero falta completar la confirmación en Supabase.",
        };
      }
      const nextSession = seal(verified.session);
      const snap = await snapshot(verifier);
      return { ...snap, ok: true, completado: true, session: nextSession };
    }
    fail(400, "Acción no válida.");
  }
  if (path === "/perfil") {
    const nombre = String(b.nombre || "").trim().replace(/\s+/g, " ");
    if (nombre.length < 2 || nombre.length > 80) fail(400, "Revisa tu nombre.");
    const result = await client.rpc("cartera_perfil", { nuevo: nombre });
    if (!result.data || result.error) fail(400, "No se pudo actualizar el nombre.");
    return snapshot(client);
  }
  if (path === "/invitaciones") {
    const cambio = ["bloquear","reactivar","eliminar_cuenta"].includes(b.accion);
    if (cambio && typeof b.usuario !== "string") fail(400, "Selecciona una cuenta.");
    const {data: accesos, error} = await client.rpc("cartera_gestion_accesos", {
      operacion: cambio ? b.accion : "estado", destino: cambio ? b.usuario : null
    });
    // Conservar las invitaciones existentes hasta aplicar la migración.
    if (error && error.code !== "PGRST202") {
      if (error.code === "42501") fail(403, "Solo la administradora puede gestionar accesos.");
      fail(400, "No se pudo consultar o cambiar el acceso. Actualiza la lista.");
    }
    if (cambio && !accesos) fail(409, "El bloqueo de cuentas aún no está habilitado.");
    if (cambio || (accesos && b.accion === "estado")) return accesos;
    const correoInvitar = typeof b.correo === "string" ? b.correo.trim().toLowerCase() : "";
    const ownEmail = authUser?.data?.user?.email?.trim().toLowerCase() || "";
    if (b.accion === "invitar" && b.version == null) {
      const sug = sugerirCorreo(correoInvitar);
      if (sug) fail(400, errorCorreoDominio(sug));
      if (!correoValido(correoInvitar)) fail(400, errorCorreo);
      if (ownEmail && correoInvitar === ownEmail)
        fail(409, "Este correo ya está en uso por tu propia cuenta. Ingresa el correo de otra persona.");
      if (accesos?.activas?.some(x => String(x.correo || "").trim().toLowerCase() === correoInvitar))
        fail(409, "Este correo ya está en uso en la cartera. Ingresa un correo diferente.");
      await verificarDominioMx(correoInvitar);
    }
    const response = await fetch(url + "/functions/v1/segunda-prestamista", {
      method: "POST",
      headers: { apikey: token, Authorization: "Bearer " + saved.access_token, "Content-Type": "application/json" },
      body: JSON.stringify({ accion: b.accion, correo: b.correo, version: b.version }),
    });
    const result = await response.json();
    if (!response.ok) {
      let msg = result.error || "No se pudo gestionar la invitación.";
      let status = response.status === 403 ? 400 : response.status;
      if (b.accion === "invitar" && msg === "Escribe el correo de la otra prestamista.") {
        status = ownEmail && correoInvitar === ownEmail ? 409 : 400;
        msg = ownEmail && correoInvitar === ownEmail
          ? "Este correo ya está en uso por tu propia cuenta. Ingresa el correo de otra persona."
          : "Ingresa un correo electrónico válido de otra persona.";
      } else if (b.accion === "invitar" && msg === "Ese correo no está disponible para una nueva invitación.") {
        status = 409;
        msg = "Este correo ya está en uso o tiene una invitación activa. Ingresa un correo diferente.";
      }
      fail(status, msg);
    }
    if (accesos) result.activas = accesos.activas;
    return result;
  }
  let data, error;
  const corregir = b.operacion === "editar" || b.operacion === "anular";
  if (b.operacion && !corregir) fail(400, "Operación no válida.");
  if (corregir && !["/clientes","/prestamos","/pagos"].includes(path)) fail(400,"Registro no válido.");
  if (b.operacion === "anular" && path === "/clientes") fail(400, "No se puede anular un cliente.");
  let campos;
  if (b.operacion !== "anular") switch (path) {
    case "/clientes": {
      const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/La_Paz" }).format(new Date());
      const [errorCliente] = Object.values(erroresCliente(b, { hoy }));
      if (errorCliente) fail(400, errorCliente);
      const correoCliente = b.correo?.trim().toLowerCase() || null;
      if (correoCliente) await verificarDominioMx(correoCliente);
      campos = {
        nombre: b.nombre.trim().replace(/\s+/g, " ").normalize("NFC"),
        documento: b.documento.trim(),
        telefono: (b.telefono ?? "").trim(),
        correo: correoCliente,
        ...camposExtendidosCliente(b),
      };
      const { data: existentes } = await client
        .from("cartera_clientes")
        .select("id,nombre,documento,telefono,correo");
      const dupes = erroresDuplicadosCliente(campos, existentes || [], corregir ? b.registro : null);
      const primerCampo = ["nombre", "documento", "telefono", "correo"].find((k) => dupes[k]);
      if (primerCampo) fail(409, dupes[primerCampo], { campo: primerCampo });
      break;
    }
    case "/prestamos": {
      if (!["weekly", "fortnight", "monthly"].includes(b.plan))
        fail(400, "Solo se permiten cuotas semanales, quincenales o mensuales.");
      const numero = Number(b.numero);
      if (!Number.isInteger(numero) || numero < 2 || numero > 360)
        fail(400, "El préstamo debe tener entre 2 y 360 cuotas.");
      const tipoInteres = b.tipo_interes ?? "mensual";
      if (!esTipoInteresValido(tipoInteres))
        fail(400, "Selecciona un tipo de interés válido (Mensual o Anual).");
      const plazoMeses = plazoSugeridoMeses(b.plan, numero);
      campos = {
        ...(corregir ? {} : {cliente: Number(b.cliente)}),
        capital: cents(b.capital),
        tasa: cents(b.tasa, 0),
        tipo_interes: tipoInteres,
        plazo_meses: plazoMeses,
        inicio: b.inicio,
        primera: b.primera,
        numero,
        plan: b.plan,
      };
      break;
    }
    case "/pagos":
      campos = {
        prestamo: Number(b.id),
        fecha: b.fecha,
        importe: cents(b.importe),
        repeticion: b.repeticion ?? 0,
        nota: (b.nota || "").trim(),
      };
      break;
    case "/ajustes": {
      if (b.plan !== undefined && !["weekly", "fortnight", "monthly"].includes(b.plan))
        fail(400, "Solo se permiten cuotas semanales, quincenales o mensuales.");
      let avisoDias;
      if (b.aviso_dias !== undefined && b.aviso_dias !== "") {
        avisoDias = Number(b.aviso_dias);
        if (!Number.isInteger(avisoDias) || avisoDias < 0 || avisoDias > 60)
          fail(400, "Los días de aviso próximo deben estar entre 0 y 60.");
      }
      const query = client
        .from("cartera_ajustes")
        .update({
          ...(b.tasa_inicial === undefined ? {} : { tasa_inicial: cents(b.tasa_inicial, 0) }),
          dias: b.dias === undefined ? 0 : Number(b.dias),
          metodo: b.metodo,
          ...(b.plan === undefined ? {} : { plan: b.plan }),
          ...(avisoDias === undefined ? {} : { aviso_dias: avisoDias }),
          simbolo: "BOB",
        })
        .eq("id", 1);
      ({ data, error } = await query.select("id").single());
      break;
    }
    default:
      fail(404, "Ruta desconocida.");
  }
  let previo = null;
  if (corregir) {
    if (!Number.isInteger(b.registro) || typeof b.motivo !== "string" || !b.motivo.trim())
      fail(400,"Indica el motivo del cambio.");
    if (b.notificar !== false && (path === "/prestamos" || path === "/pagos" || (path === "/clientes" && b.operacion !== "anular"))) {
      try {
        const before = await snapshot(client);
        if (path === "/clientes") {
          const c = before.clientes.find(x => x.id === b.registro);
          if (c) previo = { correo: c.correo || "" };
        } else if (path === "/prestamos") {
          const p = before.prestamos.find(x => x.id === b.registro);
          const c = p && before.clientes.find(x => x.id === p.cliente);
          if (p && c) previo = { prestamo: p, cliente: c };
        } else {
          const p = before.prestamos.find(x => x.pagos?.some(g => g.id === b.registro));
          const pago = p?.pagos?.find(g => g.id === b.registro);
          const c = p && before.clientes.find(x => x.id === p.cliente);
          if (p && pago && c) previo = { prestamoId: p.id, pago, cliente: c };
        }
      } catch { /* No bloquear la corrección si falla la lectura previa para el correo. */ }
    }
    const result = await client.rpc("cartera_corregir", {
      tipo:path.slice(1), registro:b.registro, version_in:b.revision ?? 0,
      anular:b.operacion === "anular", razon:b.motivo.trim(), campos:campos || {}
    });
    error = result.error;
    if (error?.code === "PGRST202") fail(409,"Las correcciones aún no están habilitadas en esta base de datos.");
    if (error?.code === "42501") fail(403,"No tienes permiso para realizar esta operación.");
    data = {id:result.data};
  } else if (campos) {
    ({data,error} = await client.from("cartera_" + path.slice(1)).insert(campos).select("id").single());
  }
  if (error?.code === "23505" && path === "/clientes") {
    const det = `${error.message || ""} ${error.details || ""}`.toLowerCase();
    if (det.includes("nombre")) fail(409, "Ya existe un cliente registrado con este nombre completo.", { campo: "nombre" });
    if (det.includes("telefono")) fail(409, "Ya existe un cliente registrado con este número de celular.", { campo: "telefono" });
    if (det.includes("correo")) fail(409, "Ya existe un cliente registrado con este correo electrónico.", { campo: "correo" });
    fail(409, "Ya existe un cliente con esta cédula de identidad.", { campo: "documento" });
  }
  if (error?.code === "42501")
    fail(403, path === "/clientes"
      ? "No tienes permiso para registrar clientes con esta cuenta."
      : "No tienes permiso para realizar esta operación.");
  if (error?.code === "PGRST301" || error?.code === "PGRST303")
    fail(401, "Tu sesión expiró. Inicia sesión nuevamente.");
  if (error?.code === "23514" && path === "/clientes") {
    const msg = String(error.message || "");
    if (msg.includes("correo")) fail(400, errorCorreo);
    if (msg.includes("documento_vencimiento")) fail(400, "Ingresa una fecha válida de vencimiento de la cédula.");
    if (msg.includes("documento")) fail(400, "La cédula de identidad debe tener exactamente 8 dígitos.");
    if (msg.includes("telefono")) fail(400, "El teléfono debe tener exactamente 8 dígitos.");
    if (msg.includes("nombre")) fail(400, "Revisa el nombre completo del cliente (máximo 120 caracteres).");
    if (msg.includes("domicilio_direccion")) fail(400, "Revisa la dirección del domicilio (máximo 240 caracteres).");
    if (msg.includes("domicilio_detalle")) fail(400, "Revisa el detalle del domicilio (máximo 500 caracteres).");
    if (msg.includes("domicilio_ubicacion")) fail(400, "Revisa la ubicación del domicilio (máximo 500 caracteres).");
    if (msg.includes("negocio_direccion")) fail(400, "Revisa la dirección del negocio (máximo 240 caracteres).");
    if (msg.includes("negocio_detalle")) fail(400, "Revisa el detalle del negocio (máximo 500 caracteres).");
    if (msg.includes("negocio_ubicacion")) fail(400, "Revisa la ubicación del negocio (máximo 500 caracteres).");
    if (msg.includes("actividad_economica")) fail(400, "Revisa la actividad económica (máximo 160 caracteres).");
    if (msg.includes("actividad_inicio")) fail(400, "Ingresa una fecha válida de inicio de actividad.");
    if (msg.includes("referencia_familiar")) fail(400, "La referencia familiar admite hasta 240 caracteres.");
    if (msg.includes("referencia_comercial")) fail(400, "La referencia comercial admite hasta 240 caracteres.");
    if (msg.includes("conyuge")) fail(400, "El campo cónyuge admite hasta 160 caracteres.");
    if (msg.includes("bienes_hogar")) fail(400, "El detalle de bienes del hogar admite hasta 600 caracteres.");
    if (msg.includes("bienes_negocio")) fail(400, "El detalle de bienes del negocio admite hasta 600 caracteres.");
  }
  if (error) {
    if (!["23505", "P0001", "22P02"].includes(error.code)) {
      console.error("db_error", { code: error.code, path });
    }
    fail(
      error.code === "23505" ? 409 : 400,
      error.code === "23505"
        ? path === "/pagos" ? "Pago coincidente. Actualiza la página y revisa el Kardex." : "Ya existe ese documento."
        : error.code === "P0001"
          ? error.message
          : error.code === "22P02"
            ? "Uno de los campos tiene un formato inválido. Revisa los datos."
            : "No se guardó el cambio. Revisa los datos y permisos.",
    );
  }
  let snap;
  try {
    snap = await snapshot(client);
  } catch {
    fail(503, "Cambio guardado. Recarga la página antes de continuar.");
  }
  let correo = null;
  if (b.notificar !== false && path === "/clientes") {
    if (!corregir) {
      const cliente = snap.clientes.find((c) => c.id === data.id);
      if (cliente?.correo) correo = await notificarBienvenidaCliente(cliente, { esActualizacion: false });
    } else if (b.operacion !== "anular") {
      const cliente = snap.clientes.find((c) => c.id === b.registro);
      const antes = String(previo?.correo || "").trim().toLowerCase();
      const despues = String(cliente?.correo || "").trim().toLowerCase();
      if (despues && despues !== antes) {
        correo = await notificarBienvenidaCliente(cliente, { esActualizacion: true });
      }
    }
  } else if (b.notificar !== false && (path === "/prestamos" || path === "/pagos")) {
    if (!corregir) {
      if (path === "/prestamos") {
        const prestamo = snap.prestamos.find((p) => p.id === data.id);
        const cliente = prestamo && snap.clientes.find((c) => c.id === prestamo.cliente);
        correo = prestamo && cliente
          ? { ...(await notificarPrestamoNuevo(cliente, prestamo, snap.ajustes)), tipo: "prestamo_nuevo" }
          : { enviado: false, motivo: "sin_correo", tipo: "prestamo_nuevo" };
      } else {
        const prestamo = snap.prestamos.find((p) => p.id === campos.prestamo);
        const pago = prestamo?.pagos?.find((x) => x.id === data.id);
        const cliente = prestamo && snap.clientes.find((c) => c.id === prestamo.cliente);
        correo = prestamo && pago && cliente
          ? await notificarPagoNuevo(cliente, prestamo, pago, snap.ajustes)
          : { enviado: false, motivo: "sin_correo", tipo: "pago_nuevo" };
      }
    } else {
      const razon = b.motivo.trim();
      if (path === "/prestamos" && b.operacion === "editar") {
        const prestamo = snap.prestamos.find((p) => p.id === b.registro);
        const cliente = prestamo && snap.clientes.find((c) => c.id === prestamo.cliente);
        correo = prestamo && cliente
          ? await notificarPrestamoActualizado(cliente, prestamo, snap.ajustes, razon)
          : { enviado: false, motivo: "sin_correo", tipo: "prestamo_editado" };
      } else if (path === "/prestamos" && b.operacion === "anular" && previo?.prestamo) {
        correo = await notificarPrestamoAnulado(previo.cliente, previo.prestamo, razon);
      } else if (path === "/pagos" && b.operacion === "editar") {
        const prestamo = snap.prestamos.find((p) => p.pagos?.some((x) => x.id === b.registro));
        const pago = prestamo?.pagos?.find((x) => x.id === b.registro);
        const cliente = prestamo && snap.clientes.find((c) => c.id === prestamo.cliente);
        correo = prestamo && pago && cliente
          ? await notificarPagoActualizado(cliente, prestamo, pago, snap.ajustes, razon)
          : { enviado: false, motivo: "sin_correo", tipo: "pago_editado" };
      } else if (path === "/pagos" && b.operacion === "anular" && previo?.pago) {
        const prestamo = snap.prestamos.find((p) => p.id === previo.prestamoId);
        const cliente = prestamo && snap.clientes.find((c) => c.id === prestamo.cliente);
        correo = prestamo && cliente
          ? await notificarPagoAnulado(cliente, prestamo, previo.pago, razon)
          : { enviado: false, motivo: "sin_correo", tipo: "pago_anulado" };
      }
    }
  }
  return { ...snap, guardado: data.id, ...(correo ? { correo } : {}) };
}
