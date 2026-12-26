# Módulo de Proyectos

## Vigente: leer antes del documento original

**Historias:** CC-503, CC-504, CC-605, CC-904, CC-1204, en el [backlog](../10-plan-scrum-y-backlog.md).

Donde el original difiera, manda esto:

- La fecha de inicio puede ser pasada, para registrar obras en curso.
- Avance físico = conceptos ejecutados; avance financiero = cobrado.
- El contrato se guarda sin IVA.
- El residente no ve costos, contrato ni utilidad.
- El anticipo es un porcentaje entre 0 y 100, no una lista fija.

General: aplican la [matriz de permisos](../07-permisos-y-seguridad.md), el [modelo de datos](../03-modelo-de-datos.md) y el [contrato de API](../05-contrato-api.md) vigentes. Las menciones a "Implementado" no están verificadas contra el código.

---

*Desde aquí, el documento original sin cambios.*

**Estado:** Especificado, sin código. Las rutas de archivos y los esquemas SQLite de este documento son antecedentes, no código existente
**Rutas:** `/projects`, `/projects/new`, `/projects/[id]`, `/projects/[id]/daily-logs`
**Componentes:** `ProjectList`, `ProjectForm`, `ProjectDetail`, `ProjectCard`, `BudgetTracker`
**Prototipo:** [Stitch Project 9563651411458988049](https://stitch.withgoogle.com/projects/9563651411458988049)

---

## 1. Visión General

El módulo de Proyectos es el corazón de ContruControl. Permite gestionar obras de construcción con:
- Información general del contrato
- Presupuesto y conceptos de obra
- Seguimiento de avance físico y financiero
- Asignación de personal
- Bitácoras diarias
- Reportes PDF

---

## 2. Lista de Proyectos (Mobile-First)

### 2.1 Vista Principal

> **Prototipo Empty:** `Lista de Proyectos (Vacía)` (Screen ID: `032269bde939401cae6d304a0f061e18`)
> **Prototipo con datos:** `Inicio ContruControl` (Screen ID: `696431b6df7b4abbb0c339c1b5cda671`) - Sección "Proyectos Recientes"
> **Alternativa:** `Dashboard Ejecutivo 2.0` (Screen ID: `866a82aea2be4db3aeea9897b5c51948`) - Sección "Proyectos Activos"
>
> **Nota:** Los cards de proyectos con datos se muestran en el Dashboard. La vista de lista completa usa el mismo patrón de cards.

```
┌─────────────────────────────────────┐
│  ←  Proyectos                 🔍 ⋮ │
├─────────────────────────────────────┤
│                                     │
│  [Activos ▼]  [Filtros]             │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  🏠 Casa Residencial López  │    │
│  │  ─────────────────────────  │    │
│  │  📍 Col. Roma, CDMX         │    │
│  │  👤 Familia López           │    │
│  │  ─────────────────────────  │    │
│  │  ████████████████░░░░ 75%   │    │
│  │  ─────────────────────────  │    │
│  │  💰 $350,000 / $400,000     │    │
│  │  📈 Utilidad: $52,000       │    │
│  │  ─────────────────────────  │    │
│  │  Estado: ● Activo           │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  🏭 Bodega Industrial Norte │    │
│  │  ─────────────────────────  │    │
│  │  📍 Tizayuca, Hidalgo       │    │
│  │  👤 Industrias del Norte    │    │
│  │  ─────────────────────────  │    │
│  │  ██████████░░░░░░░░░░ 45%   │    │
│  │  ─────────────────────────  │    │
│  │  💰 $382,500 / $850,000     │    │
│  │  📈 Utilidad: $95,000       │    │
│  │  ─────────────────────────  │    │
│  │  Estado: ● Activo           │    │
│  └─────────────────────────────┘    │
│                                     │
│           [Cargar más...]           │
│                                     │
├─────────────────────────────────────┤
│                    ┌─────┐          │
│                    │  ➕ │  FAB     │
│                    └─────┘          │
├─────────────────────────────────────┤
│  🏠     📝      ➕      💰     ☰   │
└─────────────────────────────────────┘
```

### 2.2 Filtros de Proyecto

> **Prototipo:** `Filtros de Proyectos (Bottom Sheet) 2.0` (Screen ID: `c4c92045bfae4e928993ccdb8b1718ed`)

```
┌─────────────────────────────────────┐
│  Filtrar proyectos                  │
├─────────────────────────────────────┤
│                                     │
│  Estado:                            │
│  [● Todos] [Activos] [Terminados]   │
│  [Suspendidos]                      │
│                                     │
│  Cliente:                           │
│  [Seleccionar cliente ▼]            │
│                                     │
│  Ordenar por:                       │
│  [● Recientes] [Nombre] [Avance]    │
│  [Valor]                            │
│                                     │
│  ┌─────────────────────────────┐    │
│  │       Aplicar filtros       │    │
│  └─────────────────────────────┘    │
│                                     │
│  [Limpiar filtros]                  │
│                                     │
└─────────────────────────────────────┘
```

---

## 3. Formulario de Nuevo Proyecto

### 3.1 Vista Mobile (Wizard de 3 pasos)

> **Prototipo Paso 1:** `Nuevo Proyecto 2.0: Datos Generales` (Screen ID: `342d6e749eb74f7383ea6535f2bc0296`)
> **Prototipo Paso 2:** `Nuevo Proyecto 2.0: Presupuesto Estimado` (Screen ID: `ca2021ceb21b441784e3e5a4bcf02e13`)

```
┌─────────────────────────────────────┐
│  ✕  Nuevo Proyecto          Guardar │
├─────────────────────────────────────┤
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📝 Nombre del proyecto     │    │
│  │  [Casa Residencial López  ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  👤 Cliente                 │    │
│  │  [Seleccionar cliente ▼]    │    │
│  │  [+ Crear nuevo cliente]    │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  💰 Valor del contrato      │    │
│  │  [$ 400,000.00            ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📍 Ubicación               │    │
│  │  [Col. Roma, CDMX         ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📅 Fecha de inicio         │    │
│  │  [15/01/2026              ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  ⏱️ Días de ejecución       │    │
│  │  [90                      ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  💳 Condiciones de pago     │    │
│  │  [Fin de mes ▼]             │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📝 Descripción (opcional)  │    │
│  │  [                        ] │    │
│  │  [                        ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  % Anticipo (opcional)      │    │
│  │  [30                      ] │    │
│  └─────────────────────────────┘    │
│                                     │
└─────────────────────────────────────┘
```

### 3.2 Campos del Formulario

| Campo | Tipo | Requerido | Validación |
|-------|------|-----------|------------|
| Nombre del proyecto | Texto | ✅ | Min 3 caracteres |
| Cliente | Selector + Crear | ✅ | Cliente existente o nuevo |
| Valor del contrato | Moneda | ✅ | > 0, formato MXN |
| Ubicación | Texto | ✅ | Min 3 caracteres |
| Fecha de inicio | Fecha | ✅ | >= hoy |
| Días de ejecución | Número | ✅ | 1-730 |
| Condiciones de pago | Selector | ✅ | Opciones predefinidas |
| Descripción | Texto largo | ❌ | Max 500 caracteres |
| Porcentaje anticipo | Número | ❌ | 0-100 |

### 3.3 Condiciones de Pago

| Opción | Descripción |
|--------|-------------|
| Fin de mes | Pago al cierre de mes |
| Quincenal | Cada 15 días |
| Por avance | Al completar hitos |
| Contra entrega | Al finalizar obra |
| Personalizado | Texto libre |

---

## 4. Detalle del Proyecto

### 4.1 Vista con Tabs

> **Prototipo:** `Detalle del Proyecto y Mapa` (Screen ID: `afc4fbc7f78640228b9ac392edd9e9aa`)

```
┌─────────────────────────────────────┐
│  ←  Casa López                ✏️ ⋮ │
├─────────────────────────────────────┤
│                                     │
│  Estado: [● Activo ▼]               │
│                                     │
│  [Resumen][Presupuesto][Personal]   │
│  ═══════                            │
│  [Bitácoras][Transacciones]         │
│                                     │
├─────────────────────────────────────┤
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📊 RESUMEN FINANCIERO      │    │
│  │  ─────────────────────────  │    │
│  │                             │    │
│  │  Valor Contrato  Pagado     │    │
│  │  $400,000        $350,000   │    │
│  │                             │    │
│  │  Pendiente       Utilidad   │    │
│  │  $50,000         $52,000    │    │
│  │                             │    │
│  │  ─────────────────────────  │    │
│  │  Avance financiero: 87.5%   │    │
│  │  ████████████████████░░░    │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📋 INFORMACIÓN             │    │
│  │  ─────────────────────────  │    │
│  │  Cliente: Familia López     │    │
│  │  Ubicación: Col. Roma, CDMX │    │
│  │  Inicio: 15/Ene/2026        │    │
│  │  Plazo: 90 días (67 rest.)  │    │
│  │  Pago: Fin de mes           │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📈 DESGLOSE DE GASTOS      │    │
│  │  ─────────────────────────  │    │
│  │  Materiales    $165,000     │    │
│  │  ████████████████░░░░ 55%   │    │
│  │                             │    │
│  │  Mano de obra  $120,000     │    │
│  │  ███████████░░░░░░░░░ 40%   │    │
│  │                             │    │
│  │  Otros          $15,000     │    │
│  │  ██░░░░░░░░░░░░░░░░░░  5%   │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  ⚡ ACCIONES RÁPIDAS        │    │
│  │  ─────────────────────────  │    │
│  │  [+ Gasto] [+ Ingreso]      │    │
│  │  [+ Bitácora] [📄 Reporte]  │    │
│  └─────────────────────────────┘    │
│                                     │
└─────────────────────────────────────┘
```

### 4.2 Tab: Presupuesto

> **Prototipo:** `Presupuesto Detallado: Partidas 2.0` (Screen ID: `1224f82787fe426ba79e16aa82a8ac89`)
> **Agregar concepto:** `Conceptos de la Partida 2.0` (Screen ID: `6cf1a697e1db47bbb8731ca349ce0c70`)

```
┌─────────────────────────────────────┐
│  ←  Casa López                ✏️ ⋮ │
├─────────────────────────────────────┤
│                                     │
│  [Resumen][Presupuesto][Personal]   │
│           ════════════              │
│                                     │
├─────────────────────────────────────┤
│                                     │
│  📊 Valor presupuesto: $350,000     │
│  ─────────────────────────────────  │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  🧱 Cimentación             │    │
│  │  ─────────────────────────  │    │
│  │  25 m³ × $2,800 = $70,000   │    │
│  │  ─────────────────────────  │    │
│  │  [Ver detalle →]            │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  🏗️ Estructura              │    │
│  │  ─────────────────────────  │    │
│  │  Varios conceptos           │    │
│  │  Total: $180,000            │    │
│  │  ─────────────────────────  │    │
│  │  [Ver detalle →]            │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  ⚡ Instalación Eléctrica   │    │
│  │  ─────────────────────────  │    │
│  │  1 lote × $8,500 = $8,500   │    │
│  │  ─────────────────────────  │    │
│  │  [Ver detalle →]            │    │
│  └─────────────────────────────┘    │
│                                     │
│  ─────────────────────────────────  │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  ➕ Agregar concepto        │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📤 Importar desde Excel    │    │
│  └─────────────────────────────┘    │
│                                     │
└─────────────────────────────────────┘
```

### 4.3 Agregar Concepto de Presupuesto

```
┌─────────────────────────────────────┐
│  ════  Agregar Concepto             │
├─────────────────────────────────────┤
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📝 Concepto                │    │
│  │  [Enjarre               ]   │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📏 Unidad                  │    │
│  │  [m² ▼]                     │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  🔢 Cantidad                │    │
│  │  [50                    ]   │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  💰 Precio unitario         │    │
│  │  [$ 130.00              ]   │    │
│  └─────────────────────────────┘    │
│                                     │
│  ─────────────────────────────────  │
│  Total: $6,500.00                   │
│  ─────────────────────────────────  │
│                                     │
│  ┌─────────────────────────────┐    │
│  │       💾 Guardar            │    │
│  └─────────────────────────────┘    │
│                                     │
└─────────────────────────────────────┘
```

### 4.4 Unidades Disponibles

| Unidad | Símbolo | Uso Común |
|--------|---------|-----------|
| Metro cuadrado | m² | Pisos, muros, acabados |
| Metro cúbico | m³ | Concreto, excavación |
| Metro lineal | ml | Tubería, cableado |
| Pieza | pza | Accesorios, puertas |
| Kilogramo | kg | Acero, varilla |
| Bulto | bulto | Cemento, cal |
| Lote | lote | Instalaciones completas |
| Jornada | jornada | Mano de obra |
| Personalizada | - | Cualquier otra |

---

## 5. Tab: Personal Asignado

```
┌─────────────────────────────────────┐
│  ←  Casa López                ✏️ ⋮ │
├─────────────────────────────────────┤
│                                     │
│  [Resumen][Presupuesto][Personal]   │
│                        ═════════    │
│                                     │
├─────────────────────────────────────┤
│                                     │
│  👷 Personal asignado (5)           │
│  ─────────────────────────────────  │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  👷 José Alvarado           │    │
│  │  ─────────────────────────  │    │
│  │  Maestro de Obra            │    │
│  │  $400/día · 22 días         │    │
│  │  Total: $8,800              │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  👷 Miguel Campos           │    │
│  │  ─────────────────────────  │    │
│  │  Oficial Albañil            │    │
│  │  $350/día · 20 días         │    │
│  │  Total: $7,000              │    │
│  └─────────────────────────────┘    │
│                                     │
│  ─────────────────────────────────  │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  ➕ Asignar trabajador      │    │
│  └─────────────────────────────┘    │
│                                     │
└─────────────────────────────────────┘
```

---

## 6. Tab: Bitácoras

> **Prototipo Lista:** `Historial de Bitácoras del Proyecto 2.0` (Screen ID: `e302eedcfdea4419a48482ce7117e6fb`)
> **Prototipo Nueva:** `Nueva Entrada de Bitácora 2.0` (Screen ID: `1bd4713156524160a37a146b12a52c6b`)

```
┌─────────────────────────────────────┐
│  ←  Casa López                ✏️ ⋮ │
├─────────────────────────────────────┤
│                                     │
│  [Resumen][Presupuesto][Personal]   │
│  [Bitácoras][Transacciones]         │
│  ══════════                         │
│                                     │
├─────────────────────────────────────┤
│                                     │
│  📋 Bitácoras del proyecto          │
│  ─────────────────────────────────  │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📅 27/Ene/2026             │    │
│  │  ─────────────────────────  │    │
│  │  ☀️ Soleado · 8 trabajadores │    │
│  │  ─────────────────────────  │    │
│  │  Avance: Colocación de      │    │
│  │  ventanas planta alta       │    │
│  │  ─────────────────────────  │    │
│  │  📷 3 fotos                 │    │
│  │  [Ver detalle →]            │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📅 26/Ene/2026             │    │
│  │  ─────────────────────────  │    │
│  │  🌧️ Lluvioso · 6 trabajadores│    │
│  │  ─────────────────────────  │    │
│  │  Se suspendió trabajo       │    │
│  │  exterior por lluvia        │    │
│  │  ─────────────────────────  │    │
│  │  📷 1 foto                  │    │
│  │  [Ver detalle →]            │    │
│  └─────────────────────────────┘    │
│                                     │
│  ─────────────────────────────────  │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  ➕ Nueva bitácora          │    │
│  └─────────────────────────────┘    │
│                                     │
└─────────────────────────────────────┘
```

---

## 7. Estados del Proyecto

| Estado | Color | Descripción |
|--------|-------|-------------|
| ● **Activo** | Verde | En ejecución normal |
| ⏸️ **Suspendido** | Amarillo | Detenido temporalmente |
| ✅ **Terminado** | Azul | Obra completada |
| ❌ **Cancelado** | Rojo | Proyecto cancelado |

### 7.1 Cambio de Estado / Cierre de Proyecto

> **Prototipo Modal:** `Cambio de Estado del Proyecto 2.0` (Screen ID: `ddf833e05c20491892cb9b4ef7be0b6c`)
> **Prototipo Cierre:** `Cierre de Proyecto 2.0` (Screen ID: `25f9217f7ee44c06af47036b7ac50a8f`)

```
┌─────────────────────────────────────┐
│  Cambiar estado del proyecto        │
├─────────────────────────────────────┤
│                                     │
│  Estado actual: ● Activo            │
│                                     │
│  ─────────────────────────────────  │
│                                     │
│  Nuevo estado:                      │
│  ○ ● Activo                         │
│  ○ ⏸️ Suspendido                    │
│  ○ ✅ Terminado                     │
│  ○ ❌ Cancelado                     │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  Motivo (requerido)         │    │
│  │  [                        ] │    │
│  │  [                        ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │       Confirmar cambio      │    │
│  └─────────────────────────────┘    │
│                                     │
└─────────────────────────────────────┘
```

---

## 8. Reporte PDF del Proyecto

> **Prototipo Vista Previa:** `Vista Previa Reporte PDF 2.0` (Screen ID: `9aa0b89fe2204b519fd25ee1491090b9`)
> **Prototipo Compartir:** `Compartir Reporte (Bottom Sheet) 2.0` (Screen ID: `9b0a83bfeeb045d28902d1f2b5f0cfb3`)

### 8.1 Contenido del PDF

```
┌─────────────────────────────────────────────────────────────┐
│                                                             │
│  [LOGO EMPRESA]         REPORTE DE PROYECTO                 │
│                                                             │
│  ═══════════════════════════════════════════════════════   │
│                                                             │
│  INFORMACIÓN GENERAL                                        │
│  ───────────────────────────────────────────────────────   │
│  Proyecto: Casa Residencial López                           │
│  Cliente: Familia López                                     │
│  Ubicación: Col. Roma, CDMX                                │
│  Período: 15/Ene/2026 - 27/Ene/2026                        │
│                                                             │
│  RESUMEN FINANCIERO                                         │
│  ───────────────────────────────────────────────────────   │
│  Valor del Contrato:       $400,000.00                     │
│  Total Ingresos:           $350,000.00                     │
│  Total Gastos:             $298,000.00                     │
│  Utilidad Actual:           $52,000.00 (13%)               │
│                                                             │
│  DESGLOSE DE GASTOS                                        │
│  ───────────────────────────────────────────────────────   │
│  • Materiales:             $165,000.00 (55%)               │
│  • Mano de Obra:           $120,000.00 (40%)               │
│  • Otros:                   $13,000.00 (5%)                │
│                                                             │
│  PERSONAL ASIGNADO                                          │
│  ───────────────────────────────────────────────────────   │
│  │ Nombre          │ Puesto      │ Días │ Total    │       │
│  ├─────────────────┼─────────────┼──────┼──────────┤       │
│  │ José Alvarado   │ Maestro     │ 22   │ $8,800   │       │
│  │ Miguel Campos   │ Oficial     │ 20   │ $7,000   │       │
│                                                             │
│  OBSERVACIONES                                              │
│  ───────────────────────────────────────────────────────   │
│  [Últimas notas de bitácora]                               │
│                                                             │
│  ───────────────────────────────────────────────────────   │
│  Generado por ContruControl | 27/Ene/2026 | Página 1 de 2  │
│                                                             │
└─────────────────────────────────────────────────────────────┘
```

### 8.2 Opciones de Compartir

> **Prototipo:** `Compartir Reporte (Bottom Sheet) 2.0` (Screen ID: `9b0a83bfeeb045d28902d1f2b5f0cfb3`)

```
┌─────────────────────────────────────┐
│  Compartir Reporte                  │
├─────────────────────────────────────┤
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📱 Enviar por WhatsApp     │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📧 Enviar por Email        │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📥 Descargar PDF           │    │
│  └─────────────────────────────┘    │
│                                     │
└─────────────────────────────────────┘
```

---

## 9. Componentes Técnicos

### 9.1 Archivos Relacionados

```
contrucontrol/
├── app/projects/
│   ├── page.tsx                    # Lista de proyectos
│   ├── new/page.tsx                # Nuevo proyecto
│   └── [id]/
│       ├── page.tsx                # Detalle de proyecto
│       └── daily-logs/
│           ├── page.tsx            # Bitácoras del proyecto
│           └── [logId]/page.tsx    # Detalle de bitácora
├── components/projects/
│   ├── ProjectList.tsx             # Lista con cards
│   ├── ProjectForm.tsx             # Formulario CRUD
│   ├── ProjectDetail.tsx           # Vista de detalle
│   ├── ProjectCard.tsx             # Card individual
│   ├── BudgetTracker.tsx           # Seguimiento presupuesto
│   ├── BudgetItemForm.tsx          # Agregar concepto
│   ├── ProgressMonitor.tsx         # Monitor de avance
│   └── ProjectTimeline.tsx         # Timeline visual
├── db/schema/
│   ├── projects.ts                 # Schema de proyectos
│   ├── budget-items.ts             # Conceptos de presupuesto
│   └── progress-entries.ts         # Entradas de avance
└── hooks/
    └── use-projects.ts             # Hook React Query
```

### 9.2 Schema de Base de Datos

```typescript
// projects.ts
export const projects = sqliteTable('projects', {
  id: text('id').primaryKey(),
  organizationId: text('organization_id').notNull(),
  clientId: text('client_id').notNull(),
  name: text('name').notNull(),
  description: text('description'),
  location: text('location').notNull(),
  contractValue: integer('contract_value').notNull(), // centavos
  startDate: text('start_date').notNull(),
  executionDays: integer('execution_days').notNull(),
  paymentTerms: text('payment_terms').notNull(),
  advancePercentage: integer('advance_percentage'),
  status: text('status').default('active'),
  createdAt: text('created_at').default(sql`CURRENT_TIMESTAMP`),
  updatedAt: text('updated_at').default(sql`CURRENT_TIMESTAMP`),
});
```

### 9.3 Query Keys

```typescript
const projectKeys = {
  all: ['projects'] as const,
  lists: () => [...projectKeys.all, 'list'] as const,
  list: (filters: ProjectFilters) => [...projectKeys.lists(), filters] as const,
  details: () => [...projectKeys.all, 'detail'] as const,
  detail: (id: string) => [...projectKeys.details(), id] as const,
  budget: (id: string) => [...projectKeys.detail(id), 'budget'] as const,
  personnel: (id: string) => [...projectKeys.detail(id), 'personnel'] as const,
  dailyLogs: (id: string) => [...projectKeys.detail(id), 'daily-logs'] as const,
};
```

---

## 10. Permisos por Rol

| Acción | Admin | Gerente | Residente | Contador |
|--------|-------|---------|-----------|----------|
| Ver lista de proyectos | ✅ | ✅ | 👁️ asignados | ❌ |
| Crear proyecto | ✅ | ✅ | ❌ | ❌ |
| Editar proyecto | ✅ | ✅ | ❌ | ❌ |
| Cambiar estado | ✅ | ✅ | ❌ | ❌ |
| Ver presupuesto | ✅ | ✅ | 👁️ | ❌ |
| Editar presupuesto | ✅ | ✅ | ❌ | ❌ |
| Asignar personal | ✅ | ✅ | ✅ | ❌ |
| Ver bitácoras | ✅ | ✅ | ✅ | ❌ |
| Crear bitácora | ✅ | ✅ | ✅ | ❌ |
| Generar reporte | ✅ | ✅ | ✅ | 👁️ |

---

## 11. Tab: Transacciones/Gastos

> **Prototipo:** `Gastos del Proyecto 2.0 (DataTable)` (Screen ID: `ef825805a8064317a9dd3d40629ee86e`)

Vista de tabla con todos los gastos e ingresos del proyecto:
- Filtros por categoría y fecha
- Columnas: Fecha, Concepto, Categoría, Monto, Estado
- Ordenamiento por columna
- Paginación

---

## 12. Reportes y Analytics

> **Prototipo Avance:** `Avance Físico vs Financiero 2.0` (Screen ID: `21d3368b714049a9a769ae46b9536f07`)
> **Prototipo Utilidad:** `Detalle de Utilidad del Proyecto` (Screen ID: `a17d503112dc452eaf881fdaace269dd`)
> **Prototipo Gastos:** `Reporte: Gastos vs Presupuesto` (Screen ID: `55261030db61469bbade351af91227e4`)

---

## 13. Referencia de Pantallas del Prototipo

| Pantalla | Screen ID | Sección | Estado |
|----------|-----------|---------|--------|
| Lista de Proyectos (Vacía) | `032269bde939401cae6d304a0f061e18` | Lista | ✅ |
| Inicio ContruControl (con proyectos) | `696431b6df7b4abbb0c339c1b5cda671` | Lista | ✅ |
| Dashboard Ejecutivo 2.0 (con proyectos) | `866a82aea2be4db3aeea9897b5c51948` | Lista | ✅ |
| Nuevo Proyecto 2.0: Datos Generales | `342d6e749eb74f7383ea6535f2bc0296` | Formulario | ✅ |
| Nuevo Proyecto 2.0: Presupuesto Estimado | `ca2021ceb21b441784e3e5a4bcf02e13` | Formulario | ✅ |
| Detalle del Proyecto y Mapa | `afc4fbc7f78640228b9ac392edd9e9aa` | Detalle | ✅ |
| Presupuesto Detallado: Partidas 2.0 | `1224f82787fe426ba79e16aa82a8ac89` | Presupuesto | ✅ |
| Conceptos de la Partida 2.0 | `6cf1a697e1db47bbb8731ca349ce0c70` | Presupuesto | ✅ |
| Historial de Bitácoras del Proyecto 2.0 | `e302eedcfdea4419a48482ce7117e6fb` | Bitácoras | ✅ |
| Nueva Entrada de Bitácora 2.0 | `1bd4713156524160a37a146b12a52c6b` | Bitácoras | ✅ |
| Gastos del Proyecto 2.0 (DataTable) | `ef825805a8064317a9dd3d40629ee86e` | Transacciones | ✅ |
| Cierre de Proyecto 2.0 | `25f9217f7ee44c06af47036b7ac50a8f` | Estados | ✅ |
| Avance Físico vs Financiero 2.0 | `21d3368b714049a9a769ae46b9536f07` | Reportes | ✅ |
| Detalle de Utilidad del Proyecto | `a17d503112dc452eaf881fdaace269dd` | Reportes | ✅ |
| Reporte: Gastos vs Presupuesto | `55261030db61469bbade351af91227e4` | Reportes | ✅ |
| Reportes Financieros 2.0 | `4314ecbf7fe147d8831d0d36a4c2511d` | Reportes | ✅ |
| Invitar Equipo al Proyecto 2.0 | `7239620907d14257828aa724bf869418` | Personal | ✅ |
| Analíticas de Avance 2.0 | `4a1cd29b49934493aadfecc3962cb5a2` | Analytics | ✅ |
| Filtros de Proyectos (Bottom Sheet) 2.0 | `c4c92045bfae4e928993ccdb8b1718ed` | Filtros | ✅ |
| Cambio de Estado del Proyecto 2.0 | `ddf833e05c20491892cb9b4ef7be0b6c` | Estados | ✅ |
| Vista Previa Reporte PDF 2.0 | `9aa0b89fe2204b519fd25ee1491090b9` | Reportes | ✅ |
| Compartir Reporte (Bottom Sheet) 2.0 | `9b0a83bfeeb045d28902d1f2b5f0cfb3` | Reportes | ✅ |

---

**Última actualización:** 2026-01-29
**Versión:** 2.2 (Mobile-First + Prototipo Completo - 22 pantallas)
