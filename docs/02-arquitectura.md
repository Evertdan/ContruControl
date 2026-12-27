# 02. Arquitectura

Monolito modular en Next.js. Un solo despliegue, un solo esquema y límites claros entre módulos.

```mermaid
flowchart LR
  subgraph Telefono[Teléfono o navegador]
    UI[Pantallas React] --> Q[React Query y Zustand]
    UI --> L[(IndexedDB)]
    L --> S[Cola de sincronización]
    SW[Service worker] --> UI
  end
  Q -->|HTTPS| API
  S -->|HTTPS| API
  subgraph Servidor[Next.js]
    API[Rutas de API] --> G[Sesión, empresa y permisos]
    G --> C[Casos de uso]
    C --> R[Repositorios Drizzle]
  end
  R --> DB[(PostgreSQL)]
  C --> J[Tareas en segundo plano]
  J --> PDF[PDF y avisos]
  UI -->|URL firmada| F[(Archivos privados)]
  J --> F
  API <--> K[Better Auth, dentro de la app]
  API <--> P[Proveedor de cobros]
```

## Capas

| Capa | Carpeta | Puede usar | No puede |
| --- | --- | --- | --- |
| Pantalla | `app/`, `components/` | API, almacenamiento local y reglas de dominio | Consultar la base |
| Ruta | `app/api/` | Validación, permisos y casos de uso | Contener reglas de negocio |
| Aplicación | `core/<módulo>/application/` | Dominio y repositorios | Conocer HTTP |
| Dominio | `core/<módulo>/domain/` | Nada externo | Leer reloj, red o base |
| Datos | `db/` | Drizzle | Decidir permisos |

```
contrucontrol/
├── app/                  # pantallas y API
├── components/           # componentes por módulo y ui/
├── core/
│   ├── shared/           # dinero, fechas, permisos, errores
│   ├── quotes/ projects/ finance/ personnel/ ...
│   │   ├── domain/       # reglas puras y sus pruebas
│   │   └── application/  # casos de uso
├── db/schema/            # tablas y migraciones
├── lib/offline/          # IndexedDB, cola y descarga
├── lib/server/           # configuración del servidor
└── tests/                # integración y extremo a extremo
```

`lib/server/` guarda la configuración del servidor. ESLint rechaza cualquier dependencia que no permita esta tabla y todo archivo fuera de estas carpetas.

Un módulo usa otro solo por sus casos de uso públicos. Por ejemplo, Suministro pide a Finanzas crear una cuenta por pagar; nunca escribe en su tabla.

## Recorrido de una petición

1. La sesión de Better Auth identifica a la persona y la empresa activa.
2. `getAuthContext` busca la membresía en `team_members`. Sin empresa: `409 NO_ACTIVE_ORGANIZATION`. Sin membresía activa: `403`.
3. Se abre la transacción y se fija `app.organization_id`.
4. `authorize(contexto, acción, proyecto)` revisa rol y asignación.
5. Zod valida el cuerpo. Campos desconocidos se rechazan.
6. El caso de uso aplica reglas, guarda, escribe auditoría y `change_log`.
7. La respuesta se arma con un DTO por rol. Un campo prohibido no se envía.

## Tareas en segundo plano

PDF, miniaturas, correos y avisos se ejecutan fuera de la petición. La tarea se guarda en la misma transacción que la originó, para que no se pierda si algo falla. Se reintenta 5 veces con espera creciente y toda tarea puede repetirse sin duplicar efectos.

La cola es `pg-boss`: vive en el mismo PostgreSQL, en el esquema `pgboss`, y la atiende el proceso de la app.

- `addTask(tx, nombre, datos)` guarda la tarea en la transacción del dato. Solo lleva identificadores.
- Cada tarea nueva se declara en `db/tasks.ts` y su trabajo se registra en `core/tasks/application/start-tasks.ts`.
- El trabajo hace primero lo lento y después llama a `save` con sus cambios. Se guardan junto con el fin de la tarea; por eso repetirla no duplica nada. Lo que ocurra fuera de la base, como enviar un correo, debe poder repetirse.
- Las esperas entre intentos son de unos 30 segundos, 1, 2, 4 y 8 minutos. Un intento de más de 4 minutos se abandona. Si la app se cierra a la mitad, por ejemplo al publicar, la tarea se repite unos 5 minutos después.

## Decisiones

| Decisión | Alternativa descartada | Por qué |
| --- | --- | --- |
| Monolito modular | Microservicios | Un desarrollador y transacciones que cruzan módulos |
| Better Auth dentro de la app | Clerk u otro servicio externo | No depende de terceros y los usuarios viven en nuestra base; [decisión 0003](decisiones/0003-acceso-propio-con-better-auth.md) |
| Rol en base propia | Rol dentro de la sesión | Permite permisos por proyecto y revocar en la siguiente petición |
| PostgreSQL 16 | SQLite | Aislamiento por fila y tipos decimales; no hay datos previos que migrar |
| Cola propia con IndexedDB | Motor de sincronización externo | Pocas operaciones offline y reglas en servidor |
| App web instalable | Nativa | Un solo código. Se acepta que iOS sincronice solo con la app abierta |
| Compartir desde el teléfono | API de WhatsApp Business | Sin costo por mensaje ni aprobación de plantillas |

Cada cambio a esta tabla se registra en `docs/decisiones/NNNN-titulo.md` con contexto, decisión y consecuencias.
