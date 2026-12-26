# Módulo de Inventario y Herramientas

## Vigente: leer antes del documento original

**Historias:** CC-1202, CC-1203, CC-1301, en el [backlog](../10-plan-scrum-y-backlog.md).

Donde el original difiera, manda esto:

- Incluye materiales y herramienta, con reglas distintas.
- La existencia se calcula de los movimientos; no se captura.
- Cada herramienta física es un registro.
- El contador puede consultar.

General: aplican la [matriz de permisos](../07-permisos-y-seguridad.md), el [modelo de datos](../03-modelo-de-datos.md) y el [contrato de API](../05-contrato-api.md) vigentes. Las menciones a "Implementado" no están verificadas contra el código.

---

*Desde aquí, el documento original sin cambios.*

**Estado:** Especificado, sin código. Las rutas de archivos y los esquemas SQLite de este documento son antecedentes, no código existente
**Rutas:** `/inventory`, `/inventory/locations/[id]`, `/inventory/items/[id]`
**Componentes:** `InventoryList`, `InventoryMaster`, `InventoryDetail`, `InventoryItemForm`, `TransferForm`, `RetireForm`, `RentalForm`, `AdjustmentForm`, `InventoryMovementList`, `LowStockAlerts`, `RentalsAlertsDashboard`, `InventoryItemCard`

---

## 1. Visión General

El módulo de Inventario permite gestionar:
- Herramientas y activos de la empresa
- Múltiples ubicaciones (bodegas, obras)
- Movimientos entre ubicaciones
- Rentas a terceros
- Bajas por daño/robo/venta

> *"El inventario se refiere a toda la herramienta propia de la empresa que está en diversos lugares: en la obra tal, o en bodegas"*

---

## 2. Vista por Ubicación (Mobile-First)

> **Prototipo:** `Inventario y Stock` (Screen IDs: `152ca93392a140e888125e62d6b2c291`, `6180b53a51aa457b88546b9f33f2d5ca`)
> **Detalle:** `Detalle de Insumo con KPIs 2.0` (Screen ID: `693146d64a0f4e26b54bd82281926a0f`)
> **Movimientos:** `Movimiento de Almacén` (Screen ID: `eecf4077234847debcbd0b59c10797b7`)

```
┌─────────────────────────────────────┐
│  ←  Inventario                🔍 ⋮ │
├─────────────────────────────────────┤
│                                     │
│  [Por Ubicación][Maestro][Rentas]   │
│  ══════════════                     │
│  [Movimientos]                      │
│                                     │
│  📍 UBICACIONES DE INVENTARIO       │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  🏢 Bodega Central          │    │
│  │  ─────────────────────────  │    │
│  │  45 items · $125,000        │    │
│  │  [Ver contenido →]          │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  🏗️ Obra Casa López         │    │
│  │  ─────────────────────────  │    │
│  │  23 items · $45,000         │    │
│  │  [Ver contenido →]          │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  🏗️ Obra Bodega Norte       │    │
│  │  ─────────────────────────  │    │
│  │  31 items · $68,000         │    │
│  │  [Ver contenido →]          │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  ➕ Crear nueva ubicación   │    │
│  └─────────────────────────────┘    │
│                                     │
├─────────────────────────────────────┤
│                    ┌─────┐          │
│                    │  ➕ │  FAB     │
│                    └─────┘          │
└─────────────────────────────────────┘
```

---

## 3. Inventario Maestro

> *"El inventario maestro es TODO el inventario parejo, sin importar en qué bodega está"*

```
┌─────────────────────────────────────┐
│  ←  Inventario Maestro        🔍 ⋮ │
├─────────────────────────────────────┤
│                                     │
│  99 items · Valor: $238,000         │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  🔧 Vibrador de concreto    │    │
│  │  ─────────────────────────  │    │
│  │  Cantidad: 1                │    │
│  │  Ubicación: Bodega Central  │    │
│  │  Valor: $10,000             │    │
│  │  Estado: ✅ Disponible      │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  🔄 Revolvedora 1 saco      │    │
│  │  ─────────────────────────  │    │
│  │  Cantidad: 2                │    │
│  │  Ubicación: Casa López      │    │
│  │  Valor: $15,000             │    │
│  │  Estado: 🔧 En uso          │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  🔨 Rotomartillo            │    │
│  │  ─────────────────────────  │    │
│  │  Cantidad: 3                │    │
│  │  Ubicación: Varias          │    │
│  │  Valor: $12,000             │    │
│  │  Estado: ✅ Disponible      │    │
│  └─────────────────────────────┘    │
│                                     │
│  ─────────────────────────────────  │
│  [Mover] [Rentar] [Dar de baja]     │
│                                     │
└─────────────────────────────────────┘
```

---

## 4. Registrar Renta de Activo

> *"Del inventario yo puedo decir: el ingeniero me dijo que le rentaron una revolvedora. La voy a rentar por semana"*

```
┌─────────────────────────────────────┐
│  ════  Rentar Activo                │
├─────────────────────────────────────┤
│                                     │
│  ┌─────────────────────────────┐    │
│  │  Activo a rentar            │    │
│  │  [Revolvedora 1 saco ▼]     │    │
│  └─────────────────────────────┘    │
│                                     │
│  Tipo de renta:                     │
│  ○ Por día  ● Por semana  ○ Por mes │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  Precio de renta            │    │
│  │  [$ 500.00 / semana       ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  Rentado a                  │    │
│  │  [Nombre del cliente      ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  Fecha inicio               │    │
│  │  [27/01/2026              ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  Fecha fin estimada         │    │
│  │  [03/02/2026              ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ¿Se pagó al momento?               │
│  ○ Sí  ● No                         │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  Fecha compromiso pago      │    │
│  │  [30/01/2026              ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │    ✅ Confirmar Renta       │    │
│  └─────────────────────────────┘    │
│                                     │
└─────────────────────────────────────┘
```

---

## 5. Dar de Baja

> *"Dar de baja: todo esto me tiene que aparecer. Fulanito dio de baja una pala porque la rompieron"*

```
┌─────────────────────────────────────┐
│  ════  Dar de Baja Activo           │
├─────────────────────────────────────┤
│                                     │
│  Activo: Pala cuadrada              │
│  Ubicación: Obra Casa López         │
│  Valor en libros: $350              │
│                                     │
│  ─────────────────────────────────  │
│                                     │
│  Motivo de baja:                    │
│  ○ Deterioro / Desgaste            │
│  ● Daño / Rotura                   │
│  ○ Robo / Extravío                 │
│  ○ Venta                           │
│  ○ Otro                            │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  Descripción                │    │
│  │  [Se rompió el mango      ] │    │
│  │  [durante excavación      ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  Responsable (si aplica)    │    │
│  │  [Ninguno ▼]                │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │    🗑️ Confirmar Baja        │    │
│  └─────────────────────────────┘    │
│                                     │
└─────────────────────────────────────┘
```

---

## 6. Historial de Movimientos

> *"En el historial de movimientos, pues para donde va cierta pala que ya la movimos de la bodega 1 a la bodega 2"*

```
┌─────────────────────────────────────┐
│  📋 HISTORIAL DE MOVIMIENTOS        │
├─────────────────────────────────────┤
│                                     │
│  ┌─────────────────────────────┐    │
│  │  18/Ene · 🚚 Traslado       │    │
│  │  Vibrador: Bodega → Casa L. │    │
│  │  Por: Juan Pérez            │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  17/Ene · 🗑️ Baja           │    │
│  │  Pala cuadrada - Rotura     │    │
│  │  Por: Juan Pérez            │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  15/Ene · 💰 Renta          │    │
│  │  Revolvedora - Externo      │    │
│  │  Por: Ana Torres            │    │
│  └─────────────────────────────┘    │
│                                     │
└─────────────────────────────────────┘
```

---

## 7. Estados del Activo

| Estado | Descripción |
|--------|-------------|
| ✅ Disponible | En inventario, listo para usar |
| 🔧 En uso | Asignado a proyecto |
| 🚚 En tránsito | Siendo movido |
| 💰 Rentado | Rentado a tercero |
| ⚠️ En reparación | Requiere mantenimiento |
| 🗑️ Dado de baja | Fuera del inventario |

---

## 8. Componentes Técnicos

```
contrucontrol/
├── app/inventory/
│   ├── page.tsx
│   ├── locations/[id]/page.tsx
│   └── items/[id]/page.tsx
├── components/inventory/
│   ├── InventoryList.tsx
│   ├── InventoryMaster.tsx
│   ├── InventoryDetail.tsx
│   ├── InventoryItemForm.tsx
│   ├── InventoryItemCard.tsx
│   ├── TransferForm.tsx
│   ├── RetireForm.tsx
│   ├── RentalForm.tsx
│   ├── AdjustmentForm.tsx
│   ├── InventoryMovementList.tsx
│   ├── LowStockAlerts.tsx
│   └── RentalsAlertsDashboard.tsx
└── db/schema/
    ├── inventory-items.ts
    ├── inventory-stock.ts
    ├── inventory-locations.ts
    ├── inventory-movements.ts
    └── inventory-rentals.ts
```

---

## 9. Permisos por Rol

| Acción | Admin | Gerente | Residente | Contador |
|--------|-------|---------|-----------|----------|
| Ver inventario | ✅ | ✅ | ✅ | ❌ |
| Agregar item | ✅ | ✅ | ❌ | ❌ |
| Mover entre ubicaciones | ✅ | ✅ | ✅ | ❌ |
| Registrar renta | ✅ | ✅ | ❌ | ❌ |
| Dar de baja | ✅ | ✅ | ❌ | ❌ |
| Ver movimientos | ✅ | ✅ | ✅ | ❌ |

---

---

## 10. Referencia de Pantallas del Prototipo

| Pantalla | Screen ID | Sección | Estado |
|----------|-----------|---------|--------|
| Inventario y Stock | `152ca93392a140e888125e62d6b2c291` | Vista Principal | ✅ |
| Inventario y Stock | `6180b53a51aa457b88546b9f33f2d5ca` | Vista Principal | ✅ |
| Detalle de Insumo con KPIs 2.0 | `693146d64a0f4e26b54bd82281926a0f` | Detalle | ✅ |
| Movimiento de Almacén | `eecf4077234847debcbd0b59c10797b7` | Movimientos | ✅ |

### Pantallas Generadas (Nuevas):
| Registrar Renta de Activo 2.0 | `9900e607db0045edbeba60736a3679a4` | Rentas | ✅ |
| Dar de Baja Activo 2.0 | `d6b1fe5d393244049d63bc20d5309ece` | Bajas | ✅ |
| Historial de Movimientos 2.0 | `1d7822e30fb747a6904770b233b43865` | Historial | ✅ |
| Inventario por Ubicación 2.0 | `1aeede5523434cb8becb10b0055748a9` | Vista Ubicaciones | ✅ |
| Inventario Maestro 2.0 | `4b61788a3d594e269cd7ea8a7d4f9f9c` | Vista Maestro | ✅ |

---

**Última actualización:** 2026-01-29
**Versión:** 2.1 (Mobile-First + Prototipos)
