const q = (s) => document.querySelector(s),
  main = q("main"),
  dlg = q("dialog");
let data,
  clients = false,
  filter = "Todos",
  term = "",
  timer;
const esc = (v) =>
  String(v)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const money = (v) =>
  (v / 100).toLocaleString("es-BO", {
    style: "currency",
    currency: "BOB",
    currencyDisplay: "code",
  });
const date = (s) => (s ? s.split("-").reverse().join("/") : "—");
const boliviaClock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "America/La_Paz", hourCycle: "h23",
  day: "2-digit", month: "2-digit", year: "numeric",
  hour: "2-digit", minute: "2-digit", second: "2-digit",
});
function stamp(value, time = true, seconds = false) {
  if (!value) return "—";
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return date(value);
  const t = Object.fromEntries(boliviaClock.formatToParts(new Date(value)).map(p => [p.type,p.value]));
  return [t.day,t.month,t.year].join("/") +
    (time ? " " + t.hour + ":" + t.minute + (seconds ? ":" + t.second : "") : "");
}
const client = (id) => data.clientes.find((c) => c.id === id);
const sum = (arr, k) => arr.reduce((s, x) => s + x[k], 0);
const btn = (a, label, id = "", cl = "") =>
  `<button type="button" class="${cl}" data-a="${a}" data-id="${id}">${label}</button>`;
const statusOf = (p) =>
  !p.saldo ? "Pagado" : p.vencido ? "Atrasado" : "Al día";
const matches = (p, key) => key === "Todos" || statusOf(p) === key;
const badge = (p) =>
  `<span class="badge ${!p.saldo ? "Pagado" : p.vencido ? "Atrasado" : "Activo"}"><i class="dot"></i>${statusOf(p)}</span>`;
let dueDate;
const methods = {
  proporcional: "Reparto proporcional",
  capital: "Capital primero",
  interes: "Intereses primero",
};
const ALLOWED_PLANS = new Set(["weekly", "fortnight", "monthly"]);
const safePlan = (v) => (ALLOWED_PLANS.has(v) ? v : "monthly");
const paymentOptions = `<option value="weekly">Cuotas semanales</option><option value="fortnight">Cuotas quincenales (15 días)</option><option value="monthly">Cuotas mensuales</option>`;
function userMessage(error) {
  if (error instanceof DOMException)
    return "La solicitud tardó demasiado. Actualiza la página antes de reintentar para evitar duplicados.";
  if (error instanceof SyntaxError)
    return "El servidor devolvió una respuesta inesperada. Actualiza la página antes de reintentar.";
  if (error instanceof TypeError)
    return "No se pudo conectar con el servidor. Verifica que la aplicación esté activa y tu conexión.";
  return error.message;
}

function settings() {
  const prefs = data.ajustes;
  form(
    "Parámetros del negocio",
    "ajustes",
    `
 <label class="wide">Interés predeterminado (%)<input name="tasa_inicial" type="number" required min="0" max="100" step="0.01" value="${(prefs.tasa_inicial ?? 0) / 100}" aria-describedby="rate-help"></label>
 <p id="rate-help">Solo se aplica a préstamos nuevos. Puedes cambiarlo en cada préstamo o poner 0 para prestar sin interés.</p>
 <label class="wide">Días de aviso de vencimiento próximo<input name="aviso_dias" type="number" required min="0" max="60" value="${prefs.aviso_dias ?? 3}" aria-describedby="alert-help"></label>
 <p id="alert-help"></p>
 <label class="wide">Distribución de pagos<select name="metodo">${Object.entries(
   methods,
 )
   .map(([k, v]) => `<option value="${k}">${v}</option>`)
   .join("")}</select></label>
 <p id="rule"></p><p>El reparto se aplica también a los préstamos y pagos anteriores. Los importes y saldos no cambian.</p>`,
  );
  const prefsCard = main.querySelector("section.prefs");
  const grid = document.createElement("div");
  grid.className = "settings-grid params-grid";
  const summary = document.createElement("aside");
  summary.className = "panel prefs-summary";
  summary.setAttribute("aria-label", "Vista previa de reglas activas");
  summary.innerHTML = `<h2>${icon("resumen")}Reglas activas</h2>
    <p class="prefs-lead">Resumen en tiempo real de cómo se calcularán los nuevos préstamos y pagos.</p>
    <dl class="prefs-dl">
      <div><dt>Moneda</dt><dd>BOB (Bolivianos)</dd></div>
      <div><dt>Interés inicial</dt><dd id="sum-rate"></dd></div>
      <div><dt>Aviso próximo</dt><dd id="sum-alert"></dd></div>
      <div><dt>Distribución</dt><dd id="sum-method"></dd></div>
    </dl>
    <div class="prefs-note">Los cambios se registran en <strong>Auditoría</strong> y se comparten automáticamente entre las cuentas con acceso.</div>`;
  prefsCard.replaceWith(grid);
  grid.append(prefsCard, summary);
  const f = grid.querySelector("form");
  f.elements.metodo.value = prefs.metodo;
  const savedAjustes = readUiState().ajustesDraft;
  const hasSavedAjustes = savedAjustes && typeof savedAjustes === "object" &&
    Object.entries(savedAjustes).some(([k, v]) => f.elements[k] && String(f.elements[k].value) !== String(v));
  if (hasSavedAjustes) {
    restoringDraft = true;
    restoreFormFields(f, savedAjustes);
    restoringDraft = false;
  }
  f.oninput = () => {
    const rate = Number(f.tasa_inicial.value);
    const alertDays = Number(f.aviso_dias.value);
    q("#alert-help").textContent = f.aviso_dias.validity.valid
      ? alertDays === 0
        ? "Solo se resaltarán las cuotas que vencen hoy."
        : `Se resaltarán las cuotas que vencen hoy o en los próximos ${alertDays} ${alertDays === 1 ? "día" : "días"}.`
      : "";
    q("#rule").textContent = {
      proporcional:
        "Cada pago se divide en la misma proporción que el capital y los intereses acordados.",
      capital:
        "Primero se recupera todo el capital. El resto se aplica a intereses.",
      interes:
        "Primero se cubren los intereses acordados. El resto se aplica al capital.",
    }[f.metodo.value];
    q("#sum-rate").textContent = Number.isFinite(rate) ? `${rate}%` : "0%";
    q("#sum-alert").textContent = Number.isFinite(alertDays)
      ? (alertDays === 0 ? "Solo hoy" : `${alertDays} ${alertDays === 1 ? "día" : "días"} antes`)
      : "—";
    q("#sum-method").textContent = methods[f.metodo.value] || f.metodo.value;
    if (!restoringDraft) {
      const vals = collectFormValues(f);
      const same =
        vals.metodo === String(prefs.metodo) &&
        String(vals.aviso_dias) === String(prefs.aviso_dias ?? 3) &&
        Number(vals.tasa_inicial) === Number((prefs.tasa_inicial ?? 0) / 100);
      saveUiState({ ajustesDraft: same ? null : vals });
    }
  };
  f.oninput();
  if (hasSavedAjustes) showToast("Borrador de parámetros restaurado", "info", 2600);
}

function myProfile() {
  const profile = document.createElement("section");
  const {correo, desde, ingreso} = data.cuenta || {};
  const name = data.nombre || "Mi cuenta";
  const initials = name.trim().split(/\s+/).slice(0,2).map(w => w[0]).join("").toUpperCase();
  const recent = (data.actividad || []).filter(x => x.puesto === data.puesto).slice(0,3);
  profile.className = "my-profile";
  profile.innerHTML = `
    <div class="profile-banner">
      <strong>${esc(initials)}</strong>
      <div><h2>${esc(name)}</h2>${esc(correo || "")}</div>
      <span>Sesión activa</span>
    </div>
    <section class="panel"><h2>${icon("perfil")}Datos personales</h2>
    <form><label>Nombre visible
    <input name="nombre" autocomplete="name" required minlength="2" maxlength="80" value="${esc(data.nombre || "")}"></label>
    <p>Así aparecerá tu nombre en el menú y en Auditoría.</p>
    <div class="profile-save"><button class="primary">Guardar nombre</button><aside role="status"></aside></div></form></section>
    <section class="panel"><h2>${icon("shield")}Seguridad y acceso</h2>
      <dl>${desde ? `<div><dt>Cuenta creada</dt><dd>${stamp(desde,false)}</dd></div>` : ""}
      ${ingreso ? `<div><dt>Último ingreso</dt><dd>${stamp(ingreso)}</dd></div>` : ""}</dl>
      <div class="actions profile-actions">
        <button type="button" class="profile-password">Cambiar contraseña</button>
        <button type="button" class="profile-email">Cambiar correo</button>
      </div>
    </section>
    <section class="panel profile-log"><div class="row"><h2>${icon("auditoria")}Mi actividad reciente</h2>${btn("auditoria","Ver auditoría")}</div>
      ${recent.length ? recent.map(x => `<div class="profile-event">
        <span>${{INSERT:"Registro",UPDATE:"Actualización",DELETE:"Baja"}[x.accion] || "Cambio"} en ${esc(activityLabel(x.tabla))}</span>
        <time>${stamp(x.momento)}</time></div>`).join("") :
        "<p>No hay cambios tuyos entre los últimos 100 registros de Auditoría.</p>"}
    </section>`;
  main.append(profile);
  const nameField = profile.querySelector("form").elements.nombre;
  const savedProfileDraft = readUiState().profileDraft;
  if (typeof savedProfileDraft === "string" && savedProfileDraft !== (data.nombre || "")) {
    nameField.value = savedProfileDraft;
    showToast("Borrador restaurado", "info", 2400);
  }
  nameField.addEventListener("input", () => {
    const val = nameField.value;
    saveUiState({ profileDraft: val !== (data.nombre || "") ? val : null });
  });
  profile.querySelector("form").onsubmit = async e => {
    e.preventDefault();
    const form = e.target;
    const button = form.querySelector("button");
    form.querySelector("aside").classList.remove("saved");
    button.disabled = true;
    try {
      data = await postAccount("/perfil", {nombre:form.elements.nombre.value.trim()});
      saveUiState({ profileDraft: null });
      updateIdentity();
      profile.remove();
      myProfile();
      const notice = main.querySelector(".profile-save aside");
      notice.classList.add("saved");
      notice.textContent = "Nombre guardado.";
    } catch (err) { form.querySelector("aside").textContent = userMessage(err); }
    finally { button.disabled = false; }
  };
  profile.querySelector(".profile-password").onclick = changePassword;
  profile.querySelector(".profile-email").onclick = () => changeEmail();
}

function updateIdentity() {
  const name = data.nombre || "Mi cuenta";
  document.querySelectorAll(".identity b").forEach(el => el.textContent = name);
  document.querySelectorAll(".identity span").forEach(el => el.textContent = name[0].toUpperCase());
}

async function postAccount(path, fields) {
  const response = await api(path, {
    method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(fields),
  });
  const result = await response.json();
  if (!response.ok) throw Error(result.error || "No se pudo guardar. Inténtalo de nuevo.");
  return result;
}

function preventSpaces(field, container) {
  const email = field.type === "email";
  const notice = document.createElement("div");
  notice.className = "space-notice";
  notice.setAttribute("role", "status");
  container.append(notice);
  const message = email ? "El correo no admite espacios." : "La contraseña no admite espacios.";
  if (!email) {
    field.pattern = "\\S+";
    field.title = message;
  }
  function check(event, text) {
    if (!text || !/\s/.test(text)) return;
    event.preventDefault();
    if (text.length > 1 || event.type === "paste") {
      field.setCustomValidity(message);
      field.dataset.blockedPaste = "true";
    }
    notice.textContent = message;
  }
  field.addEventListener("paste", event => {
    const text = event.clipboardData?.getData("text/plain");
    check(event, email ? text?.trim() : text);
  });
  field.addEventListener("beforeinput", event => {
    const text = event.data ?? event.dataTransfer?.getData("text/plain");
    check(event, email && text?.length > 1 && text.trim() ? text.trim() : text);
  });
  function clearPasteError() {
    if (field.dataset.blockedPaste) {
      delete field.dataset.blockedPaste;
      field.setCustomValidity("");
    }
  }
  field.addEventListener("input", () => {
    clearPasteError();
    notice.textContent = /\s/.test(field.value) ? message : "";
  });
  field.addEventListener("blur", () => {
    if (!field.dataset.blockedPaste && !/\s/.test(field.value)) notice.textContent = "";
  });
  field.form.addEventListener("reset", () => { clearPasteError(); notice.textContent = ""; });
}

let emailErrorSeq = 0;
function validateEmailField(field, container, { bloquearTypo = false, verificarDominio = false, opcional = false } = {}) {
  preventSpaces(field, container);
  const existingHint = container.querySelector('small[role="alert"]');
  const hint = existingHint || document.createElement("div");
  hint.classList.add("email-error");
  if (!hint.id) hint.id = `email-error-${++emailErrorSeq}`;
  hint.setAttribute("role", "alert");
  const fix = document.createElement("button");
  fix.type = "button";
  fix.className = "email-suggestion";
  fix.hidden = true;
  const domainCache = new Map();
  let checkTimer = null;
  let checkSeq = 0;
  fix.onclick = () => {
    const sug = sugerirCorreo(field.value);
    if (sug) field.value = sug;
    validate();
    field.focus();
    field.dispatchEvent(new Event("input", { bubbles: true }));
  };
  if (existingHint) container.append(fix);
  else container.append(hint, fix);
  field.setAttribute("aria-describedby", hint.id);
  field.form.noValidate = true;
  function updateSuggestion(trimmed, show) {
    const sug = show ? sugerirCorreo(trimmed) : null;
    fix.hidden = !sug;
    if (sug) fix.textContent = `Usar ${sug}`;
  }
  function domainOf(val) {
    const idx = val.lastIndexOf("@");
    return idx > -1 ? val.slice(idx + 1).toLowerCase() : "";
  }
  function scheduleDomainCheck(val) {
    if (!verificarDominio || !data) return;
    clearTimeout(checkTimer);
    const dom = domainOf(val);
    if (!dom || !correoValido(val) || sugerirCorreo(val)) return;
    const cached = domainCache.get(dom);
    if (cached) {
      if (!cached.valido) {
        field.setAttribute("aria-invalid", "true");
        hint.textContent = cached.error;
        fix.hidden = true;
      }
      return;
    }
    const seq = ++checkSeq;
    checkTimer = setTimeout(async () => {
      try {
        const res = await api("/verificar-correo", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ correo: val }),
        });
        if (!res.ok) return;
        const result = await res.json();
        domainCache.set(dom, result);
        if (seq !== checkSeq || domainOf(field.value.trim()) !== dom) return;
        if (!result.valido) {
          field.setAttribute("aria-invalid", "true");
          hint.textContent = result.error || errorCorreo;
          updateSuggestion(field.value.trim(), Boolean(result.sugerencia));
        } else if (hint.textContent && !sugerirCorreo(field.value.trim())) {
          field.setAttribute("aria-invalid", "false");
          hint.textContent = "";
          fix.hidden = true;
        }
      } catch { /* Si no hay red, el backend validará al enviar. */ }
    }, 350);
  }
  function validate() {
    const trimmed = field.value.trim();
    if (trimmed !== field.value) field.value = trimmed;
    if (opcional && !trimmed && !field.dataset.blockedPaste) {
      clearTimeout(checkTimer);
      field.setAttribute("aria-invalid", "false");
      hint.textContent = "";
      fix.hidden = true;
      return true;
    }
    const sug = sugerirCorreo(trimmed);
    const formatOk = !field.dataset.blockedPaste && correoValido(trimmed) && !field.validity.typeMismatch;
    if (sug && (bloquearTypo || !formatOk)) {
      field.setAttribute("aria-invalid", "true");
      hint.textContent = errorCorreoDominio(sug);
      updateSuggestion(trimmed, true);
      return false;
    }
    if (formatOk && verificarDominio) {
      const cached = domainCache.get(domainOf(trimmed));
      if (cached && !cached.valido) {
        field.setAttribute("aria-invalid", "true");
        hint.textContent = cached.error || errorCorreo;
        fix.hidden = true;
        return false;
      }
    }
    const valid = formatOk;
    field.setAttribute("aria-invalid", String(!valid));
    hint.textContent = valid ? "" : errorCorreo;
    updateSuggestion(trimmed, !valid);
    return valid;
  }
  field.addEventListener("blur", () => {
    validate();
    scheduleDomainCheck(field.value.trim());
  });
  field.addEventListener("input", () => {
    const val = field.value.trim();
    if (opcional && !val && !field.dataset.blockedPaste) {
      clearTimeout(checkTimer);
      field.setAttribute("aria-invalid", "false");
      hint.textContent = "";
      fix.hidden = true;
      return;
    }
    const sug = sugerirCorreo(val);
    const domainReady = /@[^@\s]+\.[a-z]{2,}$/i.test(val);
    if (sug && (bloquearTypo || hint.textContent) && (domainReady || hint.textContent)) {
      clearTimeout(checkTimer);
      field.setAttribute("aria-invalid", "true");
      hint.textContent = errorCorreoDominio(sug);
      updateSuggestion(val, true);
    } else if (hint.textContent && correoValido(val) && !field.validity.typeMismatch && (!bloquearTypo || !sug)) {
      const cached = verificarDominio ? domainCache.get(domainOf(val)) : null;
      if (cached && !cached.valido) {
        hint.textContent = cached.error || errorCorreo;
        fix.hidden = true;
      } else {
        field.setAttribute("aria-invalid", "false");
        hint.textContent = "";
        fix.hidden = true;
      }
    }
    if (domainReady && !sug) scheduleDomainCheck(val);
    else clearTimeout(checkTimer);
  });
  return () => {
    if (validate()) return true;
    field.focus();
    return false;
  };
}

function invitationPanel() {
  const panel = document.createElement("section");
  panel.className = "settings-grid invite";
  panel.innerHTML = `<section class="panel prefs"><h2>${icon("invitaciones")}Nueva invitación</h2>
    <p>Escribe el correo que usará para entrar. Comparte la contraseña temporal en privado. Al crear su propia contraseña podrá consultar y modificar toda la cartera.</p>
    <div class="invite-quota" aria-live="polite">
      <div class="invite-quota-row"><strong>Cupos de invitación</strong><span id="quota-label">0 de 2 usados</span></div>
      <div class="invite-quota-track"><span id="quota-bar"></span></div>
      <small id="quota-note">Máximo 2 cuentas invitadas (3 en total con la administradora).</small>
    </div>
    <form><label class="wide">Correo de la persona invitada
    <input type="email" name="correo" autocomplete="off" autocapitalize="none" spellcheck="false" required placeholder="Correo electrónico"></label>
    <button class="primary">Generar contraseña temporal</button></form>
    <div class="invite-status" role="status" aria-live="polite"></div>
    </section>
    <section class="panel prefs">
      <div class="row heading"><h2>${icon("clientes")}Accesos a la cartera</h2><button type="button" class="link" data-action="estado">Actualizar</button></div>
      <div class="people"></div>
    </section>`;
  main.append(panel);
  const form = panel.querySelector("form");
  const status = panel.querySelector(".invite-status");
  const people = panel.querySelector(".people");
  const email = form.elements.correo;
  const statusIcons = {
    error: "M12 8v4m0 4h.01M12 2a10 10 0 1 0 0 20 10 10 0 1 0 0-20",
    success: "M22 11.1V12a10 10 0 1 1-5.9-9.1M22 4 12 14l-3-3",
    info: "M12 2a10 10 0 1 0 0 20 10 10 0 1 0 0-20M12 6v6l4 2",
  };
  function setStatus(tone, text, title = "") {
    if (!text) {
      status.innerHTML = "";
      delete status.dataset.tone;
      status.setAttribute("role", "status");
      return;
    }
    status.dataset.tone = tone;
    status.setAttribute("role", tone === "error" ? "alert" : "status");
    const svg = `<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${statusIcons[tone] || statusIcons.info}"/></svg>`;
    status.innerHTML = `${svg}<div>${title ? `<strong>${esc(title)}</strong>` : ""}<span>${esc(text)}</span></div>`;
  }
  let knownActivas = [];
  let knownPendientes = [];
  let inviteLimit = 2;
  const quotaLabel = panel.querySelector("#quota-label");
  const quotaBar = panel.querySelector("#quota-bar");
  const quotaNote = panel.querySelector("#quota-note");
  const quotaBox = panel.querySelector(".invite-quota");
  const inviteBtn = form.querySelector("button");
  const syncQuota = () => {
    const used = knownActivas.length + knownPendientes.length;
    const full = used >= inviteLimit;
    const pct = Math.min(100, Math.round((used / inviteLimit) * 100));
    quotaLabel.textContent = `${used} de ${inviteLimit} usados`;
    quotaBar.style.width = `${pct}%`;
    quotaBox.classList.toggle("is-full", full);
    email.disabled = full;
    inviteBtn.disabled = full;
    quotaNote.textContent = full
      ? `Límite alcanzado (${inviteLimit} de ${inviteLimit}). Cancela una invitación pendiente o elimina una cuenta para invitar a otra persona.`
      : `Te ${inviteLimit - used === 1 ? "queda 1 cupo disponible" : `quedan ${inviteLimit - used} cupos disponibles`} (máximo ${inviteLimit} invitadas, ${inviteLimit + 1} en total con la administradora).`;
  };
  syncQuota();
  // Solo la respuesta de generación incluye la clave. No persistirla.
  function attachCredential(row, password) {
    const box = document.createElement("div");
    box.className = "invite-key";
    const id = "temporary-" + row.querySelector("[data-version]").dataset.version;
    box.innerHTML = `<label for="${id}">Contraseña temporal · 60 minutos</label>
      <div class="key-controls"><div class="password-entry">
        <input id="${id}" type="password" readonly autocomplete="off">
      </div><button type="button" class="primary">Copiar contraseña</button></div>
      <small role="status"></small>`;
    row.firstElementChild.after(box);
    const input = box.querySelector("input");
    const copy = box.querySelector("button");
    const notice = box.querySelector("small");
    input.value = password;
    addPasswordToggle(input, "contraseña temporal");
    copy.onclick = async () => {
      try {
        await navigator.clipboard.writeText(input.value);
        notice.textContent = "Contraseña temporal copiada.";
      } catch {
        notice.textContent = "No se pudo copiar. Usa el ojo para ver y copiar la contraseña.";
      }
    };
    const timer = setTimeout(() => {
      input.value = "";
      box.textContent = "Contraseña vencida. Genera una nueva.";
    }, 60 * 60 * 1000);
    const observer = new MutationObserver(() => {
      if (box.isConnected) return;
      clearTimeout(timer);
      input.value = "";
      observer.disconnect();
    });
    observer.observe(main, { childList:true, subtree:true });
  }
  let busy = false;
  async function request(accion, correo, version, usuario) {
    if (busy) return;
    if (accion === "invitar" && version == null) {
      const normalized = String(correo || "").trim().toLowerCase();
      const ownEmail = String(data.cuenta?.correo || "").trim().toLowerCase();
      if (ownEmail && normalized === ownEmail) {
        email.setAttribute("aria-invalid", "true");
        setStatus("error", "Es el correo de tu propia cuenta. Ingresa el correo de otra persona para generar una invitación.", "Este correo ya está en uso");
        email.focus();
        return;
      }
      if (knownActivas.some(x => String(x.correo || "").trim().toLowerCase() === normalized)) {
        email.setAttribute("aria-invalid", "true");
        setStatus("error", "Ya existe una cuenta registrada con ese correo en la cartera. Ingresa un correo diferente.", "Este correo ya está en uso");
        email.focus();
        return;
      }
      if (knownPendientes.some(x => String(x.correo || "").trim().toLowerCase() === normalized)) {
        email.setAttribute("aria-invalid", "true");
        setStatus("error", "Ya hay una invitación pendiente para este correo. Usa «Nueva contraseña temporal» en Accesos a la cartera.", "Este correo ya tiene una invitación");
        email.focus();
        return;
      }
    }
    const prompts = {
      eliminar_cuenta: {
        title: "¿Eliminar cuenta definitivamente?",
        message: `La cuenta de ${correo} ya no podrá iniciar sesión. Se conservará el historial de sus operaciones. Esta acción no se puede deshacer.`,
        acceptLabel: "Eliminar cuenta",
        danger: true,
        iconKey: "shield",
      },
      bloquear: {
        title: "¿Bloquear acceso?",
        message: `${correo} perderá el acceso a la cartera. Su historial se conservará.`,
        acceptLabel: "Bloquear",
        danger: true,
        iconKey: "shield",
      },
      reactivar: {
        title: "¿Reactivar acceso?",
        message: `${correo} podrá volver a consultar y modificar la cartera.`,
        acceptLabel: "Reactivar",
        iconKey: "clientes",
      },
      invitar: {
        title: "¿Generar contraseña temporal?",
        message: `Se creará una clave de un solo uso para ${correo}. Al crear su contraseña tendrá acceso a toda la cartera.`,
        acceptLabel: "Generar clave",
        iconKey: "invitaciones",
      },
      cancelar: {
        title: "¿Cancelar invitación pendiente?",
        message: `Se eliminará el acceso pendiente de ${correo}.`,
        acceptLabel: "Cancelar invitación",
        danger: true,
        iconKey: "invitaciones",
      },
    };
    if (prompts[accion] && !await askConfirm(prompts[accion])) return;
    if (busy) return;
    busy = true;
    panel.inert = true;
    setStatus("info", accion === "invitar" ? "Generando contraseña temporal…" : "Actualizando accesos…");
    try {
      const result = await postAccount("/invitaciones", {accion, correo, version, usuario});
      knownActivas = result.activas || [];
      knownPendientes = result.pendientes || [];
      if (Number.isInteger(result.limite) && result.limite > 0) inviteLimit = result.limite;
      syncQuota();
      const previous = new Map([...people.querySelectorAll(".invite-key")].map(box =>
        [box.parentElement.querySelector("[data-version]").dataset.version, box]));
      people.innerHTML = result.pendientes.map(x => `<article>
        <div><b>${esc(x.correo)}</b><span class="badge Pagado"><i class="dot"></i>${x.enviada ? "Pendiente de activación" : "Pendiente"}</span></div>
        <div class="actions"><button data-action="invitar" data-version="${x.version}">Nueva contraseña temporal</button>
        <button data-action="cancelar" data-version="${x.version}">Cancelar</button></div></article>`).join("") +
        result.activas.map((x,i) => `<article>
          <div><b>${esc(x.nombre || x.correo)}</b>${x.nombre ? "<small>" + esc(x.correo) + "</small>" : ""}</div>
          <div class="actions account-controls">
            <span class="badge ${x.bloqueada ? "Atrasado" : "Activo"}"><i class="dot"></i>${x.bloqueada ? "Bloqueada" : "Activa"}</span>
            ${x.usuario ? `<button type="button" data-account="${i}">${x.bloqueada ? "Reactivar" : "Bloquear"}</button>
              <button type="button" class="remove-access" data-account="${i}" data-remove>Eliminar cuenta</button>` : ""}
          </div></article>`).join("");
      if (result.activas.some(x => !x.usuario)) {
        people.insertAdjacentHTML("beforeend", "<p>El bloqueo de cuentas aún no está habilitado.</p>");
      }
      result.pendientes.forEach((x, index) => {
        const row = people.children[index];
        const old = previous.get(String(x.version));
        if (accion === "invitar" && result.temporal && x.correo.toLowerCase() === correo.trim().toLowerCase()) {
          attachCredential(row, result.temporal);
        } else if (old && old.parentElement.querySelector("b").textContent === x.correo) {
          row.firstElementChild.after(old);
        }
      });
      if (!people.children.length) people.innerHTML = `<div class="compact-empty invite-empty">${icon("clientes")}<strong>Solo tú tienes acceso</strong><small>Invita a otra prestamista desde el formulario para compartir esta cartera.</small></div>`;
      people.onclick = e => {
        const control = e.target.closest("[data-account]");
        if (control) {
          const account = result.activas[control.dataset.account];
          return request(control.hasAttribute("data-remove") ? "eliminar_cuenta" : account.bloqueada ? "reactivar" : "bloquear", account.correo, undefined, account.usuario);
        }
        const action = e.target.closest("[data-version]");
        if (!action) return;
        const x = result.pendientes.find(x => x.version === Number(action.dataset.version));
        if (x) request(action.dataset.action, x.correo, x.version);
      };
      if (accion === "invitar") {
        form.reset();
        saveUiState({ inviteEmail: null });
        email.setAttribute("aria-invalid", "false");
        if (!result.temporal) throw Error("No se recibió la contraseña temporal.");
        delete result.temporal;
      }
      const done = accion === "invitar" ? ["Copia la contraseña temporal antes de salir de Invitaciones.", "Contraseña generada"] :
        accion === "cancelar" ? ["Invitación cancelada.", "Listo"] :
        accion === "eliminar_cuenta" ? ["Cuenta eliminada. Se conservó el historial de sus operaciones.", "Cuenta eliminada"] :
        accion === "bloquear" ? ["Acceso bloqueado.", "Acceso actualizado"] :
        accion === "reactivar" ? ["Acceso reactivado.", "Acceso actualizado"] : null;
      if (done) setStatus("success", done[0], done[1]);
      else setStatus("", "");
    } catch (err) {
      const msg = userMessage(err);
      const emailConflict = /correo ya está en uso|no está disponible|invitación activa|otra prestamista|quisiste decir|no existe o no puede recibir/i.test(msg);
      if (emailConflict && accion === "invitar") {
        email.setAttribute("aria-invalid", "true");
        email.focus();
      }
      setStatus("error", msg, emailConflict ? "Correo no disponible" : "No se pudo completar");
    }
    finally { busy = false; panel.inert = false; }
  }
  const validate = validateEmailField(email, email.closest("label"), { bloquearTypo: true, verificarDominio: true });
  const savedInviteEmail = readUiState().inviteEmail;
  if (typeof savedInviteEmail === "string" && savedInviteEmail) {
    email.value = savedInviteEmail;
  }
  email.addEventListener("input", () => {
    saveUiState({ inviteEmail: email.value || null });
    if (status.dataset.tone === "error") {
      setStatus("", "");
      if (!email.closest("label").querySelector(".email-error")?.textContent) {
        email.setAttribute("aria-invalid", "false");
      }
    }
  });
  form.onsubmit = e => {
    e.preventDefault();
    if (validate()) request("invitar", email.value);
  };
  panel.querySelector('[data-action="estado"]').onclick = () => request("estado");
  request("estado");
}
let addDays;
const plan = (p) =>
  p.cuotas.length === 1
    ? "Pago único"
    : p.cuotas.length +
      " cuotas " +
      ({ weekly: "semanales", fortnight: "quincenales (15 días)" }[p.plan] ||
        "mensuales");
const agreed = (p) => sum(p.cuotas, "importe");
// Redondear sobre el acumulado evita perder centavos con pagos pequeños.
function interestAt(total, capital, paid) {
  if (data?.ajustes?.metodo === "capital") return Math.max(0, paid - capital);
  if (data?.ajustes?.metodo === "interes")
    return Math.min(total - capital, paid);
  const base = BigInt(total);
  return Number((BigInt(paid) * BigInt(total - capital) + base / 2n) / base);
}
function splitPayments(p) {
  const total = agreed(p);
  let paid = 0,
    previous = 0;
  return p.pagos.map((x) => {
    paid += x.importe;
    const accumulated = interestAt(total, p.capital, paid);
    const interest = accumulated - previous;
    previous = accumulated;
    return { ...x, interest, principal: x.importe - interest };
  });
}
function totals(loans, overview = false) {
  const capital = sum(loans, "capital");
  const total = loans.reduce((n, p) => n + agreed(p), 0);
  const paid = sum(loans, "abonado");
  const earned = loans.reduce(
    (n, p) => n + interestAt(agreed(p), p.capital, p.abonado),
    0,
  );
  const recovered = paid - earned;
  const column = (
    label,
    value,
    key1,
    v1,
    key2,
    v2,
    highlight = false,
    progress = null,
  ) => `<div class="portion"><small>${label}${overview ? icon(highlight ? "pagos" : label === "Capital prestado" ? "inicio" : "clock") : ""}</small><b>${money(value)}</b>
 ${progress ? `<div class="kpi-progress" role="progressbar" aria-valuenow="${progress.paidPct}" aria-valuemin="0" aria-valuemax="100" aria-label="Progreso de cobro">
   <div class="kpi-progress-track"><span data-w="${progress.paidPct}"></span></div>
   <div class="kpi-progress-labels"><span>Cobrado ${progress.paidPct}%</span><span>Pendiente ${progress.leftPct}%</span></div>
 </div>` : ""}
 <div class="parts"><span>${key1}<strong>${money(v1)}</strong></span><span class="${highlight ? "earned" : ""}">${key2}<strong>${money(v2)}</strong></span></div></div>`;
  const paidPct = total > 0 ? Math.min(100, Math.max(0, Math.round((paid / total) * 100))) : 0;
  const progress = { paidPct, leftPct: 100 - paidPct };
  if (overview) return `<div class="summary">
    ${column("Por cobrar", total-paid,"Capital pendiente",capital-recovered,"Intereses pendientes",total-capital-earned,false,progress)}
    ${column("Cobrado",paid,"Capital recuperado",recovered,"Intereses cobrados",earned,true)}
    ${column("Capital prestado",capital,"Intereses acordados",total-capital,"Total acordado",total)}
    <div class="breakdown">${methods[data.ajustes.metodo]} · Desglose estimado. Los intereses cobrados son ingresos antes de gastos.</div>
  </div>`;
  return `<div class="balances">
 ${column("Total acordado", total, "Capital prestado", capital, "Intereses pactados", total - capital)}
 ${column("− Pagado", paid, "Capital recuperado", recovered, "Intereses cobrados", earned, true)}
 ${column("= Por pagar", total - paid, "Capital pendiente", capital - recovered, "Intereses pendientes", total - capital - earned)}
 <div class="breakdown">${methods[data?.ajustes?.metodo || "proporcional"]} · Desglose estimado. Los intereses cobrados son ingresos antes de gastos.</div>
 </div>`;
}
function paymentActions(x) {
  return `<div class="correction-actions">${btn("editar-pago","Editar",x.id)}
    ${btn("anular-pago","Anular",x.id,"void-action")}</div>`;
}
function paymentDate(x) {
  return (
    date(x.fecha) + (x.nota ? `<small class="note">${esc(x.nota)}</small>` : "")
  );
}
const waIcon = () => `<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.4 8.4 0 0 1-12.4 7.4L3 20l1.2-5.4A8.4 8.4 0 1 1 21 11.5Z"/><path d="M9.5 9.2c.2-.4.5-.5.8-.3l1 .6c.3.2.4.5.2.8l-.5.7c.5.9 1.3 1.7 2.2 2.2l.7-.5c.3-.2.6-.1.8.2l.6 1c.2.3.1.6-.3.8-1 .6-2.4.5-3.8-.5-1.3-.9-2.4-2-3.2-3.2-.8-1.1-.8-2.2-.5-2.8Z"/></svg>`;
function phoneDigits(tel) {
  const digits = String(tel || "").replace(/\D/g, "");
  return digits.length === 8 ? digits : "";
}
function whatsappUrl(tel, text) {
  const d = phoneDigits(tel);
  return d ? `https://wa.me/591${d}?text=${encodeURIComponent(text)}` : "";
}
function contactActions(c, message) {
  const wa = whatsappUrl(c?.telefono, message);
  if (!wa) return "";
  return `<div class="contact-actions">
    <a class="btn-wa" href="${wa}" target="_blank" rel="noopener noreferrer">${waIcon()}<span>WhatsApp</span></a>
  </div>`;
}
function profile(c) {
  setViewModal("ficha", c.id);
  const loans = data.prestamos.filter((p) => p.cliente === c.id);
  const payments = loans
    .flatMap(splitPayments)
    .sort((a, b) => b.fecha.localeCompare(a.fecha) || b.id - a.id);
  const active = loans.filter(p=>p.saldo);
  const settled = loans.filter(p=>!p.saldo);
  const totalDue = sum(loans, "saldo");
  const waMsg = totalDue > 0
    ? `Hola ${c.nombre}, te saludamos de Préstamos Moralba. Tienes un saldo pendiente total de ${money(totalDue)}. ¿Cómo podemos coordinar tu próximo pago?`
    : `Hola ${c.nombre}, te saludamos de Préstamos Moralba.`;
  const loanRow = p => `<article class="client-loan">
    <div class="row"><b>Préstamo · ${date(p.inicio)}</b>${badge(p)}</div>
    <small>${plan(p)}${p.saldo ? " · Vence " + date(p.cuotas.find(x=>x.saldo).fecha) : ""}</small>
    <div class="client-metrics"><span>Total acordado<b>${money(agreed(p))}</b></span>
      <span>Pagado<b>${money(p.abonado)}</b></span><span>Saldo<b>${money(p.saldo)}</b></span></div>
    <div class="actions">${btn("ver","Ver detalle",p.id)}${p.saldo ? btn("pagar","Registrar pago",p.id,"primary") : ""}</div></article>`;
  const extraRow = (label, value, isDate = false) =>
    `<div class="detail-item"><span>${esc(label)}</span><b>${value ? (isDate ? date(value) : esc(value)) : "—"}</b></div>`;
  const ciExpired = c.documento_vencimiento && data?.hoy && c.documento_vencimiento < data.hoy;
  const mapPinSvg = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>';
  const mapInfo = (v) => (parsearUbicacionMaps && v ? parsearUbicacionMaps(v) : null);
  const domMap = mapInfo(c.domicilio_ubicacion);
  const negMap = mapInfo(c.negocio_ubicacion);
  const mapRow = (label, info) =>
    `<div class="detail-item wide-item"><span>${esc(label)}</span>${info ? `<b>${esc(info.valor)}</b><a class="btn-maps" href="${esc(info.url)}" target="_blank" rel="noopener noreferrer">${mapPinSvg}<span>Abrir en Google Maps</span></a>` : "<b>—</b>"}</div>`;
  const quickMaps = [
    domMap ? `<a class="btn-maps-pill" href="${esc(domMap.url)}" target="_blank" rel="noopener noreferrer">${mapPinSvg}<span>Mapa domicilio</span></a>` : "",
    negMap ? `<a class="btn-maps-pill" href="${esc(negMap.url)}" target="_blank" rel="noopener noreferrer">${mapPinSvg}<span>Mapa negocio</span></a>` : "",
  ].filter(Boolean).join("");
  const contactHtml = contactActions(c, waMsg) + (quickMaps ? `<div class="contact-actions map-quick-actions">${quickMaps}</div>` : "");
  const extendedHtml = `<details class="client-breakdown client-extended">
    <summary>Datos del cliente (identificación, domicilio, negocio y referencias)</summary>
    <div class="client-detail-groups">
      <div class="client-detail-group">
        <h4>Identificación</h4>
        <div class="detail-grid">
          ${extraRow("Cédula de identidad", c.documento)}
          <div class="detail-item"><span>Vencimiento de la cédula</span><b>${c.documento_vencimiento ? date(c.documento_vencimiento) : "—"}${ciExpired ? ' <em class="ci-expired">Vencida</em>' : ""}</b></div>
          ${extraRow("Teléfono", c.telefono ? "+591 " + c.telefono : null)}
          ${extraRow("Correo electrónico", c.correo)}
        </div>
      </div>
      <div class="client-detail-group">
        <h4>Domicilio</h4>
        <div class="detail-grid">
          ${extraRow("Dirección del domicilio", c.domicilio_direccion)}
          ${extraRow("Detalle de la dirección", c.domicilio_detalle)}
          ${mapRow("Ubicación en Google Maps", domMap)}
        </div>
      </div>
      <div class="client-detail-group">
        <h4>Negocio y actividad económica</h4>
        <div class="detail-grid">
          ${extraRow("Dirección del negocio", c.negocio_direccion)}
          ${extraRow("Detalle de la dirección", c.negocio_detalle)}
          ${mapRow("Ubicación en Google Maps", negMap)}
          ${extraRow("Actividad económica", c.actividad_economica)}
          ${extraRow("Fecha de inicio de actividad", c.actividad_inicio, true)}
        </div>
      </div>
      <div class="client-detail-group">
        <h4>Referencias y datos adicionales</h4>
        <div class="detail-grid">
          ${extraRow("Referencia familiar", c.referencia_familiar)}
          ${extraRow("Referencia comercial", c.referencia_comercial)}
          ${extraRow("Cónyuge", c.conyuge)}
          ${extraRow("Bienes del hogar", c.bienes_hogar)}
          ${extraRow("Bienes del negocio", c.bienes_negocio)}
        </div>
      </div>
    </div>
  </details>`;
  modal(esc(c.nombre), `<div class="client-info">
    <div>CI ${esc(c.documento)}${c.documento_vencimiento ? ` · Vence ${date(c.documento_vencimiento)}` : ""} · ${c.telefono ? "+591 " + esc(c.telefono) : "Sin teléfono"}
    ${c.correo ? `<small>${esc(c.correo)}</small>` : ""}
    ${c.actividad_economica ? `<small>${esc(c.actividad_economica)}</small>` : ""}</div>${btn("editar-cliente","Editar cliente",c.id,"link")}</div>
    ${contactHtml}
    <div class="client-metrics client-balance"><span>Saldo pendiente<b>${money(sum(loans,"saldo"))}</b></span>
    <span>Total pagado<b>${money(sum(loans,"abonado"))}</b></span><span>Préstamos activos<b>${active.length}</b></span></div>
    ${extendedHtml}
    ${loans.length ? `<details class="client-breakdown"><summary>Desglose de capital e intereses</summary>${totals(loans)}</details>` : ""}
    <div class="actions">${btn("crear","+ Nuevo préstamo",c.id,"primary")}${btn("libro","Kardex del cliente",c.id)}${btn("imprimir-cliente","Imprimir / PDF",c.id)}</div>
    <h3>Préstamos activos (${active.length})</h3>
    ${active.map(loanRow).join("") || "<p>Sin préstamos activos.</p>"}
    ${settled.length ? `<details class="client-breakdown"><summary>Préstamos pagados (${settled.length})</summary>${settled.map(loanRow).join("")}</details>` : ""}
 <h3>Historial de pagos</h3>${
   payments.length
     ? table(
         "Fecha|Préstamo|Pagado|Capital|Interés|Acciones",
         payments.map((x) => [
           paymentDate(x),
           btn("ver", date(data.prestamos.find(l => l.id === x.prestamo)?.inicio || x.fecha), x.prestamo, "link"),
           money(x.importe),
           money(x.principal),
           money(x.interest), paymentActions(x),
         ]),
       )
     : "Sin pagos registrados"
 }`,
  );
}
function table(heads, body) {
  const names = heads.split("|");
  return `<div class="box"><table><thead><tr>${names.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${body.map((row) => `<tr>${row.map((v, i) => `<td data-label="${names[i]}">${v}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
}
const pages = {
  resumen: "Resumen",
  clientes: "Clientes",
  inicio: "Préstamos",
  pagos: "Pagos",
  auditoria: "Auditoría",
  invitaciones: "Invitaciones",
  ajustes: "Parámetros",
  perfil: "Mi perfil",
};
const paths = {
  resumen: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  clientes:
    "M15 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2 M8.5 3a4 4 0 1 0 0 8 4 4 0 1 0 0-8 M16 4a4 4 0 0 1 0 7 M18 15q4 1 4 6",
  inicio: "M6 3h9l4 4v14H5V3z M14 3v5h5 M9 12h6 M9 16h5",
  pagos: "M3 6h18v13H3z M3 10h18 M7 15h4",
  auditoria: "M3 11a9 9 0 1 1 2 7 M3 5v6h6 M12 7v5l4 2",
  invitaciones: "M9 3a4 4 0 1 0 0 8 4 4 0 1 0 0-8 M2 21v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2 M19 7v6 M16 10h6",
  ajustes: "M3 7h4m4 0h10 M3 17h10m4 0h4 M7 4h4v6H7z M13 14h4v6h-4z",
  shield: "M12 2l8 3v6q0 7-8 11-8-4-8-11V5z M8 11l3 3 5-5",
  perfil: "M12 3a4 4 0 1 0 0 8 4 4 0 1 0 0-8 M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1",
  salir: "M10 3H4v18h6 M9 12h12m-5-5 5 5-5 5",
  menu: "M3 6h18 M3 12h18 M3 18h18",
  buscar: "M10 3a7 7 0 1 0 0 14 7 7 0 1 0 0-14 M15 15l6 6",
  clock: "M12 2a10 10 0 1 0 0 20 10 10 0 1 0 0-20 M12 6v6l4 2",
  arrow: "M5 12h14m-5-5 5 5-5 5",
};
const icon = (k) =>
  `<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[k]}"/></svg>`;
function applyTheme(){
  setInitialTheme()
  const button=q(".theme-switch")
  if(button){
    button.outerHTML=themeButton()
  }
}
function themeButton(){
  const dark=document.documentElement.dataset.theme==="dark"
  const label=dark?"Cambiar a modo claro":"Cambiar a modo oscuro"
  const shape=dark?'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>':'<path d="M20.8 14A9 9 0 0 1 10 3.2 9 9 0 1 0 20.8 14Z"/>'
  return `<button type="button" class="theme-switch" title="${label}" aria-label="${label}"><svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${shape}</svg></button>`
}
applyTheme()
systemTheme.addEventListener("change",applyTheme)
window.addEventListener("storage",event=>{
 if(event.key===themeKey){manualTheme=event.newValue;applyTheme()}
})
let page = "resumen";
function clearSession() {
  for (const key of ["carteraSession","cartera.page","cartera.filter","cartera.ui","cartera.draft","cartera.modal"]) {
    try { sessionStorage.removeItem(key); } catch {}
  }
}
const UI_KEY = "cartera.ui";
const DRAFT_KEY = "cartera.draft";
const MODAL_KEY = "cartera.modal";
const BLOCKED_DRAFT_FIELDS = new Set(["password", "actual", "repetir", "codigo", "otp", "permiso", "token", "temporal"]);
let activeDraftMeta = null;
let restoringDraft = false;
let activeModalMeta = null;

function readStore(key) {
  try {
    const raw = sessionStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}
function writeStore(key, value) {
  try {
    if (value == null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, JSON.stringify(value));
  } catch {}
}
function isSafeDraftField(el) {
  if (!el || !el.name) return false;
  if (el.type === "password" || el.type === "file") return false;
  if (BLOCKED_DRAFT_FIELDS.has(el.name)) return false;
  if (el.type !== "checkbox" && /TMP-/i.test(String(el.value || ""))) return false;
  return true;
}
function collectFormValues(f) {
  const values = {};
  for (const el of f.elements) {
    if (!isSafeDraftField(el)) continue;
    if (el.type === "checkbox") values[el.name] = Boolean(el.checked);
    else if (el.type === "radio") { if (el.checked) values[el.name] = el.value; }
    else values[el.name] = el.value;
  }
  return values;
}
function readUiState() {
  const st = readStore(UI_KEY);
  return st && typeof st === "object" ? st : {};
}
function saveUiState(patch = null) {
  const cur = readUiState();
  const next = {
    ...cur,
    page,
    filter,
    term,
    dueGroup,
    auditFilters: { ...auditFilters },
    ...(patch || {}),
  };
  writeStore(UI_KEY, next);
  try {
    sessionStorage.setItem("cartera.page", page);
    sessionStorage.setItem("cartera.filter", filter);
  } catch {}
}
function clearDraft() {
  activeDraftMeta = null;
  writeStore(DRAFT_KEY, null);
}
function clearModalState() {
  activeModalMeta = null;
  writeStore(MODAL_KEY, null);
}
function setViewModal(action, id) {
  if (activeDraftMeta) return;
  activeModalMeta = { action, id };
  writeStore(MODAL_KEY, activeModalMeta);
}
function saveDraft(meta, f, extra = {}) {
  if (restoringDraft || !meta || !f) return;
  const payload = {
    ...meta,
    values: collectFormValues(f),
    extra,
    ts: Date.now(),
  };
  activeDraftMeta = meta;
  writeStore(DRAFT_KEY, payload);
  writeStore(MODAL_KEY, null);
}
function restoreFormFields(f, values, { skip = [] } = {}) {
  if (!f || !values || typeof values !== "object") return;
  const skipped = new Set(skip);
  for (const [name, val] of Object.entries(values)) {
    if (skipped.has(name) || BLOCKED_DRAFT_FIELDS.has(name)) continue;
    const el = f.elements[name];
    if (!el || el.type === "password" || el.type === "file") continue;
    if (el.type === "checkbox") {
      el.checked = Boolean(val);
    } else if (typeof val === "string" || typeof val === "number") {
      el.value = String(val);
      if (el.type === "date" || name === "correo" || name === "domicilio_ubicacion" || name === "negocio_ubicacion") {
        el.dispatchEvent(new Event("input", { bubbles: true }));
      }
    }
  }
}
if (dlg) {
  dlg.addEventListener("close", () => {
    clearDraft();
    clearModalState();
  });
}
function splashScreen(message = "Preparando tu espacio…", { role = "status", showProgress = true } = {}) {
  return `<div class="startup" role="${esc(role)}" aria-live="polite">
    <div class="startup-logo-wrap">
      <img class="startup-brand-logo logo-for-light" src="/logo-moralba.png" alt="Préstamos Moralba" width="560" height="350">
      <img class="startup-brand-logo logo-for-dark" src="/logo-moralba-dark.png" alt="" aria-hidden="true" width="560" height="350">
    </div>
    <p class="startup-msg">${esc(message)}</p>
    ${showProgress ? '<div class="startup-track" aria-hidden="true"></div>' : ""}
  </div>`;
}
function startupError() {
  if (!document.body.classList.contains("locked")) return;
  main.innerHTML = `<div class="startup" role="alert">
    ${icon("clock")}<h2>No se pudo abrir Préstamos Moralba</h2>
    <p>Comprueba tu conexión y vuelve a intentarlo.</p>
    <div class="actions"><button class="primary" id="retry">Reintentar</button>
    ${sessionStorage.getItem("carteraSession") ? '<button id="exit">Cerrar sesión</button>' : ""}</div></div>`;
  q("#retry").onclick = () => location.reload();
  if (q("#exit")) q("#exit").onclick = confirmLogout;
}
function canOpen(key, account = data) {
  return Object.hasOwn(pages, key) && key !== "invitaciones";
}
function shell(user, exit) {
  document.body.classList.remove("locked", "welcome");
  if (location.hash === "#acceso") history.replaceState(null, "", location.pathname);
  q("nav").innerHTML =
    q("nav strong").outerHTML +
    `<div class="links">${Object.entries(pages)
      .filter(([key]) => canOpen(key))
      .map(([key, label]) => btn(key, icon(key) + label))
      .join("")}</div>
 <footer><div class="identity"><span>${esc(user[0].toUpperCase())}</span><div><b>${esc(user)}</b><small>Cartera compartida</small></div></div>
 <button id="logout">${icon("salir")}Cerrar sesión</button></footer>`;
  q("header").insertAdjacentHTML(
    "afterend",
    `<div id="shade" hidden></div><div class="toolbar"><button id="menu" aria-label="Menú" aria-expanded="false">${icon("menu")}</button><strong class="mobile-brand"><img class="brand-logo logo-for-light" src="/logo-moralba.png" alt="Préstamos Moralba" width="560" height="350"><img class="brand-logo logo-for-dark" src="/logo-moralba-dark.png" alt="" aria-hidden="true" width="560" height="350"></strong><small id="fecha"></small><span id="net-status" class="net-badge" role="status" hidden>Sin conexión</span>
 <button id="finder" aria-label="Buscar cliente">${icon("buscar")}<span>Buscar cliente</span><kbd>Ctrl K</kbd></button>
 ${themeButton()}</div>`,
  );
  const netBadge = q("#net-status");
  const syncNet = () => {
    const offline = !navigator.onLine;
    netBadge.hidden = !offline;
    if (offline) showToast("Sin conexión a internet. Los cambios no se guardarán.", "warn", 5000);
  };
  window.addEventListener("online", syncNet);
  window.addEventListener("offline", syncNet);
  netBadge.hidden = navigator.onLine;
  const moreSheet = document.createElement("dialog");
  moreSheet.className = "more-sheet";
  moreSheet.setAttribute("aria-label", "Más opciones");
  const secondaryKeys = ["auditoria", "ajustes", "perfil"];
  const renderMore = () => {
    const name = data?.nombre || user;
    moreSheet.innerHTML = `<div class="row"><h2>Más opciones</h2>${btn("cerrar-mas", "Cerrar ×")}</div>
      <div class="identity more-identity"><span>${esc(name[0].toUpperCase())}</span><div><b>${esc(name)}</b><small>Cartera compartida</small></div></div>
      <div class="more-links">${secondaryKeys.filter(k => canOpen(k)).map(k =>
        `<button type="button" data-a="${k}" class="${page === k ? "on" : ""}" aria-current="${page === k ? "page" : "false"}">${icon(k)}<span>${pages[k]}</span></button>`
      ).join("")}</div>
      <button type="button" class="more-logout">${icon("salir")}Cerrar sesión</button>`;
    moreSheet.querySelector('[data-a="cerrar-mas"]').onclick = () => moreSheet.close();
    moreSheet.querySelectorAll(".more-links button").forEach(b => {
      b.onclick = () => {
        moreSheet.close();
        navigate(b.dataset.a);
      };
    });
    moreSheet.querySelector(".more-logout").onclick = () => {
      moreSheet.close();
      exit();
    };
  };
  moreSheet.onclick = (e) => {
    if (e.target === moreSheet) moreSheet.close();
  };
  document.body.append(moreSheet);
  const bottomNav = document.createElement("div");
  bottomNav.className = "bottom-nav";
  bottomNav.setAttribute("role", "navigation");
  bottomNav.setAttribute("aria-label", "Navegación principal");
  const primaryTabs = [["resumen", "Resumen"], ["clientes", "Clientes"], ["inicio", "Préstamos"], ["pagos", "Pagos"]];
  bottomNav.innerHTML = primaryTabs.map(([k, label]) =>
    `<button type="button" data-a="${k}">${icon(k)}<span>${label}</span></button>`
  ).join("") + `<button type="button" id="more-tab" aria-haspopup="dialog">${icon("menu")}<span>Más</span></button>`;
  document.body.append(bottomNav);
  q("#more-tab").onclick = () => {
    renderMore();
    if (!moreSheet.open) moreSheet.showModal();
  };
  q("#logout").onclick = exit;
  q("#menu").onclick = () => drawer(true);
  window.matchMedia("(max-width:1050px)").onchange = () => drawer(false);
  window.matchMedia("(min-width:761px)").onchange = (e) => {
    if (e.matches && moreSheet.open) moreSheet.close();
  };
  drawer(false);
  q("#shade").onclick = () => drawer(false);
  q("#finder").onclick = () => {
    navigate("clientes");
    q("[type=search]").focus();
  };
  document.onkeydown = (e) => {
    if (q(".logout-confirm[open]") || moreSheet.open) return;
    if (e.key === "Escape") drawer(false);
    if (!dlg.open && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      q("#finder").click();
    }
  };
}
function drawer(open) {
  const isPhone = matchMedia("(max-width:760px)").matches;
  if (isPhone) open = false;
  const wasOpen = document.body.classList.contains("open");
  document.body.classList.toggle("open", open);
  q("#shade").hidden = !open;
  q("#menu").setAttribute("aria-expanded", String(open));
  const mobile = matchMedia("(max-width:1050px)").matches;
  q("header").inert = mobile && !open;
  main.inert = open;
  q(".toolbar").inert = open;
  if (open) q("nav .on")?.focus();
  else if (mobile && !isPhone && wasOpen) q("#menu").focus({preventScroll:true});
}
function navigate(key) {
  drawer(false);
  page = key;
  dueGroup = "";
  filter = "Todos";
  term = "";
  saveUiState();
  render();
  window.scrollTo(0, 0);
}
function blank(title, body, action = "") {
  return `<div class="empty">${icon(page)}<h2>${title}</h2><p>${body}</p>${action}</div>`;
}
function payments() {
  return data.prestamos
    .flatMap((p) =>
      splitPayments(p).map((x) => ({ ...x, c: client(p.cliente) })),
    )
    .sort((a, b) => b.fecha.localeCompare(a.fecha) || b.id - a.id);
}
const person = (c) => btn("ficha", esc(c.nombre), c.id, "link");
function monthlyCollections(receipts) {
  const [year,month] = data.hoy.split("-").map(Number);
  const buckets = new Map();
  for (let i=5; i>=0; i--) {
    const key = new Date(Date.UTC(year,month-1-i,1)).toISOString().slice(0,7);
    buckets.set(key,0);
  }
  for (const x of receipts) {
    const key = x.fecha.slice(0,7);
    if (buckets.has(key)) buckets.set(key,buckets.get(key)+x.importe);
  }
  const peak = Math.max(1,...buckets.values());
  const total = [...buckets.values()].reduce((n,x)=>n+x,0);
  const currentKey = data.hoy.slice(0,7);
  const labels = ["Ene","Feb","Mar","Abr","May","Jun","Jul","Ago","Sep","Oct","Nov","Dic"];
  return `<section class="panel collection-chart">
    <div class="heading row"><div><h2>Cobros por mes</h2><small>Últimos 6 meses</small></div><b>${money(total)}</b></div>
    <div class="vchart" role="img" aria-label="Gráfico de cobros mensuales por los últimos 6 meses. Total ${esc(money(total))}.">
      ${[...buckets].map(([key,amount])=>{
        const mLabel = labels[Number(key.slice(5))-1];
        const isCurrent = key === currentKey;
        const pct = amount > 0 ? Math.max(8, Math.round((100 * amount) / peak)) : 3;
        return `<button type="button" class="vbar-col${isCurrent ? " current" : ""}${amount === 0 ? " empty-bar" : ""}" data-month="${key}" aria-label="${mLabel} ${key.slice(0,4)}: ${esc(money(amount))}">
          <span class="vbar-tip">${esc(money(amount))}</span>
          <span class="vbar-track"><span class="vbar-fill" data-h="${pct}"></span></span>
          <time datetime="${key}">${mLabel}</time>
        </button>`;
      }).join("")}
    </div>
    ${total ? "" : "<p>Sin pagos registrados en este período.</p>"}</section>`;
}

function isUpcomingDue(x) {
  if (!x.saldo || !data?.hoy) return false;
  const aviso = Number(data?.ajustes?.aviso_dias ?? 3);
  if (!Number.isFinite(aviso) || aviso < 0) return false;
  if (x.fecha < data.hoy) return false;
  return x.fecha <= addDays(data.hoy, aviso);
}
function installmentState(x) {
  if (!x.saldo) return "Pagada";
  if ((x.limite ?? x.fecha)<data.hoy) return "Atrasada";
  if (x.fecha<data.hoy) return "En tolerancia";
  if (x.fecha===data.hoy) return "Vence hoy";
  if (isUpcomingDue(x)) return "Por vencer";
  return x.saldo<x.importe ? "Parcial" : "Pendiente";
}
function installmentBadge(x) {
  const state = installmentState(x);
  const color = !x.saldo ? "Pagado" : state==="Atrasada" ? "Atrasado" : (state==="Vence hoy" || state==="Por vencer") ? "Pronto" : "Activo";
  return `<span class="badge ${color}">${state}</span>`;
}

let dueGroup = "";
function duePanel() {
  const groups = {Próximas:[],Atrasadas:[],Pagadas:[]};
  for (const p of data.prestamos) p.cuotas.forEach((x,i)=>{
    const group = !x.saldo ? "Pagadas" : installmentState(x)==="Atrasada" ? "Atrasadas" : "Próximas";
    groups[group].push({p,x,i});
  });
  if (!dueGroup) dueGroup = groups.Atrasadas.length ? "Atrasadas" : "Próximas";
  const items = groups[dueGroup].sort((a,b)=>a.x.fecha.localeCompare(b.x.fecha));
  if (dueGroup==="Pagadas") items.reverse();
  const empty = {Próximas:"No hay cuotas próximas ni en tolerancia.",Atrasadas:"No hay cuotas atrasadas.",Pagadas:"Todavía no hay cuotas pagadas."};
  return `<div class="heading row"><h2>Vencimientos</h2>${btn("inicio","Ver préstamos "+icon("arrow"),"","link")}</div>
    <div class="due-tabs" role="group" aria-label="Estado de las cuotas">${Object.entries(groups).map(([name,rows])=>
      `<button type="button" aria-pressed="${name===dueGroup}" data-due="${name}">${name} <span>${rows.length}</span></button>`).join("")}</div>
    <div class="due-list" aria-live="polite">${items.map(({p,x,i})=>{
      const c = client(p.cliente);
      const dueWord = !x.saldo ? "Vencimiento" : x.fecha < data.hoy ? "Venció" : "Vence";
      const dueText = x.fecha === data.hoy ? "hoy" : date(x.fecha);
      const msg = `Hola ${c.nombre}, te recordamos la cuota ${i + 1} de tu préstamo del ${date(p.inicio)} por ${money(x.saldo || x.importe)} (${dueWord.toLowerCase()} ${dueText}). — Préstamos Moralba`;
      const wa = x.saldo ? whatsappUrl(c.telefono, msg) : "";
      const soon = isUpcomingDue(x);
      return `<div class="due-row${soon ? " is-soon" : ""}">
        <button class="movement" data-a="ver" data-id="${p.id}">
          <span>${esc(c.nombre)}<small>Cuota ${i+1} · ${dueWord} ${dueText}</small></span>
          <span><b>${money(x.saldo||x.importe)}</b>${installmentBadge(x)}</span>
        </button>
        ${wa ? `<a class="due-wa" href="${wa}" target="_blank" rel="noopener noreferrer" title="Recordatorio por WhatsApp" aria-label="Recordatorio por WhatsApp para ${esc(c.nombre)}">${waIcon()}</a>` : ""}
      </div>`;
    }).join("") || `<div class="compact-empty">${icon("clock")}${empty[dueGroup]}</div>`}</div>`;
}

function dashboard() {
  const ps = data.prestamos;
  const panel = (label, key, body) =>
    `<section class="panel"><div class="row heading"><h2>${label}</h2>${btn(key, "Ver todos" + " " + icon("arrow"), "", "link")}</div>${body}</section>`;
  const recent = ps.length
    ? table(
        "Cliente|Entrega|Capital|Saldo|Estado|",
        ps
          .slice(0, 5)
          .map((p) => [
            person(client(p.cliente)),
            date(p.inicio),
            money(p.capital),
            money(p.saldo),
            badge(p),
            btn("ver", "Detalle", p.id),
          ]),
      )
    : blank(
        "Aún no hay préstamos",
        "Empieza con un cliente y registra lo acordado.",
        data.clientes.length
          ? btn("crear", "Crear préstamo")
          : btn("nuevo", "Registrar cliente"),
      );
  const receipts = payments();
  const latest = receipts.slice(0,5).map(x=>`<button class="movement" data-a="ver" data-id="${x.prestamo}"><span class="avatar">${icon("pagos")}</span><span>${esc(x.c.nombre)}<small>${date(x.fecha)}</small></span><b>${money(x.importe)}</b></button>`).join("");
  return totals(ps,true) +
    `<div class="mobile-quick-actions" aria-label="Acciones rápidas">
      ${btn("elegir", icon("pagos") + "<span>Cobrar</span>", "", "quick-primary")}
      ${btn("crear", icon("inicio") + "<span>Préstamo</span>")}
      ${btn("nuevo", icon("clientes") + "<span>Cliente</span>")}
    </div>` +
    `<div class="duo overview-panels">
    <section class="panel deadlines">${duePanel()}</section>${monthlyCollections(receipts)}
  </div><div class="overview-history">${panel("Préstamos recientes","inicio",recent)}
    ${panel("Últimos pagos","pagos",latest || '<div class="compact-empty">Aquí verás los últimos abonos registrados.</div>')}</div>`;
}
function activityLabel(table) {
  const label = table.replace("cartera_", "");
  return label === "ajustes" ? "parámetros" : label.replaceAll("_", " ");
}

function changeSummary(info) {
  if (!info) return "";
  const labels = {
    nombre:"Nombre", documento:"CI", documento_vencimiento:"Vencimiento CI",
    telefono:"Teléfono", correo:"Correo",
    domicilio_direccion:"Dirección domicilio", domicilio_detalle:"Detalle domicilio", domicilio_ubicacion:"Ubicación domicilio",
    negocio_direccion:"Dirección negocio", negocio_detalle:"Detalle negocio", negocio_ubicacion:"Ubicación negocio",
    actividad_economica:"Actividad económica", actividad_inicio:"Inicio actividad",
    referencia_familiar:"Referencia familiar", referencia_comercial:"Referencia comercial",
    conyuge:"Cónyuge", bienes_hogar:"Bienes del hogar", bienes_negocio:"Bienes del negocio",
    capital:"Capital", tasa:"Interés", tipo_interes:"Tipo de interés", plazo_meses:"Plazo (meses)", numero:"Cuotas", plan:"Forma de pago",
    inicio:"Entrega", primera:"Primer vencimiento", total:"Total", fecha:"Fecha", nota:"Nota", importe:"Importe", aviso_dias:"Días de aviso próximo",
  };
  function value(key, v) {
    if (v == null || v === "") return "—";
    if (["capital","total","importe"].includes(key)) return money(v);
    if (["fecha","inicio","primera","documento_vencimiento","actividad_inicio"].includes(key)) return date(v);
    if (key === "tasa") return v/100 + "%";
    if (key === "tipo_interes") return etiquetaTipoInteres ? etiquetaTipoInteres(v) : v;
    if (key === "plazo_meses") return formatPlazoMeses ? formatPlazoMeses(v) : v + " meses";
    if (key === "plan") return {single:"Pago único",weekly:"Semanal",fortnight:"Quincenal",monthly:"Mensual"}[v];
    return esc(v);
  }
  return (info.importe_anulado ? `<small class="note">Importe anulado: ${money(info.importe_anulado)}</small>` : "") +
    `<small class="note">Motivo: ${esc(info.motivo)}</small>` +
    Object.entries(info.cambios || {}).map(([key,[old,next]]) =>
      `<small class="note">${esc(labels[key] || key)}: ${value(key,old)} → ${value(key,next)}</small>`).join("");
}
const auditFilters = {cliente:"", prestamo:"", accion:"", tipo:""};
function audit() {
  const loans = new Map(data.prestamos.map(p=>[String(p.id),p]));
  const receipts = new Map();
  for (const p of loans.values()) for (const x of p.pagos) receipts.set(String(x.id),p);
  const types = {cartera_clientes:"Cliente",cartera_prestamos:"Préstamo",cartera_pagos:"Pago",
    cartera_ajustes:"Parámetros",cartera_invitaciones:"Invitación",accesos:"Acceso"};
  const rows = (data.actividad || []).map(x=>{
    const id = String(x.registro || "");
    const loanId = x.tabla==="cartera_prestamos" ? id :
      x.tabla==="cartera_pagos" ? String(receipts.get(id)?.id ?? "") : "";
    const clientId = x.tabla==="cartera_clientes" ? id : String(loans.get(loanId)?.cliente ?? "");
    const action = x.correccion ? (x.correccion.anulado ? "Anulación" : "Edición") :
      ({INSERT:"Registro",UPDATE:"Actualización",DELETE:"Baja"}[x.accion] || "Cambio");
    return {x,cliente:clientId,prestamo:loanId,accion:action,tipo:types[x.tabla] || activityLabel(x.tabla)};
  });
  const clientsById = new Map(data.clientes.map(c=>[String(c.id),c]));
  const filters = Object.entries({cliente:"Cliente",prestamo:"Préstamo",tipo:"Movimiento",accion:"Acción"}).map(([key,label])=>{
    const values = [...new Set(rows.map(r=>r[key]).filter(Boolean))];
    if (!values.includes(auditFilters[key])) auditFilters[key]="";
    const options = values.map(v=>{
      const c = clientsById.get(v);
      const text = key==="cliente" && c ? c.nombre+" · "+c.documento : key==="prestamo" ? "Préstamo del " + date(loans.get(v)?.inicio || "") : v;
      return `<option value="${esc(v)}" ${auditFilters[key]===v?"selected":""}>${esc(text)}</option>`;
    });
    return `<label>${label}<select name="${key}" ${values.length?"":"disabled"}><option value="">${key==="accion"?"Todas":"Todos"}</option>${options.join("")}</select></label>`;
  });
  const filtered = rows.filter(r=>Object.entries(auditFilters).every(([k,v])=>!v || r[k]===v));
  const feed = filtered.map(({x,cliente,prestamo,accion,tipo})=>{
    const c = clientsById.get(cliente);
    const who = x.usuario || (x.puesto ? "Prestamista "+x.puesto : "Administración");
    const related = [tipo, x.tabla==="cartera_pagos" && prestamo ? "Préstamo del " + date(loans.get(prestamo)?.inicio || "") : "", c?.nombre].filter(Boolean);
    return `<li><span class="avatar">${icon(({Cliente:"clientes",Pago:"pagos",Préstamo:"inicio",Acceso:"perfil"})[tipo] || "auditoria")}</span>
      <div><b>${esc(related.join(" · "))}</b><small>${esc(who)} · ${stamp(x.momento,true,true)}</small>
      ${changeSummary(x.correccion)}</div><span class="badge ${accion==="Anulación" || accion==="Baja" ? "Atrasado":"Activo"}">${accion}</span></li>`;
  }).join("");
  return `<section class="panel audit-panel"><div class="heading row"><div><h2>Actividad reciente</h2>
    <small>Últimos 100 cambios</small></div>
    ${rows.length ? btn("reset-audit","Limpiar filtros","","link"):""}</div>
    ${rows.length ? `<div class="audit-filters">${filters.join("")}</div>` : ""}
    ${feed ? `<ol class="activity-feed">${feed}</ol>` : rows.length ? blank("Sin coincidencias","Prueba con otros filtros.") :
      blank("Sin actividad registrada","Los cambios de la cartera aparecerán aquí.")}</section>`;
}
function render() {
  saveUiState();
  document.title = pages[page] + " · Préstamos Moralba";
  if (q(".identity")) updateIdentity();
  clients = page === "clientes";
  const ps = data.prestamos;
  const today = date(data.hoy);
  document.querySelectorAll(".links button").forEach((b) => {
    b.classList.toggle("on", b.dataset.a === page);
    b.setAttribute("aria-current", b.dataset.a === page ? "page" : "false");
  });
  document.querySelectorAll(".bottom-nav button[data-a]").forEach((b) => {
    const active = b.dataset.a === page;
    b.classList.toggle("on", active);
    b.setAttribute("aria-current", active ? "page" : "false");
  });
  const moreTab = q("#more-tab");
  if (moreTab) {
    const inMore = ["auditoria", "ajustes", "perfil"].includes(page);
    moreTab.classList.toggle("on", inMore);
    moreTab.setAttribute("aria-current", inMore ? "page" : "false");
  }
  const actions = {
    resumen:
      btn("nuevo",icon("clientes")+" Agregar cliente") +
      btn("elegir",icon("pagos")+" Registrar pago") +
      btn("crear","+ Nuevo préstamo","","primary"),
    inicio: (ps.length ? btn("exportar-csv", "Exportar Excel") : "") + btn("crear", "+ Nuevo préstamo", "", "primary"),
    clientes: (data.clientes.length ? btn("exportar-csv", "Exportar Excel") : "") + btn("nuevo", "+ Nuevo cliente", "", "primary"),
    pagos: (payments().length ? btn("exportar-csv", "Exportar Excel") : "") + (ps.some((p) => p.saldo)
      ? btn("elegir", "+ Registrar pago", "", "primary")
      : ""),
  };
  const subtitles = {
    resumen: today,
    clientes: "Consulta los datos y el historial de cada cliente.",
    inicio: "Revisa los saldos, los vencimientos y el estado de cada préstamo.",
    pagos: "Consulta los abonos y su distribución entre capital e intereses.",
    auditoria: "Consulta quién realizó cada cambio y cuándo.",
    invitaciones: "Invita a otras personas y revisa quién tiene acceso a la cartera.",
    ajustes: "Configura las condiciones de pago.",
    perfil: "Administra tus datos y la seguridad de tu cuenta."
  };
  main.dataset.view = page;
  main.innerHTML = `<div class="row title"><div class="page-id"><span>${icon(page)}</span><div><h1>${pages[page]}</h1><p>${subtitles[page]}</p></div></div><div class="actions">${actions[page] || ""}</div></div>`;
  if (page === "resumen") {
    main.insertAdjacentHTML("beforeend", dashboard());
    const chart = q(".vchart");
    if (chart) {
      chart.onclick = e => {
        const col = e.target.closest(".vbar-col");
        if (!col) return;
        const wasActive = col.classList.contains("active");
        chart.querySelectorAll(".vbar-col.active").forEach(el => el.classList.remove("active"));
        if (!wasActive) col.classList.add("active");
      };
    }
    main.querySelectorAll("[data-w]").forEach(el => { el.style.width = el.dataset.w + "%"; });
    main.querySelectorAll("[data-h]").forEach(el => { el.style.height = el.dataset.h + "%"; });
    const deadlines = q(".deadlines");
    deadlines.onclick = event => {
      const tab = event.target.closest("[data-due]");
      if (!tab) return;
      dueGroup = tab.dataset.due;
      saveUiState();
      deadlines.innerHTML = duePanel();
      deadlines.querySelector('[aria-pressed=true]').focus({preventScroll:true});
    };
    return;
  }
  if (page === "invitaciones") return invitationPanel();
  if (page === "perfil") return myProfile();
  if (page === "ajustes") {
    settings();
    return;
  }
  if (page === "auditoria") {
    main.insertAdjacentHTML("beforeend", audit());
    main.querySelectorAll(".audit-filters select").forEach(select=>{
      select.onchange = () => {
        auditFilters[select.name] = select.value;
        saveUiState();
        render();
        main.querySelector(`.audit-filters [name="${select.name}"]`).focus({preventScroll:true});
      };
    });
    return;
  }
  main.insertAdjacentHTML(
    "beforeend",
    `<section class="panel"><div class="tools">${clients ? `<h2>Directorio (${data.clientes.length})</h2>` : page === "pagos" ? `<h2>Historial de pagos (${payments().length})</h2>` : ["Todos", "Al día", "Atrasado", "Pagado"].map((s) => btn("filtrar", s + " · " + ps.filter((p) => matches(p, s)).length, s, s === filter ? "on" : "")).join("")}<div class="search-wrap">${icon("buscar")}<input type="search" aria-label="Buscar cliente" placeholder="Nombre, CI o teléfono" value="${esc(term)}"></div></div><section id="list"></section></section>`,
  );
  document.querySelectorAll(".tools [data-a=filtrar]").forEach(b => b.setAttribute("aria-pressed",String(b.dataset.id === filter)));
  q("[type=search]").oninput = (e) => {
    term = e.target.value;
    saveUiState();
    list();
  };
  list();
}
function list() {

  const needle = searchKey(term);
  const match = (c) =>
    [c.nombre, c.documento, c.telefono].some((v) =>
      searchKey(v || "").includes(needle),
    );
  const ps = data.prestamos;
  if (page === "pagos") {
    const all = payments(),
      rows = all
        .filter((x) => match(x.c))
        .map((x) => [
          person(x.c),
          paymentDate(x),
          btn("ver", date(data.prestamos.find(l => l.id === x.prestamo)?.inicio || x.fecha), x.prestamo, "link"),
          money(x.principal),
          money(x.interest),
          money(x.importe), paymentActions(x),
        ]);
    q("#list").innerHTML = rows.length
      ? table("Cliente|Fecha|Préstamo|Capital|Interés|Total pagado|Acciones", rows)
      : all.length
        ? blank("Sin resultados", "Prueba con otro nombre o teléfono.")
        : blank(
            "Sin pagos registrados",
            "Los pagos aparecerán aquí al registrarlos.",
            !ps.length ? btn("crear", "Nuevo préstamo") : "",
          );
    return;
  }
  const rows = clients
    ? data.clientes.filter(match).map((c) => {
        const loans = ps.filter((p) => p.cliente === c.id);
        return [
          person(c) + (loans.length ? `<span class="client-status">${badge(loans.find(p=>p.vencido) || loans.find(p=>p.saldo) || loans[0])}</span>` : ""),
          esc(c.documento),
          c.telefono ? "+591 " + esc(c.telefono) : "—",
          loans.length,
          money(sum(loans, "abonado")),
          money(sum(loans, "saldo")),
          btn("ficha", "Ver ficha", c.id),
          btn("crear", "Nuevo préstamo", c.id),
        ];
      })
    : ps
        .filter((p) => matches(p, filter) && match(client(p.cliente)))
        .map((p) => {
          const c = client(p.cliente);
          return [
            btn("ficha", esc(c.nombre), c.id, "link") +
              `<small>${date(p.inicio)}</small>`,
            `${money(agreed(p))}<small>Capital ${money(p.capital)}</small>`,
            money(p.abonado),
            money(p.saldo),
            p.saldo ? date(p.cuotas.find(x=>x.saldo).fecha) : "Saldado",
            badge(p),
            btn("ver", "Ver detalle", p.id),
          ];
        });
  const empty = !(clients ? data.clientes : ps).length;
  q("#list").innerHTML = rows.length
    ? table(
        clients
          ? "Nombre|Cédula de identidad|Teléfono|Préstamos|Pagado|Por pagar||"
          : "Cliente|Total acordado|Pagado|Por pagar|Vencimiento|Estado|",
        rows,
      )
    : blank(
        empty ? (clients ? "Aún no hay clientes" : "Aún no hay préstamos") : "Sin resultados",
        empty ? (data.clientes.length ? "Crea un préstamo para consultar aquí sus cuotas y pagos." : "Registra tu primer cliente para empezar.") : "Prueba con otra búsqueda o filtro.",
        empty ? (data.clientes.length ? btn("crear", "Crear préstamo", "", "primary") : btn("nuevo", "Registrar cliente", "", "primary")) : "",
      );
}
const searchKey = (v) =>
    v
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[\s()+-]/g, "");
function setupClientSearch(form, id) {
  const field = form.querySelector('[role="combobox"]');
  const list = form.querySelector("#client-options");
  const selected = form.elements.cliente;
  let matches = [], index = -1;
  function close() {
    list.hidden = true;
    field.setAttribute("aria-expanded", "false");
    field.removeAttribute("aria-activedescendant");
    index = -1;
  }
  function choose(client) {
    selected.value = client.id;
    field.value = client.nombre + " · " + client.documento;
    field.setCustomValidity("");
    close();
    form._draft?.markDirty();
  }
  function open() {
    const query = selected.value ? "" : searchKey(field.value);
    matches = data.clientes.filter(c => [c.nombre,c.documento,c.telefono].some(v =>
      searchKey(String(v || "")).includes(query)));
    index = -1;
    field.removeAttribute("aria-activedescendant");
    list.innerHTML = matches.map((c,i) =>
      `<div role="option" id="client-option-${i}" data-index="${i}"><b>${esc(c.nombre)}</b> · ${esc(c.documento)}</div>`
    ).join("") || '<div role="status">Sin coincidencias. Revisa el nombre o la cédula.</div>';
    list.hidden = false;
    list.scrollTop = 0;
    field.setAttribute("aria-expanded", "true");
  }
  field.onfocus = field.onclick = () => {
    if (selected.value) field.select();
    if (list.hidden) open();
  };
  field.oninput = () => {
    selected.value = "";
    field.setCustomValidity("Selecciona un cliente de la lista.");
    open();
  };
  field.onblur = close;
  list.onmousedown = e => e.preventDefault();
  list.onclick = e => {
    const option = e.target.closest("[data-index]");
    if (option) choose(matches[option.dataset.index]);
  };
  field.onkeydown = e => {
    if (e.key === "Escape" && !list.hidden) {
      e.preventDefault();
      close();
    } else if (e.key === "Enter" && !list.hidden) {
      e.preventDefault();
      if (index >= 0 || matches.length === 1) choose(matches[Math.max(index,0)]);
    } else if (["ArrowDown","ArrowUp"].includes(e.key)) {
      e.preventDefault();
      if (list.hidden) open();
      if (!matches.length) return;
      list.children[index]?.removeAttribute("aria-selected");
      index = e.key === "ArrowDown" ? (index+1)%matches.length : (index <= 0 ? matches.length : index)-1;
      const option = list.children[index];
      option.setAttribute("aria-selected","true");
      field.setAttribute("aria-activedescendant",option.id);
      option.scrollIntoView({block:"nearest"});
    }
  };
  const initial = data.clientes.find(c => c.id === id);
  if (initial) choose(initial);
}

function modal(title, html) {
  dlg.innerHTML =
    `<div class="row"><h2>${title}</h2>${btn("cerrar", "Cerrar ×")}</div>` +
    html;
  if (!dlg.open) dlg.showModal();
  dlg.scrollTop = 0;
}
// Ambas fuentes entregan los recibos por fecha e id, igual que el desglose.
function movements(p) {
  let balance = agreed(p);
  const opening = {
    fecha: p.inicio, id: 0, prestamo: p.id, importe: p.capital,
    principal: p.capital, interest: balance - p.capital, balance,
  };
  return [opening, ...splitPayments(p).map(x => {
    balance -= x.importe;
    return { ...x, prestamo: p.id, balance };
  })];
}

function kardex(c, loan) {
  setViewModal(loan ? "kardex" : "libro", loan ? loan.id : c.id);
  const loans = loan ? [loan] : data.prestamos.filter(p => p.cliente === c.id);
  const rows = loans.flatMap(movements).sort((a,b) =>
    a.fecha.localeCompare(b.fecha) || a.id - b.id || a.prestamo - b.prestamo);
  modal(loan ? `Kardex · ${date(loan.inicio)}` : "Kardex del cliente",
    `<section class="kardex">
      <div class="row"><h3>${esc(c.nombre)}</h3>
      <div class="actions">${rows.length ? '<button type="button" data-kardex="csv">Exportar Excel</button><button type="button" data-kardex="print">Imprimir / PDF</button>' : ""}
      ${loan ? btn("ver", "Volver al préstamo", loan.id) : btn("ficha", "Volver a la ficha", c.id)}</div></div>
      ${loans.length > 1 ? `<label>Filtrar por préstamo<select>
        <option value="">Todos los préstamos</option>
        ${loans.map(p => `<option value="${p.id}">${date(p.inicio)} · ${money(p.capital)}</option>`).join("")}
      </select></label>` : ""}
      ${rows.length ? `<p>${methods[data.ajustes?.metodo || "proporcional"]} · El saldo de cada préstamo comienza con el capital entregado más el interés pactado. En los abonos se muestra el interés cobrado.</p>` : ""}
      <div class="kardex-rows"></div>
    </section>`);
  const filter = dlg.querySelector(".kardex select");
  const currentScope = () => {
    const id = Number(filter?.value);
    return {
      id,
      selected: loans.filter(p => !id || p.id === id),
      visible: rows.filter(x => !id || x.prestamo === id),
    };
  };
  const csvBtn = dlg.querySelector('[data-kardex="csv"]');
  const printBtn = dlg.querySelector('[data-kardex="print"]');
  if (csvBtn) csvBtn.onclick = () => {
    const { id, visible } = currentScope();
    const safeName = c.nombre.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || c.id;
    const tag = id ? `prestamo-${id}` : loan ? `prestamo-${loan.id}` : safeName;
    downloadXlsx(`kardex-${tag}-${data.hoy || "export"}.xlsx`,
      id ? `Kardex · ${date(data.prestamos.find(l => l.id === id)?.inicio || "")}` : loan ? `Kardex · ${date(loan.inicio)}` : "Kardex",
      ["Fecha", "Préstamo", "Movimiento", "Nota", "Monto (BOB)", "Capital (BOB)", "Interés (BOB)", "Saldo del préstamo (BOB)"],
      visible.map(x => [
        date(x.fecha),
        "#" + x.prestamo,
        x.id ? (x.balance ? "Abono" : "Pago final") : "Desembolso",
        x.nota || (x.id ? "" : `Interés pactado · ${resumenInteres(data.prestamos.find(l => l.id === x.prestamo))}`),
        { type: "money", v: x.importe / 100 },
        { type: "money", v: x.principal / 100 },
        { type: "money", v: x.interest / 100 },
        { type: "money", v: x.balance / 100 },
      ]));
  };
  if (printBtn) printBtn.onclick = () => {
    const { id, selected, visible } = currentScope();
    const scopeTitle = id ? `Kardex · ${date(loans.find(p => p.id === id)?.inicio || "")}` : loan ? `Kardex · ${date(loan.inicio)}` : "Kardex del cliente";
    printStatement({
      title: `${scopeTitle} — ${c.nombre}`,
      subtitle: `CI ${c.documento}${c.telefono ? " · Tel. +591 " + c.telefono : ""} · ${methods[data.ajustes?.metodo || "proporcional"]}`,
      body: `<div class="print-grid print-summary">
        <div><span>Préstamos incluidos</span><b>${selected.length}</b></div>
        <div><span>Movimientos</span><b>${visible.length}</b></div>
        <div><span>Saldo pendiente</span><b>${money(sum(selected, "saldo"))}</b></div>
      </div>
      <div class="print-block">
        <h2>Movimientos cronológicos</h2>
        <table class="print-table">
          <thead><tr><th>Fecha</th><th>Préstamo</th><th>Movimiento</th><th>Monto</th><th>Capital</th><th>Interés</th><th>Saldo</th></tr></thead>
          <tbody>${visible.map(x => `<tr>
            <td>${date(x.fecha)}</td>
            <td>${date(data.prestamos.find(l => l.id === x.prestamo)?.inicio || x.fecha)}</td>
            <td>${x.id ? (x.balance ? "Abono" : "Pago final") + (x.nota ? " · " + esc(x.nota) : "") : "Desembolso · " + esc(resumenInteres(data.prestamos.find(l => l.id === x.prestamo)))}</td>
            <td>${money(x.importe)}</td>
            <td>${money(x.principal)}</td>
            <td>${money(x.interest)}${x.id ? "" : " (Pactado)"}</td>
            <td><b>${money(x.balance)}</b></td>
          </tr>`).join("")}</tbody>
        </table>
      </div>`,
    });
  };
  function draw() {
    const { selected, visible } = currentScope();
    if (csvBtn) csvBtn.disabled = !visible.length;
    if (printBtn) printBtn.disabled = !visible.length;
    dlg.querySelector(".kardex-rows").innerHTML = !selected.length
      ? "<p>Este cliente aún no tiene movimientos.</p>"
      : `<h3>Saldo pendiente · ${money(sum(selected, "saldo"))}</h3>` +
        table("Fecha|Préstamo|Movimiento|Monto|Capital|Interés|Saldo del préstamo",
          visible.map(x => [
            date(x.fecha), btn("ver", date(data.prestamos.find(l => l.id === x.prestamo)?.inicio || x.fecha), x.prestamo, "link"),
            x.id ? (x.balance ? "Abono" : "Pago final") +
              (x.nota ? `<small>${esc(x.nota)}</small>` : "") : `Desembolso<small>${esc(resumenInteres(data.prestamos.find(l => l.id === x.prestamo)))}</small>`,
            money(x.importe), money(x.principal),
            money(x.interest) + (x.id ? "" : "<small>Pactado</small>"),
            `<b>${money(x.balance)}</b>`,
          ]));
  }
  if (filter) filter.onchange = draw;
  draw();
}

function detail(p) {
  setViewModal("ver", p.id);
  modal(
    "Préstamo · " + date(p.inicio),
    `<h3>${esc(client(p.cliente).nombre)} · ${badge(p)}</h3><p>Entrega ${date(p.inicio)} · Vencimiento ${date(p.cuotas.at(-1).fecha)}<br>${plan(p)} · ${esc(resumenInteres(p))}</p>${totals([p])}
 ${p.vencido ? "<p>Atrasado " + money(p.vencido) + "</p>" : ""}
 <div class="loan-detail-actions">
   <div class="actions primary-tier">${p.saldo ? btn("pagar", "Registrar pago", p.id, "primary") : ""}${btn("kardex", "Kardex", p.id)}${btn("imprimir-prestamo", "Imprimir / PDF", p.id)}${btn("ficha", "Ver ficha", p.cliente)}${btn("editar-prestamo","Editar",p.id)}</div>
   <div class="danger-tier">${btn("anular-prestamo","Anular préstamo",p.id,"void-action")}</div>
 </div>
 <h3>Pagos</h3>${
   p.pagos.length
     ? table(
         "Recibo|Fecha|Importe|Capital|Interés|Acciones",
         splitPayments(p).map((x) => [
           "#" + x.id,
           paymentDate(x),
           money(x.importe),
           money(x.principal),
           money(x.interest),
           paymentActions(x),
         ]),
       )
     : "Sin pagos registrados"
 }
 <h3>Fechas acordadas</h3>${table(
   "N.º|Vence|Importe|Saldo|Estado",
   p.cuotas.map((x, i) => [
     i + 1,
     date(x.fecha),
     money(x.importe),
     money(x.saldo),
     installmentBadge(x),
   ]),
 )}`,
  );
}
const input = (
  title,
  name,
  type = "text",
  attrs = 'required maxlength="120"',
) => `<label>${title}<input name="${name}" type="${type}" ${attrs}></label>`;
const amount = 'required min="0.01" step="0.01"';
const MESES_ES = [
  "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
  "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre",
];
const DIAS_ES = ["Lu", "Ma", "Mi", "Ju", "Vi", "Sá", "Do"];
let activeCalClose = null;

function openMoralbaCalendar(anchorEl, picker, onPick) {
  if (activeCalClose) activeCalClose();
  const host = picker.closest("dialog") || document.body;
  const isoNow = data?.hoy || new Intl.DateTimeFormat("en-CA", { timeZone: "America/La_Paz" }).format(new Date());
  const minIso = picker.min || "1900-01-01";
  const maxIso = picker.max || "2100-12-31";
  const parse = (s) => (/^\d{4}-\d{2}-\d{2}$/.test(s || "") ? s.split("-").map(Number) : null);
  const fmt = (y, m, d) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const initial = parse(picker.value) || parse(isoNow);
  let viewY = initial[0];
  let viewM = initial[1];

  const backdrop = document.createElement("div");
  backdrop.className = "mcal-backdrop";
  const pop = document.createElement("div");
  pop.className = "mcal-pop";
  pop.setAttribute("role", "dialog");
  pop.setAttribute("aria-label", "Seleccionar fecha");

  const minY = Math.max(1900, Number(minIso.slice(0, 4)));
  const maxY = Math.min(2100, Number(maxIso.slice(0, 4)));
  const yearStart = Math.max(minY, Math.min(viewY - 15, Number(isoNow.slice(0, 4)) - 50));
  const yearEnd = Math.min(maxY, Math.max(viewY + 15, Number(isoNow.slice(0, 4)) + 25));

  const renderCal = () => {
    const first = new Date(Date.UTC(viewY, viewM - 1, 1));
    const offset = (first.getUTCDay() + 6) % 7; // Lunes = 0
    const daysInMonth = new Date(Date.UTC(viewY, viewM, 0)).getUTCDate();
    const daysPrev = new Date(Date.UTC(viewY, viewM - 1, 0)).getUTCDate();

    const monthOpts = MESES_ES.map((name, i) =>
      `<option value="${i + 1}"${i + 1 === viewM ? " selected" : ""}>${name}</option>`
    ).join("");
    const yLo = Math.min(yearStart, viewY);
    const yHi = Math.max(yearEnd, viewY);
    let yearOpts = "";
    for (let y = yLo; y <= yHi; y++) {
      yearOpts += `<option value="${y}"${y === viewY ? " selected" : ""}>${y}</option>`;
    }

    let cells = "";
    for (let i = offset - 1; i >= 0; i--) {
      const d = daysPrev - i;
      const m = viewM === 1 ? 12 : viewM - 1;
      const y = viewM === 1 ? viewY - 1 : viewY;
      const iso = fmt(y, m, d);
      const dis = iso < minIso || iso > maxIso;
      cells += `<button type="button" class="mcal-day is-out" data-iso="${iso}"${dis ? " disabled" : ""}>${d}</button>`;
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = fmt(viewY, viewM, d);
      const dis = iso < minIso || iso > maxIso;
      const cls = [
        "mcal-day",
        iso === picker.value ? "is-sel" : "",
        iso === isoNow ? "is-today" : "",
      ].filter(Boolean).join(" ");
      cells += `<button type="button" class="${cls}" data-iso="${iso}"${dis ? " disabled" : ""}>${d}</button>`;
    }
    const total = offset + daysInMonth;
    const rem = total % 7 === 0 ? 0 : 7 - (total % 7);
    for (let d = 1; d <= rem; d++) {
      const m = viewM === 12 ? 1 : viewM + 1;
      const y = viewM === 12 ? viewY + 1 : viewY;
      const iso = fmt(y, m, d);
      const dis = iso < minIso || iso > maxIso;
      cells += `<button type="button" class="mcal-day is-out" data-iso="${iso}"${dis ? " disabled" : ""}>${d}</button>`;
    }

    const todayDis = isoNow < minIso || isoNow > maxIso;
    pop.innerHTML = `
      <div class="mcal-head">
        <button type="button" class="mcal-nav" data-mcal="prev" aria-label="Mes anterior">‹</button>
        <div class="mcal-selects">
          <select data-mcal="month" aria-label="Mes">${monthOpts}</select>
          <select data-mcal="year" aria-label="Año">${yearOpts}</select>
        </div>
        <button type="button" class="mcal-nav" data-mcal="next" aria-label="Mes siguiente">›</button>
      </div>
      <div class="mcal-week">${DIAS_ES.map((d) => `<span>${d}</span>`).join("")}</div>
      <div class="mcal-grid">${cells}</div>
      <div class="mcal-foot">
        <button type="button" class="mcal-clear" data-mcal="clear">Borrar</button>
        <button type="button" class="mcal-today" data-mcal="today"${todayDis ? " disabled" : ""}>Hoy</button>
      </div>`;
  };

  const position = () => {
    if (window.innerWidth <= 640) {
      pop.style.left = "";
      pop.style.top = "";
      return;
    }
    const r = anchorEl.getBoundingClientRect();
    const pw = 304;
    const ph = pop.offsetHeight || 346;
    let left = r.right - pw;
    if (left < 12) left = Math.max(12, r.left);
    if (left + pw > window.innerWidth - 12) left = window.innerWidth - pw - 12;
    let top = r.bottom + 8;
    if (top + ph > window.innerHeight - 12) {
      const above = r.top - ph - 8;
      top = above >= 12 ? above : Math.max(12, window.innerHeight - ph - 12);
    }
    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;
  };

  const close = () => {
    document.removeEventListener("keydown", onKey, true);
    window.removeEventListener("resize", position);
    backdrop.remove();
    pop.remove();
    if (activeCalClose === close) activeCalClose = null;
  };
  const onKey = (ev) => {
    if (ev.key === "Escape") {
      ev.stopPropagation();
      ev.preventDefault();
      close();
    }
  };
  activeCalClose = close;

  pop.addEventListener("change", (ev) => {
    if (ev.target.dataset.mcal === "month") {
      viewM = Number(ev.target.value);
      renderCal();
    } else if (ev.target.dataset.mcal === "year") {
      viewY = Number(ev.target.value);
      renderCal();
    }
  });
  pop.addEventListener("click", (ev) => {
    const act = ev.target.closest("[data-mcal]")?.dataset.mcal;
    if (act === "prev") {
      viewM -= 1;
      if (viewM < 1) { viewM = 12; viewY -= 1; }
      renderCal();
      return;
    }
    if (act === "next") {
      viewM += 1;
      if (viewM > 12) { viewM = 1; viewY += 1; }
      renderCal();
      return;
    }
    if (act === "clear") {
      onPick("");
      close();
      return;
    }
    if (act === "today") {
      onPick(isoNow);
      close();
      return;
    }
    const dayBtn = ev.target.closest("[data-iso]");
    if (dayBtn && !dayBtn.disabled) {
      onPick(dayBtn.dataset.iso);
      close();
    }
  });
  backdrop.onclick = close;

  renderCal();
  host.append(backdrop, pop);
  position();
  document.addEventListener("keydown", onKey, true);
  window.addEventListener("resize", position);
}

// El selector conserva el valor ISO para FormData y los cálculos.
function dateField(picker) {
  const label = picker.parentElement;
  const box = document.createElement("div");
  box.className = "date-field";
  label.replaceWith(box);
  box.append(label);
  const text = document.createElement("input");
  text.type = "text";
  text.placeholder = "DD/MM/AAAA";
  text.inputMode = "numeric";
  text.autocomplete = "off";
  text.required = picker.required;
  picker.required = false;
  picker.classList.add("sr-date-value");
  picker.tabIndex = -1;
  picker.setAttribute("aria-hidden", "true");
  picker.replaceWith(text);
  box.append(picker);

  const calBtn = document.createElement("button");
  calBtn.type = "button";
  calBtn.className = "date-picker date-btn";
  calBtn.setAttribute("aria-label", "Abrir calendario de " + label.textContent);
  calBtn.innerHTML = '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 2v6m10-6v6M3 11h18"/></svg>';
  box.append(calBtn);

  const sync = () => {
    text.value = picker.value ? date(picker.value) : "";
    text.setCustomValidity("");
  };
  sync();
  picker.oninput = sync;
  picker.onchange = () => {
    sync();
    picker.form?.oninput?.();
  };
  calBtn.onclick = (event) => {
    event.preventDefault();
    event.stopPropagation();
    openMoralbaCalendar(box, picker, (iso) => {
      picker.value = iso;
      sync();
      picker.dispatchEvent(new Event("input", { bubbles: true }));
      picker.dispatchEvent(new Event("change", { bubbles: true }));
      picker.form?.oninput?.();
    });
  };
  text.oninput = () => {
    const pos = text.selectionStart;
    const before = text.value;
    const normalized = /^\d{4}-\d{2}-\d{2}$/.test(before.trim()) ? date(before.trim()) : before;
    const digits = normalized.replace(/\D/g, "").slice(0,8);
    text.value = digits.replace(/^(\d{2})(\d)/, "$1/$2").replace(/^(\d{2}\/\d{2})(\d)/, "$1/$2");
    if (pos < before.length) {
      const count = before.slice(0,pos).replace(/\D/g,"").length;
      const cursor = count + Number(count > 2) + Number(count > 4);
      text.setSelectionRange(cursor,cursor);
    }
    const prevPickerVal = picker.value;
    picker.value = digits.length === 8
      ? [digits.slice(4),digits.slice(2,4),digits.slice(0,2)].join("-") : "";
    if (picker.value !== prevPickerVal) {
      picker.dispatchEvent(new Event("input", { bubbles: true }));
      picker.dispatchEvent(new Event("change", { bubbles: true }));
    }
    text.setCustomValidity(!picker.value ? "Ingresa una fecha válida en formato DD/MM/AAAA."
      : picker.validity.rangeOverflow ? "La fecha máxima es " + date(picker.max) + "."
      : picker.validity.rangeUnderflow ? "La fecha mínima es " + date(picker.min) + "." : "");
  };
}
function loanSteps(f, hooks = {}) {
  const names = ["Cliente","Condiciones","Cronograma","Revisión"];
  const pages = [...f.querySelectorAll(".loan-section")];
  const submit = f.querySelector('[type=submit]');
  const nav = document.createElement("div");
  nav.className = "step-actions wide";
  nav.innerHTML = '<button type="button">Atrás</button><button type="button" class="primary">Continuar</button>';
  const [back,next] = nav.children;
  nav.append(submit);
  submit.textContent = "Guardar préstamo";
  f.append(nav);
  const steps = document.createElement("ol");
  steps.className = "step-index wide";
  steps.setAttribute("aria-label","Pasos para registrar el préstamo");
  steps.innerHTML = names.map((name,i)=>`<li><span>${i+1}</span>${name}</li>`).join("");
  f.prepend(steps);
  let step = 0;
  function show(index, notify = true) {
    step = Math.max(0, Math.min(pages.length - 1, index));
    pages.forEach((section,i)=>{
      section.hidden = i!==step;
      steps.children[i].setAttribute("aria-current",i===step?"step":"false");
      steps.children[i].classList.toggle("complete",i<step);
    });
    back.hidden = step===0;
    next.hidden = step===3;
    submit.hidden = step!==3;
    q("#total").hidden = step===0;
    if (step===3) {
      const c = client(Number(f.cliente.value));
      if (c) {
        const tipoInt = f.elements.tipo_interes?.value || "mensual";
        const plazoVal = plazoSugeridoMeses(f.plan.value, f.numero.value);
        const summary = [
          ["Cliente", c.nombre + " · " + c.documento],
          ["Entrega", date(f.inicio.value)],
          ["Tipo de interés", etiquetaTipoInteres(tipoInt)],
          ["Tasa de interés", f.tasa.value + " %"],
          ["Plazo", formatPlazoMeses(plazoVal)],
          ["Forma de pago", f.plan.selectedOptions[0].textContent],
          ["Primera cuota", date(f.primera.value)],
          ["Última cuota", date(dueDate(f.primera.value, Number(f.numero.value) - 1, f.plan.value))],
        ];
        f.querySelector(".loan-review").innerHTML = summary.map(([name,value])=>
          `<div><dt>${name}</dt><dd>${esc(value)}</dd></div>`).join("");
        const prevNotify = f.querySelector(".notify-option");
        if (prevNotify) prevNotify.remove();
        const isEditLoan = /^Editar préstamo/.test(dlg.querySelector("h2")?.textContent || "");
        f.querySelector(".loan-review").insertAdjacentHTML("afterend", notifyOptionHtml(c, isEditLoan ? "Enviar plan actualizado por correo" : "Enviar informe del préstamo por correo"));
      }
    }
    dlg.scrollTop = 0;
    pages[step].querySelector("h3").focus({preventScroll:true});
    if (notify) hooks.onStep?.(step);
  }
  back.onclick = () => show(step-1);
  next.onclick = () => {
    const field = pages[step].querySelector("input:invalid,select:invalid");
    if (field) return field.reportValidity();
    if (step===0 && !f.cliente.value) {
      const search = f.querySelector('[role=combobox]');
      search.setCustomValidity("Selecciona un cliente de la lista.");
      return search.reportValidity();
    }
    show(step+1);
  };
  f.addEventListener("keydown",e=>{
    if (e.key==="Enter" && !e.defaultPrevented && e.target.tagName==="INPUT" && step<3) {
      e.preventDefault();
      next.click();
    }
  });
  f.addEventListener("submit",e=>{
    if (step!==3) {e.preventDefault(); e.stopImmediatePropagation();}
  },true);
  show(0, false);
  return { show, getStep: () => step };
}

function form(title, path, html, id, record = null, cancel = false, draftToRestore = null) {
  if (record) html += '<label class="wide">Motivo del cambio<input name="motivo" required maxlength="240" placeholder="Explica brevemente la corrección"></label>';
  const markup = `<form>${html}<aside role="alert"></aside><button type="submit" class="primary">${path === "ajustes" ? "Guardar parámetros" : "Guardar"}</button></form>`;
  const isModalForm = path !== "ajustes";
  const draftAction = cancel || !isModalForm
    ? ""
    : path === "clientes"
      ? (record ? "editar-cliente" : "nuevo")
      : path === "prestamos"
        ? (record ? "editar-prestamo" : "crear")
        : path === "pagos"
          ? (record ? "editar-pago" : "pagar")
          : "";
  if (isModalForm) {
    clearModalState();
    activeDraftMeta = draftAction ? { action: draftAction, path, id: id ?? null, recordId: record?.id ?? null, step: 0 } : null;
    if (!draftAction) writeStore(DRAFT_KEY, null);
  }
  if (path === "ajustes")
    main.insertAdjacentHTML(
      "beforeend",
      `<section class="panel prefs"><h2>${icon("ajustes")}${title}</h2>${markup}</section>`,
    );
  else modal(title, markup);
  const current =
    path === "ajustes" ? main.querySelector("form") : dlg.querySelector("form");
  let draftArmed = false;
  let draftDirty = false;
  let draftExtraFn = () => ({});
  const persistCurrentDraft = (force = false) => {
    if (!draftAction || !activeDraftMeta || restoringDraft) return;
    if (!force && !draftDirty) return;
    draftDirty = true;
    saveDraft(activeDraftMeta, current, draftExtraFn());
  };
  current._draft = {
    arm() { draftArmed = true; },
    markDirty() { if (draftArmed && !restoringDraft) persistCurrentDraft(true); },
    setStep(s) {
      if (!activeDraftMeta) return;
      activeDraftMeta.step = s;
      if (draftArmed && !restoringDraft && (draftDirty || s > 0)) persistCurrentDraft(true);
    },
    setExtra(fn) { draftExtraFn = fn; },
    restore(draft) {
      if (!draft || !draft.values) return;
      restoringDraft = true;
      restoreFormFields(current, draft.values);
      if (activeDraftMeta) activeDraftMeta.step = Number(draft.step) || 0;
      restoringDraft = false;
      draftDirty = true;
      draftArmed = true;
    },
  };
  if (draftAction) {
    current.addEventListener("input", () => { if (draftArmed && !restoringDraft) persistCurrentDraft(true); });
    current.addEventListener("change", () => { if (draftArmed && !restoringDraft) persistCurrentDraft(true); });
  }
  if (record) {
    const submit = current.querySelector("[type=submit]");
    submit.textContent = cancel ? "Confirmar anulación" : "Guardar cambios";
    if (!Number.isInteger(record.revision)) {
      submit.disabled = true;
      current.querySelector("aside").textContent = "Vista previa. Esta base de datos todavía no permite guardar correcciones.";
    }
    if (cancel) submit.classList.add("void-confirm");
    else for (const field of current.elements) {
      if (!field.name || !Object.hasOwn(record,field.name)) continue;
      const value = record[field.name];
      field.value = ["capital","tasa","importe"].includes(field.name) ? value / 100 : value ?? "";
    }
  }
  current.querySelectorAll('input[type=date]').forEach(dateField);
  const todayIso = data?.hoy || "";
  if (path === "clientes") {
    current.classList.add("client-form");
    const actInicio = current.elements.actividad_inicio;
    if (actInicio && todayIso) actInicio.max = todayIso;
    const submitBtn = current.querySelector("[type=submit]");
    if (submitBtn && !record) submitBtn.textContent = "Guardar cliente";
  }
  const validarCorreoCliente = path === "clientes"
    ? validateEmailField(current.elements.correo, current.elements.correo.closest(".client-field"), {
        bloquearTypo: true,
        verificarDominio: true,
        opcional: false,
      })
    : null;
  if (path === "clientes") {
    const mailInput = current.elements.correo;
    const notifyWrap = current.querySelector("#client-notify-wrap");
    const notifyText = current.querySelector("#client-notify-text");
    const originalMail = String(record?.correo || "").trim().toLowerCase();
    const syncClientNotify = () => {
      if (!notifyWrap || !notifyText) return;
      const val = mailInput.value.trim();
      const normalized = val.toLowerCase();
      const shouldShow = record ? Boolean(val && normalized !== originalMail) : Boolean(val);
      notifyWrap.hidden = !shouldShow;
      if (shouldShow) {
        notifyText.innerHTML = `${record ? "Enviar correo de confirmación a" : "Enviar correo de bienvenida a"} <strong>${esc(val)}</strong>`;
      }
    };
    mailInput.addEventListener("input", syncClientNotify);
    mailInput.addEventListener("change", syncClientNotify);
    syncClientNotify();
    for (const key of ["domicilio_ubicacion", "negocio_ubicacion"]) {
      const input = current.elements[key];
      const preview = current.querySelector(`[data-map-preview="${key}"]`);
      const pickBtn = current.querySelector(`[data-map-pick="${key}"]`);
      const clearBtn = current.querySelector(`[data-map-clear="${key}"]`);
      if (!input || !preview) continue;
      const syncMap = () => {
        const parsed = parsearUbicacionMaps ? parsearUbicacionMaps(input.value) : null;
        preview.hidden = !parsed;
        if (clearBtn) clearBtn.hidden = !input.value.trim();
        if (pickBtn) {
          const sp = pickBtn.querySelector("span");
          if (sp) sp.textContent = parsed ? "Cambiar en el mapa" : "Seleccionar en el mapa";
        }
        if (parsed) preview.href = parsed.url;
        else preview.removeAttribute("href");
      };
      input.addEventListener("input", syncMap);
      input.addEventListener("change", syncMap);
      syncMap();
      if (pickBtn) {
        pickBtn.onclick = () => {
          const titulo = key === "domicilio_ubicacion"
            ? "Ubicación del domicilio"
            : "Ubicación del negocio";
          abrirSelectorMapa?.({
            inicial: input.value,
            titulo,
            alConfirmar: (coords) => {
              input.value = coords;
              input.dispatchEvent(new Event("input", { bubbles: true }));
              input.dispatchEvent(new Event("change", { bubbles: true }));
            },
          });
        };
      }
      if (clearBtn) {
        clearBtn.onclick = () => {
          input.value = "";
          input.dispatchEvent(new Event("input", { bubbles: true }));
          input.dispatchEvent(new Event("change", { bubbles: true }));
        };
      }
    }
    // Lista desplegable con búsqueda y texto libre para Actividad económica.
    const actInput = current.elements.actividad_economica;
    const actList = current.querySelector('[data-combo-list="actividad_economica"]');
    if (actInput && actList && Array.isArray(actividadesSugeridas)) {
      const normAct = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
      const closeAct = () => {
        actList.hidden = true;
        actInput.setAttribute("aria-expanded", "false");
      };
      const renderAct = (query = "") => {
        const needle = normAct(query);
        const matches = needle
          ? actividadesSugeridas.filter((item) => normAct(item).includes(needle))
          : actividadesSugeridas;
        if (!matches.length) {
          actList.innerHTML = `<div class="combo-empty">Usar texto personalizado: <strong>${esc(query.trim())}</strong></div>`;
        } else {
          actList.innerHTML = matches.map((item) =>
            `<button type="button" class="combo-item" role="option" data-combo-val="${esc(item)}">${esc(item)}</button>`
          ).join("");
        }
        actList.hidden = false;
        actInput.setAttribute("aria-expanded", "true");
      };
      actInput.addEventListener("focus", () => renderAct(actInput.value));
      actInput.addEventListener("input", () => renderAct(actInput.value));
      actInput.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          closeAct();
        }
      });
      actInput.addEventListener("blur", () => {
        setTimeout(closeAct, 160);
      });
      actList.addEventListener("pointerdown", (e) => {
        const btn = e.target.closest("[data-combo-val]");
        if (!btn) return;
        e.preventDefault();
        actInput.value = btn.dataset.comboVal;
        actInput.dispatchEvent(new Event("input", { bubbles: true }));
        actInput.dispatchEvent(new Event("change", { bubbles: true }));
        closeAct();
      });
    }
  }
  const validar = path === "clientes"
    ? validarFormularioCliente(current, { customEmailValidator: true, hoy: todayIso || null })
    : null;
  const mostrarErrorCampoCliente = (campo, msg) => {
    const el = current.elements[campo];
    if (!el) return;
    el.setAttribute("aria-invalid", "true");
    el.dataset.dupError = "true";
    const errEl = current.querySelector(`#error-${campo}`) || el.closest(".client-field")?.querySelector('[role="alert"]');
    if (errEl) errEl.textContent = msg;
  };
  const limpiarErrorDuplicadoCliente = (campo) => {
    const el = current.elements[campo];
    if (!el || !el.dataset.dupError) return;
    delete el.dataset.dupError;
    el.setAttribute("aria-invalid", "false");
    const errEl = current.querySelector(`#error-${campo}`) || el.closest(".client-field")?.querySelector('[role="alert"]');
    if (errEl) errEl.textContent = "";
  };
  const validarDuplicadosCliente = () => {
    if (path !== "clientes" || !erroresDuplicadosCliente) return null;
    const vals = {
      nombre: current.elements.nombre?.value || "",
      documento: current.elements.documento?.value || "",
      telefono: current.elements.telefono?.value || "",
      correo: current.elements.correo?.value || "",
    };
    const dupes = erroresDuplicadosCliente(vals, data?.clientes || [], record?.id ?? null);
    let primerCampo = null;
    for (const campo of ["nombre", "documento", "telefono", "correo"]) {
      if (dupes[campo]) {
        mostrarErrorCampoCliente(campo, dupes[campo]);
        if (!primerCampo) primerCampo = campo;
      } else {
        limpiarErrorDuplicadoCliente(campo);
      }
    }
    return primerCampo;
  };
  if (path === "clientes") {
    for (const campo of ["nombre", "documento", "telefono", "correo"]) {
      current.elements[campo]?.addEventListener("input", () => limpiarErrorDuplicadoCliente(campo));
    }
  }
  let irAPasoCliente = null;
  if (path === "clientes") {
    const pages = [...current.querySelectorAll(".client-section")];
    const notifyWrap = current.querySelector("#client-notify-wrap");
    const motivoLabel = record ? current.elements.motivo?.closest("label") : null;
    const lastSection = pages.at(-1);
    if (lastSection) {
      if (notifyWrap) lastSection.append(notifyWrap);
      if (motivoLabel) lastSection.append(motivoLabel);
    }
    const stepper = document.createElement("div");
    stepper.className = "cw-stepper wide";
    const meta = document.createElement("div");
    meta.className = "cw-meta";
    meta.innerHTML = `<span class="cw-count">Paso 1 de ${pages.length}</span><small><span class="req-mark" aria-hidden="true">*</span> Obligatorios</small>`;
    const bar = document.createElement("div");
    bar.className = "cw-track";
    const fill = document.createElement("i");
    bar.append(fill);
    const tabs = document.createElement("div");
    tabs.className = "cw-tabs";
    tabs.setAttribute("role", "tablist");
    tabs.setAttribute("aria-label", "Pasos del registro de cliente");
    tabs.innerHTML = pages.map((sec, i) =>
      `<button type="button" role="tab" class="cw-tab" data-cw-step="${i}"><b>${i + 1}</b><span>${esc(sec.dataset.stepTitle || `Paso ${i + 1}`)}</span></button>`
    ).join("");
    stepper.append(meta, bar, tabs);
    current.prepend(stepper);

    const submitBtn = current.querySelector("[type=submit]");
    const footer = document.createElement("div");
    footer.className = "client-form-footer wide";
    const backBtn = document.createElement("button");
    backBtn.type = "button";
    backBtn.className = "cw-back";
    backBtn.textContent = "Atrás";
    const nextBtn = document.createElement("button");
    nextBtn.type = "button";
    nextBtn.className = "primary cw-next";
    nextBtn.textContent = "Continuar";
    footer.append(backBtn, nextBtn, submitBtn);
    current.append(footer);

    let step = 0;
    const countEl = meta.querySelector(".cw-count");
    const tabBtns = [...tabs.querySelectorAll(".cw-tab")];

    const showStep = (idx, focusHead = false, fromRestore = false) => {
      step = Math.max(0, Math.min(pages.length - 1, idx));
      pages.forEach((sec, i) => { sec.hidden = i !== step; });
      tabBtns.forEach((b, i) => {
        b.classList.toggle("is-active", i === step);
        b.classList.toggle("is-done", i < step);
        b.setAttribute("aria-selected", String(i === step));
      });
      countEl.textContent = `Paso ${step + 1} de ${pages.length}`;
      fill.style.width = `${((step + 1) / pages.length) * 100}%`;
      backBtn.textContent = step === 0 ? "Cancelar" : "Atrás";
      const isLast = step === pages.length - 1;
      nextBtn.hidden = isLast;
      submitBtn.hidden = !isLast;
      dlg.scrollTop = 0;
      if (focusHead) pages[step].querySelector("h3")?.focus?.({ preventScroll: true });
      if (!fromRestore) current._draft?.setStep(step);
    };

    const validateCurrentStep = () => {
      const sec = pages[step];
      const secRes = validar.enSeccion(sec);
      const emailInside = sec.contains(current.elements.correo);
      const emailOk = !emailInside || !validarCorreoCliente || validarCorreoCliente();
      if (!secRes.ok) return false;
      if (!emailOk) {
        current.elements.correo.focus();
        return false;
      }
      if (step === 0) {
        const dupCampo = validarDuplicadosCliente();
        if (dupCampo) {
          current.elements[dupCampo]?.focus();
          return false;
        }
      }
      return true;
    };

    backBtn.onclick = () => {
      if (step === 0) dlg.close();
      else showStep(step - 1, true);
    };
    nextBtn.onclick = () => {
      if (!validateCurrentStep()) return;
      showStep(step + 1, true);
    };
    tabBtns.forEach((b) => {
      b.onclick = () => {
        const target = Number(b.dataset.cwStep);
        if (target === step) return;
        if (target < step) return showStep(target, true);
        while (step < target) {
          if (!validateCurrentStep()) return;
          showStep(step + 1, false);
        }
      };
    });

    irAPasoCliente = (secEl) => {
      const idx = pages.indexOf(secEl);
      if (idx >= 0) showStep(idx, false);
    };
    if (draftToRestore && draftToRestore.path === "clientes") {
      current._draft.restore(draftToRestore);
      showStep(Number(draftToRestore.step) || 0, false, true);
      showToast("Borrador restaurado", "info", 2600);
    } else {
      showStep(0, false, true);
      current._draft.arm();
    }
  }
  let saving = false;
  current.onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    const submit = f.querySelector("[type=submit]");
    const alert = f.querySelector("aside");
    if (saving || submit.disabled) return;
    if (validar) {
      const badSec = validar.firstInvalidSection?.();
      if (badSec) {
        irAPasoCliente?.(badSec);
        validar.enSeccion(badSec);
        return;
      }
      if (validarCorreoCliente && !validarCorreoCliente()) {
        irAPasoCliente?.(current.elements.correo.closest(".client-section"));
        current.elements.correo.focus();
        return;
      }
      const dupCampo = validarDuplicadosCliente();
      if (dupCampo) {
        irAPasoCliente?.(current.elements[dupCampo]?.closest(".client-section"));
        current.elements[dupCampo]?.focus();
        return;
      }
    }
    const fields = Object.fromEntries(new FormData(f));
    if (record) {
      if (!fields.motivo.trim()) {
        alert.textContent = "Indica el motivo del cambio.";
        f.elements.motivo.focus();
        return;
      }
      Object.assign(fields, {operacion:cancel ? "anular" : "editar", registro:record.id, revision:record.revision ?? 0});
    }
    if (path === "pagos" && !record) {
      const loan = data.prestamos.find(x => x.id === id);
      const amount = Math.round(Number(fields.importe) * 100);
      fields.repeticion = loan.pagos.filter(x =>
        x.fecha === fields.fecha && x.importe === amount).length;
      if (fields.repeticion) {
        saving = true;
        submit.disabled = true;
        const ok = await askConfirm({
          title: "¿Registrar pago repetido?",
          message: `Ya hay un pago de ${money(amount)} del ${date(fields.fecha)} en este préstamo. ¿Deseas registrar otro abono distinto por el mismo monto?`,
          acceptLabel: "Registrar igual",
          iconKey: "pagos",
        });
        if (!ok) {
          saving = false;
          submit.disabled = false;
          return;
        }
      }
    }
    saving = true;
    submit.disabled = true;
    submit.classList.add("is-loading");
    submit.setAttribute("aria-busy", "true");
    alert.textContent = "";
    const resetSubmit = () => {
      saving = false;
      submit.disabled = false;
      submit.classList.remove("is-loading");
      submit.removeAttribute("aria-busy");
    };
    let result;
    try {
      const r = await api("/" + path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...fields,
          ...(f.elements.notificar ? { notificar: f.elements.notificar.checked } : {}),
          ...(path === "ajustes" ? { simbolo: "BOB" } : {}),
          id,
        }),
      });
      try {
        result = await r.json();
      } catch {
        throw Error(
          r.ok
            ? "El servidor respondió con un formato inesperado. Actualiza el listado antes de reintentar."
            : `No se pudo completar la solicitud (HTTP ${r.status}). Vuelve a intentarlo.`,
        );
      }
      if (!r.ok && path === "clientes" && r.status === 409) {
        const errMsg = String(result.error || "");
        const campo = ["nombre", "documento", "telefono", "correo"].includes(result.campo)
          ? result.campo
          : errMsg.includes("cédula") ? "documento"
            : errMsg.includes("nombre") ? "nombre"
              : errMsg.includes("celular") || errMsg.includes("teléfono") ? "telefono"
                : errMsg.includes("correo") ? "correo"
                  : null;
        if (campo && f.elements[campo]) {
          irAPasoCliente?.(f.elements[campo].closest(".client-section"));
          mostrarErrorCampoCliente(campo, errMsg);
          f.elements[campo].focus();
          resetSubmit();
          return;
        }
      }
      if (!r.ok) throw Error(result.error || `No se pudo guardar (HTTP ${r.status}).`);
    } catch (err) {
      alert.textContent = userMessage(err);
      resetSubmit();
      return;
    }
    resetSubmit();
    data = result;
    if (path === "ajustes") saveUiState({ ajustesDraft: null });
    else clearDraft();
    dlg.close();
    term = "";
    filter = "Todos";
    saveUiState();
    if (record) {
      render();
      if (path === "clientes") profile(client(record.id));
      else if (path === "prestamos" && cancel) profile(client(record.cliente));
      else detail(data.prestamos.find(x => x.id === id));
      const notice = emailToast(path, result.correo);
      showToast(notice || (cancel ? "Registro anulado." : "Cambios guardados."), toastTone(result.correo), notice ? 4600 : 2800);
      return;
    }
    if (path === "prestamos") page = "inicio";
    if (path === "clientes") page = "clientes";
    render();
    if (path !== "clientes" && path !== "ajustes") {
      detail(
        path === "prestamos"
          ? (data.prestamos.find((p) => p.id === result.guardado) ??
              data.prestamos[0])
          : data.prestamos.find((p) => p.id === id),
      );
      const notice = emailToast(path, result.correo);
      if (notice) showToast(notice, toastTone(result.correo), 4600);
    } else {
      const notice = emailToast(path, result.correo);
      showToast(
        notice || (path === "ajustes" ? "Parámetros guardados" : "Cliente registrado"),
        toastTone(result.correo),
        notice ? 4600 : 2800,
      );
    }
  };
}
document.onclick = (e) => {
  if(e.target.closest(".theme-switch")){
    manualTheme=document.documentElement.dataset.theme==="dark"?"light":"dark"
    try{localStorage.setItem(themeKey,manualTheme)}catch{}
    const reduce=matchMedia("(prefers-reduced-motion: reduce)").matches
    if(document.startViewTransition && !reduce){
      const root=document.documentElement
      root.classList.add("theme-wipe")
      const vt=document.startViewTransition(()=>{
        applyTheme()
        q(".theme-switch")?.focus({preventScroll:true})
      })
      vt.finished.finally(()=>root.classList.remove("theme-wipe"))
    }else{
      applyTheme()
      q(".theme-switch")?.focus({preventScroll:true})
    }
    return
  }
  if (e.target.closest("[data-close-dialog]")) { dlg.close(); return; }
  const b = e.target.closest("[data-a]");
  if (!b || !data) return;
  const a = b.dataset.a;
  if (canOpen(a)) return navigate(a);
  if (a === "filtrar") {
    filter = b.dataset.id;
    saveUiState();
    document.querySelectorAll(".tools [data-a=filtrar]").forEach(option => {
      option.classList.toggle("on", option === b);
      option.setAttribute("aria-pressed", String(option === b));
    });
    return list();
  }
  return handleAction(a, Number(b.dataset.id));
};

function handleAction(a, id, draftToRestore = null) {
  const p = data.prestamos.find((x) => x.id === id),
    today = data.hoy;
  if (a === "elegir" && !data.prestamos.some(l => l.saldo)) {
    const hasClients = data.clientes.length > 0;
    return modal("Registrar pago", `<div class="dialog-empty">
      <span class="dialog-empty-icon">${icon("pagos")}</span>
      <h3>No hay préstamos por cobrar</h3>
      <p>${hasClients
        ? "Todos los préstamos están al día o aún no registraste ninguno. Crea un nuevo préstamo para poder cobrar sus cuotas."
        : "Primero registra un cliente para poder crear un préstamo y comenzar a registrar pagos."}</p>
      <div class="dialog-empty-actions">
        <button type="button" data-close-dialog>Cerrar</button>
        ${btn(hasClients ? "crear" : "nuevo", hasClients ? "Nuevo préstamo" : "Agregar cliente", "", "primary")}
      </div>
    </div>`);
  }
  if (a === "elegir")
    return modal(
      "Registrar pago",
      `<p>Elige un préstamo con saldo pendiente.</p><div class="pick">${data.prestamos
        .filter((p) => p.saldo)
        .map((p) =>
          btn(
            "pagar",
            `<span>${esc(client(p.cliente).nombre)}<small>Entrega ${date(p.inicio)}</small></span><b>${money(p.saldo)}</b>`,
            p.id,
            "movement",
          ),
        )
        .join("")}</div>`,
    );
  if (a === "reset-audit") {
    for (const key in auditFilters) auditFilters[key]="";
    saveUiState();
    return render();
  }
  if (a === "cerrar") return dlg.close();
  if (a === "libro") return kardex(client(id));
  if (a === "kardex") return kardex(client(p.cliente), p);
  if (a === "ficha") return profile(client(id));
  if (a === "ver") return detail(p);
  if (a === "exportar-csv") return exportViewCsv();
  if (a === "imprimir-cliente") return printClientStatement(client(id));
  if (a === "imprimir-prestamo") return printLoanStatement(p);
  if (a === "editar-cliente") return form("Editar cliente","clientes",camposCliente + '<label class="wide notify-option notify-check" id="client-notify-wrap" hidden><input type="checkbox" name="notificar" checked><span id="client-notify-text"></span></label>',id,client(id),false,draftToRestore);
  if (a === "anular-prestamo") {
    if (p.pagos.length) return modal("Préstamo con pagos", `<div class="dialog-empty warn">
      <span class="dialog-empty-icon">${icon("auditoria")}</span>
      <h3>Este préstamo tiene pagos vigentes</h3>
      <p>Se registraron abonos por <strong>${money(p.abonado)}</strong>. Revisa y anula primero cada pago antes de anular el préstamo.</p>
      <div class="dialog-empty-actions">
        ${btn("ver", "Volver al préstamo", id, "primary")}
      </div>
    </div>`);
    return form("Anular préstamo · " + date(p.inicio),"prestamos",
      `<p>${esc(client(p.cliente).nombre)} · Capital ${money(p.capital)}. Se retirará del saldo por cobrar un total de ${money(p.total)}. El historial quedará en Auditoría.</p>` +
      notifyOptionHtml(client(p.cliente), "Enviar constancia de anulación por correo"),id,p,true);
  }
  if (a === "editar-pago" || a === "anular-pago") {
    const loan = data.prestamos.find(l => l.pagos.some(x => x.id === id));
    const receipt = loan.pagos.find(x => x.id === id);
    const available = loan.saldo + receipt.importe;
    const description = `<p>${esc(client(loan.cliente).nombre)} · Préstamo del ${date(loan.inicio)}<br>Pago de ${money(receipt.importe)} del ${date(receipt.fecha)}</p>`;
    if (a === "anular-pago") return form("Anular pago · " + date(receipt.fecha),"pagos",
      description + `<p>El saldo pendiente pasará de ${money(loan.saldo)} a ${money(available)}. La anulación quedará en Auditoría.</p>` +
      notifyOptionHtml(client(loan.cliente), "Enviar constancia de anulación por correo"),loan.id,receipt,true);
    form("Editar pago · " + date(receipt.fecha),"pagos",description +
      input("Importe (BOB)","importe","number",amount + ` max="${available/100}"`) +
      input("Fecha","fecha","date",`required min="${loan.inicio}" max="${today}"`) +
      '<label class="wide">Nota (opcional)<input name="nota" maxlength="240"></label><p id="balance-preview" aria-live="polite"></p>' +
      notifyOptionHtml(client(loan.cliente), "Enviar comprobante actualizado por correo"),
      loan.id,receipt);
    const f = dlg.querySelector("form");
    f.oninput = () => {
      const balance = available - Math.round(f.importe.value*100);
      q("#balance-preview").textContent = balance < 0 ? "El pago supera el saldo." : "Saldo pendiente: " + money(balance);
    };
    if (draftToRestore && draftToRestore.path === "pagos") {
      f._draft.restore(draftToRestore);
      showToast("Borrador restaurado", "info", 2600);
    } else {
      f._draft.arm();
    }
    f.oninput();
    return;
  }
  if (a === "nuevo" || !data.clientes.length)
    return form(
      "Nuevo cliente",
      "clientes",
      (a === "crear"
        ? "<p>Primero registra al cliente del préstamo.</p>"
        : "") +
        camposCliente +
        '<label class="wide notify-option notify-check" id="client-notify-wrap" hidden><input type="checkbox" name="notificar" checked><span id="client-notify-text"></span></label>',
      undefined,
      null,
      false,
      draftToRestore,
    );
  if (a === "crear" || a === "editar-prestamo") {
    const editing = a === "editar-prestamo";
    form(
      editing ? "Editar préstamo · " + date(p.inicio) : "Nuevo préstamo",
      "prestamos",
      '<section class="loan-section wide"><h3 tabindex="-1">Selecciona al cliente</h3>' +
      (editing ? `<p>Cliente · ${esc(client(p.cliente).nombre)}</p>` : `<div class="wide client-search">
        <label>Cliente<input role="combobox" aria-expanded="false" aria-controls="client-options"
          aria-autocomplete="list" required autocomplete="off" placeholder="Buscar por nombre o cédula"></label>
        <input type="hidden" name="cliente">
        <div id="client-options" role="listbox" aria-label="Clientes" hidden></div>
      </div>`) +
        '</section><section class="loan-section wide"><h3 tabindex="-1">Condiciones del préstamo</h3>' +
        input("Capital prestado (BOB)", "capital", "number", amount) +
        input("Tasa de interés (%)","tasa","number",'required value="0" min="0" max="100" step="0.01"') +
        `<label class="wide">Tipo de interés<select name="tipo_interes">
          <option value="mensual">Mensual</option>
          <option value="anual">Anual</option>
        </select></label>` +
        `<p id="interest-help" class="interest-help wide" aria-live="polite"></p>` +
        input(
          "Fecha de entrega",
          "inicio",
          "date",
          `required value="${today}" max="${today}"`,
        ) +
        `<label>Forma de pago<select name="plan">${paymentOptions}</select></label>` +
        '</section><section class="loan-section wide"><h3 tabindex="-1">Fechas y cuotas</h3>' +
        '<label><span id="due">Fecha de la primera cuota</span><input type="date" name="primera" required></label>' +
        '<label id="count">Número de cuotas<input type="number" name="numero" required min="2" max="360" value="2"></label>' +
        '<div id="auto-due-note" class="auto-due-note wide" hidden></div>' +
        '<div id="dates" class="wide"></div></section>' +
        (editing ? "" : '<section class="loan-section wide"><h3 tabindex="-1">Revisa antes de guardar</h3><dl class="loan-review wide"></dl></section>') +
        '<p id="total" aria-live="polite"></p>',
      editing ? id : undefined, editing ? p : null,
    );
    const f = dlg.querySelector("form");
    f.classList.add("loan-form");
    if (editing) f.querySelector("h3").textContent = "Cliente";
    if (!editing) {
      setupClientSearch(f, id);
      f.plan.value = safePlan(data.ajustes?.plan);
      f.tasa.value = (data.ajustes?.tasa_inicial ?? 0) / 100;
      f.elements.tipo_interes.value = "mensual";
    } else {
      f.elements.tipo_interes.value = ["mensual", "anual"].includes(p.tipo_interes) ? p.tipo_interes : "mensual";
    }
    // Cálculo automático de la primera fecha de cobro según frecuencia.
    let autoFirst = !editing;
    let lastAutoInicio = "";
    let lastAutoPlan = "";
    const autoNote = q("#auto-due-note");
    const interestHelp = q("#interest-help");
    const syncInterestHelp = () => {
      if (!interestHelp) return;
      const tipo = f.elements.tipo_interes.value;
      interestHelp.textContent = EXPLICACIONES_INTERES[tipo] || EXPLICACIONES_INTERES.mensual;
    };
    f.elements.tipo_interes.addEventListener("change", () => f.oninput());
    const firstDueHint = (planVal) => ({
      weekly: "+7 días (semanal)",
      fortnight: "+15 días (quincenal)",
      monthly: "+1 mes (mensual)",
    })[planVal] || "+1 mes (mensual)";
    const calcFirstDue = (inicioVal, planVal) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(inicioVal || "")) return "";
      if (planVal === "weekly") return addDays(inicioVal, 7);
      if (planVal === "fortnight") return addDays(inicioVal, 15);
      return dueDate(inicioVal, 1, "monthly");
    };
    const setFirstDueValue = (iso) => {
      f.primera.value = iso;
      f.primera.dispatchEvent(new Event("input", { bubbles: true }));
    };
    const syncAutoNote = () => {
      if (!autoNote) return;
      if (editing) {
        autoNote.hidden = true;
        return;
      }
      const expected = calcFirstDue(f.inicio.value, f.plan.value);
      if (!expected) {
        autoNote.hidden = true;
        return;
      }
      autoNote.hidden = false;
      if (autoFirst && f.primera.value === expected) {
        autoNote.innerHTML = `<span class="auto-badge">Automático</span> Primer cobro calculado: <strong>${date(expected)}</strong> (${firstDueHint(f.plan.value)})`;
      } else {
        autoNote.innerHTML = `Fecha personalizada. <button type="button" class="link auto-reset">Usar ${date(expected)} (${firstDueHint(f.plan.value)})</button>`;
        autoNote.querySelector(".auto-reset")?.addEventListener("click", () => {
          autoFirst = true;
          lastAutoInicio = f.inicio.value;
          lastAutoPlan = f.plan.value;
          setFirstDueValue(expected);
          f.oninput();
        });
      }
    };
    const firstTextInput = f.primera.closest(".date-field").querySelector("label input");
    const markManual = () => {
      if (editing) return;
      const expected = calcFirstDue(f.inicio.value, f.plan.value);
      if (f.primera.value && f.primera.value !== expected) autoFirst = false;
      syncAutoNote();
    };
    f.primera.addEventListener("change", markManual);
    firstTextInput?.addEventListener("input", markManual);

    f.oninput = () => {
      if (!ALLOWED_PLANS.has(f.plan.value)) f.plan.value = "monthly";
      q("#count").hidden = false;
      f.numero.min = 2;
      if (!f.numero.value || Number(f.numero.value) < 2) f.numero.value = 2;
      q("#due").textContent = "Fecha de la primera cuota";
      const installments = true;
      syncInterestHelp();
      if (!editing && autoFirst && (f.inicio.value !== lastAutoInicio || f.plan.value !== lastAutoPlan)) {
        const suggested = calcFirstDue(f.inicio.value, f.plan.value);
        if (suggested) {
          lastAutoInicio = f.inicio.value;
          lastAutoPlan = f.plan.value;
          setFirstDueValue(suggested);
        }
      }
      syncAutoNote();
      const first = f.primera.closest(".date-field").querySelector("label input");
      if (f.primera.value) first.setCustomValidity(
        f.primera.value <= f.inicio.value
          ? "Elige una fecha posterior al préstamo."
          : "",
      );

      const capital = Math.round(Number(f.capital.value || 0) * 100);
      const tasaBp = Math.round(Number(f.tasa.value || 0) * 100);
      const tipoInt = ["mensual", "anual"].includes(f.elements.tipo_interes.value) ? f.elements.tipo_interes.value : "mensual";
      const plazoCalc = plazoSugeridoMeses(f.plan.value, f.numero.value);
      const total = calcularTotalSimpleCents(capital, tasaBp, tipoInt, plazoCalc);
      const n = Number(f.numero.value);
      const invalid = editing && total < p.abonado;
      if (editing) f.capital.setCustomValidity(invalid ? "El total no puede ser menor que lo cobrado." : "");
      const interesLabel = `Interés ${tipoInt}`;
      const lines = [["Capital",capital],[interesLabel,total-capital],["Total por devolver",total]];
      if (editing && !invalid) lines.push(["Pagado",p.abonado],["Saldo",total-p.abonado]);
      const preview = q("#total");
      preview.innerHTML = lines.map(([title,value])=>
        `<span>${title}<b>${money(value)}</b></span>`).join("");
      if (invalid) preview.insertAdjacentHTML("beforeend","<strong>El total es menor que lo cobrado.</strong>");
      else if (installments && f.numero.validity.valid && total>0) {
        const low = Math.floor(total/n);
        preview.insertAdjacentHTML("beforeend",`<strong>${n} cuotas de ${money(low)}${total%n ? " a "+money(low+1) : ""}</strong>`);
      }
      q("#dates").innerHTML = "";
      if (f.primera.value && first.validity.valid && f.numero.validity.valid && f.capital.validity.valid && f.tasa.validity.valid) {
        const rows = Array.from({ length: n }, (_, i) => [
          i + 1,
          date(dueDate(f.primera.value, i, f.plan.value)),
          money(Math.floor(total / n) + Number(i < total % n)),
        ]);
        q("#dates").innerHTML =
          `<b>${installments ? n+" cuotas · Último vencimiento" : "Pago único"} ${rows.at(-1)[1]}</b>` +
          table("Cuota|Fecha acordada|Importe", rows);
      }
    };
    f.oninput();
    f._draft.setExtra(() => ({ autoFirst }));
    if (editing) {
      f.numero.value = p.numero;
      f.elements.tipo_interes.value = ["mensual", "anual"].includes(p.tipo_interes) ? p.tipo_interes : "mensual";
      if (draftToRestore && draftToRestore.path === "prestamos") {
        f._draft.restore(draftToRestore);
        showToast("Borrador restaurado", "info", 2600);
      } else {
        f._draft.arm();
      }
      f.oninput();
    } else {
      const wizard = loanSteps(f, {
        onStep: (s) => f._draft.setStep(s),
      });
      if (draftToRestore && draftToRestore.path === "prestamos") {
        restoringDraft = true;
        if (typeof draftToRestore.extra?.autoFirst === "boolean") {
          autoFirst = draftToRestore.extra.autoFirst;
        }
        const savedClientId = Number(draftToRestore.values?.cliente);
        if (savedClientId) {
          const matchedClient = client(savedClientId);
          if (matchedClient) {
            f.elements.cliente.value = String(matchedClient.id);
            const combo = f.querySelector('[role="combobox"]');
            if (combo) {
              combo.value = matchedClient.nombre + " · " + matchedClient.documento;
              combo.setCustomValidity("");
            }
          }
        }
        restoreFormFields(f, draftToRestore.values, { skip: ["cliente", "notificar"] });
        if (!["mensual", "anual"].includes(f.elements.tipo_interes.value)) f.elements.tipo_interes.value = "mensual";
        f.plan.value = safePlan(f.plan.value);
        q("#count").hidden = false;
        f.numero.min = 2;
        if (!f.numero.value || Number(f.numero.value) < 2) f.numero.value = 2;
        q("#due").textContent = "Fecha de la primera cuota";
        if (draftToRestore.values?.primera) {
          lastAutoInicio = f.inicio.value;
          lastAutoPlan = f.plan.value;
        }
        restoringDraft = false;
        f.oninput();
        const targetStep = Number(draftToRestore.step) || 0;
        wizard.show(targetStep, false);
        if (targetStep === 3 && f.elements.notificar && "notificar" in (draftToRestore.values || {})) {
          f.elements.notificar.checked = Boolean(draftToRestore.values.notificar);
        }
        f._draft.restore({ ...draftToRestore, values: {} });
        if (draftToRestore.values && "notificar" in draftToRestore.values && f.elements.notificar) {
          f.elements.notificar.checked = Boolean(draftToRestore.values.notificar);
        }
        showToast("Borrador restaurado", "info", 2600);
      } else {
        f._draft.arm();
      }
    }
  }
  if (a === "pagar") {
    form(
      "Registrar pago · " + date(p.inicio),
      "pagos",
      `<p><b>${esc(client(p.cliente).nombre)}</b> · Falta pagar ${money(p.saldo)}. Puedes registrar un pago parcial.</p>` +
        input(
          `Importe (BOB)`,
          "importe",
          "number",
          amount +
            ` max="${p.saldo / 100}" value="${p.cuotas.find((c) => c.saldo).saldo / 100}"`,
        ) +
        input(
          "Fecha",
          "fecha",
          "date",
          `required min="${p.inicio}" max="${today}" value="${today}"`,
        ) +
        '<label class="wide">Nota (opcional)<input name="nota" maxlength="240" placeholder="Ej. Abono en efectivo"></label>' +
        notifyOptionHtml(client(p.cliente), "Enviar comprobante de pago por correo"),
      id,
    );
    const f = dlg.querySelector("form");
    if (draftToRestore && draftToRestore.path === "pagos") {
      f._draft.restore(draftToRestore);
      showToast("Borrador restaurado", "info", 2600);
    } else {
      f._draft.arm();
    }
  }
}

function restorePersistedModal() {
  const draft = readStore(DRAFT_KEY);
  if (draft && typeof draft === "object" && draft.action) {
    const id = Number(draft.id) || 0;
    const recId = Number(draft.recordId) || 0;
    if (draft.action === "nuevo") {
      handleAction("nuevo", 0, draft);
      return;
    }
    if (draft.action === "editar-cliente" && client(recId || id)) {
      handleAction("editar-cliente", recId || id, draft);
      return;
    }
    if (draft.action === "crear") {
      handleAction("crear", id, draft);
      return;
    }
    if (draft.action === "editar-prestamo" && data.prestamos.some(x => x.id === (recId || id))) {
      handleAction("editar-prestamo", recId || id, draft);
      return;
    }
    if (draft.action === "pagar" && data.prestamos.some(x => x.id === id && x.saldo)) {
      handleAction("pagar", id, draft);
      return;
    }
    if (draft.action === "editar-pago" && data.prestamos.some(l => l.pagos.some(x => x.id === recId))) {
      handleAction("editar-pago", recId, draft);
      return;
    }
    clearDraft();
  }
  const vm = readStore(MODAL_KEY);
  if (vm && typeof vm === "object" && vm.action) {
    const id = Number(vm.id) || 0;
    if (vm.action === "ficha" && client(id)) return profile(client(id));
    if (vm.action === "libro" && client(id)) return kardex(client(id));
    if (vm.action === "ver" && data.prestamos.some(x => x.id === id)) return detail(data.prestamos.find(x => x.id === id));
    if (vm.action === "kardex" && data.prestamos.some(x => x.id === id)) {
      const loan = data.prestamos.find(x => x.id === id);
      return kardex(client(loan.cliente), loan);
    }
    clearModalState();
  }
}
let correoValido, errorCorreo, errorAcceso, sugerirCorreo, errorCorreoDominio, camposCliente, validarFormularioCliente, parsearUbicacionMaps, actividadesSugeridas, erroresDuplicadosCliente, downloadXlsx, abrirSelectorMapa, EXPLICACIONES_INTERES, etiquetaTipoInteres, plazoSugeridoMeses, parsePlazoCent, formatPlazoMeses, calcularTotalSimpleCents, resumenInteres;
Promise.all([import("/calendario.mjs"), import("/correo.mjs"), import("/cliente.mjs"), import("/excel.mjs"), import("/mapa.mjs"), import("/interes.mjs")]).then(([module, correo, cliente, excel, mapa, interes]) => {
    ({ EXPLICACIONES_INTERES, etiquetaTipoInteres, plazoSugeridoMeses, parsePlazoCent, formatPlazoMeses, calcularTotalSimpleCents, resumenInteres } = interes);
    ({ downloadXlsx } = excel);
    ({ abrirSelectorMapa } = mapa);
    ({ camposCliente, validarFormularioCliente, parsearUbicacionMaps, actividadesSugeridas, erroresDuplicadosCliente } = cliente);
    ({ correoValido, errorCorreo, errorAcceso, sugerirCorreo, errorCorreoDominio } = correo);
    ({ dueDate, addDays } = module);
    const route = () => {
      if (!document.body.classList.contains("locked")) return;
      if (q("#login[aria-busy]")) {
        history.replaceState(null, "", "#acceso");
        return;
      }
      window.scrollTo(0, 0);
      const session = sessionStorage.getItem("carteraSession");
      const invite = location.hash.startsWith("#invitacion=");
      const forgot = location.hash === "#recuperar";
      const landing = !invite && !forgot && !session && location.hash !== "#acceso";
      document.title = landing ? "Préstamos Moralba" : forgot || invite ? "Contraseña · Préstamos Moralba" : "Acceso · Préstamos Moralba";
      document.body.classList.toggle("welcome", landing);
      if (landing) return presentation();
      if (forgot) return requestRecovery();
      if (invite) {
        const token = location.hash.slice("#invitacion=".length);
        history.replaceState(null, "", "#acceso");
        return recovery(token, true);
      }
      realAccess().catch(startupError);
    };
    window.addEventListener("hashchange", route);
    route();
  }).catch(startupError);

function ledgerGraphic() {
  const lines = Array.from(
    { length: 28 },
    (_, i) =>
      `<path d="M0 ${255 + i * 3} C190 ${420 + i * 4} 330 ${-60 + i * 10} 610 ${110 + i * 6}"/>`,
  ).join("");
  return `<svg class="ledger" viewBox="0 0 600 420" fill="none" aria-hidden="true">
 <defs>
   <linearGradient id="m-card-back" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#0d6ec2"/><stop offset="100%" stop-color="#062859"/></linearGradient>
   <linearGradient id="m-bar" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="#0d6ec2"/><stop offset="100%" stop-color="#f27c1e"/></linearGradient>
   <linearGradient id="m-badge" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#f5923e"/><stop offset="100%" stop-color="#d85c00"/></linearGradient>
   <filter id="m-shadow" x="-12%" y="-12%" width="128%" height="132%"><feDropShadow dx="0" dy="18" stdDeviation="16" flood-color="#062859" flood-opacity="0.16"/></filter>
 </defs>
 <g stroke="#1b82d6" stroke-opacity=".16">${lines}</g>
 <g transform="rotate(-11 305 206)"><rect x="166" y="52" width="252" height="308" rx="28" fill="url(#m-card-back)" stroke="#2f8edf" stroke-opacity=".55"/></g>
 <g transform="rotate(6 316 202)" filter="url(#m-shadow)">
   <rect x="194" y="46" width="250" height="304" rx="24" fill="#ffffff" stroke="#d5e2f0"/>
   <rect x="224" y="76" width="48" height="48" rx="14" fill="url(#m-card-back)"/>
   <path d="M238 112V99m10 13V93m10 19V86" stroke="#ffffff" stroke-width="5" stroke-linecap="round"/>
   <path d="M290 93h108" stroke="#062859" stroke-width="11" stroke-linecap="round"/>
   <path d="M290 112h66" stroke="#9ab4d2" stroke-width="7" stroke-linecap="round"/>
   <rect x="226" y="146" width="186" height="10" rx="5" fill="#e6eff8"/>
   <rect x="226" y="146" width="132" height="10" rx="5" fill="url(#m-bar)"/>
   <g stroke-linecap="round" stroke-width="9" stroke="#cbd9e8">${[196, 240, 284].map((y, idx) => `<path d="M272 ${y}h${idx === 1 ? 82 : 104}"/><circle cx="242" cy="${y}" r="13" fill="${idx === 2 ? "#fef0e4" : "#e6f2fc"}" stroke="none"/><path d="M236 ${y}l4 4 8-9" stroke="${idx === 2 ? "#ea6a08" : "#0d6ec2"}" stroke-width="3" fill="none"/>`).join("")}</g>
 </g>
 <g filter="url(#m-shadow)">
   <circle cx="424" cy="304" r="56" fill="#062859"/>
   <circle cx="424" cy="304" r="47" fill="url(#m-badge)"/>
   <path d="m402 304 15 15 30-33" stroke="#ffffff" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>
 </g>
 </svg>`;
}
function presentation() {
  const sections = [
    [
      "clientes",
      "Clientes",
      "Fichas completas con ubicación en Google Maps, correo e historial de cada persona.",
    ],
    [
      "inicio",
      "Préstamos",
      "Capital, intereses y cronograma de cuotas claros antes y después de guardar.",
    ],
    [
      "pagos",
      "Pagos",
      "Abonos parciales o totales en BOB con comprobantes automáticos por correo.",
    ],
  ];
  const checkDot = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
  main.innerHTML = `<section class="welcome-panel">
 <div class="welcome-top">
   <strong class="brand-slot"><img class="brand-logo logo-for-light" src="/logo-moralba.png" alt="Préstamos Moralba — Tu mejor elección" width="560" height="350"><img class="brand-logo logo-for-dark" src="/logo-moralba-dark.png" alt="" aria-hidden="true" width="560" height="350"></strong>
   <span class="private-pill"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3"/></svg>Acceso privado</span>
   ${themeButton()}
 </div>
 <div class="welcome-hero">
   <div class="hero-copy">
     <span class="hero-eyebrow"><i aria-hidden="true"></i>Gestión de cartera · Bolivia</span>
     <h1>Tus préstamos,<br><em>en orden.</em></h1>
     <p>Organiza clientes, préstamos, pagos y comprobantes en un solo lugar. Las prestamistas comparten los mismos saldos y vencimientos en tiempo real.</p>
     <div class="hero-cta-row">
       <a class="enter" href="#acceso">Ingresar ${icon("arrow")}</a>
       <a class="hero-secondary" href="#steps-title">Cómo funciona</a>
     </div>
     <ul class="hero-trust" aria-label="Características principales">
       <li>${checkDot}Control exacto en BOB</li>
       <li>${checkDot}Correos automáticos</li>
       <li>${checkDot}Excel, PDF y Maps</li>
     </ul>
   </div>
   ${ledgerGraphic()}
 </div>
 <div class="welcome-features welcome-cards-top">${sections.map(([key, name, desc]) => `<article><span>${icon(key)}</span><div><h2>${name}</h2><p>${desc}</p></div></article>`).join("")}</div>
 </section>
 <section class="guide" aria-labelledby="steps-title">
   <div class="guide-head">
     <span class="guide-kicker">Flujo simple</span>
     <h2 id="steps-title">Cómo se organizan los préstamos</h2>
     <p>Tres pasos claros para llevar el control completo sin hojas sueltas.</p>
   </div>
   <ol class="steps pro-steps">
     <li><h3>Registra al cliente</h3><p>Carga su cédula, vencimiento, domicilio, negocio, correo y ubicación opcional en Google Maps.</p></li>
     <li><h3>Anota lo acordado</h3><p>Define el capital en BOB, interés y fecha de entrega. Elige cuotas semanales, quincenales o mensuales y revisa el cronograma.</p></li>
     <li><h3>Registra cada pago</h3><p>Ingresa cada abono y envía su comprobante al instante. Ambas cuentas ven el mismo saldo actualizado.</p></li>
   </ol>
 </section>
 <section class="guide" aria-labelledby="overview-title">
   <div class="guide-head">
     <span class="guide-kicker">Transparencia total</span>
     <h2 id="overview-title">Todo claro en un solo lugar</h2>
   </div>
   <div class="welcome-features welcome-cards-bottom">
     <article><span>${icon("resumen")}</span><div><h3>Capital e interés acordado</h3><p>El total a devolver suma el capital prestado y el interés pactado con cálculo exacto.</p></div></article>
     <article><span>${icon("clock")}</span><div><h3>Fechas y vencimientos</h3><p>Consulta al instante qué cuotas vencen pronto, cuáles están pendientes o atrasadas.</p></div></article>
     <article><span>${icon("auditoria")}</span><div><h3>Historial y auditoría</h3><p>Revisa el Kardex por persona, descarga Excel o PDF y consulta cada cambio registrado.</p></div></article>
   </div>
 </section>
 <footer class="welcome-footer">
   <div class="welcome-footer-brand">
     <img class="brand-logo logo-for-light" src="/logo-moralba.png" alt="Préstamos Moralba" width="560" height="350">
     <img class="brand-logo logo-for-dark" src="/logo-moralba-dark.png" alt="" aria-hidden="true" width="560" height="350">
     <span>Tu mejor elección · Sistema privado de gestión de préstamos</span>
   </div>
   <small>Acceso exclusivo para administradoras autorizadas</small>
 </footer>`;
}
function accessCard() {
  const svg = (path) =>
    `<svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.7">${path}</svg>`;
  const keyhole = svg(
    '<rect x="4.5" y="10" width="15" height="11" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3"/>',
  );
  const mail = svg(
    '<rect x="2" y="4" width="20" height="16" rx="3"/><path d="m3 6 9 7 9-7"/>',
  );
  const waves = Array.from(
    { length: 34 },
    (_, i) =>
      `<path d="M-10 ${100 + i * 5} C 215 ${-90 + i * 9} 345 ${350 + i * 2} 765 ${24 + i * 5}"/>`,
  ).join("");
  const features = [
    [
      "clientes",
      "Clientes",
      "Consulta los datos y el historial de cada persona.",
    ],
    [
      "inicio",
      "Préstamos y fechas",
      "Revisa los acuerdos, las cuotas y sus vencimientos.",
    ],
    [
      "pagos",
      "Pagos y saldos",
      "Registra abonos y consulta cuánto queda por cobrar.",
    ],
  ];
  main.innerHTML = `<section class="login">
  <div class="intro">
    <strong class="brand-slot"><img class="brand-logo logo-for-light" src="/logo-moralba.png" alt="Préstamos Moralba — Tu mejor elección" width="560" height="350"><img class="brand-logo logo-for-dark" src="/logo-moralba-dark.png" alt="" aria-hidden="true" width="560" height="350"></strong>
    <div class="intro-copy"><span class="eyebrow">GESTIÓN PERSONAL DE PRÉSTAMOS</span>
      <h2>Tus préstamos, <em>ordenados y bajo control</em></h2>
      <p>Las prestamistas pueden organizar clientes, préstamos y pagos en un solo lugar.</p>
    </div>
    <ul class="intro-blocks">${features.map(([key, title, desc]) => `<li><span>${icon(key)}</span><div><b>${title}</b><p>${desc}</p></div></li>`).join("")}</ul>
    <svg class="access-waves" viewBox="0 0 750 300" preserveAspectRatio="none" aria-hidden="true" fill="none" stroke="currentColor">${waves}</svg>
  </div>
  <div class="access-side">
    <div class="access-tools"><a href="#" class="back-home">${icon("arrow")} Volver al inicio</a>${themeButton()}</div>
    <div class="access-card">
      <div class="access-mobile-logo">
        <img class="brand-logo logo-for-light" src="/logo-moralba.png" alt="Préstamos Moralba — Tu mejor elección" width="560" height="350">
        <img class="brand-logo logo-for-dark" src="/logo-moralba-dark.png" alt="" aria-hidden="true" width="560" height="350">
      </div>
      <div class="access-symbol">${keyhole}</div>
      <h1>Te damos la bienvenida</h1>
      <p id="access-help">Si es tu primer ingreso, usa la contraseña temporal.</p>
      <form id="login">
        <div id="email-field"><label for="account">Correo electrónico</label>
        <div class="entry">${mail}<input id="account" required autocapitalize="none" spellcheck="false" type="email" name="email" autocomplete="username" placeholder="Tu correo electrónico"></div></div>
        <div id="password-field"><label for="pass">Contraseña</label>
        <div class="entry">${keyhole}<input id="pass" name="password" type="password" placeholder="Tu contraseña" required autocomplete="current-password">
</div></div>
        <a class="forgot" href="#recuperar">¿Olvidaste tu contraseña?</a>
        <aside role="alert"></aside><button type="submit" class="primary">Ingresar ${icon("arrow")}</button>
      </form>
    </div>
  </div>
  </section>`;
  return q("#login");
}
function passwordRules(form, pass, confirmation) {
  form.noValidate = true;
  pass.minLength = 8;
  const warning = document.createElement("div");
  warning.id = "password-error";
  warning.setAttribute("role","alert");
  pass.setAttribute("aria-describedby",warning.id);
  (pass.closest(".entry, .password-entry") || pass).after(warning);
  if (form.elements.actual) addPasswordToggle(form.elements.actual, "contraseña actual");
  addPasswordToggle(pass, "nueva contraseña");
  addPasswordToggle(confirmation, "confirmación de contraseña");
  function validate() {
    const short = Array.from(pass.value).length < 8;
    warning.textContent = short ? "La contraseña debe tener al menos 8 caracteres" : "";
    pass.setAttribute("aria-invalid",String(short));
    if (!confirmation.dataset.blockedPaste) confirmation.setCustomValidity(confirmation.value === pass.value ? "" : "Las contraseñas no coinciden.");
    return !short;
  }
  pass.addEventListener("blur",validate);
  form.addEventListener("input", () => {
    if (pass.value || warning.textContent) validate();
  });
  return () => {
    if (!validate()) { pass.focus(); return false; }
    return form.reportValidity();
  };
}

function changeEmail(pendingEmail = "", step = "solicitar") {
  const currentEmail = data.cuenta?.correo || "";
  if (step === "confirmar") {
    modal("Verifica tu nuevo correo", `<form>
      <p class="wide">Enviamos un código de 6 dígitos a <strong>${esc(pendingEmail)}</strong>. Ingrésalo para completar el cambio.</p>
      <div class="wide client-field">
        <label for="email-otp">Código de verificación</label>
        <div class="entry"><input id="email-otp" name="codigo" type="text" inputmode="numeric"
          autocomplete="one-time-code" required maxlength="6" pattern="[0-9]{6}" placeholder="––––––" aria-describedby="email-otp-error"></div>
      </div>
      <aside id="email-otp-error" role="alert"></aside>
      <div class="actions wide">
        <button type="button" class="change-email-back">Cambiar correo</button>
        <button type="submit" class="primary">Confirmar correo</button>
      </div></form>`);
    const form = dlg.querySelector("form");
    const code = form.elements.codigo;
    const submit = form.querySelector("[type=submit]");
    const alert = form.querySelector("aside");
    let busy = false;
    const syncSubmit = () => {
      submit.disabled = busy || !/^[0-9]{6}$/.test(code.value);
    };
    setupOtpField(code, () => {
      code.removeAttribute("aria-invalid");
      alert.textContent = "";
      syncSubmit();
    });
    form.querySelector(".change-email-back").onclick = () => changeEmail(pendingEmail, "solicitar");
    code.focus({preventScroll:true});
    form.onsubmit = async e => {
      e.preventDefault();
      if (busy || !/^[0-9]{6}$/.test(code.value)) {
        alert.textContent = "Ingresa los seis dígitos del código.";
        code.setAttribute("aria-invalid", "true");
        code.focus();
        syncSubmit();
        return;
      }
      busy = code.readOnly = true;
      syncSubmit();
      alert.textContent = "";
      submit.textContent = "Verificando…";
      try {
        const result = await postAccount("/cambiar-correo", {
          accion: "confirmar",
          correo: pendingEmail,
          codigo: code.value,
        });
        if (!result.completado) {
          alert.textContent = result.mensaje;
          code.focus();
          return;
        }
        if (result.session) {
          sessionStorage.setItem("carteraSession", result.session);
          delete result.session;
        }
        data = result;
        render();
        modal("Correo actualizado", `<p>Ahora ingresarás con <strong>${esc(data.cuenta?.correo || pendingEmail)}</strong>.</p>`);
      } catch (err) {
        alert.textContent = userMessage(err);
        code.setAttribute("aria-invalid", "true");
        code.focus();
        code.select();
      } finally {
        busy = code.readOnly = false;
        submit.textContent = "Confirmar correo";
        syncSubmit();
      }
    };
    return;
  }
  modal("Cambiar correo", `<form>
    <p class="wide">Correo actual: <strong>${esc(currentEmail || "—")}</strong>. Te enviaremos un código de seis dígitos al nuevo correo para confirmar que es tuyo.</p>
    <div class="wide">
      <label for="email-actual">Contraseña actual</label>
      <div class="password-entry"><input id="email-actual" name="actual" type="password" required autocomplete="current-password"></div>
    </div>
    <div class="wide client-field" id="new-email-wrap">
      <label for="email-nuevo">Nuevo correo electrónico</label>
      <input id="email-nuevo" name="correo" type="email" required autocomplete="off" autocapitalize="none" spellcheck="false" value="${esc(pendingEmail)}" placeholder="nuevo@correo.com">
    </div>
    <div class="wide client-field">
      <label for="email-repetir">Confirma el nuevo correo</label>
      <input id="email-repetir" name="repetir" type="email" required autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="Repite el nuevo correo">
    </div>
    <aside role="alert"></aside>
    <button type="submit" class="primary">Enviar código</button></form>`);
  const form = dlg.querySelector("form");
  const fields = form.elements;
  const alert = form.querySelector("aside");
  const submit = form.querySelector("[type=submit]");
  addPasswordToggle(fields.actual, "contraseña actual");
  const validateNew = validateEmailField(fields.correo, form.querySelector("#new-email-wrap"), { bloquearTypo: true, verificarDominio: true });
  preventSpaces(fields.repetir, fields.repetir.parentElement);
  dlg.addEventListener("close", () => form.reset(), {once:true});
  form.onsubmit = async e => {
    e.preventDefault();
    if (submit.disabled) return;
    alert.textContent = "";
    if (!fields.actual.value) {
      alert.textContent = "Ingresa tu contraseña actual.";
      fields.actual.focus();
      return;
    }
    if (!validateNew()) return;
    const nuevo = fields.correo.value.trim().toLowerCase();
    const repetir = fields.repetir.value.trim().toLowerCase();
    if (nuevo === currentEmail.toLowerCase()) {
      alert.textContent = "El nuevo correo debe ser diferente al actual.";
      fields.correo.focus();
      return;
    }
    if (nuevo !== repetir) {
      alert.textContent = "Los correos electrónicos no coinciden.";
      fields.repetir.focus();
      return;
    }
    submit.disabled = true;
    submit.textContent = "Enviando…";
    try {
      const result = await postAccount("/cambiar-correo", {
        accion: "solicitar",
        actual: fields.actual.value,
        correo: nuevo,
      });
      form.reset();
      changeEmail(result.correo || nuevo, "confirmar");
    } catch (err) {
      alert.textContent = userMessage(err);
    } finally {
      submit.disabled = false;
      submit.textContent = "Enviar código";
    }
  };
}

function changePassword() {
  modal("Cambiar contraseña", `<form>
    ${[["actual","Contraseña actual"], ["password","Nueva contraseña"], ["repetir","Confirma la nueva contraseña"]]
      .map(([name,label]) => `<div class="wide">
        <label for="change-${name}">${label}</label>
        <div class="password-entry"><input id="change-${name}" name="${name}" type="password" required autocomplete="${name === "actual" ? "current-password" : "new-password"}"></div>
      </div>`).join("")}
    <aside role="alert"></aside><button type="submit" class="primary">Guardar contraseña</button></form>`);
  const form = dlg.querySelector("form");
  const fields = form.elements;
  const valid = passwordRules(form, fields.password, fields.repetir);
  dlg.addEventListener("close", () => form.reset(), {once:true});
  form.onsubmit = async e => {
    e.preventDefault();
    const button = form.querySelector("[type=submit]");
    const alert = form.querySelector("aside");
    alert.textContent = "";
    if (button.disabled || !valid()) return;
    button.disabled = true;
    try {
      await postAccount("/cambiar-clave", {actual:fields.actual.value,password:fields.password.value});
      if (dlg.open && form.isConnected)
        modal("Contraseña actualizada", "<p>Usa tu nueva contraseña la próxima vez que ingreses.</p>");
    } catch (err) { alert.textContent = userMessage(err); }
    finally { form.reset(); button.disabled = false; }
  };
}

async function recoveryRequest(fields) {
  const response = await fetch("/recuperar", {
    method:"POST", headers:{"Content-Type":"application/json"},
    body:JSON.stringify(fields),
  });
  const result = await response.json();
  if (!response.ok) throw Error(result.error || "No se pudo completar la solicitud.");
  return result;
}

function setupOtpField(field, onChange) {
  const max = 6;
  field.type = "text";
  field.inputMode = "numeric";
  field.autocomplete = "one-time-code";
  field.maxLength = max;
  field.pattern = "[0-9]{6}";
  function sanitize() {
    const pos = field.selectionStart ?? field.value.length;
    const before = field.value;
    const clean = before.replace(/[^0-9]/g, "").slice(0, max);
    if (clean !== before) {
      field.value = clean;
      if (document.activeElement === field) {
        const cursor = Math.min(before.slice(0, pos).replace(/[^0-9]/g, "").length, clean.length);
        field.setSelectionRange(cursor, cursor);
      }
    }
    onChange?.();
  }
  function check(event, text, trim = false) {
    if (typeof text !== "string" || !text) return;
    const value = trim ? text.trim() : text;
    const start = field.selectionStart ?? field.value.length;
    const end = field.selectionEnd ?? start;
    const nextLength = field.value.length - (end - start) + value.length;
    if (!value || nextLength > max || /[^0-9]/.test(value)) {
      event.preventDefault();
      return;
    }
    if (value !== text && event.cancelable) {
      event.preventDefault();
      field.setRangeText(value, start, end, "end");
      field.dispatchEvent(new Event("input", {bubbles:true}));
    }
  }
  field.addEventListener("paste", e => check(e, e.clipboardData?.getData("text/plain"), true));
  field.addEventListener("drop", e => check(e, e.dataTransfer?.getData("text/plain"), true));
  field.addEventListener("beforeinput", e => {
    if (e.isComposing || e.inputType?.startsWith("delete")) return;
    const fromTransfer = e.inputType === "insertFromPaste" || e.inputType === "insertFromDrop";
    check(e, e.data ?? e.dataTransfer?.getData("text/plain"), fromTransfer);
  });
  field.addEventListener("input", sanitize);
  field.addEventListener("compositionend", sanitize);
  onChange?.();
}

function requestRecovery(previous = "", sent = false) {
  const form = accessCard();
  const title = q(".access-card h1");
  const help = q("#access-help");
  const submit = form.querySelector("[type=submit]");
  const alert = form.querySelector("aside");
  q(".forgot").remove();
  q("#password-field").remove();
  form.insertAdjacentHTML("afterend", '<a class="return-login" href="#acceso">Volver a iniciar sesión</a>');
  title.textContent = sent ? "Verifica tu correo" : "Recuperar acceso";
  help.textContent = sent
    ? "Si existe una cuenta para " + previous + ", recibirás un código de seis dígitos. Revisa también el correo no deseado."
    : "Escribe el correo de tu cuenta para recibir un código de seis dígitos.";
  submit.textContent = sent ? "Verificar código" : "Enviar código";
  let busy = false;
  let syncSubmit = () => { submit.disabled = busy; };
  let validate;
  if (!sent) {
    const email = form.elements.email;
    email.value = previous;
    validate = validateEmailField(email, q("#email-field"));
    email.addEventListener("input", () => {alert.textContent = "";});
    email.focus({preventScroll:true});
  } else {
    q("#email-field").innerHTML = `<label for="otp">Código de verificación</label>
      <div class="entry"><input id="otp" name="codigo" type="text" inputmode="numeric"
        autocomplete="one-time-code" required maxlength="6" pattern="[0-9]{6}" placeholder="––––––" aria-describedby="otp-error"></div>`;
    alert.id = "otp-error";
    const code = form.elements.codigo;
    form.noValidate = true;
    form.insertAdjacentHTML("beforeend", `<div class="recovery-options">
      <button type="button" id="resend">Reenviar código</button>
      <button type="button" id="change-email">Cambiar correo</button></div>
      <small role="status"></small>`);
    const resend = q("#resend");
    const status = form.querySelector("[role=status]");
    syncSubmit = () => {
      submit.disabled = busy || !/^[0-9]{6}$/.test(code.value);
    };
    validate = () => {
      if (/^[0-9]{6}$/.test(code.value)) return true;
      alert.textContent = "Ingresa los seis dígitos del código.";
      code.setAttribute("aria-invalid","true");
      code.focus();
      syncSubmit();
      return false;
    };
    setupOtpField(code, () => {
      status.textContent = "";
      code.removeAttribute("aria-invalid");
      alert.textContent = "";
      syncSubmit();
    });
    code.focus({preventScroll:true});
    q("#change-email").onclick = () => requestRecovery(previous);
    function cooldown() {
      const until = Date.now() + 60000;
      resend.disabled = true;
      const tick = () => {
        if (!resend.isConnected) return;
        const seconds = Math.ceil((until-Date.now())/1000);
        resend.textContent = seconds > 0 ? "Reenviar en " + seconds + " s" : "Reenviar código";
        if (seconds > 0) setTimeout(tick,1000);
        else resend.disabled = false;
      };
      tick();
    }
    cooldown();
    resend.onclick = async () => {
      if (busy || resend.disabled) return;
      busy = code.readOnly = resend.disabled = true;
      syncSubmit();
      alert.textContent = "";
      status.textContent = "Solicitando otro código…";
      try {
        await recoveryRequest({accion:"enviar",email:previous});
        status.textContent = "Revisa tu correo y usa el código más reciente.";
        code.value = "";
        code.removeAttribute("aria-invalid");
        if (form.isConnected) code.focus();
      } catch (err) {
        status.textContent = "";
        alert.textContent = userMessage(err);
      } finally {
        busy = code.readOnly = false;
        syncSubmit();
        cooldown();
      }
    };
  }
  form.onsubmit = async e => {
    e.preventDefault();
    if (busy || !validate()) return;
    const email = sent ? previous : form.elements.email.value;
    const input = sent ? form.elements.codigo : form.elements.email;
    busy = input.readOnly = true;
    syncSubmit();
    if (sent) form.querySelector("[role=status]").textContent = "";
    alert.textContent = "";
    submit.textContent = sent ? "Verificando…" : "Enviando…";
    try {
      const result = await recoveryRequest(sent
        ? {accion:"verificar",email,codigo:input.value}
        : {accion:"enviar",email});
      if (!form.isConnected) return;
      if (!sent) return requestRecovery(email,true);
      if (!/^[A-Za-z0-9_-]{43,7000}$/.test(result.permiso || "")) throw Error("No se pudo verificar el código.");
      input.value = "";
      recovery(null,false,null,result.permiso);
      q("#pass").focus({preventScroll:true});
    } catch (err) {
      alert.textContent = userMessage(err);
      if (sent && form.isConnected) {
        input.setAttribute("aria-invalid","true");
        input.readOnly = false;
        input.focus();
        input.select();
      }
    } finally {
      busy = input.readOnly = false;
      submit.textContent = sent ? "Verificar código" : "Enviar código";
      syncSubmit();
    }
  };
}

function recovery(token, invite, first = null, permiso = null) {
  if (!invite && !permiso) return requestRecovery();
  const form = accessCard();
  const title = q(".access-card h1"),
    help = q("#access-help"),
    submit = form.querySelector("[type=submit]");
  q(".forgot").remove();
  title.textContent = first ? "Primer ingreso" : invite ? "Crea tu cuenta" : "Nueva contraseña";
  help.textContent = first ? "Escribe tu nombre y crea una contraseña personal de al menos 8 caracteres para " + first.email : invite ? "Escribe tu nombre y elige una contraseña de al menos 8 caracteres." : "Código verificado. Tienes 5 minutos para crear una contraseña de al menos 8 caracteres sin espacios.";
  if (invite) q("#email-field").innerHTML = '<label for="nombre">Tu nombre</label><div class="entry"><input id="nombre" name="nombre" required minlength="2" maxlength="80" autocomplete="name" placeholder="Nombre y apellido"></div>';
  else q("#email-field").remove();
  q("#pass").autocomplete = "new-password";
  q("#password-field").insertAdjacentHTML("afterend",
    '<div><label for="confirm">Confirma la contraseña</label><div class="entry"><input id="confirm" type="password" required autocomplete="new-password" placeholder="Repite tu contraseña"></div></div>');
  const valid = passwordRules(form, q("#pass"), q("#confirm"));
  q("#pass").placeholder = "Nueva contraseña";
  q("#password-field label").textContent = "Nueva contraseña";
  submit.textContent = invite ? "Crear contraseña" : "Guardar contraseña";
  form.insertAdjacentHTML(
    "afterend",
    '<a class="return-login" href="#acceso">Volver a iniciar sesión</a>',
  );
  const back = q(".return-login");
  back.onclick = (e) => {
    if (location.hash === "#acceso") {
      e.preventDefault();
      location.reload();
    }
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (submit.disabled || !valid()) return;
    submit.disabled = true;
    const alert = form.querySelector("aside");
    alert.textContent = "";
    try {
      const res = await fetch(invite ? "/invitacion" : "/recuperar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(permiso
          ? {accion:"guardar",permiso,password:form.elements.password.value}
          : { nombre: form.elements.nombre?.value.trim(), password: form.elements.password.value, token, ...first }),
      });
      const result = await res.json();
      if (!res.ok) {
        alert.textContent = result.error;
        const name = form.elements.nombre?.value;
        form.reset();
        if (form.elements.nombre) form.elements.nombre.value = name;
        if (permiso) {
          if (result.codigo === "same_password" && /^[A-Za-z0-9_-]{43,7000}$/.test(result.permiso || "")) {
            permiso = result.permiso;
            q("#pass").focus();
            return;
          }
          if (result.requiereCodigo) {
            const retry = document.createElement("button");
            retry.type = "button";
            retry.className = "return-login";
            retry.textContent = "Solicitar otro código";
            retry.onclick = () => requestRecovery();
            form.querySelectorAll("input").forEach(input => { input.disabled = true; });
            submit.hidden = true;
            alert.append(" ",retry);
            return;
          }
          q("#pass").focus();
        }
        return;
      }
      first = permiso = null;
      form.reset();
      form.remove();
      title.textContent = invite ? "Contraseña creada" : "Contraseña actualizada";
      help.textContent = invite
        ? "Tu acceso está activo. Entra con tu correo y tu nueva contraseña."
        : "Inicia sesión con tu correo y tu nueva contraseña.";
      back.focus();
    } catch {
      alert.textContent =
        "No se pudo conectar. Revisa tu conexión e inténtalo de nuevo.";
    } finally {
      submit.disabled = false;
    }
  };
}
async function api(path, options = {}) {
  const token = sessionStorage.getItem("carteraSession");
  const response = await fetch(path, {
    ...options,
    headers: { ...options.headers, authorization: "Bearer " + token },
  });
  if ([401, 403].includes(response.status)) {
    clearSession();
    location.reload();
  }
  return response;
}
function addPasswordToggle(input, description = "contraseña") {
  if (!input.readOnly) preventSpaces(input, input.parentElement.parentElement);
  const button = document.createElement("button");
  button.type = "button";
  button.className = "password-toggle";
  button.setAttribute("aria-controls", input.id);
  const update = () => {
    const visible = input.type === "text";
    const label = (visible ? "Ocultar " : "Mostrar ") + description;
    button.setAttribute("aria-label", label);
    button.title = label;
    button.innerHTML = `<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24"
      fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
      ${visible
        ? '<path d="M3 3l18 18M9.5 5.3A11 11 0 0 1 12 5c6.5 0 10 7 10 7s-1 2-3.2 4M6 6.8C3.4 8.8 2 12 2 12s3.5 7 10 7c1.9 0 3.5-.5 5-1.4M10 10a3 3 0 0 0 4 4"/>'
        : '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>'}
    </svg>`;
  };
  button.onclick = () => {
    input.type = input.type === "password" ? "text" : "password";
    update();
  };
  update();
  input.after(button);
  input.form?.addEventListener("reset", () => {
    input.type = "password";
    update();
  });
}

async function realAccess() {
  if (sessionStorage.getItem("carteraSession")) {
    try {
      const response = await api("/datos", {signal:AbortSignal.timeout(18000)});
      if (!response.ok) throw Error();
      const result = await response.json();
      const ui = readUiState();
      const saved = ui.page || sessionStorage.getItem("cartera.page");
      if (canOpen(saved, result)) page = saved;
      const status = ui.filter || sessionStorage.getItem("cartera.filter");
      if (page === "inicio" && ["Al día","Atrasado","Pagado"].includes(status)) filter = status;
      if (typeof ui.term === "string") term = ui.term;
      if (["Próximas","Atrasadas","Pagadas"].includes(ui.dueGroup)) dueGroup = ui.dueGroup;
      if (ui.auditFilters && typeof ui.auditFilters === "object") {
        for (const k of Object.keys(auditFilters)) {
          if (typeof ui.auditFilters[k] === "string") auditFilters[k] = ui.auditFilters[k];
        }
      }
      showAccount(result);
      restorePersistedModal();
      return;
    } catch {
      startupError();
      return;
    }
  }
  const form = accessCard();
  const submit = form.querySelector("[type=submit]");
  addPasswordToggle(form.elements.password);
  const email = form.elements.email;
  const alert = form.querySelector("aside");
  const validate = validateEmailField(email, q("#email-field"));
  email.addEventListener("input", () => { alert.textContent = ""; });
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (submit.disabled) return;
    alert.textContent = "";
    if (!validate()) return;
    if (!form.elements.password.reportValidity()) return;
    submit.disabled = true;
    form.setAttribute("aria-busy", "true");
    try {
      const r = await fetch("/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(Object.fromEntries(new FormData(form))),
      });
      const result = await r.json();
      if (!r.ok) {
        alert.textContent = r.status === 401 || r.status === 403 ? errorAcceso : result.error;
        form.elements.password.focus();
        return;
      }
      if (result.primerIngreso) {
        const first = {email:form.elements.email.value.trim(), temporal:form.elements.password.value};
        form.elements.password.type = "password";
        return recovery("", true, first);
      }
      clearSession();
      sessionStorage.setItem("carteraSession", result.session);
      delete result.session;
      showAccount(result);
    } catch {
      form.querySelector("aside").textContent =
        "No se pudo conectar. Revisa tu conexión e inténtalo de nuevo.";
    } finally {
      submit.disabled = false;
      form.removeAttribute("aria-busy");
      form.elements.password.value = "";
    }
  };
}
function notifyOptionHtml(c, label) {
  if (c?.correo) {
    return `<label class="wide notify-option notify-check"><input type="checkbox" name="notificar" checked><span>${esc(label)} a <strong>${esc(c.correo)}</strong></span></label>`;
  }
  return `<p class="wide notify-option notify-muted">Este cliente no tiene correo registrado; no se enviará notificación.</p>`;
}

function exportViewCsv() {
  const stampDay = data.hoy || "export";
  if (page === "clientes") {
    const rows = data.clientes.map(c => {
      const loans = data.prestamos.filter(p => p.cliente === c.id);
      return [
        { type: "int", v: c.id },
        c.nombre,
        c.documento,
        c.telefono ? "+591 " + c.telefono : "",
        c.correo || "",
        { type: "int", v: loans.length },
        { type: "money", v: sum(loans, "abonado") / 100 },
        { type: "money", v: sum(loans, "saldo") / 100 },
      ];
    });
    return downloadXlsx(`clientes-${stampDay}.xlsx`, "Clientes",
      ["N.º", "Nombre", "CI", "Teléfono", "Correo", "Préstamos", "Pagado (BOB)", "Saldo (BOB)"], rows);
  }
  if (page === "inicio") {
    const rows = data.prestamos.map(p => [
      { type: "int", v: p.id },
      client(p.cliente)?.nombre || "",
      client(p.cliente)?.documento || "",
      date(p.inicio),
      { type: "money", v: p.capital / 100 },
      etiquetaTipoInteres(p.tipo_interes),
      (p.tasa / 100).toFixed(2).replace(".", ",") + "%",
      p.plazo_meses != null ? Number(p.plazo_meses) : "",
      { type: "money", v: agreed(p) / 100 },
      { type: "money", v: p.abonado / 100 },
      { type: "money", v: p.saldo / 100 },
      plan(p),
      statusOf(p),
    ]);
    return downloadXlsx(`prestamos-${stampDay}.xlsx`, "Préstamos",
      ["N.º", "Cliente", "CI", "Entrega", "Capital (BOB)", "Tipo de interés", "Tasa", "Plazo (meses)", "Total (BOB)", "Pagado (BOB)", "Saldo (BOB)", "Plan", "Estado"], rows);
  }
  if (page === "pagos") {
    const rows = payments().map(x => [
      { type: "int", v: x.id },
      { type: "int", v: x.prestamo },
      x.c?.nombre || "",
      x.c?.documento || "",
      date(x.fecha),
      { type: "money", v: x.principal / 100 },
      { type: "money", v: x.interest / 100 },
      { type: "money", v: x.importe / 100 },
      x.nota || "",
    ]);
    return downloadXlsx(`pagos-${stampDay}.xlsx`, "Pagos",
      ["Recibo", "Préstamo", "Cliente", "CI", "Fecha", "Capital (BOB)", "Interés (BOB)", "Total (BOB)", "Nota"], rows);
  }
}

function printStatement({ title, subtitle, body }) {
  q("#print-sheet")?.remove();
  const sheet = document.createElement("section");
  sheet.id = "print-sheet";
  sheet.innerHTML = `
    <div class="print-head">
      <div class="print-brand"><img class="brand-mark brand-logo" src="/logo-moralba.png" alt="Préstamos Moralba" width="560" height="350"><div><strong>Préstamos Moralba</strong><span>Estado de cuenta</span></div></div>
      <div class="print-meta"><div>Emitido: ${stamp(new Date().toISOString(), true, false)}</div></div>
    </div>
    <h1 class="print-title">${esc(title)}</h1>
    <p class="print-sub">${esc(subtitle)}</p>
    ${body}
    <footer class="print-foot">Documento informativo generado por Préstamos Moralba. Conserva este estado de cuenta como respaldo.</footer>`;
  document.body.append(sheet);
  const cleanup = () => { sheet.remove(); window.removeEventListener("afterprint", cleanup); };
  window.addEventListener("afterprint", cleanup);
  window.print();
}

function printClientStatement(c) {
  const loans = data.prestamos.filter(p => p.cliente === c.id);
  const allPayments = loans.flatMap(splitPayments).sort((a, b) => a.fecha.localeCompare(b.fecha) || a.id - b.id);
  const loansHtml = loans.length ? loans.map(p => `
    <div class="print-block">
      <h2>Préstamo · ${date(p.inicio)} · ${esc(statusOf(p))}</h2>
      <p class="print-note">Entrega: ${date(p.inicio)} · ${esc(plan(p))} · ${esc(resumenInteres(p))}</p>
      <div class="print-grid">
        <div><span>Capital</span><b>${money(p.capital)}</b></div>
        <div><span>Total acordado</span><b>${money(agreed(p))}</b></div>
        <div><span>Pagado</span><b>${money(p.abonado)}</b></div>
        <div><span>Saldo</span><b>${money(p.saldo)}</b></div>
      </div>
      <table class="print-table">
        <thead><tr><th>N.º</th><th>Vencimiento</th><th>Importe</th><th>Saldo</th><th>Estado</th></tr></thead>
        <tbody>${p.cuotas.map((x, i) => `<tr><td>${i + 1}</td><td>${date(x.fecha)}</td><td>${money(x.importe)}</td><td>${money(x.saldo)}</td><td>${esc(installmentState(x))}</td></tr>`).join("")}</tbody>
      </table>
    </div>`).join("") : "<p>Sin préstamos registrados.</p>";
  const paymentsHtml = allPayments.length ? `
    <div class="print-block">
      <h2>Historial de pagos</h2>
      <table class="print-table">
        <thead><tr><th>Recibo</th><th>Préstamo</th><th>Fecha</th><th>Capital</th><th>Interés</th><th>Total</th></tr></thead>
        <tbody>${allPayments.map(x => `<tr><td>#${x.id}</td><td>#${x.prestamo}</td><td>${date(x.fecha)}</td><td>${money(x.principal)}</td><td>${money(x.interest)}</td><td>${money(x.importe)}</td></tr>`).join("")}</tbody>
      </table>
    </div>` : "";
  printStatement({
    title: c.nombre,
    subtitle: `CI ${c.documento}${c.telefono ? " · Tel. " + c.telefono : ""}${c.correo ? " · " + c.correo : ""}`,
    body: `<div class="print-grid print-summary">
      <div><span>Saldo pendiente total</span><b>${money(sum(loans, "saldo"))}</b></div>
      <div><span>Total pagado</span><b>${money(sum(loans, "abonado"))}</b></div>
      <div><span>Préstamos activos</span><b>${loans.filter(p => p.saldo).length}</b></div>
    </div>${loansHtml}${paymentsHtml}`,
  });
}

function printLoanStatement(p) {
  const c = client(p.cliente);
  const interest = agreed(p) - p.capital;
  printStatement({
    title: `Préstamo (${date(p.inicio)}) · ${c.nombre}`,
    subtitle: `CI ${c.documento}${c.telefono ? " · Tel. " + c.telefono : ""} · Estado: ${statusOf(p)}`,
    body: `<div class="print-grid print-summary">
      <div><span>Capital</span><b>${money(p.capital)}</b></div>
      <div><span>${esc(resumenInteres(p))}</span><b>${money(interest)}</b></div>
      <div><span>Total acordado</span><b>${money(agreed(p))}</b></div>
      <div><span>Saldo pendiente</span><b>${money(p.saldo)}</b></div>
    </div>
    <p class="print-note">Entrega: ${date(p.inicio)} · ${esc(plan(p))} · Total pagado: ${money(p.abonado)}</p>
    <div class="print-block">
      <h2>Cronograma de cuotas</h2>
      <table class="print-table">
        <thead><tr><th>N.º</th><th>Vencimiento</th><th>Importe</th><th>Saldo</th><th>Estado</th></tr></thead>
        <tbody>${p.cuotas.map((x, i) => `<tr><td>${i + 1}</td><td>${date(x.fecha)}</td><td>${money(x.importe)}</td><td>${money(x.saldo)}</td><td>${esc(installmentState(x))}</td></tr>`).join("")}</tbody>
      </table>
    </div>
    <div class="print-block">
      <h2>Pagos registrados</h2>
      ${p.pagos.length ? `<table class="print-table">
        <thead><tr><th>Recibo</th><th>Fecha</th><th>Capital</th><th>Interés</th><th>Total</th><th>Nota</th></tr></thead>
        <tbody>${splitPayments(p).map(x => `<tr><td>#${x.id}</td><td>${date(x.fecha)}</td><td>${money(x.principal)}</td><td>${money(x.interest)}</td><td>${money(x.importe)}</td><td>${esc(x.nota || "—")}</td></tr>`).join("")}</tbody>
      </table>` : "<p>Sin pagos registrados.</p>"}
    </div>`,
  });
}

function toastTone(info) {
  if (!info) return "success";
  if (info.enviado) return "success";
  if (info.motivo === "no_configurado") return "warn";
  if (info.motivo === "error") return "error";
  return "success";
}

function showToast(message, tone = "success", duration = 3600) {
  const out = q("output");
  if (!out || !message) return;
  const shapes = {
    success: "M22 11.1V12a10 10 0 1 1-5.9-9.1M22 4 12 14l-3-3",
    warn: "M12 9v4m0 4h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z",
    error: "M12 8v4m0 4h.01M12 2a10 10 0 1 0 0 20 10 10 0 1 0 0-20",
    info: "M12 2a10 10 0 1 0 0 20 10 10 0 1 0 0-20M12 6v6l4 2",
  };
  out.dataset.tone = tone;
  out.setAttribute("role", tone === "error" ? "alert" : "status");
  out.innerHTML = `<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${shapes[tone] || shapes.info}"/></svg><span>${esc(message)}</span><button type="button" class="toast-close" aria-label="Cerrar aviso">×</button>`;
  out.hidden = false;
  out.querySelector(".toast-close").onclick = () => {
    clearTimeout(timer);
    out.hidden = true;
  };
  clearTimeout(timer);
  timer = setTimeout(() => { out.hidden = true; }, duration);
}

function emailToast(path, info) {
  if (!info) return "";
  if (info.enviado) {
    const labels = {
      cliente_bienvenida: "Cliente registrado · Correo de bienvenida enviado.",
      cliente_correo_actualizado: "Cliente actualizado · Correo de bienvenida enviado.",
      prestamo_nuevo: "Préstamo guardado · Informe enviado al cliente.",
      prestamo_editado: "Préstamo actualizado · Plan enviado al cliente.",
      prestamo_anulado: "Préstamo anulado · Constancia enviada al cliente.",
      pago_nuevo: info.saldado
        ? "Préstamo saldado · Carta de cancelación enviada."
        : "Pago registrado · Comprobante enviado al cliente.",
      pago_editado: "Pago actualizado · Comprobante enviado al cliente.",
      pago_anulado: "Pago anulado · Constancia enviada al cliente.",
    };
    return labels[info.tipo] || (path === "prestamos"
      ? "Préstamo guardado · Informe enviado al cliente."
      : info.saldado
        ? "Préstamo saldado · Carta de cancelación enviada."
        : "Pago registrado · Comprobante enviado al cliente.");
  }
  if (info.motivo === "no_configurado") return "Guardado. Configura GMAIL_APP_PASSWORD para enviar correos.";
  if (info.motivo === "error") return "Guardado. No se pudo enviar el correo al cliente.";
  return "";
}

function askConfirm({ title, message, acceptLabel = "Aceptar", cancelLabel = "Cancelar", danger = false, iconKey = "shield" }) {
  return new Promise(resolve => {
    const prompt = document.createElement("dialog");
    const uid = "confirm-" + Math.random().toString(36).slice(2, 8);
    prompt.className = "logout-confirm";
    prompt.setAttribute("aria-labelledby", uid + "-title");
    prompt.setAttribute("aria-describedby", uid + "-note");
    prompt.innerHTML = `
      <div class="logout-icon">${icon(iconKey)}</div>
      <h2 id="${uid}-title">${esc(title)}</h2>
      <p id="${uid}-note">${esc(message)}</p>
      <form method="dialog">
        <button value="cancel" autofocus>${esc(cancelLabel)}</button>
        <button value="accept" class="primary${danger ? " void-confirm" : ""}"><span>${esc(acceptLabel)}</span></button>
      </form>`;
    let settled = false;
    const finish = ok => {
      if (settled) return;
      settled = true;
      resolve(ok);
    };
    prompt.onclose = () => {
      const ok = prompt.returnValue === "accept";
      prompt.remove();
      finish(ok);
    };
    document.body.append(prompt);
    prompt.showModal();
  });
}

function confirmLogout() {
  const prompt = document.createElement("dialog");
  prompt.className = "logout-confirm";
  prompt.setAttribute("aria-labelledby", "logout-title");
  prompt.setAttribute("aria-describedby", "logout-note");
  prompt.innerHTML = `
    <div class="logout-icon">${icon("salir")}</div>
    <h2 id="logout-title">¿Quieres cerrar sesión?</h2>
    <p id="logout-note">Para volver a entrar, tendrás que iniciar sesión de nuevo.</p>
    <form method="dialog">
      <button value="cancel" autofocus>Cancelar</button>
      <button value="accept" class="primary"><span>Aceptar</span></button>
    </form>`;
  const accept = prompt.querySelector('[value="accept"]');
  accept.onclick = event => {
    event.preventDefault();
    if (accept.disabled) return;
    prompt.querySelectorAll("button").forEach(button => { button.disabled = true; });
    prompt.oncancel = e => e.preventDefault();
    const finished = logoutRipple(accept, event).then(() => {
      prompt.close();
      if (q("#shade")) drawer(false);
      document.body.classList.remove("welcome");
      document.body.classList.add("locked");
      main.innerHTML = splashScreen("Cerrando sesión…");
    });
    logoutReal(finished);
  };
  prompt.onclose = () => prompt.remove();
  document.body.append(prompt);
  prompt.showModal();
}

async function logoutRipple(button, event) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches || !button.animate) return;
  const {left, top, width, height} = button.getBoundingClientRect();
  const x = event.detail ? event.clientX - left : width / 2;
  const y = event.detail ? event.clientY - top : height / 2;
  const radius = Math.hypot(Math.max(x, width - x), Math.max(y, height - y));
  const wave = document.createElement("i");
  wave.className = "logout-ripple";
  wave.setAttribute("aria-hidden", "true");
  Object.assign(wave.style, {
    left: x - radius + "px", top: y - radius + "px",
    width: 2 * radius + "px", height: 2 * radius + "px",
  });
  button.append(wave);
  const animation = wave.animate([
    {transform:"scale(.04)", opacity:0},
    {transform:"scale(.34)", opacity:1, offset:.23},
    {transform:"scale(.85)", opacity:.65, offset:.62},
    {transform:"scale(1.15)", opacity:0},
  ], {duration:400, easing:"cubic-bezier(.22,.55,.35,1)", fill:"forwards"});
  await animation.finished.catch(() => {});
}

async function logoutReal(finished) {
  const token = sessionStorage.getItem("carteraSession");
  clearSession();
  try {
    await fetch("/logout", {
      method: "POST",
      headers: {
        authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: "{}",
      signal: AbortSignal.timeout(5000),
    });
  } finally {
    await finished;
    location.reload();
  }
}
function showAccount(result) {
  data = result;
  shell(data.nombre || "Mi cuenta", confirmLogout);
  render();
  const editing = () => ["ajustes", "perfil", "invitaciones"].includes(page);
  let busy = false;
  const refresh = async () => {
    if (
      editing() ||
      busy ||
      q(".logout-confirm[open]") ||
      dlg.open ||
      document.activeElement?.type === "search" ||
      document.hidden ||
      !sessionStorage.getItem("carteraSession")
    )
      return;
    busy = true;
    try {
      const before = data;
      const r = await api("/datos");
      if (!r.ok) throw Error();
      const next = await r.json();
      q("#fecha").textContent = "";
      if (
        !editing() &&
        document.activeElement?.type !== "search" &&
        data === before &&
        !q(".logout-confirm[open]") &&
        !dlg.open &&
        sessionStorage.getItem("carteraSession") &&
        JSON.stringify(data) !== JSON.stringify(next)
      ) {
        data = next;
        render();
      }
    } catch {
      q("#fecha").textContent = "Sin actualizar";
    } finally {
      busy = false;
    }
  };
  setInterval(refresh, 30000);
  window.addEventListener("focus", refresh);
}
