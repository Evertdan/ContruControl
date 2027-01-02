# 07. Permisos y seguridad

El servidor decide siempre. Ocultar un botón es comodidad, no seguridad.

## Matriz unificada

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
| Pedidos | Completo | Crear, recibir y aprobar hasta su límite | Crear y recibir | Ver y pagar |
| Inventario | Completo | Completo en asignados | Mover y consumir | Ver |
| Equipos | Completo | Crear y editar; usar y reportar fallas en asignados | Usar y reportar fallas | Ver costos |
| Simulador | Completo | Completo | Sin acceso | Sin acceso |
| Usuarios, empresa y plan | Completo | Ver | Solo perfil propio | Solo perfil propio |

La matriz cambia cuatro permisos frente a los documentos:

- El residente registra gastos, porque la captura en campo es la promesa central.
- El residente no usa el simulador, porque expone costos y márgenes.
- El contador ve proyectos e inventario, para conciliar.
- Nadie elimina bitácoras.

## Precisiones

- **Precio y costo del presupuesto.** El residente no ve costo, precio, contrato ni utilidad. En una estimación captura cantidades; el gerente revisa importes.
- **Editar una estimación.** El residente edita las que creó, mientras estén en borrador. Enviar y firmar corresponde a Gerente o Admin.
- **Pedidos.** El residente ve el precio del catálogo del proveedor, porque lo necesita para pedir.
- **Precios del catálogo.** El residente registra el primer precio de un producto, lo confirma o lo sube. Solo un gerente o un Admin lo baja, para que nadie evite así la autorización de un pedido.
- **Cotizaciones del gerente.** Ve todas las de la empresa y edita solo las propias.
- **Mano de obra y uso de equipo.** Se pueden ligar a una partida; el residente elige la partida por nombre, sin ver su importe.
- **Pedir corrección de un gasto aprobado.** Admin, o el gerente si el importe está dentro de su límite.
- **Límite del día en gastos.** Cuenta una vez cada gasto de la misma persona y obra, por autorizar o autorizado, que tenga la misma fecha o que el servidor haya guardado el mismo día de la empresa. Repartir las fechas no evita la autorización.
- **Proyecto nuevo.** Quien lo crea queda asignado.
- **Material de más.** Lo decide un gerente de la obra o un Admin. Si el nuevo total del pedido pasa del límite del gerente, solo un Admin confirma que sí llegó. También si el gerente hizo el pedido y ese total necesita autorización.
- **Anular una entrega.** Un gerente de la obra o un Admin, siempre con motivo. En un pedido para bodega, cualquier gerente. Queda en la actividad.
- **Uso de equipo sin obra.** En un equipo asignado a una obra, solo un Admin registra un uso «Sin obra», porque nadie paga esas horas.
- **Fotos de un equipo.** Las agrega y las quita quien puede editarlo; las ve quien ve el equipo. Una foto que se quita deja de verse en el equipo, pero su archivo se conserva con la empresa: sale en su copia de datos y se borra con ella.
- **Anular un uso de equipo.** Solo un Admin, siempre con motivo, y solo el último. Queda en la actividad.
- **Aprobar.** Nadie aprueba lo propio, excepto el Admin. Un gerente corrige y autoriza el pedido de un residente, pero si lo aumenta, lo autoriza un Admin. Tampoco se evita la autorización con un producto recién registrado por quien pide.
- **Actividad.** Cada quien ve solo eventos de registros que puede consultar.
- **Pagar el plan.** Contratar, cancelar y ver los pagos es solo del Admin, y funciona también en solo lectura. El gerente ve el plan y su uso.
- **Capturas que llegan después del plan.** Lo capturado sin señal antes de que terminara el plan se acepta hasta 30 días después. Lo que llega más tarde queda en el teléfono, en Pendientes, y la persona lo envía de nuevo cuando la empresa tiene plan.

## Implementación

```ts
type Role = 'admin' | 'manager' | 'resident' | 'accountant';
type Scope = 'organization' | 'assigned' | 'own';

// Una acción ausente está prohibida.
const policy: Record<string, Partial<Record<Role, Scope>>> = {
  'project.read':        { admin: 'organization', manager: 'assigned', resident: 'assigned', accountant: 'organization' },
  'project.read_costs':  { admin: 'organization', manager: 'assigned', accountant: 'organization' },
  'transaction.create':  { admin: 'organization', manager: 'assigned', resident: 'assigned', accountant: 'organization' },
  'transaction.read':    { admin: 'organization', manager: 'assigned', resident: 'own', accountant: 'organization' },
  'transaction.approve': { admin: 'organization', manager: 'assigned' },
  'daily_log.close':     { admin: 'organization', manager: 'assigned', resident: 'assigned' },
  'payroll.close':       { admin: 'organization', accountant: 'organization' },
};
```

`authorize` devuelve el alcance y el repositorio lo convierte en filtro. Así una lista nunca trae de más y un registro ajeno responde `404`. Una prueba recorre todas las rutas y falla si alguna no declara su acción.

## Amenazas principales

| Amenaza | Control |
| --- | --- |
| Leer datos de otra empresa | Filtro en repositorio, RLS y llaves foráneas con empresa |
| Adivinar un id de otro proyecto | `authorize` con asignación y respuesta `404` |
| Exempleado con sesión abierta | Membresía consultada en cada petición |
| Enlace de cotización reenviado | Token aleatorio, vencimiento y revocación |
| Costo filtrado al cliente | Lista cerrada de campos y prueba de contrato |
| Archivo malicioso | Tipo real verificado, tamaño máximo, nombre generado y sin ejecución |
| Foto privada accesible | Almacenamiento privado; URL de 5 minutos |
| Excel con fórmulas al exportar | Celdas que inician con `=`, `+`, `-` o `@` se escriben como texto |
| Webhook falso o repetido | Firma, fecha e id de evento único. El aviso solo dice qué suscripción consultar; la empresa cuenta si su cliente es el que guardamos |
| Cobrar dos veces el plan | Una sola página de pago abierta por empresa; un segundo plan no reemplaza al primero y genera una alerta |
| Teléfono perdido | Datos mínimos, revocación y sin contraseñas en IndexedDB |
| Alteración de evidencia | Bitácora, auditoría y movimientos inmutables en la base |

## Sesiones

- Correo y contraseña, con el correo verificado por código. Google queda para después.
- La verificación en dos pasos es opcional para todos y se recomienda al Admin. Usa una aplicación de códigos y diez códigos de recuperación, que se muestran una vez.
  - Con ella activa, la contraseña sola no abre ninguna sesión. Cambiarla por correo tampoco: al entrar se pide el código.
  - Cada código funciona una vez. Cinco equivocados piden otra vez la contraseña y diez seguidos bloquean el segundo paso 15 minutos.
  - Encenderla o apagarla no cierra sesiones. Apagarla y crear códigos nuevos piden la contraseña.
  - A quien pierde el teléfono y sus códigos, otro Admin de la empresa le quita los dos pasos desde «Equipo y permisos», con su propia contraseña y los mismos límites de intentos. Nadie lo usa en su propia cuenta.
    - Queda en la actividad de la empresa y la persona recibe un aviso y un correo propio, que no depende de sus preferencias, de leer el aviso ni de seguir en la empresa. Si el correo falla, se intenta durante unos dos días. Sus sesiones abiertas siguen.
    - La cuenta es la misma en todas las empresas. Si la persona también trabaja en otra, un Admin no puede quitarlos, porque debilitaría a las demás: lo pide a soporte. La respuesta no dice cuál es la otra.
    - Solo un Admin ve quién los tiene activos.
  - El único Admin, o quien trabaja en varias empresas, lo pide a soporte, que comprueba su identidad y registra la solicitud con un [comando del servidor](12-entorno-y-despliegue.md#quitar-los-dos-pasos-desde-soporte). Ninguna ruta de la app lo hace.
    - Sale un correo en ese momento y los dos pasos se quitan 72 horas después, con otro correo. La espera la cuenta la base, que no acepta aplicarla antes, cambiar su fecha ni abrir otra vez una que terminó.
    - Se cancela sola si la persona entra con el código de su aplicación o uno de recuperación; también la cancela soporte. Escribir solo la contraseña o usar una sesión que ya estaba abierta no la cancela.
    - Al aplicarse queda en la actividad de cada empresa donde la persona trabaja, sin decir que hay otras. Pedirla o cancelarla no se escribe ahí.
    - Soporte no ve claves ni códigos.
  - Una forma nueva de abrir sesión, como Google, debe pedir el segundo paso por su cuenta: la librería solo lo hace con la contraseña.
- Sesión de 7 días en el teléfono. La vigencia no concede acceso: la membresía se revisa en cada petición.
- Cambiar contraseña o revocar cierra las demás sesiones. Recuperarla por correo las cierra todas.
- Cerrar una sesión, de cualquier forma, también calla los avisos de ese dispositivo y de ningún otro. Si la sesión solo venció, los avisos siguen hasta 30 días después de la última vez que la persona entró ahí, y al volver a entrar quedan ligados a la sesión nueva.
- Si otra persona entra en un navegador que tenía avisos activos, los de la persona anterior terminan ahí, aunque no haya cerrado su sesión, y quien entró puede activar los suyos. Pasa al terminar de entrar, no al escribir la contraseña de una cuenta con dos pasos.
- El navegador se reconoce por una cookie privada con el id aleatorio de su suscripción. Quien la copie solo podría callar ese teléfono, entrando con su propia cuenta. Al activarlos otra vez, el id cambia.
- El acceso lee como máximo 8 KB por petición. Lo que no se entiende se rechaza sin contarlo, para no bloquear a quienes comparten la conexión. Los intentos bien escritos sí tienen límite.

## Datos personales

- Se guardan datos de trabajadores, clientes y firmas. No se capturan CURP, NSS, datos bancarios ni biométricos en v1.
- Se publica el aviso de privacidad antes del piloto, con revisión de un abogado. Los textos están en `core/access/domain/legal-texts.ts` y se leen sin cuenta en `/terminos` y `/privacidad`.
- Al crear la cuenta se guardan la versión aceptada, una huella del texto mostrado, la fecha, la persona y la dirección IP. La base impide cambiar esos datos en cualquier cuenta, y borrar o dejar sin verificar una ya verificada. No impide corregir el nombre, el correo o el teléfono, ni reemplazar un registro sin verificar.
- Las promociones van en otra casilla, sin marcar, y se pueden retirar.
- Si cambian los textos, cambia `TERMS_VERSION`. Pedir una nueva aceptación a quien ya tiene cuenta falta por construir.
- Los registros técnicos nunca incluyen nombres, teléfonos, montos, firmas ni tokens.
- El cierre de cuenta tiene 30 días para arrepentirse; después se eliminan los datos.
  - Al cerrar se muestra qué debe conservar cada quien y por cuánto tiempo, y se confirma que ya se descargó.
  - Se avisa a los Admin al cerrar, 7 días antes y 1 día antes. Si un aviso sale tarde, el borrado se recorre para que cada uno conserve su anticipación completa. Al encender el borrado, los cierres viejos empiezan por el aviso de 7 días.
  - Sin saber quién lo pidió no se borra nada ni se anuncia: hay que pedirlo de nuevo, con otros 30 días.
  - Cuando el borrado de una empresa empieza, ya no se puede cancelar, aunque después se apague. Desde ese momento la empresa es de solo lectura: no entra nada nuevo, tampoco lo que un teléfono capturó antes. Cuando ya se borró, sus archivos se buscan cada hora hasta que no quede ninguno y haya pasado un día, aunque el borrado se apague.
  - Con la empresa se borra la cuenta de cada persona que estuvo en ella, también la que ya no trabajaba: nombre, correo, teléfono, contraseña, segundo paso, foto, firma, sesiones y teléfonos con avisos. La foto y la firma están en la base, no en el almacenamiento.
    - Si tiene un lugar en otra empresa que existe, aunque ya no trabaje ahí, su cuenta queda completa. Una invitación que no se aceptó, pendiente o cancelada, no es un lugar: no borra la cuenta de nadie ni guarda nada de esa persona. Lo que otra empresa escribió sobre la persona es de esa empresa y no cambia.
    - De cada persona verificada solo queda la prueba de su aceptación, en `kept_acceptances`: nombre, correo, versión, huella, fecha y dirección IP. Lo promete el punto 19 de los términos. La app no la puede leer ni cambiar. Borrarla al terminar los 10 años falta por construir.
  - Queda una constancia en `closed_accounts` con la empresa, las fechas y quién lo pidió. La app no la puede leer ni cambiar.
  - Nosotros conservamos lo que la ley pide de la suscripción. Antes del borrado, el permiso para cobrar, como lo leyó quien lo dio, y los cobros confirmados se copian a `kept_billing`; con ellos queda el id del cliente en el proveedor. Ahí llega también un cobro confirmado después, solo si es de ese cliente y una sola vez; si su aviso se pierde, se busca cada hora hasta que haya pasado un día y el proveedor conteste. No llevan nombre, correo ni dirección IP: del que dio el permiso solo queda su id. La app no los puede leer ni cambiar. Junto con `kept_acceptances` son el contrato y los comprobantes de cobro (10 años). Borrarlos al terminar falta por construir.
  - Las facturas y la contabilidad de la suscripción (5 años) todavía no existen en la app: el PR que las agregue debe guardarlas aparte, porque las tablas con `organization_id` se borran con la empresa.
  - Una empresa no se borra mientras su plan siga vivo en el proveedor de cobros.
  - Al pedir el cierre terminan los cobros del plan, aunque el borrado esté apagado, y lo pagado dura hasta su fecha. Arrepentirse no los reactiva. Cuando ya se puede borrar, el plan termina en ese momento; si el proveedor no lo confirma, no se borra ni un archivo. Esto vale para todos los planes vivos de ese cliente, también uno repetido: ese termina de inmediato al pedir el cierre.
  - Con el borrado empezado nadie contrata ni cancela. Solo el proveedor cambia el plan: un cobro que llegue se guarda, no detiene el borrado y, si dejó un plan vivo, se termina antes de borrar.
  - El borrado sigue apagado (`ERASE_CLOSED_ACCOUNTS`) hasta que se cumplan las condiciones de la empresa que cierra. Aunque se encienda, no borra mientras a la copia le falte algo de `missingFromCopy` (`core/account/domain/copy-content.ts`). Apagado, ninguna pantalla, aviso ni registro anuncia una fecha de borrado.

## Lista previa a cada release

- [ ] Pruebas de cruce entre empresas y roles en verde.
- [ ] Ningún secreto en el repositorio.
- [ ] Dependencias sin vulnerabilidades críticas o altas.
- [ ] Cabeceras CSP, HSTS y `X-Content-Type-Options`. La CSP vive en `lib/server/content-policy.ts`: un servicio externo nuevo en el navegador se agrega ahí con su dirección exacta.
- [ ] Límite de intentos en rutas públicas, invitaciones y archivos.
- [ ] Restauración de respaldo ensayada.
