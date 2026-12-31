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
const paymentOptions = `<option value="single">Pago único</option><option value="weekly">Cuotas semanales</option><option value="fortnight">Cuotas quincenales (15 días)</option><option value="monthly">Cuotas mensuales</option>`;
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
 <label class="wide">Forma de pago inicial<select name="plan">${paymentOptions}</select></label>
 <label class="wide">Interés predeterminado (%)<input name="tasa_inicial" type="number" required min="0" max="100" step="0.01" value="${(prefs.tasa_inicial ?? 0) / 100}" aria-describedby="rate-help"></label>
 <p id="rate-help">Solo se aplica a préstamos nuevos. Puedes cambiarlo en cada préstamo o poner 0 para prestar sin interés.</p>
 <label class="wide">Días de tolerancia<input name="dias" type="number" required min="0" max="365" value="${prefs.dias}"></label>
 <p id="example"></p>
 <label class="wide">Distribución de pagos<select name="metodo">${Object.entries(
   methods,
 )
   .map(([k, v]) => `<option value="${k}">${v}</option>`)
   .join("")}</select></label>
 <p id="rule"></p><p>La tolerancia y el reparto se aplican también a los préstamos y pagos anteriores. Los importes y saldos no cambian.</p>`,
  );
  const f = main.querySelector("form");
  for (const key of ["plan", "metodo"]) f.elements[key].value = prefs[key];
  f.oninput = () => {
    const days = Number(f.dias.value);
    q("#example").textContent = f.dias.validity.valid
      ? `Si vence hoy y queda saldo, figurará como atrasado desde el ${date(addDays(data.hoy, days + 1))}.`
      : "";
    q("#rule").textContent = {
      proporcional:
        "Cada pago se divide en la misma proporción que el capital y los intereses acordados.",
      capital:
        "Primero se recupera todo el capital. El resto se aplica a intereses.",
      interes:
        "Primero se cubren los intereses acordados. El resto se aplica al capital.",
    }[f.metodo.value];
  };
  f.oninput();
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
      ${ingreso ? `<div><dt>Último ingreso · Bolivia</dt><dd>${stamp(ingreso)}</dd></div>` : ""}</dl>
      <button type="button" class="profile-password">Cambiar contraseña</button>
    </section>
    <section class="panel profile-log"><div class="row"><h2>${icon("auditoria")}Mi actividad reciente</h2>${btn("auditoria","Ver auditoría")}</div>
      ${recent.length ? recent.map(x => `<div class="profile-event">
        <span>${{INSERT:"Registro",UPDATE:"Actualización",DELETE:"Baja"}[x.accion] || "Cambio"} en ${esc(activityLabel(x.tabla))}${x.registro ? " #" + esc(x.registro) : ""}</span>
        <time>${stamp(x.momento)}</time></div>`).join("") :
        "<p>No hay cambios tuyos entre los últimos 100 registros de Auditoría.</p>"}
    </section>`;
  main.append(profile);
  profile.querySelector("form").onsubmit = async e => {
    e.preventDefault();
    const form = e.target;
    const button = form.querySelector("button");
    form.querySelector("aside").classList.remove("saved");
    button.disabled = true;
    try {
      data = await postAccount("/perfil", {nombre:form.elements.nombre.value.trim()});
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
}

function updateIdentity() {
  const name = data.nombre || "Mi cuenta";
  q(".identity b").textContent = name;
  q(".identity span").textContent = name[0].toUpperCase();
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

function validateEmailField(field, container) {
  preventSpaces(field, container);
  const hint = document.createElement("div");
  hint.id = "email-error";
  hint.setAttribute("role", "alert");
  container.append(hint);
  field.setAttribute("aria-describedby", hint.id);
  field.form.noValidate = true;
  function validate() {
    const trimmed = field.value.trim();
    if (trimmed !== field.value) field.value = trimmed;
    const valid = !field.dataset.blockedPaste && correoValido(trimmed) && !field.validity.typeMismatch;
    field.setAttribute("aria-invalid", String(!valid));
    hint.textContent = valid ? "" : errorCorreo;
    return valid;
  }
  field.addEventListener("blur", validate);
  field.addEventListener("input", () => {
    if (hint.textContent && correoValido(field.value) && !field.validity.typeMismatch) {
      field.setAttribute("aria-invalid", "false");
      hint.textContent = "";
    }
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
    <form><label class="wide">Correo de la persona invitada
    <input type="email" name="correo" autocomplete="off" autocapitalize="none" spellcheck="false" required placeholder="Correo electrónico"></label>
    <button class="primary">Generar contraseña temporal</button></form>
    <p role="status" aria-live="polite"></p>
    </section>
    <section class="panel prefs">
      <h2>${icon("clientes")}Accesos a la cartera</h2>
      <div class="people"></div>
      <button type="button" data-action="estado">Actualizar lista</button>
    </section>`;
  main.append(panel);
  const form = panel.querySelector("form");
  const status = panel.querySelector("[role=status]");
  const people = panel.querySelector(".people");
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
    if (accion === "eliminar_cuenta" && !confirm("¿Eliminar definitivamente la cuenta de " + correo + "? No podrá volver a iniciar sesión con esta cuenta. Se conservará el historial de sus operaciones. Esta acción no se puede deshacer.")) return;
    if (accion === "bloquear" && !confirm("¿Bloquear a " + correo + "? Perderá el acceso a la cartera. Su historial se conservará.")) return;
    if (accion === "reactivar" && !confirm("¿Reactivar a " + correo + "? Podrá volver a consultar y modificar la cartera.")) return;
    if (accion === "invitar" && !confirm("¿Generar una contraseña temporal para " + correo + "? Al crear su contraseña tendrá acceso a toda la cartera.")) return;
    if (accion === "cancelar" && !confirm("¿Cancelar el acceso pendiente de " + correo + "?")) return;
    busy = true;
    panel.inert = true;
    status.textContent = accion === "invitar" ? "Generando contraseña…" : "Consultando…";
    try {
      const result = await postAccount("/invitaciones", {accion, correo, version, usuario});
      const previous = new Map([...people.querySelectorAll(".invite-key")].map(box =>
        [box.parentElement.querySelector("[data-version]").dataset.version, box]));
      people.innerHTML = result.pendientes.map(x => `<article>
        <div><b>${esc(x.correo)}</b><small>${x.enviada ? "Pendiente de activación" : "Pendiente"}</small></div>
        <div class="actions"><button data-action="invitar" data-version="${x.version}">Nueva contraseña temporal</button>
        <button data-action="cancelar" data-version="${x.version}">Cancelar</button></div></article>`).join("") +
        result.activas.map((x,i) => `<article>
          <div><b>${esc(x.nombre || x.correo)}</b>${x.nombre ? "<small>" + esc(x.correo) + "</small>" : ""}</div>
          <div class="actions account-controls">
            <strong>${x.bloqueada ? "Bloqueada" : "Activa"}</strong>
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
      if (!people.children.length) people.innerHTML = "<p>Aún no hay otras cuentas ni invitaciones pendientes.</p>";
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
        if (!result.temporal) throw Error("No se recibió la contraseña temporal.");
        delete result.temporal;
      }
      status.textContent = accion === "invitar" ? "Copia la contraseña temporal antes de salir de Invitaciones." :
        accion === "cancelar" ? "Invitación cancelada." :
        accion === "eliminar_cuenta" ? "Cuenta eliminada. Se conservó el historial." :
        accion === "bloquear" ? "Acceso bloqueado." :
        accion === "reactivar" ? "Acceso reactivado." : "";
    } catch (err) { status.textContent = userMessage(err); }
    finally { busy = false; panel.inert = false; }
  }
  const email = form.elements.correo;
  const validate = validateEmailField(email, email.closest("label"));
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
  ) => `<div class="portion"><small>${label}${overview ? icon(highlight ? "pagos" : label === "Capital prestado" ? "inicio" : "clock") : ""}</small><b>${money(value)}</b>
 <div class="parts"><span>${key1}<strong>${money(v1)}</strong></span><span class="${highlight ? "earned" : ""}">${key2}<strong>${money(v2)}</strong></span></div></div>`;
  if (overview) return `<div class="summary">
    ${column("Por cobrar", total-paid,"Capital pendiente",capital-recovered,"Intereses pendientes",total-capital-earned)}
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
    ${data.puesto === 1 ? btn("anular-pago","Anular",x.id,"void-action") : ""}</div>`;
}
function paymentDate(x) {
  return (
    date(x.fecha) + (x.nota ? `<small class="note">${esc(x.nota)}</small>` : "")
  );
}
function profile(c) {
  const loans = data.prestamos.filter((p) => p.cliente === c.id);
  const payments = loans
    .flatMap(splitPayments)
    .sort((a, b) => b.fecha.localeCompare(a.fecha) || b.id - a.id);
  const active = loans.filter(p=>p.saldo);
  const settled = loans.filter(p=>!p.saldo);
  const loanRow = p => `<article class="client-loan">
    <div class="row"><b>Préstamo #${p.id} · ${date(p.inicio)}</b>${badge(p)}</div>
    <small>${plan(p)}${p.saldo ? " · Vence " + date(p.cuotas.find(x=>x.saldo).fecha) : ""}</small>
    <div class="client-metrics"><span>Total acordado<b>${money(agreed(p))}</b></span>
      <span>Pagado<b>${money(p.abonado)}</b></span><span>Saldo<b>${money(p.saldo)}</b></span></div>
    <div class="actions">${btn("ver","Ver detalle",p.id)}${p.saldo ? btn("pagar","Registrar pago",p.id,"primary") : ""}</div></article>`;
  modal(esc(c.nombre), `<div class="client-info">
    <div>CI ${esc(c.documento)} · ${esc(c.telefono) || "Sin teléfono"}
    ${c.correo ? `<small>${esc(c.correo)}</small>` : ""}</div>${btn("editar-cliente","Editar cliente",c.id,"link")}</div>
    <div class="client-metrics client-balance"><span>Saldo pendiente<b>${money(sum(loans,"saldo"))}</b></span>
    <span>Total pagado<b>${money(sum(loans,"abonado"))}</b></span><span>Préstamos activos<b>${active.length}</b></span></div>
    ${loans.length ? `<details class="client-breakdown"><summary>Desglose de capital e intereses</summary>${totals(loans)}</details>` : ""}
    <div class="actions">${btn("crear","+ Nuevo préstamo",c.id,"primary")}${btn("libro","Kardex del cliente",c.id)}</div>
    <h3>Préstamos activos (${active.length})</h3>
    ${active.map(loanRow).join("") || "<p>Sin préstamos activos.</p>"}
    ${settled.length ? `<details class="client-breakdown"><summary>Préstamos pagados (${settled.length})</summary>${settled.map(loanRow).join("")}</details>` : ""}
 <h3>Historial de pagos</h3>${
   payments.length
     ? table(
         "Fecha|Préstamo|Pagado|Capital|Interés|Acciones",
         payments.map((x) => [
           paymentDate(x),
           btn("ver", "#" + x.prestamo, x.prestamo),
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
  for (const key of ["carteraSession","cartera.page","cartera.filter"]) sessionStorage.removeItem(key);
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
  return Object.hasOwn(pages, key) && (key !== "invitaciones" || account.puesto === 1);
}
function shell(user, exit) {
  document.body.classList.remove("locked", "welcome");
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
    `<div id="shade" hidden></div><div class="toolbar"><button id="menu" aria-label="Menú" aria-expanded="false">${icon("menu")}</button><small id="fecha"></small>
 <button id="finder">${icon("buscar")}Buscar cliente<kbd>Ctrl K</kbd></button>
 ${themeButton()}</div>`,
  );
  q("#logout").onclick = exit;
  q("#menu").onclick = () => drawer(true);
  window.matchMedia("(max-width:1050px)").onchange = () => drawer(false);
  drawer(false);
  q("#shade").onclick = () => drawer(false);
  q("#finder").onclick = () => {
    navigate("clientes");
    q("[type=search]").focus();
  };
  document.onkeydown = (e) => {
    if (q(".logout-confirm[open]")) return;
    if (e.key === "Escape") drawer(false);
    if (!dlg.open && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      q("#finder").click();
    }
  };
}
function drawer(open) {
  const wasOpen = document.body.classList.contains("open");
  document.body.classList.toggle("open", open);
  q("#shade").hidden = !open;
  q("#menu").setAttribute("aria-expanded", String(open));
  const mobile = matchMedia("(max-width:1050px)").matches;
  q("header").inert = mobile && !open;
  main.inert = open;
  q(".toolbar").inert = open;
  if (open) q("nav .on")?.focus();
  else if (mobile && wasOpen) q("#menu").focus({preventScroll:true});
}
function navigate(key) {
  drawer(false);
  page = key;
  dueGroup = "";
  filter = "Todos";
  term = "";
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
  const labels = ["Ene","Feb","Mar","Abr","May","Jun","Jul","Ago","Sep","Oct","Nov","Dic"];
  return `<section class="panel collection-chart">
    <div class="heading row"><div><h2>Cobros por mes</h2><small>Últimos 6 meses</small></div><b>${money(total)}</b></div>
    <ul>${[...buckets].map(([key,amount])=>`<li><time datetime="${key}">${labels[Number(key.slice(5))-1]} ${key.slice(0,4)}</time>
      <svg aria-hidden="true" viewBox="0 0 100 10" preserveAspectRatio="none"><rect width="${100*amount/peak}" height="10"/></svg>
      <strong>${money(amount)}</strong></li>`).join("")}</ul>
    ${total ? "" : "<p>Sin pagos registrados en este período.</p>"}</section>`;
}

function installmentState(x) {
  if (!x.saldo) return "Pagada";
  if ((x.limite ?? x.fecha)<data.hoy) return "Atrasada";
  if (x.fecha<data.hoy) return "En tolerancia";
  return x.saldo<x.importe ? "Parcial" : "Pendiente";
}
function installmentBadge(x) {
  const state = installmentState(x);
  const color = !x.saldo ? "Pagado" : state==="Atrasada" ? "Atrasado" : "Activo";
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
    <div class="due-list" aria-live="polite">${items.map(({p,x,i})=>
      `<button class="movement" data-a="ver" data-id="${p.id}">
        <span>${esc(client(p.cliente).nombre)}<small>#${p.id} · Cuota ${i+1} · ${!x.saldo?"Vencimiento":x.fecha<data.hoy?"Venció":"Vence"} ${x.fecha===data.hoy?"hoy":date(x.fecha)}</small></span>
        <span><b>${money(x.saldo||x.importe)}</b>${installmentBadge(x)}</span></button>`
    ).join("") || `<div class="compact-empty">${icon("clock")}${empty[dueGroup]}</div>`}</div>`;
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
  const latest = receipts.slice(0,5).map(x=>`<button class="movement" data-a="ver" data-id="${x.prestamo}"><span class="avatar">${icon("pagos")}</span><span>${esc(x.c.nombre)}<small>${date(x.fecha)} · #${x.prestamo}</small></span><b>${money(x.importe)}</b></button>`).join("");
  return totals(ps,true) + `<div class="duo overview-panels">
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
  const labels = {nombre:"Nombre", documento:"CI", telefono:"Teléfono", correo:"Correo", capital:"Capital",
    tasa:"Interés", numero:"Cuotas", plan:"Forma de pago", inicio:"Entrega", primera:"Primer vencimiento",
    total:"Total", fecha:"Fecha", nota:"Nota", importe:"Importe"};
  function value(key, v) {
    if (v == null || v === "") return "—";
    if (["capital","total","importe"].includes(key)) return money(v);
    if (["fecha","inicio","primera"].includes(key)) return date(v);
    if (key === "tasa") return v/100 + "%";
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
      const text = key==="cliente" && c ? c.nombre+" · "+c.documento : key==="prestamo" ? "#"+v : v;
      return `<option value="${esc(v)}" ${auditFilters[key]===v?"selected":""}>${esc(text)}</option>`;
    });
    return `<label>${label}<select name="${key}" ${values.length?"":"disabled"}><option value="">${key==="accion"?"Todas":"Todos"}</option>${options.join("")}</select></label>`;
  });
  const filtered = rows.filter(r=>Object.entries(auditFilters).every(([k,v])=>!v || r[k]===v));
  const feed = filtered.map(({x,cliente,prestamo,accion,tipo})=>{
    const c = clientsById.get(cliente);
    const who = x.usuario || (x.puesto ? "Prestamista "+x.puesto : "Administración");
    const related = [tipo+(x.registro?" #"+x.registro:""),x.tabla==="cartera_pagos" && prestamo ? "Préstamo #"+prestamo : "", c?.nombre].filter(Boolean);
    return `<li><span class="avatar">${icon(({Cliente:"clientes",Pago:"pagos",Préstamo:"inicio",Acceso:"perfil"})[tipo] || "auditoria")}</span>
      <div><b>${esc(related.join(" · "))}</b><small>${esc(who)} · ${stamp(x.momento,true,true)}</small>
      ${changeSummary(x.correccion)}</div><span class="badge ${accion==="Anulación" || accion==="Baja" ? "Atrasado":"Activo"}">${accion}</span></li>`;
  }).join("");
  return `<section class="panel audit-panel"><div class="heading row"><div><h2>Actividad reciente</h2>
    <small>Últimos 100 cambios · Hora de Bolivia</small></div>
    ${rows.length ? btn("reset-audit","Limpiar filtros","","link"):""}</div>
    ${rows.length ? `<div class="audit-filters">${filters.join("")}</div>` : ""}
    ${feed ? `<ol class="activity-feed">${feed}</ol>` : rows.length ? blank("Sin coincidencias","Prueba con otros filtros.") :
      blank("Sin actividad registrada","Los cambios de la cartera aparecerán aquí.")}</section>`;
}
function render() {
  sessionStorage.setItem("cartera.page",page);
  sessionStorage.setItem("cartera.filter",filter);
  document.title = pages[page] + " · Préstamos Moralba";
  if (q(".identity")) updateIdentity();
  clients = page === "clientes";
  const ps = data.prestamos;
  const today = date(data.hoy);
  document.querySelectorAll(".links button").forEach((b) => {
    b.classList.toggle("on", b.dataset.a === page);
    b.setAttribute("aria-current", b.dataset.a === page ? "page" : "false");
  });
  const actions = {
    resumen:
      btn("nuevo",icon("clientes")+" Agregar cliente") +
      btn("elegir",icon("pagos")+" Registrar pago") +
      btn("crear","+ Nuevo préstamo","","primary"),
    inicio: btn("crear", "+ Nuevo préstamo", "", "primary"),
    clientes: btn("nuevo", "+ Nuevo cliente", "", "primary"),
    pagos: ps.some((p) => p.saldo)
      ? btn("elegir", "+ Registrar pago", "", "primary")
      : "",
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
    const deadlines = q(".deadlines");
    deadlines.onclick = event => {
      const tab = event.target.closest("[data-due]");
      if (!tab) return;
      dueGroup = tab.dataset.due;
      deadlines.innerHTML = duePanel();
      deadlines.querySelector('[aria-pressed=true]').focus({preventScroll:true});
    };
    return;
  }
  if (page === "invitaciones") return invitationPanel();
  if (page === "perfil") return myProfile();
  if (page === "ajustes") {
    settings();
    const panels = main.querySelectorAll(".prefs");
    const group = document.createElement("div");
    group.className = "settings-grid";
    group.append(...panels);
    main.append(group);
    return;
  }
  if (page === "auditoria") {
    main.insertAdjacentHTML("beforeend", audit());
    main.querySelectorAll(".audit-filters select").forEach(select=>{
      select.onchange = () => {
        auditFilters[select.name] = select.value;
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
          btn("ver", "#" + x.prestamo, x.prestamo),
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
          esc(c.telefono) || "—",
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
              `<small>#${p.id} · ${date(p.inicio)}</small>`,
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
    : `<div class="empty"><svg width="64" height="64" viewBox="0 0 64 64"><circle cx="32" cy="32" r="32" fill="#e9fbfd"/><g stroke="#006d70" stroke-width="2" fill="white"><rect x="18" y="14" width="28" height="36" rx="4"/><path d="M24 23h16M24 30h16M24 37h9"/></g></svg><h2>${empty ? (clients ? "Aún no hay clientes" : "Aún no hay préstamos") : "Sin resultados"}</h2><p>${empty ? (data.clientes.length ? "Crea un préstamo para consultar aquí sus cuotas y pagos." : "Registra tu primer cliente para empezar.") : "Prueba con otra búsqueda o filtro."}</p>${empty ? (data.clientes.length ? btn("crear", "Crear préstamo", "", "primary") : btn("nuevo", "Registrar cliente", "", "primary")) : ""}</div>`;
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
  const loans = loan ? [loan] : data.prestamos.filter(p => p.cliente === c.id);
  const rows = loans.flatMap(movements).sort((a,b) =>
    a.fecha.localeCompare(b.fecha) || a.id - b.id || a.prestamo - b.prestamo);
  modal(loan ? `Kardex · Préstamo #${loan.id}` : "Kardex del cliente",
    `<section class="kardex">
      <div class="row"><h3>${esc(c.nombre)}</h3>
      ${loan ? btn("ver", "Volver al préstamo", loan.id) : btn("ficha", "Volver a la ficha", c.id)}</div>
      ${loans.length > 1 ? `<label>Filtrar por préstamo<select>
        <option value="">Todos los préstamos</option>
        ${loans.map(p => `<option value="${p.id}">#${p.id} · ${date(p.inicio)} · ${money(p.capital)}</option>`).join("")}
      </select></label>` : ""}
      ${rows.length ? `<p>${methods[data.ajustes?.metodo || "proporcional"]} · El saldo de cada préstamo comienza con el capital entregado más el interés pactado. En los abonos se muestra el interés cobrado.</p>` : ""}
      <div class="kardex-rows"></div>
    </section>`);
  const filter = dlg.querySelector(".kardex select");
  function draw() {
    const id = Number(filter?.value);
    const selected = loans.filter(p => !id || p.id === id);
    dlg.querySelector(".kardex-rows").innerHTML = !selected.length
      ? "<p>Este cliente aún no tiene movimientos.</p>"
      : `<h3>Saldo pendiente · ${money(sum(selected, "saldo"))}</h3>` +
        table("Fecha|Préstamo|Movimiento|Monto|Capital|Interés|Saldo del préstamo",
          rows.filter(x => !id || x.prestamo === id).map(x => [
            date(x.fecha), btn("ver", "#" + x.prestamo, x.prestamo, "link"),
            x.id ? (x.balance ? "Abono" : "Pago final") + " #" + x.id +
              (x.nota ? `<small>${esc(x.nota)}</small>` : "") : "Desembolso",
            money(x.importe), money(x.principal),
            money(x.interest) + (x.id ? "" : "<small>Pactado</small>"),
            `<b>${money(x.balance)}</b>`,
          ]));
  }
  if (filter) filter.onchange = draw;
  draw();
}

function detail(p) {
  modal(
    "Préstamo #" + p.id,
    `<h3>${esc(client(p.cliente).nombre)} · ${badge(p)}</h3><p>Entrega ${date(p.inicio)} · Vencimiento ${date(p.cuotas.at(-1).fecha)}<br>${plan(p)} · ${p.tasa ? "Interés " + p.tasa / 100 + "%" : "Sin interés"}</p>${totals([p])}
 ${p.vencido ? "<p>Atrasado " + money(p.vencido) + "</p>" : ""}
 <div class="actions">${p.saldo ? btn("pagar", "Registrar pago", p.id, "primary") : ""}${btn("kardex", "Kardex", p.id)}${btn("ficha", "Ver ficha del cliente", p.cliente)}</div>
 <div class="correction-actions">${btn("editar-prestamo","Editar préstamo",p.id)}
 ${data.puesto === 1 ? btn("anular-prestamo","Anular préstamo",p.id,"void-action") : ""}</div>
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
// El selector conserva el valor ISO para FormData y los cálculos.
function dateField(picker) {
  const label = picker.parentElement;
  const box = document.createElement("div");
  box.className = "date-field";
  label.replaceWith(box);
  box.append(label);
  const text = document.createElement("input");
  text.placeholder = "DD/MM/AAAA";
  text.inputMode = "numeric";
  text.autocomplete = "off";
  text.required = picker.required;
  picker.required = false;
  picker.replaceWith(text);
  const icon = document.createElement("span");
  icon.className = "date-picker";
  icon.innerHTML = '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 2v6m10-6v6M3 11h18"/></svg>';
  picker.setAttribute("aria-label", "Abrir calendario de " + label.textContent);
  icon.append(picker);
  box.append(icon);
  const sync = () => {
    text.value = picker.value ? date(picker.value) : "";
    text.setCustomValidity("");
  };
  sync();
  picker.oninput = sync;
  picker.onchange = () => {
    sync();
    picker.form.oninput?.();
  };
  picker.onclick = (event) => {
    if (picker.showPicker && navigator.userActivation?.isActive) {
      picker.showPicker();
      event.preventDefault();
    }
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
    picker.value = digits.length === 8
      ? [digits.slice(4),digits.slice(2,4),digits.slice(0,2)].join("-") : "";
    text.setCustomValidity(!picker.value ? "Ingresa una fecha válida en formato DD/MM/AAAA."
      : picker.validity.rangeOverflow ? "La fecha máxima es " + date(picker.max) + "."
      : picker.validity.rangeUnderflow ? "La fecha mínima es " + date(picker.min) + "." : "");
  };
}
function loanSteps(f) {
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
  function show(index) {
    step = index;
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
      const summary = [["Cliente",c.nombre+" · "+c.documento],["Entrega",date(f.inicio.value)],
        ["Interés acordado",f.tasa.value+" %"],["Forma de pago",f.plan.selectedOptions[0].textContent],
        ...(f.plan.value==="single" ? [["Vencimiento",date(f.primera.value)]] :
          [["Primera cuota",date(f.primera.value)],["Última cuota",date(dueDate(f.primera.value,Number(f.numero.value)-1,f.plan.value))]])];
      f.querySelector(".loan-review").innerHTML = summary.map(([name,value])=>
        `<div><dt>${name}</dt><dd>${esc(value)}</dd></div>`).join("");
    }
    dlg.scrollTop = 0;
    pages[step].querySelector("h3").focus({preventScroll:true});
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
  show(0);
}

function form(title, path, html, id, record = null, cancel = false) {
  if (record) html += '<label class="wide">Motivo del cambio<input name="motivo" required maxlength="240" placeholder="Explica brevemente la corrección"></label>';
  const markup = `<form>${html}<aside role="alert"></aside><button type="submit" class="primary">${path === "ajustes" ? "Guardar parámetros" : "Guardar"}</button></form>`;
  if (path === "ajustes")
    main.insertAdjacentHTML(
      "beforeend",
      `<section class="panel prefs"><h2>${icon("ajustes")}${title}</h2>${markup}</section>`,
    );
  else modal(title, markup);
  const current =
    path === "ajustes" ? main.querySelector("form") : dlg.querySelector("form");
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
  const validar = path === "clientes" ? validarFormularioCliente(current) : null;
  let saving = false;
  current.onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    const submit = f.querySelector("[type=submit]");
    const alert = f.querySelector("aside");
    if (saving || submit.disabled) return;
    if (validar && !validar()) return;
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
      if (fields.repeticion && !confirm(
        `Ya hay un pago de ${money(amount)} del ${date(fields.fecha)} en el préstamo #${id}. ¿Registrar otro abono distinto por el mismo monto?`
      )) return;
    }
    saving = true;
    submit.disabled = true;
    alert.textContent = "";
    let result;
    try {
      const r = await api("/" + path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...fields,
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
      if (!r.ok && path === "clientes" && r.status === 409 && result.error?.includes("cédula")) {
        const ci = f.elements.documento;
        ci.setAttribute("aria-invalid", "true");
        ci.nextElementSibling.textContent = result.error;
        ci.focus();
        saving = false;
        submit.disabled = false;
        return;
      }
      if (!r.ok) throw Error(result.error || `No se pudo guardar (HTTP ${r.status}).`);
    } catch (err) {
      alert.textContent = userMessage(err);
      saving = false;
      submit.disabled = false;
      return;
    }
    data = result;
    dlg.close();
    term = "";
    filter = "Todos";
    if (record) {
      render();
      if (path === "clientes") profile(client(record.id));
      else if (path === "prestamos" && cancel) profile(client(record.cliente));
      else detail(data.prestamos.find(x => x.id === id));
      return;
    }
    if (path === "prestamos") page = "inicio";
    if (path === "clientes") page = "clientes";
    render();
    if (path !== "clientes" && path !== "ajustes")
      detail(
        path === "prestamos"
          ? (data.prestamos.find((p) => p.id === result.guardado) ??
              data.prestamos[0])
          : data.prestamos.find((p) => p.id === id),
      );
    else {
      clearTimeout(timer);
      q("output").hidden = false;
      q("output").textContent =
        path === "ajustes" ? "Parámetros guardados" : "Cliente registrado";
      timer = setTimeout(() => (q("output").hidden = true), 2400);
    }
  };
}
document.onclick = (e) => {
  if(e.target.closest(".theme-switch")){
    manualTheme=document.documentElement.dataset.theme==="dark"?"light":"dark"
    try{localStorage.setItem(themeKey,manualTheme)}catch{}
    applyTheme()
    q(".theme-switch").focus({preventScroll:true})
    return
  }
  const b = e.target.closest("[data-a]");
  if (!b || !data) return;
  const a = b.dataset.a,
    id = Number(b.dataset.id),
    p = data.prestamos.find((x) => x.id === id),
    today = data.hoy;
  if (canOpen(a)) return navigate(a);
  if (a === "elegir" && !data.prestamos.some(l => l.saldo))
    return modal("Registrar pago",`<p>No hay préstamos con saldo pendiente.</p>
      ${btn(data.clientes.length?"crear":"nuevo",data.clientes.length?"Nuevo préstamo":"Agregar cliente","","primary")}`);
  if (a === "elegir")
    return modal(
      "Registrar pago",
      `<p>Elige un préstamo con saldo pendiente.</p><div class="pick">${data.prestamos
        .filter((p) => p.saldo)
        .map((p) =>
          btn(
            "pagar",
            `<span>${esc(client(p.cliente).nombre)}<small>#${p.id} · ${date(p.inicio)}</small></span><b>${money(p.saldo)}</b>`,
            p.id,
            "movement",
          ),
        )
        .join("")}</div>`,
    );
  if (a === "reset-audit") {
    for (const key in auditFilters) auditFilters[key]="";
    return render();
  }
  if (a === "cerrar") return dlg.close();
  if (a === "libro") return kardex(client(id));
  if (a === "kardex") return kardex(client(p.cliente), p);
  if (a === "ficha") return profile(client(id));
  if (a === "ver") return detail(p);
  if (a === "filtrar") {
    filter = b.dataset.id;
    sessionStorage.setItem("cartera.filter", filter);
    document.querySelectorAll(".tools [data-a=filtrar]").forEach(option => {
      option.classList.toggle("on", option === b);
      option.setAttribute("aria-pressed", String(option === b));
    });
    return list();
  }
  if (a === "editar-cliente") return form("Editar cliente","clientes",camposCliente,id,client(id));
  if (a.startsWith("anular-") && data.puesto !== 1) return;
  if (a === "anular-prestamo") {
    if (p.pagos.length) return modal("Préstamo con pagos",
      `<p>Este préstamo tiene pagos vigentes por ${money(p.abonado)}. Revisa cada pago antes de anularlo.</p>${btn("ver","Volver al préstamo",id)}`);
    return form("Anular préstamo #" + id,"prestamos",
      `<p>${esc(client(p.cliente).nombre)} · Capital ${money(p.capital)}. Se retirará del saldo por cobrar un total de ${money(p.total)}. El historial quedará en Auditoría.</p>`,id,p,true);
  }
  if (a === "editar-pago" || a === "anular-pago") {
    const loan = data.prestamos.find(l => l.pagos.some(x => x.id === id));
    const receipt = loan.pagos.find(x => x.id === id);
    const available = loan.saldo + receipt.importe;
    const description = `<p>${esc(client(loan.cliente).nombre)} · Préstamo #${loan.id}<br>Pago de ${money(receipt.importe)} del ${date(receipt.fecha)}</p>`;
    if (a === "anular-pago") return form("Anular pago #" + id,"pagos",
      description + `<p>El saldo pendiente pasará de ${money(loan.saldo)} a ${money(available)}. La anulación quedará en Auditoría.</p>`,loan.id,receipt,true);
    form("Editar pago #" + id,"pagos",description +
      input("Importe (BOB)","importe","number",amount + ` max="${available/100}"`) +
      input("Fecha","fecha","date",`required min="${loan.inicio}" max="${today}"`) +
      '<label class="wide">Nota (opcional)<input name="nota" maxlength="240"></label><p id="balance-preview" aria-live="polite"></p>',
      loan.id,receipt);
    const f = dlg.querySelector("form");
    f.oninput = () => {
      const balance = available - Math.round(f.importe.value*100);
      q("#balance-preview").textContent = balance < 0 ? "El pago supera el saldo." : "Saldo pendiente: " + money(balance);
    };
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
        camposCliente,
    );
  if (a === "crear" || a === "editar-prestamo") {
    const editing = a === "editar-prestamo";
    form(
      editing ? "Editar préstamo #" + id : "Nuevo préstamo",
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
        input("Interés acordado (%)","tasa","number",'required value="0" min="0" max="100" step="0.01"') +
        input(
          "Fecha de entrega",
          "inicio",
          "date",
          `required value="${today}" max="${today}"`,
        ) +
        `<label>Forma de pago<select name="plan">${paymentOptions}</select></label>` +
        '</section><section class="loan-section wide"><h3 tabindex="-1">Fechas y cuotas</h3>' +
        '<label><span id="due">Fecha de pago acordada</span><input type="date" name="primera" required></label>' +
        '<label hidden id="count">Número de cuotas<input type="number" name="numero" required min="1" max="360" value="1"></label>' +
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
      f.plan.value = data.ajustes?.plan || "single";
      f.tasa.value = (data.ajustes?.tasa_inicial ?? 0) / 100;
    }
    f.oninput = () => {
      const installments = f.plan.value !== "single";
      if (q("#count").hidden === installments) {
        q("#count").hidden = !installments;
        f.numero.min = installments ? 2 : 1;
        f.numero.value = installments ? 2 : 1;
        q("#due").textContent = installments
          ? "Fecha de la primera cuota"
          : "Fecha de pago acordada";
      }
      const first = f.primera.closest(".date-field").querySelector("label input");
      if (f.primera.value) first.setCustomValidity(
        f.primera.value <= f.inicio.value
          ? "Elige una fecha posterior al préstamo."
          : "",
      );

      const capital = Math.round(f.capital.value * 100),
        total =
          capital +
          Math.floor((capital * Math.round(f.tasa.value * 100) + 5000) / 10000);
      const n = Number(f.numero.value);
      const invalid = editing && total < p.abonado;
      if (editing) f.capital.setCustomValidity(invalid ? "El total no puede ser menor que lo cobrado." : "");
      const lines = [["Capital",capital],["Interés",total-capital],["Total acordado",total]];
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
    if (editing) {
      f.numero.value = p.numero;
      f.oninput();
    } else loanSteps(f);
  }
  if (a === "pagar")
    form(
      "Registrar pago · #" + id,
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
        '<label class="wide">Nota (opcional)<input name="nota" maxlength="240" placeholder="Ej. Abono en efectivo"></label>',
      id,
    );
};
let correoValido, errorCorreo, errorAcceso, camposCliente, validarFormularioCliente;
Promise.all([import("/calendario.mjs"), import("/correo.mjs"), import("/cliente.mjs")]).then(([module, correo, cliente]) => {
    ({ camposCliente, validarFormularioCliente } = cliente);
    ({ correoValido, errorCorreo, errorAcceso } = correo);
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
      if (location.hash.startsWith("#restablecer=")) history.replaceState(null, "", "#recuperar");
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
    { length: 30 },
    (_, i) =>
      `<path d="M0 ${255 + i * 3} C190 ${420 + i * 4} 330 ${-60 + i * 10} 610 ${110 + i * 6}"/>`,
  ).join("");
  return `<svg class="ledger" viewBox="0 0 600 420" fill="none" aria-hidden="true">
 <g stroke="#61dace" stroke-opacity=".25">${lines}</g>
 <g transform="rotate(-12 307 207)"><rect x="170" y="55" width="248" height="306" rx="26" fill="#13616d" stroke="#2a9a9a"/></g>
 <g transform="rotate(7 316 202)">
 <rect x="197" y="46" width="244" height="301" rx="23" fill="#f7f9fa"/>
 <rect x="226" y="77" width="47" height="47" rx="13" fill="#006d70"/>
 <path d="M239 112V99m10 13V94m10 18V87" stroke="white" stroke-width="5"/>
 <path d="M292 94h102" stroke="#254d5b" stroke-width="11" stroke-linecap="round"/>
 <path d="M292 111h68M235 157h165" stroke="#bbd2d9" stroke-width="7" stroke-linecap="round"/>
 <g stroke-linecap="round" stroke-width="9" stroke="#c9dae0">${[195, 238, 281].map((y) => `<path d="M271 ${y}h98"/><circle cx="241" cy="${y}" r="13" fill="#e2f5f7" stroke="none"/><path d="M235 ${y}l4 4 8-9" stroke="#006d70" stroke-width="3"/>`).join("")}</g></g>
 <circle cx="421" cy="304" r="57" fill="#0a263c"/><circle cx="421" cy="304" r="49" fill="#4ee4d1"/><path d="m399 304 15 15 30-33" stroke="#0a263c" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>
 </svg>`;
}
function presentation() {
  const sections = [
    [
      "clientes",
      "Clientes",
      "Consulta los datos y el historial de cada persona.",
    ],
    [
      "inicio",
      "Préstamos",
      "Revisa el capital, los intereses y las fechas de cada cuota.",
    ],
    [
      "pagos",
      "Pagos",
      "Registra abonos y comprueba cuánto falta por cobrar en BOB.",
    ],
  ];
  main.innerHTML = `<section class="welcome-panel">
 <div class="welcome-top">${q("nav strong").outerHTML}<span><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3"/></svg>Acceso privado</span>${themeButton()}</div>
 <div class="welcome-hero">
 <div><h1>Tus préstamos,<br><em>en orden.</em></h1>
 <p>Organiza clientes, préstamos y pagos en un solo lugar. Las prestamistas pueden consultar los mismos saldos y vencimientos.</p>
 <a class="enter" href="#acceso">Ingresar ${icon("arrow")}</a></div>
 ${ledgerGraphic()}</div>
 <div class="welcome-features">${sections.map(([key, name, desc]) => `<article><span>${icon(key)}</span><div><h2>${name}</h2><p>${desc}</p></div></article>`).join("")}</div>
 </section>
 <section class="guide" aria-labelledby="steps-title">
   <h2 id="steps-title">Cómo se organizan los préstamos</h2>
   <ol class="steps">
     <li><h3>Registra al cliente</h3><p>Busca su nombre o teléfono. Si es la primera vez que le prestan, crea su ficha con el nombre y la cédula de identidad.</p></li>
     <li><h3>Anota lo acordado</h3><p>Indica el capital en BOB, el interés y la fecha de entrega. Elige un pago único o cuotas y revisa las fechas antes de guardar.</p></li>
     <li><h3>Registra cada pago</h3><p>Anota el monto y la fecha del abono. Las dos pueden consultar cuánto pagó el cliente y qué saldo queda pendiente.</p></li>
   </ol>
 </section>
 <section class="guide" aria-labelledby="overview-title">
   <h2 id="overview-title">Todo claro en un solo lugar</h2>
   <div class="welcome-features">
     <article><span>${icon("resumen")}</span><div><h3>Capital e interés acordado</h3><p>El total a devolver suma el capital prestado y el interés pactado para ese préstamo.</p></div></article>
     <article><span>${icon("clock")}</span><div><h3>Fechas de pago y vencimientos</h3><p>Consulta cuándo vence cada cuota y cuáles siguen pendientes o están atrasadas.</p></div></article>
     <article><span>${icon("auditoria")}</span><div><h3>Abonos y saldo por cobrar</h3><p>En la ficha del cliente puedes revisar el historial de pagos y el saldo de cada préstamo.</p></div></article>
   </div>
 </section>`;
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
    ${q("nav strong").outerHTML}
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
      const saved = sessionStorage.getItem("cartera.page");
      if (canOpen(saved, result)) page = saved;
      const status = sessionStorage.getItem("cartera.filter");
      if (page === "inicio" && ["Al día","Atrasado","Pagado"].includes(status)) filter = status;
      return showAccount(result);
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
      document.body.classList.add("locked");
      main.innerHTML = '<div class="startup" role="status"><strong>Préstamos Moralba</strong><p>Cerrando sesión…</p><div class="startup-track"></div></div>';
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
