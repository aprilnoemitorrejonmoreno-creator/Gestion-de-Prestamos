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
await assert.rejects(
  run("insert into public.cartera_clientes(nombre,documento) values('Duplicado','TEST')"),
  /duplicate key/,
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
const cancelled = await invite("1,'cancelar','tres@example.invalid',1");
assert.equal(cancelled.cancelada_id, 3);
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
// Edición, anulaciones y trazabilidad sin conectar con la base real.
await run("set role authenticated;set test.actor='2'");
const permiso = async (consumir) => (await db.query("select public.cartera_permiso_recuperacion(repeat('a',64),$1) ok",[consumir])).rows[0].ok;
assert.equal(await permiso(false),true);
await run("set test.actor='1'");
assert.equal(await permiso(true),false);
await run("set test.actor='2'");
assert.equal(await permiso(true),true);
assert.equal(await permiso(true),false);
const change = (tipo, campos, revision=0, anular=false, registro=1) =>
  db.query("select public.cartera_corregir($1,$2,$3,$4,$5,$6)",
    [tipo,registro,revision,anular,"Corrección de prueba",JSON.stringify(campos)]);
const terms = {capital:80000,tasa:500,numero:2,plan:"monthly",inicio:"2024-01-01",primera:"2024-02-01"};
await change("clientes",{nombre:"María Soto",documento:"00123456",telefono:"01020304"});
assert.equal((await state()).clientes[0].documento,"00123456");
await change("prestamos",terms);
await change("pagos",{importe:5000,nota:"Corregido",fecha:"2024-02-03"});
const after=await state();
assert.equal(after.prestamos[0].saldo,79000);
assert.equal(after.prestamos[0].cuotas.length,2);
assert.deepEqual(after.actividad[0].correccion.cambios.importe,[20000,5000]);
assert.equal(after.actividad[0].puesto,2);
await assert.rejects(change("pagos",{},0),/cambió/);
await assert.rejects(change("pagos",{importe:84001,fecha:"2024-02-03"},1),/supera/);
await assert.rejects(change("prestamos",{...terms,capital:2000},1),/menor/);
await assert.rejects(change("prestamos",{...terms,inicio:"2024-02-04",primera:"2024-03-01"},1),/posterior/);
for(const tipo of ["pagos","prestamos"]) {
  await assert.rejects(run("update public.cartera_"+tipo+" set anulado=true"),/permission denied/);
}
// La cuenta invitada (puesto 2) ahora también puede anular pagos y préstamos por RPC.
await assert.rejects(change("prestamos",{},1,true),/primero los pagos/);
await change("pagos",{},1,true);
assert.equal((await state()).prestamos[0].saldo,84000);
await run("insert into public.cartera_pagos(prestamo,importe,fecha) values(1,5000,'2024-02-03')");
const nuevo=(await state()).prestamos[0].pagos[0];
await run("set test.actor='1'");
await change("pagos",{},0,true,nuevo.id);
await change("prestamos",{},1,true);
assert.equal((await state()).prestamos.length,0);
assert.equal((await state()).actividad[0].correccion.anulado,true);
await assert.rejects(run("insert into public.cartera_pagos(prestamo,importe,fecha) values(1,100,'2024-02-04')"),/disponible/);
await run("select public.cartera_gestion_accesos('bloquear',2);set test.actor='2'");
await assert.rejects(change("clientes",{},1),/Sin permiso/);
const access = async (op,id) => (await db.query("select public.cartera_gestion_accesos($1,$2) as s",[op,id])).rows[0].s;
await run("set test.actor='3'");
await assert.rejects(access("eliminar_cuenta",2),/Sin permiso/);
await run("set test.actor='1'");
await assert.rejects(access("eliminar_cuenta",1),/Actualiza/);
assert.equal((await access("eliminar_cuenta",2)).activas.length,1);
await assert.rejects(access("reactivar",2),/Actualiza/);
assert.equal((await access("eliminar_cuenta",3)).activas.length,0);
assert.equal((await state()).actividad[0].tabla,"accesos");
assert.ok((await state()).actividad.some(x=>x.usuario==="Ana Rojas"));
await run("set test.actor='3'");
assert.equal((await db.query("select public.cartera_estado() as s")).rows[0].s,null);
await assert.rejects(change("clientes",{},1),/Sin permiso/);
await run("reset role");
assert.deepEqual((await db.query("select id from auth.users")).rows,[{id:1}]);
assert.equal((await db.query("select count(*)::int as n from cartera_priv.autores_historicos")).rows[0].n,2);
assert.equal((await db.query("select count(*)::int as n from public.cartera_auditoria where actor=2")).rows[0].n>0,true);
// Verifica cálculo de interés simple en PostgreSQL (mensual, anual, fijo, plazo parcial y pagos).
await run("set role authenticated; set test.actor='1'");
await run("insert into public.cartera_prestamos(cliente,capital,tasa,tipo_interes,plazo_meses,inicio,primera,numero,plan) values(1,100000,1000,'mensual',6,'2024-01-01','2024-02-01',6,'monthly')");
await run("insert into public.cartera_prestamos(cliente,capital,tasa,tipo_interes,plazo_meses,inicio,primera,numero,plan) values(1,100000,1000,'anual',6,'2024-01-01','2024-02-01',6,'monthly')");
await run("insert into public.cartera_prestamos(cliente,capital,tasa,tipo_interes,plazo_meses,inicio,primera,numero,plan) values(1,100000,1000,'fijo',6,'2024-01-01','2024-02-01',6,'monthly')");
await run("insert into public.cartera_prestamos(cliente,capital,tasa,tipo_interes,plazo_meses,inicio,primera,numero,plan) values(1,100000,1000,'mensual',1.5,'2024-01-01','2024-01-16',3,'fortnight')");
await run("insert into public.cartera_prestamos(cliente,capital,tasa,tipo_interes,plazo_meses,inicio,primera,numero,plan) values(1,100000,1000,'anual',1.5,'2024-01-01','2024-01-16',3,'fortnight')");
const totalesInteres = (await db.query("select tipo_interes, plazo_meses::text as p, total::bigint::int as total from public.cartera_prestamos where not anulado order by id")).rows;
assert.deepEqual(totalesInteres, [
  { tipo_interes: "mensual", p: "6.00", total: 160000 },
  { tipo_interes: "anual", p: "6.00", total: 105000 },
  { tipo_interes: "fijo", p: "6.00", total: 110000 },
  { tipo_interes: "mensual", p: "1.50", total: 115000 },
  { tipo_interes: "anual", p: "1.50", total: 101250 },
]);
// Pago parcial anticipado y pago final completo sobre el préstamo mensual de 1.600 BOB.
const idMensual = (await db.query("select id from public.cartera_prestamos where not anulado and tipo_interes='mensual' and plazo_meses=6")).rows[0].id;
await run(`insert into public.cartera_pagos(prestamo,importe,fecha) values(${idMensual},50000,'2024-01-10')`);
assert.equal((await state()).prestamos.find(x => x.id === idMensual).saldo, 110000);
await run(`insert into public.cartera_pagos(prestamo,importe,fecha) values(${idMensual},110000,'2024-01-20')`);
assert.equal((await state()).prestamos.find(x => x.id === idMensual).saldo, 0);
// Edición mediante cartera_corregir recalculando correctamente.
const idAnual = (await db.query("select id from public.cartera_prestamos where not anulado and tipo_interes='anual' and plazo_meses=6")).rows[0].id;
await db.query("select public.cartera_corregir('prestamos',$1,0,false,'Cambio a fijo',$2::jsonb)", [
  idAnual,
  JSON.stringify({ capital: 100000, tasa: 1000, tipo_interes: "fijo", plazo_meses: 6, inicio: "2024-01-01", primera: "2024-02-01", numero: 6, plan: "monthly" }),
]);
assert.equal((await db.query("select total::bigint::int as total from public.cartera_prestamos where id=$1", [idAnual])).rows[0].total, 110000);
await run("reset role");
console.log("OK: interés simple en PostgreSQL (mensual, anual, fijo, plazo parcial, pagos y edición)");
console.log("OK: baja de Auth y conservación de autores y operaciones");
console.log("OK: correcciones, saldos, anulaciones y bloqueo");
await db.close();
console.log("OK: RLS, auditoría, pagos, invitaciones, tercera cuenta y nombres");
