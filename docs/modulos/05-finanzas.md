# Módulo de Finanzas

## Vigente: leer antes del documento original

**Historias:** CC-601 a CC-605, CC-1001, CC-1003, CC-1105, en el [backlog](../10-plan-scrum-y-backlog.md).

Donde el original difiera, manda esto:

- El residente registra gastos y ve solo los suyos.
- Aprobación: hasta $2,000 directo, hasta $20,000 gerente, más de eso Admin, sobre el acumulado del día.
- Se guardan subtotal, IVA y total.
- Cada cuenta admite pagos parciales.
- Flujo y utilidad estimada son indicadores distintos.
- Un movimiento se cancela con motivo; no se elimina.

General: aplican la [matriz de permisos](../07-permisos-y-seguridad.md), el [modelo de datos](../03-modelo-de-datos.md) y el [contrato de API](../05-contrato-api.md) vigentes. Las menciones a "Implementado" no están verificadas contra el código.

---

*Desde aquí, el documento original sin cambios.*

**Estado:** Especificado, sin código. Las rutas de archivos y los esquemas SQLite de este documento son antecedentes, no código existente
**Rutas:** `/financial/dashboard`, `/financial/reports`, `/transactions`, `/transactions/new`, `/transactions/[id]/edit`
**Componentes:** `TransactionForm`, `FinancialDashboard`, `FinancialReports`
**Prototipo:** [Stitch Project 9563651411458988049](https://stitch.withgoogle.com/projects/9563651411458988049)

---

## 1. Visión General

El módulo de Finanzas es el centro de control monetario de ContruControl:
- Dashboard con KPIs financieros
- Registro de ingresos y gastos
- Cuentas por cobrar y pagar
- Reportes financieros
- Comprobantes con foto

> *"Aquí en finanzas es más que nada el tema monetario, es el tema de control de ingresos y gastos"*

---

## 2. Dashboard Financiero (Mobile-First)

### 2.1 Vista Principal

> **Prototipo:** `Dashboard Ejecutivo 2.0` (Screen ID: `866a82aea2be4db3aeea9897b5c51948`)
> **Con filtro de período:** `Dashboard con Filtro de Período 2.0` (Screen ID: `8ef678b514804a899c8756977e3d9674`)
> **Resumen:** `Resumen Financiero` (Screen ID: `4e60a165012b45f891570ff000551d88`)

```
┌─────────────────────────────────────┐
│  ←  Finanzas              [Este mes ▼]│
├─────────────────────────────────────┤
│                                     │
│  ┌─────────────────────────────┐    │
│  │  💰 RESUMEN DEL PERÍODO     │    │
│  │  ─────────────────────────  │    │
│  │                             │    │
│  │  Ingresos     Gastos        │    │
│  │  $485,000     $312,000      │    │
│  │  ↑ 15%        ↓ 5%          │    │
│  │                             │    │
│  │  ════════════════════════   │    │
│  │  Balance: $173,000 (+28%)   │    │
│  │                             │    │
│  └─────────────────────────────┘    │
│                                     │
│  [Ingresos][Gastos][Por Cobrar]     │
│  ═════════                          │
│  [Por Pagar][Reportes]              │
│                                     │
├─────────────────────────────────────┤
│                                     │
│  📋 Movimientos Recientes           │
│  ─────────────────────────────────  │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  ↑ 18 Ene · $45,000         │    │
│  │  Pago estimación #2         │    │
│  │  Casa López · Transferencia │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  ↓ 18 Ene · $12,500         │    │
│  │  Cemento 50 bultos          │    │
│  │  Bodega Norte · Efectivo    │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  ↓ 17 Ene · $8,200          │    │
│  │  Nómina semanal             │    │
│  │  Casa López · Efectivo      │    │
│  └─────────────────────────────┘    │
│                                     │
│  [Ver todos los movimientos →]      │
│                                     │
├─────────────────────────────────────┤
│                    ┌─────┐          │
│                    │  💰 │  FAB     │
│                    └─────┘          │
├─────────────────────────────────────┤
│  🏠     📝      ➕      💰     ☰   │
└─────────────────────────────────────┘
```

### 2.2 KPI Cards

| KPI | Color | Descripción |
|-----|-------|-------------|
| Ingresos | Verde | Total de entradas del período |
| Gastos | Rojo | Total de salidas del período |
| Balance | Azul/Rojo | Ingresos - Gastos |
| Por Cobrar | Amarillo | Estimaciones pendientes |
| Por Pagar | Naranja | Pedidos pendientes de pago |

---

## 3. Registro de Transacciones

### 3.1 Nueva Transacción (Bottom Sheet)

> **Prototipo Gasto:** `Nuevo Gasto Rápido 2.0` (Screen ID: `b68887ce9bb24908861cf6927c26cf41`)
> **Alternativa:** `Registrar Nuevo Gasto` (Screen ID: `947e32419247485bbf6a7c66f58b4053`)
> **Material:** `Registrar Gasto de Material 2.0` (Screen ID: `3aa3f2ddf17f4fbfa28632b50a0e105e`)

```
┌─────────────────────────────────────┐
│  ════  Nueva Transacción            │
├─────────────────────────────────────┤
│                                     │
│  Tipo:                              │
│  ┌──────────────┐ ┌──────────────┐  │
│  │  📈 Ingreso  │ │  📉 Gasto    │  │
│  │   ○          │ │   ●          │  │
│  └──────────────┘ └──────────────┘  │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  💰 Monto                   │    │
│  │  [$ 12,500.00             ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  🏗️ Proyecto (opcional)     │    │
│  │  [Casa López ▼]             │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📂 Categoría               │    │
│  │  [Materiales ▼]             │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📝 Descripción             │    │
│  │  [Cemento 50 bultos       ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📅 Fecha                   │    │
│  │  [27/01/2026              ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  💳 Método de pago          │    │
│  │  [Efectivo ▼]               │    │
│  └─────────────────────────────┘    │
│                                     │
│  ¿Tiene factura?                    │
│  [● Sí]  [○ No]                     │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📷 Comprobante             │    │
│  │  [Tomar foto del recibo]    │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │       💾 Guardar            │    │
│  └─────────────────────────────┘    │
│                                     │
└─────────────────────────────────────┘
```

### 3.2 Campos del Formulario

| Campo | Tipo | Requerido | Validación |
|-------|------|-----------|------------|
| Tipo | Toggle | ✅ | Ingreso / Gasto |
| Monto | Moneda | ✅ | > 0, formato MXN |
| Proyecto | Selector | ❌ | Proyecto existente |
| Categoría | Selector | ✅ | Categoría predefinida |
| Descripción | Texto | ✅ | Min 3 caracteres |
| Fecha | Fecha | ✅ | <= hoy |
| Método de pago | Selector | ✅ | Opciones predefinidas |
| Tiene factura | Boolean | ✅ | Sí / No |
| Comprobante | Imagen | ❌ | JPG/PNG, max 5MB |

### 3.3 Categorías de Transacciones

**Categorías de Gasto:**
| Categoría | Icono | Uso |
|-----------|-------|-----|
| Materiales | 🧱 | Cemento, varilla, tabique |
| Mano de obra | 👷 | Nómina, destajo |
| Equipos/Herramienta | 🔧 | Compra/renta de herramientas |
| Renta de maquinaria | 🚜 | Renta de equipos pesados |
| Combustible | ⛽ | Gasolina y diésel que no se cargan en la ficha de un equipo |
| Transporte | 🚚 | Fletes |
| Permisos | 📋 | Licencias, trámites |
| Servicios | ⚡ | Luz, agua, teléfono |
| Subcontratos | 🏗️ | Trabajos especializados |
| Otros | 📦 | Gastos varios |

**Categorías de Ingreso:**
| Categoría | Icono | Uso |
|-----------|-------|-----|
| Anticipo | 💵 | Pago inicial de proyecto |
| Estimación | 📄 | Pago de estimación |
| Finiquito | ✅ | Pago final |
| Renta | 🏠 | Renta de equipos a terceros |
| Otros | 💰 | Ingresos varios |

### 3.4 Métodos de Pago

| Método | Icono |
|--------|-------|
| Efectivo | 💵 |
| Transferencia | 🏦 |
| Tarjeta de débito | 💳 |
| Tarjeta de crédito | 💳 |
| Cheque | 📝 |

---

## 4. Detalle de Transacción

> **Prototipo Pago:** `Detalle de Pago Recibido 2.0` (Screen ID: `840769d8fe264ec7844b65ab2efcc793`)
> **Prototipo Gasto:** `Detalle de Gastos por Partida` (Screen ID: `422b83dc3ad04b109214301c4ed53c31`)
> **Historial:** `Historial de Transacciones 2.0` (Screen ID: `15f5e90ecc72470bb60f24528d182d3f`)

```
┌─────────────────────────────────────┐
│  ←  Detalle de Transacción    ✏️ ⋮ │
├─────────────────────────────────────┤
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📉 GASTO                   │    │
│  │  ─────────────────────────  │    │
│  │                             │    │
│  │  $12,500.00                 │    │
│  │                             │    │
│  │  ID: TRX-2026-001234        │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📋 INFORMACIÓN             │    │
│  │  ─────────────────────────  │    │
│  │  Proyecto: Casa López       │    │
│  │  Categoría: Materiales      │    │
│  │  Descripción:               │    │
│  │  Cemento 50 bultos          │    │
│  │  ─────────────────────────  │    │
│  │  Fecha: 27/Ene/2026         │    │
│  │  Método: Transferencia      │    │
│  │  Factura: Sí                │    │
│  │  ─────────────────────────  │    │
│  │  Registrado por: Juan Pérez │    │
│  │  Fecha registro: 27/Ene 10:35│   │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📎 COMPROBANTE             │    │
│  │  ─────────────────────────  │    │
│  │  ┌───────────────────────┐  │    │
│  │  │                       │  │    │
│  │  │   [Imagen del         │  │    │
│  │  │    comprobante]       │  │    │
│  │  │                       │  │    │
│  │  └───────────────────────┘  │    │
│  │  ─────────────────────────  │    │
│  │  [📥 Descargar] [🔍 Ver]   │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  [✏️ Editar] [🖨️ Recibo]   │    │
│  │  [🗑️ Eliminar]              │    │
│  └─────────────────────────────┘    │
│                                     │
└─────────────────────────────────────┘
```

---

## 5. Cuentas por Cobrar

### 5.1 Lista de Pendientes

> **Prototipo:** `Reporte: Cuentas por Cobrar 2.0` (Screen ID: `f062e51171384ae9917ee94842f495fc`)
> **Estimaciones:** `Lista de Estimaciones 2.0` (Screen ID: `54901ca62f694c6b9d4040db8d1c5e0f`)

```
┌─────────────────────────────────────┐
│  ←  Cuentas por Cobrar        🔔 ⋮ │
├─────────────────────────────────────┤
│                                     │
│  ┌─────────────────────────────┐    │
│  │  💰 TOTAL POR COBRAR        │    │
│  │  ─────────────────────────  │    │
│  │  $697,500                   │    │
│  │  5 cuentas pendientes       │    │
│  └─────────────────────────────┘    │
│                                     │
│  [Todas][Vencidas][Próximas]        │
│  ══════                             │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  🔴 Estimación #2           │    │
│  │  Casa López                 │    │
│  │  ─────────────────────────  │    │
│  │  $55,000                    │    │
│  │  Venció: 20/Ene/2026        │    │
│  │  Cliente: Familia López     │    │
│  │  ─────────────────────────  │    │
│  │  [✅ Marcar pagada]         │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  🟡 Estimación #3           │    │
│  │  Bodega Norte               │    │
│  │  ─────────────────────────  │    │
│  │  $120,000                   │    │
│  │  Vence: 30/Ene/2026         │    │
│  │  Cliente: Industrias Norte  │    │
│  │  ─────────────────────────  │    │
│  │  [✅ Marcar pagada]         │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  🟢 Anticipo Proyecto       │    │
│  │  Oficinas Centro            │    │
│  │  ─────────────────────────  │    │
│  │  $180,000                   │    │
│  │  Vence: 15/Feb/2026         │    │
│  │  Cliente: Corp. MX          │    │
│  │  ─────────────────────────  │    │
│  │  [✅ Marcar pagada]         │    │
│  └─────────────────────────────┘    │
│                                     │
├─────────────────────────────────────┤
│                    ┌─────┐          │
│                    │  ➕ │  FAB     │
│                    └─────┘          │
└─────────────────────────────────────┘
```

### 5.2 Marcar como Pagada

> **Prototipo:** `Registrar Cobro de Estimación 2.0` (Screen ID: `e6e22ff64cce4df7b9082ceb82e89a81`)
> **Confirmación:** `Comprobante de Pago Exitoso 2.0` (Screen ID: `272bfe8933ae488185dbddc68ebf492f`)

```
┌─────────────────────────────────────┐
│  ════  Registrar Pago               │
├─────────────────────────────────────┤
│                                     │
│  Estimación #2 - Casa López         │
│  Monto esperado: $55,000            │
│                                     │
│  ─────────────────────────────────  │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  💰 Monto recibido          │    │
│  │  [$ 55,000.00             ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📅 Fecha de pago           │    │
│  │  [27/01/2026              ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  💳 Método de pago          │    │
│  │  [Transferencia ▼]          │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📷 Comprobante (opcional)  │    │
│  │  [Tomar foto]               │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │     ✅ Confirmar Pago       │    │
│  └─────────────────────────────┘    │
│                                     │
└─────────────────────────────────────┘
```

---

## 6. Reportes Financieros

### 6.1 Tipos de Reportes

> **Prototipo Lista:** `Reportes Financieros 2.0` (Screen ID: `4314ecbf7fe147d8831d0d36a4c2511d`)
> **Gastos vs Presupuesto:** `Reporte: Gastos vs Presupuesto` (Screen ID: `55261030db61469bbade351af91227e4`)
> **Gastos por Obra:** `Reporte de Gastos por Obra 2.0` (Screen ID: `32533436e77842989394d51299b33deb`)
> **Utilidad:** `Reporte de Utilidad 2.0` (Screen ID: `a2ed76886dc94278a17d83394a82b224`)

```
┌─────────────────────────────────────┐
│  ←  Reportes                    ⋮   │
├─────────────────────────────────────┤
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📊 Estado de Resultados    │    │
│  │  ─────────────────────────  │    │
│  │  Ingresos vs Gastos del     │    │
│  │  período con desglose       │    │
│  │  por categoría              │    │
│  │  ─────────────────────────  │    │
│  │  [Generar PDF]              │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  🏗️ Reporte por Proyecto    │    │
│  │  ─────────────────────────  │    │
│  │  Detalle financiero de un   │    │
│  │  proyecto específico        │    │
│  │  ─────────────────────────  │    │
│  │  [Seleccionar proyecto]     │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  👥 Reporte por Cliente     │    │
│  │  ─────────────────────────  │    │
│  │  Historial de transacciones │    │
│  │  con un cliente             │    │
│  │  ─────────────────────────  │    │
│  │  [Seleccionar cliente]      │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📅 Reporte Mensual         │    │
│  │  ─────────────────────────  │    │
│  │  Resumen completo del mes   │    │
│  │  con gráficas               │    │
│  │  ─────────────────────────  │    │
│  │  [Seleccionar mes]          │    │
│  └─────────────────────────────┘    │
│                                     │
└─────────────────────────────────────┘
```

### 6.2 Contenido del PDF

```
┌─────────────────────────────────────────────────────────────┐
│                                                             │
│  [LOGO EMPRESA]      ESTADO DE RESULTADOS                   │
│                      Enero 2026                             │
│                                                             │
│  ═══════════════════════════════════════════════════════   │
│                                                             │
│  INGRESOS                                                   │
│  ───────────────────────────────────────────────────────   │
│  Anticipos                              $200,000.00         │
│  Estimaciones                           $280,000.00         │
│  Otros ingresos                           $5,000.00         │
│  ───────────────────────────────────────────────────────   │
│  TOTAL INGRESOS                         $485,000.00         │
│                                                             │
│  GASTOS                                                     │
│  ───────────────────────────────────────────────────────   │
│  Materiales                             $165,000.00 (53%)   │
│  Mano de obra                           $120,000.00 (38%)   │
│  Equipos                                 $15,000.00 (5%)    │
│  Transporte                               $8,000.00 (3%)    │
│  Otros                                    $4,000.00 (1%)    │
│  ───────────────────────────────────────────────────────   │
│  TOTAL GASTOS                           $312,000.00         │
│                                                             │
│  ═══════════════════════════════════════════════════════   │
│  UTILIDAD NETA                          $173,000.00         │
│  MARGEN                                       35.7%         │
│  ═══════════════════════════════════════════════════════   │
│                                                             │
│  [GRÁFICO DE PASTEL - Distribución de Gastos]              │
│                                                             │
│  ───────────────────────────────────────────────────────   │
│  Generado por ContruControl | 27/Ene/2026                  │
│                                                             │
└─────────────────────────────────────────────────────────────┘
```

---

## 7. Captura de Comprobantes

> **Prototipo PhotoCapture:** `Reporte de Incidencia 2.0 con PhotoCapture` (Screen ID: `1e9ac07cfb694052bf8e178d637817b5`)
> **Método de Pago:** `Método de Pago 2.0` (Screen ID: `9165cd26b2bf420ca43622fcff88f795`)

### 7.1 Flujo de Captura

```
┌─────────────────────────────────────┐
│  📷 Capturar Comprobante            │
├─────────────────────────────────────┤
│                                     │
│  ┌─────────────────────────────┐    │
│  │                             │    │
│  │                             │    │
│  │     [Vista de cámara]       │    │
│  │                             │    │
│  │                             │    │
│  │                             │    │
│  └─────────────────────────────┘    │
│                                     │
│  ─────────────────────────────────  │
│                                     │
│  💡 Consejos:                       │
│  • Buena iluminación                │
│  • Documento completo visible       │
│  • Evitar sombras y reflejos        │
│                                     │
│  ─────────────────────────────────  │
│                                     │
│  ┌──────┐  ┌──────┐  ┌──────┐      │
│  │  📁  │  │  📷  │  │  ✕  │      │
│  │Galería│  │Capturar│  │Cancelar│   │
│  └──────┘  └──────┘  └──────┘      │
│                                     │
└─────────────────────────────────────┘
```

### 7.2 Confirmación de Imagen

```
┌─────────────────────────────────────┐
│  ✓ Confirmar imagen                 │
├─────────────────────────────────────┤
│                                     │
│  ┌─────────────────────────────┐    │
│  │                             │    │
│  │   [Preview de la imagen     │    │
│  │    capturada]               │    │
│  │                             │    │
│  └─────────────────────────────┘    │
│                                     │
│  ─────────────────────────────────  │
│                                     │
│  ┌─────────────────────────────┐    │
│  │     ✓ Usar esta imagen      │    │
│  └─────────────────────────────┘    │
│                                     │
│  [📷 Tomar otra]                    │
│                                     │
└─────────────────────────────────────┘
```

---

## 8. Componentes Técnicos

### 8.1 Archivos Relacionados

```
contrucontrol/
├── app/
│   ├── financial/
│   │   ├── dashboard/page.tsx      # Dashboard financiero
│   │   └── reports/page.tsx        # Reportes
│   └── transactions/
│       ├── page.tsx                # Lista de transacciones
│       ├── new/page.tsx            # Nueva transacción
│       └── [id]/
│           └── edit/page.tsx       # Editar transacción
├── components/
│   ├── transactions/
│   │   └── transaction-form.tsx    # Formulario
│   └── receptions/
│       └── PhotoCapture.tsx        # Captura de fotos
├── db/schema/
│   ├── transactions.ts             # Schema transacciones
│   └── financial-reports.ts        # Schema reportes
└── store/
    └── transactions.store.ts       # Estado Zustand
```

### 8.2 Schema de Base de Datos

```typescript
// transactions.ts
export const transactions = sqliteTable('transactions', {
  id: text('id').primaryKey(),
  organizationId: text('organization_id').notNull(),
  projectId: text('project_id'),
  type: text('type').notNull(), // 'income' | 'expense'
  amount: integer('amount').notNull(), // centavos
  category: text('category').notNull(),
  description: text('description').notNull(),
  date: text('date').notNull(),
  paymentMethod: text('payment_method').notNull(),
  hasInvoice: integer('has_invoice', { mode: 'boolean' }).default(false),
  receiptUrl: text('receipt_url'),
  createdBy: text('created_by').notNull(),
  createdAt: text('created_at').default(sql`CURRENT_TIMESTAMP`),
  updatedAt: text('updated_at').default(sql`CURRENT_TIMESTAMP`),
});
```

### 8.3 Query Keys

```typescript
const transactionKeys = {
  all: ['transactions'] as const,
  lists: () => [...transactionKeys.all, 'list'] as const,
  list: (filters: TransactionFilters) => [...transactionKeys.lists(), filters] as const,
  details: () => [...transactionKeys.all, 'detail'] as const,
  detail: (id: string) => [...transactionKeys.details(), id] as const,
  summary: (period: string) => [...transactionKeys.all, 'summary', period] as const,
  receivables: () => [...transactionKeys.all, 'receivables'] as const,
  payables: () => [...transactionKeys.all, 'payables'] as const,
};
```

---

## 9. Permisos por Rol

| Acción | Admin | Gerente | Residente | Contador |
|--------|-------|---------|-----------|----------|
| Ver dashboard financiero | ✅ | 👁️ | ❌ | ✅ |
| Ver transacciones | ✅ | 👁️ | ❌ | ✅ |
| Crear transacción | ✅ | ✅ | ❌ | ✅ |
| Editar transacción | ✅ | ✅ propia | ❌ | ✅ |
| Eliminar transacción | ✅ | ❌ | ❌ | ❌ |
| Ver cuentas por cobrar | ✅ | ✅ | ❌ | ✅ |
| Marcar como pagada | ✅ | ✅ | ❌ | ✅ |
| Generar reportes | ✅ | ✅ | ❌ | ✅ |

---

## 10. Referencia de Pantallas del Prototipo

| Pantalla | Screen ID | Sección | Estado |
|----------|-----------|---------|--------|
| Dashboard Ejecutivo 2.0 | `866a82aea2be4db3aeea9897b5c51948` | Dashboard | ✅ |
| Dashboard con Filtro de Período 2.0 | `8ef678b514804a899c8756977e3d9674` | Dashboard | ✅ |
| Resumen Financiero | `4e60a165012b45f891570ff000551d88` | Dashboard | ✅ |
| Nuevo Gasto Rápido 2.0 | `b68887ce9bb24908861cf6927c26cf41` | Transacciones | ✅ |
| Registrar Nuevo Gasto | `947e32419247485bbf6a7c66f58b4053` | Transacciones | ✅ |
| Registrar Gasto de Material 2.0 | `3aa3f2ddf17f4fbfa28632b50a0e105e` | Transacciones | ✅ |
| Detalle de Pago Recibido 2.0 | `840769d8fe264ec7844b65ab2efcc793` | Detalle | ✅ |
| Detalle de Gastos por Partida | `422b83dc3ad04b109214301c4ed53c31` | Detalle | ✅ |
| Historial de Transacciones 2.0 | `15f5e90ecc72470bb60f24528d182d3f` | Historial | ✅ |
| Reporte: Cuentas por Cobrar 2.0 | `f062e51171384ae9917ee94842f495fc` | Por Cobrar | ✅ |
| Lista de Estimaciones 2.0 | `54901ca62f694c6b9d4040db8d1c5e0f` | Por Cobrar | ✅ |
| Registrar Cobro de Estimación 2.0 | `e6e22ff64cce4df7b9082ceb82e89a81` | Por Cobrar | ✅ |
| Comprobante de Pago Exitoso 2.0 | `272bfe8933ae488185dbddc68ebf492f` | Por Cobrar | ✅ |
| Reportes Financieros 2.0 | `4314ecbf7fe147d8831d0d36a4c2511d` | Reportes | ✅ |
| Reporte: Gastos vs Presupuesto | `55261030db61469bbade351af91227e4` | Reportes | ✅ |
| Reporte de Gastos por Obra 2.0 | `32533436e77842989394d51299b33deb` | Reportes | ✅ |
| Reporte de Utilidad 2.0 | `a2ed76886dc94278a17d83394a82b224` | Reportes | ✅ |
| Reporte de Incidencia 2.0 con PhotoCapture | `1e9ac07cfb694052bf8e178d637817b5` | Comprobantes | ✅ |
| Método de Pago 2.0 | `9165cd26b2bf420ca43622fcff88f795` | Comprobantes | ✅ |

---

**Última actualización:** 2026-01-29
**Versión:** 2.1 (Mobile-First + Prototipo Completo - 19 pantallas)
