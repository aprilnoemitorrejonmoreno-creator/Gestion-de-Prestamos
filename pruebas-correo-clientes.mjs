import assert from "node:assert/strict";
import {
  armarInformePrestamo,
  armarComprobantePago,
  armarPrestamoActualizado,
  armarPrestamoAnulado,
  armarPagoActualizado,
  armarPagoAnulado,
  enviarCorreoCliente,
  notificarPrestamoNuevo,
  notificarPagoNuevo,
  notificarPrestamoActualizado,
  notificarPrestamoAnulado,
  notificarPagoActualizado,
  notificarPagoAnulado,
} from "./correo-clientes.mjs";

const cliente = { id: 1, nombre: "Ana <script>alert(1)</script>", correo: "ana@example.com" };
const prestamo = {
  id: 7,
  cliente: 1,
  capital: 100000,
  tasa: 1000,
  total: 110000,
  abonado: 55000,
  saldo: 55000,
  inicio: "2026-12-01",
  primera: "2026-12-15",
  numero: 2,
  plan: "fortnight",
  cuotas: [
    { fecha: "2026-12-15", limite: "2026-12-17", importe: 55000, saldo: 0 },
    { fecha: "2026-12-30", limite: "2027-01-01", importe: 55000, saldo: 55000 },
  ],
  pagos: [{ id: 3, prestamo: 7, fecha: "2026-12-15", importe: 55000, nota: "Efectivo <b>ok</b>" }],
};
const ajustes = { dias: 2, metodo: "proporcional" };

// 1. Informe de nuevo préstamo + escape XSS + sin exponer IDs secuenciales (#7).
const informe = armarInformePrestamo(cliente, prestamo, ajustes);
assert.ok(!informe.subject.includes("#7"), "no debe exponer número global de préstamo");
assert.ok(informe.subject.includes("Informe de tu préstamo"));
assert.ok(informe.html.includes("Préstamos Moralba"));
assert.ok(informe.html.includes("15/12/2026"));
assert.ok(informe.html.includes("30/12/2026"));
assert.ok(!informe.html.includes("<script>"), "debe escapar HTML en nombre");
assert.ok(informe.html.includes("&lt;script&gt;"));

// 2. Comprobante de pago parcial.
const parcial = armarComprobantePago(cliente, prestamo, prestamo.pagos[0], ajustes);
assert.equal(parcial.saldado, false);
assert.ok(parcial.subject.includes("Comprobante de pago"));
assert.ok(!parcial.subject.includes("#3"));
assert.ok(!parcial.subject.includes("#7"));
assert.ok(parcial.html.includes("500,00"));
assert.ok(parcial.html.includes("50,00"));
assert.ok(!parcial.html.includes("<b>ok</b>"), "debe escapar HTML en nota");

// 3. Pago final -> carta de cancelación.
const saldadoLoan = {
  ...prestamo,
  abonado: 110000,
  saldo: 0,
  pagos: [
    ...prestamo.pagos,
    { id: 4, prestamo: 7, fecha: "2026-12-30", importe: 55000, nota: "" },
  ],
};
const finalMsg = armarComprobantePago(cliente, saldadoLoan, saldadoLoan.pagos[1], ajustes);
assert.equal(finalMsg.saldado, true);
assert.ok(finalMsg.subject.includes("pagado por completo"));
assert.ok(finalMsg.html.includes("PRÉSTAMO PAGADO EN SU TOTALIDAD"));

// 4. Envío mockeado, sin correo, no configurado y error no bloqueante.
const sent = [];
const fakeTransport = {
  user: "prestagest.bo@gmail.com",
  transport: { sendMail: async (m) => { sent.push(m); return { messageId: "ok" }; } },
};
assert.deepEqual(await notificarPrestamoNuevo(cliente, prestamo, ajustes, fakeTransport), { enviado: true });
assert.equal(sent.length, 1);
assert.equal(sent[0].to, "ana@example.com");

assert.deepEqual(await notificarPagoNuevo(cliente, saldadoLoan, saldadoLoan.pagos[1], ajustes, fakeTransport), { enviado: true, saldado: true, tipo: "pago_nuevo" });
assert.equal(sent.length, 2);

// 5. Fase 2: edición y anulación de préstamos y pagos (con escape XSS en motivo).
const pEdit = armarPrestamoActualizado(cliente, prestamo, ajustes, "Cambio <b>plazo</b>");
assert.ok(pEdit.subject.includes("actualizado"));
assert.ok(!pEdit.html.includes("<b>plazo</b>"));
assert.ok(pEdit.html.includes("&lt;b&gt;plazo&lt;/b&gt;"));

const pVoid = armarPrestamoAnulado(cliente, prestamo, "Error de registro");
assert.ok(pVoid.subject.includes("anulado"));
assert.ok(pVoid.html.includes("Error de registro"));

const payEdit = armarPagoActualizado(cliente, prestamo, prestamo.pagos[0], ajustes, "Ajuste monto");
assert.ok(payEdit.subject.includes("actualizado"));
assert.ok(payEdit.html.includes("Ajuste monto"));

const payVoid = armarPagoAnulado(cliente, prestamo, prestamo.pagos[0], "Pago duplicado");
assert.ok(payVoid.subject.includes("Anulación de pago"));
assert.ok(!payVoid.subject.includes("#3"));
assert.ok(payVoid.html.includes("Pago duplicado"));

assert.deepEqual(await notificarPrestamoActualizado(cliente, prestamo, ajustes, "ok", fakeTransport), { enviado: true, tipo: "prestamo_editado" });
assert.deepEqual(await notificarPrestamoAnulado(cliente, prestamo, "ok", fakeTransport), { enviado: true, tipo: "prestamo_anulado" });
assert.deepEqual(await notificarPagoActualizado(cliente, prestamo, prestamo.pagos[0], ajustes, "ok", fakeTransport), { enviado: true, tipo: "pago_editado" });
assert.deepEqual(await notificarPagoAnulado(cliente, prestamo, prestamo.pagos[0], "ok", fakeTransport), { enviado: true, tipo: "pago_anulado" });
assert.equal(sent.length, 6);

assert.deepEqual(await notificarPrestamoNuevo({ ...cliente, correo: null }, prestamo, ajustes, fakeTransport), { enviado: false, motivo: "sin_correo" });

const oldUser = process.env.GMAIL_USER;
const oldPass = process.env.GMAIL_APP_PASSWORD;
delete process.env.GMAIL_USER;
delete process.env.GMAIL_APP_PASSWORD;
try {
  assert.deepEqual(await enviarCorreoCliente({ to: "ana@example.com", subject: "Test\r\nInject", html: "<p>ok</p>", text: "ok" }), { enviado: false, motivo: "no_configurado" });
} finally {
  if (oldUser !== undefined) process.env.GMAIL_USER = oldUser;
  if (oldPass !== undefined) process.env.GMAIL_APP_PASSWORD = oldPass;
}

const failingTransport = {
  user: "prestagest.bo@gmail.com",
  transport: { sendMail: async () => { throw Object.assign(new Error("SMTP fail"), { code: "EAUTH" }); } },
};
assert.deepEqual(await notificarPrestamoNuevo(cliente, prestamo, ajustes, failingTransport), { enviado: false, motivo: "error" });

console.log("OK: informe de préstamo, comprobante parcial, carta de cancelación y manejo seguro de Gmail SMTP");
