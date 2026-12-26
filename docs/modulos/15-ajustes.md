# Módulo de Ajustes y Configuración

## Vigente: leer antes del documento original

**Historias:** CC-104, CC-106, CC-1002, CC-1004, CC-1405, en el [backlog](../10-plan-scrum-y-backlog.md).

Donde el original difiera, manda esto:

- Planes: Independiente $399, Constructora $1,199 y Empresa $2,999 al mes más IVA, con 30 días de prueba. Son una hipótesis por validar.
- Agrega los límites de aprobación por empresa.
- Solo el Admin edita empresa, usuarios y plan.

General: aplican la [matriz de permisos](../07-permisos-y-seguridad.md), el [modelo de datos](../03-modelo-de-datos.md) y el [contrato de API](../05-contrato-api.md) vigentes. Las menciones a "Implementado" no están verificadas contra el código.

---

*Desde aquí, el documento original sin cambios.*

**Estado:** Especificado, sin código. Las rutas de archivos y los esquemas SQLite de este documento son antecedentes, no código existente
**Rutas:** `/settings`
**Componentes:** `UserSettings`, `TeamManagement`, `OrganizationSettings`, `SubscriptionManagement`

---

## 1. Visión General

El módulo de ajustes permite configurar el perfil del usuario, preferencias de la aplicación, gestión de equipo, configuración de la empresa y administración de la suscripción.

> *"Aquí tengo ajustes. Un perfil de usuario, el nombre del usuario. Aquí empresa y documentos: si quiero agregar un logo, cuál es el nombre de la empresa, cuál es la moneda para los documentos, el texto encabezado que va a salir en todos los PDFs, texto de pie de página, de qué color queremos que nos ayuden los PDFs"*

---

## 2. Navegación de Ajustes (Mobile-First)

> **Prototipo:** `Perfil y Configuración` (Screen ID: `3db80db9973a447e80a3e7bc49010bd7`)
> **Menú lateral:** `Menú Lateral de Módulos 2.0` (Screen ID: `2b55bdb420a3423caa65a2ddd9ae1826`)

```
┌─────────────────────────────────────┐
│  ←  Ajustes                         │
├─────────────────────────────────────┤
│                                     │
│  [Perfil][Equipo][Empresa][Plan]    │
│  ═══════                            │
│                                     │
│  👤 PERFIL DE USUARIO               │
│  ═══════════════════════════════    │
│                                     │
│  (Contenido de la pestaña activa)   │
│                                     │
└─────────────────────────────────────┘
```

---

## 3. Perfil de Usuario (Mobile-First)

> **Prototipo Seguridad:** `Ajustes de Seguridad 2.0` (Screen ID: `98ccae1e80794dfa8c36b129af66c5fd`)
> **MFA Método:** `Configuración MFA 2.0: Método` (Screen ID: `8a371f1e9b8e4dbf8d240d9c4180bebe`)
> **MFA Éxito:** `MFA 2.0 Activado con Éxito` (Screen ID: `8602fc245d804d5dbf7d5d328fdf66f6`)

```
┌─────────────────────────────────────┐
│  ←  Ajustes                         │
├─────────────────────────────────────┤
│                                     │
│  [Perfil][Equipo][Empresa][Plan]    │
│  ═══════                            │
│                                     │
│  👤 PERFIL                          │
│  ═══════════════════════════════    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  Nombre *                   │    │
│  │  [Juan López Hernández    ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  Teléfono                   │    │
│  │  [+52 771-234-5678        ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  FIRMA DIGITAL                      │
│  ─────────────────────────────────  │
│  ┌─────────────────────────────┐    │
│  │  ╭──────────────────╮       │    │
│  │  │                  │       │    │
│  │  │  [Tu firma aquí] │       │    │
│  │  │                  │       │    │
│  │  ╰──────────────────╯       │    │
│  │                             │    │
│  │  [Limpiar] [Eliminar firma] │    │
│  │                             │    │
│  │  ✏️ Dibuja con mouse/touch  │    │
│  └─────────────────────────────┘    │
│                                     │
│  ⚙️ PREFERENCIAS                    │
│  ═══════════════════════════════    │
│                                     │
│  ┌──────────────┐ ┌──────────────┐  │
│  │ Idioma       │ │ Zona horaria │  │
│  │ [Español ▼]  │ │ [CDMX ▼]     │  │
│  └──────────────┘ └──────────────┘  │
│                                     │
│  ┌──────────────┐ ┌──────────────┐  │
│  │ Moneda       │ │ Tema         │  │
│  │ [MXN ▼]      │ │ [Claro ▼]    │  │
│  └──────────────┘ └──────────────┘  │
│                                     │
│  🔔 NOTIFICACIONES                  │
│  ═══════════════════════════════    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  Notificaciones Push        │    │
│  │  [✓ Sí] [ No]               │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  Notificaciones por Email   │    │
│  │  [✓ Sí] [ No]               │    │
│  └─────────────────────────────┘    │
│                                     │
│  Tipos de notificaciones:          │
│  ┌─────────────────────────────┐    │
│  │  [✓] Cotizaciones           │    │
│  │  [✓] Pagos                  │    │
│  │  [ ] Inventario             │    │
│  │  [✓] Mantenimiento          │    │
│  │  [ ] Proyectos              │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │    💾 Guardar Cambios       │    │
│  └─────────────────────────────┘    │
│                                     │
└─────────────────────────────────────┘
```

---

## 4. Gestión de Equipo (Mobile-First)

> **Prototipo Permisos:** `Configuración de Permisos 2.0` (Screen ID: `efd1a9d9c91548ddbbdb33d6ed071b79`)
> **Edición Matriz:** `Edición de Matriz de Permisos 2.0` (Screen ID: `230b394a3f724bc5a4be73c591f3f37e`)
> **Auditoría:** `Auditoría de Actividad 2.0` (Screen ID: `a889b7bbf7c54c9daef80c4fd7e57d5a`)
> **Auditoría Usuario:** `Auditoría por Usuario 2.0` (Screen ID: `477c0f55072c4cd693208417cd50c388`)

```
┌─────────────────────────────────────┐
│  ←  Ajustes                         │
├─────────────────────────────────────┤
│                                     │
│  [Perfil][Equipo][Empresa][Plan]    │
│         ═══════                     │
│                                     │
│  👥 USUARIOS DEL SISTEMA            │
│  ═══════════════════════════════    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  👤 Juan López              │    │
│  │  ─────────────────────────  │    │
│  │  juan@constructora.com      │    │
│  │  Rol: 🔧 Admin              │    │
│  │  ● Activo · Hace 2 horas    │    │
│  │  ─────────────────────────  │    │
│  │  [Ver] [Editar] [Revocar]   │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  👤 María García            │    │
│  │  ─────────────────────────  │    │
│  │  maria@constructora.com     │    │
│  │  Rol: 👷 Residente          │    │
│  │  ● Activo · Ayer            │    │
│  │  ─────────────────────────  │    │
│  │  [Ver] [Editar] [Revocar]   │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  👤 Pedro Sánchez           │    │
│  │  ─────────────────────────  │    │
│  │  pedro@constructora.com     │    │
│  │  Rol: 📊 Gerente            │    │
│  │  ○ Inactivo · Hace 1 semana │    │
│  │  ─────────────────────────  │    │
│  │  [Ver] [Editar] [Reactivar] │    │
│  └─────────────────────────────┘    │
│                                     │
│  INVITACIONES PENDIENTES            │
│  ═══════════════════════════════    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  ✉️ ana@example.com          │    │
│  │  Rol: Contador              │    │
│  │  Enviada: Hace 2 días       │    │
│  │  [Reenviar] [Cancelar]      │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │    ➕ Invitar Usuario       │    │
│  └─────────────────────────────┘    │
│                                     │
└─────────────────────────────────────┘
```

---

## 5. Invitar Usuario (Mobile-First)

```
┌─────────────────────────────────────┐
│  ←  Invitar Usuario                 │
├─────────────────────────────────────┤
│                                     │
│  DATOS DEL NUEVO USUARIO            │
│  ═══════════════════════════════    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  Email *                    │    │
│  │  [nuevo@ejemplo.com       ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  Nombre                     │    │
│  │  [                        ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  Rol *                      │    │
│  │  [Seleccionar rol ▼]        │    │
│  │  ─────────────────────────  │    │
│  │  ○ 🔧 Admin                 │    │
│  │  ○ 📊 Gerente               │    │
│  │  ○ 👷 Residente             │    │
│  │  ○ 💰 Contador              │    │
│  └─────────────────────────────┘    │
│                                     │
│  Se enviará un email de invitación  │
│  al usuario para que cree su        │
│  cuenta y acceda al sistema.        │
│                                     │
│  ┌─────────────────────────────┐    │
│  │    ❌ Cancelar              │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │    ✉️ Enviar Invitación     │    │
│  └─────────────────────────────┘    │
│                                     │
└─────────────────────────────────────┘
```

---

## 6. Configuración de Empresa (Mobile-First)

> **Prototipo:** `Configurar Datos Fiscales 2.0` (Screen ID: `c55c3837f42646e4bbf307d4ff36d413`)

```
┌─────────────────────────────────────┐
│  ←  Ajustes                         │
├─────────────────────────────────────┤
│                                     │
│  [Perfil][Equipo][Empresa][Plan]    │
│                ═══════              │
│                                     │
│  🏢 DATOS DE LA EMPRESA             │
│  ═══════════════════════════════    │
│                                     │
│  Logo de la empresa:                │
│  ┌─────────────────────────────┐    │
│  │  ┌─────────┐                │    │
│  │  │  LOGO   │ [Cambiar logo] │    │
│  │  └─────────┘                │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  Nombre de la empresa       │    │
│  │  [Constructora López S.A. ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  RFC                        │    │
│  │  [XAXX010101000           ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  Dirección fiscal           │    │
│  │  [Av. Principal #123      ] │    │
│  │  [Col. Centro, Pachuca    ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  📄 CONFIGURACIÓN DE DOCUMENTOS     │
│  ═══════════════════════════════    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  Moneda para documentos     │    │
│  │  [MXN - Peso Mexicano ▼]    │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  Texto de encabezado PDF    │    │
│  │  [Constructora López -    ] │    │
│  │  [Calidad y Compromiso    ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  Texto de pie de página     │    │
│  │  [Tel: 771-234-5678       ] │    │
│  │  [info@constructora.com   ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  Color principal de documentos:    │
│  ┌─────────────────────────────┐    │
│  │  [🔵] [🟠] [🟢] [⚫] [🎨]   │    │
│  │   ═══                       │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │    💾 Guardar Cambios       │    │
│  └─────────────────────────────┘    │
│                                     │
└─────────────────────────────────────┘
```

---

## 7. Roles de Usuario

| Rol | Icono | Descripción | Permisos principales |
|-----|-------|-------------|---------------------|
| **Admin** | 🔧 | Administrador total | Acceso completo, gestionar usuarios, configuración |
| **Gerente** | 📊 | Gerente de proyectos | Reportes, finanzas, clientes, cotizaciones |
| **Residente** | 👷 | Residente de obra | Proyectos, bitácoras, pedidos, personal |
| **Contador** | 💰 | Área contable | Finanzas, estimaciones (solo lectura) |

---

## 8. Preferencias Disponibles

### Idioma
| Código | Nombre |
|--------|--------|
| `es` | Español |
| `en` | English |

### Zona Horaria
| Código | Ciudad |
|--------|--------|
| `America/Mexico_City` | Ciudad de México |
| `America/New_York` | Nueva York |
| `America/Los_Angeles` | Los Ángeles |

### Moneda
| Código | Nombre |
|--------|--------|
| `MXN` | Peso Mexicano |
| `USD` | Dólar Estadounidense |
| `EUR` | Euro |

### Tema
| Valor | Descripción |
|-------|-------------|
| `light` | Tema claro |
| `dark` | Tema oscuro |
| `auto` | Automático (según sistema) |

---

## 9. Tipos de Notificaciones

| Tipo | Descripción |
|------|-------------|
| `quotes` | Cotizaciones enviadas/aceptadas/rechazadas |
| `payments` | Pagos recibidos/pendientes |
| `inventory` | Alertas de inventario bajo |
| `maintenance` | Mantenimiento de equipos programado |
| `projects` | Actualizaciones de proyectos |

---

## 10. Componentes Técnicos

```
contrucontrol/
├── app/settings/
│   └── page.tsx              # Página principal con tabs
├── app/api/settings/
│   ├── profile/route.ts      # Perfil de usuario
│   ├── organization/route.ts # Datos de empresa
│   ├── subscription/route.ts # Suscripción
│   └── team/
│       ├── route.ts          # Listar/invitar miembros
│       ├── members/[id]/route.ts
│       └── invitations/[id]/route.ts
├── components/settings/
│   ├── UserSettings.tsx      # Perfil + preferencias
│   ├── TeamManagement.tsx    # Gestión de equipo
│   ├── OrganizationSettings.tsx # Empresa
│   └── SubscriptionManagement.tsx # Suscripción
├── core/settings/
│   ├── domain/
│   │   └── user-settings.entity.ts
│   └── application/
│       └── manage-user-settings.usecase.ts
└── db/schema/
    ├── user-settings.ts
    ├── team-members.ts
    └── organizations.ts
```

---

## 11. Schema de Base de Datos

```typescript
// user_settings
export const userSettings = sqliteTable('user_settings', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  name: text('name').notNull(),
  phone: text('phone'),
  photoUrl: text('photo_url'),
  signature: text('signature'), // Base64 de la firma
  language: text('language', { enum: ['es', 'en'] }).default('es'),
  timezone: text('timezone').notNull(),
  currency: text('currency', { enum: ['MXN', 'USD', 'EUR'] }).default('MXN'),
  theme: text('theme', { enum: ['light', 'dark', 'auto'] }).default('light'),
  pushNotifications: integer('push_notifications', { mode: 'boolean' }).default(true),
  emailNotifications: integer('email_notifications', { mode: 'boolean' }).default(true),
  notificationTypes: text('notification_types', { mode: 'json' }).default('[]'),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull(),
});

// team_members
export const teamMembers = sqliteTable('team_members', {
  id: text('id').primaryKey(),
  orgId: text('org_id').notNull(),
  userId: text('user_id'),
  email: text('email').notNull(),
  name: text('name'),
  role: text('role', { enum: ['admin', 'gerente', 'residente', 'contador'] }).notNull(),
  status: text('status', { enum: ['active', 'inactive', 'pending'] }).default('pending'),
  invitedAt: integer('invited_at', { mode: 'timestamp' }).notNull(),
  acceptedAt: integer('accepted_at', { mode: 'timestamp' }),
  lastAccessAt: integer('last_access_at', { mode: 'timestamp' }),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull(),
});

// organizations
export const organizations = sqliteTable('organizations', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  rfc: text('rfc'),
  address: text('address'),
  logoUrl: text('logo_url'),
  documentCurrency: text('document_currency').default('MXN'),
  documentHeaderText: text('document_header_text'),
  documentFooterText: text('document_footer_text'),
  documentPrimaryColor: text('document_primary_color').default('#0066CC'),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull(),
});
```

---

## 12. Permisos por Rol

| Acción | Admin | Gerente | Residente | Contador |
|--------|-------|---------|-----------|----------|
| Ver perfil propio | ✅ | ✅ | ✅ | ✅ |
| Editar perfil propio | ✅ | ✅ | ✅ | ✅ |
| Ver equipo | ✅ | ✅ | ❌ | ❌ |
| Invitar usuarios | ✅ | ❌ | ❌ | ❌ |
| Editar usuarios | ✅ | ❌ | ❌ | ❌ |
| Revocar acceso | ✅ | ❌ | ❌ | ❌ |
| Ver config empresa | ✅ | ✅ | ❌ | ❌ |
| Editar config empresa | ✅ | ❌ | ❌ | ❌ |
| Ver plan/suscripción | ✅ | ✅ | ❌ | ❌ |
| Cambiar plan | ✅ | ❌ | ❌ | ❌ |

---

---

## 13. Referencia de Pantallas del Prototipo

| Pantalla | Screen ID | Sección | Estado |
|----------|-----------|---------|--------|
| Perfil y Configuración | `3db80db9973a447e80a3e7bc49010bd7` | Navegación | ✅ |
| Menú Lateral de Módulos 2.0 | `2b55bdb420a3423caa65a2ddd9ae1826` | Navegación | ✅ |
| Ajustes de Seguridad 2.0 | `98ccae1e80794dfa8c36b129af66c5fd` | Seguridad | ✅ |
| Configuración MFA 2.0: Método | `8a371f1e9b8e4dbf8d240d9c4180bebe` | MFA | ✅ |
| MFA 2.0 Activado con Éxito | `8602fc245d804d5dbf7d5d328fdf66f6` | MFA | ✅ |
| Configuración de Permisos 2.0 | `efd1a9d9c91548ddbbdb33d6ed071b79` | Permisos | ✅ |
| Edición de Matriz de Permisos 2.0 | `230b394a3f724bc5a4be73c591f3f37e` | Permisos | ✅ |
| Auditoría de Actividad 2.0 | `a889b7bbf7c54c9daef80c4fd7e57d5a` | Auditoría | ✅ |
| Auditoría por Usuario 2.0 | `477c0f55072c4cd693208417cd50c388` | Auditoría | ✅ |
| Configurar Datos Fiscales 2.0 | `c55c3837f42646e4bbf307d4ff36d413` | Empresa | ✅ |

### Pantallas Generadas (Nuevas):
| Gestión de Usuarios y Roles 2.0 | `8a92a3511a414763ba80f9ccda435ff8` | Equipo | ✅ |
| Invitar Equipo al Proyecto 2.0 | `7239620907d14257828aa724bf869418` | Invitaciones | ✅ |
| Configuración de Empresa 2.0 | `0474056cfeb5431eb6bf3799cd77a006` | Empresa | ✅ |

---

**Última actualización:** 2026-01-29
**Versión:** 2.1 (Mobile-First + Prototipos)
