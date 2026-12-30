# ContruControl

Aplicación web instalable para que constructoras pequeñas y medianas de México coticen, controlen la obra y cobren desde el teléfono, aun sin señal.

**Estado:** en construcción, sin versión de producción. El avance al día está en los [issues](https://github.com/Evertdan/ContruControl/issues): cada historia se cierra cuando todos sus criterios tienen prueba.

> **Todavía no la uses con dinero ni datos reales.** La prenómina paga las horas extra con la tarifa capturada, sin el doble ni el triple que pide la ley ([#455](https://github.com/Evertdan/ContruControl/issues/455)). Faltan además los textos legales y la revisión de un contador y un abogado.

## Qué hace

| Área | Funciones |
| --- | --- |
| Clientes y cotizaciones | Catálogo de conceptos, plantillas, utilidad, PDF, enlace para que el cliente responda y conversión en obra |
| Obras | Presupuesto por partidas, avance, tareas, fotos y resumen de cuánto se gana |
| Finanzas | Gastos con autorización, ingresos, cuentas por cobrar y por pagar |
| Personal | Asistencia, adelantos, prenómina, recibos firmados y bitácora diaria |
| Estimaciones | Cobro del avance, amortización del anticipo y firmas de ambas partes |
| Suministro | Proveedores, precios, pedidos, entregas e inventario por bodega y obra |
| Equipos | Herramienta, renta, maquinaria, combustible, fallas y mantenimiento |
| Para toda la empresa | Inicio con lo importante, simulador de precios, reportes, avisos, búsqueda y cuatro roles |

En la obra se puede trabajar sin señal: lo capturado se guarda en el teléfono y se sube después. Algunas acciones, como firmar o autorizar, sí necesitan conexión.

## Iniciar en tu computadora

Necesitas Node 24 o posterior, Docker y Bash.

**1. Descarga el proyecto e instala las dependencias.**

```bash
git clone https://github.com/Evertdan/ContruControl.git
cd ContruControl
npm ci
git config core.hooksPath .githooks
```

**2. Inicia la base de datos y un buzón de correo local.**

```bash
docker run -d --name contrucontrol-db -e POSTGRES_PASSWORD=local -p 127.0.0.1:5432:5432 postgres:16
docker run -d --name contrucontrol-correo -p 127.0.0.1:1025:1025 -p 127.0.0.1:8025:8025 axllent/mailpit
until docker exec contrucontrol-db pg_isready -h 127.0.0.1 -U postgres; do sleep 1; done
```

**3. Crea los dos usuarios de la base.** `cc_admin` aplica las migraciones; `cc_app` atiende la aplicación y solo ve los datos de la empresa abierta.

```bash
docker exec -i contrucontrol-db psql -U postgres -v ON_ERROR_STOP=1 <<'SQL'
create role cc_admin login password 'local' nosuperuser nobypassrls;
create role cc_app login password 'local' nosuperuser nobypassrls;
create database contrucontrol owner cc_admin;
\c contrucontrol
grant usage on schema public to cc_app;
alter default privileges for role cc_admin in schema public grant select, insert, update, delete on tables to cc_app;
alter default privileges for role cc_admin in schema public grant usage, select on sequences to cc_app;
SQL
```

**4. Escribe la configuración.** Git ignora `.env.local`.

```bash
cat > .env.local <<ENV
DATABASE_URL=postgresql://cc_app:local@127.0.0.1:5432/contrucontrol
DATABASE_ADMIN_URL=postgresql://cc_admin:local@127.0.0.1:5432/contrucontrol
BETTER_AUTH_SECRET=$(openssl rand -hex 32)
APP_URL=http://localhost:3000
SMTP_URL=smtp://127.0.0.1:1025
MAIL_FROM=ContruControl <no-responder@ejemplo.test>
ENV
```

**5. Prepara las tablas e inicia.**

```bash
npm run db:migrate
DEMO_DATA=yes npm run db:seed
npm run dev
```

Abre <http://localhost:3000/crear-cuenta>. El código de verificación llega al buzón local, en <http://localhost:8025>. El comando `db:seed` también muestra el enlace de una cotización de ejemplo.

`npm run dev` agrega un bloque de Next.js a `AGENTS.md`. No lo incluyas en tu commit: descártalo con `git restore AGENTS.md`.

Las fotos y los archivos necesitan un almacén compatible con S3. Sus variables, las de los avisos en el teléfono y las demás están en la [guía 12](docs/12-entorno-y-despliegue.md#variables).

## Probar

| Comando | Comprueba |
| --- | --- |
| `npm run lint` | Estilo y límites entre capas |
| `npm run typecheck` | Tipos |
| `npm run test` | Reglas y cálculos |
| `npm run test:integration` | API y permisos con PostgreSQL desechable |
| `npm run test:e2e` | Pantallas en tamaño de teléfono y escritorio |
| `npm run test:journeys` | Recorridos completos, después de `npm run build` |
| `scripts/verify.sh` | Todo lo anterior, más enlaces, cobertura, dependencias y secretos. Exige que no haya cambios sin commit |

## Cómo está hecho

Next.js y React con TypeScript, PostgreSQL con Drizzle y Better Auth para el acceso. Es un solo despliegue con límites entre módulos, explicado en la [guía de arquitectura](docs/02-arquitectura.md).

| Carpeta | Contiene |
| --- | --- |
| `app/` | Pantallas y rutas de la API |
| `components/` | Componentes compartidos |
| `core/` | Reglas de cálculo y casos de uso, por módulo |
| `db/` | Consultas y migraciones |
| `lib/` | Trabajo sin conexión y configuración del servidor |
| `tests/` | Integración, pantallas y recorridos |
| `infra/lab/` | Laboratorio: despliegue, respaldo y pruebas en Android |
| `odd/tasks/` | Especificación y bitácora de cada historia |

## Colaborar

Lee primero las [reglas para agentes](AGENTS.md), que también valen para personas. En resumen:

1. Toma un issue con `status:approved`, sin dependencias abiertas y sin nadie asignado.
2. Trabaja en tu propia rama, con la prueba antes que el cambio y hasta 400 líneas por PR.
3. Ejecuta `scripts/verify.sh`. Si cambia la aplicación, pruébala también en el laboratorio y revisa las capturas.
4. Sube solo lo probado. El gancho `pre-push` bloquea lo demás.

El repositorio es público: no subas secretos, direcciones internas ni datos reales.

## Documentos

| Documento | Consúltalo para |
| --- | --- |
| [01 Producto y alcance](docs/01-producto-y-alcance.md) | Usuarios, límites, glosario y metas |
| [02 Arquitectura](docs/02-arquitectura.md) | Organizar código y entender decisiones |
| [03 Modelo de datos](docs/03-modelo-de-datos.md) | Crear tablas y migraciones |
| [04 Reglas de cálculo](docs/04-reglas-de-calculo.md) | Cualquier importe, con código de referencia |
| [05 Contrato de API](docs/05-contrato-api.md) | Rutas, errores y ejemplos |
| [06 Sincronización sin conexión](docs/06-sincronizacion-offline.md) | Motor offline y conflictos |
| [07 Permisos y seguridad](docs/07-permisos-y-seguridad.md) | Qué puede hacer cada rol |
| [08 Estados y flujos](docs/08-estados-y-flujos.md) | Transiciones y avisos |
| [09 Interfaz](docs/09-interfaz.md) | Navegación, estados y textos |
| [10 Plan Scrum y backlog](docs/10-plan-scrum-y-backlog.md) | Historias y sprints |
| [11 Pruebas](docs/11-pruebas.md) | Qué debe pasar para integrar |
| [12 Entorno y despliegue](docs/12-entorno-y-despliegue.md) | Ambientes, variables y publicación |
| [13 PRs por historia](docs/13-prs-por-historia.md) | Qué debe entregar cada PR |
| [decisiones/](docs/decisiones/) | Qué se decidió, por qué y qué falta confirmar |
| [Sistema de diseño](design.md) | Colores, tipografía, componentes y tokens |
| [maquetado/](docs/maquetado/index.html) | Las 321 pantallas de app y web |
| [modulos/](docs/modulos/) | Los 15 módulos originales y el análisis de mercado |

### Si dos documentos se contradicen

1. Mandan las guías 01 a 12. Para lo visual (color, tipografía, espaciado) manda `design.md`.
2. Después, la nota "Vigente" al inicio de cada módulo.
3. Después, el maquetado: distribución, textos y navegación de cada pantalla. Sus importes son ejemplos.
4. Al final, el texto original del módulo.

Una pantalla nunca cambia una regla de cálculo, un permiso o un estado. Una contradicción dentro de las guías se consulta con el Product Owner y se corrige en la misma propuesta de cambio.

## Falta antes de usarla con clientes

| Tema | Quién | Historia |
| --- | --- | --- |
| Pago legal de horas extra, descansos y festivos | Desarrollo y contador | [#455](https://github.com/Evertdan/ContruControl/issues/455) |
| IVA por obra e IVA que no se recupera | Desarrollo y contador | [#456](https://github.com/Evertdan/ContruControl/issues/456), [#457](https://github.com/Evertdan/ContruControl/issues/457) |
| Retención de ISR en los cobros | Desarrollo y contador | [#458](https://github.com/Evertdan/ContruControl/issues/458) |
| Términos, aviso de privacidad y conservación de datos | Abogado | [#7](https://github.com/Evertdan/ContruControl/issues/7), [#75](https://github.com/Evertdan/ContruControl/issues/75) |
| Ambiente de producción y copias fuera del servidor | Desarrollo | [#3](https://github.com/Evertdan/ContruControl/issues/3) |
| Cobro de la suscripción | Desarrollo | [#57](https://github.com/Evertdan/ContruControl/issues/57) |
| Prueba con una constructora | Product Owner | [#89](https://github.com/Evertdan/ContruControl/issues/89) |
