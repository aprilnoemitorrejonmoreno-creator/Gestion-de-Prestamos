import assert from "node:assert/strict";
import { erroresCliente } from "./public/cliente.mjs";

const cliente = { nombre: "María José Núñez", documento: "00123456" };
assert.deepEqual(erroresCliente(cliente), {});
assert.deepEqual(erroresCliente({...cliente, documento:"64546566", telefono:"63478563"}), {});
assert.deepEqual(erroresCliente({...cliente, documento:"  00123456 ", telefono:" 01234567  "}), {});
assert.deepEqual(erroresCliente({...cliente, telefono:"   "}), {});
assert.deepEqual(erroresCliente({...cliente, correo:null}), {});
assert.deepEqual(erroresCliente({...cliente, correo:undefined}), {});
assert.deepEqual(erroresCliente({...cliente, correo:"   "}), {});
assert.deepEqual(erroresCliente({...cliente, nombre:"Muñoz".normalize("NFD"), telefono:"01234567", correo:"ana+1@dominio.com"}), {});
assert.deepEqual(erroresCliente({...cliente, telefono:"", correo:""}), {});
for (const [field, values] of Object.entries({
  nombre: ["", " ", "María1", "José-Luis", "Peña!", "Ana\nPérez"],
  documento: ["", "1234567", "123456789", "12 34567", "1234567a", 12345678],
  telefono: ["1234567", "123456789", "1234567a", "+1234567", "1234 567"],
  correo: ["correo", "ana@", "@dominio.com", "a@b", "a b@dominio.com"],
})) {
  for (const value of values) assert.ok(erroresCliente({...cliente,[field]:value})[field]);
}
console.log("OK: nombre, cédula, teléfono y correo");
