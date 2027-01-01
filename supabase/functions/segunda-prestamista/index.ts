import { createClient } from "npm:@supabase/supabase-js@2.121.0";

const reply = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
const fail = (error: string, status = 400) => reply({ error }, status);

Deno.serve(async (request) => {
  if (request.method !== "POST") return fail("Método no permitido.", 405);
  const jwt = request.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1];

  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      { auth: { persistSession: false, autoRefreshToken: false } });
    const { accion, correo, version, huella } = await request.json();
    if (accion === "comprobar") {
      if (typeof huella !== "string" || !/^[a-f0-9]{64}$/.test(huella) || typeof correo !== "string")
        return fail("Clave inválida.");
      const result = await admin.rpc("cartera_temporal", { correo_in:correo, huella });
      return reply({ paquete:result.data || null });
    }
    if (!jwt) return fail("Inicia sesión.", 401);
    // Verifica el token con Auth antes de usar privilegios administrativos.
    const { data: { user }, error } = await admin.auth.getUser(jwt);
    if (error || !user || user.is_anonymous) return fail("Inicia sesión.", 401);
    if (!["estado", "invitar", "cancelar"].includes(accion))
      return fail("Acción no válida.");
    const email = typeof correo === "string" ? correo.trim().toLowerCase() : "";
    if (accion === "invitar") {
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 254)
        return fail("Ingresa un correo electrónico válido de otra persona.");
      const dom = email.split("@")[1] || "";
      if (/\.(con|comm|cmo|ocm|cpm|vom|xom|cim)$/i.test(dom) ||
          /^(gmail|hotmail|outlook|yahoo|icloud|live)\.(om|cm|c)$/i.test(dom) ||
          /^gmail\.(co|cl|bo|es|net|com\.com)$/i.test(dom))
        return fail("Revisa el dominio del correo electrónico.");
      if (email === user.email?.toLowerCase())
        return fail("Este correo ya está en uso por tu propia cuenta. Ingresa el correo de otra persona.", 409);
    }
    const { data, error: dbError } = await admin.rpc("cartera_invitaciones", {
      actor_id: user.id, accion: accion === "invitar" ? "reservar" : accion,
      version_in: Number.isInteger(version) ? version : null, correo_in: email,
    });
    if (dbError) {
      if (dbError.message === "Sin permiso") return fail("Solo la primera prestamista puede gestionar invitaciones.", 403);
      if (dbError.message === "Espera un minuto") return fail("Espera un minuto antes de generar otra clave.",429);
      if (dbError.message === "Correo no disponible") return fail("Este correo ya está en uso o tiene una invitación activa. Ingresa un correo diferente.", 409);
      if (dbError.message === "Límite alcanzado") return fail("Límite máximo alcanzado: solo puedes tener hasta 2 cuentas invitadas (3 en total con la administradora). Cancela una invitación pendiente o elimina una cuenta para invitar a otra persona.", 409);
      return fail("Actualiza el estado antes de continuar.",409);
    }
    if (accion !== "invitar") {
      if (accion === "cancelar" && typeof data?.cancelada_id === "string") {
        const { error: deleteError } = await admin.auth.admin.deleteUser(data.cancelada_id);
        if (deleteError && deleteError.status !== 404) {
          return fail("Invitación cancelada, pero no se pudo limpiar la cuenta pendiente en Auth. Revisa el estado antes de reintentar.", 409);
        }
      }
      const { cancelada_id: _, ...publicData } = data || {};
      return reply(publicData);
    }
    const { data: invited, error: authError } = await admin.auth.admin.generateLink({type:"invite", email});
    const token = invited?.properties?.hashed_token;
    if (authError || !token || invited.user.email?.toLowerCase() !== email) {
      await admin.rpc("cartera_invitaciones", {
        actor_id:user.id, accion:"fallo", correo_in:email, version_in:data.version,
      });
      return fail("No se pudo crear la contraseña temporal. Revisa el correo y el estado de la cuenta.",409);
    }
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt"]);
    const encoder = new TextEncoder();
    const cipher = await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:encoder.encode(email)},key,encoder.encode(token));
    const hex = (a: ArrayBuffer) => Array.from(new Uint8Array(a),b=>b.toString(16).padStart(2,"0")).join("");
    const digest = hex(await crypto.subtle.digest("SHA-256", bytes));
    const packet = digest + "." + hex(iv.buffer) + "." + hex(cipher);
    const result = await admin.rpc("cartera_emitir", {
      actor_id:user.id, correo_in:email, version_in:data.version, invitada_id:invited.user.id, paquete_in:packet,
    });
    if (result.error) return fail("Actualiza la lista y genera otra clave.",409);
    const temporal = "TMP-" + btoa(String.fromCharCode(...bytes)).replaceAll("+","-").replaceAll("/","_").replaceAll("=","");
    return reply({ ...result.data, temporal });
  } catch {
    return fail("No se pudo gestionar la invitación.",503);
  }
});
