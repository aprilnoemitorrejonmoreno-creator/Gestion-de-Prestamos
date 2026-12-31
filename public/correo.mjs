export const errorCorreo = "Ingresa un correo electrónico válido";
export const errorAcceso = "Correo o contraseña incorrectos. Revisa los datos e inténtalo de nuevo.";
export const errorCorreoDominio = (sugerencia) =>
  `¿Quisiste decir ${sugerencia}? Revisa el dominio del correo.`;

const tldsInvalidos = new Set(["con", "comm", "cmo", "ocm", "cpm", "vom", "xom", "cim"]);

// Proveedores reales que podrían parecerse por 1-2 letras a gmail/live/etc.
const dominiosReales = new Set([
  "gmail.com", "googlemail.com",
  "mail.com", "email.com", "ymail.com", "gmx.com", "gmx.net", "aol.com", "zoho.com", "msn.com",
  "proton.me", "protonmail.com", "me.com", "mac.com", "icloud.com",
  "live.com", "live.es", "live.com.mx", "live.com.ar", "live.com.bo", "live.cl", "live.com.pe",
  "love.com", "line.com", "lime.com", "lite.com", "life.com", "like.com", "five.com",
  "hotmail.com", "hotmail.es", "hotmail.fr", "hotmail.de", "hotmail.it", "hotmail.co.uk",
  "hotmail.com.mx", "hotmail.com.ar", "hotmail.com.bo", "hotmail.com.pe", "hotmail.com.co",
  "hotmail.com.cl", "hotmail.com.br",
  "outlook.com", "outlook.es", "outlook.fr", "outlook.de", "outlook.it", "outlook.co.uk",
  "outlook.com.mx", "outlook.com.ar", "outlook.com.bo", "outlook.com.pe", "outlook.com.co",
  "outlook.com.cl", "outlook.com.br",
  "yahoo.com", "yahoo.es", "yahoo.fr", "yahoo.de", "yahoo.it", "yahoo.co.uk",
  "yahoo.com.mx", "yahoo.com.ar", "yahoo.com.bo", "yahoo.com.pe", "yahoo.com.co",
  "yahoo.com.cl", "yahoo.com.br",
]);

const proveedoresBase = [
  { base: "gmail", canonico: "gmail.com", maxDist: 1, soloCom: true },
  { base: "hotmail", canonico: "hotmail.com", maxDist: 2, soloCom: false },
  { base: "outlook", canonico: "outlook.com", maxDist: 2, soloCom: false },
  { base: "yahoo", canonico: "yahoo.com", maxDist: 1, soloCom: false },
  { base: "icloud", canonico: "icloud.com", maxDist: 1, soloCom: true },
  { base: "live", canonico: "live.com", maxDist: 0, soloCom: false },
];

const tldsTypoProveedor = new Set(["om", "cm", "c", "co", "con", "comm", "cim", "vom", "xom", "ocm", "cpm", "cmo", "com.com"]);

// Distancia Damerau-Levenshtein (detecta omisiones, letras extra, sustituciones y transposiciones).
function distanciaEdicion(a, b) {
  const m = a.length, n = b.length;
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        dp[i][j] = Math.min(dp[i][j], dp[i - 2][j - 2] + 1);
      }
    }
  }
  return dp[m][n];
}

export function sugerirCorreo(valor) {
  if (typeof valor !== "string") return null;
  const correo = valor.trim();
  const [local, dominio, extra] = correo.split("@");
  if (!local || !dominio || extra !== undefined) return null;
  const dom = dominio.toLowerCase();
  if (dominiosReales.has(dom)) return null;

  const partes = dom.split(".");
  if (partes.length < 2) return null;
  const base = partes[0];
  const sufijo = partes.slice(1).join(".");
  const tld = partes.at(-1);

  // 1. Nombre exacto de proveedor conocido con extensión errónea (ej. gmail.om, gmail.co, gmail.bo, hotmail.om)
  for (const p of proveedoresBase) {
    if (base === p.base) {
      if (p.soloCom || tldsTypoProveedor.has(sufijo) || tldsInvalidos.has(tld)) {
        return `${local}@${p.canonico}`;
      }
    }
  }

  // 2. Nombre parecido por 1–2 errores de escritura (ej. gail.com, gmaol.com, htmail.com, outluk.com, hotmal.es)
  const sufijoValido = sufijo === "com" || sufijo === "es" || /^com\.(?:bo|mx|ar|pe|co|cl|br)$/.test(sufijo);
  if (sufijoValido || tldsTypoProveedor.has(sufijo) || tldsInvalidos.has(tld)) {
    let mejor = null;
    for (const p of proveedoresBase) {
      if (!p.maxDist || base === p.base) continue;
      if (Math.abs(base.length - p.base.length) > p.maxDist) continue;
      const dist = distanciaEdicion(base, p.base);
      if (dist <= p.maxDist && (!mejor || dist < mejor.dist)) {
        const dest = (!p.soloCom && sufijoValido) ? `${p.base}.${sufijo}` : p.canonico;
        mejor = { dist, canonico: dest };
      }
    }
    if (mejor) return `${local}@${mejor.canonico}`;
  }

  // 3. Extensión inexistente genérica (ej. empresa.con, negocio.comm)
  if (tldsInvalidos.has(tld)) {
    return `${local}@${partes.slice(0, -1).join(".")}.com`;
  }
  return null;
}

export function correoValido(valor) {
  if (typeof valor !== "string") return false;
  const correo = valor.trim();
  if (correo.length > 254) return false;
  const [local, dominio, extra] = correo.split("@");
  if (!local || local.length > 64 || !dominio || extra !== undefined) return false;
  if (!/^[a-z0-9.!#$%&'*+/=?^_\x60{|}~-]+$/i.test(local) ||
      local.startsWith(".") || local.endsWith(".") || local.includes("..")) return false;
  const partes = dominio.split(".");
  const tld = partes.at(-1).toLowerCase();
  if (tldsInvalidos.has(tld)) return false;
  return partes.length > 1 && /^[a-z]{2,63}$|^xn--[a-z0-9-]+$/i.test(partes.at(-1)) &&
    partes.every(p => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(p));
}
