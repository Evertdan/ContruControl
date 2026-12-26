# ContruControl — Sistema de diseño

> **Identidad:** Tu obra, bajo control.  
> **Versión:** 0.1.0 · Propuesta de diseño para Sprint 0  
> **Producto:** plataforma SaaS en la nube y aplicación móvil para gestión de constructoras  
> **Idioma inicial:** español de México (es-MX)  
> **Estado:** propuesta visual para validación por el Product Owner

## 1. Propósito y alcance

Este documento define la identidad visual de ContruControl y las reglas de diseño reutilizables para su interfaz web, su aplicación móvil y los elementos de comunicación propios del producto. Está dirigido a diseño, frontend, mobile, QA y a quienes generen prototipos mediante asistentes de IA.

ContruControl debe sentirse como una herramienta profesional de control de obra: robusta, clara, confiable y rápida de usar tanto desde una oficina como desde un smartphone en campo.

Este documento complementa las guías de desarrollo, en especial `09-interfaz.md`, `06-sincronizacion-offline.md`, `07-permisos-y-seguridad.md` y `08-estados-y-flujos.md`. No sustituye sus requisitos funcionales, rutas, Screen ID, flujos, permisos ni reglas de cálculo. En caso de contradicción se aplica la jerarquía documental del README y se consulta al Product Owner.

El sistema de diseño es independiente del framework y no impone un stack tecnológico. React, Angular, Vue, Flutter, aplicaciones nativas o cualquier otra tecnología deberán compartir los mismos principios, tokens y patrones visuales si se seleccionan para el proyecto.

## 2. Principios de diseño

1. **Control visible:** los datos importantes, estados y acciones deben encontrarse a primera vista.
2. **Claridad en campo:** textos legibles, contraste alto, objetivos táctiles amplios y pocas acciones simultáneas.
3. **Precisión primero:** los importes, fechas, unidades, saldos y estados nunca deben truncarse de manera ambigua.
4. **Jerarquía funcional:** el naranja industrial guía las acciones principales; no se utiliza en todas las superficies ni como decoración indiscriminada.
5. **Consistencia:** una acción o estado tiene el mismo nombre, color e icono en toda la plataforma.
6. **Transparencia operativa:** distinguir información guardada localmente, sincronizada, pendiente y en conflicto.
7. **Diseño adaptable:** escritorio para análisis y gestión; móvil para consulta, registro y seguimiento.
8. **Seguridad comprensible:** indicar restricciones, permisos, consecuencias y operaciones irreversibles sin revelar información no autorizada.

## 3. Identidad de marca

### 3.1 Personalidad

| Atributo | Expresión visual |
| --- | --- |
| Industrial | Grafito, naranja de seguridad, formas geométricas estructurales. |
| Tecnológica | Retícula limpia, iconografía consistente, interfaces sencillas. |
| Profesional | Tipografía sin serifas, información ordenada, minimalismo funcional. |
| Confiable | Contraste alto, retroalimentación clara y estados verificables. |
| Accesible | Español directo, tamaños adecuados, lectura fácil en dispositivos móviles. |

### 3.2 Nombre y eslogan

- Nombre oficial de la propuesta: **ContruControl**.
- Eslogan propuesto: **Tu obra, bajo control.**
- Escribir siempre `ContruControl`, sin espacio, con las dos C en mayúscula.
- No insertar el eslogan en formularios operativos, tablas ni navegación.
- Usar el nombre completo en el inicio de sesión, la identidad corporativa y el encabezado institucional.

### 3.3 Logotipo

El concepto de logotipo propuesto para esta etapa consta de dos estructuras geométricas entrelazadas inspiradas en las letras C, un perfil ascendente que evoca construcción y una marca de verificación que comunica control y cumplimiento.

- **Logotipo horizontal:** símbolo a la izquierda y palabra ContruControl a la derecha.
- **Isotipo:** símbolo sin texto, apto para icono de aplicación, favicon y navegación contraída.
- **Versión clara:** grafito y naranja sobre superficies blancas o claras.
- **Versión oscura:** símbolo y palabra con contraste adecuado sobre grafito; reemplazar las partes originalmente oscuras por blanco cuando sea necesario.
- **Monocromática:** todo en grafito o blanco, para documentos, sellos y necesidades de impresión.

La imagen conceptual generada es la referencia visual inicial. Antes de producción se debe preparar un máster vectorial limpio y verificar su legibilidad, geometría, escalabilidad y disponibilidad de marca. No se ha validado la marca ante el IMPI.

### 3.4 Área de protección y tamaños

Definir una unidad X igual a un cuarto de la altura del símbolo.

- Área libre alrededor del logotipo: mínimo 1X.
- Logotipo horizontal digital: ancho recomendado mínimo de 160 px, sujeto a validación al vectorizar.
- Isotipo digital: recomendado desde 24 px. Para 16 px utilizar una variante simplificada si el detalle no resulta legible.
- Nunca deformar, rotar, añadir sombras, contornos ornamentales, degradados ni cambiar arbitrariamente los colores.
- No situar sobre fotografías complejas sin una superficie de separación.

### 3.5 Entregables de marca previstos

Rutas orientativas de activos; estos archivos se producirán y versionarán aparte:

| Archivo | Uso |
| --- | --- |
| `assets/brand/logo-horizontal.svg` | Web, acceso y documentación. |
| `assets/brand/logo-horizontal-inverse.svg` | Fondo oscuro. |
| `assets/brand/isotype.svg` | Navegación contraída y aplicaciones. |
| `assets/brand/logo-mono-dark.svg` | Impresión monocromática clara. |
| `assets/brand/logo-mono-light.svg` | Impresión monocromática oscura. |
| `assets/brand/app-icon-1024.png` | Máster cuadrado del icono móvil. |
| `assets/brand/favicon.svg` | Navegadores compatibles. |
| `assets/brand/favicon.ico` | Compatibilidad adicional. |
| `assets/brand/wordmark.svg` | Marca tipográfica cuando se requiera. |

Para Android/iOS, exportar desde el máster las variantes que exija cada plataforma al momento de integración. No incrustar esquinas redondeadas ni sombras en los archivos del icono si el sistema operativo aplica su propia máscara.

## 4. Sistema de color

### 4.1 Paleta de marca

| Token | HEX | Nombre | Aplicación |
| --- | --- | --- | --- |
| brand-orange | `#F58220` | Naranja industrial | Identidad, botón principal, selección y acentos. |
| brand-graphite | `#222A32` | Grafito | Logotipo, texto principal y navegación oscura. |
| brand-steel | `#64748B` | Gris acero | Iconografía y elementos secundarios con contraste revisado. |
| brand-concrete | `#F5F5F5` | Blanco concreto | Fondo general de trabajo. |

La identidad se basa en los materiales, maquinaria y señalización industrial. Como orientación visual para pantallas operativas, utilizar aproximadamente 75 % de fondos claros, 20 % de neutrales y grafito, y hasta 5 % de naranja. No es una cuota obligatoria.

### 4.2 Colores funcionales (tema claro)

| Token | HEX | Uso |
| --- | --- | --- |
| canvas | `#F5F5F5` | Fondo general. |
| surface | `#FFFFFF` | Tarjetas, paneles y formularios. |
| surface-subtle | `#F8FAFC` | Filas alternas, áreas secundarias. |
| text-primary | `#222A32` | Texto principal. |
| text-secondary | `#475569` | Descripciones y metadatos. |
| text-muted | `#64748B` | Texto auxiliar sobre blanco o superficie sutil. |
| border | `#DCE2E8` | Separadores decorativos. |
| control-border | `#64748B` | Contorno visible de controles. |
| action-primary | `#F58220` | Fondo de botón principal. |
| action-primary-text | `#222A32` | Texto sobre naranja. |
| action-primary-hover | `#F9A34F` | Estado hover de acción principal. |
| action-primary-pressed | `#E87512` | Estado presionado. |
| action-link | `#9A4100` | Texto de enlace en superficies claras. |
| focus-ring | `#9A4100` | Indicador de foco sobre superficies claras. |
| nav-bg | `#222A32` | Navegación de escritorio. |
| nav-text | `#FFFFFF` | Texto de navegación. |
| nav-muted | `#A0AEC0` | Texto auxiliar de navegación sobre grafito. |

El gris acero de marca no se empleará como texto pequeño sobre `#F5F5F5`: usar `text-secondary`. Los enlaces deben ser distinguibles por algo más que el color, por ejemplo subrayado.

### 4.3 Estados semánticos

Los colores semánticos son complementarios a la identidad de marca y no sustituyen las definiciones de estado del negocio.

| Estado visual | Fondo | Texto/icono | Uso |
| --- | --- | --- | --- |
| Éxito | `#DCFCE7` | `#166534` | Operación completada, confirmación o sincronización correcta. |
| Advertencia | `#FEF3C7` | `#92400E` | Atención requerida, pendiente o riesgo. |
| Error | `#FEE2E2` | `#991B1B` | Error, rechazo o conflicto que requiere resolución. |
| Información | `#DBEAFE` | `#1D4ED8` | Aviso no crítico, actividad informativa. |
| Neutro | `#E2E8F0` | `#475569` | Borrador, dato sin clasificación o estado inactivo, según el flujo. |

Siempre incorporar etiqueta textual e icono cuando ayuden a diferenciar el estado. No representar aprobación, rechazo o retraso únicamente mediante color.

### 4.4 Contraste y modo oscuro

Pares calculados con la relación de contraste de luminancia relativa:

| Primer plano / fondo | Relación |
| --- | ---: |
| Grafito / blanco | 14.53:1 |
| Grafito / naranja industrial | 5.60:1 |
| Blanco / naranja industrial | 2.59:1 |
| Texto secundario / blanco concreto | 6.95:1 |
| Gris acero / blanco | 4.76:1 |
| Gris acero / blanco concreto | 4.36:1 |
| Naranja oscuro de enlaces / blanco | 6.71:1 |

**Regla obligatoria:** no usar texto blanco normal sobre el naranja industrial; el contraste es insuficiente. Utilizar grafito. Objetivo de accesibilidad: contraste mínimo de 4.5:1 para texto normal, 3:1 para texto grande y elementos visuales relevantes de controles. Verificar nuevamente las combinaciones reales, estados y superficies durante QA.

Tema claro como propuesta inicial. Un modo oscuro completo, si se desarrolla, requerirá sus propios tokens y pruebas de contraste; una barra lateral oscura no constituye por sí sola un tema oscuro.

## 5. Tipografía

Familia recomendada: **Inter**, con alternativa de sistema para web y móvil. Utilizar una sola familia principal en las pantallas operativas. El wordmark se conserva como activo de marca, separado de la tipografía de interfaz.

```css
font-family: "Inter", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
```

| Nivel | Escritorio | Móvil | Peso | Interlineado |
| --- | ---: | ---: | ---: | ---: |
| Título de página | 28 px | 24 px | 700 | 1.25 |
| Título de sección | 22 px | 20 px | 600–700 | 1.35 |
| Título de tarjeta | 18 px | 18 px | 600 | 1.4 |
| Cuerpo | 16 px | 16 px | 400 | 1.5 |
| Etiqueta / botón | 14–16 px | 16 px | 500–600 | 1.4 |
| Tabla | 14 px | 14–16 px | 400–500 | 1.45 |
| Texto auxiliar | 12–14 px | 14 px | 400 | 1.5 |
| KPI principal | 32 px | 28 px | 700 | 1.2 |

- Usar escala rem en web y escalado tipográfico del sistema en móvil.
- Evitar texto de operación crítico inferior a 14 px. Los 12 px se reservan a metadatos secundarios no críticos.
- Utilizar números tabulares (`font-variant-numeric: tabular-nums`) y alineación derecha en columnas monetarias.
- Usar mayúsculas sostenidas únicamente para siglas y convenciones necesarias.
- Evitar bloques de texto centrado, salvo estados vacíos o acceso.
- Si se integra la fuente Inter, documentar su origen/licencia y servirla localmente cuando sea viable para evitar dependencia de la red.

## 6. Espaciado, retícula y formas

### 6.1 Escala de espaciado

| Token | px |
| --- | ---: |
| space-1 | 4 |
| space-2 | 8 |
| space-3 | 12 |
| space-4 | 16 |
| space-5 | 20 |
| space-6 | 24 |
| space-8 | 32 |
| space-10 | 40 |
| space-12 | 48 |
| space-16 | 64 |

Emplear múltiplos de 4 px. Evitar distribuciones arbitrarias.

### 6.2 Geometría

| Elemento | Radio recomendado |
| --- | ---: |
| Campo de formulario | 8 px |
| Botón | 8 px |
| Tarjeta | 12 px |
| Panel / modal | 16 px |
| Badge | 999 px |

Bordes delgados y elevación discreta. Evitar un estilo inflado de tarjetas, sombras prominentes, neón, transparencias tipo cristal o degradados decorativos.

- Sombra de tarjeta: `0 2px 8px rgba(34, 42, 50, 0.06)`.
- Sombra de panel flotante: `0 12px 32px rgba(34, 42, 50, 0.14)`.
- Los separadores decorativos y los bordes de controles interactivos tienen tokens diferentes.

## 7. Diseño responsive

Los siguientes puntos de ruptura son orientativos y se ajustarán al contenido real.

| Ancho | Distribución | Navegación | Márgenes |
| --- | --- | --- | --- |
| < 640 px | 1 columna; 4 columnas de retícula si se requieren | Barra inferior o menú accesible | 16 px |
| 640–1023 px | 1–2 columnas; retícula de 8 columnas | Menú lateral plegable | 24 px |
| 1024–1439 px | 12 columnas | Menú lateral de aproximadamente 240–256 px | 24–32 px |
| ≥ 1440 px | 12 columnas, maximizando lectura útil | Menú lateral fijo o plegable | 32 px |

- Diseñar para móvil desde 360 px, y probar también 320 px y ampliación de texto.
- La interfaz debe adaptarse a 200 % de zoom sin pérdida de acciones o datos esenciales.
- Áreas táctiles de al menos 48 × 48 unidades de diseño en móvil.
- Controles de escritorio: 40–44 px de altura, con foco visible y espacio suficiente entre acciones.
- Mantener acciones de primer nivel accesibles sin cubrir contenido ni interferir con el teclado.
- Las tablas complejas pueden tener desplazamiento horizontal interno identificado, pero no toda la página.

## 8. Estructura de interfaz web

### 8.1 Esqueleto de aplicación autenticada

```text
┌────────────────┬─────────────────────────────────────────────────────┐
│ ContruControl  │ Contexto de trabajo     Sincronización   Cuenta     │
│                ├─────────────────────────────────────────────────────┤
│ Navegación     │ Ruta de navegación, si aporta contexto              │
│ por módulos    │ Título de pantalla                   Acción principal│
│                │ Filtros / resumen contextual                         │
│                │                                                     │
│                │ Contenido: indicadores, tablas, detalle o formularios │
│                │                                                     │
│ Ayuda / cuenta │                                                     │
└────────────────┴─────────────────────────────────────────────────────┘
```

- Sidebar grafito; isotipo cuando esté contraída.
- Elemento activo visible mediante fondo, texto y un acento naranja.
- Barra superior clara: contexto vigente de empresa/obra cuando exista según el modelo funcional, estado de conectividad/sincronización y sesión.
- Mostrar título único por vista; evitar repetirlo en encabezados de tarjetas.
- Una acción principal claramente identificada por contexto.
- No crear módulos, rutas o permisos desde esta maqueta. Utilizar la navegación y Screen ID definidos en la guía funcional vigente.
- Una restricción de interfaz no sustituye la autorización del backend.

### 8.2 Inicio de sesión

- Logotipo completo y formulario centrado o en una composición de dos columnas en escritorio.
- En móvil, una sola columna con campos visibles.
- Evitar fondos de alto contraste visual detrás del formulario; una fotografía de obra es opcional fuera del área de interacción.
- Estados de identidad, credenciales y recuperación según el flujo de seguridad autorizado.
- No exponer detalles sensibles de existencia de cuentas ni credenciales en mensajes.

### 8.3 Dashboard

El dashboard se organiza por prioridad operativa, no por cantidad de tarjetas.

1. Contexto y último estado de datos.
2. Indicadores principales relevantes para el rol.
3. Alertas y tareas pendientes.
4. Comparaciones o tendencias únicamente cuando existan datos.
5. Actividad reciente y acceso a registros, si están autorizados.

Ejemplos sujetos a los módulos disponibles: presupuesto frente a costo real, avances de obra, gastos, pagos o alertas de sincronización. No publicar indicadores sin conocer la fórmula y permisos establecidos en las guías 04 y 07.

## 9. Experiencia móvil

Priorizar tareas de campo y consultas rápidas:

- Diseño de tarjetas verticales con etiquetas, valores y estado de registro.
- Navegación inferior para un máximo de 3–5 destinos principales validados; concentrar otros módulos en un menú.
- Contexto de obra visible cuando corresponda.
- Acción de registro visible cuando esté autorizada.
- Formularios agrupados por secciones cortas, con teclados adecuados al tipo de dato.
- Fotografías o evidencias, escaneo y ubicación solo cuando el alcance funcional los contemple y con sus permisos correspondientes.
- Indicadores de conexión y guardado local no intrusivos pero fáciles de localizar.
- Tablas analíticas transformadas en listas priorizadas. Los datos secundarios siguen accesibles en el detalle.
- Respetar áreas seguras, teclado, configuraciones de tamaño de texto y navegación nativa.

No trasladar literalmente una tabla de escritorio a una pantalla pequeña.

## 10. Componentes reutilizables

### 10.1 Botones

| Variante | Apariencia | Uso |
| --- | --- | --- |
| Primario | Naranja industrial, texto grafito | Guardar, Crear o la acción principal de la vista. |
| Secundario | Superficie blanca, borde visible, texto grafito | Cancelar, regresar o acción alternativa. |
| Terciario | Sin relleno, texto con contraste adecuado | Ver detalle, editar filtros, acciones ligeras. |
| Destructivo | Rojo semántico oscuro, texto blanco | Confirmar una operación de eliminación permitida. |
| Icono | Símbolo con objetivo táctil y nombre accesible | Más opciones, cerrar, expandir. |

Estados necesarios: normal, hover (cuando aplique), foco, presionado, deshabilitado y procesando. No encadenar envíos duplicados. Durante una operación, conservar una indicación visible de progreso.

### 10.2 Formularios

- Etiquetas persistentes arriba de cada campo; el placeholder no sustituye a la etiqueta.
- Marcar obligatoriedad con texto o asterisco acompañado de explicación.
- Mostrar errores junto al campo, con indicación de cómo corregirlos. En formularios largos, proporcionar resumen y foco en el primer error.
- Conservar los datos ingresados ante fallos recuperables según la política de persistencia.
- No mostrar éxito antes de que exista confirmación local o remota, según corresponda.
- No rellenar precios, IVA, cantidades o unidades implícitamente sin la regla de negocio correspondiente.
- En importes y cantidades ofrecer unidades visibles y el teclado adecuado en móvil.
- Separar acciones de guardar, cancelar y eliminar.

### 10.3 Tarjetas

Superficie blanca, borde sutil, espaciado interno de 16–24 px. Jerarquía: título, valor/contenido, comparación contextual si corresponde y acción solo si es necesaria. Las tarjetas no deben ser decoraciones vacías ni esconder datos críticos.

### 10.4 Tablas y listas

- Encabezados claros; columnas de números alineadas a la derecha.
- Filtros explícitos, búsqueda cuando corresponda y estado sin resultados.
- Una columna de estado con etiqueta legible y color semántico.
- Orden activo visible y accesible.
- Paginación o carga incremental conforme al contrato API.
- Mostrar unidades y moneda en encabezado o valor.
- Los totales deben distinguirse de subtotales o importes de página; su cálculo proviene del backend o de reglas autorizadas.
- Mostrar detalles al expandir la fila o abrir la vista de detalle; no depender exclusivamente de hover.
- Acción de fila con menú contextual de opciones autorizadas.

### 10.5 Badges e indicadores

Usar una etiqueta breve y el color semántico correspondiente. Nombres de estados funcionales definidos en `08-estados-y-flujos.md`. Los ejemplos de este documento no crean nuevos estados del dominio.

### 10.6 Alertas, notificaciones y modales

- Confirmación de éxito breve; error accionable y persistente si requiere intervención.
- Avisos importantes visibles en la vista donde se originaron.
- Modal solo para decisiones breves, confirmaciones o interacciones que no requieren un formulario complejo.
- Acción destructiva: explicar objeto afectado, consecuencia y posibilidad de recuperación; solicitar confirmación según flujo.
- Escape, gestión de foco y cierre accesible en diálogos no críticos.
- En dispositivos pequeños, preferir panel de pantalla completa para procesos complejos.

### 10.7 Gráficas e indicadores de avance

- Usar naranja para destacar la serie o proyecto seleccionado; colores neutrales para referencia y semánticos solo si hay significado real.
- Comparaciones con escalas coherentes, unidades y periodo identificados.
- Etiquetas cercanas a datos relevantes, tabla equivalente o acceso al detalle cuando sea posible.
- No depender del color para distinguir series: añadir leyendas, marcadores o patrones.
- No representar un valor faltante como cero.
- Porcentajes acompañados por su base cuando sea relevante: avance físico, financiero u otra métrica definida.
- Sin gráficas 3D, medidores decorativos ni ejes engañosos.

## 11. Estados de datos y conectividad

El motor offline, conflictos y políticas de permisos son definidos en las guías 06–08. La UI debe comunicar lo que el sistema confirme realmente.

| Estado de interfaz | Presentación propuesta | Acción |
| --- | --- | --- |
| Cargando | Skeleton con geometría similar al contenido o indicador breve. | Esperar, cancelar si corresponde. |
| Sin registros | Mensaje claro y acción contextual autorizada. | Crear o consultar ayuda, si corresponde. |
| Sin resultados | Indicar filtros activos. | Limpiar filtros. |
| Error recuperable | Alerta con mensaje comprensible. | Reintentar. |
| Sin conexión | Indicador persistente y discreto, texto "Sin conexión". | Mostrar funciones disponibles localmente. |
| Guardado local | Confirmación "Guardado en este dispositivo". | Consultar estado de sincronización. |
| Pendiente de sincronizar | Icono de sincronización y etiqueta "Pendiente de sincronizar". | Revisar cola si está disponible. |
| Sincronizando | Indicador de proceso. | No duplicar el registro. |
| Sincronizado | Confirmación y hora de última sincronización si se conoce. | Continuar. |
| Conflicto | Alerta visible y explicación de que se necesita revisión. | Abrir resolución según reglas vigentes. |
| Sin permiso | Explicación neutral, sin datos no autorizados. | Regresar o solicitar acceso según flujo. |

Reglas especiales:

- No confundir la disponibilidad de Internet con el éxito de sincronización.
- No indicar "Guardado en la nube" cuando solo existe persistencia local.
- No borrar, sobrescribir o resolver conflictos silenciosamente desde la UI.
- Mostrar el estado por registro cuando importe al usuario; el indicador global puede resumir pendientes, no sustituirlos.
- Si una acción no está disponible offline, explicar motivo y alternativa; no simular que se realizó.
- Si los datos pueden estar desactualizados, indicar última actualización conocida.
- Diferenciar explícitamente conflictos de sincronización de estados financieros o de aprobación.

## 12. Iconografía e imágenes

### Iconos

Recomendación: usar una biblioteca consistente de iconos lineales, por ejemplo Lucide o equivalente, sin mezclar estilos. Validar la biblioteca y licencia antes de integrarla.

- Retícula base de 24 × 24.
- Grosor visual aproximado de 1.75–2 px en iconos de 24 px.
- 16 px en controles pequeños; 20–24 px en navegación; 24–32 px en estados informativos.
- Línea e icono en grafito o gris secundario por defecto; naranja para selección y acciones destacadas.
- Etiqueta textual para acciones no evidentes y nombre accesible para botones de icono.
- No usar emojis como iconografía de interfaz.

### Fotografía e ilustraciones

- Fotografías realistas de obras, materiales, maquinaria y personas usando equipo de protección adecuado al contexto.
- Preferir imágenes en marketing, acceso, ayuda y capacitación; en pantallas transaccionales solo si aportan información.
- No utilizar imágenes de proyectos reales sin autorización.
- Evitar ilustraciones infantiles, cascos decorativos repetidos, texturas metálicas invasivas y renders irrelevantes.
- Conservar proporciones; proporcionar texto alternativo útil para imágenes informativas.

## 13. Redacción y formatos

Voz cercana, profesional y directa. Utilizar verbos claros en botones: "Guardar", "Crear", "Ver detalle", "Reintentar".

Ejemplos de microcopy:

| Situación | Texto sugerido |
| --- | --- |
| Confirmación remota | "Registro guardado." |
| Confirmación local | "Guardado en este dispositivo. Se sincronizará cuando sea posible." |
| Error | "No fue posible guardar el registro. Intenta nuevamente." |
| Sin resultados | "No se encontraron registros con estos filtros." |
| Conflicto | "Este registro tiene cambios pendientes de revisión." |

- Locale propuesto: `es-MX`.
- Ejemplo de importe: `$125,450.00 MXN` cuando la moneda es México y es necesario desambiguarla.
- Fecha visible: `26/12/2026` o `26 dic 2026`; mantener el formato consistente según contexto.
- Hora y zona horaria según configuración funcional, sin asumir una zona para toda obra.
- Mostrar la moneda efectiva y la unidad de medida correspondiente.
- Usar dos decimales mostrados solo cuando la regla aplicable a la moneda o cálculo lo indique. La presentación no determina la precisión almacenada ni el redondeo financiero.
- No convertir, recalcular ni inferir impuestos desde el formato visual.

## 14. Tokens de implementación

Referencia CSS portable para una eventual implementación web. En móvil, mapear los mismos valores al sistema de tema de la tecnología seleccionada.

```css
:root {
  color-scheme: light;

  --cc-brand-orange: #f58220;
  --cc-brand-graphite: #222a32;
  --cc-brand-steel: #64748b;
  --cc-brand-concrete: #f5f5f5;

  --cc-bg: var(--cc-brand-concrete);
  --cc-surface: #ffffff;
  --cc-surface-subtle: #f8fafc;

  --cc-text: var(--cc-brand-graphite);
  --cc-text-secondary: #475569;
  --cc-text-muted: var(--cc-brand-steel);
  --cc-border: #dce2e8;
  --cc-control-border: #64748b;

  --cc-primary: var(--cc-brand-orange);
  --cc-on-primary: var(--cc-brand-graphite);
  --cc-primary-hover: #f9a34f;
  --cc-primary-pressed: #e87512;
  --cc-link: #9a4100;
  --cc-focus: #9a4100;

  --cc-nav-bg: var(--cc-brand-graphite);
  --cc-nav-text: #ffffff;
  --cc-nav-muted: #a0aec0;

  --cc-success-bg: #dcfce7;
  --cc-success-text: #166534;
  --cc-warning-bg: #fef3c7;
  --cc-warning-text: #92400e;
  --cc-error-bg: #fee2e2;
  --cc-error-text: #991b1b;
  --cc-info-bg: #dbeafe;
  --cc-info-text: #1d4ed8;
  --cc-neutral-bg: #e2e8f0;
  --cc-neutral-text: #475569;

  --cc-font: "Inter", system-ui, -apple-system, BlinkMacSystemFont,
    "Segoe UI", sans-serif;
  --cc-font-size: 1rem;

  --cc-space-1: 0.25rem;
  --cc-space-2: 0.5rem;
  --cc-space-3: 0.75rem;
  --cc-space-4: 1rem;
  --cc-space-5: 1.25rem;
  --cc-space-6: 1.5rem;
  --cc-space-8: 2rem;
  --cc-space-10: 2.5rem;
  --cc-space-12: 3rem;
  --cc-space-16: 4rem;

  --cc-radius-control: 8px;
  --cc-radius-card: 12px;
  --cc-radius-panel: 16px;
  --cc-radius-badge: 999px;

  --cc-shadow-card: 0 2px 8px rgba(34, 42, 50, 0.06);
  --cc-shadow-overlay: 0 12px 32px rgba(34, 42, 50, 0.14);
  --cc-transition-fast: 120ms;
  --cc-transition-normal: 180ms;
}

.cc-button-primary {
  background-color: var(--cc-primary);
  color: var(--cc-on-primary);
  border-radius: var(--cc-radius-control);
  min-height: 44px;
  padding: var(--cc-space-2) var(--cc-space-4);
  border: 1px solid transparent;
  font: 600 1rem/1.4 var(--cc-font);
  cursor: pointer;
}

.cc-button-primary:not(:disabled):hover {
  background-color: var(--cc-primary-hover);
}

.cc-button-primary:not(:disabled):active {
  background-color: var(--cc-primary-pressed);
}

.cc-button-primary:disabled {
  background-color: var(--cc-neutral-bg);
  color: var(--cc-neutral-text);
  cursor: not-allowed;
}

:where(button, a, input, select, textarea, [tabindex]):focus-visible {
  outline: 3px solid var(--cc-focus);
  outline-offset: 3px;
}

.cc-nav :focus-visible {
  outline-color: var(--cc-brand-orange);
}

.cc-money {
  text-align: right;
  font-variant-numeric: tabular-nums;
}

@media (max-width: 639px) {
  .cc-button-primary { min-height: 48px; }
}

@media (prefers-reduced-motion: reduce) {
  :root {
    --cc-transition-fast: 0ms;
    --cc-transition-normal: 0ms;
  }
}
```

Los tokens deben centralizarse en una única fuente por plataforma. Los colores y tamaños no se deben duplicar en cada pantalla; los ejemplos CSS son orientativos, no código integral de producción.

## 15. Accesibilidad y movimiento

- Navegación completa mediante teclado en web y tecnologías asistivas en web/móvil.
- HTML semántico o controles equivalentes nativos; encabezados jerárquicos, etiquetas asociadas y nombres accesibles.
- Foco visible y orden lógico; retorno del foco al cerrar un diálogo.
- Estados dinámicos comunicados por mecanismos accesibles apropiados, sin saturar anuncios.
- Respetar preferencias de movimiento reducido.
- Microinteracciones de 120–180 ms cuando aporten comprensión. No incluir animaciones ornamentales continuas ni retrasar operaciones.
- No depender de gestos precisos, iconos aislados, color, hover o sonido como único canal.
- Validar contraseña, seguridad de datos y visibilidad de información según el diseño funcional y las reglas de seguridad.

Objetivo de proyecto: conformidad WCAG 2.2 AA en las vistas web aplicables y equivalentes de accesibilidad en móvil. La conformidad debe comprobarse sobre el producto implementado; este documento no es una certificación.

## 16. Criterios de aceptación de diseño

Antes de dar por terminada una pantalla o componente:

- [ ] Usa nombre, colores, tipografía, tokens y componentes del sistema.
- [ ] Las rutas, Screen ID, campos, cálculos, flujos y permisos coinciden con las guías vigentes.
- [ ] La jerarquía es legible y la acción principal es fácil de identificar.
- [ ] Los importes tienen moneda, cantidades tienen unidad y estados tienen etiqueta.
- [ ] Se validan los casos de carga, vacío, error, éxito y falta de permisos aplicables.
- [ ] Si opera offline, distingue guardado local, pendientes, sincronización y conflictos.
- [ ] Se prueba en 320, 360, 768, 1024 y 1440 px en web; en móvil, en tamaños equivalentes del framework, áreas seguras y escalado de texto.
- [ ] Texto, controles, foco y estados cumplen los objetivos de contraste.
- [ ] No existe pérdida de acciones al ampliar texto, navegar con teclado o usar lector de pantalla.
- [ ] Los botones y controles táctiles tienen área suficiente.
- [ ] Imágenes e iconos tienen nombres accesibles donde corresponde.
- [ ] Las acciones restringidas también son validadas por el backend; la UI no es frontera de seguridad.
- [ ] No aparecen datos ficticios en el entorno de producción ni se confunden con datos reales.
- [ ] La pantalla supera revisión visual de QA y aprobación del Product Owner cuando aplique.

## 17. Instrucciones para implementación asistida por IA

Al diseñar una nueva pantalla de ContruControl:

1. Leer primero las guías 01, 07, 08 y 09, así como el módulo correspondiente y este sistema de diseño.
2. Mantener el nombre exacto ContruControl, el concepto de marca y los tokens.
3. Priorizar una interfaz clara de producto SaaS profesional: fondo concreto, superficies blancas, grafito dominante y naranja reservado a interacción.
4. Reutilizar componentes antes de crear variantes nuevas.
5. No inventar estados, rutas, entidades, reglas, cifras financieras ni permisos.
6. Diseñar estados responsive, vacío, carga, error y offline cuando apliquen.
7. Usar ejemplos ficticios claramente identificados solo para prototipos.
8. Evitar adornos innecesarios y elementos que no ayuden al usuario.
9. Verificar accesibilidad y coherencia visual antes de entregar el resultado.
10. Si una guía y este documento entran en conflicto, registrar el desacuerdo y consultar al Product Owner.

## 18. Plan inicial de adopción

| Actividad propuesta | Resultado |
| --- | --- |
| Validar identidad y nombre | Aprobación de marca, paleta, eslogan y concepto. |
| Vectorizar logotipo | Máster y variantes para web, móvil e impresión. |
| Configurar tokens y tema | Fuente única de estilos alineada entre plataformas. |
| Crear componentes base | Botones, campos, navegación, tarjetas, tablas, estados y diálogos. |
| Preparar pantallas piloto | Acceso, dashboard y un flujo autorizado, con variantes web y móvil. |
| Ejecutar revisión de UX y accesibilidad | Ajustes y checklist de QA. |
| Documentar y versionar | Registro de cambios y ejemplos de uso. |

## 19. Decisiones y pendientes de validación

- **Confirmado por el contexto:** el producto corre en la nube y cuenta con app móvil; el README documenta una estrategia offline y 15 módulos funcionales.
- **Propuesta visual:** logotipo naranja industrial/grafito, eslogan, tipografía Inter, tema claro, iconografía lineal, retícula responsive y patrones aquí descritos.
- **Pendiente:** aprobación formal del logotipo y del eslogan; revisión legal del nombre; vectorización y exportación de activos; selección de tecnologías de frontend/móvil; validación de roles, navegación, Screen ID y flujos contra los documentos 01–12 y módulos; auditoría de accesibilidad sobre una aplicación real.
- El README y la propuesta de imagen de marca son las referencias disponibles para este borrador. No se han revisado el código existente ni los archivos de las guías y módulos que el README referencia.
- Las rutas de activos incluidas son propuestas; este documento no incorpora los logotipos ni crea esos archivos.

**Fin del documento.**
