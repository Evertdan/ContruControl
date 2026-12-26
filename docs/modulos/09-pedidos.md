# Módulo de Pedidos y Compras

## Vigente: leer antes del documento original

**Historias:** CC-1103, CC-1104, CC-1201, en el [backlog](../10-plan-scrum-y-backlog.md).

Donde el original difiera, manda esto:

- Agrega los estados "Por aprobar", "Rechazado" y "Cerrado con faltantes".
- Usa los mismos límites de aprobación que los gastos.
- Una recepción agrupa varios renglones y separa correcto, faltante y dañado.
- La recepción crea la cuenta por pagar; pagarla no duplica el costo.

General: aplican la [matriz de permisos](../07-permisos-y-seguridad.md), el [modelo de datos](../03-modelo-de-datos.md) y el [contrato de API](../05-contrato-api.md) vigentes. Las menciones a "Implementado" no están verificadas contra el código.

---

*Desde aquí, el documento original sin cambios.*

**Estado:** Especificado, sin código. Las rutas de archivos y los esquemas SQLite de este documento son antecedentes, no código existente
**Rutas:** `/purchase-orders`, `/purchase-orders/new`, `/purchase-orders/[id]`
**Componentes:** `PurchaseOrderList`, `PurchaseOrderForm`, `PurchaseOrderDetail`, `ReceptionForm`, `ReceptionItemRow`, `MissingItemForm`, `ReceptionHistory`, `PhotoCapture`

---

## 1. Visión General

El módulo de Pedidos permite:
- Crear pedidos a proveedores
- Recepción parcial de materiales
- Seguimiento de entregas pendientes
- Registro fotográfico de recepciones
- Reporte de faltantes o daños

---

## 2. Lista de Pedidos (Mobile-First)

### 2.1 Vista Principal

> **Prototipo:** `Estado de Pedidos y Suministros` (Screen ID: `58245f2c45af4ef385df267ec038e402`)

```
┌─────────────────────────────────────┐
│  ←  Pedidos                   🔍 ⋮ │
├─────────────────────────────────────┤
│                                     │
│  [Todos][Pendientes][Recibidos]     │
│  ══════                             │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📦 PED-2026-0045           │    │
│  │  ─────────────────────────  │    │
│  │  🏪 Materiales del Centro   │    │
│  │  🏗️ Casa López              │    │
│  │  ─────────────────────────  │    │
│  │  Total: $12,500             │    │
│  │  Items: 5                   │    │
│  │  ─────────────────────────  │    │
│  │  Estado: 🟡 Pendiente       │    │
│  │  Fecha: 25/Ene/2026         │    │
│  │  ─────────────────────────  │    │
│  │  [Ver detalles →]           │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📦 PED-2026-0044           │    │
│  │  ─────────────────────────  │    │
│  │  🏪 Ferretería López        │    │
│  │  🏗️ Bodega Norte            │    │
│  │  ─────────────────────────  │    │
│  │  Total: $8,200              │    │
│  │  Items: 12                  │    │
│  │  ─────────────────────────  │    │
│  │  Estado: 🟠 Parcial (8/12)  │    │
│  │  Fecha: 22/Ene/2026         │    │
│  │  ─────────────────────────  │    │
│  │  [Ver detalles →]           │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📦 PED-2026-0043           │    │
│  │  ─────────────────────────  │    │
│  │  🏪 Concretos Hidalgo       │    │
│  │  🏗️ Casa López              │    │
│  │  ─────────────────────────  │    │
│  │  Total: $25,000             │    │
│  │  Estado: ✅ Recibido        │    │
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

### 2.2 Estados de Pedido

| Estado | Icono | Descripción |
|--------|-------|-------------|
| Pendiente | 🟡 | Sin recepción |
| Parcial | 🟠 | Recibido parcialmente |
| Recibido | ✅ | Completamente recibido |
| Cancelado | ❌ | Pedido cancelado |

---

## 3. Crear Nuevo Pedido

### 3.1 Formulario de Pedido

> **Prototipo:** `Nueva Solicitud de Material` (Screen ID: `78d1aed99f1943d69800405222f2a528`)

```
┌─────────────────────────────────────┐
│  ✕  Nuevo Pedido            Guardar │
├─────────────────────────────────────┤
│                                     │
│  ┌─────────────────────────────┐    │
│  │  🏪 Proveedor               │    │
│  │  [Materiales del Centro ▼]  │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  🏗️ Proyecto (opcional)     │    │
│  │  [Casa López ▼]             │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📅 Fecha requerida         │    │
│  │  [30/01/2026              ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ─────────────────────────────────  │
│  📦 ITEMS DEL PEDIDO               │
│  ─────────────────────────────────  │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  🧱 Cemento Cruz Azul       │    │
│  │  ─────────────────────────  │    │
│  │  Cantidad: [50] bultos      │    │
│  │  Precio: $185 c/u           │    │
│  │  ─────────────────────────  │    │
│  │  Subtotal: $9,250           │    │
│  │  [🗑️ Eliminar]              │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  🪨 Grava 3/4               │    │
│  │  ─────────────────────────  │    │
│  │  Cantidad: [5] m³           │    │
│  │  Precio: $450 c/u           │    │
│  │  ─────────────────────────  │    │
│  │  Subtotal: $2,250           │    │
│  │  [🗑️ Eliminar]              │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  ➕ Agregar producto        │    │
│  │  del catálogo               │    │
│  └─────────────────────────────┘    │
│                                     │
│  ─────────────────────────────────  │
│  TOTAL: $11,500                     │
│  ─────────────────────────────────  │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📝 Notas para proveedor    │    │
│  │  [Entregar en obra antes   ]│    │
│  │  [de las 10am              ]│    │
│  └─────────────────────────────┘    │
│                                     │
└─────────────────────────────────────┘
```

### 3.2 Selector de Productos

```
┌─────────────────────────────────────┐
│  ════  Agregar Producto             │
├─────────────────────────────────────┤
│                                     │
│  🔍 Buscar en catálogo...           │
│                                     │
│  Materiales del Centro              │
│  ─────────────────────────────────  │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  ☐ Cemento Cruz Azul        │    │
│  │     $185 / bulto            │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  ☑ Grava 3/4                │    │
│  │     $450 / m³               │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  ☐ Arena                    │    │
│  │     $380 / m³               │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  ☐ Varilla 3/8              │    │
│  │     $95 / pza               │    │
│  └─────────────────────────────┘    │
│                                     │
│  ─────────────────────────────────  │
│                                     │
│  ┌─────────────────────────────┐    │
│  │    Agregar seleccionados    │    │
│  │    (1 producto)             │    │
│  └─────────────────────────────┘    │
│                                     │
└─────────────────────────────────────┘
```

---

## 4. Detalle de Pedido

### 4.1 Vista de Detalle

```
┌─────────────────────────────────────┐
│  ←  PED-2026-0045             ✏️ ⋮ │
├─────────────────────────────────────┤
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📋 INFORMACIÓN             │    │
│  │  ─────────────────────────  │    │
│  │  🏪 Materiales del Centro   │    │
│  │  🏗️ Casa López              │    │
│  │  📅 Creado: 25/Ene/2026     │    │
│  │  📅 Requerido: 30/Ene/2026  │    │
│  │  ─────────────────────────  │    │
│  │  Estado: 🟡 Pendiente       │    │
│  └─────────────────────────────┘    │
│                                     │
│  ─────────────────────────────────  │
│  📦 ITEMS (5)                       │
│  ─────────────────────────────────  │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  🧱 Cemento Cruz Azul       │    │
│  │  ─────────────────────────  │    │
│  │  Pedido: 50 bultos          │    │
│  │  Recibido: 0 bultos         │    │
│  │  Pendiente: 50 bultos       │    │
│  │  ─────────────────────────  │    │
│  │  $185 × 50 = $9,250         │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  🪨 Grava 3/4               │    │
│  │  ─────────────────────────  │    │
│  │  Pedido: 5 m³               │    │
│  │  Recibido: 0 m³             │    │
│  │  Pendiente: 5 m³            │    │
│  │  ─────────────────────────  │    │
│  │  $450 × 5 = $2,250          │    │
│  └─────────────────────────────┘    │
│                                     │
│  [Ver todos los items...]           │
│                                     │
│  ─────────────────────────────────  │
│  TOTAL: $12,500                     │
│  ─────────────────────────────────  │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📥 Registrar Recepción     │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📱 Contactar Proveedor     │    │
│  └─────────────────────────────┘    │
│                                     │
└─────────────────────────────────────┘
```

---

## 5. Recepción de Pedido

### 5.1 Formulario de Recepción

> **Prototipo:** `Recepción de Material en Obra` (Screen ID: `c73643af401e494992e1ed76237dc087`)
> **Éxito:** `Resumen de Recepción Exitosa` (Screen ID: `607b82a0bea0421cb5b1dcb94a0a7e73`)

```
┌─────────────────────────────────────┐
│  ════  Registrar Recepción          │
├─────────────────────────────────────┤
│                                     │
│  PED-2026-0045                      │
│  Materiales del Centro              │
│                                     │
│  ─────────────────────────────────  │
│  📦 ITEMS A RECIBIR                │
│  ─────────────────────────────────  │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  🧱 Cemento Cruz Azul       │    │
│  │  ─────────────────────────  │    │
│  │  Pedido: 50 · Pendiente: 50 │    │
│  │  ─────────────────────────  │    │
│  │  Cantidad recibida:         │    │
│  │  [50                      ] │    │
│  │  ─────────────────────────  │    │
│  │  Estado:                    │    │
│  │  ○ OK  ○ Faltante  ○ Dañado │    │
│  │    ●                        │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  🪨 Grava 3/4               │    │
│  │  ─────────────────────────  │    │
│  │  Pedido: 5 · Pendiente: 5   │    │
│  │  ─────────────────────────  │    │
│  │  Cantidad recibida:         │    │
│  │  [4                       ] │    │
│  │  ─────────────────────────  │    │
│  │  Estado:                    │    │
│  │  ○ OK  ○ Faltante  ○ Dañado │    │
│  │         ●                   │    │
│  │  ─────────────────────────  │    │
│  │  Motivo faltante:           │    │
│  │  [No había stock completo ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ─────────────────────────────────  │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📷 Fotos de recepción      │    │
│  │  ─────────────────────────  │    │
│  │  [📷 Tomar foto]            │    │
│  │  ─────────────────────────  │    │
│  │  ┌─────┐ ┌─────┐ ┌─────┐   │    │
│  │  │ 📷  │ │ 📷  │ │  +  │   │    │
│  │  └─────┘ └─────┘ └─────┘   │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  👤 Recibido por            │    │
│  │  [Juan Pérez (auto)       ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │    ✅ Confirmar Recepción   │    │
│  └─────────────────────────────┘    │
│                                     │
└─────────────────────────────────────┘
```

### 5.2 Estados de Item en Recepción

| Estado | Descripción |
|--------|-------------|
| OK | Recibido correctamente |
| Faltante | Cantidad menor a la pedida |
| Dañado | Material dañado/defectuoso |

---

## 6. Historial de Recepciones

```
┌─────────────────────────────────────┐
│  ←  Recepciones · PED-0045      ⋮   │
├─────────────────────────────────────┤
│                                     │
│  2 recepciones registradas          │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📥 Recepción #2            │    │
│  │  27/Ene/2026 · 14:30        │    │
│  │  ─────────────────────────  │    │
│  │  • Grava 3/4: 4 m³ (faltante)│   │
│  │  ─────────────────────────  │    │
│  │  Recibido por: Pedro Ruiz   │    │
│  │  📷 2 fotos                 │    │
│  │  ─────────────────────────  │    │
│  │  [Ver detalles]             │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📥 Recepción #1            │    │
│  │  26/Ene/2026 · 09:15        │    │
│  │  ─────────────────────────  │    │
│  │  • Cemento: 50 bultos ✓     │    │
│  │  ─────────────────────────  │    │
│  │  Recibido por: Juan Pérez   │    │
│  │  📷 3 fotos                 │    │
│  │  ─────────────────────────  │    │
│  │  [Ver detalles]             │    │
│  └─────────────────────────────┘    │
│                                     │
└─────────────────────────────────────┘
```

---

## 7. Componentes Técnicos

### 7.1 Archivos Relacionados

```
contrucontrol/
├── app/purchase-orders/
│   ├── page.tsx              # Lista de pedidos
│   ├── new/page.tsx          # Nuevo pedido
│   └── [id]/page.tsx         # Detalle del pedido
├── components/
│   ├── purchase-orders/
│   │   ├── PurchaseOrderList.tsx
│   │   ├── PurchaseOrderForm.tsx
│   │   └── PurchaseOrderDetail.tsx
│   └── receptions/
│       ├── ReceptionForm.tsx
│       ├── ReceptionItemRow.tsx
│       ├── MissingItemForm.tsx
│       ├── ReceptionHistory.tsx
│       └── PhotoCapture.tsx
└── db/schema/
    ├── purchase-orders.ts
    ├── purchase-order-items.ts
    └── purchase-order-receptions.ts
```

### 7.2 Schema de Base de Datos

```typescript
// purchase-orders.ts
export const purchaseOrders = sqliteTable('purchase_orders', {
  id: text('id').primaryKey(),
  organizationId: text('organization_id').notNull(),
  supplierId: text('supplier_id').notNull(),
  projectId: text('project_id'),
  orderNumber: text('order_number').notNull(),
  status: text('status').default('pending'), // pending, partial, received, cancelled
  requiredDate: text('required_date'),
  total: integer('total').notNull(), // centavos
  notes: text('notes'),
  createdBy: text('created_by').notNull(),
  createdAt: text('created_at').default(sql`CURRENT_TIMESTAMP`),
});

// purchase-order-items.ts
export const purchaseOrderItems = sqliteTable('purchase_order_items', {
  id: text('id').primaryKey(),
  orderId: text('order_id').notNull(),
  productId: text('product_id').notNull(),
  productName: text('product_name').notNull(),
  unit: text('unit').notNull(),
  quantity: real('quantity').notNull(),
  unitPrice: integer('unit_price').notNull(),
  total: integer('total').notNull(),
  receivedQuantity: real('received_quantity').default(0),
});

// purchase-order-receptions.ts
export const purchaseOrderReceptions = sqliteTable('purchase_order_receptions', {
  id: text('id').primaryKey(),
  orderId: text('order_id').notNull(),
  itemId: text('item_id').notNull(),
  quantity: real('quantity').notNull(),
  status: text('status').notNull(), // ok, missing, damaged
  notes: text('notes'),
  photoUrls: text('photo_urls'), // JSON array
  receivedBy: text('received_by').notNull(),
  receivedAt: text('received_at').default(sql`CURRENT_TIMESTAMP`),
});
```

---

## 8. Permisos por Rol

| Acción | Admin | Gerente | Residente | Contador |
|--------|-------|---------|-----------|----------|
| Ver pedidos | ✅ | ✅ | ✅ | 👁️ |
| Crear pedido | ✅ | ✅ | ✅ | ❌ |
| Editar pedido | ✅ | ✅ | ✅ propio | ❌ |
| Cancelar pedido | ✅ | ✅ | ❌ | ❌ |
| Registrar recepción | ✅ | ✅ | ✅ | ❌ |
| Ver historial | ✅ | ✅ | ✅ | 👁️ |

---

---

## 9. Referencia de Pantallas del Prototipo

| Pantalla | Screen ID | Sección | Estado |
|----------|-----------|---------|--------|
| Estado de Pedidos y Suministros | `58245f2c45af4ef385df267ec038e402` | Lista | ✅ |
| Nueva Solicitud de Material | `78d1aed99f1943d69800405222f2a528` | Crear | ✅ |
| Recepción de Material en Obra | `c73643af401e494992e1ed76237dc087` | Recepción | ✅ |
| Resumen de Recepción Exitosa | `607b82a0bea0421cb5b1dcb94a0a7e73` | Recepción | ✅ |

### Pantallas Generadas (Nuevas):
| Lista de Pedidos 2.0 | `e790ca9ae5164757922285ec316b7289` | Lista con tabs | ✅ |
| Detalle de Pedido 2.0 | `28af8be87f1a4033bd5d1bcffc2920f4` | Detalle | ✅ |
| Historial de Recepciones 2.0 | `ab497c93deae4a78ae5e0d369cd455ba` | Historial | ✅ |

---

**Última actualización:** 2026-01-29
**Versión:** 2.1 (Mobile-First + Prototipos)
