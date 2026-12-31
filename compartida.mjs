import { erroresCliente } from "./public/cliente.mjs";
import { correoValido, errorCorreo, errorAcceso } from "./public/correo.mjs";
import { createClient } from "@supabase/supabase-js";
import { createHash, randomBytes, createCipheriv, createDecipheriv } from "node:crypto";
import { dueDate, addDays } from "./public/calendario.mjs";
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
        const isSamePassword =
          result.error.code === "same_password" ||
          /different from the old password/i.test(result.error.message || "");
        if (isSamePassword) {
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
  if (path === "/restablecer") fail(410, "Solicita un código desde Recuperar acceso.");
  if ((path === "/login" || (path === "/invitacion" && b?.temporal)) && !correoValido(b?.email))
    fail(400, errorCorreo);
  if (["/login", "/invitacion", "/cambiar-clave"].includes(path) &&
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
  if (path === "/recuperar" && req.method === "POST") return recoverAccount(client, b, () => lastNonJsonStatus);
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
        fail(503, `El servicio de autenticación rechazó temporalmente la solicitud (HTTP ${lastNonJsonStatus || "desconocido"}). Vuelve a intentarlo en unos segundos.`);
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
    const response = await fetch(url + "/functions/v1/segunda-prestamista", {
      method: "POST",
      headers: { apikey: token, Authorization: "Bearer " + saved.access_token, "Content-Type": "application/json" },
      body: JSON.stringify({ accion: b.accion, correo: b.correo, version: b.version }),
    });
    const result = await response.json();
    if (!response.ok) fail(response.status === 403 ? 400 : response.status,
      result.error || "No se pudo gestionar la invitación.");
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
      const [errorCliente] = Object.values(erroresCliente(b));
      if (errorCliente) fail(400, errorCliente);
      campos = {
        nombre: b.nombre.trim().normalize("NFC"),
        documento: b.documento.trim(),
        telefono: (b.telefono ?? "").trim(),
        correo: b.correo?.trim() || null,
      };
      break;
    }
    case "/prestamos":
      campos = {
        ...(corregir ? {} : {cliente: Number(b.cliente)}),
        capital: cents(b.capital),
        tasa: cents(b.tasa, 0),
        inicio: b.inicio,
        primera: b.primera,
        numero: Number(b.numero),
        plan: b.plan,
      };
      break;
    case "/pagos":
      campos = {
        prestamo: Number(b.id),
        fecha: b.fecha,
        importe: cents(b.importe),
        repeticion: b.repeticion ?? 0,
        nota: (b.nota || "").trim(),
      };
      break;
    case "/ajustes":
      const query = client
        .from("cartera_ajustes")
        .update({
          ...(b.tasa_inicial === undefined ? {} : { tasa_inicial: cents(b.tasa_inicial, 0) }),
          dias: Number(b.dias),
          metodo: b.metodo,
          plan: b.plan,
          simbolo: "BOB",
        })
        .eq("id", 1);
      ({ data, error } = await query.select("id").single());
      break;
    default:
      fail(404, "Ruta desconocida.");
  }
  if (corregir) {
    if (!Number.isInteger(b.registro) || typeof b.motivo !== "string" || !b.motivo.trim())
      fail(400,"Indica el motivo del cambio.");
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
  if (error?.code === "23505" && path === "/clientes")
    fail(409, "Ya existe un cliente con esta cédula de identidad.");
  if (error?.code === "42501")
    fail(403, path === "/clientes"
      ? "No tienes permiso para registrar clientes con esta cuenta."
      : "No tienes permiso para realizar esta operación.");
  if (error?.code === "PGRST301" || error?.code === "PGRST303")
    fail(401, "Tu sesión expiró. Inicia sesión nuevamente.");
  if (error?.code === "23514" && path === "/clientes") {
    const msg = String(error.message || "");
    if (msg.includes("correo")) fail(400, errorCorreo);
    if (msg.includes("documento")) fail(400, "La cédula de identidad debe tener exactamente 8 dígitos.");
    if (msg.includes("telefono")) fail(400, "El teléfono debe tener exactamente 8 dígitos.");
    if (msg.includes("nombre")) fail(400, "Revisa el nombre completo del cliente (máximo 120 caracteres).");
  }
  if (error)
    fail(
      error.code === "23505" ? 409 : 400,
      error.code === "23505"
        ? path === "/pagos" ? "Pago coincidente. Actualiza la página y revisa el Kardex." : "Ya existe ese documento."
        : error.code === "P0001"
          ? error.message
          : error.code === "22P02"
            ? "Uno de los campos tiene un formato inválido. Revisa los datos."
            : error.message
              ? "No se guardó el cambio: " + error.message
              : "No se guardó el cambio. Revisa los datos y permisos.",
    );
  try {
    return { ...(await snapshot(client)), guardado: data.id };
  } catch {
    fail(503, "Cambio guardado. Recarga la página antes de continuar.");
  }
}
