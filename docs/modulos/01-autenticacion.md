# Módulo de Autenticación y Acceso

## Vigente: leer antes del documento original

**Historias:** CC-101 a CC-106, CC-1403, en el [backlog](../10-plan-scrum-y-backlog.md).

Donde el original difiera, manda esto:

- El acceso usa Better Auth dentro de la app, no Clerk: [decisión 0003](../decisiones/0003-acceso-propio-con-better-auth.md). Google queda para después.
- Sin empresa activa se rechaza la petición; cada ruta declara acción y alcance.
- La revocación se comprueba en cada petición. El teléfono borra sus datos al reconectarse; no es instantánea.
- El PIN del residente queda fuera. Se usa sesión persistente.
- El trabajador de obra no tiene cuenta.

General: aplican la [matriz de permisos](../07-permisos-y-seguridad.md), el [modelo de datos](../03-modelo-de-datos.md) y el [contrato de API](../05-contrato-api.md) vigentes. Las menciones a "Implementado" no están verificadas contra el código.

---

*Desde aquí, el documento original sin cambios.*

**Estado:** Especificado, sin código. Las rutas de archivos y los esquemas SQLite de este documento son antecedentes, no código existente
**Rutas:** `/sign-in`, `/sign-up`, `/onboarding/select-organization`, `/forgot-password`, `/settings/security`
**Proveedor:** Clerk (autenticación gestionada)
**Prototipo:** [Stitch Project 9563651411458988049](https://stitch.withgoogle.com/projects/9563651411458988049)

---

## 1. Visión General

ContruControl utiliza **Clerk** como proveedor de autenticación, ofreciendo:
- Autenticación segura con email + contraseña
- Autenticación social (Google, Microsoft)
- MFA (autenticación de dos factores) opcional
- Gestión de sesiones y dispositivos
- Organizaciones multi-tenant

> *"En la construcción es muy celosa la información. Si fulanito esta semana está trabajando contigo pero hubo ciertas cosas y ya no trabaja contigo, lo que evitas es que ya no tenga acceso a la información"*

---

## 2. Pantallas de Autenticación (Mobile-First)

### 2.1 Pantalla de Inicio de Sesión

> **Prototipo:** `Inicio de Sesión 2.0` (Screen ID: `7eb4c1c18a824b8fb426dd014e8d8bf9`)

```
┌─────────────────────────────────────┐
│                                     │
│         [Logo ContruControl]        │
│                                     │
│        "Construye tu éxito,         │
│         controla tu negocio"        │
│                                     │
├─────────────────────────────────────┤
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📧 Email                   │    │
│  │  [tu@email.com           ]  │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  🔒 Contraseña              │    │
│  │  [••••••••••              ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  [¿Olvidaste tu contraseña?]        │
│                                     │
│  ┌─────────────────────────────┐    │
│  │       Iniciar Sesión        │    │
│  └─────────────────────────────┘    │
│                                     │
│  ─────────── o ───────────          │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  [G] Continuar con Google   │    │
│  └─────────────────────────────┘    │
│                                     │
│  ¿No tienes cuenta?                 │
│  [Crear cuenta]                     │
│                                     │
└─────────────────────────────────────┘
```

### 2.2 Pantalla de Registro (Básico)

> **Prototipo:** `Registro de Cuenta 2.0 Refinado` (Screen ID: `1f96480e6af84208883baef96c3ff39c`)

```
┌─────────────────────────────────────┐
│  ←          Crear tu cuenta         │
├─────────────────────────────────────┤
│                                     │
│  ┌─────────────────────────────┐    │
│  │  👤 Nombre completo         │    │
│  │  [Ej. Juan Pérez          ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📧 Correo electrónico      │    │
│  │  [nombre@empresa.com      ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  🔒 Contraseña           👁️ │    │
│  │  [••••••••               ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  🔒 Confirmar contraseña 👁️ │    │
│  │  [••••••••               ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ☑ Acepto los términos y            │
│    condiciones de servicio          │
│                                     │
│  ┌─────────────────────────────┐    │
│  │       Crear Cuenta          │    │
│  └─────────────────────────────┘    │
│                                     │
│  ¿Ya tienes cuenta?                 │
│  [Iniciar sesión]                   │
│                                     │
└─────────────────────────────────────┘
```

### 2.2.1 Pantalla de Registro (Extendido)

> **Prototipo:** `Registro de Cuenta 2.0` (Screen ID: `38767e60c54945149af0d6b392e4721b`)

Versión con campos adicionales para contexto empresarial:

```
┌─────────────────────────────────────┐
│  ✕              Registro            │
├─────────────────────────────────────┤
│                                     │
│  ┌─────────────────────────────┐    │
│  │  👤 Nombre completo         │    │
│  │  [Ej. Juan Pérez          ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  🏢 Nombre de la Empresa    │    │
│  │  [Ej. Constructora Norte  ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📧 Correo electrónico      │    │
│  │  [nombre@empresa.com      ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  🔒 Contraseña           👁️ │    │
│  │  [••••••••               ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  Rol en la obra                     │
│  ┌─────────┬─────────┬─────────┐    │
│  │🏗️       │📋       │🏢       │    │
│  │Contrat. │Residente│ Dueño   │    │
│  └─────────┴─────────┴─────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │       Crear Cuenta          │    │
│  └─────────────────────────────┘    │
│                                     │
│  Al registrarte aceptas nuestros    │
│  Términos de Servicio y Política    │
│  de Privacidad                      │
│                                     │
└─────────────────────────────────────┘
```

### 2.3 Selección de Organización (Onboarding)

> **Prototipo:** `Selección de Organización 2.0` (Screen ID: `dfa3e805e6c94870a03f1917edd4d376`)

Después del primer inicio de sesión, el usuario selecciona o crea una organización:

```
┌─────────────────────────────────────┐
│                                     │
│         Bienvenido, Juan            │
│                                     │
│      Selecciona tu organización     │
│                                     │
├─────────────────────────────────────┤
│                                     │
│  ┌─────────────────────────────┐    │
│  │  🏢 Constructora López S.A. │    │
│  │  ─────────────────────────  │    │
│  │  Admin · 3 proyectos activos│    │
│  │                          →  │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  🏗️ Obras del Norte         │    │
│  │  ─────────────────────────  │    │
│  │  Miembro · 1 proyecto       │    │
│  │                          →  │    │
│  └─────────────────────────────┘    │
│                                     │
│  ─────────────────────────────────  │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  ➕ Crear nueva organización │    │
│  └─────────────────────────────┘    │
│                                     │
└─────────────────────────────────────┘
```

---

## 3. Sistema de Roles y Permisos

### 3.1 Tipos de Usuario

| Rol | Acceso | Método de Autenticación |
|-----|--------|-------------------------|
| **Dueño/Admin** | Acceso total, gestión de usuarios y configuración | Email + Contraseña + MFA opcional |
| **Gerente de Proyecto** | Proyectos asignados, reportes, finanzas | Email + Contraseña |
| **Residente de Obra** | Bitácoras, pase de lista, pedidos | Email + Contraseña o PIN |
| **Contador** | Finanzas, nómina, reportes fiscales | Email + Contraseña |
| **Trabajador de Obra** | Sin acceso directo a la app | Solo mediante pase de lista |

### 3.2 Matriz de Permisos por Módulo

| Módulo | Admin | Gerente | Residente | Contador |
|--------|-------|---------|-----------|----------|
| Dashboard Empresa | ✅ | 👁️ | ❌ | 👁️ |
| Proyectos | ✅ | ✅ | 👁️ asignados | ❌ |
| Clientes | ✅ | ✅ | 👁️ | 👁️ |
| Cotizaciones | ✅ | ✅ | ❌ | 👁️ |
| Finanzas | ✅ | 👁️ | ❌ | ✅ |
| Personal | ✅ | 👁️ | ✅ asignados | ✅ |
| Nómina | ✅ | ❌ | ❌ | ✅ |
| Proveedores | ✅ | ✅ | ✅ | 👁️ |
| Pedidos | ✅ | ✅ | ✅ | 👁️ |
| Inventario | ✅ | ✅ | ✅ | ❌ |
| Equipos | ✅ | ✅ | ✅ | ❌ |
| Bitácoras | ✅ | ✅ | ✅ | ❌ |
| Estimaciones | ✅ | ✅ | ✅ | 👁️ |
| Ajustes | ✅ | ❌ | ❌ | ❌ |

**Leyenda:** ✅ = Acceso completo | 👁️ = Solo lectura | ❌ = Sin acceso

---

## 4. Flujos de Autenticación

### 4.1 Flujo de Registro Nuevo Usuario

```
┌──────────────┐     ┌──────────────┐     ┌──────────────┐
│   Sign Up    │ ──▶ │  Verificar   │ ──▶ │  Onboarding  │
│   (Clerk)    │     │    Email     │     │  Seleccionar │
│              │     │              │     │    Org       │
└──────────────┘     └──────────────┘     └──────────────┘
                                                  │
                                                  ▼
                                          ┌──────────────┐
                                          │  Dashboard   │
                                          │    Inicio    │
                                          └──────────────┘
```

### 4.2 Flujo de Invitación a Organización

```
Admin invita usuario
        │
        ▼
┌──────────────────────────────────┐
│  Email de invitación con link    │
│  "Te han invitado a unirte a     │
│   Constructora López en          │
│   ContruControl"                 │
└──────────────────────────────────┘
        │
        ▼
┌──────────────┐     ┌──────────────┐
│  ¿Tiene      │ Sí  │   Acepta     │
│  cuenta?     │────▶│  invitación  │
└──────────────┘     └──────────────┘
        │ No
        ▼
┌──────────────┐
│  Crear       │
│  cuenta      │
└──────────────┘
```

### 4.3 Revocación de Acceso (Crítico)

> **Prototipo:** `Revocar Acceso de Usuario 2.0` (Screen ID: `8a55079a01564a3fbb8f0de1342358b7`)

```
┌─────────────────────────────────────┐
│  ✕        Revocar Acceso            │
├─────────────────────────────────────┤
│  ┌─────────────────────────────┐    │
│  │  ⚠️ Acción Inmediata         │    │
│  │  Esta acción invalidará     │    │
│  │  todas las sesiones activas │    │
│  │  del usuario de forma       │    │
│  │  permanente. El acceso será │    │
│  │  restringido al instante.   │    │
│  └─────────────────────────────┘    │
│                                     │
│  👤 María García                    │
│     Residente de Obra               │
│     Último acceso: Hace 2 horas     │
│                                     │
│  ─────────────────────────────────  │
│  Transferencia de Responsabilidad   │
│                                     │
│  ☑ Transferir proyectos asignados   │
│                                     │
│  NUEVO RESPONSABLE                  │
│  ┌─────────────────────────────┐    │
│  │ Seleccionar responsable   ▼ │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │   ⚠️ Revocar Acceso         │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │        Cancelar             │    │
│  └─────────────────────────────┘    │
│                                     │
└─────────────────────────────────────┘
```

**Implementación técnica:**
- Clerk maneja la revocación de sesiones
- Webhook notifica al backend para limpiar datos en caché
- Acceso revocado es instantáneo (no hay delay)

---

## 5. Seguridad

### 5.1 Características de Seguridad (Clerk)

| Feature | Estado | Descripción |
|---------|--------|-------------|
| HTTPS obligatorio | ✅ | Todas las conexiones cifradas |
| Contraseñas hasheadas | ✅ | bcrypt con salt |
| MFA | ✅ | TOTP (Google Authenticator, etc.) |
| Protección contra fuerza bruta | ✅ | Rate limiting automático |
| Sesiones seguras | ✅ | JWT con expiración configurable |
| Audit log | ✅ | Historial de accesos |

### 5.2 Configuración de Sesión

```typescript
// Configuración recomendada
{
  sessionTokenDuration: 7 * 24 * 60 * 60, // 7 días
  singleSessionMode: false, // Permitir múltiples dispositivos
  passwordPolicy: {
    minLength: 8,
    requireUppercase: true,
    requireNumber: true,
    requireSpecialChar: false
  }
}
```

### 5.3 Recuperación de Contraseña (Flujo de 3 pasos)

#### Paso 1: Solicitar Código

> **Prototipo:** `Recuperar Acceso: Paso 1 Correo` (Screen ID: `32cac1f3f7844bf7be1306ea50607d4e`)

```
┌─────────────────────────────────────┐
│  ←      Recuperar Acceso            │
├─────────────────────────────────────┤
│                                     │
│            📧                       │
│   Recuperación de contraseña        │
│                                     │
│  Ingresa tu correo registrado para  │
│  recibir un código de verificación. │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📧 Correo electrónico      │    │
│  │  [ejemplo@empresa.com    ]  │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │        Enviar Código        │    │
│  └─────────────────────────────┘    │
│                                     │
│  [¿No tienes acceso a tu correo?]   │
│                                     │
└─────────────────────────────────────┘
```

#### Paso 2: Verificar Código

> **Prototipo:** `Recuperar Acceso: Paso 2 Código` (Screen ID: `e8084a1fb1784e3e99afb3f50215f8ea`)

```
┌─────────────────────────────────────┐
│  ←       Verificar Código           │
├─────────────────────────────────────┤
│                                     │
│            📧                       │
│       Revisa tu correo              │
│                                     │
│  Hemos enviado un código de 6       │
│  dígitos a tu correo electrónico    │
│  asociado a la cuenta.              │
│                                     │
│  ┌───┬───┬───┬───┬───┬───┐          │
│  │   │   │   │   │   │   │          │
│  └───┴───┴───┴───┴───┴───┘          │
│                                     │
│  ┌─────────────────────────────┐    │
│  │         Verificar           │    │
│  └─────────────────────────────┘    │
│                                     │
│  ¿No recibiste el código?           │
│  [Reenviar código]                  │
│                                     │
└─────────────────────────────────────┘
```

#### Paso 3: Éxito

> **Prototipo:** `Recuperar Acceso: Éxito Final` (Screen ID: `d930405c8aab426a97b70c7a661b67c3`)

```
┌─────────────────────────────────────┐
│                                     │
│             ✅                      │
│                                     │
│     ¡Contraseña actualizada         │
│          con éxito!                 │
│                                     │
│  Ya puedes iniciar sesión con       │
│  tus nuevas credenciales            │
│                                     │
│  ┌─────────────────────────────┐    │
│  │   Ir al Inicio de Sesión    │    │
│  └─────────────────────────────┘    │
│                                     │
└─────────────────────────────────────┘
```

### 5.4 Cambio de Contraseña (Usuario autenticado)

> **Prototipo:** `Cambiar Contraseña 2.0` (Screen ID: `568706549a134c0b8098e7181c639f5a`)

```
┌─────────────────────────────────────┐
│  ✕    Cambiar Contraseña   Guardar  │
├─────────────────────────────────────┤
│                                     │
│  ┌─────────────────────────────┐    │
│  │  Contraseña actual       👁️ │    │
│  │  [••••••••               ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  Nueva contraseña        👁️ │    │
│  │  [••••••••               ] │    │
│  └─────────────────────────────┘    │
│  Fuerza: ████████░░ Media           │
│  Mínimo 8 caracteres, incluye       │
│  mayúsculas y números.              │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  Confirmar contraseña    👁️ │    │
│  │  [••••••••               ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  [Olvidé mi contraseña]             │
│                                     │
└─────────────────────────────────────┘
```

---

## 6. Integración Técnica

### 6.1 Componentes de Clerk Utilizados

```typescript
// Páginas de autenticación
/sign-in/[[...sign-in]]/page.tsx  // <SignIn />
/sign-up/[[...sign-up]]/page.tsx  // <SignUp />

// Middleware de protección
middleware.ts // clerkMiddleware()

// Provider en layout
<ClerkProvider>
  <AuthProvider>
    {children}
  </AuthProvider>
</ClerkProvider>
```

### 6.2 Helper de Contexto de Autenticación

```typescript
// lib/api/helpers/auth.ts
export async function getAuthContext() {
  const { userId, orgId } = auth();
  
  if (!userId) {
    throw new UnauthorizedError('No autenticado');
  }
  
  return {
    userId,
    organizationId: orgId,
    // ... más contexto
  };
}
```

### 6.3 Protección de Rutas API

```typescript
// app/api/projects/route.ts
export async function GET() {
  const { userId, organizationId } = await getAuthContext();
  
  // Solo proyectos de la organización del usuario
  const projects = await db
    .select()
    .from(projectsTable)
    .where(eq(projectsTable.organizationId, organizationId));
    
  return NextResponse.json(projects);
}
```

---

## 7. Especificaciones de UI Mobile

### 7.1 Inputs de Autenticación

| Elemento | Especificación |
|----------|----------------|
| Input altura | 48px mínimo (touch-friendly) |
| Font size | 16px (evita zoom en iOS) |
| Padding | 12px horizontal |
| Border radius | 8px |
| Estados | Default, Focus (ring azul), Error (ring rojo) |

### 7.2 Botones de Acción

| Tipo | Altura | Uso |
|------|--------|-----|
| Primario | 48px | "Iniciar Sesión", "Crear Cuenta" |
| Social | 48px | "Continuar con Google" |
| Link | Auto | "¿Olvidaste tu contraseña?" |

### 7.3 Mensajes de Error

```
┌─────────────────────────────────────┐
│  ⚠️ Email o contraseña incorrectos  │
└─────────────────────────────────────┘
```

- Color: `--color-error` (#ef4444)
- Posición: Debajo del formulario
- Animación: Fade in 200ms

---

## 8. Rutas Implementadas

| Ruta | Componente | Descripción |
|------|------------|-------------|
| `/sign-in` | `<SignIn />` | Inicio de sesión |
| `/sign-up` | `<SignUp />` | Registro |
| `/onboarding/select-organization` | Custom | Selección de organización |
| `/forgot-password` | Custom | Recuperación de contraseña |
| `/settings/security` | Custom | Cambiar contraseña y MFA |
| `/settings/users` | Custom | Gestión de usuarios y roles |

---

## 9. Pantallas Adicionales de Seguridad

### 9.1 Verificación MFA (Autenticación de Dos Factores)

> **Prototipo:** `MFA 2.0: Verificación de Código` (Screen ID: `b8afdf7ef11f488780eba70dcbf3a33c`)

```
┌─────────────────────────────────────┐
│  ←     Verificar Dispositivo        │
├─────────────────────────────────────┤
│                                     │
│       Paso 2: Verificación          │
│                                     │
│  Ingresa el código enviado a tu     │
│  celular o generado en tu app       │
│  para completar la configuración    │
│  de seguridad.                      │
│                                     │
│  ┌───┬───┬───┬───┬───┬───┐          │
│  │   │   │   │   │   │   │          │
│  └───┴───┴───┴───┴───┴───┘          │
│                                     │
│  ¿No recibiste el código?           │
│  [Reenviar código]                  │
│                                     │
│  ┌─────────────────────────────┐    │
│  │        Activar MFA          │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │         Cancelar            │    │
│  └─────────────────────────────┘    │
│                                     │
│  🔒 CONEXIÓN SEGURA                 │
│                                     │
└─────────────────────────────────────┘
```

### 9.2 Crear Nueva Organización

> **Prototipo:** `Crear Nueva Organización 2.0` (Screen ID: `07071a96ae344f39af2cfaa55cc0b6fd`)

```
┌─────────────────────────────────────┐
│  ✕       Crear Organización         │
├─────────────────────────────────────┤
│                                     │
│         ┌───────────┐               │
│         │  📷  ✏️   │               │
│         └───────────┘               │
│   Toca para subir logo de empresa   │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  🏢 Nombre de la Empresa    │    │
│  │  [Ej. Constructora Norte  ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📋 Tipo de Empresa       ▼ │    │
│  │  [Selecciona el tipo      ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │  📄 Régimen Fiscal        ▼ │    │
│  │  [Selecciona el régimen   ] │    │
│  └─────────────────────────────┘    │
│                                     │
│  ┌─────────────────────────────┐    │
│  │     Finalizar Registro  ✓   │    │
│  └─────────────────────────────┘    │
│                                     │
└─────────────────────────────────────┘
```

### 9.3 Gestión de Usuarios y Roles

> **Prototipo:** `Gestión de Usuarios y Roles 2.0` (Screen ID: `8a92a3511a414763ba80f9ccda435ff8`)

```
┌─────────────────────────────────────┐
│  Usuarios y Roles               ⋮   │
├─────────────────────────────────────┤
│  🔍 Buscar miembro...               │
├─────────────────────────────────────┤
│                                     │
│  👤 Juan Pérez              Activo  │
│     🏷️ Residente                    │
│     juan.perez@construccion.com     │
│                                     │
│  👤 María Rodriguez         Activo  │
│     🏷️ Administrador                │
│     maria.rod@construccion.com      │
│                                     │
│  👤 Carlos Ruiz           Inactivo  │
│     🏷️ Dueño                        │
│     carlos.ruiz@construccion.com    │
│                                     │
│  👤 Sofia Mendez            Activo  │
│     🏷️ Arquitecta                   │
│     sofia.m@construccion.com        │
│                                     │
│  👤 Luis Torres             Activo  │
│     🏷️ Supervisor                   │
│     luis.t@construccion.com         │
│                                     │
│                              ➕      │
├─────────────────────────────────────┤
│  🏠      📁      👥      👤         │
│ Inicio Proyectos Equipo  Perfil     │
└─────────────────────────────────────┘
```

---

## 10. Referencia de Pantallas del Prototipo

| Pantalla | Screen ID | Estado |
|----------|-----------|--------|
| Inicio de Sesión 2.0 | `7eb4c1c18a824b8fb426dd014e8d8bf9` | ✅ |
| Registro de Cuenta 2.0 Refinado | `1f96480e6af84208883baef96c3ff39c` | ✅ |
| Registro de Cuenta 2.0 (Extendido) | `38767e60c54945149af0d6b392e4721b` | ✅ |
| Selección de Organización 2.0 | `dfa3e805e6c94870a03f1917edd4d376` | ✅ |
| Crear Nueva Organización 2.0 | `07071a96ae344f39af2cfaa55cc0b6fd` | ✅ |
| Recuperar Acceso: Paso 1 Correo | `32cac1f3f7844bf7be1306ea50607d4e` | ✅ |
| Recuperar Acceso: Paso 2 Código | `e8084a1fb1784e3e99afb3f50215f8ea` | ✅ |
| Recuperar Acceso: Éxito Final | `d930405c8aab426a97b70c7a661b67c3` | ✅ |
| Cambiar Contraseña 2.0 | `568706549a134c0b8098e7181c639f5a` | ✅ |
| MFA 2.0: Verificación de Código | `b8afdf7ef11f488780eba70dcbf3a33c` | ✅ |
| Revocar Acceso de Usuario 2.0 | `8a55079a01564a3fbb8f0de1342358b7` | ✅ |
| Éxito: Acceso Revocado 2.0 | `d312d8deee9b4591be7a6ddaee60de31` | ✅ |
| Gestión de Usuarios y Roles 2.0 | `8a92a3511a414763ba80f9ccda435ff8` | ✅ |
| Invitar Equipo al Proyecto 2.0 | `7239620907d14257828aa724bf869418` | ✅ |
| Invitación Exitosa 2.0 | `cd8849af7f1b47449ec151377ed03785` | ✅ |
| Auditoría de Sesiones 2.0 | `ceed00e717484897a04c7cd7c36fa3cf` | ✅ |
| Perfil de Usuario 2.0 Refinado | `7e9e92852c86470a88c568034820c743` | ✅ |

---

**Última actualización:** 2026-01-29
**Versión:** 2.1 (Mobile-First + Clerk + Prototipo Validado)
