# Preparar GitHub para trabajo Scrum con varios agentes

Objetivo: que el plan, sus reglas y sus PRs vivan en GitHub. Issue: CC-000.
Entrega: stack de tres PRs hacia `main`. Pruebas: `scripts/verify.sh`.

## Specs

- **S1.** "primero arma todo el plan los pr y todo en e proyect de github": las 71 historias existen como issues, con sprint, puntos, dependencias, riesgo y PRs previstos, dentro de un proyecto.
- **S2.** "usando odd": las reglas para agentes siguen el flujo ODD.
- **S3.** "enfatisando que solo se suven pr probados": el contenido sin probar no se puede subir con el gancho activo, y un PR sin evidencia vigente no pasa el control.
- **S4.** "quiero nuevo es desde cero": el proyecto de GitHub es nuevo; no se reutiliza ninguno anterior.
- **S5.** "mutiples agentes lo trabajen estilo scrum": está definido cómo tomar, bloquear, revisar y terminar una historia.
- **S6.** "que los pr contemplen toda la documentacion y maquetado" y "que quien tome os pr los entrege completos y bien y que no falte nada del proyecto": cada pantalla, ruta, tabla, estado y regla tiene historia y PR, el issue la enumera y un control falla si algo queda sin asignar.

Supuesto: un PR se abre cuando existe código probado. Hasta entonces, los PRs previstos se listan en su issue.

## Tasks

- [x] **T1** (S3) Control de PR, gancho, verificación, CI y plantillas. Directo.
- [x] **T2** (S2, S5) `AGENTS.md`, `CLAUDE.md` y documentación. Directo.
- [x] **T3** (S1, S4) Etiquetas, sprints, issues, dependencias y proyecto. Directo.
- [x] **T4** (S3) Protección de `main` y detección de secretos. Directo.
- [x] **T5** (S3) Corregir los huecos que encontró la revisión nativa. Directo.
- [x] **T6** (S3) Ejecutar el control desde `main` y cerrar las observaciones de la segunda revisión. Directo.
- [x] **T7** (S1, S6) Auditar documentación y maquetado, y asignar cada elemento a una historia y un PR. Cinco exploradores de solo lectura; escritura directa.
- [ ] **T8** (S1, S6) Actualizar issues, dependencias y tablero con el alcance completo. Directo.

## Log

- **L1** (2026-12-27) Pedido original: "si primero arma todo el plan los pr y todo en e proyect de github usando odd y enfatisando que solo se suven pr probados".
- **L2** (2026-12-27) Corrección: "quiero nuevo es desde cero".
- **L3** T1: 15 pruebas del control pasan. El gancho bloqueó una rama sin probar, la dejó pasar después de `scripts/verify.sh` y volvió a bloquearla tras un commit nuevo.
- **L4** Límite conocido: `--no-verify` salta el gancho local. La segunda barrera es la CI, que vuelve a ejecutar todo y compara el árbol probado.
- **L5** Pendiente del Product Owner: una identidad separada para los agentes. GitHub no permite aprobar un PR propio, por lo que aún no se puede exigir una aprobación.
- **L6** T3: 72 issues (71 historias y CC-000), 15 sprints, 286 puntos, 104 dependencias y 142 PRs previstos en <https://github.com/users/Evertdan/projects/7>. Se comprobaron los totales leyendo el proyecto.
- **L7** T4: `main` exige PR y los controles `pr-policy` y `verify`; no admite borrado ni reescritura. La detección de secretos y el bloqueo al subir están activos.
- **L8** Prueba en GitHub: un PR sin evidencia quedó en rojo y volvió a verde al restaurarla.
- **L9** Revisión nativa de T1 a T4: aprobada con observaciones no bloqueantes. T5 corrige nueve de ellas: un commit hecho durante las pruebas quedaba como probado, y se aceptaban una tabla de evidencia vacía o un issue citado dentro de un comentario. Seis pruebas fallaron antes del cambio.
- **L10** Pendiente después de unir el stack: `pr-policy` ejecuta el script del propio PR, así que un PR podría debilitar su control. Hay que ejecutarlo desde `main`, y eso solo es posible cuando `main` ya lo contenga.
- **L11** (2026-12-27) Pedido: "cuando termine la revision une los prs y da uba segunda revision para que los pr contemplen toda la documentacion y maquetado". #21, #24 y #76 se unieron a `main` con la CI en verde.
- **L12** (2026-12-27) Pedido: "todo suvelo a github para que quien tome os pr los entrege completos y bien y que no falte nada del proyecto".
- **L13** T6: `pr-rules` usa `pull_request_target`, toma el flujo y el script de `main` y nunca ejecuta código del PR. Al unirse, reemplaza a `pr-policy` como control obligatorio. Tres pruebas fallaron antes del cambio.
- **L14** Revisión nativa del #77: encontró que una evidencia guardada desde la web de GitHub se rechazaba. Se reprodujo, se corrigió y se aprobó antes de unirlo.
- **L15** T7: 1,097 elementos revisados. El backlog pasa de 71 a 82 historias, de 286 a 324 puntos y de 142 a 174 PRs. Se corrigieron cuatro dependencias invertidas; ver la decisión 0002.
- **L16** `pr-rules` nunca arrancó: GitHub bloquea `pull_request_target` en repositorios públicos. Se retiró sin relajar esa protección. `pr-policy` ejecuta ahora el script de `main`; un cambio al propio archivo del flujo lo revisa la persona que une.
- **L17** El cambio se dividió en dos PRs: el control y los documentos. Los listados de alcance superan 400 líneas y necesitan `size:exception` del Product Owner.
