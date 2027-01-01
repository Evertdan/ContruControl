# 09. Interfaz

Diseñada para una mano, guantes y sol. Las pantallas vigentes están en el [maquetado](maquetado/index.html) y los colores, tipografía y componentes en el [sistema de diseño](../design.md). El prototipo anterior en Stitch (proyecto 9563651411458988049) y sus Screen ID quedan solo como antecedente.

## Bases visuales

| Elemento | Valor |
| --- | --- |
| Área táctil | 48 × 48 px mínimo, 8 px entre controles |
| Texto base | 16 px; evita el acercamiento automático de iOS |
| Radio | 8 px en controles, 12 px en tarjetas |
| Primario | `#F58220` con texto grafito `#222A32`. Nunca texto blanco: solo alcanza 2.59:1 |
| Ingreso | `#22C55E` en barras e iconos; `#166534` en texto |
| Error o gasto | `#EF4444` en barras e iconos; `#991B1B` en texto |
| Utilidad | `#3B82F6` en gráficas; `#1D4ED8` en texto |
| Carga | Bloques `#E2E8F0`, animación de 1.5 s; sin animación si el sistema lo pide |

Los tonos claros del prototipo no alcanzan contraste AA como texto sobre blanco; por eso cada uno tiene una variante oscura. El color nunca es la única señal: siempre lleva texto o icono.

## Navegación

Barra inferior: **Inicio · Cotizar · (+) · Finanzas · Más**. El residente ve **Inicio · Lista · (+) · Bitácora · Más**. El botón central ofrece solo acciones permitidas para el rol. Desde 1,024 px, la barra pasa al lado izquierdo.

| Ruta | Pantalla | Roles |
| --- | --- | --- |
| `/` | Dashboard | Todos |
| `/clientes`, `/clientes/:id` | Clientes | Admin, Gerente, Contador |
| `/cotizaciones`, `/cotizaciones/nueva` | Cotizaciones y wizard | Admin, Gerente; Contador consulta |
| `/proyectos`, `/proyectos/:id` | Obra con pestañas | Todos, según asignación |
| `/finanzas`, `/finanzas/gasto` | Movimientos y captura | Todos, según alcance |
| `/personal`, `/personal/lista` | Trabajadores y lista | Todos, según alcance |
| `/personal/prenomina` | Prenómina | Admin, Contador; Gerente consulta |
| `/bitacoras`, `/estimaciones` | Obra | Según matriz |
| `/proveedores`, `/pedidos`, `/inventario`, `/equipos` | Suministro | Según matriz |
| `/simulador` | Simulador | Admin, Gerente |
| `/pendientes` | Cola de sincronización | Todos |
| `/ajustes` | Ajustes | Todos; empresa solo Admin |
| `/c/:token` | Cotización pública | Sin cuenta |

## Estados obligatorios

| Estado | Qué muestra |
| --- | --- |
| Carga | Bloques con la forma del contenido |
| Vacío | Una frase y el botón para crear el primero |
| Error | Qué pasó, qué hacer y "Reintentar" |
| Sin conexión | Banda discreta: "Sin conexión. Tus capturas se guardan aquí" |
| Dato guardado | "Actualizado hoy 14:32" cuando viene de la copia local |
| Pendiente | Icono de nube y "Por subir" en el registro |
| Rechazado | Motivo y botón "Corregir" |
| Sin permiso | Explicación, no una pantalla vacía |

## Recorridos críticos

### Cotizar: 2 minutos y 15 toques

1. **Cliente.** Buscar o crear con nombre, contacto y teléfono.
2. **Obra.** Tipo, m² y niveles.
3. **Conceptos.** La plantilla ya calculó cantidades; se ajustan las necesarias. Total fijo abajo.
4. **Utilidad y envío.** Porcentaje sobre costo y, al lado, margen sobre venta. Condiciones y envío.

Cada cambio se guarda en el teléfono. "Atrás" nunca pierde datos.

### Gasto: menos de 30 segundos

Monto con teclado numérico → categoría en iconos → foto → guardar. Obra, fecha y método vienen con el último valor usado. Si requiere autorización, lo dice antes de guardar.

### Pase de lista

La lista abre en la obra y el día actuales. "Todos completos" y después se corrigen excepciones: completo, medio o falta. Una persona registrada en otra obra ese día aparece señalada.

## Textos

- Español de México y trato de tú.
- Botones con verbo: "Guardar gasto", no "Aceptar".
- Moneda `$12,500.00`; en tarjetas se permite `$12.5 mil`.
- Fecha `27 ene 2026`.
- Los errores dicen cómo resolverlos: "Solo quedan 5 m³ por estimar".
- "Prenómina", nunca "Nómina fiscal". "Utilidad estimada", nunca solo "Ganancia".

## Accesibilidad

- [ ] Contraste AA y foco visible.
- [ ] 8 px entre botones, campos y enlaces sueltos. Los renglones de una lista, las pestañas de una barra y los días de un mes pueden tocarse, pero no encimarse.
- [ ] 48 px en todo lo que se toca, salvo un enlace dentro de una frase.
- [ ] Etiqueta visible en cada campo; el ejemplo no la sustituye.
- [ ] Errores ligados al campo y anunciados al lector de pantalla.
- [ ] Uso completo con teclado en escritorio.
- [ ] Texto al 200 % sin pérdida de contenido.
- [ ] Alternativa a la firma con dedo: subir documento firmado.
