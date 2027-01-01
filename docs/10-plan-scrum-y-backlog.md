# 10. Plan Scrum y backlog

Versión del 27 de diciembre de 2026. Los PRs, pantallas, rutas y reglas de cada historia están en [13](13-prs-por-historia.md).

## Resumen

El plan entrega ContruControl en 4 releases y 15 sprints de dos semanas: 82 historias y 324 puntos. Después se agregaron [siete historias](#historias-agregadas-el-30-de-diciembre-de-2026), todavía sin puntos. El primer release útil es el cotizador, al cierre del Sprint 4.

- **Orden:** cotizar, controlar la obra, cobrar, abastecer. Sigue los dolores que declara Roberto, el usuario de prioridad alta.
- **Capacidad supuesta:** un desarrollador de tiempo completo con unos 20 puntos por sprint. Es una hipótesis: se recalibra con la velocidad real de los Sprints 1 y 2.
- **Alcance estimado:** los puntos suponen construir cada función. El proyecto inicia desde cero: no hay código previo que reutilizar.
- **Fuera del plan:** timbrado CFDI, cálculo de IMSS e ISR, predicción con IA, bot de Telegram y aplicaciones nativas.

### Decisiones de producto

Estas reglas aplican a todo el backlog. Los montos son valores iniciales que cada empresa puede cambiar en Ajustes.

| Tema | Decisión | Motivo | Historias |
| --- | --- | --- | --- |
| Utilidad | Se captura sobre el costo y siempre se muestra al lado el margen sobre venta | Es como ya cotiza el prototipo; ver ambos evita confundir 25 % con 20 % | CC-303, CC-1401 |
| Gastos del residente | Sí los registra. Ve solo los suyos, sin utilidad ni contrato | Es quien está en obra cuando ocurre el gasto | CC-601 |
| Aprobaciones | Se aplican los límites de la tabla siguiente | Lo pequeño no se detiene y lo grande no pasa sin revisión | CC-603, CC-1104 |
| Inventario | Incluye materiales y herramienta, con reglas distintas: el material se consume; la herramienta se traslada, renta o da de baja | El dashboard ya promete alertas de cemento | CC-1202, CC-1203, CC-1301 |
| Suscripción | Tres planes mensuales y 30 días de prueba sin tarjeta | El plan inicial cuesta cerca del 1 % de lo que factura el contratista más pequeño del análisis | CC-1004 |
| Nombre | ContruControl | Es el que usan los 15 módulos, el prototipo, el código y el dominio documentado | CC-201 |

**Límites de aprobación, por gasto o pedido, con IVA**

| Monto | Quién lo autoriza |
| --- | --- |
| Hasta $2,000 | Nadie; se registra directo |
| De $2,000.01 a $20,000 | Gerente del proyecto o Admin |
| Más de $20,000 | Admin |

Los límites se comparan contra lo acumulado por persona, obra y día, para que dividir un gasto no evite la revisión. Si la empresa no tiene gerente, autoriza el Admin.

**Planes, en pesos al mes más IVA**

| Plan | Precio | Usuarios | Proyectos activos |
| --- | --- | --- | --- |
| Independiente | $399 | 2 | 4 |
| Constructora | $1,199 | 10 | 15 |
| Empresa | $2,999 | 30 | Sin límite |

Todos los planes incluyen todos los módulos. Los precios son una hipótesis sin estudio de competencia: se validan con las constructoras piloto antes del Sprint 10. Antes de invertir en marca, conviene revisar la disponibilidad del nombre en el IMPI.

## Base técnica

Se usa el stack documentado. El riesgo está en offline, permisos por proyecto y un esquema de datos consistente.

| Tema | Decisión |
| --- | --- |
| Aplicación | Next.js con App Router y TypeScript, en un monolito modular |
| Acceso | Better Auth para identidad y sesiones, dentro de la app; el rol y los proyectos asignados viven en la base propia |
| Datos | Drizzle con PostgreSQL 16 y seguridad por fila |
| Estado en cliente | React Query para datos del servidor y Zustand para el wizard |
| Offline | Service worker, IndexedDB y cola de operaciones |
| Archivos | Almacenamiento de objetos privado con URL firmadas y temporales |
| PDF | Generación en servidor, con una sola plantilla base por empresa |
| Mensajería | WhatsApp mediante el menú de compartir del teléfono; sin API de pago al inicio |

### Convenciones obligatorias

- **Dinero:** enteros en centavos. Se redondea por renglón y los totales suman renglones ya redondeados.
- **Cantidades:** decimales, nunca enteros. El precio unitario y el IVA se guardan junto a cada documento.
- **Fechas:** el día de obra se guarda como `YYYY-MM-DD`; los instantes, en UTC. Se muestran en la zona de la empresa.
- **Identificadores:** UUID generado en el cliente, para poder crear registros sin red.
- **Folios:** los asigna el servidor, únicos por empresa, tipo y año. Sin red se muestra “Folio pendiente”.
- **Multiempresa:** toda tabla lleva `organization_id` y toda consulta lo filtra desde un único punto.
- **Borrado:** los registros con historia se archivan o cancelan; no se eliminan.

### Cómo funciona la sincronización

1. La acción se guarda en IndexedDB y entra a la cola con su UUID como clave de idempotencia.
2. Al recuperar la red o abrir la app, la cola se envía en orden. En iOS no hay sincronización en segundo plano, así que ocurre con la app abierta.
3. El servidor vuelve a validar sesión, permisos y reglas, y responde aceptado, rechazado o en conflicto.
4. Lo rechazado queda visible con su motivo y se puede corregir. Nunca se descarta en silencio.
5. El cliente descarga solo los cambios de sus proyectos asignados.

Funcionan sin red: gastos, fotos, pase de lista, bitácora, recepción de material y borradores de cotización. Requieren red: aprobar, enviar, firmar estimaciones, calcular prenómina y cambiar permisos.

## Correcciones a la especificación

Las especificaciones se contradicen en 20 puntos que afectan dinero, seguridad o datos. Donde este plan difiera del documento original, manda este plan.

### Dinero

| Documento | Problema | Regla correcta | Historia |
| --- | --- | --- | --- |
| 06 Cotizaciones | La pantalla muestra IVA de $84,000 y total de $615,250; el PDF, $85,000 y $616,250 | El 16 % de $531,250 es $85,000. Un solo módulo de cálculo para pantalla, PDF y enlace | CC-303 |
| 06 Cotizaciones | El PDF del cliente imprime “UTILIDAD (25%)” | El cliente nunca ve la utilidad: se reparte en los precios unitarios | CC-401 |
| 06 y 14 | El cotizador calcula 25 % sobre el costo; el simulador, sobre el precio. No son equivalentes: 25 % sobre costo es 20 % sobre precio | Nombrar ambos: “utilidad sobre costo” y “margen sobre venta”, y convertir al pasar de uno a otro | CC-303, CC-1402 |
| 02 y 03 | “Avance” se calcula como pagado entre contrato | Separar avance físico (conceptos ejecutados) y financiero (cobrado) | CC-605, CC-904 |
| 02 y 05 | La utilidad es ingresos menos gastos, así que un anticipo aparece como ganancia | Llamar “flujo” a lo cobrado menos lo gastado; la utilidad estimada compara contrato sin IVA y costos | CC-605 |
| 07 Personal | El ejemplo de Miguel da $4,650; con 10 días y 3 medios a $350 son $4,025 | Aplicar la fórmula de la sección 4.2 y usar este caso como prueba | CC-802 |
| 07 Personal | La fórmula resta adelantos, pero no hay pantalla ni tabla para registrarlos | Crear adelantos con saldo por trabajador | CC-801 |
| 05 Finanzas | Permite recibir un monto distinto al esperado, sin estado de pago parcial | Cada cuenta admite varios pagos y conserva su saldo | CC-1001 |

### Seguridad y permisos

| Documento | Problema | Regla correcta | Historia |
| --- | --- | --- | --- |
| 01 Autenticación | `getAuthContext` no valida que exista una empresa activa y la API de ejemplo no revisa rol ni proyecto | Sin empresa activa se rechaza; toda ruta declara acción y alcance | CC-103 |
| 01 Autenticación | Promete revocación instantánea, pero un token ya emitido sigue vigente por un lapso breve | El servidor consulta el estado de la membresía en cada petición; el dispositivo borra sus datos al reconectarse | CC-105 |
| 01 Autenticación | Ofrece PIN al residente sin definir cómo funciona | Fuera del plan. Sesión persistente en su lugar | CC-101 |
| 06 Cotizaciones | El enlace público usa el `id` interno | Usar un token aleatorio, revocable y con vencimiento | CC-402 |
| 01 a 15 | Los permisos de cada módulo no coinciden con el resumen ejecutivo ni entre sí | Usar la matriz unificada de este documento | CC-103 |

### Datos y flujo

| Documento | Problema | Regla correcta | Historia |
| --- | --- | --- | --- |
| 12 Estimaciones | El folio es único en toda la plataforma: dos empresas no podrían tener EST-2026-001 | Único por empresa | CC-003 |
| 12 Estimaciones | El anticipo exige una estimación, aunque se cobra antes de la primera | El anticipo pertenece al proyecto | CC-901 |
| 12 y 13 | Cantidades y coordenadas GPS como enteros pierden decimales | Usar tipos decimales | CC-003 |
| 14 Simulador | Sus tablas no tienen empresa y guardan dinero con decimales flotantes | Aplicar las convenciones de este plan | CC-1401 |
| 03 Proyectos | La fecha de inicio debe ser hoy o posterior, lo que impide dar de alta obras en curso | Permitir fechas pasadas | CC-503 |
| 04 Clientes | Eliminar deja proyectos sin cliente, pero el campo es obligatorio | Archivar; nunca eliminar si hay historia | CC-202 |
| 13 Bitácoras | Se presenta como evidencia legal, pero se puede editar y eliminar | Se cierra y luego solo admite notas aclaratorias | CC-704 |

Hay dos vacíos más. Ningún documento de módulo describe el modo offline, que es la promesa central. Telegram aparece como canal principal en el resumen ejecutivo, pero todas las pantallas usan WhatsApp; este plan sigue las pantallas.

## Forma de trabajo

Cada sprint dura dos semanas y termina con software desplegado en pruebas y demostrado en un teléfono real.

| Rol | Responsabilidad |
| --- | --- |
| Product Owner | Prioriza, resuelve dudas en un día hábil y acepta historias |
| Desarrollador | Estima, construye, prueba y despliega |
| Constructora piloto | Usa cada release en una obra real y da retroalimentación |

| Ceremonia | Momento | Duración máxima |
| --- | --- | --- |
| Planeación | Día 1 | 2 h |
| Avance diario por escrito | Diario | 10 min |
| Refinamiento del siguiente sprint | Día 6 | 1 h |
| Revisión con demo | Día 10 | 1 h |
| Retrospectiva | Día 10 | 30 min |

**Lista para empezar:** tiene criterios de aceptación, pantalla de referencia, permisos definidos y ninguna decisión pendiente. Si vale 8 puntos, se intenta dividir.

**Terminada:**

- Cumple sus criterios en Android con Chrome e iPhone con Safari.
- Tiene pruebas automáticas de cálculos, permisos y aislamiento entre empresas.
- Cubre los estados de carga, vacío, error y sin conexión cuando aplican.
- Los botones miden al menos 48 px y los textos están en español.
- Pasó integración continua, está en el ambiente de pruebas y el Product Owner la aceptó.

## Releases y sprints

Con 20 puntos por sprint, 324 puntos equivalen a unos 17 sprints: 34 semanas, sin vacaciones ni imprevistos. Los sprints que superan 20 puntos se extienden o se reparten entre más agentes; manda el orden de dependencias, no la fecha.

```mermaid
flowchart TD
  R1["R1 Cotiza · Sprints 0 a 4"] --> G1{"Cotización típica en 2 minutos"}
  G1 --> R2["R2 Controla la obra · Sprints 5 a 8"]
  R2 --> G2{"Un día sin red, sin pérdidas ni duplicados"}
  G2 --> R3["R3 Cobra y compra · Sprints 9 a 12"]
  R3 --> G3{"Saldos coinciden con el contador"}
  G3 --> R4["R4 Opera completo · Sprints 13 y 14"]
  R4 --> G4{"Sin fallas críticas: lanzamiento"}
```

| Release | Contenido | Criterio de salida |
| --- | --- | --- |
| R1 Cotiza | Base técnica, acceso, clientes, catálogo, cotizador, PDF y enlace | Cotización típica en 2 minutos, con el catálogo cargado |
| R2 Controla la obra | Offline, proyectos, gastos, asistencia, bitácora, prenómina y dashboard | Un día de obra sin red, sin pérdidas ni duplicados |
| R3 Cobra y compra | Estimaciones, cobranza, suscripción, proveedores, pedidos e inventario | Los saldos por cobrar y pagar coinciden con el contador |
| R4 Opera completo | Herramienta, maquinaria, simulador, seguridad y rendimiento | Sin fallas críticas abiertas: lanzamiento general |

| Sprint | Objetivo | Puntos |
| --- | --- | --- |
| 0 | Tener una base sólida y poder desplegar con seguridad | 20 |
| 1 | Cada quien entra a su empresa y ve solo lo suyo | 30 |
| 2 | Clientes y catálogo listos para cotizar | 19 |
| 3 | Armar una cotización con cálculo correcto | 19 |
| 4 | Enviarla, aceptarla y convertirla en proyecto | 27 |
| 5 | Proyectos y motor offline | 19 |
| 6 | Registrar gastos con foto, sin red | 19 |
| 7 | Pase de lista y bitácora, sin red | 22 |
| 8 | Prenómina y dashboard; prueba en obra | 22 |
| 9 | Estimar y firmar avances | 19 |
| 10 | Cobrar, avisar y vender suscripciones | 24 |
| 11 | Comprar con control | 14 |
| 12 | Recibir material y conocer existencias | 26 |
| 13 | Controlar herramienta y maquinaria | 23 |
| 14 | Simular y preparar el lanzamiento | 21 |

## Backlog: R1 Cotiza

Los puntos usan la escala 1, 2, 3, 5, 8. La columna Ref. indica el documento de módulo, donde están los bocetos y los Screen ID del prototipo.

### Sprint 0: base técnica

| ID | Historia | Pts | Ref. | Criterios de aceptación |
| --- | --- | --- | --- | --- |
| CC-001 | Como desarrollador quiero un repositorio listo para construir | 5 | Nueva | Existen las capas de la guía 02 y el lint impide cruzarlas. Funcionan los comandos de la guía 12. Los tokens de `design.md` están en el código. Una pantalla de ejemplo pasa por todas las capas con su prueba |
| CC-002 | Como desarrollador quiero desplegar sin pasos manuales | 5 | Nueva | Hay ambientes local, pruebas y producción. Cada cambio corre tipos, lint y pruebas. Se restauró un respaldo con éxito |
| CC-003 | Como desarrollador quiero un esquema de datos único y migrable | 5 | 03 a 15 | Las tablas coinciden con la guía 03. Las migraciones corren desde cero y sobre la versión anterior. Una prueba falla si una tabla con empresa no tiene RLS |
| CC-004 | Como desarrollador quiero utilerías de dinero, fechas y folios | 3 | Nueva | $531,250 produce IVA de $85,000. Dos altas simultáneas no repiten folio. Dos empresas pueden tener el mismo folio |
| CC-005 | Como desarrollador quiero enterarme de los errores | 2 | Nueva | Un error llega al monitor con usuario, empresa y versión, sin datos personales ni montos |

### Sprint 1: acceso y empresa

| ID | Historia | Pts | Ref. | Criterios de aceptación |
| --- | --- | --- | --- | --- |
| CC-101 | Como usuario quiero registrarme, entrar y recuperar mi contraseña | 3 | 01 | Funciona con correo y Google. La recuperación usa código. Las pantallas están en español |
| CC-102 | Como dueño quiero crear mi empresa o elegir entre varias | 3 | 01 | Quien crea la empresa es Admin. Cambiar de empresa limpia los datos anteriores de la pantalla |
| CC-103 | Como dueño quiero que cada rol vea solo lo que le toca | 5 | 01 | La API aplica la matriz unificada. Sin empresa activa responde error. Pruebas automáticas cubren los 4 roles y el cruce entre empresas |
| CC-104 | Como Admin quiero invitar personas con un rol | 3 | 15 | La invitación se puede reenviar y cancelar. Si el correo ya tiene cuenta, se une sin duplicarse |
| CC-105 | Como Admin quiero revocar un acceso | 3 | 01 | La siguiente petición del usuario se rechaza. Se transfieren sus proyectos. No se puede revocar al último Admin |
| CC-106 | Como dueño quiero configurar logo, RFC y formato de documentos | 3 | 15 | El RFC se valida. Hay vista previa del encabezado, color y pie. Solo Admin edita |
| CC-107 | Como usuario quiero mantener mi perfil, mi firma y la seguridad de mi cuenta | 5 | 15 | Nombre, teléfono y foto persisten en otra sesión. La firma guardada se puede reemplazar y borrar. Cambiar la contraseña cierra las demás sesiones. Una sesión cerrada a distancia se rechaza en su siguiente petición. La verificación en dos pasos es opcional |
| CC-108 | Como desarrollador quiero archivos privados y tareas en segundo plano confiables | 5 | Nueva | Un archivo se abre solo con un enlace de 5 minutos y permiso sobre su registro. Se rechaza un archivo cuyo tipo real, tamaño o hash no coincide. La tarea se guarda en la misma transacción que su dato, se reintenta 5 veces y repetirla no duplica efectos |

### Sprint 2: clientes y catálogo

| ID | Historia | Pts | Ref. | Criterios de aceptación |
| --- | --- | --- | --- | --- |
| CC-201 | Como usuario quiero una navegación usable con una mano | 5 | 02 | Hay barra inferior, botón central y menú según rol. Los estados de carga, vacío y error son componentes compartidos. La app se instala en Android y iPhone |
| CC-202 | Como gerente quiero registrar, editar y archivar clientes | 3 | 04 | Con proyectos activos no se archiva y se explica por qué. El historial conserva el nombre |
| CC-203 | Como gerente quiero encontrar un cliente y contactarlo | 3 | 04 | Busca por nombre, contacto, teléfono y correo. Llama, abre WhatsApp o correo en un toque |
| CC-204 | Como dueño quiero mi catálogo de conceptos con costos | 5 | 06 | Se edita nombre, unidad, costo y categoría. Se importa desde Excel con reporte de errores por fila. Cambiar un costo no altera cotizaciones existentes |
| CC-205 | Como dueño quiero plantillas por tipo de obra | 3 | 06 | Incluye las 4 plantillas del documento. Cada concepto puede depender de m² o niveles. El dueño valida los precios iniciales |

### Sprint 3: cotizador

| ID | Historia | Pts | Ref. | Criterios de aceptación |
| --- | --- | --- | --- | --- |
| CC-301 | Como contratista quiero capturar cliente y datos básicos | 3 | 06 | Se crea un cliente sin salir del wizard. Desde el cliente, llega preseleccionado. El indicador marca el paso correcto |
| CC-302 | Como contratista quiero partir de una plantilla y ajustar | 5 | 06 | Al cambiar m² se recalcula al instante. Una cantidad editada a mano no se sobrescribe. Se agregan conceptos del catálogo o manuales |
| CC-303 | Como contratista quiero definir mi utilidad y ver el total | 5 | 06 | Con $425,000 y 25 % sobre costo: utilidad $106,250, IVA $85,000, total $616,250. Muestra también el margen sobre venta, 20 %. El servidor recalcula |
| CC-304 | Como contratista quiero guardar borradores y duplicar | 3 | 06 | El borrador sobrevive al cierre de la app y a la falta de red. La lista filtra por estado |
| CC-305 | Como dueño quiero saber quién hizo qué | 3 | 02 | Crear, editar, enviar y cancelar quedan registrados con autor y fecha. El registro no se puede modificar |

### Sprint 4: envío y conversión

| ID | Historia | Pts | Ref. | Criterios de aceptación |
| --- | --- | --- | --- | --- |
| CC-401 | Como contratista quiero un PDF profesional | 5 | 06 | Lleva logo, RFC, conceptos, IVA y condiciones. No muestra costo ni utilidad. La suma de renglones coincide con el subtotal |
| CC-402 | Como cliente quiero ver la cotización sin cuenta | 5 | 06 | El enlace usa token aleatorio, vence y se puede revocar. La respuesta de la API no incluye costos. Los buscadores no lo indexan |
| CC-403 | Como contratista quiero enviarla por WhatsApp o correo | 3 | 06 | El menú de compartir adjunta el PDF donde el teléfono lo permite; si no, envía el enlace. “Enviada” se marca al confirmar el usuario. Editar un borrador compartido revoca su enlace |
| CC-404 | Como contratista quiero convertir una aceptada en proyecto | 5 | 06 | El cliente acepta o rechaza desde el enlace, o se marca a mano. Crea proyecto y presupuesto una sola vez. La cotización queda congelada |
| CC-405 | Como PO quiero medir el tiempo de cotización | 2 | 06 | Registra duración y toques por paso, sin datos del cliente |
| CC-406 | Como contratista quiero dar seguimiento a mis cotizaciones enviadas | 5 | 06 | Cancelar pide motivo y revoca el enlace, también en un borrador sin folio. Una nueva versión crea un borrador y deja intacta la enviada. Recordar abre WhatsApp con un mensaje editable y no cambia el estado. Una tarea diaria vence las cotizaciones según la zona de la empresa; una vencida solo se acepta a mano |
| CC-407 | Como usuario nuevo quiero una bienvenida y ayuda dentro de la app | 2 | Nueva | La bienvenida aparece solo la primera vez y se puede saltar. La ayuda explica cómo cotizar, trabajar sin conexión, los roles y los límites, y abre sin red |

## Backlog: R2 Controla la obra

### Sprint 5: proyectos y motor offline

| ID | Historia | Pts | Ref. | Criterios de aceptación |
| --- | --- | --- | --- | --- |
| CC-501 | Como residente quiero seguir trabajando sin señal | 8 | Nueva | La app abre en modo avión. Reenviar una operación 5 veces crea un solo registro. Cerrar la app no pierde la cola. Un acceso revocado no sincroniza |
| CC-502 | Como residente quiero saber qué falta por subir | 3 | Nueva | Muestra pendientes, última sincronización y rechazos con su motivo. Advierte antes de cerrar sesión con pendientes |
| CC-503 | Como gerente quiero crear y consultar proyectos | 5 | 03 | Acepta obras ya iniciadas. El valor de contrato se guarda sin IVA. Gerente y residente ven solo sus proyectos asignados. Cambiar estado exige motivo |
| CC-504 | Como gerente quiero administrar el presupuesto por partidas | 3 | 03 | Se agrega, edita e importa desde Excel. Modificar una obra activa deja registro. El residente no ve costos ni utilidad |

### Sprint 6: gastos y flujo

| ID | Historia | Pts | Ref. | Criterios de aceptación |
| --- | --- | --- | --- | --- |
| CC-601 | Como residente quiero registrar un gasto en obra | 5 | 05 | Funciona sin red. Pide monto total, si hay factura, categoría, proyecto y método. El residente ve solo los suyos. Guarda subtotal, IVA y total si hay factura |
| CC-602 | Como residente quiero adjuntar fotos sin gastar mis datos | 5 | 05 | Se comprimen en el teléfono. La subida se reanuda. El registro se sincroniza aunque la foto siga pendiente. Los archivos son privados |
| CC-603 | Como gerente quiero aprobar o rechazar gastos | 3 | 05 | Aplica los límites de aprobación, incluido el acumulado del día. Con los valores iniciales: $2,000 pasa directo, $2,001 va al gerente y $20,001 al Admin. Rechazar pide motivo. Nadie aprueba su propio gasto, salvo el Admin |
| CC-604 | Como contador quiero registrar ingresos y ver movimientos | 3 | 05 | Filtra por fecha, proyecto, tipo y categoría. Un movimiento se cancela con motivo, no se elimina |
| CC-605 | Como dueño quiero ver cuánto gano en cada obra | 3 | 03, 05 | Separa flujo, costo ejercido y utilidad estimada. Un anticipo no aumenta la utilidad. Los gastos sin aprobar aparecen aparte |

### Sprint 7: personal y bitácora

| ID | Historia | Pts | Ref. | Criterios de aceptación |
| --- | --- | --- | --- | --- |
| CC-701 | Como gerente quiero registrar trabajadores y asignarlos | 3 | 07 | Guarda categoría, sueldo diario y hora extra. Cambiar el sueldo no altera asistencias pasadas. El trabajador no requiere cuenta |
| CC-702 | Como residente quiero pasar lista rápido | 5 | 07 | Funciona sin red. “Todos completos” se aplica en un toque. La suma del trabajador no supera un día entre todas las obras. Dos capturas del mismo día avisan del conflicto |
| CC-703 | Como residente quiero llenar la bitácora del día | 5 | 13 | Funciona sin red. Toma los trabajadores del pase de lista. Admite actividades, materiales, incidentes, decisiones y hasta 20 fotos |
| CC-704 | Como dueño quiero que la bitácora sirva como evidencia | 3 | 13 | Al cerrarla queda bloqueada con autor y hora del servidor. Las correcciones son notas aclaratorias. Nadie puede eliminarla |
| CC-705 | Como gerente quiero consultar y exportar bitácoras | 3 | 13 | Filtra por obra y fecha. El PDF incluye fotos, notas y folio |
| CC-706 | Como gerente quiero ver todas las fotos de una obra | 3 | 13 | Se filtran por partida y fecha. El detalle muestra fecha, autor, lugar y enlace a su bitácora. Se pueden subir fotos desde la galería. Nadie ve fotos de una obra ajena |

### Sprint 8: prenómina y dashboard

| ID | Historia | Pts | Ref. | Criterios de aceptación |
| --- | --- | --- | --- | --- |
| CC-801 | Como dueño quiero registrar adelantos | 3 | 07 | El trabajador tiene saldo. El descuento puede ser parcial. El adelanto genera su salida de dinero una sola vez |
| CC-802 | Como contador quiero calcular la prenómina | 5 | 07 | José: 12 días, 1 medio y 6 horas extra da $5,300. Miguel: 10 días y 3 medios a $350 da $4,025. Un día no se paga dos veces. Se reparte por obra y partida. No cierra si faltan listas |
| CC-803 | Como contador quiero un recibo firmado | 3 | 07 | Muestra asistencias, adelantos y total. Firmado ya no se edita. Aclara que es un comprobante interno, no un CFDI |
| CC-804 | Como dueño quiero ver mi negocio en 10 segundos | 5 | 02 | Muestra flujo, obras, personal y actividad según rol. Los totales coinciden con los movimientos. Sin red indica la fecha del último dato |
| CC-805 | Como PO quiero probar un día completo en obra | 3 | Nueva | Un residente captura gastos, lista y bitácora en modo avión. Al reconectar, cero pérdidas y cero duplicados. Se prueba en Android y iPhone |
| CC-806 | Como usuario quiero buscar en todo desde un solo lugar | 3 | 02 | Busca por texto o folio en clientes, obras, cotizaciones y proveedores. Devuelve solo lo que el rol puede ver. Sin resultados, lo dice y sugiere qué hacer |

La regla de la hora extra cambió: se paga al menos al doble y después al triple. Se construye en CC-807, según la [decisión 0004](decisiones/0004-reglas-del-product-owner.md).

## Backlog: R3 Cobra y compra

### Sprint 9: estimaciones

| ID | Historia | Pts | Ref. | Criterios de aceptación |
| --- | --- | --- | --- | --- |
| CC-901 | Como residente quiero generar una estimación del avance | 8 | 12 | Parte del presupuesto y muestra lo ya estimado. No permite superar lo contratado. $37,000 con 30 % de amortización e IVA da $30,044. No amortiza más que el anticipo pendiente |
| CC-902 | Como gerente quiero el PDF y las firmas de ambas partes | 5 | 12 | Se firma en pantalla con nombre y hora. Editar tras una firma obliga a firmar de nuevo. El PDF firmado no cambia |
| CC-903 | Como gerente quiero seguir el estado de cada estimación | 3 | 12 | Solo permite los cambios de estado válidos. Cancelar libera el avance y la amortización. Rechazar pide motivo |
| CC-904 | Como dueño quiero comparar avance físico y financiero | 3 | 03 | El físico sale de conceptos ejecutados; el financiero, de lo cobrado. Avisa cuando la diferencia supera el límite configurado |

### Sprint 10: cobranza, avisos y suscripción

| ID | Historia | Pts | Ref. | Criterios de aceptación |
| --- | --- | --- | --- | --- |
| CC-1001 | Como contador quiero controlar lo que me deben | 5 | 04, 05 | Una estimación aprobada o un anticipo crea la cuenta. Admite pagos parciales. Cada pago genera un solo ingreso. Separa vencidas y próximas |
| CC-1002 | Como dueño quiero avisos antes de que haya un problema | 5 | 02, 15 | Avisa por cobros, presupuesto excedido y lista pendiente. Se elige tipo y canal. No repite un aviso ya atendido |
| CC-1003 | Como dueño quiero reportes PDF para mí y mis clientes | 3 | 05 | Hay reporte mensual, por proyecto y por cliente. La versión para cliente no muestra costos ni utilidad |
| CC-1004 | Como dueño quiero contratar y cambiar mi plan | 5 | 15 | Ofrece los tres planes y 30 días de prueba. Superar un límite impide agregar, pero no bloquea lo existente. El cobro usa un proveedor externo; no se guardan tarjetas. Un pago fallido da un periodo de gracia. Al vencer, los datos quedan en solo lectura |
| CC-1005 | Como Admin quiero exportar mis listas | 3 | 05 | Clientes, cuentas, reportes y prenómina se exportan a Excel, CSV o PDF, completos o filtrados. Respeta los permisos de la lista. Una celda que inicia con =, +, - o @ se escribe como texto |
| CC-1006 | Como contratista quiero ver todo lo de un cliente en un lugar | 3 | 04 | Muestra contratado y cobrado sin IVA, por cobrar hoy, obras, cotizaciones y pagos. Los montos coinciden con sus cuentas. La lista de clientes muestra obras activas y saldo, y se puede ordenar y filtrar por saldo |

### Sprint 11: proveedores y pedidos

| ID | Historia | Pts | Ref. | Criterios de aceptación |
| --- | --- | --- | --- | --- |
| CC-1101 | Como gerente quiero un directorio de proveedores | 3 | 08 | Busca por nombre y categoría. Contacta en un toque. El residente crea, pero no edita |
| CC-1102 | Como gerente quiero productos con historial de precios | 3 | 08 | Cada cambio guarda fecha y autor. Muestra la variación. Compara el mismo producto entre proveedores |
| CC-1103 | Como residente quiero pedir material | 5 | 09 | Toma precios del catálogo y los congela en el pedido. Se guarda borrador sin red. Se comparte por WhatsApp |
| CC-1104 | Como dueño quiero autorizar pedidos grandes | 3 | 09 | Agrega el estado “Por aprobar”. Usa los mismos límites que los gastos. No se envía ni recibe sin aprobación. Editar uno aprobado reinicia la aprobación |

### Sprint 12: recepción e inventario

| ID | Historia | Pts | Ref. | Criterios de aceptación |
| --- | --- | --- | --- | --- |
| CC-1201 | Como residente quiero recibir material aunque llegue incompleto | 5 | 09 | Funciona sin red. Separa cantidad correcta, faltante y dañada. Solo la correcta cuenta como recibida. Dos recepciones simultáneas no exceden lo pedido sin aviso |
| CC-1105 | Como contador quiero controlar lo que debo | 5 | 05 | La recepción genera el saldo por pagar. Admite pagos parciales y fecha de vencimiento. Pagar un pedido no duplica el gasto |
| CC-1202 | Como gerente quiero existencias por bodega y obra | 8 | 11 | La existencia se calcula de los movimientos. Recibir, consumir, trasladar y ajustar dejan registro. Un saldo negativo genera alerta |
| CC-1203 | Como residente quiero saber qué material se acaba | 3 | 02, 11 | El mínimo se define por material y ubicación. Desde la alerta se crea el pedido |
| CC-1204 | Como gerente quiero comparar gasto contra presupuesto | 3 | 03, 05 | Muestra presupuestado, comprometido, ejercido y disponible por partida. Lo comprometido no se suma dos veces al recibirse |
| CC-1205 | Como Product Owner quiero conciliar un mes real con un contador | 2 | Nueva | Los saldos por cobrar y pagar de un mes real coinciden al centavo con el contador. Toda diferencia queda como issue |

## Backlog: R4 Opera completo

### Sprint 13: herramienta y maquinaria

| ID | Historia | Pts | Ref. | Criterios de aceptación |
| --- | --- | --- | --- | --- |
| CC-1301 | Como gerente quiero trasladar, rentar y dar de baja herramienta | 5 | 11 | Un activo no puede estar en dos lugares. La renta crea su cuenta por cobrar. La baja exige motivo y conserva historial |
| CC-1302 | Como dueño quiero conocer el costo por hora de cada equipo | 5 | 10 | Suma costo fijo, combustible y operador. $250 + $62.50 + $175 da $487.50. Cero horas de uso no produce error |
| CC-1303 | Como residente quiero reportar una falla | 5 | 10 | Funciona sin red y admite foto. Una falla leve no detiene el equipo; una crítica sí. El mantenimiento avisa según horas o kilómetros |
| CC-1304 | Como residente quiero registrar uso y combustible | 3 | 10 | El contador no retrocede. El combustible genera un gasto de la obra una sola vez. El uso de un equipo propio carga solo su costo base: 8 h × $250 da $2,000. Solo un Admin registra sin obra el uso de un equipo asignado, y anula el último uso con motivo |
| CC-1305 | Como gerente quiero asignar equipos, darles mantenimiento y ver su historial | 5 | 10 | Un equipo no puede estar en dos obras a la vez. Solo se permiten las transiciones de la guía 08, con motivo. Registrar un servicio guarda costo y contador y reinicia el intervalo. La ficha reúne uso, combustible, fallas, servicios y asignaciones |

### Sprint 14: simulador y lanzamiento

| ID | Historia | Pts | Ref. | Criterios de aceptación |
| --- | --- | --- | --- | --- |
| CC-1401 | Como contratista quiero probar un precio sin cotizar | 5 | 14 | Costo de $4,240 y precio de $5,000 da margen de 15.2 %. Para 25 % sugiere $5,653. Es privado de la empresa |
| CC-1402 | Como contratista quiero comparar y convertir en cotización | 3 | 14 | Compara 2 o más escenarios y exporta. Al convertir, el precio final no cambia aunque cambie la forma de expresar la utilidad |
| CC-1403 | Como dueño quiero que mi información esté protegida | 5 | 01 | Se revisan accesos entre empresas, archivos, enlaces y sesiones. No quedan hallazgos críticos ni altos. Se ensaya la restauración |
| CC-1404 | Como residente quiero que sea rápida y legible al sol | 3 | Nueva | Se usa bien en un Android económico y con red lenta. El contraste cumple WCAG AA. Las acciones principales funcionan con guantes |
| CC-1405 | Como dueño quiero llevarme mis datos o cerrar mi cuenta | 3 | Nueva | Exporta datos y archivos. El cierre se confirma y tiene plazo de recuperación. Hay aviso de privacidad vigente |
| CC-1406 | Como Product Owner quiero validar el producto con uso diario | 2 | Nueva | Una constructora lo usa a diario durante dos semanas sin fallas críticas abiertas. Se cumple la lista de seguridad de la guía 07 |

### Historias agregadas el 30 de diciembre de 2026

Salen de la [decisión 0004](decisiones/0004-reglas-del-product-owner.md). Las primeras cuatro van antes de la prueba de uso diario (CC-1406); CC-1008, antes de cobrar al primer cliente. CC-1206 la decidió el Product Owner el 31 de diciembre de 2026.

| ID | Historia | Criterios de aceptación |
| --- | --- | --- |
| CC-807 | Pagar la prenómina conforme a la ley | Los cinco casos de la decisión 0004 dan su total exacto. José pasa a $5,600 |
| CC-905 | Cobrar cada obra con su tipo de IVA | Cada obra es de 16 % o exenta. Una estimación de $37,000 con anticipo de $11,100 da $30,044 |
| CC-606 | Cargar a la obra el IVA que no se recupera | Sin factura, en obra exenta o con un pago no permitido, la obra recibe el total |
| CC-1007 | Registrar la retención de ISR con un cobro | Una factura de $11,600 con retención de 1.25 % queda pagada con $11,475 |
| CC-1106 | Que nadie baje un precio para evitar la autorización | Solo un gerente o un Admin baja un precio. Quien corrige un pedido por encima del límite no lo autoriza |
| CC-1008 | Facturar cada cobro de la suscripción | Cada cobro genera su CFDI en las siguientes 24 horas. Falta elegir el proveedor autorizado |
| CC-1206 | Anular una entrega con motivo | Un Admin o un gerente anula cualquier entrega sin pagos ni material de más ya decidido. Sigue en el historial, y el pedido, el inventario, lo que se debe y el costo quedan correctos |

### Después del lanzamiento

Sin estimar y en este orden sugerido: lectura de tickets con IA, importación de XML de facturas, comparación inteligente de proveedores, timbrado CFDI mediante un PAC, bot de Telegram y predicción de costos.

## Matriz de permisos unificada

Esta matriz reemplaza a las de los documentos. “Asignados” limita a los proyectos donde la persona participa. El trabajador de obra no tiene cuenta.

| Módulo | Admin | Gerente | Residente | Contador |
| --- | --- | --- | --- | --- |
| Dashboard | Completo | Asignados | Asignados, sin dinero | Finanzas |
| Clientes | Completo | Crear y editar | Sin acceso | Ver |
| Catálogo de conceptos | Completo | Crear y editar | Sin acceso | Ver |
| Cotizaciones | Completo | Crear; editar propias | Sin acceso | Ver |
| Proyectos | Completo | Crear; editar asignados | Ver asignados | Ver |
| Presupuesto | Completo | Editar asignados | Ver sin costos | Ver |
| Gastos | Completo | Crear; aprobar hasta su límite | Crear; ver propios | Crear y editar |
| Ingresos y cobranza | Completo | Registrar en asignados | Sin acceso | Completo |
| Personal | Completo | Crear y editar | Ver asignados, sin sueldo | Ver |
| Pase de lista | Completo | Asignados | Asignados | Ver |
| Prenómina y adelantos | Completo | Ver asignados | Sin acceso | Completo |
| Bitácoras | Crear y cerrar | Crear y cerrar asignadas | Crear y cerrar asignadas | Sin acceso |
| Estimaciones | Completo | Completo en asignados | Crear; editar borradores | Ver y cobrar |
| Proveedores | Completo | Crear y editar | Crear y ver | Ver |
| Pedidos | Completo | Crear y aprobar hasta su límite | Crear y recibir | Ver y pagar |
| Inventario | Completo | Completo en asignados | Mover y consumir | Ver |
| Equipos | Completo | Crear y editar | Usar y reportar fallas | Ver costos |
| Simulador | Completo | Completo | Sin acceso | Sin acceso |
| Usuarios, empresa y plan | Completo | Ver | Solo perfil propio | Solo perfil propio |

La matriz cambia cuatro permisos frente a los documentos:

- El residente registra gastos, porque la captura en campo es la promesa central.
- El residente no usa el simulador, porque expone costos y márgenes.
- El contador ve proyectos e inventario, para conciliar.
- Nadie elimina bitácoras.

## Pruebas, riesgos y métricas

El esfuerzo de prueba se concentra en lo que cuesta dinero o confianza: cálculos, permisos y sincronización.

| Nivel | Qué cubre |
| --- | --- |
| Unitarias | Cotización, amortización, prenómina, costo por hora y margen, con los ejemplos numéricos del backlog |
| Integración | Cada ruta con los 4 roles, y una empresa intentando leer datos de otra |
| De extremo a extremo | Cotizar y convertir; gasto sin red; lista a prenómina; estimación a cobro; pedido a recepción |
| En campo | Teléfono real, modo avión, sol y guantes, antes de cerrar cada release |

| Riesgo | Señal temprana | Respuesta |
| --- | --- | --- |
| La velocidad real difiere de los 20 puntos supuestos | El Sprint 1 termina con historias abiertas | Recalibrar con los Sprints 1 y 2 y mover alcance, no fechas |
| La sincronización resulta más compleja | CC-501 no termina en el Sprint 5 | Dejar primero gastos y lista; bitácora después |
| iPhone borra los datos de la app web | Hay pendientes de más de un día | Pedir almacenamiento persistente y avisar que se abra la app con red |
| Los precios del catálogo no son confiables | El piloto edita la mayoría de los conceptos | Cargar el catálogo real del piloto antes del Sprint 3 |
| Una sola persona concentra el conocimiento | No hay documentación al cerrar un sprint | Guía de instalación y decisiones técnicas en el repositorio |
| El alcance crece a medio sprint | Entran historias sin salir otras | Todo cambio pasa por el backlog y desplaza puntos equivalentes |

| Métrica | Meta | Desde |
| --- | --- | --- |
| Tiempo de cotización con plantilla | 2 minutos o menos | R1 |
| Toques por cotización | 15 o menos | R1 |
| Registros perdidos o duplicados al sincronizar | 0 | R2 |
| Accesos indebidos entre empresas | 0 | R1 |
| Historias terminadas frente a comprometidas | 80 % o más | Sprint 3 |

## Primeros pasos

El Sprint 0 empieza cuando el desarrollador tenga estos accesos:

- [ ] Repositorio `contrucontrol` nuevo
- [ ] Los 15 documentos de módulo y el análisis de mercado
- [ ] Maquetado (`docs/maquetado`) y sistema de diseño (`design.md`)
- [ ] Envío de correos, hospedaje, base de datos y dominio
- [ ] Catálogo de precios real de la constructora piloto
- [ ] Un Android económico y un iPhone para pruebas

Primera semana:

1. Crear el repositorio con las capas de la guía 02 y documentar cómo levantarlo.
2. Ejecutar el esquema de la guía 03 como primera migración, en PostgreSQL 16.
3. Pasar a código las fórmulas de la guía 04 con todos sus casos de prueba.
4. Probar que una empresa no puede leer datos de otra, antes de construir pantallas.
5. Confirmar con el Product Owner el alcance de R1.
