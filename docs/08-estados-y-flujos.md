# 08. Estados y flujos

Una transición que no aparece aquí responde `409 INVALID_TRANSITION`. Cada una deja registro en `audit_log`.

## Cotización

```mermaid
stateDiagram-v2
  [*] --> draft
  draft --> sent: enviar
  draft --> cancelled: cancelar
  draft --> accepted: el cliente responde el enlace
  draft --> rejected: el cliente responde el enlace
  sent --> accepted: cliente o a mano
  sent --> rejected: cliente o a mano
  sent --> expired: vence
  sent --> cancelled: cancelar
  expired --> accepted: solo a mano
```

| Estado | Etiqueta | Reglas |
| --- | --- | --- |
| `draft` | Borrador | Único estado editable |
| `sent` | Enviada | Congelada, con folio, vencimiento y enlace |
| `accepted` | Aceptada | Se puede convertir una vez en proyecto |
| `rejected` | Rechazada | Se duplica para renegociar |
| `expired` | Vencida | El enlace deja de funcionar |
| `cancelled` | Cancelada | Exige motivo; se guarda en auditoría. Un borrador se cancela aunque no tenga folio ni cliente |

**Enviar** tiene dos pasos, porque el navegador no confirma si el mensaje salió:

1. **Compartir** (`/share`). El servidor exige cliente y al menos un concepto, asigna folio, fija el vencimiento y crea el enlace. La cotización sigue en borrador y el teléfono abre el menú de compartir.
2. **Confirmar** (`/send`). La app pregunta "¿Ya la enviaste?". Con "Sí", se congela y pasa a `sent`. Con "Todavía no", conserva folio y enlace, y sigue en borrador.

Editar un borrador compartido revoca su enlace, para que el cliente nunca vea importes que cambian; se comparte otra vez con el mismo folio. Si el cliente acepta o rechaza antes de la confirmación, su respuesta prueba que la recibió: el servidor la registra como enviada y decidida en la misma transacción.

**Convertir.** En una sola transacción: bloquea la cotización, crea el proyecto, sus partidas y la cuenta por cobrar del anticipo, y copia sus renglones al presupuesto. `projects.quote_id` único impide duplicados. Repetir devuelve el mismo proyecto.

**Vence** al terminar `expires_on`, según la zona de la empresa. Una tarea que corre cada hora cambia el estado al terminar ese día en cada empresa, pero cada lectura del enlace también lo revisa.

## Proyecto

```mermaid
stateDiagram-v2
  [*] --> active
  active --> suspended
  suspended --> active
  active --> completed
  active --> cancelled
  suspended --> cancelled
  completed --> active: solo Admin
```

Todo cambio pide motivo. Cancelar es definitivo. En un proyecto suspendido, terminado o cancelado no se pasa lista ni se crean pedidos o estimaciones; sí se registran cobros, pagos y gastos con fecha anterior al cambio. Una captura sin red hecha antes del cambio se acepta por su fecha.

## Gasto o ingreso

```mermaid
stateDiagram-v2
  [*] --> approved: dentro del límite o de un Admin
  [*] --> pending: supera el límite
  pending --> approved: aprobar
  pending --> rejected: motivo
  approved --> cancelled: motivo
  rejected --> pending: corregir
```

- Solo `approved` afecta flujo y costo.
- Aprobar crea el `cost_entries` si el gasto es directo. Cancelar crea su reverso.
- Un ingreso no requiere aprobación.
- El límite suma los gastos con la misma fecha y los capturados el mismo día, cada uno una vez.
- Se edita solo `pending` o `rejected`. Corregir uno rechazado siempre lo regresa a `pending`. Para decidir quién lo autoriza cuenta el día en que se capturó ese gasto, no el de la corrección.
- **Pedir corrección** de un gasto aprobado, en una transacción: lo cancela con el motivo y crea una copia en `rejected`, ligada por `replaces_id` y con los mismos comprobantes, para que quien lo capturó la corrija. El original no se altera.
- Un movimiento generado por un cobro o pago se cancela desde ese cobro o pago. Si el pago a un proveedor le sumó IVA a la obra, cancelarlo se lo devuelve.

## Pedido

```mermaid
stateDiagram-v2
  [*] --> draft
  draft --> approved: dentro del límite
  draft --> pending_approval: supera el límite
  pending_approval --> approved
  pending_approval --> rejected: motivo
  rejected --> draft: corregir
  approved --> draft: editar, sin recepciones
  approved --> partial: recibir parte
  approved --> received: recibir todo
  partial --> received
  received --> partial: anular una entrega
  received --> approved: anular todas
  partial --> approved: anular todas
  partial --> closed: cerrar con faltantes
  draft --> cancelled
  pending_approval --> cancelled
  approved --> cancelled: sin recepciones vigentes
```

**Cancelar una cuenta por pagar.** Solo un Admin, con motivo y sin pagos vigentes. Se deja de deber al proveedor; el material y su costo se quedan. Una entrega mal registrada no se corrige así.

**Recibir.** En una transacción se registra la recepción, se suma la cantidad correcta, se crea la cuenta por pagar y se mueve el inventario. Si el destino es una obra, también se carga el costo a la partida del renglón.

- Lo faltante y dañado queda pendiente de surtir.
- Recibir sin aprobación no se permite. Una recepción capturada sin red sobre un pedido que se canceló queda rechazada y visible.
- El vencimiento es la fecha de recepción más los días de crédito.

**Anular una entrega.** Un gerente de la obra o un Admin anula cualquier entrega con motivo, aunque no pase de lo pedido y aunque la obra esté detenida:

- Sigue en el historial con quién, cuándo y por qué, y conserva sus fotos. Su material sale de lo recibido y del inventario, su cuenta por pagar se cancela con el motivo y su costo se compensa, hasta lo que la obra todavía tenga cargado de ese material.
- Se rechaza si su cuenta tiene pagos vigentes, si una persona ya decidió sobre su material de más o si ya está anulada. Lo que la app aceptó sola, porque volvió a caber al anular otra entrega, no lo impide.
- Si al pedido le vuelve a faltar material, regresa a `partial`; si no le queda ninguna entrega vigente, a `approved`. Uno cerrado sigue cerrado.
- Un pedido con todas sus entregas anuladas se puede cancelar, pero no editar: el historial usa sus renglones.
- Lo que ya se usó o se trasladó, y lo que vuelve a caber en el pedido, sigue las reglas del material de más.

**Material de más.** Entra al inventario sin deberse y queda por revisar. Cada renglón se decide una sola vez:

- **Misma entrega registrada dos veces:** se anula la entrega completa. Todo lo que registró sale de lo recibido y del inventario, su cuenta por pagar se cancela con el motivo «Entrega registrada dos veces» y su costo se compensa. Sigue en el historial como «Anulada: se registró dos veces». Se rechaza si no hay otra entrega de ese material, si ya se decidió otro renglón de la entrega o si su cuenta tiene pagos.
- **Lo que vuelve a caber:** al anular, el material de más de otras entregas que cabe entero en el pedido se debe y se carga sin preguntar, del más antiguo al más nuevo. Una entrega se toma completa o no se toma: si algo de lo que tiene por decidir no cabe, o su cuenta se canceló, toda sigue por decidir y todavía se puede anular.
- **Devuelto al proveedor:** lo que llegó de más sale del inventario con un ajuste y no se paga.
- En los dos casos, si ya se usó o se trasladó, la existencia queda en negativo y avisa. Si al pedido le vuelve a faltar material, regresa a `partial`; uno cerrado sigue cerrado.
- **Sí llegó:** se suma a la cuenta por pagar de esa entrega y al costo de la obra, aunque esté detenida. Lo que ya se había trasladado no se queda en ese costo: se compensa en el acto. Una cuenta pagada vuelve a `partial` con solo lo nuevo pendiente; si se canceló, se rechaza.

## Estimación

```mermaid
stateDiagram-v2
  [*] --> draft
  draft --> sent: enviar
  sent --> draft: editar, anula firmas
  sent --> approved: cliente aprueba
  sent --> rejected: motivo
  rejected --> draft: corregir
  sent --> paid: cliente aprueba una de $0
  approved --> paid: saldo en cero
  paid --> approved: se cancela un cobro
  draft --> cancelled
  sent --> cancelled
  rejected --> cancelled
  approved --> cancelled: sin cobros
  paid --> cancelled: solo una de $0
```

- **Enviar** fija lo que dice la estimación: conceptos, avance, cliente y empresa. Si después cambia el presupuesto, se sigue viendo y firmando lo que se envió.
- **Firmar** ocurre en `sent`. Cada firma guarda el hash de ese contenido. Una firma o el documento en papel no se reemplazan: hay que regresar la estimación a borrador.
- **Aprobar** exige ambas firmas, o que un Admin suba el documento firmado en papel.
- **Aprobar** crea la cuenta por cobrar y genera el PDF definitivo. Si el anticipo cubre todo y el total es $0, no crea cuenta: pasa directo a `paid`.
- **Cancelar** libera cantidades y amortización. Una pagada se cancela solo si es de $0; en las demás se cancela primero el cobro.
- `paid` lo decide el sistema al cobrar el total o al aprobar una de $0; nadie lo marca a mano. Si se cancela un cobro, regresa a `approved`.

## Cuentas por cobrar y pagar

`open` → `partial` → `paid`, siempre calculado por la suma de pagos vigentes. "Vencida" no es un estado: es `due_date` anterior a hoy con saldo. El ISR que retuvo el cliente cuenta para el saldo y el estado, aunque no sea dinero recibido. No se acepta un pago mayor al saldo. Un cobro o pago se cancela con motivo; el saldo y el estado se recalculan y su movimiento se cancela con él. `cancelled` solo es posible sin pagos vigentes.

## Trabajador y pase de lista

`active`, `resting`, `unavailable` ("No disponible") o `terminated`. "No disponible" no dice el motivo, porque la salud es un dato sensible.

"Todos completos" marca día completo solo a quien está activo y no tiene nada marcado. No cambia una falta, un medio día ni horas extra; a los demás se les marca uno por uno.

Desde el 1 de enero de 2027 cada persona tiene además «Festivo». Marcarlo sin elegir otra cosa dice que no trabajó: se le paga el día y no es una falta. Con «Completo» o «Medio» es un festivo trabajado. Quitarlo deja lo que estaba elegido, y sin trabajar vuelve a ser falta. También desde esa fecha se pueden capturar horas extra a cualquiera.

Desde esa fecha la lista y la semana avisan si alguien pasa de un límite de horas o trabajó en domingo. Son avisos: la lista se guarda igual.

## Prenómina

```mermaid
stateDiagram-v2
  [*] --> draft
  draft --> closed: cerrar
  closed --> paid: todos pagados
  closed --> cancelled: sin firmas ni pagos
  draft --> cancelled
```

1. Se eligen fechas y una obra, o todas. El sistema toma las asistencias sin pagar de ese alcance.
2. Se revisan días, festivos, horas extra y adelantos.
3. **Cerrar** liga cada asistencia, descuenta los adelantos entregados hasta el último día del periodo (completos solo hasta lo que paga por días trabajados hasta su fecha), guarda los renglones de cada recibo y carga el costo por obra y partida.
4. El trabajador firma en pantalla. Desde ahí el recibo no cambia.
5. **Pagar** genera la salida de dinero por el neto.

No se puede cerrar si falta la lista de un trabajador, también «En descanso» o «No disponible», en algún día laborable (lunes a sábado) desde su asignación a una obra activa del periodo hasta su retiro. Una falta sí cuenta como lista: se registra con fracción 0. Un festivo también se marca en la lista. La respuesta enumera persona y día.

Tampoco se puede cerrar con días desde 2027 si falta decir si el sueldo de algún trabajador ya incluye el descanso. El borrador se muestra sin sumarlo, y un Admin lo contesta en Ajustes, «Jornada y descanso».

Un periodo no se cancela mientras otro vigente haya pagado una diferencia de sus días: se cancela primero ese otro. Si ya tiene recibos firmados o pagados, el ajuste va en el siguiente periodo.

Un error posterior a la firma se corrige con un ajuste en el siguiente periodo: un adelanto si se pagó de más, o una asistencia faltante si se pagó de menos.

## Bitácora

`draft` → `closed`, sin regreso. Requiere fecha, clima y al menos una actividad o incidente. Se numera al cerrar. El bloqueo se aplica también a sus fotos. Después solo admite notas aclaratorias.

Si dos personas llenan la bitácora diaria de la misma obra y fecha, la segunda se une a la primera: el servidor agrega sus entradas al registro existente. Si ya estaba cerrada, la captura se devuelve para convertirla en nota.

## Herramienta y equipo

| Herramienta desde | Puede pasar a |
| --- | --- |
| `available` | `in_use`, `in_transit`, `rented`, `in_repair`, `retired` |
| `in_use` | `available`, `in_transit`, `in_repair`, `retired` |
| `in_transit` | `available`, `in_use` |
| `rented` | `available`, `in_repair`, `retired` |
| `in_repair` | `available`, `retired` |

| Equipo desde | Puede pasar a |
| --- | --- |
| `active` | `failure`, `maintenance`, `inactive`, `in_transit` |
| `failure` | `maintenance`, `active` |
| `maintenance` | `active`, `inactive` |
| `inactive` | `active`, `in_transit` |
| `in_transit` | `active`, `inactive` |

Una falla crítica cambia el equipo a `failure`. Una leve o media solo queda registrada. Marcarla como reparada exige decir qué se hizo; si hubo costo, crea un gasto con los límites de aprobación normales, y si no quedan fallas críticas abiertas, el equipo regresa a `active`.

Registrar uso carga a la obra solo el costo base de un equipo propio; ver [04](04-reglas-de-calculo.md#equipo). Registrar mantenimiento reinicia el contador del siguiente servicio.

Un Admin puede anular el último uso, con motivo y con conexión. La obra recupera su cargo, el contador vuelve a la lectura anterior y el uso sigue en el historial como «Anulado», con quién, cuándo y por qué. Después se puede anular el uso anterior. No se anula si:

- después un servicio, una reparación, una carga de combustible o un cambio de lugar guardó lo que marcaba el contador;
- la obra está terminada o cancelada, o el equipo está archivado.

El combustible es un gasto aparte: no se anula con el uso.

## Suscripción

```mermaid
stateDiagram-v2
  [*] --> trialing: 30 días
  trialing --> active: contratar
  trialing --> read_only: termina la prueba
  active --> past_due: falla el cobro
  past_due --> active: paga
  past_due --> read_only: 7 días
  read_only --> active: paga
  active --> cancelled: cancelar
  past_due --> cancelled: cancelar
  cancelled --> active: quitar la cancelación o contratar
```

| Cambio | Lo produce |
| --- | --- |
| A `active` | `POST /api/settings/subscription/checkout`; cuenta cuando el proveedor confirma por `POST /api/webhooks/billing` |
| De un plan a uno mayor | `POST /api/settings/subscription/change`, cuando se confirma el pago de la diferencia. Si la respuesta se perdió, lo termina el aviso de ese pago o la revisión diaria |
| De un plan a uno menor | El siguiente cobro, si se pidió con `POST /api/settings/subscription/change`. Hasta ese día siguen el plan y sus límites. Si el plan se cancela, ese cobro no llega y no cambia |
| `cancelled` a `active` antes de terminar | `DELETE /api/settings/subscription/cancel`, con la fecha y el total que se aceptaron. El cobro llega en su fecha, aunque falten menos de 5 días; a los demás Admins se les avisa por correo |
| A `cancelled` | `POST /api/settings/subscription/cancel` o `POST /api/account/close`. Con un cobro pendiente termina en ese momento, sin mover la fecha desde la que ya estaba en solo lectura. Si la pantalla anunciaba otra cosa, se rechaza y la persona decide de nuevo |
| Cualquiera, si se perdió el aviso | `POST /api/settings/subscription/refresh`, que pide la pantalla mientras espera la confirmación. Además, una tarea diaria consulta al proveedor cada plan contratado y cada página de pago que se pudo haber pagado |
| A `past_due` | `POST /api/webhooks/billing`, con la fecha en que falló el cobro. Otra falla no da más días |
| A `read_only` | Las fechas, en cada solicitud. Si llega un aviso después, también se guarda, siempre con `grace_ends_at` |

Quien contrata durante la prueba queda en `active` y paga al terminarla. En `cancelled` se sigue capturando hasta el fin de lo pagado (`current_period_ends_at`).

Lo que ofrece «Plan y pago» al Admin, si `can_pay`:

| Estado | Acciones |
| --- | --- |
| Prueba, o sin plan contratado | Elegir un plan |
| `active` | Cambiar a otro plan, quitar un cambio que empieza con el siguiente cobro, o cancelar al fin del periodo |
| `past_due` o `read_only` con `is_hired` | Pagar lo pendiente, o cancelar en ese momento |
| `cancelled` antes de terminar | Conservar el plan, después de aceptar la fecha y el monto del cobro |

Con el cierre de la cuenta pedido solo queda cancelar. El próximo cobro es del precio contratado, no del de hoy. Al volver de pagar, la pantalla dice que hay un plan solo cuando la API responde `is_hired` y `active`.

Antes de cada cobro del plan, también el primero después de la prueba, cada Admin recibe un correo con el plan, el total con IVA, la fecha y cómo cancelar:

- Los términos prometen 5 días naturales, en la zona horaria de la empresa. Se envía desde 7 días antes, así que un día sin tareas o sin correo no lo retrasa.
- Antes de enviarlo se consulta al proveedor. No sale si el plan está cancelado o terminó, ni si la empresa pidió cerrar.
- Cada Admin lo recibe una vez por cobro; otra vez solo si la fecha o el total no son los últimos que se le avisaron. La prueba de cada envío queda en la actividad.
- Si a 4 días nadie lo ha recibido a tiempo, el cobro se pospone en el proveedor, a la misma hora del quinto día contado desde hoy, y el correo dice la nueva fecha. Mientras el correo no salga, se pospone un día más cada día, hasta 15 días naturales después de la fecha original, aunque cambie el monto o el plan. El plan sigue activo, los días agregados no se cobran y los siguientes cobros siguen la nueva fecha. Queda en la actividad y se reporta al monitor.
- Al llegar a los 15 días, el cobro se hace en su fecha: queda en la actividad, sin montos, y se reporta al monitor. El cobro de otro mes empieza de cero.
- Mientras espera sin que haya salido un correo, cada Admin ve en el inicio y en «Plan y pago» la nueva fecha, el total con IVA si se conoce y un enlace para revisar su correo. El inicio lo muestra también sin conexión, con lo último que guardó el teléfono.
- Basta un Admin avisado a tiempo para que el cobro no se mueva. A los demás se les avisa aunque sea tarde.
- Si el proveedor no lo mueve, se reporta, se avisa con la fecha que tiene y se intenta cada hora. En los dos últimos minutos ya no se mueve, porque podría cobrarse dos veces.
- Si se quita la cancelación a menos de 5 días del cobro, se avisa tarde y no se pospone.
- Si se contrata a menos de 5 días del primer cobro, el correo sale en ese momento a los demás Admin. Quien contrató ya aceptó esa fecha y ese total. No cuenta como tarde.

En `read_only`, y en `cancelled` después de esa fecha, se consulta y exporta, pero no se captura. Lo capturado sin red antes del cambio sí se acepta. La gracia es de 7 días.

## Avisos

| Aviso | Tipo | Severidad | Destinatario | Condición |
| --- | --- | --- | --- | --- |
| Pase de lista pendiente | `attendance` | Crítica | Residente y gerente | Obra activa sin lista a las 10:00 en día laborable |
| Cobro por vencer | `receivables` | Crítica | Admin y contador | Menos de 3 días o vencido |
| Cobro próximo | `receivables` | Advertencia | Admin y contador | Menos de 7 días |
| Presupuesto excedido | `projects` | Crítica | Admin y gerente | Ejercido + comprometido mayor al presupuesto de la partida |
| Material bajo | `stock` | Advertencia | Gerente y residente | Existencia menor o igual al mínimo |
| Existencia negativa | `stock` | Advertencia | Gerente | Saldo menor a cero |
| Autorización pendiente | `approvals` | Advertencia | Quien puede aprobar | Gasto o pedido por aprobar |
| Mantenimiento | `equipment` | Informativa | Admin y gerente | Alcanza el intervalo |
| Falla de equipo | `equipment` | Crítica | Admin y gerente | Se reporta una falla crítica |
| Corrección solicitada | `approvals` | Advertencia | Quien capturó el gasto | Se rechaza o se pide corregir |
| Cotización respondida | `approvals` | Informativa | Quien la creó | El cliente acepta o rechaza |
| Gasto autorizado | `approvals` | Informativa | Quien lo capturó | Se aprueba un gasto pendiente |
| Entrega por revisar | `approvals` | Advertencia | Quien la capturó y quien autoriza pedidos de esa obra | Llega más de lo que faltaba, o después de cerrar el pedido |
| Avance desfasado | `projects` | Advertencia | Admin y gerente | Diferencia entre físico y financiero mayor al límite |
| Cierre de la cuenta | `account` | Advertencia al pedirlo; después, crítica | Admin | Se pide el cierre, faltan 7 días o menos para el borrado y falta 1 día o menos. Con el borrado apagado solo sale el primero, sin fecha |
| Sin dos pasos | `account` | Crítica | La persona | Un Admin le quita la verificación en dos pasos |

Cada persona activa o silencia por tipo, y elige recibirlos en el teléfono o por correo. Los de tipo `account` no se silencian y siempre llegan por correo, igual que el correo antes de cada cobro del plan, que no aparece en la campana. `dedupe_key` combina tipo, registro y periodo; por eso un aviso atendido no se repite. La hora del pase de lista y los días laborables (lunes a sábado) son valores propuestos.
