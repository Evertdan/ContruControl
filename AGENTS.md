# Reglas para agentes

ContruControl se construye por historias, con varios agentes a la vez. El backlog vive en los issues y en el tablero [ContruControl · Scrum](https://github.com/users/Evertdan/projects/7). El tablero es privado: si no tienes acceso, asígnate el issue y comenta ahí cada cambio de estado.

## Regla principal: solo se sube lo probado

1. Haz commit de todo.
2. Ejecuta `scripts/verify.sh`. Si algo falla, corrígelo; no lo subas para que lo revise la CI.
3. Si cambia la app, ejecuta `infra/lab/check.sh --publish /ruta ...` con cada pantalla del PR. La despliega en el laboratorio, la abre en un Android y en escritorio, y guarda las capturas.
4. Mira las capturas y compáralas con el maquetado. Si algo no coincide, corrígelo y repite desde el paso 1.
5. Sube la rama. El gancho `pre-push` bloquea contenido que no pasó la verificación o el laboratorio.
6. Pega en el PR las líneas `Árbol probado` y `Laboratorio`, las capturas y la tabla de evidencia.

Cualquier commit nuevo o rebase que cambie el contenido obliga a probar de nuevo. Está prohibido usar `--no-verify`, desactivar pruebas para que pasen, inventar evidencia o abrir borradores sin probar.

Activa el gancho una vez por clon: `git config core.hooksPath .githooks`.

## Tomar una historia

Solo puedes tomar un issue que cumpla todo esto:

- Tiene `status:approved`. Esa etiqueta la pone el Product Owner, nunca un agente.
- No tiene dependencias abiertas en **Blocked by**.
- No tiene persona ni agente asignado.

Después:

1. Asígnate el issue, escribe tu nombre en el campo **Agente** y pásalo a **En curso**.
2. Crea tu propia carpeta: `git worktree add ../cc-303 -b feat/cc-303-1-formulas origin/main`.
3. Lee el issue, sus referencias y `odd/tasks/` antes de escribir código.
4. Trabaja una sola historia a la vez. Si queda bloqueada, comenta la causa en el issue.

## Trabajar con ODD

1. **Explora** el código y las guías de la historia.
2. **Especifica.** Si la historia tiene más de un PR, crea `odd/tasks/cc-303.md` con `Specs`, `Tasks` y `Log`; una tarea por PR.
3. **Prueba primero.** Escribe la prueba de cada criterio, observa que falla y después implementa.
4. **Verifica** con `scripts/verify.sh`.
5. **Registra** en el documento qué se probó y qué falta.

Si una guía contradice a otra o falta una regla de negocio, pregunta en el issue con la etiqueta `needs:decision`. No elijas por tu cuenta: sigue con lo que no dependa de esa respuesta.

## Entregar completo

Cada issue trae el alcance de cada PR: pantallas, rutas, tablas, estados y reglas. También está en [docs/13](docs/13-prs-por-historia.md).

- Un PR está completo cuando construye **todos** los elementos de su lista, con sus estados de carga, vacío, error y sin conexión.
- Compara cada pantalla con su imagen del maquetado, en la medida de teléfono o escritorio que le corresponde.
- Si algo no se puede entregar, no lo omitas: comenta el motivo en el issue y espera una decisión.
- El último PR usa `Closes #N` solo si todas las casillas del issue tienen prueba.
- Si agregas una pantalla, tabla o ruta, asígnala en `docs/cobertura.tsv`; la verificación falla si queda sin dueño.

## Pull requests

- **Rama:** `tipo/cc-303-1-formulas`, donde `1` es la posición en el stack.
- **Commits y título:** Conventional Commits, por ejemplo `feat(quotes): calcula la utilidad sobre el costo`. Sin firmas ni atribución de IA.
- **Tamaño:** hasta 400 líneas, sumando altas y bajas. No cuentan `package-lock.json`, `docs/maquetado/`, los snapshots ni `db/migrations/meta/`. Solo el Product Owner concede `size:exception`. Las pruebas van con el código que comprueban.
- **Issue:** `Part of #N`; el último PR de la historia usa `Closes #N`.
- **Etiqueta:** exactamente una `type:*`.
- **Fusión:** la decide el Product Owner. El 27 de diciembre de 2026 autorizó al agente del loop a aprobar historias y a unir sus PRs cuando pasaron la verificación, el laboratorio y los controles de GitHub. No incluye producción ni `size:exception`.

### Cerrar una historia

El último PR usa `Closes #N`. Después de unirlo:

1. Marca las casillas del issue y enlaza en un comentario el PR que cumple cada criterio.
2. Comprueba que el issue quedó cerrado. Si falta un PR o un criterio, sigue abierto.
3. Pasa el issue y sus PRs a **Terminada** en el tablero.
4. Borra las ramas ya unidas y confirma que `main` está en verde.

### Historias con varios PRs

Un stack es una fila: cada PR parte del anterior y se fusiona de abajo hacia arriba. Un solo agente se encarga de todo el stack.

```bash
gh stack init --base main feat/cc-303-1-formulas
# commit y scripts/verify.sh
gh stack add feat/cc-303-2-api
# commit y scripts/verify.sh
gh stack submit --auto
```

Si corriges un PR de abajo, ejecuta `gh stack rebase`, vuelve a probar cada rama afectada, usa `gh stack push` y actualiza su evidencia. Requiere GitHub CLI 2.90 o posterior y `gh extension install github/gh-stack`.

## Trabajo en paralelo

- **Sprint 0:** un solo agente, porque todo depende de esa base.
- **Desde el Sprint 1:** dos agentes en historias independientes. Se amplía a tres o cuatro solo si hay pocos conflictos.
- **Migraciones, permisos y utilidades compartidas:** un agente a la vez. Avisa en el issue antes de tocarlas.

## Riesgo alto

Los issues con `risk:high` tocan dinero, datos, permisos, sincronización o despliegue. Antes de pedir revisión, otro agente que no escribió el cambio comprueba los criterios. La aprobación siempre es humana.

El repositorio es público: no subas secretos, direcciones internas ni datos reales de clientes o trabajadores.

## Dónde consultar

Las guías `docs/01` a `docs/12` mandan sobre los módulos y el maquetado. El orden completo está en [README](README.md), y las decisiones, en [docs/decisiones](docs/decisiones/).
