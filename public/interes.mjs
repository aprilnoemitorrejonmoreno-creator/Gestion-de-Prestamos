// Módulo compartido de interés simple para Préstamos Moralba.
// Aritmética exacta en centavos con BigInt (redondeo HALF-UP a 2 decimales BOB).
// Sin intereses compuestos: siempre se calcula sobre el capital original.

export const TIPOS_INTERES = ["mensual", "anual"];

export const ETIQUETAS_INTERES = {
  mensual: "Mensual",
  anual: "Anual",
  fijo: "Fijo por préstamo",
};

export const EXPLICACIONES_INTERES = {
  mensual: "Interés simple aplicado por cada mes de plazo: Capital × (tasa ÷ 100) × meses.",
  anual: "Interés simple proporcional al año: Capital × (tasa ÷ 100) × (meses ÷ 12).",
  fijo: "Interés único sobre el capital original, sin importar cuántos meses dure el préstamo.",
};

export function esTipoInteresValido(tipo) {
  return TIPOS_INTERES.includes(tipo);
}

export function etiquetaTipoInteres(tipo) {
  return ETIQUETAS_INTERES[tipo] || ETIQUETAS_INTERES.fijo;
}

// Criterio de plazo sugerido en meses (editable con hasta 2 decimales):
// - Mensual: 1 mes por cada cuota (ej. 6 cuotas mensuales = 6 meses).
// - Quincenal (15 días): 0,5 meses por cada cuota (ej. 6 cuotas quincenales = 3 meses; 3 = 1,5 meses).
// - Legado semanal: (cuotas × 7) / 30 redondeado a 2 decimales.
// - Legado pago único: 1 mes.
export function plazoSugeridoMeses(plan, numero) {
  const n = Number(numero);
  if (!Number.isFinite(n) || n <= 0) return 1;
  if (plan === "fortnight") return Math.round((n / 2) * 100) / 100;
  if (plan === "weekly") return Math.round(((n * 7) / 30) * 100) / 100;
  if (plan === "single") return 1;
  return Math.round(n * 100) / 100;
}

// Convierte un plazo en meses (texto o número, ej. "1.5", 6) a centésimas enteras (1..36000).
// Devuelve null si es inválido, <= 0, > 360 o tiene más de 2 decimales.
export function parsePlazoCent(valor) {
  if (valor === null || valor === undefined || valor === "") return null;
  const s = String(valor).trim().replace(",", ".");
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(s)) return null;
  const [ent, dec = ""] = s.split(".");
  const cent = Number(ent) * 100 + Number(dec.padEnd(2, "0"));
  if (!Number.isInteger(cent) || cent < 1 || cent > 36000) return null;
  return cent;
}

export function formatPlazoMeses(valor) {
  const n = Number(valor);
  if (!Number.isFinite(n) || n <= 0) return "—";
  const txt = n.toLocaleString("es-BO", { maximumFractionDigits: 2 });
  return `${txt} ${n === 1 ? "mes" : "meses"}`;
}

// Calcula el interés simple total en centavos enteros usando BigInt.
// - capitalCents: capital original en centavos (entero >= 0)
// - tasaBp: tasa en puntos básicos (ej. 10% = 1000)
// - tipo: 'mensual' | 'anual' | 'fijo'
// - plazoMeses: número o texto de meses (ej. 6, "1.5") — ignorado si tipo === 'fijo'
export function calcularInteresSimpleCents(capitalCents, tasaBp, tipo = "fijo", plazoMeses = 1) {
  const cap = BigInt(Math.max(0, Math.round(Number(capitalCents) || 0)));
  const tasa = BigInt(Math.max(0, Math.round(Number(tasaBp) || 0)));
  if (cap === 0n || tasa === 0n) return 0;
  if (tipo === "fijo" || !esTipoInteresValido(tipo)) {
    return Number((cap * tasa + 5000n) / 10000n);
  }
  const plazoCent = parsePlazoCent(plazoMeses);
  if (plazoCent === null) return 0;
  const plazo = BigInt(plazoCent);
  if (tipo === "mensual") {
    return Number((cap * tasa * plazo + 500000n) / 1000000n);
  }
  // anual
  return Number((cap * tasa * plazo + 6000000n) / 12000000n);
}

export function calcularTotalSimpleCents(capitalCents, tasaBp, tipo = "fijo", plazoMeses = 1) {
  const cap = Math.max(0, Math.round(Number(capitalCents) || 0));
  return cap + calcularInteresSimpleCents(cap, tasaBp, tipo, plazoMeses);
}

export function resumenInteres(prestamo) {
  const tasa = Number(prestamo?.tasa || 0);
  if (!tasa) return "Sin interés (0%)";
  const tipo = ["mensual", "anual", "fijo"].includes(prestamo?.tipo_interes) ? prestamo.tipo_interes : "fijo";
  const pct = (tasa / 100).toLocaleString("es-BO", { maximumFractionDigits: 2 }) + "%";
  if (tipo === "fijo") return `${pct} fijo por préstamo`;
  const plazo = prestamo?.plazo_meses ? ` · ${formatPlazoMeses(prestamo.plazo_meses)}` : "";
  return `${pct} ${tipo}${plazo}`;
}
