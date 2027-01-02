import assert from "node:assert/strict";
import {
  calcularInteresSimpleCents,
  calcularTotalSimpleCents,
  plazoSugeridoMeses,
  parsePlazoCent,
  formatPlazoMeses,
  resumenInteres,
  esTipoInteresValido,
} from "./public/interes.mjs";
import { armarInformePrestamo, armarComprobantePago, armarPrestamoActualizado } from "./correo-clientes.mjs";

// Validación del ejemplo solicitado: Capital 1.000 BOB, tasa 10%, plazo 6 meses.
const capital = 100000; // 1000.00 BOB
const tasaBp = 1000;    // 10.00%

assert.equal(calcularInteresSimpleCents(capital, tasaBp, "mensual", 6), 60000);
assert.equal(calcularTotalSimpleCents(capital, tasaBp, "mensual", 6), 160000);

assert.equal(calcularInteresSimpleCents(capital, tasaBp, "anual", 6), 5000);
assert.equal(calcularTotalSimpleCents(capital, tasaBp, "anual", 6), 105000);

assert.equal(calcularInteresSimpleCents(capital, tasaBp, "fijo", 6), 10000);
assert.equal(calcularTotalSimpleCents(capital, tasaBp, "fijo", 6), 110000);

// Plazos parciales (1.5 meses = 3 cuotas quincenales; 4 cuotas semanales = 0.93 meses).
assert.equal(plazoSugeridoMeses("weekly", 4), 0.93);
assert.equal(plazoSugeridoMeses("fortnight", 3), 1.5);
assert.equal(plazoSugeridoMeses("fortnight", 6), 3);
assert.equal(plazoSugeridoMeses("monthly", 6), 6);

assert.equal(calcularInteresSimpleCents(capital, tasaBp, "mensual", 1.5), 15000); // 150.00 BOB
assert.equal(calcularTotalSimpleCents(capital, tasaBp, "mensual", 1.5), 115000);  // 1150.00 BOB
assert.equal(calcularInteresSimpleCents(capital, tasaBp, "anual", 1.5), 1250);    // 12.50 BOB
assert.equal(calcularTotalSimpleCents(capital, tasaBp, "anual", 1.5), 101250);    // 1012.50 BOB
assert.equal(calcularInteresSimpleCents(capital, tasaBp, "fijo", 1.5), 10000);    // 100.00 BOB

// Tasa 0% siempre da 0 interés.
for (const tipo of ["mensual", "anual"]) {
  assert.equal(calcularInteresSimpleCents(capital, 0, tipo, 6), 0);
  assert.equal(calcularTotalSimpleCents(capital, 0, tipo, 6), capital);
  assert.equal(esTipoInteresValido(tipo), true);
}
assert.equal(esTipoInteresValido("fijo"), false);
assert.equal(esTipoInteresValido("compuesto"), false);

// Precisión a 2 decimales (HALF-UP) y validación de plazo.
assert.equal(parsePlazoCent("1.5"), 150);
assert.equal(parsePlazoCent("1,25"), 125);
assert.equal(parsePlazoCent("0"), null);
assert.equal(parsePlazoCent("361"), null);
assert.equal(parsePlazoCent("1.234"), null);
assert.equal(calcularInteresSimpleCents(10000, 50, "mensual", "0.01"), 1); // 0.5 cent -> 1 cent HALF-UP
assert.equal(formatPlazoMeses(1), "1 mes");
assert.equal(formatPlazoMeses(6), "6 meses");

// Resumen legible para detalle, Kardex, PDF y correos (incluye registros antiguos sin tipo_interes).
assert.equal(resumenInteres({ tasa: 1000, tipo_interes: "mensual", plazo_meses: 6 }), "10% mensual · 6 meses");
assert.equal(resumenInteres({ tasa: 1000, tipo_interes: "anual", plazo_meses: 6 }), "10% anual · 6 meses");
assert.equal(resumenInteres({ tasa: 1000, tipo_interes: "fijo", plazo_meses: 6 }), "10% fijo por préstamo");
assert.equal(resumenInteres({ tasa: 1000 }), "10% fijo por préstamo");
assert.equal(resumenInteres({ tasa: 0, tipo_interes: "mensual", plazo_meses: 6 }), "Sin interés (0%)");

// Correos reflejan tipo de interés, plazo y saldo en pagos parciales/anticipados/completos.
const cliente = { id: 1, nombre: "Carlos Gómez", correo: "carlos@example.com" };
const loanMensual = {
  id: 10,
  cliente: 1,
  capital: 100000,
  tasa: 1000,
  tipo_interes: "mensual",
  plazo_meses: 6,
  total: 160000,
  abonado: 50000,
  saldo: 110000,
  inicio: "2027-01-01",
  primera: "2027-02-01",
  numero: 6,
  plan: "monthly",
  cuotas: Array.from({ length: 6 }, (_, i) => ({
    fecha: `2027-0${i + 2}-01`,
    limite: `2027-0${i + 2}-01`,
    importe: Math.floor(160000 / 6) + Number(i < 160000 % 6),
    saldo: 0,
  })),
  pagos: [{ id: 1, prestamo: 10, fecha: "2027-01-15", importe: 50000, nota: "Pago anticipado" }],
};
const ajustes = { dias: 0, metodo: "proporcional" };
const informe = armarInformePrestamo(cliente, loanMensual, ajustes);
assert.ok(informe.html.includes("10% mensual"));
assert.ok(informe.html.includes("6 meses"));
assert.ok(informe.html.includes("600,00"));
assert.ok(informe.html.includes("1.600,00") || informe.html.includes("1600,00"));

const compParcial = armarComprobantePago(cliente, loanMensual, loanMensual.pagos[0], ajustes);
assert.equal(compParcial.saldado, false);
assert.ok(compParcial.html.includes("10% mensual"));

const loanSaldado = { ...loanMensual, abonado: 160000, saldo: 0, pagos: [...loanMensual.pagos, { id: 2, prestamo: 10, fecha: "2027-01-20", importe: 110000, nota: "Liquidación" }] };
const compFinal = armarComprobantePago(cliente, loanSaldado, loanSaldado.pagos[1], ajustes);
assert.equal(compFinal.saldado, true);
assert.ok(compFinal.subject.includes("pagado por completo"));

const editMail = armarPrestamoActualizado(cliente, { ...loanMensual, tipo_interes: "anual", total: 105000, saldo: 55000 }, ajustes, "Cambio a anual");
assert.ok(editMail.html.includes("10% anual"));
assert.ok(editMail.html.includes("50,00"));

console.log("OK: interés simple (mensual, anual, fijo), plazos parciales, redondeo HALF-UP, legado y correos");
