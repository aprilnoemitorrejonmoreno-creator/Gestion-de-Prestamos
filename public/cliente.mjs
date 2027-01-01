import { correoValido, errorCorreo, sugerirCorreo, errorCorreoDominio } from "./correo.mjs";

const nombreError = "Usa solo letras y espacios en el nombre.";
const documentoError = "La cédula de identidad debe tener exactamente 8 dígitos.";
const telefonoError = "El teléfono debe tener exactamente 8 dígitos.";
const soloLetras = /^[\p{L} ]+$/u;
const ochoDigitos = /^[0-9]{8}$/;
const isoFecha = /^(\d{4})-(\d{2})-(\d{2})$/;

const coordRegex = /^\s*(-?\d{1,2}(?:\.\d{1,10})?)\s*,\s*(-?\d{1,3}(?:\.\d{1,10})?)\s*$/;
const mapsHostRegex = /^(?:maps\.app\.goo\.gl|maps\.google\.[a-z.]{2,}|(?:www\.)?google\.[a-z.]{2,}|goo\.gl)$/i;

export function parsearUbicacionMaps(valor) {
  if (typeof valor !== "string") return null;
  const s = valor.trim();
  if (!s || s.length > 500) return null;
  const cm = coordRegex.exec(s);
  if (cm) {
    const lat = Number(cm[1]);
    const lng = Number(cm[2]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
    const norm = `${Number(lat.toFixed(6))}, ${Number(lng.toFixed(6))}`;
    return {
      tipo: "coordenadas",
      valor: norm,
      url: `https://www.google.com/maps?q=${encodeURIComponent(`${Number(lat.toFixed(6))},${Number(lng.toFixed(6))}`)}`,
    };
  }
  try {
    const u = new URL(s);
    if (u.protocol !== "https:" || !mapsHostRegex.test(u.hostname)) return null;
    if (/^goo\.gl$/i.test(u.hostname) && !u.pathname.startsWith("/maps")) return null;
    if (/^(?:www\.)?google\./i.test(u.hostname) && !u.pathname.startsWith("/maps")) return null;
    return { tipo: "url", valor: u.href, url: u.href };
  } catch {
    return null;
  }
}

export function fechaIsoValida(valor) {
  if (typeof valor !== "string") return false;
  const s = valor.trim();
  const m = isoFecha.exec(s);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (y < 1900 || y > 2100) return false;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === mo - 1 &&
    dt.getUTCDate() === d
  );
}

const requeridosTexto = [
  ["domicilio_direccion", 240, "Ingresa la dirección del domicilio.", "La dirección del domicilio admite hasta 240 caracteres."],
  ["domicilio_detalle", 500, "Ingresa el detalle de la dirección del domicilio.", "El detalle del domicilio admite hasta 500 caracteres."],
  ["negocio_direccion", 240, "Ingresa la dirección del negocio.", "La dirección del negocio admite hasta 240 caracteres."],
  ["negocio_detalle", 500, "Ingresa el detalle de la dirección del negocio.", "El detalle del negocio admite hasta 500 caracteres."],
  ["actividad_economica", 160, "Ingresa la actividad económica.", "La actividad económica admite hasta 160 caracteres."],
];

const opcionalesTexto = [
  ["referencia_familiar", 240, "La referencia familiar admite hasta 240 caracteres."],
  ["referencia_comercial", 240, "La referencia comercial admite hasta 240 caracteres."],
  ["conyuge", 160, "El campo cónyuge admite hasta 160 caracteres."],
  ["bienes_hogar", 600, "El detalle de bienes del hogar admite hasta 600 caracteres."],
  ["bienes_negocio", 600, "El detalle de bienes del negocio admite hasta 600 caracteres."],
];

export function erroresCliente(datos = {}, { hoy = null } = {}) {
  const { nombre, documento, telefono = "", correo = "", documento_vencimiento = "", actividad_inicio = "" } = datos;
  const errores = {};

  if (typeof nombre !== "string" || !nombre.trim()) errores.nombre = "Ingresa el nombre completo.";
  else if (!soloLetras.test(nombre.normalize("NFC"))) errores.nombre = nombreError;
  else if (nombre.length > 120) errores.nombre = "El nombre admite hasta 120 caracteres.";

  if (typeof documento !== "string" || !ochoDigitos.test(documento.trim())) errores.documento = documentoError;

  if (typeof documento_vencimiento !== "string" || !documento_vencimiento.trim()) {
    errores.documento_vencimiento = "Ingresa la fecha de vencimiento de la cédula.";
  } else if (!fechaIsoValida(documento_vencimiento)) {
    errores.documento_vencimiento = "Ingresa una fecha válida de vencimiento.";
  }

  if (typeof telefono !== "string" || !telefono.trim()) {
    errores.telefono = "Ingresa el número de teléfono.";
  } else if (!ochoDigitos.test(telefono.trim())) {
    errores.telefono = telefonoError;
  }

  if (typeof correo !== "string" || !correo.trim()) {
    errores.correo = "Ingresa el correo electrónico.";
  } else {
    const sug = sugerirCorreo(correo);
    if (sug) errores.correo = errorCorreoDominio(sug);
    else if (!correoValido(correo)) errores.correo = errorCorreo;
  }

  for (const [key, max, msgReq, msgMax] of requeridosTexto) {
    const v = datos[key];
    if (typeof v !== "string" || !v.trim()) errores[key] = msgReq;
    else if (v.trim().length > max) errores[key] = msgMax;
  }

  if (typeof actividad_inicio !== "string" || !actividad_inicio.trim()) {
    errores.actividad_inicio = "Ingresa la fecha de inicio de actividad.";
  } else if (!fechaIsoValida(actividad_inicio)) {
    errores.actividad_inicio = "Ingresa una fecha válida de inicio de actividad.";
  } else if (hoy && fechaIsoValida(hoy) && actividad_inicio.trim() > hoy.trim()) {
    errores.actividad_inicio = "La fecha de inicio de actividad no puede ser futura.";
  }

  for (const [key, max, msgMax] of opcionalesTexto) {
    const v = datos[key];
    if (v === null || v === undefined) continue;
    if (typeof v !== "string") errores[key] = msgMax;
    else if (v.trim().length > max) errores[key] = msgMax;
  }

  for (const key of ["domicilio_ubicacion", "negocio_ubicacion"]) {
    const v = datos[key];
    if (v === null || v === undefined || (typeof v === "string" && !v.trim())) continue;
    if (typeof v !== "string" || !parsearUbicacionMaps(v)) {
      errores[key] = "Ingresa coordenadas válidas (ej. -17.7833, -63.1821) o un enlace de Google Maps.";
    }
  }

  return errores;
}

export function erroresDuplicadosCliente(datos = {}, existentes = [], excluirId = null) {
  const errores = {};
  const normNombre = (v) => String(v || "").trim().replace(/\s+/g, " ").normalize("NFC").toLowerCase();
  const normTexto = (v) => String(v || "").trim();
  const normCorreo = (v) => String(v || "").trim().toLowerCase();

  const nombre = normNombre(datos.nombre);
  const documento = normTexto(datos.documento);
  const telefono = normTexto(datos.telefono);
  const correo = normCorreo(datos.correo);

  for (const c of existentes || []) {
    if (!c || (excluirId != null && Number(c.id) === Number(excluirId))) continue;
    if (!errores.nombre && nombre && normNombre(c.nombre) === nombre) {
      errores.nombre = "Ya existe un cliente registrado con este nombre completo.";
    }
    if (!errores.documento && documento && normTexto(c.documento) === documento) {
      errores.documento = "Ya existe un cliente con esta cédula de identidad.";
    }
    if (!errores.telefono && telefono && normTexto(c.telefono) === telefono) {
      errores.telefono = "Ya existe un cliente registrado con este número de celular.";
    }
    if (!errores.correo && correo && normCorreo(c.correo) === correo) {
      errores.correo = "Ya existe un cliente registrado con este correo electrónico.";
    }
  }
  return errores;
}

export function camposExtendidosCliente(c = {}) {
  const txt = (v) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const ubi = (v) => parsearUbicacionMaps(v)?.valor || null;
  return {
    documento_vencimiento: txt(c.documento_vencimiento),
    domicilio_direccion: txt(c.domicilio_direccion),
    domicilio_detalle: txt(c.domicilio_detalle),
    domicilio_ubicacion: ubi(c.domicilio_ubicacion),
    negocio_direccion: txt(c.negocio_direccion),
    negocio_detalle: txt(c.negocio_detalle),
    negocio_ubicacion: ubi(c.negocio_ubicacion),
    actividad_economica: txt(c.actividad_economica),
    actividad_inicio: txt(c.actividad_inicio),
    referencia_familiar: txt(c.referencia_familiar),
    referencia_comercial: txt(c.referencia_comercial),
    conyuge: txt(c.conyuge),
    bienes_hogar: txt(c.bienes_hogar),
    bienes_negocio: txt(c.bienes_negocio),
  };
}

const gpsIcon = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3"/></svg>';
const pinIcon = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>';

export const actividadesSugeridas = [
  "Venta de abarrotes / tienda de barrio",
  "Venta de ropa y calzado",
  "Restaurante / pensión / comida rápida",
  "Venta de verduras y frutas",
  "Venta de carne / pollería",
  "Panadería / pastelería",
  "Peluquería / salón de belleza / barbería",
  "Taller mecánico / gomera",
  "Transporte / taxi / mototaxi",
  "Ferretería",
  "Farmacia / botica",
  "Librería / papelería",
  "Servicio técnico de celulares / computación",
  "Costura / sastrería / confección",
  "Carpintería",
  "Construcción / albañilería",
  "Distribuidora / bodega",
  "Venta de cosméticos / catálogo",
  "Artesanía / manualidades",
  "Servicios de limpieza",
  "Agricultura / ganadería",
  "Empleado dependiente",
];

function renderField(f, sectionOptional = false) {
  const { key, label, kind = "input", attrs = "", optional = false, wide = false, hint = "" } = f;
  const mark = optional
    ? (sectionOptional ? "" : ' <span class="opt-tag">Opcional</span>')
    : ' <span class="req-mark" aria-hidden="true">*</span>';
  const cls = "client-field" + (wide ? " wide" : "");
  const hintEl = hint ? `<span class="field-hint">${hint}</span>` : "";
  const errEl = `<small id="error-${key}" role="alert"></small>`;

  if (kind === "date") {
    return `<div class="${cls}"><label>${label}${mark}<input id="client-${key}" name="${key}" type="date" ${attrs} aria-describedby="error-${key}"></label>${hintEl}${errEl}</div>`;
  }
  if (kind === "textarea") {
    return `<div class="${cls}"><label for="client-${key}">${label}${mark}</label><textarea id="client-${key}" name="${key}" rows="2" ${attrs} aria-describedby="error-${key}"></textarea>${hintEl}${errEl}</div>`;
  }
  if (kind === "combo") {
    return `<div class="${cls} combo-field"><label for="client-${key}">${label}${mark}</label><div class="combo-wrap"><input id="client-${key}" name="${key}" ${attrs} role="combobox" aria-expanded="false" aria-autocomplete="list" aria-controls="combo-${key}" autocomplete="off" aria-describedby="error-${key}"><div id="combo-${key}" class="combo-list" data-combo-list="${key}" role="listbox" hidden></div></div>${hintEl}${errEl}</div>`;
  }
  if (kind === "map") {
    return `<div class="${cls} map-field"><label for="client-${key}">${label}${mark}</label><input id="client-${key}" name="${key}" ${attrs} aria-describedby="error-${key}"><div class="map-tools"><button type="button" class="map-chip map-chip-primary" data-map-pick="${key}">${pinIcon}<span>Seleccionar en el mapa</span></button><a class="map-chip map-chip-link" data-map-preview="${key}" target="_blank" rel="noopener noreferrer" hidden>${pinIcon}<span>Ver en Google Maps</span></a><button type="button" class="map-chip map-chip-clear" data-map-clear="${key}" hidden>Quitar</button></div>${hintEl}${errEl}</div>`;
  }
  const input = `<input id="client-${key}" name="${key}" ${attrs} aria-describedby="error-${key}">`;
  const control = key === "telefono"
    ? `<div class="phone-prefix"><span aria-hidden="true">BO +591</span>${input}</div>`
    : input;
  return `<div class="${cls}"><label for="client-${key}">${label}${mark}</label>${control}${hintEl}${errEl}</div>`;
}

export const seccionesCliente = [
  {
    id: "sec-identificacion",
    num: "1",
    corto: "Identificación",
    titulo: "Identificación y contacto",
    subtitulo: "Datos personales y medios para enviar informes y comprobantes.",
    campos: [
      { key: "nombre", label: "Nombre completo", wide: true, attrs: 'type="text" required autocomplete="name" maxlength="120" placeholder="Ej. María José Núñez Pérez"' },
      { key: "documento", label: "Cédula de identidad", attrs: 'type="text" required autocomplete="off" inputmode="numeric" maxlength="8" pattern="[0-9]{8}" placeholder="Ej. 00123456"' },
      { key: "documento_vencimiento", label: "Vencimiento de la cédula", kind: "date", attrs: 'required min="1900-01-01" max="2100-12-31"' },
      { key: "telefono", label: "Teléfono", attrs: 'type="tel" required autocomplete="tel-national" inputmode="numeric" maxlength="8" pattern="[0-9]{8}" placeholder="71234567"' },
      { key: "correo", label: "Correo electrónico", attrs: 'type="email" required autocomplete="email" autocapitalize="none" spellcheck="false" placeholder="cliente@correo.com"' },
    ],
  },
  {
    id: "sec-domicilio",
    num: "2",
    corto: "Domicilio",
    titulo: "Domicilio",
    subtitulo: "Dirección principal de residencia y referencias para ubicarla.",
    campos: [
      { key: "domicilio_direccion", label: "Dirección del domicilio", wide: true, attrs: 'type="text" required maxlength="240" placeholder="Ej. Av. Banzer #450, Barrio Norte"' },
      { key: "domicilio_detalle", label: "Detalle de la dirección", kind: "textarea", wide: true, attrs: 'required maxlength="500" placeholder="Casa de dos pisos, portón verde, frente a la plaza"' },
      { key: "domicilio_ubicacion", label: "Ubicación en Google Maps", kind: "map", optional: true, wide: true, attrs: 'type="text" maxlength="500" placeholder="-17.783327, -63.182140 o enlace de Google Maps"' },
    ],
  },
  {
    id: "sec-negocio",
    num: "3",
    corto: "Negocio",
    titulo: "Negocio y actividad económica",
    subtitulo: "Lugar de trabajo, rubro y antigüedad de la actividad.",
    campos: [
      { key: "negocio_direccion", label: "Dirección del negocio", wide: true, attrs: 'type="text" required maxlength="240" placeholder="Ej. Mercado Mutualista, Pasillo C, Puesto 12"' },
      { key: "negocio_detalle", label: "Detalle de la dirección", kind: "textarea", wide: true, attrs: 'required maxlength="500" placeholder="Al lado de la farmacia, letrero azul"' },
      { key: "negocio_ubicacion", label: "Ubicación en Google Maps", kind: "map", optional: true, wide: true, attrs: 'type="text" maxlength="500" placeholder="-17.783327, -63.182140 o enlace de Google Maps"' },
      { key: "actividad_economica", label: "Actividad económica", kind: "combo", attrs: 'type="text" required maxlength="160" placeholder="Elige de la lista o escribe la actividad"' },
      { key: "actividad_inicio", label: "Inicio de actividad", kind: "date", attrs: 'required min="1900-01-01"' },
    ],
  },
  {
    id: "sec-referencias",
    num: "4",
    corto: "Opcionales",
    titulo: "Referencias y bienes",
    subtitulo: "Información complementaria que puedes llenar ahora o más adelante.",
    opcional: true,
    campos: [
      { key: "referencia_familiar", label: "Referencia familiar", optional: true, attrs: 'type="text" maxlength="240" placeholder="Nombre, parentesco y teléfono"' },
      { key: "referencia_comercial", label: "Referencia comercial", optional: true, attrs: 'type="text" maxlength="240" placeholder="Nombre, negocio y teléfono"' },
      { key: "conyuge", label: "Cónyuge", optional: true, wide: true, attrs: 'type="text" maxlength="160" placeholder="Nombre completo (si aplica)"' },
      { key: "bienes_hogar", label: "Bienes del hogar", kind: "textarea", optional: true, wide: true, attrs: 'maxlength="600" placeholder="Ej. Heladera, televisor, motocicleta"' },
      { key: "bienes_negocio", label: "Bienes del negocio", kind: "textarea", optional: true, wide: true, attrs: 'maxlength="600" placeholder="Ej. Vitrina, congeladora, stock de mercadería"' },
    ],
  },
];

export const camposCliente = seccionesCliente
  .map((s) => {
    const optPill = s.opcional ? '<span class="opt-tag section-opt">Opcional</span>' : "";
    return `<section class="client-section wide" id="${s.id}" data-step-title="${s.corto}">
      <div class="client-section-head">
        <span class="client-step-num" aria-hidden="true">${s.num}</span>
        <div><h3>${s.titulo}</h3><p>${s.subtitulo}</p></div>
        ${optPill}
      </div>
      <div class="client-section-grid">${s.campos.map((c) => renderField(c, Boolean(s.opcional))).join("")}</div>
    </section>`;
  })
  .join("");

export function validarFormularioCliente(form, { customEmailValidator = false, hoy = null } = {}) {
  form.noValidate = true;
  const fields = [...form.querySelectorAll(".client-field input[name], .client-field textarea[name]")]
    .filter((f) => !(customEmailValidator && f.name === "correo"));
  const phone = form.elements.telefono;
  const mail = form.elements.correo;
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
  function visibleInput(field) {
    if (field.type === "date") {
      return field.closest(".date-field")?.querySelector("label input") || field;
    }
    return field;
  }
  function mostrar(field, message) {
    const target = visibleInput(field);
    target.setAttribute("aria-invalid", String(Boolean(message)));
    if (target !== field) field.setAttribute("aria-invalid", String(Boolean(message)));
    const errBox = field.closest(".client-field")?.querySelector("small");
    if (errBox) errBox.textContent = message || "";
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
    const error = erroresCliente({ [key]: field.value }, { hoy })[key];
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
          field.dispatchEvent(new Event("input", { bubbles: true }));
        } else validar(field);
      }
    }
    if (field.type !== "date") {
      field.addEventListener("paste", (e) => revisar(e, e.clipboardData?.getData("text/plain")));
      field.addEventListener("beforeinput", (e) => {
        if (!e.isComposing) revisar(e, e.data ?? e.dataTransfer?.getData("text/plain"));
      });
    }
    field.addEventListener("input", () => validar(field));
    field.addEventListener("change", () => validar(field));
    const vis = visibleInput(field);
    vis.addEventListener("blur", () => validar(field));
    if (vis !== field) {
      vis.addEventListener("input", () => validar(field));
    }
  }
  function checkList(list) {
    const invalid = list.filter((field) => !validar(field));
    const first = invalid[0];
    if (first) visibleInput(first).focus();
    return { ok: invalid.length === 0, first };
  }
  const validateAll = () => checkList(fields).ok;
  validateAll.enSeccion = (container) => {
    if (!container) return { ok: true, first: null };
    const subset = fields.filter((f) => container.contains(f));
    return checkList(subset);
  };
  validateAll.firstInvalidSection = () => {
    const res = checkList(fields);
    return res.first ? res.first.closest(".client-section") : null;
  };
  return validateAll;
}
