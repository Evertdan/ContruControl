# 01. Producto y alcance

ContruControl es una aplicación web instalable para que constructoras pequeñas y medianas de México coticen, controlen la obra y cobren desde el teléfono, aun sin señal.

**Promesa:** cotiza en 2 minutos y controla tu obra desde cualquier lugar.

## Usuarios

| Persona | Rol en la app | Necesita | Dispositivo |
| --- | --- | --- | --- |
| Roberto, contratista independiente | Admin | Cotizar rápido y saber cuánto gana por obra | Android |
| María, gerente de proyectos | Gerente | Ver desviaciones y aprobar desde el celular | Teléfono y computadora |
| Carlos, dueño | Admin | Resumen de toda la empresa y reportes para clientes | Teléfono y computadora |
| Luis, residente de obra | Residente | Pasar lista, pedir material y llenar bitácora sin señal | Teléfono, con guantes y sol |
| Contador | Contador | Movimientos, cuentas y prenómina | Computadora |
| Trabajador de obra | Sin cuenta | Firmar su recibo en el teléfono de otra persona | Ninguno |

Una persona puede pertenecer a varias empresas con roles distintos.

## Módulos y release

| Módulo | Release | Documento |
| --- | --- | --- |
| Autenticación y ajustes | R1 | [01](modulos/01-autenticacion.md), [15](modulos/15-ajustes.md) |
| Clientes | R1 | [04](modulos/04-clientes.md) |
| Cotizaciones | R1 | [06](modulos/06-cotizaciones.md) |
| Proyectos | R2 | [03](modulos/03-proyectos.md) |
| Finanzas: gastos e ingresos | R2 | [05](modulos/05-finanzas.md) |
| Personal y prenómina | R2 | [07](modulos/07-personal.md) |
| Bitácoras | R2 | [13](modulos/13-bitacoras.md) |
| Dashboard | R2 | [02](modulos/02-empresa.md) |
| Estimaciones y cobranza | R3 | [12](modulos/12-estimaciones.md), [05](modulos/05-finanzas.md) |
| Proveedores y pedidos | R3 | [08](modulos/08-proveedores.md), [09](modulos/09-pedidos.md) |
| Inventario | R3 y R4 | [11](modulos/11-inventario.md) |
| Equipos | R4 | [10](modulos/10-equipos.md) |
| Simulador | R4 | [14](modulos/14-simulador-costos.md) |

## Fuera de alcance

- Timbrado de CFDI y contabilidad electrónica.
- Cálculo de ISR, IMSS, Infonavit y prestaciones.
- Bitácora electrónica y requisitos de obra pública.
- Bot de Telegram y API de WhatsApp Business.
- Predicción de costos y cualquier función con IA.
- Aplicaciones nativas, acceso con PIN y países distintos de México.
- Cotizar en otra moneda. El campo existe, pero v1 opera solo en MXN.

## Glosario

| Término | Significado |
| --- | --- |
| Concepto | Trabajo con unidad y precio, por ejemplo "muro de block, m²" |
| Partida | Grupo de conceptos, por ejemplo "Cimentación". En datos es `category` |
| Cotización | Oferta de precio a un cliente |
| Estimación | Documento para cobrar avance ya ejecutado |
| Anticipo | Dinero que el cliente paga antes de iniciar |
| Amortización | Parte del anticipo que se descuenta en cada estimación |
| Prenómina o lista de raya | Cálculo interno del pago a trabajadores; no es un CFDI |
| Destajo | Pago por cantidad terminada. Fuera de v1 |
| Residente | Responsable de la obra en campo |
| Comprometido | Dinero de pedidos aprobados que aún no llegan |

## Requisitos no funcionales

| Tema | Meta |
| --- | --- |
| Carga inicial con caché | Pantalla utilizable en 2 s en un Android económico |
| Guardar una captura | Confirmación local en menos de 300 ms, con o sin red |
| Respuesta de la API | Percentil 95 menor a 500 ms, sin contar PDF |
| Fotos | Máximo 1 MB por foto después de comprimir; lado mayor de 1,600 px |
| Uso sin red | Al menos 7 días de captura |
| Disponibilidad | 99.5 % mensual |
| Respaldo | Pérdida máxima de 1 hora; recuperación en 4 horas |
| Accesibilidad | WCAG 2.2 AA |
| Navegadores | Dos últimas versiones de Chrome en Android y Safari en iOS |

Son metas propuestas para diseñar y probar. El Sprint 0 confirma cuáles permite el hospedaje elegido.
