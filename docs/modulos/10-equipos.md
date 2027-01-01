# Módulo de Equipos y Maquinaria

## Vigente: leer antes del documento original

**Historias:** CC-1302 a CC-1304, en el [backlog](../10-plan-scrum-y-backlog.md).

Donde el original difiera, manda esto:

- Una falla leve o media no detiene el equipo; una crítica sí.
- El uso de un equipo propio carga a la obra solo su costo base; operador y combustible llegan por prenómina y gastos. Uno rentado no carga uso.
- Uno que se mide en kilómetros también carga por hora: el uso pide las horas que trabajó.
- Solo el Admin anula el último uso, con motivo, y solo él registra «Sin obra» el uso de un equipo asignado.
- Con cero horas de uso, el costo por hora muestra "Sin datos".
- El gerente crea y edita equipos, y en sus obras registra uso y reporta fallas; el contador ve costos.

General: aplican la [matriz de permisos](../07-permisos-y-seguridad.md), el [modelo de datos](../03-modelo-de-datos.md) y el [contrato de API](../05-contrato-api.md) vigentes. Las menciones a "Implementado" no están verificadas contra el código.

---

*Desde aquí, el documento original sin cambios.*

**Estado:** Especificado, sin código. Las rutas de archivos y los esquemas SQLite de este documento son antecedentes, no código existente
**Rutas:** `/equipment`, `/equipment/new`, `/equipment/[id]`, `/equipment/[id]/maintenance`
**Componentes:** `EquipmentList`, `EquipmentForm`, `UsageForm`, `CostReport`

---

## 1. Visión General

El módulo de Equipos permite gestionar:
- Registro de equipos y vehículos
- Control de mantenimiento preventivo
- Reporte de fallas
- Seguimiento de uso y costos por hora
- Carga de combustible

> *"El tema de equipos es un poco más complejo: alta, nombre, tipo, propiedad, costo fijo mensual, horas de uso, intervalo de mantenimiento, consumo de combustible"*

---

## 2. Lista de Equipos (Mobile-First)

> **Prototipo:** `Detalle Maquinaria con KPIs 2.0` (Screen ID: `4d0a85f9bcad4fbe8cd790437edd7256`)
> **Reporte:** `Reporte de Maquinaria 2.0` (Screen ID: `7e699ff7efbc4f4084637b7749f9cf45`)

```
┌─────────────────────────────────────┐
│  ←  Equipos                   🔍 ⋮ │
├─────────────────────────────────────┤
│                                     │
│  [Activos][En Mant.][Historial]     │
│  ════════                           │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  🚜 Retroexcavadora CAT 320 │    │
│  │  ─────────────────────────  │    │
│  │  Tipo: Maquinaria · Propia  │    │
│  │  Estado: ● Activo           │    │
│  │  ─────────────────────────  │    │
│  │  Contador: 2,500 hrs        │    │
│  │  Próx. mant: 3,000 hrs      │    │
│  │  ─────────────────────────  │    │
│  │  📍 Obra Bodega Norte       │    │
│  │  💰 $487.50/hr              │    │
│  │  ─────────────────────────  │    │
│  │  [Ver detalles →]           │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  🚗 Camioneta Ford F-150    │    │
│  │  ─────────────────────────  │    │
│  │  Tipo: Vehículo · Propia    │    │
│  │  Estado: 🔴 Falla           │    │
│  │  ─────────────────────────  │    │
│  │  Km: 85,000                 │    │
│  │  ⚠️ Fuga sistema enfriamiento│   │
│  │  ─────────────────────────  │    │
│  │  [Ver detalles →]           │    │
│  └─────────────────────────────┘    │
│                                     │
├─────────────────────────────────────┤
│                    ┌─────┐          │
│                    │  ➕ │  FAB     │
│                    └─────┘          │
└─────────────────────────────────────┘
```

---

## 3. Formulario de Alta de Equipo

| Campo | Tipo | Requerido | Descripción |
|-------|------|-----------|-------------|
| Nombre | Texto | ✅ | Ej: "Retroexcavadora CAT 320" |
| Tipo | Selector | ✅ | Maquinaria / Vehículo |
| Propiedad | Selector | ✅ | Propia / Rentada |
| Costo fijo mensual | Moneda | ✅ | Renta o depreciación |
| Horas de uso al mes | Número | ✅ | Promedio mensual |
| Unidad de seguimiento | Selector | ✅ | Kilómetros / Horas |
| Valor actual contador | Número | ✅ | Km u horas actuales |
| Intervalo mantenimiento | Número | ✅ | Cada cuántas hrs/km |
| Litros consumo (prueba) | Número | ✅ | Para cálculo rendimiento |
| Hrs/km en ese consumo | Número | ✅ | Para cálculo rendimiento |
| Precio combustible | Moneda | ✅ | Precio actual por litro |
| Operador asignado | Selector | ❌ | Operador del equipo |

### Cálculos Automáticos

```
Costo por hora = Costo fijo mensual / Horas uso mes
Rendimiento = Litros / Horas
Costo combustible/hr = Rendimiento × Precio combustible
Costo total/hr = Costo base + Costo combustible + Costo operador
```

---

## 4. Detalle del Equipo

> **Prototipo Asignación:** `Asignación de Maquinaria 2.0` (Screen ID: `b18cb9fadb1c4f1c86bd15d3026addbb`)
> **BottomSheet:** `Asignación con BottomSheet 2.0` (Screen ID: `105179f04e824cdfb04984507ba18782`)
> **Confirmar:** `Confirmar Asignación de Equipo 2.0` (Screen ID: `d811b14f650a400a99576150f456e7cd`)

```
┌─────────────────────────────────────┐
│  ←  Retroexcavadora CAT 320   ✏️ ⋮ │
├─────────────────────────────────────┤
│                                     │
│  [Info][Uso y Mant.][Historial]     │
│  ════                               │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  💰 COSTOS POR HORA         │    │
│  │  ─────────────────────────  │    │
│  │  Costo base:       $250.00  │    │
│  │  Costo operador:    $62.50  │    │
│  │  Costo combustible:$175.00  │    │
│  │  ═════════════════════════  │    │
│  │  TOTAL:           $487.50/hr│    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  ⚡ ACCIONES                │    │
│  │  [⛽ Cargar Combustible]    │    │
│  │  [🔧 Registrar Mantenimiento]│   │
│  │  [⚠️ Reportar Falla]        │    │
│  │  [📍 Asignar a Proyecto]    │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📍 TRABAJO ACTIVO          │    │
│  │  ─────────────────────────  │    │
│  │  Ubicación: Bodega Norte    │    │
│  │  Desde: 10/Dic/2025         │    │
│  │  Estado: ● Operando         │    │
│  └─────────────────────────────┘    │
│                                     │
└─────────────────────────────────────┘
```

---

## 5. Reporte de Falla

```
┌─────────────────────────────────────┐
│  ════  Reportar Falla               │
├─────────────────────────────────────┤
│                                     │
│  Equipo: Retroexcavadora CAT 320    │
│                                     │
│  Tipo de falla:                     │
│  ○ Mecánica  ○ Eléctrica           │
│  ○ Hidráulica  ○ Otra              │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  Descripción de la falla    │    │
│  │  [Fuga en sistema hidráulico]│   │
│  └─────────────────────────────┘    │
│                                     │
│  Severidad:                         │
│  ○ Leve (puede operar)             │
│  ● Media (operación limitada)      │
│  ○ Crítica (no puede operar)       │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📷 Foto del problema       │    │
│  │  [Tomar foto]               │    │
│  └─────────────────────────────┘    │
│                                     │
│  ⚠️ Al reportar, el equipo cambiará│
│  automáticamente a "En reparación" │
│                                     │
│  ┌─────────────────────────────┐    │
│  │    ⚠️ Reportar Falla        │    │
│  └─────────────────────────────┘    │
│                                     │
└─────────────────────────────────────┘
```

---

## 6. Estados del Equipo

| Estado | Icono | Descripción |
|--------|-------|-------------|
| Activo | ● verde | Operando normalmente |
| Falla | 🔴 rojo | Requiere reparación |
| En mantenimiento | 🔧 amarillo | Mantenimiento programado |
| Inactivo | ⬛ gris | No asignado |
| En tránsito | 🚚 azul | Siendo trasladado |

---

## 7. Historial del Equipo

> **Prototipo:** `Historial de Mantenimiento 2.0` (Screen ID: `207ac9b3f2554f6d9c0abd4c8fafc3e7`)
> **Nuevo registro:** `Nuevo Registro de Mantenimiento 2.0` (Screen ID: `08ede5d7bc5b4067853862a11ac7dcba`)
> **Aviso inline:** `Aviso de Mantenimiento Inline 2.0` (Screen ID: `9304f44629c040729d40ff671da1c5ae`)
> **Sistema:** `Mantenimiento del Sistema 2.0` (Screen IDs: `692d071a501d42fdbcde1af86215b314`, `b032347d8aee4eb3a01f903f71580436`)

> *"El historial es: la moto le cargué combustible tal día, la moto la arreglé, la moto requiere una reparación... es un historial de todo eso"*

```
┌─────────────────────────────────────┐
│  Filtrar: [Todos ▼]                 │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  18/Ene · ⚠️ Falla          │    │
│  │  Reportada fuga hidráulica  │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  17/Ene · ⛽ Combustible    │    │
│  │  200 L diésel · $5,600      │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  10/Ene · 🔧 Mantenimiento  │    │
│  │  Cambio aceite y filtros    │    │
│  │  $3,500                     │    │
│  └─────────────────────────────┘    │
│                                     │
└─────────────────────────────────────┘
```

---

## 8. Componentes Técnicos

```
contrucontrol/
├── app/equipment/
│   ├── page.tsx
│   ├── new/page.tsx
│   └── [id]/
│       ├── page.tsx
│       └── maintenance/page.tsx
├── components/
│   ├── equipment/
│   │   ├── EquipmentList.tsx
│   │   └── EquipmentForm.tsx
│   └── usage/
│       ├── UsageForm.tsx
│       └── CostReport.tsx
└── db/schema/
    ├── equipment.ts
    ├── equipment-usage.ts
    ├── equipment-documents.ts
    └── maintenance-events.ts
```

---

## 9. Permisos por Rol

| Acción | Admin | Gerente | Residente | Contador |
|--------|-------|---------|-----------|----------|
| Ver equipos | ✅ | ✅ | ✅ | ❌ |
| Crear equipo | ✅ | ✅ | ❌ | ❌ |
| Reportar falla | ✅ | ✅ | ✅ | ❌ |
| Registrar uso | ✅ | ✅ | ✅ | ❌ |
| Ver costos | ✅ | ✅ | 👁️ | ✅ |

---

---

## 10. Referencia de Pantallas del Prototipo

| Pantalla | Screen ID | Sección | Estado |
|----------|-----------|---------|--------|
| Detalle Maquinaria con KPIs 2.0 | `4d0a85f9bcad4fbe8cd790437edd7256` | Lista/Detalle | ✅ |
| Reporte de Maquinaria 2.0 | `7e699ff7efbc4f4084637b7749f9cf45` | Reportes | ✅ |
| Asignación de Maquinaria 2.0 | `b18cb9fadb1c4f1c86bd15d3026addbb` | Asignación | ✅ |
| Asignación con BottomSheet 2.0 | `105179f04e824cdfb04984507ba18782` | Asignación | ✅ |
| Confirmar Asignación de Equipo 2.0 | `d811b14f650a400a99576150f456e7cd` | Asignación | ✅ |
| Nuevo Registro de Mantenimiento 2.0 | `08ede5d7bc5b4067853862a11ac7dcba` | Mantenimiento | ✅ |
| Historial de Mantenimiento 2.0 | `207ac9b3f2554f6d9c0abd4c8fafc3e7` | Mantenimiento | ✅ |
| Aviso de Mantenimiento Inline 2.0 | `9304f44629c040729d40ff671da1c5ae` | Mantenimiento | ✅ |
| Mantenimiento del Sistema 2.0 | `692d071a501d42fdbcde1af86215b314` | Sistema | ✅ |
| Mantenimiento del Sistema 2.0 | `b032347d8aee4eb3a01f903f71580436` | Sistema | ✅ |

### Pantallas Generadas (Nuevas):
| Lista de Equipos 2.0 | `d7c183e951864b4d9c415213679e8d69` | Lista con tabs | ✅ |
| Alta de Equipo y Maquinaria 2.0 | `a390f3a5f27e44019514320d35ce1a31` | Formulario | ✅ |
| Reportar Falla de Equipo 2.0 | `ea485da467e741b0ac4011cb6ef7aae7` | Reporte | ✅ |

---

**Última actualización:** 2026-01-29
**Versión:** 2.1 (Mobile-First + Prototipos)
