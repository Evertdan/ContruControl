# Módulo de Simulador de Costos y Rentabilidad

## Vigente: leer antes del documento original

**Historias:** CC-1401, CC-1402, en el [backlog](../10-plan-scrum-y-backlog.md).

Donde el original difiera, manda esto:

- El residente no tiene acceso.
- Pertenece a una empresa y guarda centavos.
- El porcentaje es margen sobre venta; se convierte al pasar a cotización.
- El precio sugerido exacto del ejemplo es $5,653.34.

General: aplican la [matriz de permisos](../07-permisos-y-seguridad.md), el [modelo de datos](../03-modelo-de-datos.md) y el [contrato de API](../05-contrato-api.md) vigentes. Las menciones a "Implementado" no están verificadas contra el código.

---

*Desde aquí, el documento original sin cambios.*

**Estado:** Especificado, sin código. Las rutas de archivos y los esquemas SQLite de este documento son antecedentes, no código existente
**Rutas:** `/cost-simulator`
**Componentes:** `CostSimulatorPage`, `SimulationComparison`

---

## 1. Visión General

El simulador de costos permite hacer cálculos rápidos de rentabilidad sin necesidad de crear cotizaciones formales. Es una herramienta interna para analizar márgenes antes de comprometerse con un precio.

> *"El simulador de costos es para cuando tú quieres simular ciertos precios pero no quieres meterte a hacer cotizaciones. O sea, es donde tú dices, bueno, es que si le voy a cobrar a este wey 100 pesos, a ver wey está bien, no pues los albañiles me cobran 30, el gato me cobra 10, de comida me cobra 30"*

---

## 2. Lista de Simulaciones (Mobile-First)

> **Prototipo:** `Simulador de Costos 2.0` (Screen ID: `1de9412c5c7246afab0e8a33879b044d`)

```
┌─────────────────────────────────────┐
│  ←  Simulador de Costos        ⋮   │
├─────────────────────────────────────┤
│                                     │
│  Crea y compara escenarios de      │
│  construcción para estimar costos   │
│                                     │
│  [Volver al Dashboard] [Refrescar] │
│                                     │
│  MIS SIMULACIONES                   │
│  ═══════════════════════════════    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  [☐] Parrilla de block      │    │
│  │  ─────────────────────────  │    │
│  │  Sin descripción            │    │
│  │                             │    │
│  │  Total: $4,240              │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  [☑] Losa de concreto       │    │
│  │  ─────────────────────────  │    │
│  │  Losa 20m² con armado       │    │
│  │                             │    │
│  │  Total: $12,500             │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  [☑] Muro de tabique        │    │
│  │  ─────────────────────────  │    │
│  │  Muro 15m lineales          │    │
│  │                             │    │
│  │  Total: $8,200              │    │
│  └─────────────────────────────┘    │
│                                     │
│  COMPARACIÓN                        │
│  ═══════════════════════════════    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  Simulaciones seleccionadas │    │
│  │  ─────────────────────────  │    │
│  │  • Losa de concreto         │    │
│  │    Total: $12,500           │    │
│  │  • Muro de tabique          │    │
│  │    Total: $8,200            │    │
│  │  ─────────────────────────  │    │
│  │  [Comparar Simulaciones]    │    │
│  └─────────────────────────────┘    │
│                                     │
│  EXPORTAR                           │
│  ═══════════════════════════════    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📄 Exportar como PDF       │    │
│  │     (selecciona 1)          │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📊 Exportar como Excel     │    │
│  │     (selecciona 1 o más)    │    │
│  └─────────────────────────────┘    │
│                                     │
├─────────────────────────────────────┤
│                    ┌─────┐          │
│                    │  ➕ │  FAB     │
│                    └─────┘          │
└─────────────────────────────────────┘
```

---

## 3. Nueva Simulación (Mobile-First)

```
┌─────────────────────────────────────┐
│  ←  Nueva Simulación                │
├─────────────────────────────────────┤
│                                     │
│  DATOS DE LA SIMULACIÓN             │
│  ═══════════════════════════════    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  Nombre                     │    │
│  │  [Parrilla de block       ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ¿CUÁNTO QUIERO GANAR?              │
│  ═══════════════════════════════    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  Precio de venta deseado    │    │
│  │  [$ 5,000.00              ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  Utilidad deseada           │    │
│  │  [25                     ]% │    │
│  └─────────────────────────────┘    │
│                                     │
│  MIS COSTOS                         │
│  ═══════════════════════════════    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  Mano de obra albañil       │    │
│  │  ─────────────────────────  │    │
│  │  Cantidad: [2           ]   │    │
│  │  Costo unit: [$400      ]   │    │
│  │  Total: $800                │    │
│  │  [🗑️]                       │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  Block 15x20x40             │    │
│  │  ─────────────────────────  │    │
│  │  Cantidad: [150         ]   │    │
│  │  Costo unit: [$12       ]   │    │
│  │  Total: $1,800              │    │
│  │  [🗑️]                       │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  Cemento                    │    │
│  │  ─────────────────────────  │    │
│  │  Cantidad: [8           ]   │    │
│  │  Costo unit: [$180      ]   │    │
│  │  Total: $1,440              │    │
│  │  [🗑️]                       │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  ➕ Agregar concepto        │    │
│  └─────────────────────────────┘    │
│                                     │
│  RESULTADO                          │
│  ═══════════════════════════════    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📊 ANÁLISIS DE RENTABILIDAD│    │
│  │  ─────────────────────────  │    │
│  │  Costo total:     $4,240    │    │
│  │  Precio venta:    $5,000    │    │
│  │  ─────────────────────────  │    │
│  │  Utilidad bruta:  $760      │    │
│  │  Margen:          15.2%     │    │
│  │                             │    │
│  │  ⚠️ Tu margen (15.2%) es    │    │
│  │  menor al deseado (25%)     │    │
│  │                             │    │
│  │  💡 Para lograr 25%:        │    │
│  │  • Reduce costos a $3,750   │    │
│  │  • O aumenta precio a $5,653│    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │    🗑️ Limpiar               │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │    💾 Guardar Simulación    │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │    📋 Convertir en Cotización│   │
│  └─────────────────────────────┘    │
│                                     │
└─────────────────────────────────────┘
```

---

## 4. Comparación de Simulaciones (Mobile-First)

```
┌─────────────────────────────────────┐
│  ←  Comparación                ✕   │
├─────────────────────────────────────┤
│                                     │
│  COMPARATIVA DE ESCENARIOS          │
│  ═══════════════════════════════    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  Losa de concreto           │    │
│  │  ─────────────────────────  │    │
│  │  Costo: $9,375              │    │
│  │  Precio: $12,500            │    │
│  │  Utilidad: $3,125           │    │
│  │  Margen: 25.0% ✅           │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  Muro de tabique            │    │
│  │  ─────────────────────────  │    │
│  │  Costo: $6,396              │    │
│  │  Precio: $8,200             │    │
│  │  Utilidad: $1,804           │    │
│  │  Margen: 22.0% ⚠️           │    │
│  └─────────────────────────────┘    │
│                                     │
│  RESUMEN COMPARATIVO                │
│  ═══════════════════════════════    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  Más rentable:              │    │
│  │  🏆 Losa de concreto (25%)  │    │
│  │                             │    │
│  │  Diferencia de margen: 3%   │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │    ✅ Cerrar                │    │
│  └─────────────────────────────┘    │
│                                     │
└─────────────────────────────────────┘
```

---

## 5. Indicadores de Rentabilidad

| Indicador | Rango | Color | Descripción |
|-----------|-------|-------|-------------|
| 🔴 Peligro | < 10% | Rojo | Margen muy bajo |
| 🟡 Precaución | 10-15% | Amarillo | Aceptable mínimo |
| 🟢 Aceptable | 15-25% | Verde | Buen margen |
| 🟢 Excelente | > 25% | Verde | Margen ideal |

---

## 6. Métricas Calculadas

| Métrica | Fórmula | Descripción |
|---------|---------|-------------|
| Costo total | Σ (cantidad × costo unitario) | Suma de todos los conceptos |
| Utilidad bruta | Precio venta - Costo total | Ganancia antes de impuestos |
| Margen de utilidad | (Utilidad / Precio) × 100 | Porcentaje de ganancia |
| Punto de equilibrio | Costo total | Precio mínimo sin pérdida |
| Precio sugerido | Costo / (1 - margen deseado) | Para lograr margen objetivo |

---

## 7. Casos de Uso

### Caso 1: Presupuesto Rápido
> "Necesito saber rápido cuánto cobrar por una parrilla de block"

1. Agregar materiales y mano de obra
2. Ver utilidad en tiempo real
3. Ajustar precio hasta lograr margen deseado

### Caso 2: Comparación de Proveedores
> "¿Qué me conviene: cemento Cruz Azul o Moctezuma?"

1. Crear dos simulaciones con mismo concepto
2. Cambiar solo el precio del cemento
3. Comparar utilidad final

### Caso 3: Análisis de Rentabilidad
> "¿Estoy ganando lo suficiente en este tipo de trabajo?"

1. Guardar simulaciones históricas
2. Comparar márgenes reales vs deseados
3. Identificar trabajos más rentables

---

## 8. Diferencias con Cotizador

| Aspecto | Simulador | Cotizador |
|---------|-----------|-----------|
| Propósito | Análisis rápido interno | Documento formal externo |
| Cliente | No específico | Cliente específico |
| PDF | No genera | Sí genera |
| Guardar | Simulaciones | Cotizaciones |
| Formalidad | Informal | Profesional |
| Uso | Interno | Externo (enviar a cliente) |

---

## 9. Formulario de Simulación

| Campo | Tipo | Requerido | Descripción |
|-------|------|-----------|-------------|
| Nombre | Texto | ✅ | Identificador de la simulación |
| Descripción | Texto | ❌ | Notas adicionales |
| Precio de venta deseado | Moneda | ✅ | Cuánto quiero cobrar |
| Utilidad deseada | Porcentaje | ✅ | Margen objetivo |
| Conceptos | Lista | ✅ | Descripción, cantidad, costo unitario |

---

## 10. Componentes Técnicos

```
contrucontrol/
├── app/cost-simulator/
│   └── page.tsx              # Página principal
├── app/api/simulations/
│   ├── route.ts              # CRUD simulaciones
│   └── generate-pdf/route.ts # Generar PDF
├── components/simulator/
│   └── SimulationComparison.tsx
├── lib/
│   ├── client-actions/
│   │   └── cost-simulations.ts
│   └── utils/
│       └── simulation-excel-generator.ts
└── db/schema/
    └── simulations.ts
```

---

## 11. Schema de Base de Datos

```typescript
// cost_simulations
export const costSimulations = sqliteTable('cost_simulations', {
  id: integer('id').primaryKey(),
  userId: text('user_id').notNull(),
  name: text('name').notNull(),
  description: text('description'),
  desiredPrice: real('desired_price').notNull(),
  desiredProfitPercentage: integer('desired_profit_percentage').notNull(),
  totalCost: real('total_cost').notNull(),
  grossProfit: real('gross_profit'),
  profitMargin: real('profit_margin'),
  isConvertedToQuote: integer('is_converted_to_quote', { mode: 'boolean' }).default(false),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

// cost_simulation_items
export const costSimulationItems = sqliteTable('cost_simulation_items', {
  id: integer('id').primaryKey(),
  simulationId: integer('simulation_id').notNull(),
  description: text('description').notNull(),
  quantity: real('quantity').notNull(),
  unitCost: real('unit_cost').notNull(),
  total: real('total').notNull(),
});
```

---

## 12. Permisos por Rol

| Acción | Admin | Gerente | Residente | Contador |
|--------|-------|---------|-----------|----------|
| Ver simulaciones | ✅ | ✅ | ✅ | ❌ |
| Crear simulación | ✅ | ✅ | ✅ | ❌ |
| Editar simulación | ✅ | ✅ | ✅ | ❌ |
| Eliminar simulación | ✅ | ✅ | ✅ | ❌ |
| Comparar simulaciones | ✅ | ✅ | ✅ | ❌ |
| Exportar PDF/Excel | ✅ | ✅ | ✅ | ❌ |
| Convertir a cotización | ✅ | ✅ | ❌ | ❌ |

---

---

## 13. Referencia de Pantallas del Prototipo

| Pantalla | Screen ID | Sección | Estado |
|----------|-----------|---------|--------|
| Simulador de Costos 2.0 | `1de9412c5c7246afab0e8a33879b044d` | Lista Principal | ✅ |

### Pantallas Generadas (Nuevas):
| Simulador de Rentabilidad 2.0 | `143d977e0abf4ec28606a80fb095dfbe` | Nueva Simulación | ✅ |
| Comparar Escenarios 2.0 | `2af62341094d421480b2b1a06e3c702a` | Comparación | ✅ |

---

**Última actualización:** 2026-01-29
**Versión:** 2.1 (Mobile-First + Prototipos)
