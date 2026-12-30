import { createClient } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";

function stop(message) {
  console.error(message);
  process.exitCode = 1;
}

async function run() {
  const [site, mail, type] = process.argv.slice(2);
  const url = process.env.SUPABASE_URL?.trim();
  if (url !== "https://xeziebahqbdofcuhnmrf.supabase.co" ||
      site !== "https://cartera-personal-bo.netlify.app")
    return stop("El sitio o el proyecto de Supabase no coincide con Cartera.");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail) || !["invite","recovery"].includes(type))
    return stop("Revisa el correo y el tipo de enlace.");

  const key = readFileSync(0, "utf8").trim();
  if (!key) return stop("La entrada llegó vacía. Pega la clave con Ctrl+V.");
  if (key.startsWith("sb_publishable_"))
    return stop("Copiaste la clave pública. En Secret keys copia la clave secreta.");
  if (!/^sb_secret_[a-zA-Z0-9_-]{20,}$/.test(key))
    return stop("Falta la clave completa. Usa el botón Copiar de Secret keys. Debe empezar por sb_secret_. No escribas el nombre de la clave ni asteriscos.");

  const supabase = createClient(url, key, {
    auth: { persistSession:false, autoRefreshToken:false, detectSessionInUrl:false }
  });
  const { data, error } = await supabase.auth.admin.generateLink({ type, email:mail });
  if (error) {
    if ([401,403].includes(error.status))
      return stop("Supabase rechazó la clave o sus permisos. Usa una clave secreta activa de gestion-de-prestamos.");
    if (error.status === 429) return stop("Demasiadas solicitudes. Espera unos minutos.");
    if (["email_exists","user_already_exists"].includes(error.code))
      return stop("Este correo ya tiene cuenta. Revisa su estado antes de solicitar otra invitación.");
    if (!error.status) return stop("No hubo respuesta de Supabase. Revisa la conexión.");
    const code = /^[a-z_]{2,50}$/.test(error.code) ? error.code : "sin código";
    return stop("Supabase rechazó la solicitud (HTTP " + error.status + ", " + code + ").");
  }
  const hash = data?.properties?.hashed_token;
  if (!hash || data.user?.email?.toLowerCase() !== mail.toLowerCase())
    return stop("Supabase respondió sin un enlace verificable. Comprueba la cuenta antes de reintentar.");
  const route = type === "invite" ? "invitacion" : "restablecer";
  console.log(site + "/#" + route + "=" + encodeURIComponent(hash));
}
try { await run(); } catch {
  stop("No se pudo completar la solicitud. Revisa la conexión y la versión de Node.js.");
}
