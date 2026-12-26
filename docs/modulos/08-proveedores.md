# Módulo de Proveedores

## Vigente: leer antes del documento original

**Historias:** CC-1101, CC-1102, en el [backlog](../10-plan-scrum-y-backlog.md).

Donde el original difiera, manda esto:

- El residente crea proveedores, pero no los edita.
- Los productos se ligan a un material maestro para comparar precios entre proveedores.

General: aplican la [matriz de permisos](../07-permisos-y-seguridad.md), el [modelo de datos](../03-modelo-de-datos.md) y el [contrato de API](../05-contrato-api.md) vigentes. Las menciones a "Implementado" no están verificadas contra el código.

---

*Desde aquí, el documento original sin cambios.*

**Estado:** Especificado, sin código. Las rutas de archivos y los esquemas SQLite de este documento son antecedentes, no código existente
**Rutas:** `/suppliers`, `/suppliers/[id]`
**Componentes:** `SupplierList`, `SupplierForm`, `SupplierDetail`, `SupplierCatalog`, `ProductPriceHistory`, `ProductForm`

---

## 1. Visión General

El módulo de Proveedores permite gestionar:
- Directorio de proveedores
- Catálogo de productos por proveedor
- Historial de precios
- Historial de compras

---

## 2. Directorio de Proveedores (Mobile-First)

### 2.1 Lista Principal

> **Prototipo:** `Directorio de Proveedores 2.0 Refinado` (Screen ID: `856461673f4944d6a3d7815f392c5940`)
> **Alternativa:** `Proveedores con ListItem 2.0 Refinado` (Screen ID: `fa3997b384c346a8bcdab3aeeb27f1d6`)

```
┌─────────────────────────────────────┐
│  ←  Proveedores               🔍 ⋮ │
├─────────────────────────────────────┤
│                                     │
│  🔍 Buscar proveedor...             │
│                                     │
│  15 proveedores                     │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  🏪 Materiales del Centro   │    │
│  │  ─────────────────────────  │    │
│  │  📱 771-123-4567            │    │
│  │  📍 Pachuca, Hidalgo        │    │
│  │  ─────────────────────────  │    │
│  │  🏷️ Cemento, Varilla, Block │    │
│  │  📦 45 productos            │    │
│  │  ─────────────────────────  │    │
│  │  [Ver catálogo →]           │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  🏪 Ferretería López        │    │
│  │  ─────────────────────────  │    │
│  │  📱 771-234-5678            │    │
│  │  📍 Pachuca, Hidalgo        │    │
│  │  ─────────────────────────  │    │
│  │  🏷️ Herramientas, Eléctrico │    │
│  │  📦 120 productos           │    │
│  │  ─────────────────────────  │    │
│  │  [Ver catálogo →]           │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  🏪 Concretos Hidalgo       │    │
│  │  ─────────────────────────  │    │
│  │  📱 771-345-6789            │    │
│  │  📍 Tizayuca, Hidalgo       │    │
│  │  ─────────────────────────  │    │
│  │  🏷️ Concreto premezclado   │    │
│  │  📦 8 productos             │    │
│  │  ─────────────────────────  │    │
│  │  [Ver catálogo →]           │    │
│  └─────────────────────────────┘    │
│                                     │
├─────────────────────────────────────┤
│                    ┌─────┐          │
│                    │  ➕ │  FAB     │
│                    └─────┘          │
└─────────────────────────────────────┘
```

---

## 3. Detalle de Proveedor

### 3.1 Vista con Tabs

> **Prototipo:** `Detalle de Proveedor con KPIs 2.0` (Screen ID: `359713cceb9b422f894f65a5e5c8af9f`)

```
┌─────────────────────────────────────┐
│  ←  Materiales del Centro     ✏️ ⋮ │
├─────────────────────────────────────┤
│                                     │
│  [Info][Catálogo][Compras]          │
│  ════                               │
│                                     │
├─────────────────────────────────────┤
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📋 INFORMACIÓN             │    │
│  │  ─────────────────────────  │    │
│  │  Contacto: Juan Martínez    │    │
│  │  📱 771-123-4567            │    │
│  │  📧 ventas@matcentro.com    │    │
│  │  📍 Blvd. Colosio 123       │    │
│  │     Pachuca, Hidalgo        │    │
│  │  ─────────────────────────  │    │
│  │  [📱 Llamar] [💬 WhatsApp]  │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📊 ESTADÍSTICAS            │    │
│  │  ─────────────────────────  │    │
│  │  Productos: 45              │    │
│  │  Pedidos totales: 23        │    │
│  │  Total compras: $156,000    │    │
│  │  Último pedido: 15/Ene/2026 │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  ⚡ ACCIONES                │    │
│  │  ─────────────────────────  │    │
│  │  [📦 Crear pedido]          │    │
│  │  [➕ Agregar producto]      │    │
│  └─────────────────────────────┘    │
│                                     │
└─────────────────────────────────────┘
```

### 3.2 Tab: Catálogo de Productos

```
┌─────────────────────────────────────┐
│  ←  Materiales del Centro     ✏️ ⋮ │
├─────────────────────────────────────┤
│                                     │
│  [Info][Catálogo][Compras]          │
│        ════════                     │
│                                     │
├─────────────────────────────────────┤
│                                     │
│  🔍 Buscar producto...              │
│                                     │
│  45 productos                       │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  🧱 Cemento Cruz Azul       │    │
│  │  ─────────────────────────  │    │
│  │  Bulto 50kg                 │    │
│  │  ─────────────────────────  │    │
│  │  Precio actual: $185        │    │
│  │  📈 +$10 vs anterior        │    │
│  │  Actualizado: 20/Ene/2026   │    │
│  │  ─────────────────────────  │    │
│  │  [Ver historial de precios] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  🪨 Grava 3/4               │    │
│  │  ─────────────────────────  │    │
│  │  Metro cúbico               │    │
│  │  ─────────────────────────  │    │
│  │  Precio actual: $450        │    │
│  │  📈 Sin cambios             │    │
│  │  Actualizado: 15/Ene/2026   │    │
│  │  ─────────────────────────  │    │
│  │  [Ver historial de precios] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  🔩 Varilla 3/8             │    │
│  │  ─────────────────────────  │    │
│  │  Pieza 12m                  │    │
│  │  ─────────────────────────  │    │
│  │  Precio actual: $95         │    │
│  │  📉 -$5 vs anterior         │    │
│  │  Actualizado: 18/Ene/2026   │    │
│  │  ─────────────────────────  │    │
│  │  [Ver historial de precios] │    │
│  └─────────────────────────────┘    │
│                                     │
├─────────────────────────────────────┤
│                    ┌─────┐          │
│                    │  ➕ │  FAB     │
│                    └─────┘          │
└─────────────────────────────────────┘
```

### 3.3 Historial de Precios

```
┌─────────────────────────────────────┐
│  ←  Cemento Cruz Azul           ⋮   │
├─────────────────────────────────────┤
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📊 PRECIO ACTUAL           │    │
│  │  ─────────────────────────  │    │
│  │  $185.00 / bulto            │    │
│  │  ─────────────────────────  │    │
│  │  Proveedor: Mat. del Centro │    │
│  │  Última actualización:      │    │
│  │  20/Ene/2026                │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📈 Actualizar precio       │    │
│  │  [$ 185.00                ] │    │
│  │  [Guardar nuevo precio]     │    │
│  └─────────────────────────────┘    │
│                                     │
│  ─────────────────────────────────  │
│  📋 HISTORIAL DE PRECIOS           │
│  ─────────────────────────────────  │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  20/Ene/2026 · $185         │    │
│  │  📈 +$10 (+5.7%)            │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  05/Ene/2026 · $175         │    │
│  │  📈 +$5 (+2.9%)             │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  15/Dic/2025 · $170         │    │
│  │  ─ Sin cambio               │    │
│  └─────────────────────────────┘    │
│                                     │
│  [Ver historial completo...]        │
│                                     │
└─────────────────────────────────────┘
```

---

## 4. Formulario de Proveedor

```
┌─────────────────────────────────────┐
│  ✕  Nuevo Proveedor         Guardar │
├─────────────────────────────────────┤
│                                     │
│  ┌─────────────────────────────┐    │
│  │  🏪 Nombre del proveedor    │    │
│  │  [Materiales del Centro   ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  👤 Nombre de contacto      │    │
│  │  [Juan Martínez           ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📱 Teléfono                │    │
│  │  [771-123-4567            ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📧 Email                   │    │
│  │  [ventas@matcentro.com    ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📍 Dirección               │    │
│  │  [Blvd. Colosio 123       ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  🏙️ Ciudad                  │    │
│  │  [Pachuca, Hidalgo        ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  🏷️ Categorías de productos │    │
│  │  [Cemento, Varilla, Block ] │    │
│  │  (separadas por coma)       │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📝 Notas (opcional)        │    │
│  │  [                        ] │    │
│  └─────────────────────────────┘    │
│                                     │
└─────────────────────────────────────┘
```

---

## 5. Agregar Producto al Catálogo

```
┌─────────────────────────────────────┐
│  ════  Nuevo Producto               │
├─────────────────────────────────────┤
│                                     │
│  Proveedor: Materiales del Centro   │
│                                     │
│  ─────────────────────────────────  │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📦 Nombre del producto     │    │
│  │  [Cemento Cruz Azul       ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📏 Unidad de medida        │    │
│  │  [Bulto 50kg ▼]             │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  💰 Precio actual           │    │
│  │  [$ 185.00                ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  🏷️ Categoría               │    │
│  │  [Materiales básicos ▼]     │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │       💾 Guardar            │    │
│  └─────────────────────────────┘    │
│                                     │
└─────────────────────────────────────┘
```

---

## 6. Componentes Técnicos

### 6.1 Archivos Relacionados

```
contrucontrol/
├── app/suppliers/
│   ├── page.tsx              # Lista de proveedores
│   └── [id]/page.tsx         # Detalle del proveedor
├── components/suppliers/
│   ├── SupplierList.tsx
│   ├── SupplierForm.tsx
│   ├── SupplierDetail.tsx
│   ├── SupplierCatalog.tsx
│   ├── ProductForm.tsx
│   └── ProductPriceHistory.tsx
└── db/schema/
    ├── suppliers.ts
    ├── products.ts
    └── product-prices.ts
```

### 6.2 Schema de Base de Datos

```typescript
// suppliers.ts
export const suppliers = sqliteTable('suppliers', {
  id: text('id').primaryKey(),
  organizationId: text('organization_id').notNull(),
  name: text('name').notNull(),
  contactName: text('contact_name'),
  phone: text('phone'),
  email: text('email'),
  address: text('address'),
  city: text('city'),
  categories: text('categories'), // JSON array
  notes: text('notes'),
  createdAt: text('created_at').default(sql`CURRENT_TIMESTAMP`),
});

// products.ts
export const products = sqliteTable('products', {
  id: text('id').primaryKey(),
  supplierId: text('supplier_id').notNull(),
  name: text('name').notNull(),
  unit: text('unit').notNull(),
  currentPrice: integer('current_price').notNull(), // centavos
  category: text('category'),
  updatedAt: text('updated_at').default(sql`CURRENT_TIMESTAMP`),
});

// product-prices.ts
export const productPrices = sqliteTable('product_prices', {
  id: text('id').primaryKey(),
  productId: text('product_id').notNull(),
  price: integer('price').notNull(), // centavos
  recordedAt: text('recorded_at').default(sql`CURRENT_TIMESTAMP`),
});
```

---

## 7. Permisos por Rol

| Acción | Admin | Gerente | Residente | Contador |
|--------|-------|---------|-----------|----------|
| Ver proveedores | ✅ | ✅ | ✅ | 👁️ |
| Crear proveedor | ✅ | ✅ | ✅ | ❌ |
| Editar proveedor | ✅ | ✅ | ❌ | ❌ |
| Eliminar proveedor | ✅ | ❌ | ❌ | ❌ |
| Ver catálogo | ✅ | ✅ | ✅ | 👁️ |
| Agregar producto | ✅ | ✅ | ✅ | ❌ |
| Actualizar precio | ✅ | ✅ | ✅ | ❌ |
| Ver historial precios | ✅ | ✅ | ✅ | 👁️ |

---

---

## 8. Referencia de Pantallas del Prototipo

| Pantalla | Screen ID | Sección | Estado |
|----------|-----------|---------|--------|
| Directorio de Proveedores 2.0 Refinado | `856461673f4944d6a3d7815f392c5940` | Lista | ✅ |
| Proveedores con ListItem 2.0 Refinado | `fa3997b384c346a8bcdab3aeeb27f1d6` | Lista | ✅ |
| Detalle de Proveedor con KPIs 2.0 | `359713cceb9b422f894f65a5e5c8af9f` | Detalle | ✅ |

### Pantallas Generadas (Nuevas):
| Crear Nuevo Proveedor 2.0 | `2d97b082b0704deb8f1883326ebb0c58` | Formulario | ✅ |
| Historial de Precios 2.0 | `7f7096ab423c4d2481867de6d39c29a6` | Historial | ✅ |
| Nuevo Producto de Catálogo 2.0 | `6eac3403193b42038383bbe95cc77d27` | Formulario | ✅ |

---

**Última actualización:** 2026-01-29
**Versión:** 2.1 (Mobile-First + Prototipos)
