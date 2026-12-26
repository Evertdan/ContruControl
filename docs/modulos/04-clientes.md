# Módulo de Clientes

## Vigente: leer antes del documento original

**Historias:** CC-202, CC-203, CC-1001, en el [backlog](../10-plan-scrum-y-backlog.md).

Donde el original difiera, manda esto:

- Un cliente se archiva; no se elimina.
- Con proyectos activos no se archiva.
- El saldo sale de cuentas por cobrar, con pagos parciales.

General: aplican la [matriz de permisos](../07-permisos-y-seguridad.md), el [modelo de datos](../03-modelo-de-datos.md) y el [contrato de API](../05-contrato-api.md) vigentes. Las menciones a "Implementado" no están verificadas contra el código.

---

*Desde aquí, el documento original sin cambios.*

**Estado:** Especificado, sin código. Las rutas de archivos y los esquemas SQLite de este documento son antecedentes, no código existente
**Rutas:** `/clients`, `/clients/new`, `/clients/[id]`, `/clients/[id]/financial-summary`
**Componentes:** `ClientForm`, `ClientDetail`, `ClientFinancialHistory`
**Prototipo:** [Stitch Project 9563651411458988049](https://stitch.withgoogle.com/projects/9563651411458988049)

---

## 1. Visión General

El módulo de Clientes permite gestionar la cartera de clientes de la constructora, incluyendo:
- Datos de contacto
- Historial de proyectos
- Resumen financiero
- Cotizaciones enviadas
- Transacciones asociadas

> *"El apartado de clientes es, por ejemplo, si la empresa llegara a tener un solo cliente que esa persona tiene diversos proyectos con él"*

---

## 2. Lista de Clientes (Mobile-First)

### 2.1 Vista Principal

> **Prototipo:** `Directorio de Clientes 2.0` (Screen ID: `f94706ec01fa48649f9c54ae19deb580`)
> **Alternativa:** `Clientes con ListItem 2.0 Refinado` (Screen ID: `bee153a679a9405b9c61f9476e9d0536`)

```
┌─────────────────────────────────────┐
│  ←  Clientes                  🔍 ⋮ │
├─────────────────────────────────────┤
│                                     │
│  🔍 Buscar cliente...               │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  🏢 Empresa Trícep          │    │
│  │  ─────────────────────────  │    │
│  │  👤 Emiliano Rodríguez      │    │
│  │  📱 771-123-4567            │    │
│  │  ─────────────────────────  │    │
│  │  📊 2 proyectos activos     │    │
│  │  💰 $180,000 por cobrar     │    │
│  │  ─────────────────────────  │    │
│  │  [Ver detalles →]           │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  👤 Familia López           │    │
│  │  ─────────────────────────  │    │
│  │  👤 Roberto López           │    │
│  │  📱 555-234-5678            │    │
│  │  ─────────────────────────  │    │
│  │  📊 1 proyecto activo       │    │
│  │  💰 $50,000 por cobrar      │    │
│  │  ─────────────────────────  │    │
│  │  [Ver detalles →]           │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  🏭 Industrias del Norte    │    │
│  │  ─────────────────────────  │    │
│  │  👤 Carlos Mendoza          │    │
│  │  📱 771-345-6789            │    │
│  │  ─────────────────────────  │    │
│  │  📊 1 proyecto activo       │    │
│  │  💰 $467,500 por cobrar     │    │
│  │  ─────────────────────────  │    │
│  │  [Ver detalles →]           │    │
│  └─────────────────────────────┘    │
│                                     │
├─────────────────────────────────────┤
│                    ┌─────┐          │
│                    │  ➕ │  FAB     │
│                    └─────┘          │
├─────────────────────────────────────┤
│  🏠     📝      ➕      💰     ☰   │
└─────────────────────────────────────┘
```

### 2.2 Búsqueda de Clientes

- Búsqueda por nombre del cliente
- Búsqueda por nombre de contacto
- Búsqueda por teléfono o email
- Filtro por clientes con saldo pendiente

---

## 3. Formulario de Nuevo Cliente

### 3.1 Vista Mobile (Bottom Sheet)

> **Prototipo:** `Formulario Nuevo Cliente 2.0` (Screen ID: `018e063d9c7a4a8cacd6b07f4828beff`)

```
┌─────────────────────────────────────┐
│  ════  Nuevo Cliente                │
├─────────────────────────────────────┤
│                                     │
│  ┌─────────────────────────────┐    │
│  │  🏢 Nombre / Razón social   │    │
│  │  [Empresa Ejemplo S.A.    ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  👤 Nombre de contacto      │    │
│  │  [Juan Pérez              ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📱 Teléfono                │    │
│  │  [771-123-4567            ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📧 Email                   │    │
│  │  [juan@ejemplo.com        ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📍 Dirección (opcional)    │    │
│  │  [Calle 123, Col. Centro  ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  🏙️ Ciudad                  │    │
│  │  [Pachuca, Hidalgo        ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📝 Notas (opcional)        │    │
│  │  [                        ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │       💾 Guardar Cliente    │    │
│  └─────────────────────────────┘    │
│                                     │
└─────────────────────────────────────┘
```

### 3.2 Campos del Formulario

| Campo | Tipo | Requerido | Validación |
|-------|------|-----------|------------|
| Nombre / Razón social | Texto | ✅ | Min 2 caracteres |
| Nombre de contacto | Texto | ✅ | Min 2 caracteres |
| Teléfono | Teléfono | ✅ | Formato válido MX |
| Email | Email | ❌ | Formato email válido |
| Dirección | Texto | ❌ | - |
| Ciudad | Texto | ❌ | - |
| RFC | Texto | ❌ | Formato RFC válido |
| Notas | Texto largo | ❌ | Max 500 caracteres |

---

## 4. Detalle del Cliente

### 4.1 Vista con Tabs

> **Prototipo:** `Perfil de Cliente Refinado` (Screen ID: `6b18c245001d4aa3b03a2d655a3ce209`)

```
┌─────────────────────────────────────┐
│  ←  Empresa Trícep            ✏️ ⋮ │
├─────────────────────────────────────┤
│                                     │
│  [Info][Proyectos][Finanzas]        │
│  ════                               │
│                                     │
├─────────────────────────────────────┤
│                                     │
│  ┌─────────────────────────────┐    │
│  │  👤 DATOS DE CONTACTO       │    │
│  │  ─────────────────────────  │    │
│  │  Contacto: Emiliano Rodríguez│   │
│  │  📱 771-123-4567            │    │
│  │  📧 emiliano@tricep.com     │    │
│  │  📍 Pachuca, Hidalgo        │    │
│  │  ─────────────────────────  │    │
│  │  [📱 Llamar] [💬 WhatsApp]  │    │
│  │  [📧 Email]                 │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📊 RESUMEN                 │    │
│  │  ─────────────────────────  │    │
│  │  Proyectos activos: 2       │    │
│  │  Proyectos completados: 5   │    │
│  │  ─────────────────────────  │    │
│  │  Total facturado:           │    │
│  │  $2,350,000                 │    │
│  │  ─────────────────────────  │    │
│  │  Por cobrar:                │    │
│  │  $180,000                   │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  ⚡ ACCIONES                │    │
│  │  ─────────────────────────  │    │
│  │  [📝 Nueva Cotización]      │    │
│  │  [🏗️ Nuevo Proyecto]        │    │
│  │  [💰 Ver Historial]         │    │
│  └─────────────────────────────┘    │
│                                     │
└─────────────────────────────────────┘
```

### 4.2 Tab: Proyectos del Cliente

```
┌─────────────────────────────────────┐
│  ←  Empresa Trícep            ✏️ ⋮ │
├─────────────────────────────────────┤
│                                     │
│  [Info][Proyectos][Finanzas]        │
│        ═════════                    │
│                                     │
├─────────────────────────────────────┤
│                                     │
│  📊 Proyectos Activos (2)           │
│  ─────────────────────────────────  │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  🏭 Bodega Industrial A     │    │
│  │  ─────────────────────────  │    │
│  │  ████████████░░░░░░░░ 60%   │    │
│  │  $510,000 / $850,000        │    │
│  │  [Ver proyecto →]           │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  🏗️ Ampliación Oficinas     │    │
│  │  ─────────────────────────  │    │
│  │  ████████░░░░░░░░░░░░ 35%   │    │
│  │  $105,000 / $300,000        │    │
│  │  [Ver proyecto →]           │    │
│  └─────────────────────────────┘    │
│                                     │
│  ─────────────────────────────────  │
│                                     │
│  📋 Proyectos Completados (5)       │
│  ─────────────────────────────────  │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  ✅ Nave Industrial B       │    │
│  │  Completado: Oct 2025       │    │
│  │  Valor: $1,200,000          │    │
│  │  [Ver historial →]          │    │
│  └─────────────────────────────┘    │
│                                     │
│  [Ver todos los completados →]      │
│                                     │
└─────────────────────────────────────┘
```

### 4.3 Tab: Historial Financiero

> **Prototipo:** `Reporte: Cuentas por Cobrar 2.0` (Screen ID: `f062e51171384ae9917ee94842f495fc`)

```
┌─────────────────────────────────────┐
│  ←  Empresa Trícep            ✏️ ⋮ │
├─────────────────────────────────────┤
│                                     │
│  [Info][Proyectos][Finanzas]        │
│                    ════════         │
│                                     │
├─────────────────────────────────────┤
│                                     │
│  ┌─────────────────────────────┐    │
│  │  💰 RESUMEN FINANCIERO      │    │
│  │  ─────────────────────────  │    │
│  │                             │    │
│  │  Total facturado            │    │
│  │  $2,350,000                 │    │
│  │  ─────────────────────────  │    │
│  │  Pagado        Por cobrar   │    │
│  │  $2,170,000    $180,000     │    │
│  │                             │    │
│  └─────────────────────────────┘    │
│                                     │
│  📋 Cuentas por Cobrar              │
│  ─────────────────────────────────  │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📄 Estimación #3           │    │
│  │  Bodega Industrial A        │    │
│  │  ─────────────────────────  │    │
│  │  $120,000                   │    │
│  │  Vence: 30/Ene/2026         │    │
│  │  Estado: 🟡 Pendiente       │    │
│  │  [Marcar pagada]            │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📄 Anticipo                │    │
│  │  Ampliación Oficinas        │    │
│  │  ─────────────────────────  │    │
│  │  $60,000                    │    │
│  │  Vence: 15/Feb/2026         │    │
│  │  Estado: 🟡 Pendiente       │    │
│  │  [Marcar pagada]            │    │
│  └─────────────────────────────┘    │
│                                     │
│  ─────────────────────────────────  │
│                                     │
│  📋 Historial de Pagos              │
│  ─────────────────────────────────  │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  20/Ene/2026 · $150,000     │    │
│  │  Estimación #2 - Bodega     │    │
│  │  Transferencia              │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  05/Ene/2026 · $200,000     │    │
│  │  Anticipo - Bodega          │    │
│  │  Cheque                     │    │
│  └─────────────────────────────┘    │
│                                     │
│  [Ver historial completo →]         │
│                                     │
└─────────────────────────────────────┘
```

---

## 5. Acciones Rápidas de Contacto

### 5.1 Botones de Contacto

> **Prototipo:** `Contacto Rápido Cliente (Bottom Sheet) 2.0` (Screen ID: `d2013e4f187144d6a945730219506553`)

Desde cualquier vista del cliente:

```
┌─────────────────────────────────────┐
│  ⚡ Contactar                       │
├─────────────────────────────────────┤
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📱 Llamar                  │    │
│  │  771-123-4567               │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  💬 WhatsApp                │    │
│  │  Abrir conversación         │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📧 Email                   │    │
│  │  emiliano@tricep.com        │    │
│  └─────────────────────────────┘    │
│                                     │
└─────────────────────────────────────┘
```

Estas acciones abren las apps nativas del dispositivo:
- **Llamar** → App de teléfono
- **WhatsApp** → WhatsApp con número pre-llenado
- **Email** → App de correo

---

## 6. Integración con Cotizaciones

> **Prototipo:** `Cotización: Datos Cliente` (Screen ID: `9a84880613f247aea3ca4cbf865135b1`)

### 6.1 Crear Cotización desde Cliente

Al seleccionar "Nueva Cotización" desde el detalle del cliente:

1. Se abre el wizard de cotización
2. El cliente viene pre-seleccionado
3. Se salta el paso de selección de cliente

```
┌─────────────────────────────────────┐
│  Nueva cotización para:             │
│  🏢 Empresa Trícep                  │
├─────────────────────────────────────┤
│                                     │
│  [Continúa con wizard paso 2...]    │
│                                     │
└─────────────────────────────────────┘
```

### 6.2 Historial de Cotizaciones

```
┌─────────────────────────────────────┐
│  📝 Cotizaciones Enviadas           │
├─────────────────────────────────────┤
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📄 COT-2026-0015           │    │
│  │  Ampliación de bodega       │    │
│  │  ─────────────────────────  │    │
│  │  $450,000                   │    │
│  │  Estado: ✅ Aceptada        │    │
│  │  Fecha: 10/Ene/2026         │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📄 COT-2026-0012           │    │
│  │  Mantenimiento general      │    │
│  │  ─────────────────────────  │    │
│  │  $85,000                    │    │
│  │  Estado: 🟡 Pendiente       │    │
│  │  Fecha: 05/Ene/2026         │    │
│  └─────────────────────────────┘    │
│                                     │
└─────────────────────────────────────┘
```

---

## 7. Eliminar Cliente

### 7.1 Confirmación de Eliminación

> **Prototipo:** `Confirmación: Eliminar Cliente 2.0` (Screen ID: `ad02a13b1f2949719e81256e14e21724`)

```
┌─────────────────────────────────────┐
│  ⚠️ Eliminar Cliente                │
├─────────────────────────────────────┤
│                                     │
│  ¿Estás seguro de eliminar a        │
│  "Empresa Trícep"?                  │
│                                     │
│  ─────────────────────────────────  │
│                                     │
│  ⚠️ Esta acción no se puede         │
│     deshacer.                       │
│                                     │
│  ⚠️ El cliente tiene:               │
│     • 2 proyectos activos           │
│     • $180,000 por cobrar           │
│                                     │
│  Los proyectos asociados            │
│  permanecerán en el sistema.        │
│                                     │
│  ─────────────────────────────────  │
│                                     │
│  ┌─────────────────────────────┐    │
│  │    🗑️ Eliminar cliente      │    │
│  └─────────────────────────────┘    │
│                                     │
│  [Cancelar]                         │
│                                     │
└─────────────────────────────────────┘
```

**Reglas de eliminación:**
- No se puede eliminar si tiene proyectos activos (primero completar o cancelar)
- Los proyectos históricos quedan sin cliente asociado
- Las transacciones históricas mantienen el nombre del cliente

---

## 8. Componentes Técnicos

### 8.1 Archivos Relacionados

```
contrucontrol/
├── app/clients/
│   ├── page.tsx                    # Lista de clientes
│   ├── new/page.tsx                # Nuevo cliente
│   └── [id]/
│       ├── page.tsx                # Detalle del cliente
│       └── financial-summary/
│           └── page.tsx            # Historial financiero
├── components/clients/
│   ├── ClientForm.tsx              # Formulario CRUD
│   ├── ClientDetail.tsx            # Vista de detalle
│   └── ClientFinancialHistory.tsx  # Historial de pagos
└── db/schema/
    └── clients.ts                  # Schema de clientes
```

### 8.2 Schema de Base de Datos

```typescript
// clients.ts
export const clients = sqliteTable('clients', {
  id: text('id').primaryKey(),
  organizationId: text('organization_id').notNull(),
  name: text('name').notNull(),           // Razón social
  contactName: text('contact_name').notNull(),
  phone: text('phone').notNull(),
  email: text('email'),
  address: text('address'),
  city: text('city'),
  rfc: text('rfc'),
  notes: text('notes'),
  createdAt: text('created_at').default(sql`CURRENT_TIMESTAMP`),
  updatedAt: text('updated_at').default(sql`CURRENT_TIMESTAMP`),
});
```

### 8.3 Query Keys

```typescript
const clientKeys = {
  all: ['clients'] as const,
  lists: () => [...clientKeys.all, 'list'] as const,
  list: (filters?: ClientFilters) => [...clientKeys.lists(), filters] as const,
  details: () => [...clientKeys.all, 'detail'] as const,
  detail: (id: string) => [...clientKeys.details(), id] as const,
  projects: (id: string) => [...clientKeys.detail(id), 'projects'] as const,
  financial: (id: string) => [...clientKeys.detail(id), 'financial'] as const,
};
```

---

## 9. Permisos por Rol

| Acción | Admin | Gerente | Residente | Contador |
|--------|-------|---------|-----------|----------|
| Ver lista de clientes | ✅ | ✅ | ❌ | 👁️ |
| Ver detalle de cliente | ✅ | ✅ | ❌ | 👁️ |
| Crear cliente | ✅ | ✅ | ❌ | ❌ |
| Editar cliente | ✅ | ✅ | ❌ | ❌ |
| Eliminar cliente | ✅ | ❌ | ❌ | ❌ |
| Ver historial financiero | ✅ | ✅ | ❌ | ✅ |
| Contactar (llamar/WhatsApp) | ✅ | ✅ | ❌ | ❌ |

---

## 10. Referencia de Pantallas del Prototipo

| Pantalla | Screen ID | Sección | Estado |
|----------|-----------|---------|--------|
| Directorio de Clientes 2.0 | `f94706ec01fa48649f9c54ae19deb580` | Lista | ✅ |
| Clientes con ListItem 2.0 Refinado | `bee153a679a9405b9c61f9476e9d0536` | Lista | ✅ |
| Formulario Nuevo Cliente 2.0 | `018e063d9c7a4a8cacd6b07f4828beff` | Formulario | ✅ |
| Perfil de Cliente Refinado | `6b18c245001d4aa3b03a2d655a3ce209` | Detalle | ✅ |
| Reporte: Cuentas por Cobrar 2.0 | `f062e51171384ae9917ee94842f495fc` | Finanzas | ✅ |
| Contacto Rápido Cliente (Bottom Sheet) 2.0 | `d2013e4f187144d6a945730219506553` | Contacto | ✅ |
| Cotización: Datos Cliente | `9a84880613f247aea3ca4cbf865135b1` | Cotizaciones | ✅ |
| Confirmación: Eliminar Cliente 2.0 | `ad02a13b1f2949719e81256e14e21724` | Eliminar | ✅ |

---

**Última actualización:** 2026-01-29
**Versión:** 2.1 (Mobile-First + Prototipo Completo - 8 pantallas)
