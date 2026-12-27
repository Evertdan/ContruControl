# ContruControl: documentación de desarrollo

Todo lo necesario para construir ContruControl: producto, arquitectura, datos, reglas, API, pruebas y backlog.

**Estado:** diseño listo para iniciar el Sprint 0. El proyecto se construye desde cero: no existe código previo, aunque algún módulo describa rutas de archivos.

## Por dónde empezar

1. [Producto y alcance](docs/01-producto-y-alcance.md): qué se construye y qué no.
2. [Arquitectura](docs/02-arquitectura.md): capas y decisiones.
3. [Plan Scrum y backlog](docs/10-plan-scrum-y-backlog.md): qué sigue. Inicia en "Primeros pasos".
4. [Reglas para agentes](AGENTS.md): cómo tomar una historia y subir un PR probado.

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
| [10 Plan Scrum y backlog](docs/10-plan-scrum-y-backlog.md) | 82 historias en 15 sprints |
| [11 Pruebas](docs/11-pruebas.md) | Qué debe pasar para integrar |
| [12 Entorno y despliegue](docs/12-entorno-y-despliegue.md) | Ambientes, variables y publicación |
| [13 PRs por historia](docs/13-prs-por-historia.md) | Qué debe entregar cada PR, sin omitir nada |
| [decisiones/](docs/decisiones/) | Qué se decidió, por qué y qué falta confirmar |
| [Sistema de diseño](design.md) | Colores, tipografía, componentes y tokens |
| [maquetado/](docs/maquetado/index.html) | Las 321 pantallas de app y web |
| [modulos/](docs/modulos/) | Los 15 módulos originales y el análisis de mercado |

## Si dos documentos se contradicen

1. Mandan las guías 01 a 12. Para lo visual (color, tipografía, espaciado) manda `design.md`.
2. Después, la nota "Vigente" al inicio de cada módulo.
3. Después, el maquetado: distribución, textos y navegación de cada pantalla. Sus importes son ejemplos.
4. Al final, el texto original del módulo.

Una pantalla nunca cambia una regla de cálculo, un permiso o un estado. Una contradicción dentro de las guías se consulta con el Product Owner y se corrige en la misma propuesta de cambio.

## Pendiente de confirmar

| Tema | Quién | Antes de |
| --- | --- | --- |
| Plantillas y costos iniciales | Constructora piloto | Sprint 3 |
| Acreditamiento de IVA en gastos | Contador | Sprint 6 |
| Horas extra | Contador | Sprint 8 |
| IVA en anticipos y amortización | Contador | Sprint 9 |
| Precios y días de gracia | Product Owner | Sprint 10 |
| Aviso de privacidad y conservación de datos | Abogado | Piloto con datos reales |
| Disponibilidad del nombre en el IMPI | Product Owner | Inversión en marca |
