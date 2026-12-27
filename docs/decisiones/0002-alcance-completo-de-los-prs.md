# 0002. Alcance completo de los PRs

**Fecha:** 27 de diciembre de 2026. **Estado:** aplicada; el Product Owner puede cambiar cualquier punto.

## Contexto

Se comparó el backlog con las 321 pantallas, los 15 módulos y las guías 01 a 12. Había pantallas y rutas sin historia, reglas que ningún criterio mencionaba y dependencias en orden inverso.

## Decisiones

- El backlog pasa de 71 a 82 historias. Cada pantalla, ruta y tabla tiene una historia y un PR en [cobertura.tsv](../cobertura.tsv).
- Las guías mandan sobre el maquetado. La tabla siguiente resuelve los choques encontrados.

| Tema | Decisión |
| --- | --- |
| Avisos | Se agregan "Cotización respondida" y "Gasto autorizado", que el maquetado ya muestra |
| Rechazo de cotización | El motivo se guarda en `quotes.decision_reason` |
| Convertir en obra | Se agrega el campo de ubicación, que es obligatorio |
| Capturas en otro teléfono | No se muestra cuántas faltan por subir: el servidor no puede saberlo. Se avisa que podrían perderse |
| Cerrar una sesión a distancia | Solo cierra el acceso. Los datos locales se borran al revocar a la persona |
| Fotos | Hasta 20 por bitácora y 10 en los demás registros |
| PDF y XML | Se adjuntan como comprobante, hasta 10 MB. Leer el XML queda después del lanzamiento |
| Métodos de pago | Todas las pantallas ofrecen los cinco del modelo |
| Prenómina cerrada | No se reabre: se cancela si no tiene firmas ni pagos, o se ajusta en el siguiente periodo |
| Obra suspendida | Acepta gastos con fecha anterior a la suspensión; rechaza los posteriores |
| Menú del residente | Incluye Obras y Proveedores, como permite la guía 07 |
| Registro web | Incluye teléfono, términos y aviso de privacidad, igual que en la app |
| Cotizador | Cuatro pasos y una pantalla final de envío; cuatro plantillas iniciales |
| PDF de cotización | Muestra el RFC cuando la empresa lo capturó |
| Pedidos | Cada renglón para una obra pide su partida |
| Existencia inicial | Se registra como ajuste, no como dato editable |
| Quién lleva un traslado | Se guarda en la nota del movimiento |
| Baja de herramienta | App y web usan la misma lista de motivos; la pérdida no genera un gasto |
| Clima | Se agrega la opción "Extremo" |
| Idioma | v1 solo en español |

## Dependencias corregidas

- El almacén de archivos y las tareas en segundo plano pasan al Sprint 1 (CC-108): los usan el logo y el PDF.
- El registro de cambios nace con los permisos (CC-103), antes de los datos comerciales.
- Los materiales y las bodegas se crean antes que los pedidos (CC-1102 y CC-1103).
- Las cuentas por pagar (CC-1105) van después de la recepción que las origina (CC-1201).

## Fuera de v1, por confirmar

No tienen pantalla o regla de cálculo. El Product Owner puede incorporarlos: tema oscuro, zona horaria por persona, proyección de flujo, analítica global, reportes programados y botón para notificar al residente.

## Pantallas por diseñar

Se suman a las cinco de la [decisión 0001](0001-correcciones-previas-al-desarrollo.md): tamaño de escritorio de la bienvenida y la ayuda, crear plantilla propia, y el campo de ubicación al convertir una cotización.
