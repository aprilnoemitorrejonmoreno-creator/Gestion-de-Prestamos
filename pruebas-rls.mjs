import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { expand } from "./compartida.mjs";
const sql = readdirSync("supabase/migrations").filter(x => x.endsWith(".sql")).sort()
  .map(x => readFileSync("supabase/migrations/" + x, "utf8")).join("\n");
// Solo memoria. La primera ejecución verifica tipos y permisos sin cuentas.
// La segunda usa identificadores enteros de prueba en lugar de identidades Auth.
async function setup(type) {
  const db = new PGlite();
  await db.exec(`create role service_role; create role anon; create role authenticated; create schema auth;
 create table auth.users(id ${type} primary key, email text, invited_at timestamptz, email_confirmed_at timestamptz, deleted_at timestamptz, is_anonymous boolean default false, encrypted_password text);
 create function auth.uid() returns ${type} language sql stable as
 $$ select nullif(current_setting('test.actor',true),'')::${type} $$;
 grant usage on schema auth to authenticated;`);
  await db.exec(sql.replaceAll("uuid", type));
  return db;
}
const empty = await setup("uuid");
await empty.exec("set role anon");
await assert.rejects(
  empty.query("select public.cartera_estado()"),
  /permission denied/,
);
await empty.exec("set role authenticated");
assert.equal(
  (await empty.query("select public.cartera_estado() as s")).rows[0].s,
  null,
);
await empty.close();
const db = await setup("integer");
const run = (sql) => db.exec(sql);
const state = async () =>
  expand((await db.query("select public.cartera_estado() as s")).rows[0].s);
await run(
  "insert into auth.users values(1),(2),(3); insert into cartera_priv.accesos(puesto,usuario) values(1,1),(2,2);set role authenticated;set test.actor='1'",
);
await run(
  "insert into public.cartera_clientes(nombre,documento) values('Prueba','TEST'); insert into public.cartera_prestamos(cliente,capital,tasa,inicio,primera,numero,plan) values(1,100000,525,'2024-01-01','2024-01-31',3,'monthly')",
);
await run("set test.actor='2'");
assert.equal((await state()).clientes.length, 1);
assert.equal((await state()).ajustes.tasa_inicial, 0);
await run(
  "insert into public.cartera_pagos(prestamo,importe,fecha,nota) values(1,20000,'2024-02-02','parcial');update public.cartera_ajustes set dias=3,metodo='capital',tasa_inicial=825",
);
await run("set test.actor='1'");
const s = await state(),
  p = s.prestamos[0];
assert.equal(p.total, 105250);
assert.equal(p.saldo, 85250);
assert.equal(p.abonado, 20000);
assert.equal(p.cuotas[1].fecha, "2024-02-29");
await assert.rejects(run("insert into public.cartera_pagos(prestamo,importe,fecha) values(1,20000,'2024-02-02')"), /Pago coincidente/);
assert.equal(p.pagos[0].nota, "parcial");
assert.equal(s.ajustes.dias, 3);
assert.equal(s.ajustes.tasa_inicial, 825);
assert.equal(p.tasa, 525);
for (const invalid of [-1, 10001]) {
  await assert.rejects(run("update public.cartera_ajustes set tasa_inicial=" + invalid), /check constraint/);
}
assert.deepEqual(
  s.actividad.slice(0, 4).map((x) => x.puesto),
  [2, 2, 1, 1],
);
await assert.rejects(
  run(
    "insert into public.cartera_pagos(prestamo,importe,fecha) values(1,85251,'2024-03-01')",
  ),
  /supera/,
);
await assert.rejects(
  run("delete from public.cartera_auditoria"),
  /permission denied/,
);
await assert.rejects(
  run("update cartera_priv.accesos set puesto=2"),
  /permission denied/,
);
await run("set test.actor='3'");
assert.equal(
  (await db.query("select * from public.cartera_clientes")).rows.length,
  0,
);
await assert.rejects(
  run("insert into public.cartera_clientes(nombre,documento) values('X','Y')"),
  /row-level security/,
);
const invite = async args => (await db.query("select public.cartera_invitaciones("+args+") as r")).rows[0].r;
const profile = async () => (await db.query("select public.cartera_perfil('Ana Rojas') as ok")).rows[0].ok;
await assert.rejects(invite("1,'estado'"), /permission denied/);
assert.equal(await profile(),false);
await run("reset role;update auth.users set email='tres@example.invalid',invited_at=now() where id=3;set role service_role");
await assert.rejects(invite("2,'estado'"), /Sin permiso/);
await invite("1,'reservar','tres@example.invalid'");
const temp = () => db.query("select public.cartera_temporal('tres@example.invalid',repeat('a',64)) as t").then(r=>r.rows[0].t);
await run("select public.cartera_emitir(1,'tres@example.invalid',1,3,repeat('a',64)||'.cifrado')");
assert.ok(await temp());
await run("reset role;update cartera_priv.invitacion set creada=now()-interval '61 minutes';set role service_role");
assert.equal(await temp(),null);
await invite("1,'cancelar','tres@example.invalid',1");
assert.equal(await temp(),null);
await run("set role authenticated");
assert.equal(await profile(),false);
await run("set role service_role");
await invite("1,'reservar','tres@example.invalid'");
await assert.rejects(invite("1,'vincular','tres@example.invalid',1,3"), /Actualiza/);
await invite("1,'vincular','tres@example.invalid',2,3");
await run("set role authenticated");
assert.equal(await profile(),false);
await run("reset role; update auth.users set email_confirmed_at=now(),encrypted_password='ok' where id=3; set role authenticated");
assert.equal(await profile(),true);
assert.equal((await state()).puesto,3);
assert.equal((await state()).nombre,'Ana Rojas');
assert.equal((await state()).actividad[0].usuario,'Ana Rojas');
await run("set role service_role");
assert.equal((await invite("1,'estado'")).pendientes.length,0);
await db.close();
console.log("OK: RLS, auditoría, pagos, invitaciones, tercera cuenta y nombres");
