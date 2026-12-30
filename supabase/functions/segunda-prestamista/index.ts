import { createClient } from "npm:@supabase/supabase-js@2.121.0";

const reply = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
const fail = (error: string, status = 400) => reply({ error }, status);

Deno.serve(async (request) => {
  if (request.method !== "POST") return fail("Método no permitido.", 405);
  const jwt = request.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1];
  if (!jwt) return fail("Inicia sesión.", 401);
  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      { auth: { persistSession: false, autoRefreshToken: false } });
    // Verifica el token con Auth antes de usar privilegios administrativos.
    const { data: { user }, error } = await admin.auth.getUser(jwt);
    if (error || !user || user.is_anonymous) return fail("Inicia sesión.", 401);
    const { accion, correo, version } = await request.json();
    if (!["estado", "invitar", "cancelar"].includes(accion))
      return fail("Acción no válida.");
    const email = typeof correo === "string" ? correo.trim().toLowerCase() : "";
    if (accion === "invitar" && (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ||
        email.length > 254 || email === user.email?.toLowerCase()))
      return fail("Escribe el correo de la otra prestamista.");
    const { data, error: dbError } = await admin.rpc("cartera_invitaciones", {
      actor_id: user.id, accion: accion === "invitar" ? "reservar" : accion,
      version_in: Number.isInteger(version) ? version : null, correo_in: email,
    });
    if (dbError) {
      if (dbError.message === "Sin permiso") return fail("Solo la primera prestamista puede gestionar invitaciones.", 403);
      if (dbError.message === "Espera un minuto") return fail("Espera un minuto antes de reenviar la invitación.",429);
      if (dbError.message === "Correo no disponible") return fail("Ese correo no está disponible para una nueva invitación.");
      return fail("Actualiza el estado antes de continuar.",409);
    }
    if (accion !== "invitar") return reply(data);
    // Supabase entrega el enlace al buzón. La administradora nunca recibe el token.
    const { data: invited, error: authError } = await admin.auth.admin.inviteUserByEmail(email, {
      redirectTo: "https://cartera-personal-bo.netlify.app/",
    });
    if (authError || invited?.user?.email?.toLowerCase() !== email) {
      await admin.rpc("cartera_invitaciones", {
        actor_id:user.id, accion:"fallo", correo_in:email, version_in:data.version,
      });
      if (authError?.status === 429) return fail("Se alcanzó el límite temporal de correos. Inténtalo más tarde.",429);
      return fail("Supabase no confirmó el envío. Revisa la dirección y la configuración de correo SMTP.",409);
    }
    const result = await admin.rpc("cartera_invitaciones", {
      actor_id:user.id, accion:"vincular", correo_in:email, version_in:data.version, invitada_id:invited.user.id,
    });
    if (result.error) return fail("El correo salió pero el acceso no quedó vinculado. Actualiza el estado.",409);
    return reply(result.data);
  } catch {
    return fail("No se pudo gestionar la invitación.",503);
  }
});
