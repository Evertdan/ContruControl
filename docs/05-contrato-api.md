# 05. Contrato de API

Rutas bajo `/api`, JSON en UTF-8. La empresa sale de la sesión: si el cliente envía `organization_id`, se rechaza.

## Reglas generales

| Tema | Regla |
| --- | --- |
| Dinero | Entero en centavos: `"total_cents": 61625000` |
| Cantidad y porcentaje | Texto decimal: `"12.5"`, `"0.25"` |
| Día | `"2026-01-27"` |
| Instante | `"2026-01-27T16:35:00Z"` |
| Creación | El cliente envía `id`. Repetir el mismo `id` y contenido devuelve `200` con el registro existente; el mismo `id` con otro contenido, `409 IDEMPOTENCY_CONFLICT` |
| Edición | `PATCH` incluye `version`. Si no coincide: `409 VERSION_CONFLICT` con el registro actual |
| Listas | `?limit=50&cursor=...`; responde `{ "data": [], "next_cursor": null }`. Máximo 100 |
| Totales | Los que envía el cliente se ignoran; el servidor calcula. Excepción: en un gasto o ingreso directo, `total_cents` es el dato capturado, junto con `has_invoice` y, si hay factura, `tax_cents` |
| Acciones | Un cambio de estado es `POST /recurso/:id/acción`, nunca `PATCH` de `status`. Si pide motivo, el cuerpo lleva `reason` |
| Archivar | `POST /recurso/:id/archive` y `/unarchive` en todo recurso con `archived_at` |

## Errores

```json
{
  "error": {
    "code": "ESTIMATE_EXCEEDS_BUDGET",
    "message": "Solo quedan 5 m³ por estimar en Cimentación.",
    "fields": { "items.0.quantity": "Máximo 5" },
    "request_id": "01J..."
  }
}
```

| HTTP | Códigos | La app |
| --- | --- | --- |
| 400 | `INVALID_JSON` | Muestra error genérico y reporta |
| 401 | `UNAUTHENTICATED` | Pide iniciar sesión; conserva la cola |
| 401 | `INVALID_CREDENTIALS` | Correo o contraseña incorrectos; no dice cuál |
| 402 | `PLAN_LIMIT_REACHED`, `SUBSCRIPTION_READ_ONLY` | Muestra los planes |
| 403 | `FORBIDDEN`, `MEMBERSHIP_REVOKED` | Explica; si fue revocado, borra datos locales |
| 404 | `NOT_FOUND` | También para registros de otra empresa u otro proyecto |
| 409 | `NO_ACTIVE_ORGANIZATION`, `VERSION_CONFLICT`, `IDEMPOTENCY_CONFLICT`, `INVALID_TRANSITION`, `LAST_ADMIN`, `CLIENT_HAS_ACTIVE_PROJECTS`, `DAILY_LOG_CLOSED`, `ATTENDANCE_ALREADY_PAID` | Muestra el estado actual y permite decidir |
| 410 | `CURSOR_EXPIRED` | Vuelve a descargar todo; conserva la cola |
| 422 | `VALIDATION_FAILED`, `ESTIMATE_EXCEEDS_BUDGET`, `ADVANCE_EXCEEDED`, `ATTENDANCE_EXCEEDS_DAY`, `PAYMENT_EXCEEDS_BALANCE`, `METER_WENT_BACK`, `SELF_APPROVAL`, `PRICE_BELOW_COST`, `ATTENDANCE_INCOMPLETE` | Marca el campo |
| 426 | `APP_OUTDATED` | Se actualiza; conserva la cola |
| 429 | `RATE_LIMITED` | Reintenta según `Retry-After` |
| 500 | `INTERNAL` | Reintenta si la operación tiene `id` |

Cada persona puede pedir 300 veces en 10 minutos cada una de estas rutas: `/api/exports`, `/api/reports`, `/api/reports/flow`, `/api/reports/clients` y `/api/search`. El JSON admite hasta 10 MB; en los reportes y las exportaciones, 64 KB, y en el acceso, 8 KB. Si pasa, responde `INVALID_JSON`.

## Rutas

Los roles se detallan en [07](07-permisos-y-seguridad.md). `CRUD` significa `GET` lista, `POST`, `GET /:id` y `PATCH /:id`. No existe `DELETE` salvo donde se indica.

### Plataforma

| Ruta | Uso |
| --- | --- |
| `GET /api/system/status` | Estado del servicio, sin sesión. `state`: `ok`, `slow` o `down` (`503`), y `checked_at`. Se mide como máximo cada 5 segundos |
| `POST /api/auth/:action` | Acceso, sin sesión: `sign-up`, `verify`, `resend`, `sign-in`, `second-step`, `recover`, `reset` y `sign-out`. Responde `next`, la pantalla que sigue, y al abrir la sesión `rings`: si los avisos de este navegador son de quien entró. Si es falso, el navegador los apaga. Con dos pasos, `sign-in` responde `code` sin abrir la sesión y `second-step` la abre con `code` o `recovery_code`. `sign-up` exige `accept_terms: true`, recibe `accept_promotions` y responde `403` en producción mientras los textos legales sean un borrador, salvo donde existe `DEMO_DATA=yes`. Solo acepta peticiones de su propio sitio |
| `GET /api/me` | `user_id`, `profile` y `organization`: empresa activa, rol, proyectos, zona horaria, límites y desde cuándo es de solo lectura. Sin empresa elegida, `organization` es nulo |
| `GET, PATCH /api/settings/profile` | Perfil propio: nombre y teléfono se editan, el correo no |
| `GET, PUT, DELETE /api/settings/profile/photo` | Foto propia. `PUT` recibe la imagen, PNG, JPG o WebP de hasta 10 MB |
| `GET, PUT, DELETE /api/settings/profile/signature` | Firma propia guardada. `PUT` recibe el PNG dibujado, de hasta 1 MB. Lo ya firmado no cambia |
| `GET /api/settings/security/sessions` | Sesiones abiertas de la persona: dispositivo, cuándo entró y cuál es la actual |
| `DELETE /api/settings/security/sessions/:id` | Cerrar otra sesión propia. No cierra la actual |
| `POST /api/settings/security/password` | Cambiar la contraseña con `current_password` y `password`. Cierra las demás sesiones |
| `GET, POST, PUT, DELETE /api/settings/security/two-steps` | Verificación en dos pasos. `GET` dice `is_on` y cuántos `recovery_codes` quedan. `POST` recibe `password` y entrega, solo esa vez, `uri`, `key` y `recovery_codes`. `PUT` la activa con el primer `code`. `DELETE` la apaga con `password` |
| `POST /api/settings/security/two-steps/recovery-codes` | Códigos de recuperación nuevos, con `password`. Los anteriores dejan de funcionar |
| `GET, PATCH /api/settings/notifications` | Qué avisos recibe la persona (`types`) y dónde (`push`, `email`). En `GET`, `push` dice si este dispositivo avisa: es falso si nunca se activó o si se cerró la sesión donde se activó. `GET` incluye la clave pública para activar un teléfono (`push_key`), o `null` si el servidor no las tiene. `email` no apaga el correo antes de cada cobro del plan ni los del cierre de la cuenta |
| `GET, PATCH /api/settings/organization` | Datos, formato de documentos y límites. `tax_regime` es la clave del SAT (601, 612, 626, 620 o 621) y debe corresponder al RFC |
| `GET, PATCH /api/settings/work-week` | Horas de cada día (`monday_hours` a `sunday_hours`), si el sueldo por día ya incluye el descanso (`wage_includes_rest`, `null` sin contestar) y zona del salario mínimo (`wage_zone`: `general` o `border`). `version` es la de la empresa. `GET` agrega el máximo de hoy (`limit`) y el del año siguiente si es menor (`next_limit`). Una semana mayor que el máximo responde `422` |
| `PUT, DELETE /api/settings/organization/logo?version=N` | Logo. El cuerpo es la imagen: PNG, JPG o SVG de hasta 2 MB. Se guarda siempre como PNG. Con `organization_id`, solo si es la empresa abierta |
| `POST /api/organizations` | Crear empresa con un `id` del cliente y, si se quiere, su RFC y su régimen; quien la crea queda como Admin y entra en ella |
| `GET /api/organizations` | Empresas donde trabaja la persona, con su rol y obras activas, y cuál está abierta. También `user_id`: el teléfono borra lo que guardaba de las que ya no están en la lista |
| `POST /api/organizations/:id/enter` | Entrar a una empresa. Si no pertenece a ella, `404` |
| `GET, POST /api/settings/team` | Listar e invitar. Solo a un Admin, `has_two_steps` le dice quién tiene activa la verificación en dos pasos. `email_sent` dice si el correo salió; el enlace funciona 7 días |
| `PATCH /api/settings/team/members/:id` | Cambiar rol y obras de otra persona; cuerpo `{ "version", "role", "project_ids" }`. Nadie cambia su propio rol |
| `POST /api/settings/team/members/:id/revoke` | Quitar el acceso. Cuerpo `{ "transfer_to": "<member_id>" }`; `null` solo si la persona no tiene obras. Nadie quita su propio acceso |
| `DELETE /api/settings/team/members/:id/two-steps` | Quitar los dos pasos a otra persona que perdió su teléfono y sus códigos. Solo Admin, con su propia contraseña en `password`. `INVALID_TRANSITION` si no los tiene activos; `FORBIDDEN` si la cuenta es la propia o también trabaja en otra empresa |
| `POST, DELETE /api/settings/team/invitations/:id` | Reenviar o cancelar. Al reenviar, el enlace anterior deja de funcionar |
| `GET /api/settings/subscription` | Plan, uso y vencimiento. `can_pay` dice si ya se puede pagar; `is_hired`, si hay un plan contratado; `hired_price`, lo que cobrará el siguiente mes (`subtotal_cents`, `tax_cents` y `total_cents`), que puede no ser el precio de hoy (`null` si no hay o todavía no se sabe); `next_plan`, el plan menor que empieza con ese cobro (`null` si no cambia); `keep`, qué se cobraría y cuándo si se conserva un plan cancelado, con su `consent_text` (`null` si no se puede); `postponed_charge`, el cobro que espera porque no salió su correo: `day` y `total_cents`, que es `null` si no se sabe (todo `null` si no hay o si no es un Admin); `next_charge_at`, cuándo se cobra de nuevo ese plan (`null` si está cancelado, si se debe o si no hay); `first_charge_at`, cuándo sería el siguiente cobro (`null`: al contratar). Cada plan trae `price_cents`, `tax_cents`, `total_cents` y `consent_text`, el permiso que se debe mostrar tal cual |
| `POST /api/settings/subscription/checkout` | Contratar o pagar lo que se debe: `{ "id", "plan", "total_cents", "first_charge_at", "accepts_charges": true }`, con el total y la fecha que se mostraron. Responde `url`, la página de pago del proveedor; el mismo `id` da la misma página mientras se pueda pagar, y después `409`. Quien termina vuelve a `/ajustes/plan?pago=listo`, que espera la confirmación; quien abandona, a `/ajustes/plan?pago=sin-terminar`. Con un plan contratado no se cambia a otro aquí: `409`. También si se pidió cerrar la cuenta. Si el total cambió o el cobro sería antes, `422`. Solo Admin, también sin plan vigente |
| `POST, DELETE /api/settings/subscription/cancel` | Cancelar al fin del periodo, o quitar la cancelación antes de esa fecha. Si se debe un cobro, cancelar termina el plan en ese momento. `POST` lleva lo que la persona leyó: `{ "ends": "period_end" }` o `{ "ends": "now" }`; si pasaría otra cosa, `409` y no se cancela nada. `DELETE` lleva lo que se mostró de `keep`: `{ "id", "total_cents", "next_charge_at", "accepts_charges": true }`; si el total o la fecha ya no son esos, `422`, y el permiso queda guardado. Sin cuerpo, `426`: la app es anterior y hay que actualizarla. Mientras otro Admin cambia el plan, `409`. Responde lo mismo que `GET /api/settings/subscription`. Solo Admin |
| `GET, POST /api/settings/subscription/change` | Cambiar de plan. Uno mayor se da al pagar la diferencia; uno menor empieza en el siguiente cobro, sin devolución. Antes de ese día se quita pidiendo el plan actual, y subir de plan lo reemplaza. `GET ?plan=` dice qué pasaría: `starts_at` (`null`: al confirmar), `due` (hoy, por la diferencia de los `days_left` días que faltan), `total_cents` (cada mes), `next_charge_at` y `consent_text`, que se muestra tal cual. `POST` lleva lo que la persona leyó: `{ "id", "plan", "due_cents", "total_cents", "next_charge_at", "accepts_charges": true }`. Responde lo mismo que `GET /api/settings/subscription`. Repetir el `id` no cobra otra vez. Si un monto o la fecha ya no son esos, `422`. Si la tarjeta no paga o el banco pide confirmar, `409`: el plan sigue igual y no se debe nada. También `409` sin un plan contratado, con un cobro pendiente, cancelado, en cierre o a menos de 5 minutos del cobro. Solo Admin |
| `POST /api/settings/subscription/refresh` | Pedir al servidor que consulte al proveedor, por si se perdió un aviso. No lee nada de la solicitud: solo consulta el plan o la página de pago guardados de la empresa. Responde lo mismo que `GET /api/settings/subscription`. Hasta 20 veces en 10 minutos por empresa; después, `429`. Solo Admin |
| `GET /api/settings/subscription/payments` | Cobros confirmados, del más nuevo al más antiguo: `paid_at`, `period_starts_at`, `period_ends_at`, `subtotal_cents`, `tax_cents` y `total_cents`. Solo Admin |
| `GET /api/audit` | Actividad, de lo más reciente a lo más antiguo, con filtro por `user_id` y `project_id`. Solo trae registros que la persona puede consultar, y no incluye los valores cambiados |
| `GET /api/notifications` | Avisos propios sin resolver, del más nuevo al más antiguo, con `unread`. Filtro `view`: `all`, `critical` o `to_approve` |
| `POST /api/notifications/:id/read` | Marcar leído |
| `POST /api/notifications/read` | Marcar leídos todos los que ya se vieron: `until` es el `created_at` del más nuevo en pantalla |
| `POST /api/push-subscriptions`, `DELETE /api/push-subscriptions/:id` | Activar o quitar avisos en este dispositivo. Quedan ligados a la sesión: al cerrarla dejan de llegar. Quien vuelve a entrar en el mismo navegador después de que su sesión venció los conserva |
| `GET /api/search?q=` | Obras, clientes, cotizaciones, estimaciones, pedidos y proveedores que el rol puede ver, por texto, folio o teléfono. Hasta 5 de cada tipo; `has_more` dice si hay más. Cada obra lleva `physical_progress` si el rol ve sus costos |
| `POST /api/exports` | Lista completa o filtrada: `{ "type", "format", "filters" }`; mismos permisos y filtros que la lista. `type`: `clients`, `receivables`, `payables`, `flow`, `client_balances`, `payroll` (`filters.period_id`) o `simulations` (`filters.ids`: de 2 a 20 separadas por comas). `format`: `xlsx` y `csv` responden el archivo; `pdf` responde 202 mientras se genera |
| `POST /api/files` | Pedir URL de subida: tipo, tamaño y hash. El teléfono manda en `x-account` la cuenta que capturó el archivo (`usuario/empresa`); si no es la de la sesión, responde `NO_ACTIVE_ORGANIZATION` y el archivo sigue en el teléfono. Con `transaction_id` o `daily_log_id`, el archivo queda como comprobante de ese movimiento, que lo muestra en `files` aunque siga pendiente. Con `estimate_id`, la foto muestra el avance de esa estimación en borrador. Con `material_id`, es la foto de ese material; con `asset_id`, de esa herramienta; con `equipment_id`, de ese equipo; con `equipment_event_id`, de esa falla. Con `reception_id`, es una foto o la remisión de esa entrega. Con `project_id`, la foto va directo a la galería de la obra. Una foto admite `description`, `place` y `budget_category_id` |
| `POST /api/files/:id/complete` | Confirmar subida; el servidor verifica |
| `GET /api/files/:id` | Redirige a URL temporal, si puede ver el registro ligado. Con `?size=thumbnail`, a la miniatura; con `?download=true`, la imagen se guarda en lugar de abrirse |
| `POST /api/account/export` | Copia de todos los datos y archivos: `{ "id" }`. Responde `202` mientras se prepara; con el mismo `id`, al terminar trae `parts`, con el nombre y la dirección temporal de cada ZIP. Una que falló no cuenta para el límite y puede empezar de nuevo; una que ya no existe responde `404`. Solo Admin, también sin plan vigente |
| `GET /api/account/export` | La última copia, de quien sea que la pidió: `copy`, con `status` (`pending`, `ready`, `failed` o `expired`) y sus `parts`, o `null`; y `left_today`, cuántas se pueden pedir todavía. No empieza ninguna. Solo Admin |
| `GET /api/account/close` | Cómo va el cierre: `closes_at`, cuando terminan los 30 días, o `null`; `erases_at`, la fecha del borrado, solo si el borrado está encendido; `can_cancel`; `must_ask_again`, si no se sabe quién lo pidió; `is_erasing`, si el borrado está encendido; y `has_started`, si el de esta empresa ya empezó, aunque después se apague. Admin y gerente |
| `POST /api/account/close` | Solicitar cierre: `{ "name", "has_downloaded": true }`: el nombre de la empresa para confirmar y la palabra de que ya se descargó lo que se debe conservar. Responde como `GET`. Mientras tanto la empresa sigue funcionando, si tiene plan o prueba. Los cobros del plan terminan al pedirlo, también con el borrado apagado: `status` pasa a `cancelled` y dura lo pagado. Si el proveedor no responde, se reintenta cada hora. Con el borrado apagado, los datos se conservan hasta un nuevo aviso. Solo Admin |
| `POST /api/account/close/cancel` | Arrepentirse antes de `erases_at`, o cuando sea si el borrado está apagado. Responde como `GET`; después del plazo, o si el borrado ya empezó, `409`. No reactiva los cobros: el plan sigue `cancelled` hasta `current_period_ends_at`. Si el proveedor no alcanzó a cancelarlo, sigue `active`: `next_charge_at` trae fecha y la pantalla debe decir que se cobrará ese día. Mientras `is_hired`, se conserva con `DELETE /api/settings/subscription/cancel`; después se contrata otra vez |
| `POST /api/invitations/:token/accept` | Aceptar la invitación con la sesión del correo invitado |
| `POST /api/webhooks/billing` | Avisos del proveedor de cobros; firma obligatoria en `stripe-signature`. `401` si es falsa o tiene más de 5 minutos. Un aviso repetido o ajeno responde `200` y no cambia nada; un cobro de una empresa ya borrada se guarda aparte |

### Comercial

| Ruta | Uso |
| --- | --- |
| `CRUD /api/clients` | Clientes; busca con `?q=`. La lista trae obras, contratado, saldo y los totales del filtro |
| `GET /api/clients/:id/summary` | Contratado y cobrado sin IVA, ISR retenido, por cobrar hoy, desde cuándo es cliente, y sus obras, cotizaciones y pagos más recientes |
| `CRUD /api/concepts` | Catálogo; `?q=` busca en el nombre y la partida, y `?archived=true` lista los archivados |
| `POST /api/concepts/import` | El cuerpo es el archivo, Excel o CSV, de hasta 5 MB y 1,000 conceptos. Agrega las filas correctas y responde `rows`, `valid`, `imported` y `problems` por fila; `?dry_run=true` solo valida |
| `CRUD /api/quote-templates` | Plantillas |
| `CRUD /api/quotes` | Cotizaciones; solo se edita en borrador. Al consultar una, `tracking` dice cuándo se creó, envió, vio y respondió, y si ya tiene obra, y `can_update`, si quien pregunta puede cambiarla. `tax_kind` es `general` (el inicial) o `exempt`, que exige `material_share`, la parte del costo que es material (`"0.6"`); responde además `material_tax_cents`. Al editar, si no llegan, se quedan como estaban |
| `POST /api/quote-timings` | Segundos y toques de cada uno de los cuatro pasos de una cotización nueva: `{ "steps": [{ "seconds", "taps" }] }`. Solo queda en los registros, sin decir de qué cotización ni de qué cliente |
| `POST /api/quotes/:id/duplicate` | Nuevo borrador |
| `POST /api/quotes/:id/share` | Asigna folio la primera vez y crea el enlace; sigue en borrador |
| `POST /api/quotes/:id/send` | La persona confirma que la envió: congela y pasa a `sent`. Exige un enlace vigente |
| `POST /api/quotes/:id/cancel` | Cancelar con motivo; revoca el enlace |
| `POST /api/quotes/:id/revoke-link` | Invalida el enlace |
| `POST /api/quotes/:id/decide` | Aceptar o rechazar a mano. Cuerpo: `decision` (`accepted` o `rejected`); al rechazar, `reason` (`price`, `time`, `competitor` u `other`) y `note` opcional |
| `POST /api/quotes/:id/convert` | Crear proyecto; repetir devuelve el mismo. Cuerpo: `location`, `start_date`, `execution_days` y, opcionales, `name` y `members` |
| `GET /api/quotes/:id/pdf` | PDF. No asigna folio. Responde 202 con `Retry-After` mientras se genera; cuando está listo, `{ "status": "ready", "url" }` con una dirección que dura 5 minutos |
| `GET /api/public/quotes/:token` | Vista del cliente, sin sesión. Lleva `tax_kind`, nunca la parte de material ni su IVA |
| `GET /api/public/quotes/:token/pdf` | El mismo PDF para el cliente, mientras el enlace funcione. Responde igual que el anterior |
| `POST /api/public/quotes/:token/decide` | Decisión del cliente. Cuerpo: `decision`. Responde la cotización pública actualizada; una vencida responde 404 |
| `CRUD /api/simulations` | Simulador: `name`, `price_cents`, `target_margin` (0.25 = 25 % sobre la venta) e `items`. La ficha trae `result`, con el margen, el precio sugerido y el costo máximo. `DELETE` la elimina y lleva `version`. La lista acepta `q` |
| `POST /api/simulations/:id/convert` | Pasar a cotización con su precio fijo: `{ "id", "version" }`, con el `id` de la cotización nueva. Responde el borrador, sin cliente; rechaza un precio menor al costo con `PRICE_BELOW_COST` |

### Obra

| Ruta | Uso |
| --- | --- |
| `CRUD /api/projects` | Proyectos visibles para el usuario. Filtros `q`, `status`, `client_id` y `order=recent`, `progress` o `value`; la lista incluye `counts` por estado y `estimated_profit_cents` de cada obra (`null` sin presupuesto). El residente no recibe importes, avance ni utilidad, y no puede ordenar por ellos. Al crear acepta `tax_kind`, `general` (el inicial) o `exempt`, que no cambia después |
| `POST /api/projects/:id/status` | Cambiar estado: `status` y `reason`. Repetir el estado actual no cambia nada |
| `GET, PUT /api/projects/:id/members` | Personas asignadas. `PUT` recibe `version` y la lista completa en `members`; quien puede cambiarla recibe también `available` |
| `GET /api/projects/:id/summary` | Contrato, presupuesto, ejercido por categoría, comprometido, disponible, utilidad estimada (`estimated_profit_cents`, `null` sin presupuesto; igual en la lista, el inicio y el reporte de flujo, que además deja `cost_cents` y `margin` en `null`), avance físico y financiero (`physical_progress` y `financial_progress`, donde 1 es el total; el físico es `null` sin presupuesto; `is_out_of_step` dice si se separan más de `progress_gap_alert`; también llegan en la lista de obras y en el inicio), flujo, gastos por autorizar y lo que se cobra aparte del contrato sin IVA (`extras_cents`). Una obra cancelada no tiene utilidad estimada y agrega `owed`, lo que falta por cobrar y por pagar. El residente recibe solo estado y fechas |
| `CRUD /api/projects/:id/budget-categories` | Partidas y su ajuste, con motivo. La lista llega completa, sin páginas. `PATCH` recibe `name`, o `budget_cents` con `reason` y `previous_budget_cents`, el importe que la persona vio: si ya cambió, responde `409`. `DELETE` lleva `?version=` y solo quita una partida vacía |
| `CRUD /api/projects/:id/budget-items` | Conceptos de cada partida; `?category_id=` filtra y `DELETE` lleva `?version=` |
| `POST /api/projects/:id/budget-items/import` | Excel o CSV, con los mismos límites que el catálogo. Crea las partidas que falten y responde `rows`, `valid`, `imported`, `new_categories`, `cost_cents` y `problems`; `?dry_run=true` solo valida |
| `GET /api/projects/:id/budget-report` | Presupuesto contra gasto por partida, más "Sin partida" al final: `budget_cents`, `spent_cents`, `committed_cents`, `available_cents` y `status` (`not_started`, `on_track`, `exhausted` u `over`). Con `?line=<id>` o `?line=none`, esa partida y sus últimos 20 costos, junto con los gastos por autorizar |
| `CRUD /api/daily-logs` | Bitácoras; filtra por obra (`project_id`, obligatorio), fechas (`from`, `to`) y tipo. `is_today_missing` avisa que una obra activa aún no tiene la de hoy. No se eliminan. La segunda captura diaria de la misma obra y fecha se une a la primera. Un `VERSION_CONFLICT` trae en `current` la bitácora y `authors`: quién cambió por última vez cada dato que choca y cuándo (`name` y `at`), por `weather`, `workers_present` o el id del registro. Falta el que no se conoce, como un número de personas que movió el pase de lista; `name` es `null` si esa persona no tiene nombre. `sync/push` responde lo mismo |
| `POST /api/daily-logs/:id/close` | Cerrar |
| `POST /api/daily-logs/:id/notes` | Nota aclaratoria |
| `GET /api/daily-logs/:id/pdf` | PDF con fotos, notas y folio; `202` mientras se prepara, como el de la cotización |
| `CRUD /api/estimates` | Estimaciones; solo se editan en borrador. Se captura la cantidad de cada concepto y el servidor calcula los importes, que el residente no recibe. La lista admite `status`, `project_id` y `q`, y dice cuántas hay en cada estado y, en `this_month`, cuántas tienen fecha de este mes en la empresa; ningún filtro salvo `project_id` cambia esos conteos. `is_overdue`, en la lista y en el detalle, dice si está aprobada, sin pagar y vencida hoy en la empresa. `sent_at` y `approved_at` dicen cuándo se envió y se aprobó por última vez. `tax_kind` es el tipo de IVA de la obra. La que llega al contrato descuenta todo el anticipo pendiente, sin importar `amortization_rate` |
| `GET /api/projects/:id/estimable` | Pendiente por concepto, contrato y anticipo con su ISR retenido aparte (`withheld_cents`), anticipo disponible, tipo de IVA (`tax_kind`), lo ya estimado del contrato (`contract.estimated_cents`) y ajuste por redondeo que falta cobrar; `?except=` deja fuera el borrador que se edita |
| `POST /api/estimates/:id/send` | Enviar, con `version`; da el folio |
| `POST /api/estimates/:id/signatures` | Firmar una enviada: `version`, `party`, `signer_name` y `signature_file_id`. Un Admin puede mandar en su lugar `signed_document_file_id`, el documento firmado en papel |
| `POST /api/estimates/:id/decide` | `version` y `decision`: `approved`, que exige las firmas y crea la cuenta por cobrar, o `rejected` con `reason` |
| `POST /api/estimates/:id/reopen` | De enviada o rechazada a borrador; anula firmas |
| `POST /api/estimates/:id/cancel` | Cancelar con `version` y `reason`; libera avance y amortización. No admite estimaciones con cobros |
| `GET /api/estimates/:id/pdf` | PDF, para quien ve importes; `202` mientras se prepara, como el de la cotización |

### Finanzas

| Ruta | Uso |
| --- | --- |
| `CRUD /api/transactions` | Gastos e ingresos; un gasto se edita por autorizar o rechazado. La lista se filtra con `type`, `status`, `category`, `project_id`, `budget_category_id`, `from`, `to`, `min_cents`, `max_cents` y `q`, que busca en la descripción y el folio. Al guardar un gasto, los límites cuentan una vez cada gasto de la misma persona y obra que tenga la misma fecha o que se haya guardado el mismo día |
| `POST /api/transactions/:id/decide` | Aprobar o rechazar. Cuerpo: `version`, `decision` (`approved` o `rejected`) y, al rechazar, `reason`. `GET /api/transactions/:id` trae `names` (obra, proveedor, quien registró y quien decidió) y `budget_line`, con el presupuesto y lo ejercido de la partida, para quien ve costos. Si espera autorización, trae también `cost_cents`: lo que se cargará a la obra |
| `POST /api/transactions/:id/resubmit` | De rechazado a por autorizar. Recibe el gasto corregido completo, con `version`; `PATCH /api/transactions/:id` recibe lo mismo, de Admin o contador |
| `POST /api/transactions/:id/request-correction` | Cancela un gasto aprobado y crea su copia por corregir, que es la respuesta. Cuerpo: `version`, `wrong` (`amount`, `project`, `budget_category` o `receipt`) y `note` opcional |
| `POST /api/transactions/:id/cancel` | Cancelar un gasto autorizado o un ingreso. Cuerpo: `version` y `reason`. Lo hace Admin o contador, y el costo regresa a la obra |
| `GET /api/finance/summary` | Entradas, salidas y flujo de un periodo (`from` y `to`; sin fechas, el mes actual) junto al anterior, y saldos por cobrar y por pagar. `project_id` lo limita a una obra |
| `GET /api/dashboard` | Resumen según rol: dinero, obras activas, personal, equipos y lo que requiere atención. Acepta `project_id` y `period` (`month`, `quarter` o `year`). `postponed_charge` es el mismo de la suscripción. Lo que el rol no ve llega en `null`, y `generated_at` dice de cuándo es el dato |
| `CRUD /api/receivables` | Cuentas por cobrar. La lista ordena por vencimiento, admite `view` (`pending`, `overdue`, `upcoming`, `paid`, `cancelled` o `all`), `project_id` y `q`, y trae los totales de hoy. `upcoming` son todas las que no han vencido; el total `soon`, las que vencen en siete días. `paid_cents` incluye `withheld_cents`, el ISR retenido. `GET /:id` trae los cobros y, si hay saldo, `reminder`: el mensaje y su enlace de WhatsApp. Se crean a mano anticipos y otras cuentas; después solo cambian `description` y `due_date` |
| `GET /api/receivables/:id` | Una cuenta con sus cobros. `late_advance` avisa que la última estimación ya se envió sin descontar este anticipo: trae `estimate_id`, `folio`, `collected_cents` (lo cobrado en la obra y no descontado, sin IVA) y `obstacle`, por qué no conviene cancelarla: `project` (la obra no está activa), `payments` (tiene cobros), `full` (ya descuenta todo lo que vale) o `null`; si no aplica, `null` |
| `POST /api/receivables/:id/cancel` | Cancelar con `version` y `reason`, sin cobros vigentes. La de una estimación se cancela desde la estimación |
| `POST /api/receivables/:id/payments` | Registrar cobro: `amount_cents` es lo recibido y `withheld_cents`, opcional, el ISR retenido. Los dos bajan el saldo, pero solo lo recibido crea un ingreso |
| `GET /api/receivables/:id/payments/:payment_id/pdf` | Recibo de un cobro, no fiscal; `202` mientras se prepara |
| `POST /api/receivables/:id/payments/:payment_id/cancel` | Cancelar cobro con `version` y `reason`. Su ingreso y su retención se cancelan con él y el saldo vuelve a la cuenta |
| `GET /api/payables` | Cuentas por pagar, que nacen al recibir un pedido. Ordena por vencimiento, admite `view`, `project_id`, `supplier_id` y `q`, y trae los totales de hoy, como las cuentas por cobrar. `tax_kind` es el tipo de IVA de la obra, o nulo si es de una bodega. `GET /:id` trae los pagos y `fuel_tax_cents`, la parte del IVA de la cuenta que hoy es de combustible |
| `POST /api/payables/:id/payments` | Registrar un pago con `id`, `amount_cents`, `paid_on`, `payment_method` y `has_invoice`, hasta el saldo. Crea la salida de dinero. El costo se cargó al recibir: el pago solo le suma a la obra su IVA si no se recupera, o la parte del combustible si solo esa se pierde; en una cuenta de bodega, ese IVA sube el costo del material. Sin `has_invoice`, como lo manda una pantalla vieja, se toma que hay factura |
| `POST /api/payables/:id/cancel` | Cancelar una cuenta sin pagos con `version` y `reason`. Solo un Admin. El inventario y el costo de la obra no cambian |
| `POST /api/payables/:id/payments/:payment_id/cancel` | Cancelar pago con `version` y `reason`. Su salida se cancela con él, el saldo vuelve a la cuenta y la obra, o el material de la bodega, deja de cargar el IVA que ese pago le sumó |
| `GET /api/reports/flow` | Flujo de un periodo por categoría, con IVA, y resultado estimado de cada obra activa, sin IVA. Filtros `from`, `to` y `project_id`; sin fechas, este mes |
| `GET /api/reports/clients` | Contratado, cobrado, ISR retenido y saldo por cliente, con IVA |
| `POST /api/reports` | PDF por `kind`: `flow` (`from`, `to`, `project_id`), `project` (`project_id`, `note`, `with_collected`, `with_costs`) o `client` (`client_id`, `note`; nunca lleva costos). Responde 202 mientras se genera |

### Personal

| Ruta | Uso |
| --- | --- |
| `GET /api/projects/:id/photos` | Galería de la obra y de sus bitácoras; filtra por `budget_category_id`, `from` y `to`. Incluye el nombre de sus partidas en `categories` |
| `GET, PUT /api/projects/:id/employees` | Personal de una obra, con sus días trabajados ahí. `PUT` recibe `version` y la lista completa en `employees`; quien puede cambiarla recibe también `available` |
| `CRUD /api/employees` | Trabajadores; el alta acepta `project_ids`. Filtros `q`, `kind`, `project_id` y `state=active` o `inactive`; la lista incluye `counts`, las categorías en uso y `trades`, los oficios con sueldo mínimo. El residente no recibe sueldos. Al cambiar el sueldo o la hora extra, `PATCH` acepta `wage_from`, el primer día de lo que cambió: sin él, hoy; nunca futuro ni anterior al registro del trabajador. El día del registro significa «desde el principio», también para listas de antes. Un día anterior a otros cambios los reemplaza, y la actividad guarda los que había; el sueldo y la hora extra tienen cada uno sus días. Si los importes no cambian, `wage_from` mueve el día en que empezó el sueldo actual; el primer sueldo no se mueve, y el día de la hora extra solo se mueve junto con el sueldo si empezaron juntos. No se puede mover a un día que deje los anteriores con menos del mínimo. Las listas ya guardadas no cambian; una lista tardía usa el sueldo del día trabajado. `GET` de un trabajador trae `wages`, su historial; el primero tiene `starts_on` en `null`. `overtime_rate_cents` es opcional. `pays_overtime` solo lo envían apps anteriores a 2027; sin él, lo dice la tarifa. `wage_includes_rest` (`null`: como la empresa) y `trade` son opcionales. Un sueldo menor que el mínimo general de su zona en cualquier día, desde que empieza hasta hoy, responde `422`; solo se revisa al cambiar sueldo, su día, descanso u oficio. Si es menor que el de su oficio se guarda y la respuesta trae `warnings`. Antes de 2027 no hay mínimo |
| `GET /api/employees/:id/payslips` | Recibos de un trabajador, por páginas, sin los periodos cancelados. Solo quien ve la prenómina; el gerente, los de sus obras |
| `POST /api/employees/:id/status` | Cambiar estado: `active`, `resting`, `unavailable` o `terminated`. No se pregunta por qué alguien no está disponible: la salud es un dato sensible. Con `terminated` pide `last_day`; el trabajador nunca se borra |
| `GET, PUT /api/attendance` | Lista de una obra y fecha (`project_id`, `date`); la semana de una obra, con sus días sin lista (`project_id`, `from`, `to`); o los días de un trabajador (`employee_id`, `from`, `to`), hasta 31 días. `PUT` guarda todo o nada y recibe `entries`, cada uno con la `version` que se vio; si otra persona guardó algo distinto responde `VERSION_CONFLICT` con la lista actual. Corregir un día anterior pide `reason`. Desde el 1 de enero de 2027, cada entrada acepta `is_holiday`: con `day_fraction` en `0` es un festivo sin trabajar, que no cuenta como falta. Antes de esa fecha responde `422`. Si no viene, se conserva lo guardado, para no perder nada con una app anterior. Desde esa fecha `pays_overtime` siempre es `true` en la lista. Al leer un día o una semana, cada trabajador trae `warnings` si pasa de un límite de horas: `code` (`overtime_day`, `work_day`, `overtime_days` u `overtime_week`), `date` (el día, o el lunes de la semana) y, en `overtime_week`, `most`, el máximo de ese año. Cuentan las horas de todas sus obras, pero solo avisa por los días de la obra que se pide y no dice cuál es la otra |
| `CRUD /api/salary-advances` | Adelantos. Filtros `employee_id` y `state=open` o `all`; `pending_cents` es el saldo y, con un trabajador, `earned_cents` es lo que ganó y no se le ha pagado; con `needs_rest_answer`, puede subir porque falta decir si el sueldo incluye el descanso. `loan_cents`, si hay, es lo que debe sin días sin pagar que lo respalden, y `deduct_cents`, lo que se le descontaría al pagar esos días; sin él, se descuenta todo lo que cabe. Para quien puede registrar uno, `given_on` agrega `on_account_room_cents` y `loan_room_cents`: cuánto se le puede dar ese día a cuenta y como préstamo; no vienen antes de 2027, según el día en que se pide. En cada adelanto, `loan_cents` es la parte que se guardó como préstamo, o `null` si se registró antes de 2027. Un préstamo que pasa de 30 días de sueldo responde 422 con cuánto se puede dar. No se editan: se cancelan y se capturan de nuevo |
| `POST /api/salary-advances/:id/cancel` | Cancelar si no tiene descuentos |
| `CRUD /api/payroll-periods` | Periodos y cálculo, de una obra o de todas, hasta 31 días. Filtros `project_id` y `status`. `GET /:id` calcula cada recibo y sus días sin lista (`missing_days`). Los días desde el 1 de enero de 2027 se pagan conforme a la ley; `needs_rest_answer` avisa que falta decir si el sueldo incluye el descanso, que entonces no se suma. En un borrador, `differences` trae las diferencias de días ya pagados. Si alguien tuvo festivos, `holidays` dice cuántos sin trabajar (`unworked`) y cuántos trabajados (`worked`). Si alguien trabajó en domingo desde 2027, `sundays` trae esas fechas, sin sumar nada. `PATCH` solo cambia un borrador |
| `POST /api/payroll-periods/:id/close` | Congelar. Recibe `version`, el `net_cents` que vio la persona, el `seen` del borrador, que detecta si cambió el pago de alguien aunque el total sea igual, y, si se acordó descontar menos, `deductions`. Responde `ATTENDANCE_INCOMPLETE` con los días faltantes, e `INVALID_TRANSITION` si falta contestar lo del descanso |
| `POST /api/payroll-periods/:id/cancel` | Liberar las asistencias, si nadie firmó ni cobró y ningún otro periodo vigente pagó una diferencia de esos días |
| `GET /api/payroll-items/:id` | Recibo: sus días, los renglones del cálculo, como se guardaron al cerrar, y su firma. `kind`: `full`, `half`, `overtime`, `holiday`, `holiday_worked` (el doble de lo trabajado), `rest`, `overtime_double`, `overtime_triple` u `overtime_difference`: lo que faltaba de las horas extra o del doble de un festivo de un día ya pagado, con su `date` y, si ese día es de otra obra que la del periodo, `is_other_project`, sin decir cuál. `pending_advances_cents` es lo que el trabajador debe hoy de adelantos |
| `GET /api/payroll-items/:id/pdf` | PDF del recibo, con su firma. Responde 202 mientras se prepara |
| `POST /api/payroll-items/:id/sign` | Firma del recibo, una sola vez. Recibe `signature_file_id`: un PNG que acaba de subir quien paga |
| `POST /api/payroll-items/:id/pay` | Pagar el neto de un recibo firmado. Recibe `payment_method` (`cash` o `transfer`) y registra la salida de hoy. Con el último, el periodo pasa a `paid` |

### Suministro

| Ruta | Uso |
| --- | --- |
| `CRUD /api/suppliers` | Proveedores. Filtros `q`, `category`, `balance` (`all`, `owed`) y `order` (`name`, `balance`); compras y saldo solo para quien ve costos. El detalle trae sus últimos pedidos y el mensaje para pedir precios. `/archive` y `/unarchive`, solo Admin |
| `CRUD /api/products` | Productos por proveedor, con `supplier_id` y `q`. La lista trae la fecha (`priced_on`) y la variación del último precio; el detalle, la fecha y su historial. `is_fuel`, opcional, marca el combustible: al crear vale `false` y al editar, sin él, no cambia |
| `POST /api/products/:id/prices` | Nuevo precio. Uno menor que el actual lo guarda solo un gerente o un Admin; a los demás responde `FORBIDDEN` con `fields.price_cents` |
| `GET /api/materials/:id/prices` | Comparar proveedores, del más barato al más caro. `GET /api/materials?offers=true` trae la misma comparación de cada material de la lista |
| `CRUD /api/purchase-orders` | Pedidos. Nacen en borrador, sin folio. Cada renglón congela el precio capturado o, si no se manda, el del catálogo; para una obra lleva `budget_category_id`. La lista se filtra con `status` (`all`, `draft`, `pending_approval`, `to_receive`, `received`), `project_id`, `supplier_id` y `q` |
| `GET /api/purchase-orders/:id/pdf` | Orden de compra en PDF, desde que se autoriza. `202` mientras se genera |
| `POST /api/purchase-orders/:id/share` | Mensaje listo para WhatsApp o correo; registra quién lo compartió y con `channel`: `whatsapp`, `email` u `other` |
| `POST /api/purchase-orders/:id/duplicate` | Repetir: nuevo borrador con los precios de hoy. `left_out` nombra los materiales que ya no están en el catálogo |
| `POST /api/purchase-orders/:id/submit` | Enviar con `version`. Le pone folio; queda `approved` dentro del límite y `pending_approval` si lo supera. Para el límite, cada material cuenta con el mayor de tres precios: el escrito, el del catálogo y el último que registró otra persona. Lo autoriza un Admin si un gerente aumentó el pedido de otra persona. Un producto que registró quien pide siempre necesita autorización hasta que otra persona confirme su precio |
| `POST /api/purchase-orders/:id/decide` | Aprobar o rechazar con `version` y `decision`: `approved` o `rejected` con `reason` |
| `POST /api/purchase-orders/:id/reopen` | De rechazado, o aprobado sin recepciones, a borrador, con `version`. Conserva el folio y pide otra vez la autorización |
| `POST /api/purchase-orders/:id/close` | Cerrar con faltantes uno recibido en parte, con `version` y, si se quiere, `reason` |
| `POST /api/purchase-orders/:id/cancel` | Cancelar sin recepciones, o con todas anuladas, con `version` y `reason` |
| `POST /api/purchase-orders/:id/receptions` | Recibir: por renglón, `ok_quantity` y `damaged_quantity`; el servidor calcula lo que falta. Si `received_at` es futura, guarda la hora del servidor. Más de lo que falta se rechaza, salvo con `accepts_excess`: entonces queda en `needs_review`. `unstocked` nombra lo que no entró al inventario porque el producto no está ligado a un material. El historial viene en el detalle del pedido. Crea la cuenta por pagar y carga el costo a la obra una sola vez, con IVA si la obra es exenta; el exceso no se debe hasta revisarlo |
| `POST /api/purchase-orders/:id/excess` | Decidir qué pasó con el material de más de un renglón recibido: `id`, `reception_item_id` y `answer`: `duplicate` (la misma entrega registrada dos veces: se anula completa, con todos sus renglones, y las entregas cuyo material de más con eso cabe entero en el pedido quedan como `arrived`), `arrived` (sí llegó: se suma a la cuenta por pagar y al costo) o `returned` (se devolvió). Lo devuelto y lo anulado sale del inventario y no se paga. `duplicate` responde `INVALID_TRANSITION` si no hay otra entrega de ese material, si ya se decidió otro renglón de la entrega o si su cuenta tiene pagos. Responde el pedido con su historial, donde cada renglón dice `excess_quantity`, `excess_decision`, quién y cuándo. Necesita conexión |
| `POST /api/purchase-orders/:id/receptions/:receptionId/void` | Anular cualquier entrega con `reason`, de 3 a 500 letras. Un Admin o un gerente de la obra. Todo su material sale de lo recibido y del inventario, su cuenta por pagar se cancela y su costo se compensa; lo que estaba de más en otras entregas y con eso cabe queda como `arrived`. Responde el pedido con su historial: la entrega dice `voided_at`, `voided_by`, `voider` (su nombre) y `void_reason`, vacíos en las demás y en las anuladas con `duplicate`. Repetirlo con el mismo motivo responde lo mismo. `INVALID_TRANSITION` si ya está anulada, si su cuenta tiene pagos o si una persona ya decidió sobre su material de más. Necesita conexión |
| `CRUD /api/inventory/locations` | Bodegas y obras. Se crean y editan bodegas; el lugar de cada obra nace con ella y lleva su nombre. Una bodega con existencias, herramienta o pedidos por recibir no se archiva |
| `PUT /api/materials/:id/minimums` | Mínimo de un material en una bodega u obra (`location_id`, `minimum_quantity`); `null` lo quita. El aviso «Material bajo» lleva el id del material: `GET /api/inventory/stock?material_id=` dice cuánto falta y dónde, y `GET /api/materials?offers=true`, quién lo vende |
| `CRUD /api/materials` | Materiales; busca con `?q=`. Al crear, `start` lleva `location_id`, `quantity`, `unit_cost_cents`, `minimum_quantity`, `is_in_costs` e `is_tax_included`; la existencia inicial queda como ajuste. `is_tax_included` dice si el costo escrito incluye IVA; sin él, no se sabe y se carga lo escrito. Con cantidad en una obra, `is_in_costs` es obligatorio: `false` le carga su costo, que no puede ser cero, y `true` no. En una bodega se ignora |
| `GET /api/inventory/stock` | Existencias por material y ubicación, calculadas de los movimientos, con su mínimo y estado (`negative`, `low` o `enough`). Admite `location_id`, `material_id`, `low` y `q`. `places` resume cada ubicación. El valor, al último costo y sin el IVA que se recupera, es solo para quien ve costos |
| `GET /api/inventory/movements` | Entradas, salidas, traslados y ajustes, del más reciente al más antiguo. Admite `view` (`all`, `in`, `out` o `transfer`), `location_id`, `material_id`, `from` y `to` |
| `POST /api/inventory/movements` | Traslado (`from_location_id`, `to_location_id`, `quantity`, `carried_by`), consumo en obra (`location_id`, `quantity`, `notes`) o ajuste (`location_id`, `counted_quantity`, `reason`), según `type`. Los dos primeros aceptan `budget_category_id`, y el traslado también `from_budget_category_id`, la partida de la obra que entrega; ambas son opcionales. Se guarda aunque el saldo quede negativo. Un traslado carga la obra que recibe y le devuelve a la que entrega: una General, al último costo; una Exenta, con su IVA, y al salir recibe lo que se le cargó |
| `CRUD /api/assets` | Herramienta, una por pieza. Filtra por `q`, `status`, `location_id` y `late=true` (rentas vencidas); una rentada trae su `rental`. Al crear lleva `location_id` y `responsible_employee_id`; el servidor le asigna su clave |
| `POST /api/assets/:id/events` | Según `type`: `transfer` (`to_location_id`, `responsible_employee_id`, `in_transit`), `repair`, `repaired` o `retire` (`retire_reason`: `wear`, `breakage`, `theft`, `sale` u `other`; solo quien administra el inventario). Lleva `version` |
| `POST /api/assets/:id/rentals` | Rentar: `renter_name`, `rate_period`, `rate_cents`, `starts_on`, `expected_return_on`, `due_date`, `total_cents` y `has_invoice`. El total es el acordado: la pantalla propone [periodos completos](04-reglas-de-calculo.md#renta-de-herramienta), pero la persona puede cambiarlo. Crea la cuenta por cobrar |
| `POST /api/assets/:id/return` | Devolver: `to_location_id`, `returned_on` y `needs_repair`. No cambia la cuenta por cobrar. Si regresó tarde, `extra_cents` es opcional y crea otra cuenta por cobrar, con IVA si la renta lo lleva |
| `CRUD /api/equipment` | Equipos, con `next_maintenance_meter` y, solo para quien ve costos, `hourly_cost` (`base_cents`, `operator_cents`, `fuel_cents` y `total_cents`; `null` si no hay horas al mes). Filtros `q`, `status`, `project_id` y `archived`; `totals` cuenta los equipos por estado. El contador, la obra y el estado no se editan. El detalle trae sus `photos`; `PATCH` con solo `removed_photo_id` quita una, sin `version`, y repetirlo no cambia nada |
| `GET /api/equipment/:id/events` | Historial, del más reciente al más antiguo. Filtro `type`. Un uso anulado trae `voided_at`, `voider` y `void_reason`, con costo 0, y `is_last_use` señala el único que se puede anular. Una asignación que otra registrada después, con fecha anterior, sustituyó trae `is_superseded: true`; en las demás líneas no viene. Solo quien ve costos recibe `cost_cents`, `expense` y `spent_this_month_cents` |
| `POST /api/equipment/:id/events` | Con `type: failure`, una falla: `failure_type`, `severity`, `description` y `occurred_on`. La crítica detiene el equipo. Con `type: usage`, horas de uso: `meter_start`, `meter_value`, `occurred_on` y, si aplica, `project_id` y `budget_category_id`; uno que mide kilómetros lleva también `hours`. Con `project_id` en `null`, en un equipo que ese día estaba en una obra, solo lo acepta de un Admin. Con `type: fuel`, una carga: `liters`, `total_cents`, `payment_method`, `has_invoice`, `occurred_on` y, si aplica, `meter_value`, `project_id` y `budget_category_id`; crea un solo gasto. Con `type: assignment`, a qué obra va: `version`, `project_id` (`null` si regresa a la empresa), `occurred_on` y `until_on`. Con una fecha pasada, vale desde ese día y sustituye los movimientos posteriores ya escritos; lo que ya se cargó a una obra no cambia. Con `type: maintenance`, un servicio terminado: `service_type`, `description`, `meter_value`, `occurred_on`, `total_cents` y, si aplica, `next_meter`, `payment_method`, `has_invoice`, `project_id` y `budget_category_id`. Sin `project_id`, su costo es de la obra donde estaba ese día. Reinicia el intervalo, y con costo crea un gasto y responde su `expense`, donde se sube la factura. Si la obra está detenida y no acepta el costo, responde `INVALID_TRANSITION` con `fields.project_id`: se puede enviar otra |
| `POST /api/equipment/:id/events/:event_id/void` | Anular el último uso con `reason`, de 3 a 500 letras. Solo un Admin. Compensa lo que cargó a la obra, regresa el contador a la lectura anterior y responde el equipo. Responde `INVALID_TRANSITION` si ya está anulado, si hay un uso más reciente, si después otro registro leyó el contador, o si la obra está terminada o cancelada. Repetir la misma solicitud no cambia nada |
| `POST /api/equipment/:id/failures/:event_id/resolve` | Marcar reparada: `resolution`, `total_cents`, `has_invoice`, `payment_method`, `meter_value` y, si hace falta, `occurred_on`, `project_id` y `budget_category_id`. Con costo crea un gasto y responde su `expense`, donde se sube la factura. Si la obra está detenida y no acepta el costo, responde `INVALID_TRANSITION` con `fields.project_id`, que no viene si la falla ya estaba reparada |
| `POST /api/equipment/:id/status` | Cambiar estado con motivo: `version`, `status` y `reason`. No reporta fallas ni las da por reparadas |

### Sincronización

| Ruta | Uso |
| --- | --- |
| `POST /api/sync/push` | Enviar operaciones. En `daily_log.upsert`, `record.is_seen: true` dice que el teléfono conocía la versión que cambió. Sin ese dato conserva su versión anterior, y su siguiente cambio se compara |
| `GET /api/sync/pull` | Descargar cambios |

Detalle en [06](06-sincronizacion-offline.md).

## Ejemplos

### Crear una cotización

```json
{
  "id": "7b0c4a52-6a0e-4f0e-9a57-1f4b9d1c2e10",
  "client_id": "10000000-0000-4000-8000-000000000001",
  "project_name": "Casa residencial García",
  "location": "Pachuca, Hidalgo",
  "surface_m2": "120",
  "levels": 2,
  "validity_days": 30,
  "advance_rate": "0.5",
  "markup_rate": "0.25",
  "items": [
    { "id": "0f5e...", "concept_id": "9a1c...", "name": "Cimentación", "unit": "m³", "quantity": "25", "unit_cost_cents": 280000 }
  ]
}
```

El renglón resulta en precio unitario de $3,500 y total de $87,500.

### Respuesta pública de una cotización

Lista completa de campos permitidos. Ninguna otra propiedad puede salir por esta ruta.

```json
{
  "folio": "COT-2026-0025",
  "company": { "name": "Constructora López", "phone": "771-234-5678", "logo_url": "https://..." },
  "client_name": "Familia García",
  "project_name": "Casa residencial García",
  "issued_on": "2026-01-27",
  "expires_on": "2026-02-26",
  "status": "sent",
  "items": [{ "name": "Cimentación", "unit": "m³", "quantity": "25", "unit_price_cents": 350000, "total_cents": 8750000 }],
  "rounding_cents": 0,
  "subtotal_cents": 8750000,
  "tax_rate": "0.16",
  "tax_cents": 1400000,
  "total_cents": 10150000,
  "advance_rate": "0.50",
  "payment_terms": "50% anticipo, 50% al finalizar",
  "notes": null
}
```

### Detalle de bitácora: `payload` por tipo

| `kind` | `payload` |
| --- | --- |
| `activity` | `{ "progress": "0.5", "location": "Zona A", "result": "advanced \| finished \| suspended" }` |
| `material` | `{ "quantity": "50", "unit": "bulto", "material_id": null }` |
| `incident` | `{ "type": "accident \| technical \| delay \| other", "resolved": false, "resolution": null }`. Un accidente se describe sin detalles médicos |
| `decision` | `{}` |
| `person` | `{ "employee_id": "..." }` |

Registrar material en la bitácora es informativo: no descuenta inventario.

## Enlace público

El token tiene la forma `<empresa en base64url>.<secreto de 32 bytes en base64url>`. La primera parte permite fijar la empresa antes de consultar; la segunda se compara por hash. Una cotización compartida pero aún en borrador se muestra con `status: "sent"`. La primera consulta guarda `first_viewed_at`, que alimenta "La vio el cliente"; es un dato informativo, porque un enlace reenviado también lo activa. Si no existe, venció o fue revocado, siempre responde el mismo `404`. Se limita por IP y envía `X-Robots-Tag: noindex` y `Referrer-Policy: no-referrer`.
