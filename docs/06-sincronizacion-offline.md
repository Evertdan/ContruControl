# 06. Sincronización sin conexión

La captura siempre se guarda primero en el teléfono. La red solo la confirma.

## Alcance

| Operación | Sin red | Si hay conflicto |
| --- | --- | --- |
| Gasto | Sí | No aplica: cada captura es nueva |
| Fotos | Sí, se suben después | Se reintenta por archivo |
| Pase de lista | Sí | Se muestran ambas versiones a quien capturó después |
| Bitácora en borrador | Sí | Entradas de ambos se conservan; datos generales piden elegir |
| Recepción de material | Sí | Se acepta; si excede, queda por revisar |
| Consumo y traslado de material | Sí | Se acepta; si queda negativo, genera alerta |
| Ajuste de existencia | No | Se compara con el saldo del servidor |
| Uso y falla de equipo | Sí | Contador menor al actual se rechaza |
| Borrador de cotización y pedido | Sí | Gana quien guardó primero; el otro se conserva como copia |
| Cerrar bitácora | Queda en cola | Se cierra al confirmar el servidor |
| Aprobar, enviar, firmar estimación, prenómina, permisos | No | El botón explica que requiere conexión |

## Almacenamiento local

Base IndexedDB por usuario y empresa: `cc_<user_id>_<organization_id>`.

| Almacén | Contenido |
| --- | --- |
| `records` | Copia de lo descargado, por tipo e id |
| `outbox` | Operaciones pendientes en orden |
| `blobs` | Fotos comprimidas pendientes |
| `drafts` | Formularios a medio llenar |
| `meta` | Cursor, última sincronización, versión e id del dispositivo |

Se descarga lo de los proyectos asignados: últimos 60 días de registros operativos y catálogos completos. Nunca se guardan sueldos, márgenes ni costos que el rol no puede ver.

## Enviar

`POST /api/sync/push`, hasta 50 operaciones por llamada:

```json
{
  "device_id": "b1f0...",
  "schema_version": 1,
  "user_id": "user_2a...",
  "organization_id": "9c1d...",
  "operations": [
    {
      "id": "5f7e...",
      "type": "transaction.create",
      "created_at": "2026-01-27T16:35:00Z",
      "depends_on": [],
      "payload": { "id": "a2c4...", "type": "expense", "total_cents": 1250000, "has_invoice": false }
    }
  ]
}
```

```json
{
  "results": [
    { "id": "5f7e...", "status": "applied", "record": { "id": "a2c4...", "version": 1, "folio": "TRX-2026-000123" } }
  ]
}
```

| Resultado | Significado | El teléfono |
| --- | --- | --- |
| `applied` | Guardado, ahora o en un intento anterior | Quita la operación de la cola y deja el cambio en `records` hasta que la descarga lo reemplaza |
| `conflict` | Otra persona cambió el registro | Muestra ambas versiones |
| `rejected` | Incumple una regla o permiso | Conserva la captura, muestra el motivo y permite corregir |
| `blocked` | Depende de una operación rechazada | Espera a que se corrija |
| `retry` | Falla temporal | Reintenta con espera |

En el servidor, cada operación corre en su propia transacción:

1. Si su `id` ya está en `sync_operations` con el mismo hash, devuelve el resultado guardado. Con otro hash, `rejected`.
2. Verifica que el operador sea quien creó la operación y que conserve acceso. `user_id` y `organization_id` son los de la base local; si no son los de la sesión, responde `403` y no guarda nada.
3. Ejecuta el mismo caso de uso que la ruta normal.
4. Guarda el resultado en la misma transacción. Solo se guardan `applied` y `rejected`.

Dos envíos simultáneos de la misma operación chocan en la llave primaria: el segundo revierte y lee el resultado del primero. Una operación corregida lleva un `id` nuevo y conserva el `id` del registro.

### Tipos de operación

`transaction.create`, `attendance.upsert`, `daily_log.upsert`, `daily_log.close`, `daily_log.note`, `reception.create`, `stock_movement.create`, `equipment_event.create`, `quote.upsert`, `purchase_order.upsert`.

Un archivo no es una operación: se sube después de su registro, como explica [Fotos](#fotos).

En `daily_log.upsert` va solo lo que la persona agregó, cambió o quitó. Si la bitácora diaria ya existía, la respuesta trae el id de esa bitácora. Los registros nuevos nunca chocan; un clima, un número de personas o un registro que otra persona cambió después responde `conflict`.

`daily_log.close` y `daily_log.note` identifican la bitácora por id, obra, tipo y fecha; así la encuentran aunque se haya unido a la de otra persona. El cierre se envía después de las fotos de esa bitácora. Si una captura llega cuando ya está cerrada, el teléfono la ofrece como nota.

En `attendance.upsert` va la lista de una obra y fecha. Una lista nueva sustituye en la cola a la anterior del mismo día. Si lo guardado cambió después de lo que se vio, responde `conflict`; salvo que ese cambio haya salido de la misma cola, donde vale lo último que se capturó.

El registro `company` trae `timezone`, la zona que dice qué día es en la empresa, `schedule`, las horas de cada día, y `overtime_limits`, las horas extra de cada año. Con ellos y las listas que tiene, el teléfono avisa sin señal si alguien pasa de un límite. No conoce las obras que la persona no ve: cuando la lista llega, el servidor confirma los avisos con todas.

Un gasto se captura cuando el servidor lo guarda; la hora del teléfono no cuenta. Por eso, los gastos de varios días sin señal que llegan juntos suman juntos para el límite del día, aunque tengan fechas distintas: lo que pasa del límite espera autorización y nada se pierde. El registro `expense` trae `captured_on`, ese día en la zona de la empresa, y con él el teléfono avisa antes de enviar. Lo que espera en la cola cuenta como de hoy. Un registro descargado antes de que existiera el campo cuenta solo por su fecha.

`reception.create` lleva `order_id` y lo que llegó. Si excede lo pedido se guarda con `needs_review`; si el pedido se canceló, responde `rejected` con el motivo. Sus fotos se envían después.

`equipment_event.create` lleva `equipment_id` y los datos de la falla o del uso, y sus fotos se envían después. El teléfono lo muestra desde que se captura. Un uso que empieza antes de lo que ya marcaba el contador responde `rejected`. También uno «Sin obra» de un equipo asignado, si no lo capturó un Admin: sigue en el teléfono con su foto, y «Registrar en su obra» lo envía a la obra donde estaba ese día. Volver a enviar un uso anulado no lo recupera ni lo carga otra vez.

## Descargar

`GET /api/sync/pull?user_id=<id>&organization_id=<id>&cursor=<opaco>&limit=500` devuelve `changes`, `next_cursor`, `has_more`, `project_ids` e `is_first`.

- `user_id` y `organization_id` son los de la base local. Si no son los de la sesión, responde `403` y no entrega nada, aunque el acceso de la sesión haya terminado.
- El cursor contiene `(xid, seq)` de `change_log`.
- Solo se leen transacciones ya terminadas; así no se omite una que confirma tarde:

```sql
SELECT * FROM change_log
WHERE xid < pg_snapshot_xmin(pg_current_snapshot())
  AND (xid, seq) > ($1::xid8, $2::bigint)
ORDER BY xid, seq
LIMIT 500;
```

- El registro se arma en el momento, con los campos que permite el rol.
- Si un proyecto ya no está en `project_ids`, el teléfono borra sus datos. Si aparece uno nuevo, lo descarga completo.
- Una obra nueva se pide con `?project_id=<id>`, sin cursor.
- El presupuesto y el personal de la lista (`crew`) bajan completos por obra, cada uno como un solo registro.
- El producto trae `priced_on`, el día de su último precio. Es opcional: una copia que el teléfono guardó antes no lo tiene hasta que el producto cambia o se descarga todo de nuevo, y la pantalla muestra el precio sin fecha.
- Si cambia el rol de la persona, su cursor recibe `410`: así no conserva lo que ya no puede ver.
- `change_log` se conserva 90 días. Un cursor anterior recibe `410 CURSOR_EXPIRED` y vuelve a descargar todo, sin tocar la cola.

## Cuándo sincroniza

Al abrir la app, al volver a primer plano, al recuperar la red, al guardar y cada 60 s con la app visible. `navigator.onLine` solo es una pista: la red existe si el servidor responde.

La espera entre reintentos es de 5, 15, 60 y 300 segundos, con variación aleatoria. Solo una pestaña sincroniza a la vez, mediante Web Locks.

## Fotos

1. Se comprimen a 1,600 px y máximo 1 MB. Se eliminan los metadatos EXIF; fecha y ubicación se guardan aparte, si la persona dio permiso.
2. Primero se sincroniza el registro; después la foto.
3. Se pide la URL, se sube y se confirma. El registro muestra "foto pendiente" mientras tanto.
4. La foto local se borra solo después de la confirmación.
5. Una foto agregada desde la galería de la obra no espera a ningún registro. Si el servidor la rechaza, por ejemplo porque su partida ya no existe, queda en el teléfono con el motivo.

Con archivos de máximo 1 MB, reanudar significa reintentar el archivo completo, no la captura.

## Sesión, actualización y espacio

- Si la sesión vence, se puede seguir capturando. Al entrar de nuevo la misma persona, se envía la cola.
- Si entra otra persona, no ve ni envía la cola anterior.
- Cerrar sesión con pendientes exige confirmar que se perderán.
- Un acceso revocado borra los datos locales en el siguiente contacto con el servidor. Un teléfono que nunca se conecta conserva su copia: es un límite conocido.
- El servidor acepta la versión actual y la anterior de `schema_version`. Una más vieja recibe `426` y la app se actualiza sin perder la cola.
- Se solicita `navigator.storage.persist()`. Con más del 80 % del espacio usado, todas las pantallas privadas avisan que la próxima captura podría no guardarse.

## Pruebas obligatorias

- [ ] Enviar 5 veces la misma operación crea un registro.
- [ ] Cortar la red después de guardar en servidor y antes de responder no duplica.
- [ ] Cerrar la app a la mitad del envío no pierde nada.
- [ ] Dos teléfonos pasan lista a la misma persona y día.
- [ ] Revocar el acceso con 10 operaciones en cola: ninguna entra.
- [ ] Una operación rechazada no detiene a las independientes.
- [ ] Reloj del teléfono adelantado un día: los instantes oficiales son del servidor. Una entrega con hora futura guarda la del servidor.
- [ ] Actualizar la app con pendientes en la cola.
- [ ] Confirmar una transacción lenta después de una rápida: ambas se descargan.
