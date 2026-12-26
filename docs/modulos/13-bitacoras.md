# Módulo de Bitácoras y Reportes

## Vigente: leer antes del documento original

**Historias:** CC-703 a CC-705, en el [backlog](../10-plan-scrum-y-backlog.md).

Donde el original difiera, manda esto:

- Al cerrarse queda bloqueada; solo admite notas aclaratorias.
- Nadie la elimina, incluido el Admin.
- Las coordenadas GPS son decimales.
- Es evidencia interna. Su valor legal debe consultarse con un abogado.

General: aplican la [matriz de permisos](../07-permisos-y-seguridad.md), el [modelo de datos](../03-modelo-de-datos.md) y el [contrato de API](../05-contrato-api.md) vigentes. Las menciones a "Implementado" no están verificadas contra el código.

---

*Desde aquí, el documento original sin cambios.*

**Estado:** Especificado, sin código. Las rutas de archivos y los esquemas SQLite de este documento son antecedentes, no código existente
**Rutas:** `/daily-logs`, `/daily-logs/[id]`, `/projects/[id]/daily-logs`, `/projects/[id]/daily-logs/[logId]`
**Componentes:** `DailyLogForm`, `DailyLogViewer`, `PhotoGallery`, `PhotoUploadComponent`

---

## 1. Visión General

Las bitácoras son reportes diarios de obra que documentan actividades, materiales utilizados, personal presente, incidentes y decisiones tomadas. Sirven como evidencia legal y memoria técnica del proyecto.

> *"Las bitácoras, pues más que nada es como un pequeño reporte que se tenga que hacer"*

---

## 2. Lista de Bitácoras (Mobile-First)

> **Prototipo:** `Historial de Bitácoras` (Screen ID: `0231aebe16ea417aac58271d4e3e0961`)

```
┌─────────────────────────────────────┐
│  ←  Bitácoras                  🔍 ⋮ │
├─────────────────────────────────────┤
│                                     │
│  Proyecto: [Casa Dormitorios ▼]     │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📝 27/Ene/2026              │    │
│  │  ─────────────────────────  │    │
│  │  ☀️ Soleado · 5 trabajadores │    │
│  │                             │    │
│  │  Colado de losa en área de  │    │
│  │  dormitorios. Avance 15%.   │    │
│  │                             │    │
│  │  📷 3 fotos                  │    │
│  │  ─────────────────────────  │    │
│  │  [Ver detalle →]            │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📝 26/Ene/2026              │    │
│  │  ─────────────────────────  │    │
│  │  🌧️ Lluvioso · 3 trabajadores│    │
│  │                             │    │
│  │  Suspensión parcial por     │    │
│  │  lluvia. Trabajos interiores│    │
│  │                             │    │
│  │  ⚠️ 1 incidente              │    │
│  │  ─────────────────────────  │    │
│  │  [Ver detalle →]            │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📝 25/Ene/2026              │    │
│  │  ─────────────────────────  │    │
│  │  ☁️ Nublado · 6 trabajadores │    │
│  │                             │    │
│  │  Armado de cimbra para losa │    │
│  │  en segundo nivel.          │    │
│  │                             │    │
│  │  📷 5 fotos                  │    │
│  │  ─────────────────────────  │    │
│  │  [Ver detalle →]            │    │
│  └─────────────────────────────┘    │
│                                     │
├─────────────────────────────────────┤
│                    ┌─────┐          │
│                    │  ➕ │  FAB     │
│                    └─────┘          │
└─────────────────────────────────────┘
```

---

## 3. Nueva Bitácora (Mobile-First)

> **Prototipo:** `Nueva Entrada de Bitácora` (Screen IDs: `37e90cbd473f4942b49eb1eca344cb34`, `a6ab959ba2a94000b23746559d46a971`, `f4ec1f0784e4419a93855904867ef8a9`)
> **Incidencia:** `Resumen de Incidencia Registrada 2.0` (Screen ID: `85689a11281c4a3eb36609df859d8301`)

```
┌─────────────────────────────────────┐
│  ←  Nueva Bitácora Diaria           │
├─────────────────────────────────────┤
│                                     │
│  INFORMACIÓN BÁSICA                 │
│  ═══════════════════════════════    │
│                                     │
│  ┌──────────────┐ ┌──────────────┐  │
│  │ Fecha        │ │ Clima        │  │
│  │ [27/01/2026] │ │ [Soleado ▼]  │  │
│  └──────────────┘ └──────────────┘  │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  👷 Trabajadores presentes   │    │
│  │  [5                       ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ACTIVIDADES DEL DÍA                │
│  ═══════════════════════════════    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  Actividad #1               │    │
│  │  ─────────────────────────  │    │
│  │  Descripción:               │    │
│  │  [Colado de losa          ] │    │
│  │                             │    │
│  │  Progreso:                  │    │
│  │  [50% completado          ] │    │
│  │                             │    │
│  │  Ubicación:                 │    │
│  │  [Zona A, Segundo nivel   ] │    │
│  │                             │    │
│  │  [🗑️ Eliminar]              │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  ➕ Agregar Actividad       │    │
│  └─────────────────────────────┘    │
│                                     │
│  MATERIALES UTILIZADOS              │
│  ═══════════════════════════════    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  Material #1                │    │
│  │  ─────────────────────────  │    │
│  │  Material: [Cemento       ] │    │
│  │  Cantidad: [50            ] │    │
│  │  Unidad:   [bultos        ] │    │
│  │  [🗑️ Eliminar]              │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  ➕ Agregar Material        │    │
│  └─────────────────────────────┘    │
│                                     │
│  INCIDENTES / PROBLEMAS             │
│  ═══════════════════════════════    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  ⚠️ Incidente #1             │    │
│  │  ─────────────────────────  │    │
│  │  Tipo: [Problema técnico ▼] │    │
│  │  Estado: [Pendiente ▼]      │    │
│  │                             │    │
│  │  Descripción:               │    │
│  │  [Falla en bomba de agua  ] │    │
│  │  [                        ] │    │
│  │                             │    │
│  │  Resolución (si resuelto): │    │
│  │  [                        ] │    │
│  │                             │    │
│  │  [🗑️ Eliminar]              │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  ➕ Reportar Incidente      │    │
│  └─────────────────────────────┘    │
│                                     │
│  DECISIONES TOMADAS                 │
│  ═══════════════════════════════    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  [Cambio de proveedor de  ] │    │
│  │  [concreto por retrasos   ] │    │
│  │  [🗑️]                       │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  ➕ Agregar Decisión        │    │
│  └─────────────────────────────┘    │
│                                     │
│  PERSONAL EN OBRA                   │
│  ═══════════════════════════════    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  👷 Juan Pérez  ×           │    │
│  │  👷 María López  ×          │    │
│  │  👷 Carlos Ruiz  ×          │    │
│  │                             │    │
│  │  [➕ Agregar Persona]        │    │
│  └─────────────────────────────┘    │
│                                     │
│  FOTOS DEL DÍA                      │
│  ═══════════════════════════════    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📷 Subir fotos desde       │    │
│  │     cámara o galería        │    │
│  │                             │    │
│  │  [Seleccionar archivos]     │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────┐ ┌─────┐ ┌─────┐ ┌─────┐   │
│  │ 📷  │ │ 📷  │ │ 📷  │ │     │   │
│  │ [×] │ │ [×] │ │ [×] │ │     │   │
│  └─────┘ └─────┘ └─────┘ └─────┘   │
│                                     │
│  ┌─────────────────────────────┐    │
│  │    ❌ Cancelar              │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │    💾 Guardar Bitácora      │    │
│  └─────────────────────────────┘    │
│                                     │
└─────────────────────────────────────┘
```

---

## 4. Detalle de Bitácora (Mobile-First)

```
┌─────────────────────────────────────┐
│  ←  Bitácora 27/Ene/2026       ⋮   │
├─────────────────────────────────────┤
│                                     │
│  📝 BITÁCORA #BIT-2025-0145         │
│  Casa Dormitorios                   │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  ☀️ Soleado                  │    │
│  │  👷 5 trabajadores          │    │
│  └─────────────────────────────┘    │
│                                     │
│  ACTIVIDADES                        │
│  ═══════════════════════════════    │
│  • Colado de losa en zona A        │
│    Progreso: 50%                   │
│    Ubicación: Segundo nivel        │
│                                     │
│  • Instalación eléctrica           │
│    Progreso: 30%                   │
│    Ubicación: Planta baja          │
│                                     │
│  MATERIALES                         │
│  ═══════════════════════════════    │
│  • Cemento: 50 bultos              │
│  • Grava: 2 m³                     │
│  • Varilla: 20 piezas              │
│                                     │
│  INCIDENTES                         │
│  ═══════════════════════════════    │
│  ⚠️ Problema técnico                │
│     Falla en bomba de agua         │
│     Estado: ✅ Resuelto             │
│                                     │
│  DECISIONES                         │
│  ═══════════════════════════════    │
│  ✓ Cambio de proveedor de concreto │
│                                     │
│  PERSONAL                           │
│  ═══════════════════════════════    │
│  Juan Pérez, María López,          │
│  Carlos Ruiz, Ana Torres, Pedro G. │
│                                     │
│  FOTOS                              │
│  ═══════════════════════════════    │
│  ┌─────┐ ┌─────┐ ┌─────┐           │
│  │ 📷  │ │ 📷  │ │ 📷  │           │
│  └─────┘ └─────┘ └─────┘           │
│                                     │
│  ┌─────────────────────────────┐    │
│  │    ✏️ Editar               │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │    📄 Generar PDF           │    │
│  └─────────────────────────────┘    │
│                                     │
└─────────────────────────────────────┘
```

---

## 5. Tipos de Bitácoras

| Tipo | Uso | Frecuencia |
|------|-----|------------|
| 📝 **Diaria** | Reporte de actividades del día | Diario |
| 🎯 **Semanal** | Resumen de avances de la semana | Semanal |
| 🏗️ **Por actividad** | Hitos importantes (cimientos, estructuras) | Evento |
| ⚠️ **Incidente** | Reporte de problemas o accidentes | Evento |
| 📋 **Visita** | Registro de visitas de cliente o inspección | Evento |

---

## 6. Tipos de Clima

| Clima | Icono | Descripción |
|-------|-------|-------------|
| Soleado | ☀️ | Condiciones óptimas |
| Nublado | ☁️ | Sin afectación |
| Lluvioso | 🌧️ | Posible afectación |
| Extremo | 🌪️ | Suspensión de actividades |

---

## 7. Tipos de Incidentes

| Tipo | Descripción |
|------|-------------|
| 🚨 **Accidente** | Lesión o daño a personal |
| 🔧 **Problema técnico** | Falla de equipo o material |
| ⏰ **Retraso** | Demora en entrega o trabajo |
| ❓ **Otro** | Otros incidentes |

---

## 8. Formulario de Bitácora

| Campo | Tipo | Requerido | Descripción |
|-------|------|-----------|-------------|
| Fecha | Fecha | ✅ | Día del reporte |
| Clima | Selector | ✅ | soleado, nublado, lluvioso, extremo |
| Trabajadores presentes | Número | ✅ | Cantidad de personal |
| Actividades | Lista | ✅ | Descripción, progreso, ubicación |
| Materiales | Lista | ❌ | Material, cantidad, unidad |
| Incidentes | Lista | ❌ | Tipo, descripción, estado, resolución |
| Decisiones | Lista | ❌ | Decisiones tomadas en el día |
| Personal en obra | Lista | ❌ | Nombres del personal |
| Fotos | Imágenes | ❌ | Evidencia visual (hasta 20) |

---

## 9. Componentes Técnicos

```
contrucontrol/
├── app/daily-logs/
│   ├── page.tsx              # Lista global
│   └── [id]/page.tsx         # Detalle
├── app/projects/[id]/daily-logs/
│   ├── page.tsx              # Bitácoras del proyecto
│   └── [logId]/page.tsx      # Detalle por proyecto
├── app/api/
│   ├── daily-logs/route.ts   # CRUD global
│   └── projects/[id]/daily-logs/route.ts
├── components/daily-logs/
│   ├── DailyLogForm.tsx      # Formulario completo
│   ├── DailyLogViewer.tsx    # Vista detalle
│   └── PhotoGallery.tsx      # Galería de fotos
├── components/photos/
│   └── PhotoUploadComponent.tsx
├── core/logs/domain/
│   └── daily-log.entity.ts
└── db/schema/
    ├── daily-logs.ts
    └── photos.ts
```

---

## 10. Schema de Base de Datos

```typescript
// daily_logs
export const dailyLogs = sqliteTable('daily_logs', {
  id: text('id').primaryKey(),
  orgId: text('org_id').notNull(),
  projectId: text('project_id').notNull(),
  date: integer('date', { mode: 'timestamp' }).notNull(),
  weather: text('weather', { 
    enum: ['soleado', 'nublado', 'lluvioso', 'extremo'] 
  }).notNull(),
  workersPresent: integer('workers_present').notNull().default(0),
  decisions: text('decisions').notNull(), // JSON array
  personnelOnSite: text('personnel_on_site').notNull(), // JSON array
  photos: text('photos').notNull(), // JSON array of URLs
  createdBy: text('created_by').notNull(),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull(),
});

// daily_log_activities
export const dailyLogActivities = sqliteTable('daily_log_activities', {
  id: text('id').primaryKey(),
  dailyLogId: text('daily_log_id').notNull(),
  description: text('description').notNull(),
  progress: text('progress'),
  location: text('location'),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
});

// daily_log_materials
export const dailyLogMaterials = sqliteTable('daily_log_materials', {
  id: text('id').primaryKey(),
  dailyLogId: text('daily_log_id').notNull(),
  materialName: text('material_name').notNull(),
  quantity: integer('quantity').notNull(),
  unit: text('unit').notNull(),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
});

// daily_log_incidents
export const dailyLogIncidents = sqliteTable('daily_log_incidents', {
  id: text('id').primaryKey(),
  dailyLogId: text('daily_log_id').notNull(),
  type: text('type', { 
    enum: ['accidente', 'problema_tecnico', 'retraso', 'otro'] 
  }).notNull(),
  description: text('description').notNull(),
  resolved: integer('resolved', { mode: 'boolean' }).default(false),
  resolution: text('resolution'),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
});

// photos
export const photos = sqliteTable('photos', {
  id: text('id').primaryKey(),
  dailyLogId: text('daily_log_id'),
  projectId: text('project_id').notNull(),
  orgId: text('org_id').notNull(),
  url: text('url').notNull(),
  thumbnailUrl: text('thumbnail_url'),
  description: text('description'),
  uploadedAt: integer('uploaded_at', { mode: 'timestamp' }).notNull(),
  uploadedBy: text('uploaded_by').notNull(),
  originalFileName: text('original_file_name').notNull(),
  fileSize: integer('file_size').notNull(),
  width: integer('width'),
  height: integer('height'),
  capturedAt: integer('captured_at', { mode: 'timestamp' }),
  locationLatitude: integer('location_latitude'),
  locationLongitude: integer('location_longitude'),
  device: text('device'),
});
```

---

## 11. Permisos por Rol

| Acción | Admin | Gerente | Residente | Contador |
|--------|-------|---------|-----------|----------|
| Ver bitácoras | ✅ | ✅ | ✅ | ❌ |
| Crear bitácora | ✅ | ✅ | ✅ | ❌ |
| Editar bitácora | ✅ | ✅ | ✅ | ❌ |
| Eliminar bitácora | ✅ | ✅ | ❌ | ❌ |
| Subir fotos | ✅ | ✅ | ✅ | ❌ |
| Generar PDF | ✅ | ✅ | ✅ | ❌ |
| Ver todas las bitácoras | ✅ | ✅ | ❌ | ❌ |

---

## 12. Uso de las Bitácoras

1. **Evidencia legal**: Documento que respalda el avance de obra
2. **Comunicación**: Registro de comunicación con el cliente
3. **Control**: Seguimiento del progreso del proyecto
4. **Protección**: Respaldo en caso de controversias
5. **Historial**: Memoria técnica del proyecto

---

---

## 13. Referencia de Pantallas del Prototipo

| Pantalla | Screen ID | Sección | Estado |
|----------|-----------|---------|--------|
| Historial de Bitácoras | `0231aebe16ea417aac58271d4e3e0961` | Lista | ✅ |
| Nueva Entrada de Bitácora | `37e90cbd473f4942b49eb1eca344cb34` | Crear | ✅ |
| Nueva Entrada de Bitácora | `a6ab959ba2a94000b23746559d46a971` | Crear | ✅ |
| Nueva Entrada de Bitácora | `f4ec1f0784e4419a93855904867ef8a9` | Crear | ✅ |
| Resumen de Incidencia Registrada 2.0 | `85689a11281c4a3eb36609df859d8301` | Incidencias | ✅ |

### Pantallas Generadas (Nuevas):
| Lista de Bitácoras 2.0 | `4ca7a46e0a004689887c0c8acb811e6f` | Lista con filtros | ✅ |
| Detalle de Bitácora de Obra 2.0 | `3031d262fdff462fb892f0093052551c` | Detalle | ✅ |

---

**Última actualización:** 2026-01-29
**Versión:** 2.1 (Mobile-First + Prototipos)
