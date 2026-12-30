import { createClient } from "@supabase/supabase-js";
import { createInterface } from "node:readline/promises";

const input = createInterface({ input: process.stdin });
async function run() {
  const [site, mail, type] = process.argv.slice(2);
  const url = process.env.SUPABASE_URL;
  if (url !== "https://xeziebahqbdofcuhnmrf.supabase.co" ||
      !/^https:\/\/[a-z0-9-]+\.netlify\.app$/.test(site) ||
      !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail) ||
      !["invite","recovery"].includes(type)) throw Error();
  const {value:key} = await input[Symbol.asyncIterator]().next();
  if (!key?.startsWith("sb_secret_")) throw Error();
  const supabase = createClient(url, key, {
    auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}
  });
  const {data,error} = await supabase.auth.admin.generateLink({type,email:mail});
  const hash = data?.properties?.hashed_token;
  if (error || !hash || data.user?.email?.toLowerCase() !== mail.toLowerCase()) throw Error();
  const route = type === "invite" ? "invitacion" : "restablecer";
  console.log(site + "/#" + route + "=" + encodeURIComponent(hash));
}
try { await run(); } catch {
  console.error("No se pudo crear el enlace. Revisa la cuenta, el sitio y la clave de Supabase.");
  process.exitCode = 1;
} finally { input.close(); }
