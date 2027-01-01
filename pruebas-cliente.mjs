import assert from "node:assert/strict";
import { erroresCliente, camposExtendidosCliente, fechaIsoValida, parsearUbicacionMaps, erroresDuplicadosCliente } from "./public/cliente.mjs";

const hoy = "2027-01-01";
const cliente = {
  nombre: "María José Núñez",
  documento: "00123456",
  telefono: "71234567",
  correo: "maria@dominio.com",
  documento_vencimiento: "2030-05-15",
  domicilio_direccion: "Av. Banzer #450",
  domicilio_detalle: "Casa de dos pisos, portón verde",
  negocio_direccion: "Mercado Mutualista, Puesto 12",
  negocio_detalle: "Pasillo C, al lado de la farmacia",
  actividad_economica: "Venta de abarrotes",
  actividad_inicio: "2020-03-10",
};

assert.deepEqual(erroresCliente(cliente, { hoy }), {});
assert.deepEqual(erroresCliente({ ...cliente, documento: "64546566", telefono: "63478563" }, { hoy }), {});
assert.deepEqual(erroresCliente({ ...cliente, documento: "  00123456 ", telefono: " 01234567  " }, { hoy }), {});
assert.deepEqual(erroresCliente({ ...cliente, nombre: "Muñoz".normalize("NFD"), telefono: "01234567", correo: "ana+1@dominio.com" }, { hoy }), {});

// Opcionales vacíos, nulos o con texto normal.
assert.deepEqual(
  erroresCliente(
    {
      ...cliente,
      referencia_familiar: "",
      referencia_comercial: "   ",
      conyuge: null,
      bienes_hogar: undefined,
      bienes_negocio: "Vitrina, congeladora",
    },
    { hoy },
  ),
  {},
);
assert.equal(camposExtendidosCliente({ ...cliente, referencia_familiar: "   " }).referencia_familiar, null);
assert.equal(camposExtendidosCliente(cliente).domicilio_direccion, "Av. Banzer #450");

// Validación de campos inválidos o faltantes.
for (const [field, values] of Object.entries({
  nombre: ["", " ", "María1", "José-Luis", "Peña!", "Ana\nPérez"],
  documento: ["", "1234567", "123456789", "12 34567", "1234567a", 12345678],
  documento_vencimiento: ["", "   ", "2026-02-30", "15/05/2030", "1899-12-31"],
  telefono: ["", "   ", "1234567", "123456789", "1234567a", "+1234567", "1234 567"],
  correo: ["", "   ", null, undefined, "correo", "ana@", "@dominio.com", "a@b", "a b@dominio.com"],
  domicilio_direccion: ["", "   ", "x".repeat(241)],
  domicilio_detalle: ["", "   ", "x".repeat(501)],
  negocio_direccion: ["", "   ", "x".repeat(241)],
  negocio_detalle: ["", "   ", "x".repeat(501)],
  actividad_economica: ["", "   ", "x".repeat(161)],
  actividad_inicio: ["", "   ", "2026-02-29", "2027-01-02"],
  referencia_familiar: ["x".repeat(241)],
  referencia_comercial: ["x".repeat(241)],
  conyuge: ["x".repeat(161)],
  bienes_hogar: ["x".repeat(601)],
  bienes_negocio: ["x".repeat(601)],
})) {
  for (const value of values) assert.ok(erroresCliente({ ...cliente, [field]: value }, { hoy })[field], `${field}=${String(value)}`);
}

assert.equal(fechaIsoValida("2024-02-29"), true);
assert.equal(fechaIsoValida("2025-02-29"), false);

// Ubicación opcional (coordenadas y enlaces seguros de Google Maps).
assert.deepEqual(
  erroresCliente({ ...cliente, domicilio_ubicacion: "", negocio_ubicacion: null }, { hoy }),
  {},
);
assert.equal(parsearUbicacionMaps("-17.783327, -63.182140")?.url, "https://www.google.com/maps?q=-17.783327%2C-63.18214");
assert.equal(parsearUbicacionMaps("https://maps.app.goo.gl/abc123")?.tipo, "url");
assert.equal(parsearUbicacionMaps("https://www.google.com/maps?q=-17.78,-63.18")?.tipo, "url");
assert.equal(parsearUbicacionMaps("https://maps.google.com/?q=Santa+Cruz")?.tipo, "url");
assert.equal(parsearUbicacionMaps("https://goo.gl/maps/xyz")?.tipo, "url");
for (const bad of ["95, -63", "-17, 190", "texto libre", "http://maps.google.com/?q=1,1", "javascript:alert(1)", "https://evil.com/maps?q=1,1", "https://www.google.com/search?q=1"]) {
  assert.equal(parsearUbicacionMaps(bad), null, `debe rechazar ${bad}`);
  assert.ok(erroresCliente({ ...cliente, domicilio_ubicacion: bad }, { hoy }).domicilio_ubicacion, `error para ${bad}`);
}
assert.equal(camposExtendidosCliente({ ...cliente, domicilio_ubicacion: "-17.783327, -63.182140" }).domicilio_ubicacion, "-17.783327, -63.18214");
assert.equal(camposExtendidosCliente({ ...cliente, negocio_ubicacion: "  " }).negocio_ubicacion, null);

// Unicidad de nombre, cédula, teléfono y correo (alta y edición).
const existentes = [
  { id: 1, nombre: "María José Núñez", documento: "00123456", telefono: "71234567", correo: "maria@dominio.com" },
];
assert.deepEqual(
  erroresDuplicadosCliente(
    { nombre: "  maría   josé  núñez ", documento: "00123456", telefono: "71234567", correo: "MARIA@DOMINIO.COM" },
    existentes,
  ),
  {
    nombre: "Ya existe un cliente registrado con este nombre completo.",
    documento: "Ya existe un cliente con esta cédula de identidad.",
    telefono: "Ya existe un cliente registrado con este número de celular.",
    correo: "Ya existe un cliente registrado con este correo electrónico.",
  },
);
assert.deepEqual(
  erroresDuplicadosCliente(
    { nombre: "María José Núñez", documento: "00123456", telefono: "71234567", correo: "maria@dominio.com" },
    existentes,
    1,
  ),
  {},
);
assert.deepEqual(
  erroresDuplicadosCliente(
    { nombre: "Carlos Pérez", documento: "98765432", telefono: "79998888", correo: "carlos@dominio.com" },
    existentes,
  ),
  {},
);

console.log("OK: nombre, cédula, vencimiento CI, domicilio, negocio, Google Maps, actividad, referencias, bienes, teléfono, correo y unicidad");
