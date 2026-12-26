# Módulo de Cotizaciones

## Vigente: leer antes del documento original

**Historias:** CC-204, CC-205, CC-301 a CC-304, CC-401 a CC-405, en el [backlog](../10-plan-scrum-y-backlog.md).

Donde el original difiera, manda esto:

- Los totales correctos del ejemplo son IVA $85,000 y total $616,250, no $84,000 y $615,250.
- El PDF y el enlace nunca muestran costo ni utilidad.
- El porcentaje es utilidad sobre costo; al lado se muestra margen sobre venta.
- El enlace público usa un token aleatorio, no el `id`.
- El catálogo de conceptos pertenece a cada empresa.

General: aplican la [matriz de permisos](../07-permisos-y-seguridad.md), el [modelo de datos](../03-modelo-de-datos.md) y el [contrato de API](../05-contrato-api.md) vigentes. Las menciones a "Implementado" no están verificadas contra el código.

---

*Desde aquí, el documento original sin cambios.*

**Estado:** Especificado, sin código. Las rutas de archivos y los esquemas SQLite de este documento son antecedentes, no código existente
**Rutas:** `/quote-wizard`, `/quote-wizard/step-1` a `/step-4`, `/quotes/new`, `/quotes/[id]/public`
**Componentes:** `QuoteWizardLayout`, `ConceptSelector`
**Store:** `quote-wizard.store.ts`
**Prototipo:** [Stitch Project 9563651411458988049](https://stitch.withgoogle.com/projects/9563651411458988049)

---

## 1. Visión General

El módulo de Cotizaciones es la **killer feature** de ContruControl. Permite crear cotizaciones profesionales en menos de 2 minutos mediante un wizard de 4 pasos optimizado para móvil.

**Métricas objetivo:**
- ⏱️ Tiempo total: < 2 minutos
- 👆 Taps máximos: 15
- 📱 100% usable con una mano

---

## 2. Wizard de Cotización (4 Pasos)

### 2.1 Paso 1: Cliente y Datos Básicos (30 seg)

> **Prototipo:** `Cotización 2.0: Paso 1 Formulario` (Screen ID: `be2734571f57463297dae1b0ec3a347b`)
> **Datos Cliente:** `Cotización: Datos Cliente` (Screen ID: `9a84880613f247aea3ca4cbf865135b1`)

```
┌─────────────────────────────────────┐
│  ✕  Nueva Cotización                │
├─────────────────────────────────────┤
│                                     │
│  ○───●───○───○                      │
│  Paso 1 de 4: Cliente               │
│                                     │
├─────────────────────────────────────┤
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📝 Nombre del proyecto     │    │
│  │  [Casa residencial García ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  👤 Cliente                 │    │
│  │  [Seleccionar cliente ▼]    │    │
│  │  ─────────────────────────  │    │
│  │  [+ Crear nuevo cliente]    │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📅 Validez de cotización   │    │
│  │  [30 días ▼]                │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  💳 Condiciones de pago     │    │
│  │  [50% anticipo, 50% final ▼]│    │
│  └─────────────────────────────┘    │
│                                     │
│                                     │
│                                     │
│  ┌─────────────────────────────┐    │
│  │       Siguiente →           │    │
│  └─────────────────────────────┘    │
│                                     │
└─────────────────────────────────────┘
```

**Campos:**
| Campo | Tipo | Requerido | Default |
|-------|------|-----------|---------|
| Nombre del proyecto | Texto | ✅ | - |
| Cliente | Selector | ✅ | - |
| Validez | Selector | ✅ | 30 días |
| Condiciones de pago | Selector | ✅ | 50% anticipo |

### 2.2 Paso 2: Conceptos y Cantidades (45 seg)

> **Prototipo:** `Cotización 2.0: Paso 2 Conceptos` (Screen ID: `90c0600d68674ef5bd3a61d58f154e05`)
> **Alternativa:** `Cotización: Conceptos` (Screen ID: `1d263d8d42ee4a2b89909c97f7b579ab`)

```
┌─────────────────────────────────────┐
│  ←  Nueva Cotización                │
├─────────────────────────────────────┤
│                                     │
│  ○───○───●───○                      │
│  Paso 2 de 4: Conceptos             │
│                                     │
├─────────────────────────────────────┤
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📋 Plantilla inicial       │    │
│  │  [Casa Residencial ▼]       │    │
│  │  15 conceptos base          │    │
│  └─────────────────────────────┘    │
│                                     │
│  ─────────────────────────────────  │
│                                     │
│  📐 Ajustes rápidos:                │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  Superficie total (m²)      │    │
│  │  [120                     ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  Número de niveles          │    │
│  │  [2                       ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ─────────────────────────────────  │
│                                     │
│  📦 Conceptos incluidos (15):       │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  ☑ 🧱 Cimentación           │    │
│  │     25 m³ × $2,800          │    │
│  │     = $70,000               │    │
│  │     [Editar cantidad]       │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  ☑ 🏗️ Estructura            │    │
│  │     120 m² × $850           │    │
│  │     = $102,000              │    │
│  │     [Editar cantidad]       │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  ☑ 🧱 Muros                 │    │
│  │     85 m² × $450            │    │
│  │     = $38,250               │    │
│  │     [Editar cantidad]       │    │
│  └─────────────────────────────┘    │
│                                     │
│  [Ver todos los conceptos...]       │
│                                     │
│  ─────────────────────────────────  │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  ➕ Agregar concepto manual │    │
│  └─────────────────────────────┘    │
│                                     │
│  ─────────────────────────────────  │
│  Subtotal: $425,000                 │
│  ─────────────────────────────────  │
│                                     │
│  ┌────────────┐ ┌────────────┐      │
│  │ ← Anterior │ │ Siguiente →│      │
│  └────────────┘ └────────────┘      │
│                                     │
└─────────────────────────────────────┘
```

**Plantillas disponibles:**
| Plantilla | Conceptos | Uso típico |
|-----------|-----------|------------|
| Casa Residencial | 15 | Casas 100-300 m² |
| Bodega Industrial | 25 | Naves industriales |
| Edificio Departamental | 35+ | Edificios multifamiliar |
| Remodelación | 12 | Trabajos de remodelación |
| Personalizada | 0 | Desde cero |

### 2.3 Paso 3: Margen y Resumen (30 seg)

> **Prototipo:** `Cotización: Resumen Final` (Screen ID: `6c61d58e1ea3410a8c6be7f45f072e28`)

```
┌─────────────────────────────────────┐
│  ←  Nueva Cotización                │
├─────────────────────────────────────┤
│                                     │
│  ○───○───○───●                      │
│  Paso 3 de 4: Resumen               │
│                                     │
├─────────────────────────────────────┤
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📊 RESUMEN DE COTIZACIÓN   │    │
│  │  ─────────────────────────  │    │
│  │                             │    │
│  │  Proyecto:                  │    │
│  │  Casa residencial García    │    │
│  │                             │    │
│  │  Cliente:                   │    │
│  │  Familia García             │    │
│  │                             │    │
│  │  Conceptos: 15              │    │
│  │  ─────────────────────────  │    │
│  │  Subtotal:     $425,000     │    │
│  │                             │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  💰 MARGEN DE UTILIDAD      │    │
│  │  ─────────────────────────  │    │
│  │                             │    │
│  │       [────●────] 25%       │    │
│  │                             │    │
│  │  Utilidad: $106,250         │    │
│  │                             │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📝 NOTAS (opcional)        │    │
│  │  [Incluye materiales de   ] │    │
│  │  [primera calidad...      ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ═════════════════════════════════  │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  💵 TOTAL COTIZACIÓN        │    │
│  │  ─────────────────────────  │    │
│  │                             │    │
│  │        $531,250             │    │
│  │                             │    │
│  │  IVA (16%):    $84,000      │    │
│  │  ─────────────────────────  │    │
│  │  GRAN TOTAL:  $615,250      │    │
│  │                             │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌────────────┐ ┌────────────┐      │
│  │ ← Anterior │ │ Siguiente →│      │
│  └────────────┘ └────────────┘      │
│                                     │
└─────────────────────────────────────┘
```

### 2.4 Paso 4: Enviar (15 seg)

> **Prototipo:** `Cotización 2.0: Paso 4 Finalizar` (Screen ID: `2af11fc11dd448ba8eb21d8c73c6a9e2`)
> **Compartir:** `Compartir Reporte (Bottom Sheet) 2.0` (Screen ID: `9b0a83bfeeb045d28902d1f2b5f0cfb3`)

```
┌─────────────────────────────────────┐
│  ←  Nueva Cotización                │
├─────────────────────────────────────┤
│                                     │
│  ○───○───○───●                      │
│  Paso 4 de 4: Enviar                │
│                                     │
├─────────────────────────────────────┤
│                                     │
│  ┌─────────────────────────────┐    │
│  │  ✅ ¡COTIZACIÓN LISTA!      │    │
│  │  ─────────────────────────  │    │
│  │                             │    │
│  │  Casa residencial García    │    │
│  │  Cliente: Familia García    │    │
│  │  ─────────────────────────  │    │
│  │  15 conceptos               │    │
│  │  Total: $615,250 (con IVA)  │    │
│  │  Margen: 25%                │    │
│  │                             │    │
│  └─────────────────────────────┘    │
│                                     │
│  ─────────────────────────────────  │
│  📤 Enviar cotización:              │
│  ─────────────────────────────────  │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📱 Enviar por WhatsApp     │    │
│  │  (Recomendado)              │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📧 Enviar por Email        │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📄 Descargar PDF           │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  🔗 Copiar link público     │    │
│  └─────────────────────────────┘    │
│                                     │
│  ─────────────────────────────────  │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  💾 Guardar como borrador   │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌────────────┐ ┌────────────┐      │
│  │ ← Anterior │ │ Finalizar  │      │
│  └────────────┘ └────────────┘      │
│                                     │
└─────────────────────────────────────┘
```

---

## 3. PDF de Cotización

> **Prototipo Vista Previa:** `Vista Previa Reporte PDF 2.0` (Screen ID: `9aa0b89fe2204b519fd25ee1491090b9`)

### 3.1 Formato del PDF

```
┌─────────────────────────────────────────────────────────────┐
│                                                             │
│  [LOGO EMPRESA]              COTIZACIÓN                     │
│                              COT-2026-0025                  │
│                                                             │
│  Constructora López S.A. de C.V.                           │
│  RFC: CLO123456789                                          │
│  Tel: 771-234-5678                                          │
│                                                             │
│  ═══════════════════════════════════════════════════════   │
│                                                             │
│  CLIENTE                                                    │
│  ───────────────────────────────────────────────────────   │
│  Familia García                                             │
│  Tel: 555-123-4567                                          │
│                                                             │
│  PROYECTO                                                   │
│  ───────────────────────────────────────────────────────   │
│  Casa residencial García                                    │
│  Fecha: 27 de Enero de 2026                                │
│  Validez: 30 días                                          │
│                                                             │
│  ═══════════════════════════════════════════════════════   │
│                                                             │
│  CONCEPTOS                                                  │
│  ───────────────────────────────────────────────────────   │
│                                                             │
│  │ Concepto         │ Unidad │ Cant │ P.U.    │ Total     │
│  ├──────────────────┼────────┼──────┼─────────┼───────────┤
│  │ Cimentación      │ m³     │ 25   │ $2,800  │ $70,000   │
│  │ Estructura       │ m²     │ 120  │ $850    │ $102,000  │
│  │ Muros            │ m²     │ 85   │ $450    │ $38,250   │
│  │ Inst. Eléctrica  │ lote   │ 1    │ $45,000 │ $45,000   │
│  │ Inst. Hidráulica │ lote   │ 1    │ $35,000 │ $35,000   │
│  │ Acabados         │ m²     │ 120  │ $650    │ $78,000   │
│  │ ... (9 más)      │        │      │         │           │
│  └──────────────────┴────────┴──────┴─────────┴───────────┘
│                                                             │
│  ───────────────────────────────────────────────────────   │
│                              SUBTOTAL:      $425,000.00     │
│                              UTILIDAD (25%): $106,250.00    │
│                              ─────────────────────────────  │
│                              SUBTOTAL:      $531,250.00     │
│                              IVA (16%):      $85,000.00     │
│                              ═════════════════════════════  │
│                              TOTAL:         $616,250.00     │
│                                                             │
│  CONDICIONES DE PAGO                                        │
│  ───────────────────────────────────────────────────────   │
│  • 50% de anticipo al iniciar                              │
│  • 50% al finalizar la obra                                │
│                                                             │
│  NOTAS                                                      │
│  ───────────────────────────────────────────────────────   │
│  Incluye materiales de primera calidad. No incluye         │
│  permisos ni licencias de construcción.                    │
│                                                             │
│  ───────────────────────────────────────────────────────   │
│  Cotización válida por 30 días a partir de la fecha.       │
│  Precios sujetos a disponibilidad de materiales.           │
│                                                             │
│  Generado por ContruControl                                │
│                                                             │
└─────────────────────────────────────────────────────────────┘
```

---

## 4. Vista Pública de Cotización

### 4.1 Link Compartible

Cada cotización tiene un link público:
```
https://contrucontrol.app/quotes/[id]/public
```

### 4.2 Vista Pública Mobile

```
┌─────────────────────────────────────┐
│                                     │
│     [Logo Constructora López]       │
│                                     │
├─────────────────────────────────────┤
│                                     │
│  📄 COTIZACIÓN                      │
│  COT-2026-0025                      │
│                                     │
│  ─────────────────────────────────  │
│                                     │
│  Proyecto:                          │
│  Casa residencial García            │
│                                     │
│  Fecha: 27/Ene/2026                 │
│  Válida hasta: 26/Feb/2026          │
│                                     │
│  ─────────────────────────────────  │
│                                     │
│  📦 15 conceptos incluidos          │
│  [Ver desglose ▼]                   │
│                                     │
│  ─────────────────────────────────  │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  💵 TOTAL                   │    │
│  │  ─────────────────────────  │    │
│  │                             │    │
│  │  $616,250.00                │    │
│  │  (IVA incluido)             │    │
│  │                             │    │
│  └─────────────────────────────┘    │
│                                     │
│  ─────────────────────────────────  │
│                                     │
│  Condiciones de pago:               │
│  50% anticipo, 50% al finalizar     │
│                                     │
│  ─────────────────────────────────  │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📥 Descargar PDF           │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📱 Contactar               │    │
│  │  771-234-5678               │    │
│  └─────────────────────────────┘    │
│                                     │
│  ─────────────────────────────────  │
│  Powered by ContruControl           │
│                                     │
└─────────────────────────────────────┘
```

---

## 5. Envío por WhatsApp

> **Prototipo:** `Enviar Recordatorio WhatsApp 2.0` (Screen ID: `0fae9b9798a1482a990cde36ba6f2afe`)

### 5.1 Flujo de Envío

Al tocar "Enviar por WhatsApp":

1. Se genera el PDF
2. Se abre WhatsApp con:
   - Número del cliente pre-llenado
   - Mensaje con link público
   - Opción de adjuntar PDF

```
┌─────────────────────────────────────┐
│  WhatsApp                           │
├─────────────────────────────────────┤
│                                     │
│  Para: Familia García               │
│  +52 555-123-4567                   │
│                                     │
│  ─────────────────────────────────  │
│                                     │
│  Mensaje:                           │
│                                     │
│  ¡Hola! Le comparto la cotización   │
│  para el proyecto "Casa residencial │
│  García".                           │
│                                     │
│  📄 Total: $616,250.00              │
│                                     │
│  🔗 Ver cotización completa:        │
│  https://contrucontrol.app/         │
│  quotes/abc123/public               │
│                                     │
│  Constructora López                 │
│                                     │
│  ─────────────────────────────────  │
│                                     │
│  [Enviar]                           │
│                                     │
└─────────────────────────────────────┘
```

---

## 6. Catálogo de Conceptos

### 6.1 Conceptos Predefinidos

El sistema incluye un catálogo de conceptos de obra comunes:

```typescript
// concepts-catalog.ts
const conceptsCatalog = [
  // Cimentación
  { name: 'Excavación', unit: 'm³', defaultPrice: 180 },
  { name: 'Plantilla de concreto', unit: 'm²', defaultPrice: 120 },
  { name: 'Zapatas', unit: 'm³', defaultPrice: 2800 },
  { name: 'Contratrabes', unit: 'ml', defaultPrice: 650 },
  
  // Estructura
  { name: 'Columnas', unit: 'pza', defaultPrice: 3500 },
  { name: 'Trabes', unit: 'ml', defaultPrice: 850 },
  { name: 'Losa', unit: 'm²', defaultPrice: 1200 },
  
  // Muros
  { name: 'Muro de tabique', unit: 'm²', defaultPrice: 450 },
  { name: 'Muro de block', unit: 'm²', defaultPrice: 380 },
  { name: 'Castillos', unit: 'ml', defaultPrice: 280 },
  
  // ... más conceptos
];
```

### 6.2 Selector de Conceptos

> **Prototipo:** `Agregar Concepto del Catálogo` (Screen ID: `1a1a5c665e184510a33be05c8aec8951`)
> **Mano de Obra:** `Cotización: Mano de Obra` (Screen ID: `5a708d0c2ba647ff861e6c50698e32d6`)

```
┌─────────────────────────────────────┐
│  ════  Agregar Concepto             │
├─────────────────────────────────────┤
│                                     │
│  🔍 Buscar concepto...              │
│                                     │
│  ─────────────────────────────────  │
│                                     │
│  📁 CIMENTACIÓN                     │
│  ┌─────────────────────────────┐    │
│  │  Excavación                 │    │
│  │  m³ · $180                  │    │
│  └─────────────────────────────┘    │
│  ┌─────────────────────────────┐    │
│  │  Zapatas                    │    │
│  │  m³ · $2,800                │    │
│  └─────────────────────────────┘    │
│                                     │
│  📁 ESTRUCTURA                      │
│  ┌─────────────────────────────┐    │
│  │  Columnas                   │    │
│  │  pza · $3,500               │    │
│  └─────────────────────────────┘    │
│                                     │
│  ─────────────────────────────────  │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  ➕ Crear concepto manual   │    │
│  └─────────────────────────────┘    │
│                                     │
└─────────────────────────────────────┘
```

---

## 7. Componentes Técnicos

### 7.1 Archivos Relacionados

```
contrucontrol/
├── app/
│   ├── quote-wizard/
│   │   ├── page.tsx              # Redirect a step-1
│   │   ├── step-1/page.tsx       # Cliente
│   │   ├── step-2/page.tsx       # Conceptos
│   │   ├── step-3/page.tsx       # Resumen
│   │   └── step-4/page.tsx       # Enviar
│   └── quotes/
│       ├── new/page.tsx          # Formulario tradicional
│       └── [id]/
│           └── public/page.tsx   # Vista pública
├── components/
│   ├── quote-wizard-layout.tsx   # Layout del wizard
│   └── concept-selector.tsx      # Selector de conceptos
├── db/schema/
│   ├── quotes.ts                 # Schema cotizaciones
│   ├── quote-concepts.ts         # Conceptos de cotización
│   └── concepts-catalog.ts       # Catálogo base
└── store/
    └── quote-wizard.store.ts     # Estado del wizard
```

### 7.2 Schema de Base de Datos

```typescript
// quotes.ts
export const quotes = sqliteTable('quotes', {
  id: text('id').primaryKey(),
  organizationId: text('organization_id').notNull(),
  clientId: text('client_id').notNull(),
  projectName: text('project_name').notNull(),
  status: text('status').default('draft'), // draft, sent, accepted, rejected
  validityDays: integer('validity_days').default(30),
  paymentTerms: text('payment_terms'),
  marginPercentage: integer('margin_percentage').default(25),
  subtotal: integer('subtotal').notNull(), // centavos
  margin: integer('margin').notNull(),
  tax: integer('tax').notNull(),
  total: integer('total').notNull(),
  notes: text('notes'),
  publicId: text('public_id').unique(), // para link público
  sentAt: text('sent_at'),
  createdAt: text('created_at').default(sql`CURRENT_TIMESTAMP`),
  updatedAt: text('updated_at').default(sql`CURRENT_TIMESTAMP`),
});

// quote-concepts.ts
export const quoteConcepts = sqliteTable('quote_concepts', {
  id: text('id').primaryKey(),
  quoteId: text('quote_id').notNull(),
  name: text('name').notNull(),
  unit: text('unit').notNull(),
  quantity: real('quantity').notNull(),
  unitPrice: integer('unit_price').notNull(), // centavos
  total: integer('total').notNull(),
  order: integer('order').default(0),
});
```

### 7.3 Store del Wizard (Zustand)

```typescript
// quote-wizard.store.ts
interface QuoteWizardState {
  // Paso 1
  projectName: string;
  clientId: string | null;
  validityDays: number;
  paymentTerms: string;
  
  // Paso 2
  templateId: string | null;
  concepts: QuoteConcept[];
  
  // Paso 3
  marginPercentage: number;
  notes: string;
  
  // Acciones
  setStep1Data: (data: Step1Data) => void;
  addConcept: (concept: QuoteConcept) => void;
  removeConcept: (id: string) => void;
  updateConceptQuantity: (id: string, quantity: number) => void;
  setMargin: (percentage: number) => void;
  reset: () => void;
  
  // Computed
  getSubtotal: () => number;
  getTotal: () => number;
}
```

---

## 8. Permisos por Rol

| Acción | Admin | Gerente | Residente | Contador |
|--------|-------|---------|-----------|----------|
| Crear cotización | ✅ | ✅ | ❌ | ❌ |
| Ver cotizaciones | ✅ | ✅ | ❌ | 👁️ |
| Editar cotización | ✅ | ✅ propia | ❌ | ❌ |
| Eliminar cotización | ✅ | ❌ | ❌ | ❌ |
| Enviar cotización | ✅ | ✅ | ❌ | ❌ |
| Ver link público | ✅ | ✅ | ❌ | 👁️ |
| Convertir a proyecto | ✅ | ✅ | ❌ | ❌ |

---

## 9. Conversión a Proyecto

Cuando el cliente acepta la cotización:

```
┌─────────────────────────────────────┐
│  ✅ ¡Cotización Aceptada!           │
├─────────────────────────────────────┤
│                                     │
│  Casa residencial García            │
│  Cliente: Familia García            │
│  Total: $616,250                    │
│                                     │
│  ─────────────────────────────────  │
│                                     │
│  ¿Deseas crear el proyecto          │
│  a partir de esta cotización?       │
│                                     │
│  Se creará:                         │
│  • Proyecto con los datos básicos   │
│  • Presupuesto con los conceptos    │
│  • Cliente asociado                 │
│                                     │
│  ┌─────────────────────────────┐    │
│  │   🏗️ Crear Proyecto         │    │
│  └─────────────────────────────┘    │
│                                     │
│  [Más tarde]                        │
│                                     │
└─────────────────────────────────────┘
```

---

## 10. Referencia de Pantallas del Prototipo

| Pantalla | Screen ID | Sección | Estado |
|----------|-----------|---------|--------|
| Cotización 2.0: Paso 1 Formulario | `be2734571f57463297dae1b0ec3a347b` | Paso 1 | ✅ |
| Cotización: Datos Cliente | `9a84880613f247aea3ca4cbf865135b1` | Paso 1 | ✅ |
| Cotización 2.0: Paso 2 Conceptos | `90c0600d68674ef5bd3a61d58f154e05` | Paso 2 | ✅ |
| Cotización: Conceptos | `1d263d8d42ee4a2b89909c97f7b579ab` | Paso 2 | ✅ |
| Cotización: Resumen Final | `6c61d58e1ea3410a8c6be7f45f072e28` | Paso 3 | ✅ |
| Cotización 2.0: Paso 4 Finalizar | `2af11fc11dd448ba8eb21d8c73c6a9e2` | Paso 4 | ✅ |
| Compartir Reporte (Bottom Sheet) 2.0 | `9b0a83bfeeb045d28902d1f2b5f0cfb3` | Enviar | ✅ |
| Vista Previa Reporte PDF 2.0 | `9aa0b89fe2204b519fd25ee1491090b9` | PDF | ✅ |
| Enviar Recordatorio WhatsApp 2.0 | `0fae9b9798a1482a990cde36ba6f2afe` | WhatsApp | ✅ |
| Agregar Concepto del Catálogo | `1a1a5c665e184510a33be05c8aec8951` | Catálogo | ✅ |
| Cotización: Mano de Obra | `5a708d0c2ba647ff861e6c50698e32d6` | Catálogo | ✅ |
| Onboarding: Cotizaciones Rápidas | `434ac472c9ea4e7ba35c17da7e2df1b6` | Onboarding | ✅ |

---

**Última actualización:** 2026-01-29
**Versión:** 2.1 (Mobile-First + Prototipo Completo - 12 pantallas)
