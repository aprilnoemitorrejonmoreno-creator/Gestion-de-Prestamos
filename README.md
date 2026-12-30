# Cartera de préstamos en bolivianos

## Acceso

- **Cartera compartida**. Abre iniciar.bat o ejecuta npm start. Visita http://127.0.0.1:3080. Requiere Supabase Auth, la migración y una cuenta habilitada. El proceso solo escucha en este equipo.


La base anterior datos/cartera.sqlite se conserva sin importar sus registros. El modo compartido no recurre a SQLite si falla la conexión.

## Supabase en la nube

La aplicación usa el proyecto gestion-de-prestamos y se ejecuta con Node.js 24. Ejecuta npm ci al instalar. En .env configura SUPABASE_URL y SUPABASE_PUBLISHABLE_KEY del mismo proyecto. No subas .env al repositorio. No se necesita Docker.

Las migraciones de supabase/migrations ya están aplicadas. La sesión de la aplicación se cifra en el servidor y dura como máximo una hora. Cierra sesión al terminar.

## Perfiles e invitaciones

En Ajustes > Mi perfil cada persona guarda el nombre que se muestra en el menú y en Auditoría. Al cambiarlo, los movimientos anteriores también muestran el nombre actual. El identificador del responsable no cambia.

Solo la cuenta con puesto 1 puede invitar por correo. En Ajustes > Invitar a la cartera introduce el correo y confirma que la persona debe consultar y modificar los registros compartidos. La lista permite reenviar o cancelar mientras el alta siga pendiente. Cancelar evita que esa invitación habilite la cartera, aunque el correo ya esté enviado.

El enlace abre un formulario de nombre, contraseña y confirmación. Se requiere un correo invitado y confirmado, una contraseña guardada y el mismo identificador de Supabase Auth que figura en la invitación. El puesto se asigna automáticamente. No hay límite de dos cuentas. El script autorizar.sql queda reservado para la primera cuenta de una instalación nueva.

## Datos y cálculos

Las tablas públicas se identifican por el prefijo cartera_. La moneda es fija en bolivianos (BOB). Los importes se guardan en centavos enteros y la tasa en centésimas de punto porcentual. Cada préstamo conserva capital, interés total, entrega, primer vencimiento, periodicidad y número de cuotas. El interés se calcula una sola vez. Las cuotas se derivan de estas condiciones. El reparto de centavos comienza por la primera cuota. Los pagos cubren los vencimientos más antiguos. El método elegido en Ajustes cambia el desglose histórico sin modificar el saldo. Las fechas se interpretan en Bolivia.

Los datos se actualizan al guardar, al recuperar el foco y cada 30 segundos con la vista activa, fuera de formularios y búsquedas. La auditoría registra los cambios de datos, con el UUID y el puesto del usuario, fecha, operación y valores anteriores y posteriores. La pantalla muestra los últimos 100 eventos. Las asignaciones de acceso hechas por SQL administrativo conservan el rol de base de datos. Las cuentas no pueden alterar el historial.

## Pruebas

npm test verifica las políticas de acceso, los pagos, los saldos y la auditoría en memoria, sin escribir en Supabase.

## Netlify y correo de Supabase

Publica public/ y netlify/functions según netlify.toml. Configura SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY y SESSION_KEY (32 bytes aleatorios en hexadecimal, estables). No subas archivos .env ni claves administrativas. Las invitaciones se tramitan mediante la función de Supabase segunda-prestamista. Comprueba la sesión con Auth dentro de la función y limita el envío al puesto 1 en PostgreSQL. Al desplegarla configura verify_jwt en false para que el controlador valide el token con getUser.

Configuración inicial en Supabase Auth:

1. En URL Configuration, establece Site URL en https://cartera-personal-bo.netlify.app sin barra final y permite la URL de destino https://cartera-personal-bo.netlify.app/.
2. Desactiva las altas públicas. Habilita el proveedor de correo, la confirmación de correo y configura un remitente SMTP para enviar a destinatarios externos al equipo de Supabase. Las credenciales del remitente solo se introducen en el panel de Supabase.
3. En Email Templates > Invite user pega el contenido de supabase/templates/invite.html. El enlace debe contener #invitacion= seguido del TokenHash. La plantilla predeterminada no abre el formulario de Cartera.
4. Comprueba el envío con una destinataria autorizada. No reenvíes enlaces privados ni los publiques.

Para recuperar una cuenta ya habilitada, verifica la identidad de la titular y ejecuta admin/enlace.ps1 con -Tipo recovery en la PC administradora. No uses el generador local para altas nuevas.
