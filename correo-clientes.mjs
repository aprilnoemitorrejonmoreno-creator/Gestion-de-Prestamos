import { createHash } from "node:crypto";
import nodemailer from "nodemailer";
import { correoValido } from "./public/correo.mjs";

const esc = (v) =>
  String(v ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

const money = (cents) =>
  (cents / 100).toLocaleString("es-BO", {
    style: "currency",
    currency: "BOB",
    currencyDisplay: "code",
  });

const date = (s) => (s ? String(s).split("-").reverse().join("/") : "—");

const planLabel = (p) =>
  p.cuotas.length === 1
    ? "Pago único"
    : `${p.cuotas.length} cuotas ${({ weekly: "semanales", fortnight: "quincenales (15 días)" }[p.plan] || "mensuales")}`;

const methodLabel = (metodo) =>
  ({
    proporcional: "Reparto proporcional",
    capital: "Capital primero",
    interes: "Intereses primero",
  })[metodo] || "Reparto proporcional";

// Misma aritmética BigInt acumulada que public/app.js.
function interestAt(total, capital, paid, metodo) {
  if (metodo === "capital") return Math.max(0, paid - capital);
  if (metodo === "interes") return Math.min(total - capital, paid);
  const base = BigInt(total);
  return Number((BigInt(paid) * BigInt(total - capital) + base / 2n) / base);
}

function splitPayment(prestamo, pagoId, metodo) {
  let paid = 0;
  let previous = 0;
  for (const x of prestamo.pagos || []) {
    paid += x.importe;
    const accumulated = interestAt(prestamo.total, prestamo.capital, paid, metodo);
    const interest = accumulated - previous;
    previous = accumulated;
    if (x.id === pagoId) {
      return { interest, principal: x.importe - interest };
    }
  }
  return { interest: 0, principal: 0 };
}

function wrapEmail({ title, preheader, heading, bodyHtml, footerNote }) {
  return `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(title)} | Préstamos Moralba</title>
  <style>
    @media only screen and (max-width:480px) {
      .canvas {padding:16px 10px!important}
      .content {padding:24px 18px!important}
      .brand {padding:18px 18px!important}
      .title {font-size:22px!important;line-height:28px!important}
      .amount {font-size:28px!important}
    }
  </style>
</head>
<body style="margin:0;padding:0;background-color:#f3f7fb;font-family:Arial,Helvetica,sans-serif">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${esc(preheader)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f3f7fb">
    <tr><td class="canvas" align="center" style="padding:32px 14px">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="max-width:560px;border:1px solid #d5e2f0;border-radius:18px;border-collapse:separate">
        <tr><td class="brand" bgcolor="#062859" style="padding:22px 28px;border-radius:17px 17px 0 0;border-bottom:3px solid #ea6a08">
          <table role="presentation" cellpadding="0" cellspacing="0" border="0">
            <tr>
              <td width="38" height="38" align="center" valign="middle" bgcolor="#0d6ec2" style="border-radius:11px">
                <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="font-size:1px;line-height:1px">
                  <tr><td width="4" height="6"></td><td width="4"></td><td width="4"></td><td width="4"></td><td width="4" bgcolor="#ffffff"></td></tr>
                  <tr><td height="6"></td><td></td><td bgcolor="#ffffff"></td><td></td><td bgcolor="#ffffff"></td></tr>
                  <tr><td height="8" bgcolor="#ffffff"></td><td></td><td bgcolor="#ffffff"></td><td></td><td bgcolor="#ffffff"></td></tr>
                </table>
              </td>
              <td style="padding-left:12px;font:bold 19px/24px Arial,sans-serif;color:#ffffff">Préstamos Moralba</td>
            </tr>
          </table>
        </td></tr>
        <tr><td class="content" align="left" style="padding:28px;font:15px/23px Arial,sans-serif;color:#385373">
          <h1 class="title" style="margin:0 0 12px;color:#062859;font:bold 24px/31px Arial,sans-serif;letter-spacing:-0.5px">${esc(heading)}</h1>
          ${bodyHtml}
          <p style="margin:22px 0 0;padding-top:16px;border-top:1px solid #d5e2f0;font:13px/20px Arial,sans-serif;color:#546f8e">${esc(footerNote)}</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

function detailRow(label, value, bold = false) {
  return `<tr>
    <td style="padding:8px 0;border-bottom:1px solid #e4edf6;color:#546f8e;font:14px/20px Arial,sans-serif">${esc(label)}</td>
    <td align="right" style="padding:8px 0;border-bottom:1px solid #e4edf6;color:#062859;font:${bold ? "bold " : ""}14px/20px Arial,sans-serif">${esc(value)}</td>
  </tr>`;
}

export function armarInformePrestamo(cliente, prestamo, ajustes = {}) {
  const interest = prestamo.total - prestamo.capital;
  const cuotasRows = prestamo.cuotas
    .map(
      (c, i) => `<tr>
        <td style="padding:8px 6px;border-bottom:1px solid #e6eff1;color:#365468;font:14px/19px Arial,sans-serif">${i + 1}</td>
        <td style="padding:8px 6px;border-bottom:1px solid #e6eff1;color:#365468;font:14px/19px Arial,sans-serif">${esc(date(c.fecha))}</td>
        <td align="right" style="padding:8px 6px;border-bottom:1px solid #e6eff1;color:#0a2c41;font:bold 14px/19px Arial,sans-serif">${esc(money(c.importe))}</td>
      </tr>`,
    )
    .join("");

  const tolerancia = Number(ajustes.dias || 0);
  const bodyHtml = `
    <p style="margin:0 0 18px">Hola <strong>${esc(cliente.nombre)}</strong>, aquí tienes el detalle de tu préstamo entregado el <strong>${esc(date(prestamo.inicio))}</strong> en Préstamos Moralba.</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#e8f3fc" style="border:1px solid #b5d5f2;border-radius:12px;margin-bottom:20px">
      <tr><td align="center" style="padding:18px 12px">
        <p style="margin:0;color:#0d6ec2;font:bold 11px/16px Arial,sans-serif;letter-spacing:1.3px">TOTAL ACORDADO</p>
        <p class="amount" style="margin:6px 0 4px;font:bold 30px/36px Arial,sans-serif;color:#062859">${esc(money(prestamo.total))}</p>
        <p style="margin:0;color:#385373;font:13px/19px Arial,sans-serif">${esc(planLabel(prestamo))}</p>
      </td></tr>
    </table>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:22px">
      ${detailRow("Fecha de entrega", date(prestamo.inicio))}
      ${detailRow("Capital prestado", money(prestamo.capital))}
      ${detailRow("Interés acordado", prestamo.tasa ? `${prestamo.tasa / 100}% (${money(interest)})` : "Sin interés (0%)")}
      ${detailRow("Total a pagar", money(prestamo.total), true)}
      ${tolerancia > 0 ? detailRow("Días de tolerancia", `${tolerancia} ${tolerancia === 1 ? "día" : "días"}`) : ""}
    </table>
    <p style="margin:0 0 8px;color:#0a2c41;font:bold 15px/21px Arial,sans-serif">Cronograma de cuotas</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #dce7ea;border-radius:10px;border-collapse:separate">
      <tr bgcolor="#f4f8f9">
        <th align="left" style="padding:9px 6px;color:#0a2c41;font:bold 12px/16px Arial,sans-serif">N.º</th>
        <th align="left" style="padding:9px 6px;color:#0a2c41;font:bold 12px/16px Arial,sans-serif">Vencimiento</th>
        <th align="right" style="padding:9px 6px;color:#0a2c41;font:bold 12px/16px Arial,sans-serif">Importe</th>
      </tr>
      ${cuotasRows}
    </table>`;

  const cuotasText = prestamo.cuotas
    .map((c, i) => `  ${i + 1}. ${date(c.fecha)} - ${money(c.importe)}`)
    .join("\n");
  const subject = `Informe de tu préstamo | Préstamos Moralba`;
  const text = [
    `Hola ${cliente.nombre},`,
    "",
    `Aquí tienes el detalle de tu préstamo en Préstamos Moralba:`,
    `- Fecha de entrega: ${date(prestamo.inicio)}`,
    `- Capital prestado: ${money(prestamo.capital)}`,
    `- Interés acordado: ${prestamo.tasa ? `${prestamo.tasa / 100}% (${money(interest)})` : "Sin interés (0%)"}`,
    `- Total acordado: ${money(prestamo.total)}`,
    `- Forma de pago: ${planLabel(prestamo)}`,
    ...(tolerancia > 0 ? [`- Días de tolerancia: ${tolerancia}`] : []),
    "",
    "Cronograma de cuotas:",
    cuotasText,
    "",
    "Conserva este mensaje como respaldo de tu acuerdo.",
  ].join("\n");

  return {
    subject,
    text,
    html: wrapEmail({
      title: "Informe de tu préstamo",
      preheader: `Total acordado: ${money(prestamo.total)} · ${planLabel(prestamo)}`,
      heading: "Informe de tu préstamo",
      bodyHtml,
      footerNote: "Este es un mensaje informativo de Préstamos Moralba. Consérvalo como respaldo de tu acuerdo.",
    }),
  };
}

export function armarComprobantePago(cliente, prestamo, pago, ajustes = {}) {
  const saldado = prestamo.saldo === 0;
  const metodo = ajustes.metodo || "proporcional";
  const { interest, principal } = splitPayment(prestamo, pago.id, metodo);
  const badgeBg = saldado ? "#fef0e4" : "#e8f3fc";
  const badgeBorder = saldado ? "#f5bc8a" : "#b5d5f2";
  const badgeLabel = saldado ? "#c95800" : "#0d6ec2";
  const kicker = saldado ? "PRÉSTAMO PAGADO EN SU TOTALIDAD" : "MONTO PAGADO";
  const heading = saldado
    ? "¡Préstamo saldado!"
    : "Comprobante de pago";
  const subject = saldado
    ? "Préstamo pagado por completo | Préstamos Moralba"
    : `Comprobante de pago (${date(pago.fecha)}) | Préstamos Moralba`;

  const bodyHtml = `
    <p style="margin:0 0 18px">Hola <strong>${esc(cliente.nombre)}</strong>, ${
      saldado
        ? `confirmamos el pago final de tu préstamo del <strong>${esc(date(prestamo.inicio))}</strong>. Tu saldo quedó completamente en cero.`
        : `confirmamos la recepción de tu abono al préstamo del <strong>${esc(date(prestamo.inicio))}</strong>.`
    }</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${badgeBg}" style="border:1px solid ${badgeBorder};border-radius:12px;margin-bottom:20px">
      <tr><td align="center" style="padding:18px 12px">
        <p style="margin:0;color:${badgeLabel};font:bold 11px/16px Arial,sans-serif;letter-spacing:1.3px">${esc(kicker)}</p>
        <p class="amount" style="margin:6px 0 4px;font:bold 30px/36px Arial,sans-serif;color:#062859">${esc(money(pago.importe))}</p>
        <p style="margin:0;color:#385373;font:13px/19px Arial,sans-serif">${
          saldado ? "Sin deuda pendiente en este préstamo" : `Saldo pendiente: ${esc(money(prestamo.saldo))}`
        }</p>
      </td></tr>
    </table>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:14px">
      ${detailRow("Fecha de entrega del préstamo", date(prestamo.inicio))}
      ${detailRow("Fecha de pago", date(pago.fecha))}
      ${detailRow("Capital aplicado", money(principal))}
      ${detailRow("Interés aplicado", money(interest))}
      ${detailRow("Total abonado acumulado", money(prestamo.abonado))}
      ${detailRow("Saldo pendiente", money(prestamo.saldo), true)}
      ${pago.nota ? detailRow("Nota", pago.nota) : ""}
    </table>
    <p style="margin:0;color:#50697a;font:12px/18px Arial,sans-serif">Desglose estimado según método: ${esc(methodLabel(metodo))}.</p>`;

  const text = [
    `Hola ${cliente.nombre},`,
    "",
    saldado
      ? `Confirmamos el pago final de tu préstamo del ${date(prestamo.inicio)}. No queda saldo pendiente.`
      : `Confirmamos la recepción de tu pago para el préstamo del ${date(prestamo.inicio)}.`,
    `- Monto pagado: ${money(pago.importe)}`,
    `- Fecha: ${date(pago.fecha)}`,
    `- Capital aplicado: ${money(principal)}`,
    `- Interés aplicado: ${money(interest)}`,
    `- Total abonado acumulado: ${money(prestamo.abonado)}`,
    `- Saldo pendiente: ${money(prestamo.saldo)}`,
    ...(pago.nota ? [`- Nota: ${pago.nota}`] : []),
    "",
    `Desglose estimado según método: ${methodLabel(metodo)}.`,
  ].join("\n");

  return {
    saldado,
    subject,
    text,
    html: wrapEmail({
      title: heading,
      preheader: saldado
        ? `Tu préstamo del ${date(prestamo.inicio)} quedó saldado (0,00 BOB pendientes).`
        : `Abono de ${money(pago.importe)} · Saldo pendiente: ${money(prestamo.saldo)}`,
      heading,
      bodyHtml,
      footerNote: saldado
        ? "Guarda este correo como constancia de cancelación de tu préstamo en Préstamos Moralba."
        : "Este es un comprobante informativo de Préstamos Moralba. Consérvalo como respaldo.",
    }),
  };
}

let cachedTransport = null;
let cachedKey = "";
function getTransport() {
  const user = process.env.GMAIL_USER?.trim();
  const pass = process.env.GMAIL_APP_PASSWORD?.replace(/\s+/g, "");
  if (!user || !pass) return null;
  const key = user + "\0" + createHash("sha256").update(pass).digest("hex");
  if (!cachedTransport || cachedKey !== key) {
    cachedKey = key;
    cachedTransport = nodemailer.createTransport({
      host: "smtp.gmail.com",
      port: 465,
      secure: true,
      auth: { user, pass },
      connectionTimeout: 8000,
      greetingTimeout: 8000,
      socketTimeout: 10000,
    });
  }
  return { user, transport: cachedTransport };
}

export async function enviarCorreoCliente({ to, subject, html, text }, transportOverride = null) {
  if (!to || !correoValido(to)) return { enviado: false, motivo: "sin_correo" };
  const active = transportOverride || getTransport();
  if (!active) return { enviado: false, motivo: "no_configurado" };
  const cleanSubject = String(subject || "").replace(/[\r\n]+/g, " ").trim();
  try {
    await active.transport.sendMail({
      from: `"Préstamos Moralba" <${active.user}>`,
      to: to.trim(),
      subject: cleanSubject,
      text,
      html,
    });
    return { enviado: true };
  } catch (err) {
    console.error("client_email_error", { code: err?.code, responseCode: err?.responseCode });
    return { enviado: false, motivo: "error" };
  }
}

export async function notificarPrestamoNuevo(cliente, prestamo, ajustes, transportOverride = null) {
  if (!cliente?.correo) return { enviado: false, motivo: "sin_correo" };
  const msg = armarInformePrestamo(cliente, prestamo, ajustes);
  return enviarCorreoCliente({ to: cliente.correo, ...msg }, transportOverride);
}

export async function notificarPagoNuevo(cliente, prestamo, pago, ajustes, transportOverride = null) {
  if (!cliente?.correo) return { enviado: false, motivo: "sin_correo", tipo: "pago_nuevo" };
  const msg = armarComprobantePago(cliente, prestamo, pago, ajustes);
  return { ...(await enviarCorreoCliente({ to: cliente.correo, ...msg }, transportOverride)), saldado: msg.saldado, tipo: "pago_nuevo" };
}

function motivoBox(motivo) {
  return motivo
    ? `<div style="margin:14px 0;padding:12px 14px;border-radius:10px;background:#f3f7fb;border-left:3px solid #ea6a08;color:#385373;font:14px/20px Arial,sans-serif"><strong>Motivo:</strong> ${esc(motivo)}</div>`
    : "";
}

export function armarPrestamoActualizado(cliente, prestamo, ajustes = {}, motivo = "") {
  const interest = prestamo.total - prestamo.capital;
  const cuotasRows = prestamo.cuotas
    .map(
      (c, i) => `<tr>
        <td style="padding:8px 6px;border-bottom:1px solid #e6eff1;color:#365468;font:14px/19px Arial,sans-serif">${i + 1}</td>
        <td style="padding:8px 6px;border-bottom:1px solid #e6eff1;color:#365468;font:14px/19px Arial,sans-serif">${esc(date(c.fecha))}</td>
        <td align="right" style="padding:8px 6px;border-bottom:1px solid #e6eff1;color:#0a2c41;font:bold 14px/19px Arial,sans-serif">${esc(money(c.importe))}</td>
      </tr>`,
    )
    .join("");
  const subject = `Préstamo actualizado (${date(prestamo.inicio)}) · Préstamos Moralba`;
  const bodyHtml = `
    <p style="margin:0 0 14px">Hola <strong>${esc(cliente.nombre)}</strong>, te informamos que las condiciones de tu préstamo del <strong>${esc(date(prestamo.inicio))}</strong> fueron actualizadas.</p>
    ${motivoBox(motivo)}
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:12px 0 16px;border-collapse:collapse">
      ${detailRow("Capital", money(prestamo.capital))}
      ${detailRow("Interés acordado", `${prestamo.tasa / 100}% (${money(interest)})`)}
      ${detailRow("Total actualizado", money(prestamo.total), true)}
      ${detailRow("Saldo pendiente", money(prestamo.saldo), true)}
      ${detailRow("Plan", planLabel(prestamo))}
      ${detailRow("Distribución de pagos", methodLabel(ajustes.metodo))}
    </table>
    <p style="margin:14px 0 8px;font:bold 14px/20px Arial,sans-serif;color:#0a2c41">Cronograma actualizado</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse">
      <tr>
        <th align="left" style="padding:6px;border-bottom:2px solid #d8e5e8;color:#50697a;font:bold 12px Arial,sans-serif">N.º</th>
        <th align="left" style="padding:6px;border-bottom:2px solid #d8e5e8;color:#50697a;font:bold 12px Arial,sans-serif">Vence</th>
        <th align="right" style="padding:6px;border-bottom:2px solid #d8e5e8;color:#50697a;font:bold 12px Arial,sans-serif">Importe</th>
      </tr>
      ${cuotasRows}
    </table>`;
  const textLines = [
    `Hola ${cliente.nombre}, tu préstamo del ${date(prestamo.inicio)} fue actualizado.`,
    motivo ? `Motivo: ${motivo}` : "",
    `Capital: ${money(prestamo.capital)}`,
    `Interés: ${prestamo.tasa / 100}% (${money(interest)})`,
    `Total actualizado: ${money(prestamo.total)}`,
    `Saldo pendiente: ${money(prestamo.saldo)}`,
    `Plan: ${planLabel(prestamo)}`,
    "Cronograma:",
    ...prestamo.cuotas.map((c, i) => `  ${i + 1}. ${date(c.fecha)} - ${money(c.importe)}`),
  ].filter(Boolean);
  return {
    subject,
    text: textLines.join("\n"),
    html: wrapEmail({
      title: "Préstamo actualizado",
      preheader: `Total actualizado: ${money(prestamo.total)} · Saldo: ${money(prestamo.saldo)}`,
      heading: "Préstamo actualizado",
      bodyHtml,
      footerNote: "Este correo resume los cambios registrados en tu préstamo de Préstamos Moralba. Si tienes dudas, contáctanos.",
    }),
  };
}

export function armarPrestamoAnulado(cliente, prestamo, motivo = "") {
  const subject = `Préstamo anulado (${date(prestamo.inicio)}) · Préstamos Moralba`;
  const bodyHtml = `
    <p style="margin:0 0 14px">Hola <strong>${esc(cliente.nombre)}</strong>, confirmamos que tu préstamo del <strong>${esc(date(prestamo.inicio))}</strong> fue <strong>anulado</strong> en nuestros registros.</p>
    ${motivoBox(motivo)}
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:12px 0 16px;border-collapse:collapse">
      ${detailRow("Fecha de entrega", date(prestamo.inicio))}
      ${detailRow("Capital retirado", money(prestamo.capital))}
      ${detailRow("Total anulado", money(prestamo.total), true)}
    </table>
    <p style="margin:0;color:#365468">Este préstamo ya no genera saldo pendiente ni vencimientos.</p>`;
  const textLines = [
    `Hola ${cliente.nombre}, confirmamos la anulación de tu préstamo del ${date(prestamo.inicio)}.`,
    motivo ? `Motivo: ${motivo}` : "",
    `Capital retirado: ${money(prestamo.capital)}`,
    `Total anulado: ${money(prestamo.total)}`,
    "Este préstamo ya no genera saldo pendiente.",
  ].filter(Boolean);
  return {
    subject,
    text: textLines.join("\n"),
    html: wrapEmail({
      title: "Préstamo anulado",
      preheader: `Se anuló tu préstamo del ${date(prestamo.inicio)} por ${money(prestamo.total)}.`,
      heading: "Préstamo anulado",
      bodyHtml,
      footerNote: "Guarda este correo como constancia de anulación en Préstamos Moralba.",
    }),
  };
}

export function armarPagoActualizado(cliente, prestamo, pago, ajustes = {}, motivo = "") {
  const split = splitPayment(prestamo, pago.id, ajustes.metodo);
  const subject = `Comprobante de pago actualizado (${date(pago.fecha)}) · Préstamos Moralba`;
  const bodyHtml = `
    <p style="margin:0 0 14px">Hola <strong>${esc(cliente.nombre)}</strong>, te informamos que tu pago del <strong>${esc(date(pago.fecha))}</strong> (préstamo del <strong>${esc(date(prestamo.inicio))}</strong>) fue actualizado.</p>
    ${motivoBox(motivo)}
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:12px 0 16px;border-collapse:collapse">
      ${detailRow("Fecha del pago", date(pago.fecha))}
      ${detailRow("Importe actualizado", money(pago.importe), true)}
      ${detailRow("Aplicado a capital", money(split.principal))}
      ${detailRow("Aplicado a intereses", money(split.interest))}
      ${detailRow("Saldo pendiente", money(prestamo.saldo), true)}
      ${pago.nota ? detailRow("Nota", pago.nota) : ""}
    </table>`;
  const textLines = [
    `Hola ${cliente.nombre}, se actualizó tu pago del ${date(pago.fecha)} (préstamo del ${date(prestamo.inicio)}).`,
    motivo ? `Motivo: ${motivo}` : "",
    `Fecha: ${date(pago.fecha)}`,
    `Importe actualizado: ${money(pago.importe)}`,
    `Capital: ${money(split.principal)} · Interés: ${money(split.interest)}`,
    `Saldo pendiente: ${money(prestamo.saldo)}`,
  ].filter(Boolean);
  return {
    subject,
    text: textLines.join("\n"),
    html: wrapEmail({
      title: "Pago actualizado",
      preheader: `Nuevo importe: ${money(pago.importe)} · Saldo: ${money(prestamo.saldo)}`,
      heading: "Pago actualizado",
      bodyHtml,
      footerNote: "Este correo reemplaza al comprobante anterior del pago indicado en Préstamos Moralba.",
    }),
  };
}

export function armarPagoAnulado(cliente, prestamo, pagoAnulado, motivo = "") {
  const subject = `Anulación de pago (${date(pagoAnulado.fecha)}) · Préstamos Moralba`;
  const bodyHtml = `
    <p style="margin:0 0 14px">Hola <strong>${esc(cliente.nombre)}</strong>, confirmamos que tu pago del <strong>${esc(date(pagoAnulado.fecha))}</strong> (préstamo del <strong>${esc(date(prestamo.inicio))}</strong>) fue <strong>anulado</strong>.</p>
    ${motivoBox(motivo)}
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:12px 0 16px;border-collapse:collapse">
      ${detailRow("Fecha del pago original", date(pagoAnulado.fecha))}
      ${detailRow("Importe anulado", money(pagoAnulado.importe), true)}
      ${detailRow("Saldo pendiente actual", money(prestamo.saldo), true)}
    </table>`;
  const textLines = [
    `Hola ${cliente.nombre}, se anuló tu pago del ${date(pagoAnulado.fecha)} (préstamo del ${date(prestamo.inicio)}).`,
    motivo ? `Motivo: ${motivo}` : "",
    `Fecha original: ${date(pagoAnulado.fecha)}`,
    `Importe anulado: ${money(pagoAnulado.importe)}`,
    `Saldo pendiente actual: ${money(prestamo.saldo)}`,
  ].filter(Boolean);
  return {
    subject,
    text: textLines.join("\n"),
    html: wrapEmail({
      title: "Pago anulado",
      preheader: `Importe anulado: ${money(pagoAnulado.importe)} · Saldo actual: ${money(prestamo.saldo)}`,
      heading: "Pago anulado",
      bodyHtml,
      footerNote: "Guarda este correo como constancia de la corrección registrada en Préstamos Moralba.",
    }),
  };
}

export async function notificarPrestamoActualizado(cliente, prestamo, ajustes, motivo, transportOverride = null) {
  if (!cliente?.correo) return { enviado: false, motivo: "sin_correo", tipo: "prestamo_editado" };
  const msg = armarPrestamoActualizado(cliente, prestamo, ajustes, motivo);
  return { ...(await enviarCorreoCliente({ to: cliente.correo, ...msg }, transportOverride)), tipo: "prestamo_editado" };
}

export async function notificarPrestamoAnulado(cliente, prestamo, motivo, transportOverride = null) {
  if (!cliente?.correo) return { enviado: false, motivo: "sin_correo", tipo: "prestamo_anulado" };
  const msg = armarPrestamoAnulado(cliente, prestamo, motivo);
  return { ...(await enviarCorreoCliente({ to: cliente.correo, ...msg }, transportOverride)), tipo: "prestamo_anulado" };
}

export async function notificarPagoActualizado(cliente, prestamo, pago, ajustes, motivo, transportOverride = null) {
  if (!cliente?.correo) return { enviado: false, motivo: "sin_correo", tipo: "pago_editado" };
  const msg = armarPagoActualizado(cliente, prestamo, pago, ajustes, motivo);
  return { ...(await enviarCorreoCliente({ to: cliente.correo, ...msg }, transportOverride)), tipo: "pago_editado" };
}

export async function notificarPagoAnulado(cliente, prestamo, pagoAnulado, motivo, transportOverride = null) {
  if (!cliente?.correo) return { enviado: false, motivo: "sin_correo", tipo: "pago_anulado" };
  const msg = armarPagoAnulado(cliente, prestamo, pagoAnulado, motivo);
  return { ...(await enviarCorreoCliente({ to: cliente.correo, ...msg }, transportOverride)), tipo: "pago_anulado" };
}

export function armarBienvenidaCliente(cliente, { esActualizacion = false } = {}) {
  const subject = esActualizacion
    ? "Tu correo fue registrado en Préstamos Moralba"
    : "Bienvenido(a) a Préstamos Moralba";
  const heading = esActualizacion
    ? "Correo registrado en Préstamos Moralba"
    : "¡Te damos la bienvenida!";
  const intro = esActualizacion
    ? `Hola <strong>${esc(cliente.nombre)}</strong>, confirmamos que este correo electrónico quedó vinculado a tu registro de cliente en <strong>Préstamos Moralba</strong>.`
    : `Hola <strong>${esc(cliente.nombre)}</strong>, ya quedaste registrado(a) como cliente en <strong>Préstamos Moralba</strong>.`;
  const preheader = esActualizacion
    ? "A partir de ahora recibirás aquí tus informes y comprobantes."
    : "Ya eres cliente de Préstamos Moralba. Aquí recibirás tus informes y comprobantes.";
  const bodyHtml = `
    <p style="margin:0 0 14px">${intro}</p>
    <div style="margin:16px 0;padding:16px 18px;border-radius:12px;background:#e8f3fc;border:1px solid #b5d5f2;color:#062859;font:14px/22px Arial,sans-serif">
      <p style="margin:0 0 8px;color:#0d6ec2;font:bold 12px/18px Arial,sans-serif;letter-spacing:1.2px">¿QUÉ RECIBIRÁS EN ESTE CORREO?</p>
      <ul style="margin:0;padding-left:18px;color:#385373">
        <li style="margin:0 0 4px">Informes de tus préstamos con su cronograma completo de pagos.</li>
        <li style="margin:0 0 4px">Comprobantes detallados cada vez que realices un pago.</li>
        <li>Avisos de actualización o cancelación total cuando corresponda.</li>
      </ul>
    </div>
    <p style="margin:0;font:14px/21px Arial,sans-serif;color:#50697a">No necesitas crear usuario ni contraseña; nosotros te enviaremos cada comprobante directamente a esta dirección.</p>`;
  const textLines = [
    esActualizacion
      ? `Hola ${cliente.nombre}, confirmamos que este correo quedó vinculado a tu registro de cliente en Préstamos Moralba.`
      : `Hola ${cliente.nombre}, ya quedaste registrado(a) como cliente en Préstamos Moralba.`,
    "A partir de ahora recibirás en este correo:",
    "- Informes de tus préstamos y cronogramas de pago.",
    "- Comprobantes cada vez que registres un pago.",
    "- Avisos de actualización o cancelación total.",
    "Si no reconoces este registro, puedes ignorar este mensaje o avisarnos.",
  ];
  return {
    subject,
    text: textLines.join("\n"),
    html: wrapEmail({
      title: esActualizacion ? "Correo registrado" : "Bienvenido(a)",
      preheader,
      heading,
      bodyHtml,
      footerNote: "Si no reconoces este registro, puedes ignorar este correo o comunicarte con Préstamos Moralba.",
    }),
  };
}

export async function notificarBienvenidaCliente(cliente, opciones = {}, transportOverride = null) {
  const esActualizacion = Boolean(opciones?.esActualizacion);
  const tipo = esActualizacion ? "cliente_correo_actualizado" : "cliente_bienvenida";
  if (!cliente?.correo) return { enviado: false, motivo: "sin_correo", tipo };
  const msg = armarBienvenidaCliente(cliente, { esActualizacion });
  return { ...(await enviarCorreoCliente({ to: cliente.correo, ...msg }, transportOverride)), tipo };
}
