# Cartera de préstamos en bolivianos

## Acceso

- **Cartera compartida**. Abre iniciar.bat o ejecuta npm start. Visita http://127.0.0.1:3080. Requiere Supabase Auth, la migración y una cuenta habilitada. El proceso solo escucha en este equipo.


La base anterior datos/cartera.sqlite se conserva sin importar sus registros. El modo compartido no recurre a SQLite si falla la conexión.

## Supabase en la nube

La aplicación usa el proyecto gestion-de-prestamos y se ejecuta con Node.js 24. Ejecuta npm ci al instalar. En .env configura SUPABASE_URL y SUPABASE_PUBLISHABLE_KEY del mismo proyecto. No subas .env al repositorio. No se necesita Docker.

Las migraciones de supabase/migrations ya están aplicadas. La sesión de la aplicación se cifra en el servidor y dura como máximo una hora. Cierra sesión al terminar.

## Alta de las dos personas

1. Invita a cada prestamista por separado. Una cuenta sin puesto no puede consultar la cartera.
2. Después de comprobar su identidad y activación, usa supabase/autorizar.sql en el editor SQL administrativo. Indica el puesto libre (1 o 2) en destino y sustituye null en cuenta por el UUID confirmado entre comillas simples. La otra cuenta puede habilitarse más adelante.

## Datos y cálculos

Las tablas públicas se identifican por el prefijo cartera_. La moneda es fija en bolivianos (BOB). Los importes se guardan en centavos enteros y la tasa en centésimas de punto porcentual. Cada préstamo conserva capital, interés total, entrega, primer vencimiento, periodicidad y número de cuotas. El interés se calcula una sola vez. Las cuotas se derivan de estas condiciones. El reparto de centavos comienza por la primera cuota. Los pagos cubren los vencimientos más antiguos. El método elegido en Ajustes cambia el desglose histórico sin modificar el saldo. Las fechas se interpretan en Bolivia.

Los datos se actualizan al guardar, al recuperar el foco y cada 30 segundos con la vista activa, fuera de formularios y búsquedas. La auditoría registra los cambios de datos, con el UUID y el puesto del usuario, fecha, operación y valores anteriores y posteriores. La pantalla muestra los últimos 100 eventos. Las asignaciones de acceso hechas por SQL administrativo conservan el rol de base de datos. Las cuentas no pueden alterar el historial.

## Pruebas

npm test verifica las políticas de acceso, los pagos, los saldos y la auditoría en memoria, sin escribir en Supabase.

## Netlify Free e invitaciones privadas

Publica únicamente public/ y la función de netlify/functions siguiendo netlify.toml. En Netlify configura SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY y SESSION_KEY (32 bytes aleatorios en hexadecimal, estables). Nunca subas .env, datos/ ni claves administrativas. Revisa el consumo mensual del plan gratuito.

En Supabase Auth configura Site URL con la dirección HTTPS definitiva. Desactiva el registro abierto. Verifica cada correo y la identidad del contacto de WhatsApp antes de invitarlo.

Desde PowerShell ejecuta .\admin\enlace.ps1 y proporciona el sitio definitivo, el correo y una clave secreta temporal de este proyecto de Supabase en el campo oculto. La herramienta crea una invitación sin enviar correos y copia el mensaje al portapapeles. No compartas esa clave administrativa ni la configures en Netlify. Genera un enlace por vez y pega cada mensaje solamente en el chat privado correspondiente. Borra el historial del portapapeles al terminar y revoca la clave temporal.

Tras la activación, comprueba los UUID y autoriza cada cuenta según el apartado de alta. La creación de contraseña por sí sola no habilita la lectura de la cartera. Para recuperar acceso verifica la identidad de la titular y ejecuta .\admin\enlace.ps1 -Tipo recovery con su correo ya registrado.
