# 12. Entorno y despliegue

Guía objetivo. El proyecto inicia desde cero: CC-001 crea el repositorio con estos comandos.

## Ambientes

| Ambiente | Datos | Se despliega |
| --- | --- | --- |
| Local | Ficticios | A mano |
| Pruebas | Ficticios | Al integrar en `main` |
| Producción | Reales | Con aprobación manual |

Cada ambiente tiene su propia base, almacenamiento, secreto de sesiones y cuenta de cobros en modo correspondiente.

## Laboratorio de pruebas

El ambiente de pruebas vive en un contenedor propio del laboratorio Proxmox: `contrucontrol-test`, número 220, con Debian 13, 4 CPU, 8 GB de RAM y 40 GB de disco.

| Elemento | Valor |
| --- | --- |
| Dirección | Interna y asignada por DHCP; conviene reservarla en el router. No se publica aquí |
| Programas | Node 24, PostgreSQL 16 y Caddy |
| Bases | `contrucontrol` para la app y `contrucontrol_integration` para pruebas automáticas |
| Usuarios de base | `cc_admin` migra; `cc_app` atiende la app y no puede saltarse RLS ni crear tablas temporales |
| Secretos | Solo en `/etc/contrucontrol/env` del contenedor |

```bash
export LAB_HOST=direccion-del-laboratorio

# Preparar un contenedor nuevo; se puede repetir
ssh -i ~/.ssh/contrucontrol_lab root@"$LAB_HOST" bash -s < infra/lab/provision.sh

# Agregar los respaldos continuos; se puede repetir
ssh -i ~/.ssh/contrucontrol_lab root@"$LAB_HOST" bash -s < infra/lab/provision-backup.sh

# Agregar el almacén privado de archivos
ssh -i ~/.ssh/contrucontrol_lab root@"$LAB_HOST" bash -s < infra/lab/provision-storage.sh
ssh -i ~/.ssh/contrucontrol_lab root@"$LAB_HOST" bash -s < infra/lab/provision-mail.sh

# Enviar el código, compilar, migrar y publicar
infra/lab/deploy.sh
```

El proyecto debe ofrecer `build`, `start`, `db:migrate` y la ruta `/api/health`. Antes de migrar se guarda una copia de la base; quedan las cinco más recientes. Si una migración falla, no cambia nada; si la versión nueva no responde, regresa la anterior y la base no se revierte. `infra/lab/rehearse-rollback.sh` ensaya ambos casos. El certificado es local: para probar la app instalable en un teléfono hay que instalar ahí el certificado raíz de Caddy.

### Teléfono Android

La máquina `contrucontrol-android`, número 221, corre Android 15 con Chrome en el emulador oficial. Abre la app como `https://contrucontrol.test`, para que las capturas no muestren direcciones internas.

```bash
export ANDROID_HOST=direccion-del-telefono

# Preparar una máquina Debian 13 nueva, con virtualización anidada
ssh -i ~/.ssh/contrucontrol_lab root@"$ANDROID_HOST" APP_IP="$LAB_HOST" bash -s < infra/lab/provision-android.sh

# Probar el commit actual y publicar sus capturas en la rama evidencias
infra/lab/check.sh --publish / /componentes
```

En el teléfono se recorre cada pantalla de arriba abajo y se guarda una imagen por tramo. La prueba falla si una captura sale en blanco.

Es un emulador: no reemplaza la prueba en un teléfono real ni cubre iPhone.

## Variables

| Variable | Uso | Secreta |
| --- | --- | --- |
| `DATABASE_URL` | Conexión de la app, con rol sin privilegios | Sí |
| `DATABASE_ADMIN_URL` | Solo migraciones | Sí |
| `BETTER_AUTH_SECRET` | Firmar las sesiones y cifrar la verificación en dos pasos; 32 caracteres o más, distinto en cada ambiente. Si cambia, quien tiene dos pasos no puede entrar | Sí |
| `STORAGE_ENDPOINT`, `STORAGE_BUCKET` | Archivos | No |
| `STORAGE_ACCESS_KEY`, `STORAGE_SECRET_KEY` | Archivos | Sí |
| `BILLING_SECRET_KEY`, `BILLING_WEBHOOK_SECRET` | Cobrar los planes con Stripe. Van juntas; sin ellas la app funciona igual y dice que todavía no se puede pagar | Sí |
| `SMTP_URL` | Servidor que envía los correos. Sin él no llegan los códigos de acceso | Sí |
| `MAIL_FROM` | Remitente de los correos | No |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | Avisos en el teléfono | No |
| `VAPID_PRIVATE_KEY` | Avisos en el teléfono | Sí |
| `ERROR_MONITOR_DSN` | Errores | No |
| `ERASE_CLOSED_ACCOUNTS` | `on` borra las empresas 30 días después de pedir su cierre. Apagado hasta la revisión legal | No |
| `APP_URL` | Enlaces en correos y PDF | No |
| `LEGAL_NAME`, `LEGAL_RFC`, `LEGAL_ADDRESS`, `LEGAL_EMAIL`, `LEGAL_PHONE`, `LEGAL_CITY` | Quién presta el servicio: nombre o razón social, RFC, domicilio, correo, teléfono y ciudad de los tribunales | No |
| `LEGAL_CONTACT`, `LEGAL_INVOICING` | Puesto o área que atiende las solicitudes de datos, y proveedor de facturación | No |
| `LEGAL_DATE` | Día en que los textos entran en vigor, como `2027-01-15` | No |

La app valida las variables al arrancar y se detiene si falta una que ya usa. Hoy son `DATABASE_URL`, `APP_URL` y `BETTER_AUTH_SECRET`; cada historia agrega las suyas en `lib/server/env.ts` cuando empieza a usarlas. `.env.example` lleva todos los nombres sin valores.

Con todas las variables `LEGAL_`, `/terminos` y `/privacidad` están vigentes desde `LEGAL_DATE`. Si falta una, dicen que son un borrador y omiten las frases que la necesitan. Un valor con espacios va entre comillas simples, como `LEGAL_NAME='Empresa Ficticia, S.A. de C.V.'`: `infra/lab/deploy.sh` lee el archivo como un guion. Si `LEGAL_RFC`, `LEGAL_EMAIL` o `LEGAL_DATE` están mal escritos, la app no arranca. Mientras no estén vigentes, producción no crea cuentas nuevas; quien ya tiene una entra. Donde existe `DEMO_DATA=yes`, como en el laboratorio, el registro sigue abierto: guarda la versión `1-borrador`, o `1` si los textos ya están vigentes ahí. Cada cuenta guarda una huella del texto que aceptó, con estos valores y `APP_URL`: conserva una copia de los anteriores antes de cambiarlos, o la huella no se podrá comprobar. Se llenan después de la revisión de un abogado. Nunca se escriben en el repositorio.

Las dos claves VAPID se crean una vez con `npx web-push generate-vapid-keys` y no se cambian: con otras, cada teléfono debe volver a activar los avisos.

`npm run test:integration` inicia un PostgreSQL 16 desechable con Docker, salvo que existan `INTEGRATION_DATABASE_URL`, `INTEGRATION_DATABASE_ADMIN_URL` e `INTEGRATION_DATABASE_PREVIOUS_URL`, una base vacía donde se prueba la actualización. `npm run test:e2e` usa la imagen oficial de Playwright, también con Docker.

### Cobro de los planes

1. En Stripe, crea una clave restringida con permiso de escritura en clientes, precios, productos, páginas de pago, suscripciones y facturas. Es `BILLING_SECRET_KEY`.
2. Crea un destino de avisos de tipo instantánea, versión `2026-12-16.endive`, hacia `/api/webhooks/billing`. Su secreto es `BILLING_WEBHOOK_SECRET`.
3. Elige estos avisos: `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid` e `invoice.payment_failed`.

4. En **Billing > Revenue recovery > Retries**, elige reintentar durante **1 semana** y, si todo falla, **cancelar la suscripción**. Coincide con los 7 días de gracia: después, la empresa contrata otra vez y paga en ese momento. Con «marcar como impaga», Stripe deja las facturas nuevas en borrador; la app cierra la última para dar su página de pago. No elijas pausar: la app no reconoce ese estado.

Los precios se crean solos la primera vez, con el IVA incluido. En un entorno de prueba, `BILLING_SECRET_KEY=fake` con `DEMO_DATA=yes` contrata sin cobrar: usa cualquier texto como secreto. Ese cobro vive en memoria, así que se olvida al reiniciar.

### Quitar los dos pasos desde soporte

Para quien perdió su teléfono y sus códigos y no tiene otro Admin que le ayude. Primero comprueba su identidad. En el servidor, con las variables de la app:

```bash
cd /srv/contrucontrol/current
support() { runuser -u contrucontrol -- bash -c 'set -a; . /etc/contrucontrol/env; set +a; node scripts/two-steps.mjs "$@"' _ "$@"; }

support request   # pide el correo, guarda la solicitud y avisa a la persona; si el correo no sale, no guarda nada
support cancel    # pide el correo
support list      # las pendientes y desde cuándo se aplican
```

La app aplica cada solicitud 72 horas después: las busca cada 15 minutos. Si el segundo correo no sale, lo intenta otra vez en la siguiente vuelta. Repetir `request` no envía otro correo ni cambia la hora. El correo de la persona no se escribe en la misma línea, para que no quede en el historial ni en la lista de procesos. Sin una `APP_URL` con `https`, no se guarda, no se aplica ni se envía nada.

Durante la espera:
- Solo entrar con el segundo paso cancela la solicitud. Una sesión que ya estaba abierta no la cancela, aunque la persona la use.
- Si la persona escribe que no lo pidió, cancela en ese momento, aunque diga que ya entró, y revisa con `support list`.
- Quien conoce la contraseña puede bloquear el segundo paso con códigos equivocados, 15 minutos cada vez, y así impedir que la persona entre y cancele. Si dice que no puede entrar o que su segundo paso está bloqueado, cancela tú y pídele que cambie su contraseña.

## Comandos que debe ofrecer el repositorio

| Comando | Hace |
| --- | --- |
| `npm run dev` | Inicia en local |
| `npm run typecheck` | Revisa tipos |
| `npm run lint` | Revisa estilo y límites entre capas |
| `npm run test` | Unitarias |
| `npm run test:integration` | Integración con PostgreSQL |
| `npm run test:e2e` | Compila y prueba de extremo a extremo |
| `npx drizzle-kit generate --custom --name=nombre` | Crea una migración vacía |
| `npm run db:migrate` | Aplica migraciones |
| `npm run db:seed` | Carga datos ficticios. Exige `DEMO_DATA=yes`, que solo existe en entornos de prueba |

## Integración continua

En cada propuesta de cambio: instalar con versión fija → tipos → lint → unitarias → migrar una base vacía → migrar una copia ficticia de la versión anterior → integración → compilar → extremo a extremo críticos → revisión de dependencias y secretos.

`scripts/verify.sh` hace todo esto, igual en la computadora de quien desarrolla que en GitHub:

- **Dependencias:** `npm audit` detiene el cambio si hay una vulnerabilidad alta o crítica. Las moderadas se revisan antes de cada release.
- **Secretos:** `scripts/check-secrets.sh` lee todos los commits de la rama. Un secreto publicado se cambia en su servicio; borrarlo del código no basta. GitHub además rechaza los que reconoce al subir.

## Migraciones

- Se aplican antes de publicar el código nuevo y deben funcionar con el anterior.
- Quitar una columna toma dos versiones: primero se deja de usar y después se elimina.
- Las migraciones son SQL revisado a mano: `npx drizzle-kit generate --custom --name=nombre` crea el archivo. Drizzle no genera disparadores ni RLS.
- Una tabla nueva copia sus columnas comunes con `LIKE maintenance.base INCLUDING ALL`. La migración termina con `CALL maintenance.apply_common_rules();`, que agrega RLS, versión e inmutabilidad.
- La tabla se agrega primero a la [guía 03](03-modelo-de-datos.md): una prueba compara la guía con las migraciones.
- En `db/schema` se declaran solo las tablas que el código consulta.
- Toda tabla nueva con `organization_id` necesita su política RLS. Una prueba falla si falta.
- Antes de una migración destructiva se toma un respaldo.

## Respaldo y recuperación

- Recuperación a un punto en el tiempo y copia diaria por 30 días.
- Versionado en el almacenamiento de archivos. Las subidas sin verificar van a otro depósito, con el mismo nombre más `-uploads`: no guarda versiones y borra lo que tenga más de un día.
- Restauración ensayada en el Sprint 0 y antes de cada release, con tiempo registrado.

Metas: perder como máximo 1 hora de datos y restaurar en 4 horas. En el laboratorio, `infra/lab/provision-backup.sh` hace una copia completa diaria, la guarda 30 días y archiva los cambios al menos cada 15 minutos. Cada hora comprueba que la copia más reciente tenga menos de 26 horas, que los cambios se sigan guardando y que quede espacio en disco; si no, el servicio `contrucontrol-backup-age` queda en falla.

`infra/lab/rehearse-restore.sh` restaura un momento del pasado junto a la base en uso, sin detenerla, comprueba que no vuelvan los cambios posteriores y mide el tiempo.

| Fecha | Ambiente | Tablas | Tiempo |
| --- | --- | --- | --- |
| 27 de diciembre de 2026 | Laboratorio, sin datos de clientes | 61 y una vista | 75 s |

Los correos del laboratorio no salen a internet: los guarda un buzón que solo responde dentro del servidor. `infra/lab/check.sh /crear-cuenta` toma de ahí el código y prueba el registro completo en el teléfono y en el escritorio.

Pendiente: guardar las copias fuera del servidor. Mientras vivan en la misma máquina, no protegen si esa máquina se pierde. Lo mismo vale para los archivos: `infra/lab/provision-storage.sh` instala un almacén compatible con S3 que conserva las versiones reemplazadas o borradas, pero en la misma máquina.

## Monitoreo

| Señal | Alerta |
| --- | --- |
| Errores `500` | Más de 1 % en 5 minutos |
| Respuesta de la API | Percentil 95 mayor a 1 s por 10 minutos |
| Operaciones rechazadas al sincronizar | Más de 5 % en una hora |
| Tareas en segundo plano | Una falla definitiva o espera mayor a 10 minutos |
| Respaldo | Sin copia válida en 26 horas |

Cada registro incluye `request_id`, versión, ruta, duración e ids internos. Nunca lleva nombres, montos ni cuerpos de petición.

Los registros son una línea JSON por petición en la salida del servidor; en el laboratorio se leen con `journalctl -u contrucontrol -o cat`. Toda ruta de `app/api/` se envuelve con `observed` de `lib/server/observed.ts`; una prueba lo exige, salvo en `/api/health`. `getAuthContext` agrega la persona y la empresa con `identify`.

El error de una pantalla que dibuja el servidor llega por `onRequestError` de `instrumentation.ts`, que toma de la sesión los ids de la persona y de la empresa. Si no hay sesión, o la base no contesta en tres segundos, se registra sin ellos. Los errores que ocurren dentro del navegador no se envían.

Next.js escribe en la salida cada error completo, con su mensaje, y no tiene una opción para evitarlo en producción. Por eso `lib/server/private-output.ts` cambia ahí `console.error`: del error solo quedan el nombre, el código, la restricción y las líneas del programa. Si lo que falló no es un error, queda `(string withheld)`. El resto de la salida no cambia, y en desarrollo se ve todo. El `request_id` está en el registro JSON de la misma falla.

Un error inesperado también se envía al servicio de `ERROR_MONITOR_DSN`, que debe aceptar el protocolo de Sentry. Solo salen el tipo de error, el código, el lugar del programa y los ids internos: el mensaje se descarta, porque puede citar lo que alguien escribió. Sin esa variable, el error queda solo en los registros.

Cada minuto, `scripts/watch.mjs` revisa las cinco alertas, consulta la cola de tareas y pregunta a `/api/system/status` si la app responde. También avisa si la app no responde dos minutos seguidos. El mismo servicio recibe un aviso cuando una alerta empieza y otro cuando termina; si no lo recibió, se repite al minuto siguiente. `infra/lab/provision-watch.sh` lo instala, después de publicar la app. El registro `watch` muestra las alertas activas y la disponibilidad del mes; la meta es 99.5 %. Un minuto sin revisar cuenta como caída.

Las historias de sincronización y de tareas en segundo plano deben dejar estos registros para que sus alertas funcionen:

| Registro | Campos |
| --- | --- |
| `sync_operation` | `outcome`: `applied` o `rejected` |
| `task` | `outcome`: `done`, `retry` o `failed`; `wait_ms`, el tiempo que esperó |
| `quote_timing` | `quote_steps`: segundos y toques de cada paso de una cotización nueva. La meta es 120 segundos y 15 toques en total |

## Publicar y revertir

- [ ] Integración continua en verde y aceptación del Product Owner.
- [ ] Migración probada y respaldo reciente.
- [ ] Prueba en Android y iPhone.
- [ ] Publicar y revisar errores durante 30 minutos.

Si falla, se regresa a la versión anterior del código. La base no se revierte: se corrige con una migración nueva. El service worker (`public/sw.js`) debe poder actualizarse sin borrar la cola local: solo guarda la página de inicio y sus archivos, con la versión de la app en el nombre.

## Convenciones de código

- Ramas `feat/cc-303-1-formulas` y mensajes Conventional Commits, como indica [AGENTS.md](../AGENTS.md).
- Solo se sube contenido que pasó `scripts/verify.sh`.
- Código e identificadores en inglés; interfaz y documentos en español.
- TypeScript estricto, sin `any` en dominio.
- Una historia cambia código, pruebas y documentación en la misma propuesta.
