# Módulo de Empresa (Dashboard Ejecutivo)

## Vigente: leer antes del documento original

**Historias:** CC-201, CC-305, CC-804, CC-904, CC-1002, CC-1203, en el [backlog](../10-plan-scrum-y-backlog.md).

Donde el original difiera, manda esto:

- "Avance" se divide en físico y financiero.
- Ingresos menos gastos se llama "flujo", no ganancia. Un anticipo no es utilidad.
- Los avisos siguen la tabla de [estados y flujos](../08-estados-y-flujos.md#avisos).

General: aplican la [matriz de permisos](../07-permisos-y-seguridad.md), el [modelo de datos](../03-modelo-de-datos.md) y el [contrato de API](../05-contrato-api.md) vigentes. Las menciones a "Implementado" no están verificadas contra el código.

---

*Desde aquí, el documento original sin cambios.*

**Estado:** Especificado, sin código. Las rutas de archivos y los esquemas SQLite de este documento son antecedentes, no código existente
**Ruta:** `/dashboard`, `/analytics`, `/finance`
**Audiencia:** Dueño/Admin, Gerente, Contador (vista limitada)
**Prototipo:** [Stitch Project 9563651411458988049](https://stitch.withgoogle.com/projects/9563651411458988049)

---

## 1. Visión General

El Dashboard Ejecutivo es la pantalla principal después del login. Proporciona una **visión 360° de toda la empresa** en una sola vista, optimizada para móvil con KPIs grandes y accesos rápidos.

**Propósito:** Que el dueño pueda ver el estado de su negocio en menos de 10 segundos.

---

## 2. Dashboard Mobile-First

### 2.1 Vista Principal (Scroll Vertical)

> **Prototipo:** `Inicio ContruControl` (Screen ID: `696431b6df7b4abbb0c339c1b5cda671`)
> **Alternativa:** `Dashboard con Navegación 2.0` (Screen ID: `cc9b2f0272d6463787e2b212997ad4ee`)

```
┌─────────────────────────────────────┐
│  ContruControl            🔔(3) 👤  │
├─────────────────────────────────────┤
│                                     │
│  Buenos días, Roberto 👋            │
│  Constructora López S.A.            │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📈 RESUMEN FINANCIERO      │    │
│  │  ─────────────────────────  │    │
│  │                             │    │
│  │  Ingresos    Gastos         │    │
│  │  $485,000    $312,000       │    │
│  │  ↑ 15%       ↓ 5%           │    │
│  │                             │    │
│  │  ════════════════════════   │    │
│  │  Utilidad: $173,000 (+28%)  │    │
│  │                             │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  🏗️ PROYECTOS ACTIVOS (3)   │    │
│  │  ─────────────────────────  │    │
│  │                             │    │
│  │  Casa López                 │    │
│  │  ████████████░░░░ 75%       │    │
│  │  $350K / $400K              │    │
│  │                             │    │
│  │  Bodega Norte               │    │
│  │  ██████████░░░░░░ 60%       │    │
│  │  $180K / $300K              │    │
│  │                             │    │
│  │  [Ver todos →]              │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌──────────┐  ┌──────────┐         │
│  │ 👷 23    │  │ 🚜 8     │         │
│  │ Personal │  │ Equipos  │         │
│  │ de obra  │  │ activos  │         │
│  └──────────┘  └──────────┘         │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  ⚠️ ALERTAS (4)             │    │
│  │  ─────────────────────────  │    │
│  │  • 3 estimaciones por cobrar│    │
│  │  • Mantenimiento CAT320     │    │
│  │  • Stock bajo: Cemento      │    │
│  │  • Luis no pasó lista hoy   │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📋 ACTIVIDAD RECIENTE      │    │
│  │  ─────────────────────────  │    │
│  │  🕐 15min Juan pasó lista   │    │
│  │  🕐 1h María registró pago  │    │
│  │  🕐 2h Pedro creó pedido    │    │
│  │  [Ver historial →]          │    │
│  └─────────────────────────────┘    │
│                                     │
├─────────────────────────────────────┤
│  🏠     📝      ➕      💰     ☰   │
│ Inicio Cotizar [FAB] Finanzas Más  │
└─────────────────────────────────────┘
```

---

## 3. Componentes del Dashboard

### 3.1 KPI Cards (Resumen Financiero)

> **Prototipo:** `Resumen Financiero` (Screen ID: `25c9ff16ea024a00a063653cd43e856b`)

Cards grandes con métricas principales:

```
┌─────────────────────────────────────┐
│  💰 Ingresos del Mes                │
│  ─────────────────────────────────  │
│                                     │
│  $485,000                           │
│  ────────────────────────           │
│  ↑ +15% vs mes anterior             │
│                                     │
│  [Ver detalles →]                   │
└─────────────────────────────────────┘
```

| KPI | Cálculo | Color |
|-----|---------|-------|
| Ingresos | Suma de transacciones tipo ingreso del período | Verde (#22c55e) |
| Gastos | Suma de transacciones tipo gasto del período | Rojo (#ef4444) |
| Utilidad | Ingresos - Gastos | Azul (#3b82f6) si positivo |
| Variación | Comparación vs período anterior | Verde/Rojo según tendencia |

### 3.2 Proyectos Activos (Mini Cards)

```
┌─────────────────────────────────────┐
│  🏗️ Casa Residencial López         │
│  ─────────────────────────────────  │
│  Cliente: Familia López             │
│  ─────────────────────────────────  │
│  ████████████████░░░░░░ 75%         │
│  ─────────────────────────────────  │
│  Pagado: $350,000 / $400,000        │
│  Utilidad estimada: $52,000         │
└─────────────────────────────────────┘
```

- Tap en card → Navega a `/projects/[id]`
- Máximo 3 proyectos visibles, "Ver todos" para lista completa
- Ordenados por actividad reciente

### 3.3 Widget de Personal y Equipos

> **Prototipo:** `Dashboard Ejecutivo 2.0` (Screen ID: `866a82aea2be4db3aeea9897b5c51948`)

```
┌──────────────────┐  ┌──────────────────┐
│  👷 PERSONAL     │  │  🚜 EQUIPOS      │
│  ──────────────  │  │  ──────────────  │
│                  │  │                  │
│  23 de obra      │  │  8 activos       │
│  5 admin         │  │  2 en mant.      │
│                  │  │  3 rentados      │
│  ──────────────  │  │  ──────────────  │
│  Nómina pend:    │  │  Próx mant:      │
│  $45,000         │  │  CAT320 (mañana) │
│                  │  │                  │
│  [Ver →]         │  │  [Ver →]         │
└──────────────────┘  └──────────────────┘
```

### 3.4 Alertas y Pendientes

> **Prototipo:** `Centro de Alertas Críticas 2.0` (Screen ID: `80fe76fb519c4cf0b6f0d8bc8806c7bf`)
> **Modal de alerta:** `Alerta de Presupuesto Excedido 2.0` (Screen ID: `40c30c2d8e78406f8cc65b7855d028b8`)

Alertas críticas que requieren atención:

```
┌─────────────────────────────────────┐
│  ⚠️ ALERTAS Y PENDIENTES           │
├─────────────────────────────────────┤
│                                     │
│  🔴 3 estimaciones vencen en 5 días │
│     Cobrar $235,000 pendientes      │
│     [Ver cuentas por cobrar →]      │
│                                     │
│  🟡 Mantenimiento programado        │
│     CAT320 - mañana 3,000 hrs       │
│     [Ver equipo →]                  │
│                                     │
│  🟡 Stock bajo                      │
│     Cemento: 15 bultos restantes    │
│     [Crear pedido →]                │
│                                     │
│  🔴 Pase de lista pendiente         │
│     Luis (Residente) no ha marcado  │
│     [Notificar →]                   │
│                                     │
└─────────────────────────────────────┘
```

**Tipos de alerta:**
| Tipo | Color | Trigger |
|------|-------|---------|
| Crítico | 🔴 Rojo | Vencimientos < 3 días, sin pase de lista |
| Advertencia | 🟡 Amarillo | Vencimientos < 7 días, stock bajo |
| Info | 🔵 Azul | Mantenimientos programados |

### 3.5 Actividad del Equipo (Feed)

Timeline de acciones recientes:

```
┌─────────────────────────────────────┐
│  📋 ACTIVIDAD RECIENTE             │
├─────────────────────────────────────┤
│                                     │
│  🕐 Hace 15 min                     │
│  Juan (Residente) pasó lista        │
│  Obra: Casa López · 8 trabajadores  │
│                                     │
│  🕐 Hace 1 hora                     │
│  María (Contador) registró pago     │
│  Nómina semana 51 · $45,000         │
│                                     │
│  🕐 Hace 2 horas                    │
│  Pedro (Residente) creó pedido      │
│  Cemento 50 bultos · Ferretería Sur │
│                                     │
│  🕐 Hace 3 horas                    │
│  Ana (Gerente) aprobó gasto         │
│  Materiales · $12,500               │
│                                     │
│  [Ver historial completo →]         │
└─────────────────────────────────────┘
```

---

## 4. Acciones Rápidas (FAB)

> **Prototipo:** `Acciones Rápidas (FAB) 2.0` (Screen ID: `48670d96d8034565a5d7bdc07e786382`)
> **Bottom Sheet Gasto:** `Nuevo Gasto Rápido 2.0` (Screen ID: `b68887ce9bb24908861cf6927c26cf41`)

El FAB central en el dashboard ofrece acciones rápidas:

```
                    ┌─────────────────┐
                    │ 📝 Nueva        │
                    │    Cotización   │
                    └─────────────────┘
        ┌─────────────────┐     ┌─────────────────┐
        │ 💰 Registrar    │     │ 📋 Nueva        │
        │    Gasto        │     │    Bitácora     │
        └─────────────────┘     └─────────────────┘
                    ┌─────────────────┐
                    │      ✕          │
                    │     FAB         │
                    └─────────────────┘
```

| Acción | Navegación |
|--------|------------|
| Nueva Cotización | `/quote-wizard` |
| Registrar Gasto | Bottom Sheet de transacción |
| Nueva Bitácora | `/daily-logs` con form |

---

## 5. Filtros y Período

### 5.1 Selector de Período

> **Prototipo:** `Analytics Global Proyectos` (Screen ID: `8c95bb94ce844073ba4ad5534a55381c`)
> **Nota:** El selector de período está disponible en la vista Analytics, no en el Dashboard principal.

```
┌─────────────────────────────────────┐
│  Analytics Global              🔍   │
├─────────────────────────────────────┤
│                                     │
│  [Mes]  [Trimestre]  [Año]          │
│   ───                               │
│  (seleccionado)                     │
│                                     │
│  Resumen Ejecutivo                  │
│  ...                                │
└─────────────────────────────────────┘
```

Opciones disponibles:
- **Mes** - Vista del mes actual (default)
- **Trimestre** - Vista trimestral
- **Año** - Vista anual completa

### 5.2 Filtro por Proyecto (Opcional)

```
┌─────────────────────────────────────┐
│  Proyecto: [Todos ▼]                │
├─────────────────────────────────────┤
│  • Todos los proyectos ✓            │
│  • Casa López                       │
│  • Bodega Norte                     │
│  • Oficinas Centro                  │
└─────────────────────────────────────┘
```

---

## 6. Pull-to-Refresh

El dashboard soporta pull-to-refresh para actualizar datos:

```
┌─────────────────────────────────────┐
│           ↓ Actualizando...         │
│           ○ ○ ○                     │
├─────────────────────────────────────┤
│                                     │
│  [Contenido del dashboard]          │
│                                     │
└─────────────────────────────────────┘
```

---

## 7. Estados del Dashboard

### 7.1 Loading (Skeleton)

> **Prototipo (patrón):** `Pase de Lista: Cargando 2.0` (Screen ID: `dce58469a2d6451bb964f1d3c0a22e32`)
> **Nota:** El patrón de skeleton se aplica a todas las pantallas que cargan datos.

```
┌─────────────────────────────────────┐
│  ContruControl            🔔 👤     │
├─────────────────────────────────────┤
│                                     │
│  Buenos días, ████████              │
│  ██████████████████                 │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  ████████████████████████   │    │
│  │  ████████    ████████       │    │
│  │  ████████████████████████   │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌───────────────┐ ┌───────────────┐│
│  │  ████████████ │ │  ████████████ ││
│  │  ████████     │ │  ████████     ││
│  └───────────────┘ └───────────────┘│
│                                     │
└─────────────────────────────────────┘
```

**Especificaciones de Skeleton:**
- Color base: `#e2e8f0` (gris claro)
- Animación: Pulso/shimmer de 1.5s
- Border radius: igual al componente real
- Altura: proporcional al contenido esperado

### 7.2 Empty State (Sin Proyectos)

> **Prototipo:** `Lista de Proyectos (Vacía)` (Screen ID: `032269bde939401cae6d304a0f061e18`)

```
┌─────────────────────────────────────┐
│                                     │
│              🏗️                     │
│                                     │
│     ¡Bienvenido a ContruControl!    │
│                                     │
│     Crea tu primer proyecto para    │
│     empezar a ver métricas aquí.    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │    ➕ Crear mi primer        │    │
│  │       proyecto              │    │
│  └─────────────────────────────┘    │
│                                     │
└─────────────────────────────────────┘
```

### 7.3 Error State

> **Prototipo:** `Notificación Toast de Error 2.0` (Screen ID: `6619ed76d6554985bc377feec9e039b2`)

```
┌─────────────────────────────────────┐
│                                     │
│              ⚠️                     │
│                                     │
│     No pudimos cargar el dashboard  │
│                                     │
│     Verifica tu conexión e          │
│     intenta de nuevo.               │
│                                     │
│  ┌─────────────────────────────┐    │
│  │       🔄 Reintentar          │    │
│  └─────────────────────────────┘    │
│                                     │
└─────────────────────────────────────┘
```

---

## 8. Datos y Cálculos

### 8.1 Métricas Calculadas

| Métrica | Fórmula | Fuente |
|---------|---------|--------|
| Ingresos del período | `SUM(transactions.amount) WHERE type='income'` | transactions |
| Gastos del período | `SUM(transactions.amount) WHERE type='expense'` | transactions |
| Utilidad | `ingresos - gastos` | Calculado |
| Avance de proyecto | `(pagado / valor_contrato) * 100` | projects |
| Personal de obra | `COUNT(employees) WHERE type='obra' AND status='active'` | employees |
| Nómina pendiente | `SUM(attendance) WHERE status='pending_payment'` | attendance + payroll |

### 8.2 Cacheo y Performance

- Dashboard data cacheado 5 minutos
- Invalidación en mutaciones (nueva transacción, etc.)
- Skeleton loading durante fetch
- Optimistic updates donde aplique

---

## 9. Componentes Técnicos

### 9.1 Archivos Relacionados

```
contrucontrol/
├── app/
│   ├── page.tsx                    # Redirect a /dashboard
│   └── dashboard/
│       └── page.tsx                # Dashboard principal
├── components/
│   ├── analytics/
│   │   └── AnalyticsDashboard.tsx  # Componente de métricas
│   └── projects/
│       └── ProjectCard.tsx         # Card de proyecto
└── hooks/
    └── use-projects.ts             # Hook de proyectos
```

### 9.2 Query Keys

```typescript
const dashboardKeys = {
  all: ['dashboard'] as const,
  summary: (period: string) => [...dashboardKeys.all, 'summary', period] as const,
  projects: () => [...dashboardKeys.all, 'projects'] as const,
  alerts: () => [...dashboardKeys.all, 'alerts'] as const,
  activity: () => [...dashboardKeys.all, 'activity'] as const,
};
```

---

## 10. Permisos por Rol

| Sección | Admin | Gerente | Residente | Contador |
|---------|-------|---------|-----------|----------|
| KPIs Financieros | ✅ | 👁️ | ❌ | ✅ |
| Proyectos Activos | ✅ | ✅ | 👁️ asignados | ❌ |
| Personal/Equipos | ✅ | 👁️ | 👁️ | 👁️ |
| Alertas | ✅ | ✅ filtradas | ✅ filtradas | ✅ filtradas |
| Actividad | ✅ | ✅ | ✅ | ✅ |

---

## 11. Pantallas Adicionales

### 11.1 Analytics Global

> **Prototipo:** `Analytics Global Proyectos` (Screen ID: `8c95bb94ce844073ba4ad5534a55381c`)

Vista ejecutiva con métricas avanzadas:
- Filtros por período (Mes, Trimestre, Año)
- Resumen ejecutivo con rentabilidad promedio
- Indicador de avance general
- Atención requerida (alertas resumidas)
- Lista de proyectos con estado (En tiempo, Retrasado, Riesgo)

### 11.2 Menú de Módulos

> **Prototipo:** `Menú de Módulos` (Screen ID: `5643f045f229423db20ce5ef1cd282f6`)

Navegación lateral con acceso a todos los módulos:
- Proyectos
- Clientes
- Personal
- Nómina
- Proveedores
- Inventario
- Equipos
- Bitácoras
- Estimaciones
- Configuración
- Cerrar sesión

---

## 12. Referencia de Pantallas del Prototipo

| Pantalla | Screen ID | Sección |
|----------|-----------|---------|
| Inicio ContruControl | `696431b6df7b4abbb0c339c1b5cda671` | Dashboard |
| Dashboard con Navegación 2.0 | `cc9b2f0272d6463787e2b212997ad4ee` | Dashboard |
| **Dashboard Ejecutivo 2.0** | `866a82aea2be4db3aeea9897b5c51948` | Dashboard (completo) |
| Resumen Financiero | `25c9ff16ea024a00a063653cd43e856b` | KPIs |
| Analytics Global Proyectos | `8c95bb94ce844073ba4ad5534a55381c` | Analytics + Filtros |
| Centro de Alertas Críticas 2.0 | `80fe76fb519c4cf0b6f0d8bc8806c7bf` | Alertas |
| Alerta de Presupuesto Excedido 2.0 | `40c30c2d8e78406f8cc65b7855d028b8` | Alertas |
| Acciones Rápidas (FAB) 2.0 | `48670d96d8034565a5d7bdc07e786382` | FAB |
| Nuevo Gasto Rápido 2.0 | `b68887ce9bb24908861cf6927c26cf41` | FAB |
| Lista de Proyectos (Vacía) | `032269bde939401cae6d304a0f061e18` | Estados |
| Notificación Toast de Error 2.0 | `6619ed76d6554985bc377feec9e039b2` | Estados |
| Pase de Lista: Cargando 2.0 | `dce58469a2d6451bb964f1d3c0a22e32` | Estados (Loading) |
| Menú de Módulos | `5643f045f229423db20ce5ef1cd282f6` | Navegación |
| Avance Físico vs Financiero 2.0 | `21d3368b714049a9a769ae46b9536f07` | Reportes |
| Detalle de Utilidad del Proyecto | `a17d503112dc452eaf881fdaace269dd` | Reportes |
| Reporte de Utilidad 2.0 | `a2ed76886dc94278a17d83394a82b224` | Reportes |

> **Pantalla principal recomendada:** `Dashboard Ejecutivo 2.0` contiene todos los elementos documentados: KPIs, Widgets Personal/Equipos, Proyectos, Alertas y Actividad Reciente.

---

**Última actualización:** 2026-01-29
**Versión:** 2.1 (Mobile-First + Prototipo Validado)
