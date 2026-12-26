# Módulo de Estimaciones de Obra

## Vigente: leer antes del documento original

**Historias:** CC-901 a CC-904, en el [backlog](../10-plan-scrum-y-backlog.md).

Donde el original difiera, manda esto:

- El folio es único por empresa, tipo y año.
- El anticipo pertenece al proyecto y existe antes de la primera estimación.
- Las cantidades son decimales.
- La amortización no supera el anticipo cobrado pendiente.
- Las firmas se invalidan si cambia el contenido.
- "Pagada" la determina el sistema al cobrar el total.

General: aplican la [matriz de permisos](../07-permisos-y-seguridad.md), el [modelo de datos](../03-modelo-de-datos.md) y el [contrato de API](../05-contrato-api.md) vigentes. Las menciones a "Implementado" no están verificadas contra el código.

---

*Desde aquí, el documento original sin cambios.*

**Estado:** Especificado, sin código. Las rutas de archivos y los esquemas SQLite de este documento son antecedentes, no código existente
**Rutas:** `/estimates`, `/estimates/[id]`, `/estimates/new`
**Componentes:** `EstimatesList`, `EstimatePDFPreview`, `SignaturePad`

---

## 1. Visión General

Las estimaciones permiten cobrar avances de obra basados en conceptos previamente acordados en el presupuesto del proyecto. A diferencia de las cotizaciones (que ofrecen precios), las estimaciones cobran trabajo ya realizado.

> *"Estimaciones es casi lo mismo que cotizaciones, nomás que estimaciones ya son conceptos que tenemos de acuerdo con el cliente"*

---

## 2. Lista de Estimaciones (Mobile-First)

> **Prototipo:** `Lista de Estimaciones 2.0` (Screen ID: `029c0d6d274d4e9d95784db1a4dab226`)

```
┌─────────────────────────────────────┐
│  ←  Estimaciones              🔍 ⋮ │
├─────────────────────────────────────┤
│                                     │
│  [Buscar estimación...]             │
│                                     │
│  Filtrar: [Todos los estados ▼]     │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  EST-2025-003               │    │
│  │  ─────────────────────────  │    │
│  │  Cliente: Familia García    │    │
│  │  Proyecto: Casa Dormitorios │    │
│  │  ─────────────────────────  │    │
│  │  Emitida: 27/Ene/2026       │    │
│  │                             │    │
│  │  $37,000.00                 │    │
│  │                             │    │
│  │  ● Ambas partes firmadas    │    │
│  │  ─────────────────────────  │    │
│  │  [📄 Ver] [✓ Firmada]       │    │
│  │  ─────────  ════════════    │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  EST-2025-002        📝     │    │
│  │  ─────────────────────────  │    │
│  │  Cliente: Ing. Ramírez      │    │
│  │  Proyecto: Bodega Norte     │    │
│  │  ─────────────────────────  │    │
│  │  Emitida: 20/Ene/2026       │    │
│  │                             │    │
│  │  $52,500.00                 │    │
│  │                             │    │
│  │  ● Sin firmas               │    │
│  │  ─────────────────────────  │    │
│  │  [📄 Ver] [✏️ Firmar]       │    │
│  └─────────────────────────────┘    │
│                                     │
├─────────────────────────────────────┤
│                    ┌─────┐          │
│                    │  ➕ │  FAB     │
│                    └─────┘          │
└─────────────────────────────────────┘
```

---

## 3. Nueva Estimación (Mobile-First)

> **Prototipo:** `Crear Nueva Estimación 2.0` (Screen ID: `0784083d8dca465780dace732b4e0f6b`)
> **Selección avance:** `Nueva Estimación 2.0: Selección de Avance` (Screen ID: `9e8d7aaca4384e39998601fd541bb579`)
> **Detalle:** `Detalle de Estimación e Historial 2.0` (Screen IDs: `79fb35927d3a4db88f4c78e78929b0c9`, `81241ca87de54d4aa03674ab4dc1fcdc`, `9159300614db41d0af78311d5990b096`)

```
┌─────────────────────────────────────┐
│  ←  Nueva Estimación                │
├─────────────────────────────────────┤
│                                     │
│  DATOS BÁSICOS                      │
│  ═══════════════════════════════    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  Proyecto                   │    │
│  │  [Casa Dormitorios ▼]       │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  Número de estimación       │    │
│  │  [EST-2025-004            ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌──────────────┐ ┌──────────────┐  │
│  │ Fecha emisión│ │ Válida hasta │  │
│  │ [27/01/2026] │ │ [06/02/2026] │  │
│  └──────────────┘ └──────────────┘  │
│                                     │
│  RESUMEN FINANCIERO                 │
│  ═══════════════════════════════    │
│  ┌─────────────────────────────┐    │
│  │  Valor contrato: $100,000   │    │
│  │  Ya cobrado:      $45,000   │    │
│  │  Por cobrar:      $55,000   │    │
│  └─────────────────────────────┘    │
│                                     │
│  AMORTIZACIÓN DE ANTICIPO           │
│  ═══════════════════════════════    │
│  ┌─────────────────────────────┐    │
│  │  Anticipo recibido: $30,000 │    │
│  │  Ya amortizado:     $13,500 │    │
│  │  Por amortizar:     $16,500 │    │
│  │  ─────────────────────────  │    │
│  │  [✓] Aplicar amortización   │    │
│  │  Porcentaje: [30]%          │    │
│  └─────────────────────────────┘    │
│                                     │
│  CONCEPTOS A COBRAR                 │
│  ═══════════════════════════════    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  Cimentación                │    │
│  │  ─────────────────────────  │    │
│  │  Cantidad: 100%             │    │
│  │  P.U.: $25,000              │    │
│  │  Importe: $25,000           │    │
│  │  [🗑️ Eliminar]              │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  Muros planta baja          │    │
│  │  ─────────────────────────  │    │
│  │  Cantidad: 80%              │    │
│  │  P.U.: $15,000              │    │
│  │  Importe: $12,000           │    │
│  │  [🗑️ Eliminar]              │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  ➕ Agregar concepto        │    │
│  └─────────────────────────────┘    │
│                                     │
│  RESUMEN                            │
│  ═══════════════════════════════    │
│  ┌─────────────────────────────┐    │
│  │  Subtotal:        $37,000   │    │
│  │  (-) Amortización:-$11,100  │    │
│  │  Subtotal:        $25,900   │    │
│  │  (+) IVA 16%:     +$4,144   │    │
│  │  ─────────────────────────  │    │
│  │  TOTAL A COBRAR:  $30,044   │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📷 Agregar fotos de avance │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📝 Notas adicionales       │    │
│  │  [                        ] │    │
│  │  [                        ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │    💾 Guardar Borrador      │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │    📄 Guardar y Generar PDF │    │
│  └─────────────────────────────┘    │
│                                     │
└─────────────────────────────────────┘
```

---

## 4. Firmas Digitales (Mobile-First)

> **Prototipo:** `Captura de Firmas de Estimación 2.0` (Screen ID: `62956b8573c94e3c8696f50115952343`)
> **Resumen:** `Resumen de Estimación y Firma 2.0` (Screen ID: `d9c1b78187c1440dbe4773d35cf4b14b`)
> **Cancelación:** `Confirmar Cancelación de Estimación 2.0` (Screen ID: `8a878823bade43b5bd4b519c245e45ac`)
> **Éxito anulada:** `Éxito: Estimación Anulada 2.0` (Screen ID: `8a74777ef5c34023aa04923131d8cc9d`)
> **Éxito sellada:** `Éxito: Estimación Sellada 2.0` (Screen ID: `4027d2a6bcbc4391916c2650a63c1b79`)

```
┌─────────────────────────────────────┐
│  ←  Firmar Estimación               │
├─────────────────────────────────────┤
│                                     │
│  EST-2025-003                       │
│  Cliente: Familia García            │
│  Proyecto: Casa Dormitorios         │
│                                     │
│  FIRMA DEL CLIENTE                  │
│  ═══════════════════════════════    │
│  ┌─────────────────────────────┐    │
│  │                             │    │
│  │  ╭──────────────────╮       │    │
│  │  │                  │       │    │
│  │  │  [Canvas firma]  │       │    │
│  │  │                  │       │    │
│  │  ╰──────────────────╯       │    │
│  │                             │    │
│  │  [Limpiar] [Guardar firma]  │    │
│  └─────────────────────────────┘    │
│                                     │
│  FIRMA DEL CONTRATISTA              │
│  ═══════════════════════════════    │
│  ┌─────────────────────────────┐    │
│  │                             │    │
│  │  ╭──────────────────╮       │    │
│  │  │                  │       │    │
│  │  │  [Canvas firma]  │       │    │
│  │  │                  │       │    │
│  │  ╰──────────────────╯       │    │
│  │                             │    │
│  │  [Limpiar] [Guardar firma]  │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │    ✅ Guardar Firmas        │    │
│  └─────────────────────────────┘    │
│                                     │
└─────────────────────────────────────┘
```

---

## 5. Estados de Estimación

| Estado | Descripción |
|--------|-------------|
| 📝 **Borrador** | No enviada al cliente |
| 📤 **Enviada** | Enviada para revisión |
| ✅ **Aprobada** | Cliente autorizó |
| ❌ **Rechazada** | Cliente rechazó |
| 💰 **Pagada** | Pagada por cliente |
| 🚫 **Cancelada** | Cancelada |

---

## 6. Formulario de Estimación

| Campo | Tipo | Requerido | Descripción |
|-------|------|-----------|-------------|
| Proyecto | Selector | ✅ | Proyecto asociado |
| Cliente | Automático | ✅ | Del proyecto seleccionado |
| Número de estimación | Texto | ✅ | Consecutivo único (EST-YYYY-NNN) |
| Fecha de emisión | Fecha | ✅ | Fecha de creación |
| Válida hasta | Fecha | ✅ | Fecha límite de pago |
| Aplicar amortización | Boolean | ❌ | Si se descuenta anticipo |
| Porcentaje a amortizar | Número | Condicional | % del anticipo a descontar |
| Conceptos | Lista | ✅ | Conceptos del presupuesto |
| Fotografías | Imágenes | ❌ | Evidencia del avance |
| Notas | Área de texto | ❌ | Observaciones adicionales |

---

## 7. Diferencias con Cotizaciones

| Aspecto | Cotización | Estimación |
|---------|------------|------------|
| Propósito | Ofrecer precio | Cobrar avance |
| Base | Catálogo de precios | Presupuesto del proyecto |
| Cliente | Prospecto | Cliente con contrato |
| Amortización | No aplica | Sí aplica |
| Fotografías | Opcionales | Recomendadas |
| Firmas | Cliente | Cliente + Contratista |

---

## 8. Componentes Técnicos

```
contrucontrol/
├── app/estimates/
│   ├── page.tsx              # Lista de estimaciones
│   ├── [id]/page.tsx         # Detalle/edición
│   └── new/page.tsx          # Nueva estimación
├── app/api/estimates/
│   ├── route.ts              # CRUD estimaciones
│   └── [id]/signatures/route.ts # Guardar firmas
├── components/estimates/
│   ├── EstimatesList.tsx     # Lista con filtros
│   ├── EstimatePDFPreview.tsx # Vista previa PDF
│   └── signature-pad.tsx     # Canvas para firmas
├── core/estimates/
│   ├── domain/
│   │   ├── estimate.entity.ts
│   │   ├── estimate-item.entity.ts
│   │   └── signatures.entity.ts
│   └── application/
│       └── generate-estimate.usecase.ts
└── db/schema/
    └── estimates.ts          # Schema DB
```

---

## 9. Schema de Base de Datos

```typescript
// estimates
export const estimates = sqliteTable('estimates', {
  id: text('id').primaryKey(),
  orgId: text('org_id').notNull(),
  projectId: text('project_id').notNull(),
  clientId: text('client_id').notNull(),
  estimateNumber: text('estimate_number').notNull().unique(),
  issueDate: integer('issue_date', { mode: 'timestamp' }).notNull(),
  validUntil: integer('valid_until', { mode: 'timestamp' }).notNull(),
  subtotal: integer('subtotal').notNull(),
  taxRate: integer('tax_rate').notNull(),
  taxAmount: integer('tax_amount').notNull(),
  advancePaymentAmount: integer('advance_payment_amount').default(0),
  advanceAmortization: integer('advance_amortization').default(0),
  netTotal: integer('net_total').notNull(),
  status: text('status', { 
    enum: ['borrador', 'enviada', 'aprobada', 'rechazada', 'pagada', 'cancelada'] 
  }).default('borrador'),
  pdfUrl: text('pdf_url'),
  clientSignature: text('client_signature'),
  contractorSignature: text('contractor_signature'),
  clientSignedAt: integer('client_signed_at', { mode: 'timestamp' }),
  contractorSignedAt: integer('contractor_signed_at', { mode: 'timestamp' }),
  notes: text('notes'),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull(),
  createdBy: text('created_by').notNull(),
});

// estimate_items
export const estimateItems = sqliteTable('estimate_items', {
  id: text('id').primaryKey(),
  estimateId: text('estimate_id').notNull(),
  conceptId: text('concept_id'),
  description: text('description').notNull(),
  quantity: integer('quantity').notNull(),
  unit: text('unit').notNull(),
  unitPrice: integer('unit_price').notNull(),
  total: integer('total').notNull(),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
});

// advance_payments
export const advancePayments = sqliteTable('advance_payments', {
  id: text('id').primaryKey(),
  estimateId: text('estimate_id').notNull(),
  projectId: text('project_id').notNull(),
  orgId: text('org_id').notNull(),
  amount: integer('amount').notNull(),
  description: text('description'),
  paymentDate: integer('payment_date', { mode: 'timestamp' }).notNull(),
  isAmortized: integer('is_amortized', { mode: 'boolean' }).default(false),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
});
```

---

## 10. Permisos por Rol

| Acción | Admin | Gerente | Residente | Contador |
|--------|-------|---------|-----------|----------|
| Ver estimaciones | ✅ | ✅ | ✅ | ✅ |
| Crear estimación | ✅ | ✅ | ✅ | ❌ |
| Editar estimación | ✅ | ✅ | ✅ | ❌ |
| Firmar (contratista) | ✅ | ✅ | ✅ | ❌ |
| Cancelar estimación | ✅ | ✅ | ❌ | ❌ |
| Generar PDF | ✅ | ✅ | ✅ | ✅ |
| Marcar como pagada | ✅ | ✅ | ❌ | ✅ |

---

---

## 11. Referencia de Pantallas del Prototipo

| Pantalla | Screen ID | Sección | Estado |
|----------|-----------|---------|--------|
| Lista de Estimaciones 2.0 | `029c0d6d274d4e9d95784db1a4dab226` | Lista | ✅ |
| Crear Nueva Estimación 2.0 | `0784083d8dca465780dace732b4e0f6b` | Crear | ✅ |
| Nueva Estimación 2.0: Selección de Avance | `9e8d7aaca4384e39998601fd541bb579` | Crear | ✅ |
| Detalle de Estimación e Historial 2.0 | `79fb35927d3a4db88f4c78e78929b0c9` | Detalle | ✅ |
| Detalle de Estimación e Historial 2.0 | `81241ca87de54d4aa03674ab4dc1fcdc` | Detalle | ✅ |
| Detalle de Estimación e Historial 2.0 | `9159300614db41d0af78311d5990b096` | Detalle | ✅ |
| Captura de Firmas de Estimación 2.0 | `62956b8573c94e3c8696f50115952343` | Firmas | ✅ |
| Resumen de Estimación y Firma 2.0 | `d9c1b78187c1440dbe4773d35cf4b14b` | Firmas | ✅ |
| Confirmar Cancelación de Estimación 2.0 | `8a878823bade43b5bd4b519c245e45ac` | Acciones | ✅ |
| Éxito: Estimación Anulada 2.0 | `8a74777ef5c34023aa04923131d8cc9d` | Estados | ✅ |
| Éxito: Estimación Sellada 2.0 | `4027d2a6bcbc4391916c2650a63c1b79` | Estados | ✅ |

---

**Última actualización:** 2026-01-29
**Versión:** 2.1 (Mobile-First + Prototipos)
