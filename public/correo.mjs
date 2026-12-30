export const errorCorreo = "Ingresa un correo electrónico válido, por ejemplo nombre@dominio.com";
export const errorAcceso = "Correo o contraseña incorrectos. Revisa los datos e inténtalo de nuevo.";

export function correoValido(valor) {
  if (typeof valor !== "string") return false;
  const correo = valor.trim();
  if (correo.length > 254) return false;
  const [local, dominio, extra] = correo.split("@");
  if (!local || local.length > 64 || !dominio || extra !== undefined) return false;
  if (!/^[a-z0-9.!#$%&'*+/=?^_\x60{|}~-]+$/i.test(local) ||
      local.startsWith(".") || local.endsWith(".") || local.includes("..")) return false;
  const partes = dominio.split(".");
  return partes.length > 1 && /^[a-z]{2,63}$|^xn--[a-z0-9-]+$/i.test(partes.at(-1)) &&
    partes.every(p => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(p));
}
