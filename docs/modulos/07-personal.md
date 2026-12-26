# Módulo de Personal y Nómina

## Vigente: leer antes del documento original

**Historias:** CC-701, CC-702, CC-801 a CC-803, en el [backlog](../10-plan-scrum-y-backlog.md).

Donde el original difiera, manda esto:

- El ejemplo de Miguel correcto es $4,025, no $4,650.
- Los adelantos tienen tabla y saldo por trabajador.
- Cada asistencia guarda el sueldo de ese día.
- Un trabajador no suma más de un día entre todas las obras.
- Es prenómina interna: no calcula ISR ni IMSS y no emite CFDI.
- El trabajador firma en el teléfono de quien paga; no tiene acceso propio.

General: aplican la [matriz de permisos](../07-permisos-y-seguridad.md), el [modelo de datos](../03-modelo-de-datos.md) y el [contrato de API](../05-contrato-api.md) vigentes. Las menciones a "Implementado" no están verificadas contra el código.

---

*Desde aquí, el documento original sin cambios.*

**Estado:** Especificado, sin código. Las rutas de archivos y los esquemas SQLite de este documento son antecedentes, no código existente
**Rutas:** `/employees`, `/employees/new`, `/employees/[id]`, `/employees/[id]/receipts`, `/payroll`, `/payroll/receipts`, `/payroll/receipts/[id]`
**Componentes:** `EmployeeList`, `EmployeeForm`, `EmployeeDetail`, `PayrollReceipt`, `DigitalSignature`, `SignaturePad`

---

## 1. Visión General

El módulo de Personal y Nómina permite gestionar:
- Pase de lista diario
- Cálculo automático de nómina
- Generación de recibos con firma digital
- Personal de obra y administrativo

> *"Aquí en personal tenemos un submenú: pase de lista, nómina, personal de obra y personal administrativo"*

---

## 2. Estructura del Módulo

```
┌─────────────────────────────────────┐
│  ←  Personal                    ⋮   │
├─────────────────────────────────────┤
│                                     │
│  ┌──────────┐  ┌──────────┐         │
│  │ 📋 Pase  │  │ 💰 Nómina│         │
│  │ de Lista │  │          │         │
│  └──────────┘  └──────────┘         │
│                                     │
│  ┌──────────┐  ┌──────────┐         │
│  │ 🏗️ Personal│ │ 🏢 Personal│       │
│  │ de Obra   │ │   Admin   │         │
│  └──────────┘  └──────────┘         │
│                                     │
└─────────────────────────────────────┘
```

---

## 3. Pase de Lista (Mobile-First)

### 3.1 Vista Principal

> **Prototipo:** `Pase de Lista Diario 2.0` (Screen ID: `d4b6313ddaad40c58855fe19f75f0521`)
> **Estado de carga:** `Pase de Lista: Cargando 2.0 (Refinado)` (Screen ID: `c454899f0fe04dd2bd35c1573dc113b8`)

```
┌─────────────────────────────────────┐
│  ←  Pase de Lista             🔍 ⋮ │
├─────────────────────────────────────┤
│                                     │
│  📅 [27/Ene/2026 ▼]                 │
│  🏗️ [Todos los proyectos ▼]        │
│                                     │
│  ─────────────────────────────────  │
│  8 trabajadores · 6 ✓ · 2 pendientes│
│  ─────────────────────────────────  │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  👷 José Alvarado           │    │
│  │  Maestro de Obra            │    │
│  │  ─────────────────────────  │    │
│  │  ○ Completo ○ Medio ○ Falta │    │
│  │          ●                  │    │
│  │  ─────────────────────────  │    │
│  │  07:00 → 17:00              │    │
│  │  Horas extra: [0]           │    │
│  │  ─────────────────────────  │    │
│  │  Proyecto: [Casa López ▼]   │    │
│  │  ─────────────────────────  │    │
│  │  [💾 Guardar]               │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  👷 Miguel Campos           │    │
│  │  Oficial Albañil            │    │
│  │  ─────────────────────────  │    │
│  │  ○ Completo ○ Medio ○ Falta │    │
│  │               ●             │    │
│  │  ─────────────────────────  │    │
│  │  (Medio día - sin horario)  │    │
│  │  ─────────────────────────  │    │
│  │  Proyecto: [Bodega Norte ▼] │    │
│  │  ─────────────────────────  │    │
│  │  [💾 Guardar]               │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  👷 Pedro Sánchez           │    │
│  │  Ayudante                   │    │
│  │  ─────────────────────────  │    │
│  │  ○ Completo ○ Medio ○ Falta │    │
│  │                        ●    │    │
│  │  ─────────────────────────  │    │
│  │  [💾 Guardar]               │    │
│  └─────────────────────────────┘    │
│                                     │
└─────────────────────────────────────┘
```

### 3.2 Estados de Asistencia

| Estado | Icono | Cálculo |
|--------|-------|---------|
| Completo | ✓ | 1 día completo |
| Medio día | ◐ | 0.5 día |
| Falta | ✕ | 0 días |

### 3.3 Reglas de Horas Extra

- Solo visible si el trabajador tiene `pagaHorasExtra: true`
- Se registra hora de entrada y salida extra
- Cálculo automático basado en tarifa configurada

---

## 4. Cálculo de Nómina

### 4.1 Vista de Nómina

> **Prototipo:** `Lista de Raya con ListItem 2.0` (Screen ID: `3a2c701003264a45b87caff8f3986c7e`)
> **Alternativas:** `Lista de Raya Semanal` (Screen IDs: `520e32ba260e46d9be43d4b727b3c8ff`, `e694348409574c8d8cb5823d91af7907`)

```
┌─────────────────────────────────────┐
│  ←  Nómina                      ⋮   │
├─────────────────────────────────────┤
│                                     │
│  Período:                           │
│  [13/Ene/2026] → [27/Ene/2026]     │
│  🏗️ [Todos los proyectos ▼]        │
│                                     │
│  ─────────────────────────────────  │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  💰 RESUMEN DE NÓMINA       │    │
│  │  ─────────────────────────  │    │
│  │  8 trabajadores             │    │
│  │  ─────────────────────────  │    │
│  │  Total a pagar:             │    │
│  │  $67,450                    │    │
│  └─────────────────────────────┘    │
│                                     │
│  ─────────────────────────────────  │
│  📋 DESGLOSE POR TRABAJADOR        │
│  ─────────────────────────────────  │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  ☐ José Alvarado            │    │
│  │  Maestro de Obra            │    │
│  │  ─────────────────────────  │    │
│  │  Días: 12 comp + 1 medio    │    │
│  │  Horas extra: 6             │    │
│  │  ─────────────────────────  │    │
│  │  Base: $400/día             │    │
│  │  ─────────────────────────  │    │
│  │  Cálculo:                   │    │
│  │  (12 × $400) + (1 × $200)   │    │
│  │  + (6 × $50)                │    │
│  │  ─────────────────────────  │    │
│  │  Total: $5,300              │    │
│  │  Estado: 🟡 Pendiente       │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  ☐ Miguel Campos            │    │
│  │  Oficial Albañil            │    │
│  │  ─────────────────────────  │    │
│  │  Días: 10 comp + 3 medio    │    │
│  │  Horas extra: 0             │    │
│  │  ─────────────────────────  │    │
│  │  Total: $4,650              │    │
│  │  Estado: 🟡 Pendiente       │    │
│  └─────────────────────────────┘    │
│                                     │
│  ─────────────────────────────────  │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📄 Generar Recibos         │    │
│  │  (seleccionados)            │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📊 Reporte General         │    │
│  └─────────────────────────────┘    │
│                                     │
└─────────────────────────────────────┘
```

### 4.2 Fórmula de Cálculo

```
Total = (Días completos × Sueldo diario)
      + (Medios días × Sueldo diario / 2)
      + (Horas extra × Tarifa hora extra)
      - Adelantos
```

---

## 5. Recibos de Nómina con Firma Digital

### 5.1 Vista del Recibo

> **Prototipo:** `Liquidación y Firma de Nómina 2.0` (Screen ID: `38017bf912ad424a99e43ae737877d18`)
> **Firma digital:** `Firma Digital de Nómina 2.0` (Screen ID: `d0d507c8773342aa96340b3c1fd50668`)
> **Resumen final:** `Resumen de Liquidación Final 2.0` (Screen ID: `5aa15b3b2efc44dd9dca0e6871c59431`)

```
┌─────────────────────────────────────┐
│  ←  Recibo de Nómina          📤 ⋮ │
├─────────────────────────────────────┤
│                                     │
│  ┌─────────────────────────────┐    │
│  │  [LOGO EMPRESA]             │    │
│  │  RECIBO DE NÓMINA           │    │
│  │  ─────────────────────────  │    │
│  │  Constructora López S.A.    │    │
│  │  Período: 13-27/Ene/2026    │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  👷 TRABAJADOR              │    │
│  │  ─────────────────────────  │    │
│  │  José Alvarado              │    │
│  │  Maestro de Obra            │    │
│  │  Sueldo base: $400/día      │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📋 DETALLE DE ASISTENCIAS  │    │
│  │  ─────────────────────────  │    │
│  │  Fecha    Asist.  Hrs.Ex    │    │
│  │  13/Ene   Comp.   2         │    │
│  │  14/Ene   Comp.   0         │    │
│  │  15/Ene   Medio   0         │    │
│  │  ...                        │    │
│  │  27/Ene   Comp.   1         │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  💰 RESUMEN                 │    │
│  │  ─────────────────────────  │    │
│  │  Días completos: 12 × $400  │    │
│  │                  = $4,800   │    │
│  │  Medios días: 1 × $200      │    │
│  │                  = $200     │    │
│  │  Horas extra: 6 × $50       │    │
│  │                  = $300     │    │
│  │  ─────────────────────────  │    │
│  │  Adelantos: -$0             │    │
│  │  ═════════════════════════  │    │
│  │  TOTAL A PAGAR: $5,300      │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  ✍️ FIRMA DEL TRABAJADOR    │    │
│  │  ─────────────────────────  │    │
│  │  ┌───────────────────────┐  │    │
│  │  │                       │  │    │
│  │  │   [Área de firma      │  │    │
│  │  │    digital táctil]    │  │    │
│  │  │                       │  │    │
│  │  └───────────────────────┘  │    │
│  │  ─────────────────────────  │    │
│  │  [Limpiar] [Guardar firma]  │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  ✅ Confirmar Pago          │    │
│  └─────────────────────────────┘    │
│                                     │
└─────────────────────────────────────┘
```

### 5.2 Firma Digital

> *"A cada trabajador se le va a asignar una hoja donde venga arriba una lista de los días que trabajó y en la parte de abajo un pequeño recibo donde el trabajador me firma de que se le pagó su nómina"*

El componente `SignaturePad` permite:
- Dibujar firma con el dedo
- Guardar como imagen PNG
- Adjuntar al recibo PDF

---

## 6. Personal de Obra

### 6.1 Lista de Trabajadores

> **Prototipo:** `Detalle Empleado con KPIs 2.0` (Screen ID: `17d097fcd69c4e01b3065445975f016c`)
> **Resumen asistencia:** `Resumen de Asistencia 2.0` (Screen ID: `a7a35c43ad394c65bcc659b7cdd4216f`)

```
┌─────────────────────────────────────┐
│  ←  Personal de Obra          🔍 ⋮ │
├─────────────────────────────────────┤
│                                     │
│  8 trabajadores activos             │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  👷 José Alvarado           │    │
│  │  Maestro de Obra · ● Activo │    │
│  │  ─────────────────────────  │    │
│  │  $400/día · 8 hrs jornada   │    │
│  │  Horas extra: Sí ($50/hr)   │    │
│  │  ─────────────────────────  │    │
│  │  Proyectos: Casa López,     │    │
│  │             Bodega Norte    │    │
│  │  ─────────────────────────  │    │
│  │  [Ver detalles →]           │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  👷 Miguel Campos           │    │
│  │  Oficial Albañil · ● Activo │    │
│  │  ─────────────────────────  │    │
│  │  $350/día · 8 hrs jornada   │    │
│  │  Horas extra: No            │    │
│  │  ─────────────────────────  │    │
│  │  Proyectos: Bodega Norte    │    │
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

### 6.2 Formulario de Nuevo Trabajador

```
┌─────────────────────────────────────┐
│  ✕  Nuevo Trabajador        Guardar │
├─────────────────────────────────────┤
│                                     │
│  ┌─────────────────────────────┐    │
│  │  👤 Nombre completo         │    │
│  │  [Pedro Sánchez           ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  🏷️ Categoría               │    │
│  │  [Ayudante ▼]               │    │
│  │  + Crear nueva categoría    │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  💰 Sueldo base (por día)   │    │
│  │  [$ 300.00                ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  ⏱️ Jornada laboral (horas) │    │
│  │  [8                       ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  🍽️ Tiempo de comida (hrs)  │    │
│  │  [1                       ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  Paga horas extra:                  │
│  [● Sí]  [○ No]                     │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  💵 Tarifa hora extra       │    │
│  │  [$ 40.00                 ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📱 Teléfono (opcional)     │    │
│  │  [                        ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  🏗️ Proyectos asignados     │    │
│  │  ☐ Casa López               │    │
│  │  ☑ Bodega Norte             │    │
│  │  ☐ Oficinas Centro          │    │
│  └─────────────────────────────┘    │
│                                     │
└─────────────────────────────────────┘
```

### 6.3 Campos del Formulario

| Campo | Tipo | Requerido | Descripción |
|-------|------|-----------|-------------|
| Nombre completo | Texto | ✅ | Nombre del trabajador |
| Categoría | Selector | ✅ | Maestro, Oficial, Ayudante, etc. |
| Sueldo base | Moneda | ✅ | Salario diario en MXN |
| Jornada laboral | Número | ✅ | Horas por día (default: 8) |
| Tiempo de comida | Número | ✅ | Horas (default: 1) |
| Paga horas extra | Boolean | ✅ | Sí/No |
| Tarifa hora extra | Moneda | Condicional | Solo si paga hrs extra |
| Teléfono | Texto | ❌ | Contacto del trabajador |
| Proyectos asignados | Multi-select | ❌ | Proyectos donde trabaja |

### 6.4 Estados del Trabajador

| Estado | Icono | Descripción |
|--------|-------|-------------|
| Activo | ● verde | Trabajando normalmente |
| En descanso | ○ gris | Día libre programado |
| Enfermo | ⚠️ amarillo | Incapacidad temporal |
| Lesionado | 🔴 rojo | Accidente laboral |
| Finiquitado | ⬛ negro | Relación terminada |

---

## 7. Componentes Técnicos

### 7.1 Archivos Relacionados

```
contrucontrol/
├── app/
│   ├── employees/
│   │   ├── page.tsx              # Lista de empleados
│   │   ├── new/page.tsx          # Nuevo empleado
│   │   └── [id]/
│   │       ├── page.tsx          # Detalle
│   │       └── receipts/page.tsx # Recibos del empleado
│   └── payroll/
│       ├── page.tsx              # Cálculo de nómina
│       └── receipts/
│           ├── page.tsx          # Lista de recibos
│           └── [id]/page.tsx     # Recibo individual
├── components/
│   ├── employees/
│   │   ├── EmployeeList.tsx
│   │   ├── EmployeeForm.tsx
│   │   └── EmployeeDetail.tsx
│   ├── personnel/
│   │   ├── PayrollReceipt.tsx
│   │   └── DigitalSignature.tsx
│   └── receipts/
│       └── SignaturePad.tsx
└── db/schema/
    ├── employees.ts
    ├── attendance.ts
    ├── payroll.ts
    └── receipts.ts
```

### 7.2 Schema de Base de Datos

```typescript
// employees.ts
export const employees = sqliteTable('employees', {
  id: text('id').primaryKey(),
  organizationId: text('organization_id').notNull(),
  name: text('name').notNull(),
  category: text('category').notNull(),
  dailyWage: integer('daily_wage').notNull(), // centavos
  workHours: integer('work_hours').default(8),
  lunchHours: real('lunch_hours').default(1),
  paysOvertime: integer('pays_overtime', { mode: 'boolean' }).default(false),
  overtimeRate: integer('overtime_rate'), // centavos por hora
  phone: text('phone'),
  status: text('status').default('active'),
  createdAt: text('created_at').default(sql`CURRENT_TIMESTAMP`),
});

// attendance.ts
export const attendance = sqliteTable('attendance', {
  id: text('id').primaryKey(),
  employeeId: text('employee_id').notNull(),
  projectId: text('project_id').notNull(),
  date: text('date').notNull(),
  status: text('status').notNull(), // 'full' | 'half' | 'absent'
  entryTime: text('entry_time'),
  exitTime: text('exit_time'),
  overtimeHours: real('overtime_hours').default(0),
  createdBy: text('created_by').notNull(),
  createdAt: text('created_at').default(sql`CURRENT_TIMESTAMP`),
});
```

---

## 8. Permisos por Rol

| Acción | Admin | Gerente | Residente | Contador |
|--------|-------|---------|-----------|----------|
| Ver personal | ✅ | 👁️ | 👁️ asignados | 👁️ |
| Crear empleado | ✅ | ✅ | ❌ | ❌ |
| Editar empleado | ✅ | ✅ | ❌ | ❌ |
| Pasar lista | ✅ | ✅ | ✅ | ❌ |
| Ver nómina | ✅ | 👁️ | ❌ | ✅ |
| Calcular nómina | ✅ | ❌ | ❌ | ✅ |
| Generar recibos | ✅ | ❌ | ❌ | ✅ |
| Firmar recibos | ✅ | ✅ | ✅ | ✅ |

---

---

## 9. Referencia de Pantallas del Prototipo

| Pantalla | Screen ID | Sección | Estado |
|----------|-----------|---------|--------|
| Pase de Lista Diario 2.0 | `d4b6313ddaad40c58855fe19f75f0521` | Pase de Lista | ✅ |
| Pase de Lista: Cargando 2.0 | `c454899f0fe04dd2bd35c1573dc113b8` | Pase de Lista | ✅ |
| Lista de Raya con ListItem 2.0 | `3a2c701003264a45b87caff8f3986c7e` | Nómina | ✅ |
| Lista de Raya Semanal | `520e32ba260e46d9be43d4b727b3c8ff` | Nómina | ✅ |
| Lista de Raya Semanal | `e694348409574c8d8cb5823d91af7907` | Nómina | ✅ |
| Detalle Empleado con KPIs 2.0 | `17d097fcd69c4e01b3065445975f016c` | Personal | ✅ |
| Resumen de Asistencia 2.0 | `a7a35c43ad394c65bcc659b7cdd4216f` | Personal | ✅ |
| Liquidación y Firma de Nómina 2.0 | `38017bf912ad424a99e43ae737877d18` | Recibos | ✅ |
| Firma Digital de Nómina 2.0 | `d0d507c8773342aa96340b3c1fd50668` | Recibos | ✅ |
| Resumen de Liquidación Final 2.0 | `5aa15b3b2efc44dd9dca0e6871c59431` | Recibos | ✅ |

### Pantallas Generadas (Nuevas):
| Crear Nuevo Trabajador 2.0 | `e77e6e446d0141ae81933311a4e0a67b` | Formulario | ✅ |
| Directorio de Personal de Obra 2.0 | `5643e809583945f2b49a4d42747760b6` | Lista | ✅ |
| Personal Administrativo 2.0 | `cca4960c532e405a8fa9e96bebd1fbb8` | Lista | ✅ |

---

**Última actualización:** 2026-01-29
**Versión:** 2.1 (Mobile-First + Prototipos)
