# 0001. Correcciones previas al desarrollo

**Fecha:** 26 de diciembre de 2026. **Estado:** aplicada; el Product Owner puede cambiar cualquier punto.

## Contexto

Una revisión de las guías, los módulos y parte del maquetado encontró reglas que se contradecían o no podían construirse. El proyecto inicia desde cero, así que se corrigieron antes de escribir código.

## Decisiones

| Tema | Decisión | Motivo |
| --- | --- | --- |
| Base de datos | PostgreSQL 16 | No hay datos que migrar y el aislamiento por empresa depende de RLS |
| Enviar cotización | Dos pasos: compartir (folio y enlace, sigue en borrador) y confirmar (se congela) | Es el flujo de las pantallas. El teléfono no informa si el mensaje salió |
| Borrador compartido | Editarlo revoca el enlace; si el cliente responde antes de confirmar, cuenta como enviada | El cliente nunca ve importes que cambian |
| Cancelar borrador | Se permite sin folio ni cliente | La base lo rechazaba |
| Cambios de estado | Cada transición de la guía 08 tiene su ruta | Varias no podían ejecutarse |
| Partida | Es una tabla propia; los costos se ligan a ella y no a un concepto | Las pantallas capturan, comparan y ajustan por partida |
| Mano de obra | La asistencia admite partida, opcional | Sin ella no se podía comparar la mano de obra contra el presupuesto |
| Uso de equipo | Carga solo el costo base de un equipo propio: 8 h × $250 = $2,000, antes $3,900 | Operador y diésel ya llegan por prenómina y gastos; se cobraban dos veces |
| Gastos | Se captura el total y si hay factura; el servidor separa el IVA | Faltaba el dato del que depende el costo |
| Anticipos | La cuenta se crea con la obra; puede haber varios | No se sabía cuándo nacía ni cómo registrar el segundo |
| Pagos y avances parciales | El último se lleva la diferencia de centavos | La suma siempre iguala la cuenta o el contrato |
| Precio del simulador | Queda fijo hasta editar la cotización; no se convierte si es menor al costo | Se perdía al editar y la fórmula fallaba |
| Pedir corrección | Cancela el gasto aprobado y crea una copia por corregir | Un movimiento aprobado no se altera |
| Prenómina | Por obra o general; no cierra si faltan listas | Así funcionan las pantallas |
| Rol Gerente | Crea cotizaciones, pasa lista y llena bitácora en sus obras | La matriz de la guía 07 manda sobre una pantalla |
| Color primario | `#F58220` con texto grafito | Es el del sistema de diseño y todo el maquetado |
| Nombres de planes | Independiente, Constructora y Empresa | Son los del backlog y la base |
| Avisos | Seis tipos, los de la pantalla de notificaciones | La base usaba otros nombres |

## Supuestos por confirmar

Están escritos para poder avanzar, pero no son definitivos.

| Supuesto | Quién confirma | Antes de |
| --- | --- | --- |
| La empresa acredita el IVA de gastos con factura | Contador | Sprint 6 |
| La hora extra usa la tarifa capturada, sin dobles ni triples | Cambia por decisión del Product Owner del 30 de diciembre de 2026: se paga al menos al doble y, desde la décima de la semana, al triple. Se construye en CC-807 (#455), antes de pagar con la app | Sprint 8 |
| El anticipo lleva IVA y se amortiza sin IVA | Contador | Sprint 9 |
| Días laborables: lunes a sábado, sin festivos | Resuelto el 30 de diciembre de 2026 en la [decisión 0004](0004-reglas-del-product-owner.md): se confirma para pedir lista; los festivos se pagan en CC-807 | Sprint 7 |
| 7 días de gracia y precios de los planes | Product Owner | Sprint 10 |

## Pantallas por diseñar

Hay reglas y rutas, pero no se encontró pantalla:

- Devolver herramienta rentada.
- Actividad y auditoría.
- Historial de recepciones de un pedido.
- Alta de bodega.
- Alta de producto de un proveedor.

La partida opcional tampoco aparece todavía en Pase de lista ni en Registrar uso.

## Verificación

- El esquema de la guía 03 se ejecutó completo en PostgreSQL 16, con casos aceptados y rechazados.
- El código de la guía 04 pasó sus casos numéricos y 20,000 secuencias aleatorias de pagos y cancelaciones.
- El maquetado se corrigió solo en las pantallas afectadas; no se revisaron las 321 una por una.
