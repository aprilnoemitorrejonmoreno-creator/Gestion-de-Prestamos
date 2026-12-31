# Cartera de préstamos en bolivianos

## Acceso

- **Cartera compartida**. Abre iniciar.bat o ejecuta npm start. Visita http://127.0.0.1:3080. Requiere Supabase Auth, la migración y una cuenta habilitada. El proceso solo escucha en este equipo.


La base anterior datos/cartera.sqlite se conserva sin importar sus registros. El modo compartido no recurre a SQLite si falla la conexión.

## Supabase en la nube

La aplicación usa el proyecto gestion-de-prestamos y se ejecuta con Node.js 24. Ejecuta npm ci al instalar. En .env configura SUPABASE_URL y SUPABASE_PUBLISHABLE_KEY del mismo proyecto. No subas .env al repositorio. No se necesita Docker.

Las migraciones de supabase/migrations ya están aplicadas. La sesión de la aplicación se cifra en el servidor y dura como máximo una hora. Cierra sesión al terminar.

## Perfiles e invitaciones

En Mi perfil, desde el menú lateral, cada persona guarda el nombre que se muestra en el menú y en Auditoría. Al cambiarlo, los movimientos anteriores también muestran el nombre actual. El identificador del responsable no cambia.

Solo la cuenta con puesto 1 puede generar contraseñas temporales. En Invitaciones introduce el correo que se usará como identificador de acceso. Comprueba personalmente la identidad de la destinataria, ya que el sistema no verifica que sea propietaria del buzón. Comparte el mensaje únicamente en su chat privado. La clave temporal es de un solo uso y vence a los 60 minutos como máximo. Si se extravía, cancela la invitación o genera otra clave.

En la pantalla de acceso se ingresa el correo y la clave temporal. La cartera permanece bloqueada hasta que la invitada escribe su nombre y elige una contraseña personal. Supabase verifica la invitación y la aplicación asigna el puesto automáticamente. El código de invitación se guarda cifrado y la clave temporal solo se muestra al generarla. No se necesita configurar SMTP.

## Datos y cálculos

Las tablas públicas se identifican por el prefijo cartera_. La moneda es fija en bolivianos (BOB). Los importes se guardan en centavos enteros y la tasa en centésimas de punto porcentual. Cada préstamo conserva capital, interés total, entrega, primer vencimiento, periodicidad y número de cuotas. El interés se calcula una sola vez. Las cuotas se derivan de estas condiciones. El reparto de centavos comienza por la primera cuota. Los pagos cubren los vencimientos más antiguos. El método elegido en Parámetros cambia el desglose histórico sin modificar el saldo. Las fechas se interpretan en Bolivia.

Los datos se actualizan al guardar, al recuperar el foco y cada 30 segundos con la vista activa, fuera de formularios y búsquedas. La auditoría registra los cambios de datos, con el UUID y el puesto del usuario, fecha, operación y valores anteriores y posteriores. La pantalla muestra los últimos 100 eventos. Las asignaciones de acceso hechas por SQL administrativo conservan el rol de base de datos. Las cuentas no pueden alterar el historial.

## Pruebas

npm test verifica las políticas de acceso, los pagos, los saldos y la auditoría en memoria, sin escribir en Supabase.

## Netlify y Supabase

Publica public/ y netlify/functions según netlify.toml. Configura SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY y SESSION_KEY (32 bytes aleatorios en hexadecimal, estables). No subas archivos .env ni claves administrativas. Las invitaciones se tramitan mediante la función de Supabase segunda-prestamista. Comprueba la sesión con Auth dentro de la función y limita el envío al puesto 1 en PostgreSQL. Al desplegarla configura verify_jwt en false para que el controlador valide el token con getUser.

En Supabase Auth desactiva las altas públicas. Las invitaciones se generan en el servidor sin enviar mensajes de correo. No compartas claves administrativas ni las introduzcas en la aplicación.

Para recuperar una cuenta, abre `/#recuperar`. En Supabase, entra en Authentication → Emails → Templates → Reset password y reemplaza el cuerpo completo por el contenido de `supabase/templates/recovery.html`. Guarda los cambios. En Authentication → Sign In / Providers → Email revisa que Email OTP Length sea 6. La configuración local no actualiza la plantilla alojada. Solicita un nuevo correo después de guardarla.

El servidor pide un código nuevo con resetPasswordForEmail y comprueba los seis dígitos con verifyOtp de tipo recovery. El permiso para cambiar la contraseña caduca en cinco minutos. Se cifra en el servidor y Supabase comprueba su huella una sola vez, incluso si Netlify cambia de instancia.

Para cambiar el correo desde **Mi perfil → Cambiar correo**, en Supabase entra en Authentication → Emails → Templates → Change Email Address y reemplaza el cuerpo completo por el contenido de `supabase/templates/email_change.html`. Guarda los cambios. En Authentication → Sign In / Providers → Email revisa si tienes activada la doble confirmación (*Secure email change*): en el plan Free de Supabase conviene desactivarla para no agotar el límite de 2 correos/hora del SMTP integrado al cambiar un correo.
