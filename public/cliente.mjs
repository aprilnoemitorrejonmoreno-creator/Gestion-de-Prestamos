import { correoValido, errorCorreo, sugerirCorreo, errorCorreoDominio } from "./correo.mjs";

const nombreError = "Usa solo letras y espacios en el nombre.";
const documentoError = "La cédula de identidad debe tener exactamente 8 dígitos.";
const telefonoError = "El teléfono debe tener exactamente 8 dígitos.";
const soloLetras = /^[\p{L} ]+$/u;
const ochoDigitos = /^[0-9]{8}$/;

export function erroresCliente({nombre, documento, telefono = "", correo = ""}) {
  const errores = {};
  if (typeof nombre !== "string" || !nombre.trim()) errores.nombre = "Ingresa el nombre completo.";
  else if (!soloLetras.test(nombre.normalize("NFC"))) errores.nombre = nombreError;
  else if (nombre.length > 120) errores.nombre = "El nombre admite hasta 120 caracteres.";
  if (typeof documento !== "string" || !ochoDigitos.test(documento.trim())) errores.documento = documentoError;
  if (typeof telefono !== "string" || (telefono.trim() !== "" && !ochoDigitos.test(telefono.trim())))
    errores.telefono = telefonoError;
  if (correo !== null && typeof correo !== "string") errores.correo = errorCorreo;
  else if (correo !== null && correo.trim() !== "") {
    const sug = sugerirCorreo(correo);
    if (sug) errores.correo = errorCorreoDominio(sug);
    else if (!correoValido(correo)) errores.correo = errorCorreo;
  }
  return errores;
}

export const camposCliente = [
  ["nombre", "Nombre completo", 'type="text" required autocomplete="name" maxlength="120"'],
  ["documento", "Cédula de identidad", 'type="text" required autocomplete="off" inputmode="numeric" maxlength="8" pattern="[0-9]{8}"'],
  ["telefono", "Teléfono (opcional)", 'type="tel" autocomplete="tel-national" inputmode="numeric" maxlength="8" pattern="[0-9]{8}" placeholder="71234567"'],
  ["correo", "Correo electrónico (opcional)", 'type="email" autocomplete="email" autocapitalize="none" spellcheck="false"'],
].map(([key, label, attrs]) => {
  const input = '<input id="client-' + key + '" name="' + key + '" ' + attrs + ' aria-describedby="error-' + key + '">';
  const control = key === "telefono"
    ? '<div class="phone-prefix"><span aria-hidden="true">BO +591</span>' + input + '</div>'
    : input;
  return '<div class="client-field"><label for="client-' + key + '">' + label + '</label>' +
    control + '<small id="error-' + key + '" role="alert"></small></div>';
}).join("");

export function validarFormularioCliente(form, { customEmailValidator = false } = {}) {
  form.noValidate = true;
  const fields = [...form.querySelectorAll(".client-field input")].filter(f => !(customEmailValidator && f.name === "correo"));
  const phone = form.elements.telefono;
  const mail = form.elements.correo;
  const clearPhone = document.createElement("button");
  clearPhone.type = "button";
  clearPhone.className = "link";
  clearPhone.hidden = true;
  clearPhone.textContent = "Dejar sin teléfono";
  clearPhone.onclick = () => {
    phone.value = "";
    validar(phone);
    phone.focus();
  };
  phone.closest(".client-field").append(clearPhone);
  const fixMail = customEmailValidator ? null : document.createElement("button");
  if (fixMail) {
    fixMail.type = "button";
    fixMail.className = "link";
    fixMail.hidden = true;
    fixMail.onclick = () => {
      const sug = sugerirCorreo(mail.value);
      if (sug) mail.value = sug;
      validar(mail);
      mail.focus();
    };
    mail.closest(".client-field").append(fixMail);
  }
  function mostrar(field, message) {
    field.setAttribute("aria-invalid", String(Boolean(message)));
    field.closest(".client-field").querySelector("small").textContent = message || "";
    if (field === phone) clearPhone.hidden = !message;
    if (field === mail && fixMail) {
      const sug = message ? sugerirCorreo(mail.value) : null;
      fixMail.hidden = !sug;
      if (sug) fixMail.textContent = `Usar ${sug}`;
    }
  }
  function validar(field) {
    const key = field.name;
    if (field.inputMode === "numeric" && field.value !== field.value.trim())
      field.value = field.value.trim();
    const error = erroresCliente({[key]:field.value})[key];
    mostrar(field, error);
    return !error;
  }
  for (const field of fields) {
    const numeric = field.inputMode === "numeric";
    const name = field.name === "nombre";
    // Examina el texto completo antes de que maxlength trunque el pegado.
    function revisar(event, text) {
      if (!text || (!numeric && !name)) return;
      let value = numeric ? text.trim() : text;
      if (field === phone && event.type === "paste") {
        value = value.replace(/^\+?591[\s-]*/, "").replace(/[\s-]+/g, "");
      }
      const length = field.value.length - (field.selectionEnd - field.selectionStart) + value.length;
      if (length > field.maxLength || (numeric ? /[^0-9]/.test(value) : !soloLetras.test(value.normalize("NFC")))) {
        event.preventDefault();
        validar(field);
      } else if (value !== text && event.cancelable) {
        event.preventDefault();
        if (value) {
          field.setRangeText(value, field.selectionStart, field.selectionEnd, "end");
          field.dispatchEvent(new Event("input", {bubbles:true}));
        } else validar(field);
      }
    }
    field.addEventListener("paste", e => revisar(e, e.clipboardData?.getData("text/plain")));
    field.addEventListener("beforeinput", e => {
      if (!e.isComposing) revisar(e, e.data ?? e.dataTransfer?.getData("text/plain"));
    });
    field.addEventListener("input", () => validar(field));
    field.addEventListener("blur", () => validar(field));
  }
  return () => {
    const invalid = fields.filter(field => !validar(field));
    invalid[0]?.focus();
    return invalid.length === 0;
  };
}
