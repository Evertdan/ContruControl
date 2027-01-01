# 13. PRs por historia

Qué debe entregar cada PR. Son 88 historias y 188 PRs previstos.

Un PR está completo cuando construye todos los elementos de su lista y prueba los criterios que le tocan. La historia, sus puntos y su sprint están en [10](10-plan-scrum-y-backlog.md); la asignación completa, en [cobertura.tsv](cobertura.tsv). El número antes de cada regla es la guía o el módulo de origen.

## Sprint 0

### CC-001 · Un repositorio listo para construir

Depende de: ninguna.

**Criterios**

- Existen las capas de la guía 02 y el lint impide cruzarlas.
- Funcionan los comandos de la guía 12.
- Los tokens de `design.md` están en el código.
- Una pantalla de ejemplo pasa por todas las capas con su prueba.
- La app valida sus variables al arrancar y existe `.env.example`.
- Los componentes base tienen etiqueta visible y anuncian sus errores.

**PR 1. Proyecto Next.js y verificación local**

- **Reglas y pruebas**
  - 12 · Validación de variables al arrancar: .env.example y validación.

**PR 2. Prueba en el laboratorio con Android y escritorio**

- Lo que indica su título y los criterios de la historia.

**PR 3. Capas de la guía 02 y límites en el lint**

- Lo que indica su título y los criterios de la historia.

**PR 4. Tokens de diseño y botones**

- **Pantallas**
  - [Componentes base](maquetado/png/web/Componentes.png) `web/Componentes`: Logotipo, color y botones
- **Reglas y pruebas**
  - Tokens: Tokens en código.
  - Botones: Componentes base.
  - Tarjetas: Componentes base.
  - 0001 · Color primario: Tokens.

**PR 5. Campos, tablas, estados y avisos**

- **Pantallas**
  - [Componentes base](maquetado/png/web/Componentes.png) `web/Componentes`: Campos, estados y pantallas sin datos
- **Reglas y pruebas**
  - 09 · Accesibilidad etiquetas visibles: A componentes base.
  - 09 · Accesibilidad errores anunciados: A componentes base.
  - Formularios: Componentes base.
  - Tablas y listas
  - Badges e indicadores
  - Alertas, notificaciones y modales

**PR 6. Pantalla de ejemplo que recorre todas las capas**

- **Pantallas**
  - Estado del sistema, en `/estado`: funcionando, lento, sin servicio, cargando, error y sin conexión. No tiene maquetado.
- **Rutas**
  - `GET /api/system/status`

### CC-002 · Desplegar sin pasos manuales

Depende de: CC-001. **Riesgo alto.**

**Criterios**

- Hay ambientes local, pruebas y producción.
- Cada cambio corre tipos, lint y pruebas.
- Se restauró un respaldo con éxito.
- La CI revisa dependencias vulnerables y secretos.
- Se recupera un punto en el tiempo con pérdida máxima de 1 h y restauración en 4 h; las copias duran 30 días.
- Las cabeceras CSP, HSTS y nosniff están activas desde R1.
- Publicar en producción pide aprobación manual, respaldo y 30 minutos de vigilancia.

**PR 1. Integración continua con PostgreSQL y compilación**

- **Reglas y pruebas**
  - 07 · Lista sin secretos en repositorio: Escaneo de secretos.
  - 07 · Lista dependencias sin vulnerabilidades: Revisión en CI.
  - 12 · Pasos de integración continua: Migración anterior, e2e, dependencias y secretos.

**PR 2. Despliegue a pruebas con reversión**

- **Reglas y pruebas**
  - 07 · Lista cabeceras CSP, HSTS y nosniff: Exigirlas desde el primer release.
  - 12 · Respaldo antes de migración destructiva: Paso.
  - 12 · Publicar con CI verde y aceptación: Aprobación manual a producción.
  - 12 · Publicar con migración probada y respaldo: Verificación.
  - 12 · Publicar y vigilar 30 minutos: Paso.
  - 12 · Revertir código sin revertir base: Despliegue con reversión.

**PR 3. Respaldo y restauración ensayada**

- **Reglas y pruebas**
  - 01 · Respaldo RPO 1 h y RTO 4 h: Metas al ensayo.
  - 07 · Lista restauración ensayada
  - 12 · Alerta respaldo de 26 horas: Alerta.
  - 12 · Recuperación a punto en el tiempo y copia 30 días: PITR y retención.
  - 12 · Versionado de archivos: Versionado.
  - 12 · Restauración antes de cada release: Se ensaya en cada release

### CC-003 · Un esquema de datos único y migrable

Depende de: CC-001. **Riesgo alto.**

**Criterios**

- Las tablas coinciden con la guía 03.
- Las migraciones corren desde cero y sobre la versión anterior.
- Una prueba falla si una tabla con empresa no tiene RLS.

**PR 1. Base, RLS y prueba de aislamiento**

- **Tablas**
  - `organizations`: Incluida en el esquema de la guía 03.
  - `user_settings`: Incluida en el esquema de la guía 03.
  - `push_subscriptions`: Incluida en el esquema de la guía 03.
  - `webhook_events`: Incluida en el esquema de la guía 03.
  - `team_members`: Incluida en el esquema de la guía 03.
  - `folio_counters`: Incluida en el esquema de la guía 03.
  - `files`: Incluida en el esquema de la guía 03.
  - `file_links`: Incluida en el esquema de la guía 03.
  - `audit_log`: Incluida en el esquema de la guía 03.
  - `notifications`: Incluida en el esquema de la guía 03.
  - `subscriptions`: Incluida en el esquema de la guía 03.
- **Reglas y pruebas**
  - 07 · Amenaza datos de otra empresa: RLS y prueba de aislamiento.
  - 11 · Referencia de otra empresa rechazada: Prueba de llaves con empresa.
  - 0001 · PostgreSQL 16: Esquema.

**PR 2. Tablas comerciales y de obra**

- **Tablas**
  - `clients`: Incluida en el esquema de la guía 03.
  - `concepts`: Incluida en el esquema de la guía 03.
  - `quote_templates`: Incluida en el esquema de la guía 03.
  - `quote_template_items`: Incluida en el esquema de la guía 03.
  - `quotes`: Incluida en el esquema de la guía 03.
  - `quote_items`: Incluida en el esquema de la guía 03.
  - `quote_share_links`: Incluida en el esquema de la guía 03.
  - `projects`: Incluida en el esquema de la guía 03.
  - `project_members`: Incluida en el esquema de la guía 03.
  - `budget_categories`: Incluida en el esquema de la guía 03.
  - `budget_items`: Incluida en el esquema de la guía 03.
  - `daily_logs`: Incluida en el esquema de la guía 03.
  - `daily_log_entries`: Incluida en el esquema de la guía 03.
  - `daily_log_notes`: Incluida en el esquema de la guía 03.
  - `estimates`: Incluida en el esquema de la guía 03.
  - `estimate_items`: Incluida en el esquema de la guía 03.
  - `estimate_signatures`: Incluida en el esquema de la guía 03.

**PR 3. Tablas de finanzas y personal**

- **Tablas**
  - `transactions`: Incluida en el esquema de la guía 03.
  - `cost_entries`: Incluida en el esquema de la guía 03.
  - `receivables`: Incluida en el esquema de la guía 03.
  - `receivable_payments`: Incluida en el esquema de la guía 03.
  - `employees`: Incluida en el esquema de la guía 03.
  - `employee_projects`: Incluida en el esquema de la guía 03.
  - `payroll_periods`: Incluida en el esquema de la guía 03.
  - `payroll_items`: Incluida en el esquema de la guía 03.
  - `attendance`: Incluida en el esquema de la guía 03.
  - `salary_advances`: Incluida en el esquema de la guía 03.
  - `salary_advance_deductions`: Incluida en el esquema de la guía 03.

**PR 4. Tablas de suministro, equipo y sincronización**

- **Tablas**
  - `materials`: Incluida en el esquema de la guía 03.
  - `suppliers`: Incluida en el esquema de la guía 03.
  - `products`: Incluida en el esquema de la guía 03.
  - `product_prices`: Incluida en el esquema de la guía 03.
  - `inventory_locations`: Incluida en el esquema de la guía 03.
  - `purchase_orders`: Incluida en el esquema de la guía 03.
  - `purchase_order_items`: Incluida en el esquema de la guía 03.
  - `receptions`: Incluida en el esquema de la guía 03.
  - `reception_items`: Incluida en el esquema de la guía 03.
  - `payables`: Incluida en el esquema de la guía 03.
  - `payable_payments`: Incluida en el esquema de la guía 03.
  - `stock_movements`: Incluida en el esquema de la guía 03.
  - `material_minimums`: Incluida en el esquema de la guía 03.
  - `assets`: Incluida en el esquema de la guía 03.
  - `asset_events`: Incluida en el esquema de la guía 03.
  - `asset_rentals`: Incluida en el esquema de la guía 03.
  - `equipment`: Incluida en el esquema de la guía 03.
  - `equipment_events`: Incluida en el esquema de la guía 03.
  - `cost_simulations`: Incluida en el esquema de la guía 03.
  - `cost_simulation_items`: Incluida en el esquema de la guía 03.
  - `sync_operations`: Incluida en el esquema de la guía 03.
  - `change_log`: El bloque de reglas comunes (RLS y disparadores) debe aplicarse desde PR1.

### CC-004 · Utilerías de dinero, fechas y folios

Depende de: CC-003. **Riesgo alto.**

**Criterios**

- $531,250 produce IVA de $85,000.
- Dos altas simultáneas no repiten folio.
- Dos empresas pueden tener el mismo folio.

**PR 1. Dinero, IVA y redondeo**

- **Reglas y pruebas**
  - 04 · Redondeo por renglón en centavos: Dinero y redondeo.
  - 11 · Todos los casos de dinero

**PR 2. Fechas de obra y folios simultáneos**

- **Reglas y pruebas**
  - 11 · 20 folios simultáneos: No repite folio.

### CC-005 · Enterarme de los errores

Depende de: CC-002.

**Criterios**

- Un error llega al monitor con usuario, empresa y versión, sin datos personales ni montos.
- Existen las cinco alertas de la guía 12 y se mide una disponibilidad mensual de 99.5 %.

**PR 1. Registro estructurado y monitor de errores sin datos personales**

- **Reglas y pruebas**
  - 07 · Registros sin datos personales
  - 12 · Campos del registro: Request_id, versión, ruta y duración.

**PR 2. Alertas y disponibilidad**

- **Reglas y pruebas**
  - 01 · Disponibilidad 99.5 %
  - 12 · Alerta errores 500: Umbral 1 % en 5 min.
  - 12 · Alerta p95 mayor a 1 s: Umbral.
  - 12 · Alerta tareas en segundo plano: Falla definitiva o espera mayor a 10 min.

## Sprint 1

### CC-101 · Registrarme, entrar y recuperar mi contraseña

Depende de: CC-002, CC-003. **Riesgo alto.**

**Criterios**

- Funciona con correo y Google.
- La recuperación usa código.
- Las pantallas están en español.
- No se crea la cuenta sin aceptar los términos y el aviso de privacidad, ya publicados.
- La sesión dura 7 días en el teléfono.

**PR 1. Registro y acceso en español**

- **Pantallas**
  - [Entrar](maquetado/png/app/Acceso.png) `app/Acceso`: Correo y Google
  - [Crear cuenta](maquetado/png/app/Registro.png) `app/Registro`: Aceptar términos y aviso de privacidad al registrarse
  - [Verificar correo](maquetado/png/app/VerificarCodigo.png) `app/VerificarCodigo`: Verificación de correo, parte del registro
  - [Código reenviado](maquetado/png/app/CodigoReenviado.png) `app/CodigoReenviado`: Reenvío de código
  - [Entrar](maquetado/png/web/WebAcceso.png) `web/WebAcceso`: Versión de escritorio del acceso
  - [Crear cuenta](maquetado/png/web/WebRegistro.png) `web/WebRegistro`
- **Funciones del módulo**
  - 01 · Registro con correo y contraseña
  - 01 · Inicio de sesión con correo
  - 01 · Inicio de sesión con Google
  - 01 · Verificación de correo al registrarse
  - 01 · Aceptación de términos y privacidad
  - 01 · Política de contraseña (8, mayúscula, número)
  - 01 · Mensajes de error de acceso: Pantallas en español y estados compartidos
- **Reglas y pruebas**
  - 07 · Aviso de privacidad antes del piloto: páginas públicas `/terminos` y `/privacidad`, sin maquetado

**PR 2. Recuperación con código y sesión persistente**

- **Pantallas**
  - [Recuperar acceso](maquetado/png/app/RecuperarCorreo.png) `app/RecuperarCorreo`: Recuperación con código
  - [Nueva contraseña](maquetado/png/app/NuevaContrasena.png) `app/NuevaContrasena`: Recuperación con código
  - [Código reenviado](maquetado/png/app/CodigoReenviado.png) `app/CodigoReenviado`: Reenvío de código
  - [Recuperar acceso](maquetado/png/web/WebRecuperar.png) `web/WebRecuperar`: Versión de escritorio del acceso
  - [Nueva contraseña](maquetado/png/web/WebNuevaContrasena.png) `web/WebNuevaContrasena`: Versión de escritorio del acceso
- **Funciones del módulo**
  - 01 · Recuperación de contraseña con código
  - 01 · Sesión persistente de 7 días y varios dispositivos
- **Reglas y pruebas**
  - 07 · Sesión de 7 días: Fijar 7 días.

### CC-102 · Crear mi empresa o elegir entre varias

Depende de: CC-101. **Riesgo alto.**

**Criterios**

- Quien crea la empresa es Admin.
- Cambiar de empresa limpia los datos anteriores de la pantalla.
- La empresa nueva inicia su prueba de 30 días con los límites de su plan; el cobro llega con CC-1004.

**PR 1. Crear empresa y su primer Admin**

- **Pantallas**
  - [Crear empresa](maquetado/png/app/CrearEmpresa.png) `app/CrearEmpresa`: Alta de empresa; logo y RFC se apoyan en CC-106
- **Rutas**
  - `POST /api/organizations`: Crear empresa con primer Admin.
- **Funciones del módulo**
  - 01 · Crear empresa con logo, tipo y régimen

**PR 2. Cambiar de empresa sin mezclar datos**

- **Pantallas**
  - [Elegir empresa](maquetado/png/app/ElegirEmpresa.png) `app/ElegirEmpresa`
  - [Elegir empresa](maquetado/png/web/WebEmpresas.png) `web/WebEmpresas`
- **Funciones del módulo**
  - 01 · Selección de empresa

### CC-103 · Que cada rol vea solo lo que le toca

Depende de: CC-102. **Riesgo alto.**

**Criterios**

- La API aplica la matriz unificada.
- Sin empresa activa responde error.
- Pruebas automáticas cubren los 4 roles y el cruce entre empresas.
- Un registro de otra obra o empresa responde 404.
- El residente no recibe costo, precio, utilidad ni sueldo en ninguna respuesta.
- Cada cambio y su registro de actividad se guardan juntos o no se guardan.
- Cualquier persona puede consultar qué permite cada rol.

**PR 1. Contexto, acciones y alcance**

- **Rutas**
  - `GET /api/me`: Respuesta con perfil, empresa, rol, obras y límites.
- **Funciones del módulo**
  - 01 · Roles y matriz de permisos: Rige la guía 07
  - 01 · Protección de rutas y empresa activa
  - 04 · Permisos de clientes por rol: Manda la matriz de la guía 07
  - 06 · Permisos de cotizaciones por rol: Gerente edita solo las propias
  - 10 · Permisos de equipos por rol: Manda guía 07
  - 00 · Permisos por rol
- **Reglas y pruebas**
  - 07 · Amenaza id de otra obra: Respuesta 404.

**PR 2. Matriz de roles y prueba que recorre todas las rutas**

- **Pantallas**
  - [Permisos por rol](maquetado/png/app/AjustesPermisos.png) `app/AjustesPermisos`: La pantalla de consulta de permisos por rol
- **Funciones del módulo**
  - 01 · Roles y matriz de permisos: Rige la guía 07
  - 15 · Solo Admin edita empresa, usuarios y plan
  - 15 · Gerente consulta equipo, empresa y plan: Matriz guía 07
  - 04 · Permisos de clientes por rol: Manda la matriz de la guía 07
  - 06 · Permisos de cotizaciones por rol: Gerente edita solo las propias
  - 10 · Permisos de equipos por rol: Manda guía 07
  - 05 · Permisos financieros por rol: Rige la matriz de la guía 07
  - 07 · Permisos de personal por rol: Rige la matriz de la guía 07
  - 00 · Permisos por rol
- **Reglas y pruebas**
  - 07 · Gerente edita solo sus cotizaciones: Cubrir alcance own en cotizaciones.
  - 07 · Lista pruebas de cruce en verde: Pruebas automáticas.
  - 11 · Permisos por ruta con 4 roles y sin sesión: Recorre rutas.
  - 11 · Registro ajeno responde 404: Prueba.
  - 11 · Residente sin costo ni sueldo: Prueba de respuestas.
  - 11 · Datos de prueba A y B: Semillas.
  - 0001 · Cada transición tiene ruta
  - 0001 · Gerente cotiza, pasa lista y bitácora: Matriz.

**PR 3. Registro inmutable de cambios en la misma transacción**

- **Reglas y pruebas**
  - 0002 · Registro de cambios antes de los datos comerciales

### CC-104 · Invitar personas con un rol

Depende de: CC-103. **Riesgo alto.**

**Criterios**

- La invitación se puede reenviar y cancelar.
- Si el correo ya tiene cuenta, se une sin duplicarse.
- Cambiar el rol aplica en la siguiente petición.
- Una invitación inválida, vencida o cancelada se rechaza, y aceptarla dos veces no agrega a la persona dos veces.

**PR 1. Invitar, reenviar y cancelar**

- **Pantallas**
  - [Equipo](maquetado/png/app/AjustesEquipo.png) `app/AjustesEquipo`: Personas e invitaciones
  - [Invitar persona](maquetado/png/app/InvitarPersona.png) `app/InvitarPersona`: Selección de obras asignadas al invitar
  - [Equipo y permisos](maquetado/png/web/WebEquipoTrabajo.png) `web/WebEquipoTrabajo`: Editar miembros y tabla de permisos por rol
  - [Invitar persona](maquetado/png/web/WebInvitar.png) `web/WebInvitar`: Selección de obras asignadas al invitar
  - [Reenviar invitación](maquetado/png/web/WebInvitacion.png) `web/WebInvitacion`
- **Rutas**
  - `GET, POST /api/settings/team`: Listar e invitar.
  - `POST, DELETE /api/settings/team/invitations/:id`: Reenviar y cancelar.
- **Funciones del módulo**
  - 01 · Invitación por correo y aceptación
  - 01 · Lista de usuarios con búsqueda y estado
  - 15 · Lista de equipo con último acceso
  - 15 · Reenviar y cancelar invitación

**PR 2. Aceptar la invitación sin duplicar cuenta**

- **Rutas**
  - `POST /api/invitations/:token/accept`: Aceptar la invitación con la sesión del correo invitado.
- **Funciones del módulo**
  - 01 · Invitación por correo y aceptación

**PR 3. Cambiar el rol de un miembro**

- **Pantallas**
  - [Persona del equipo](maquetado/png/app/UsuarioDetalle.png) `app/UsuarioDetalle`: Cambiar rol y obras de un miembro y ver último acceso
  - [Editar persona](maquetado/png/web/WebUsuarioEditar.png) `web/WebUsuarioEditar`: Cambiar rol y obras de un miembro
- **Rutas**
  - `PATCH /api/settings/team/members/:id`
- **Funciones del módulo**
  - 15 · Editar rol y obras de un miembro

### CC-105 · Revocar un acceso

Depende de: CC-104. **Riesgo alto.**

**Criterios**

- La siguiente petición del usuario se rechaza.
- Se transfieren sus proyectos.
- No se puede revocar al último Admin.
- Reactivar un correo revocado no duplica la membresía.
- Al quitar acceso se elige quién recibe sus obras.

**PR 1. Revocar, transferir obras y proteger al último Admin**

- **Pantallas**
  - [Quitar acceso](maquetado/png/app/RevocarAcceso.png) `app/RevocarAcceso`: Aviso de registros sin subir; no hay dato que lo alimente en las guías
  - [Quitar acceso](maquetado/png/web/WebQuitarAcceso.png) `web/WebQuitarAcceso`
- **Rutas**
  - `POST /api/settings/team/members/:id/revoke`: Revocar con transferencia.
- **Funciones del módulo**
  - 01 · Revocar acceso en la siguiente petición
  - 01 · Transferir obras al revocar
  - 15 · Reactivar a un miembro revocado
  - 00 · Quitar acceso a quien ya no trabaja
- **Reglas y pruebas**
  - 07 · Amenaza exempleado con sesión: Siguiente petición rechazada.
  - 11 · Revocar rechaza la siguiente petición

### CC-106 · Configurar logo, RFC y formato de documentos

Depende de: CC-103, CC-108.

**Criterios**

- El RFC se valida.
- Hay vista previa del encabezado, color y pie.
- Solo Admin edita.
- Se editan régimen, dirección fiscal, IVA, vigencia y brecha de avance.

**PR 1. Datos de la empresa y validación de RFC**

- **Pantallas**
  - [Ajustes](maquetado/png/app/Ajustes.png) `app/Ajustes`: Índice de ajustes
  - [Empresa](maquetado/png/app/AjustesEmpresa.png) `app/AjustesEmpresa`
  - [Empresa](maquetado/png/web/WebAjustes.png) `web/WebAjustes`: Régimen, dirección fiscal, IVA y validez
- **Rutas**
  - `GET, PATCH /api/settings/organization`: Límites de aprobación, IVA, vigencia y brecha de avance.
- **Funciones del módulo**
  - 15 · Secciones de ajustes
  - 15 · Datos de empresa: nombre, logo y RFC
  - 15 · Dirección y régimen fiscal

**PR 2. Logo y vista previa de documentos**

- **Pantallas**
  - [Empresa](maquetado/png/app/AjustesEmpresa.png) `app/AjustesEmpresa`
  - [Tu logo](maquetado/png/app/LogoSubir.png) `app/LogoSubir`: Logo; validar SVG
  - [Empresa](maquetado/png/web/WebAjustes.png) `web/WebAjustes`: Régimen, dirección fiscal, IVA y validez
  - [Tu logo](maquetado/png/web/WebLogo.png) `web/WebLogo`
- **Funciones del módulo**
  - 15 · Datos de empresa: nombre, logo y RFC
  - 15 · Encabezado, pie y color de documentos

### CC-107 · Mantener mi perfil, mi firma y la seguridad de mi cuenta

Depende de: CC-103. **Riesgo alto.**

**Criterios**

- Nombre, teléfono y foto persisten en otra sesión.
- La firma guardada se puede reemplazar y borrar.
- Cambiar la contraseña cierra las demás sesiones.
- Una sesión cerrada a distancia se rechaza en su siguiente petición.
- La verificación en dos pasos es opcional.

**PR 1. Perfil, foto y firma guardada**

- **Pantallas**
  - [Mi perfil](maquetado/png/app/AjustesPerfil.png) `app/AjustesPerfil`
  - [Tu firma](maquetado/png/app/FirmaNueva.png) `app/FirmaNueva`
  - [Mi perfil](maquetado/png/web/WebPerfil.png) `web/WebPerfil`
  - [Tu firma](maquetado/png/web/WebFirmaNueva.png) `web/WebFirmaNueva`
- **Rutas**
  - `PATCH /api/settings/profile`
- **Funciones del módulo**
  - 15 · Editar nombre y teléfono del perfil
  - 15 · Firma digital guardada

**PR 2. Contraseña, verificación en dos pasos y sesiones**

- **Pantallas**
  - [Seguridad](maquetado/png/app/AjustesSeguridad.png) `app/AjustesSeguridad`
  - [Cerrar esa sesión](maquetado/png/app/SesionCerrar.png) `app/SesionCerrar`
  - [Cerrar esa sesión](maquetado/png/web/WebSesionCerrar.png) `web/WebSesionCerrar`
- **Funciones del módulo**
  - 01 · Cambio de contraseña con sesión iniciada
  - 01 · Verificación en dos pasos (MFA): Opcional según guía 07
  - 01 · Sesiones y dispositivos (ver y cerrar)
- **Reglas y pruebas**
  - 07 · Sesiones MFA opcional: MFA.
  - 07 · Cambiar contraseña cierra sesiones: Cierre de sesiones.

**PR 3. Quitar los dos pasos a quien los perdió**

- **Rutas**
  - `DELETE /api/settings/team/members/:id/two-steps`: Otro Admin, con su contraseña.

**PR 4. Solicitud a soporte para quitar los dos pasos**

- **Tabla y función:** `auth_two_step_removals`. Comando de soporte con 72 horas de espera, dos correos y cancelación al entrar con el segundo paso.

**PR 5. Actividad cuando soporte quita los dos pasos**

- **Función:** al aplicarse la solicitud, una entrada en la actividad de cada empresa donde la persona trabaja.

### CC-108 · Archivos privados y tareas en segundo plano confiables

Depende de: CC-003. **Riesgo alto.**

**Criterios**

- Un archivo se abre solo con un enlace de 5 minutos y permiso sobre su registro.
- Se rechaza un archivo cuyo tipo real, tamaño o hash no coincide.
- La tarea se guarda en la misma transacción que su dato, se reintenta 5 veces y repetirla no duplica efectos.

**PR 1. Almacén privado y verificación de archivos**

- **Rutas**
  - `POST /api/files/:id/complete`: Verificar tipo real, tamaño y hash.
  - `GET /api/files/:id`: URL temporal según permiso sobre el registro ligado.
- **Tareas y avisos**
  - 02 · Miniaturas: Generar miniaturas (thumbnail_key).
- **Reglas y pruebas**
  - 07 · Amenaza archivo malicioso: Verificar tipo real y tamaño.
  - 07 · Amenaza foto privada accesible: URL de 5 minutos.

**PR 2. Cola de tareas con reintentos**

- **Tareas y avisos**
  - 02 · Cola de tareas transaccional con 5 reintentos: Elegir la cola y guardar la tarea en la misma transacción.

## Sprint 2

### CC-201 · Una navegación usable con una mano

Depende de: CC-103.

**Criterios**

- Hay barra inferior, botón central y menú según rol.
- Los estados de carga, vacío y error son componentes compartidos.
- La app se instala en Android y iPhone.
- Desde 1,024 px la navegación pasa a una barra lateral.
- El estado sin permiso explica el motivo y ofrece volver al inicio.
- El menú de cuenta lleva a perfil, empresas, seguridad, ayuda y cierre de sesión.

**PR 1. Navegación por rol**

- **Pantallas**
  - [Menú de módulos](maquetado/png/app/Menu.png) `app/Menu`: Menú según rol
  - [Menú del residente](maquetado/png/app/MenuResidente.png) `app/MenuResidente`: Menú según rol, con Obras y Proveedores (decisión 0002)
  - [Registrar](maquetado/png/app/AccionesRapidas.png) `app/AccionesRapidas`: Botón central
  - [Mi cuenta](maquetado/png/app/CuentaMenu.png) `app/CuentaMenu`: Menú de cuenta: perfil, cambiar empresa, seguridad, ayuda, cerrar sesión
  - [Mi cuenta](maquetado/png/web/WebCuenta.png) `web/WebCuenta`: Menú de cuenta en escritorio
- **Funciones del módulo**
  - 02 · Acciones rápidas (botón central)
  - 02 · Menú de módulos
- **Reglas y pruebas**
  - Barra lateral desde 1024 px: Escritorio.

**PR 2. Estados compartidos de carga, vacío y error**

- **Pantallas**
  - [Estado vacío](maquetado/png/app/EstadoVacio.png) `app/EstadoVacio`: Estado compartido
  - [Estado de error](maquetado/png/app/EstadoError.png) `app/EstadoError`: Estado compartido
  - [Cargando](maquetado/png/app/EstadoCargando.png) `app/EstadoCargando`: Estado compartido
  - [Estado vacío](maquetado/png/web/WebVacio.png) `web/WebVacio`: Estado compartido
  - [Estado de error](maquetado/png/web/WebError.png) `web/WebError`: Estado compartido
  - [Cargando](maquetado/png/web/WebCargando.png) `web/WebCargando`: Estado compartido
  - [Sin permiso](maquetado/png/app/EstadoSinPermiso.png) `app/EstadoSinPermiso`: Estado "Sin permiso" (guía 09)
  - [Sin permiso](maquetado/png/web/WebSinPermiso.png) `web/WebSinPermiso`: Estado "Sin permiso" (guía 09)
- **Funciones del módulo**
  - 02 · Estados de carga, vacío y error
- **Reglas y pruebas**
  - 09 · Estado Carga: Componente compartido.
  - 09 · Estado Vacío: Componente compartido.
  - 09 · Estado Error: Componente compartido.
  - 09 · Estado Sin permiso: Componente.

**PR 3. App instalable**

- **Pantallas**
  - [Pantalla de carga](maquetado/png/app/Splash.png) `app/Splash`: Pantalla de arranque de la app instalada
  - [Instala ContruControl](maquetado/png/app/InstalarApp.png) `app/InstalarApp`: App instalable
- **Reglas y pruebas**
  - 01 · Navegadores Chrome Android y Safari iOS: Declarar las dos últimas versiones.
  - Logotipo y activos de marca: Icono de app e isotipo pendientes.

### CC-202 · Registrar, editar y archivar clientes

Depende de: CC-201.

**Criterios**

- Con proyectos activos no se archiva y se explica por qué.
- El historial conserva el nombre.

**PR 1. Registrar y editar clientes**

- **Pantallas**
  - [Clientes](maquetado/png/app/Clientes.png) `app/Clientes`: Obras y saldo por cliente en la lista
  - [Nuevo cliente](maquetado/png/app/ClienteNuevo.png) `app/ClienteNuevo`: Alta de cliente
  - [Nuevo cliente](maquetado/png/web/WebClienteNuevo.png) `web/WebClienteNuevo`: Alta de cliente en escritorio
- **Rutas**
  - `CRUD /api/clients`: CRUD y búsqueda de clientes.
- **Funciones del módulo**
  - 04 · Alta y edición de cliente: PR1
  - 04 · Dirección, RFC y notas del cliente con validaciones

**PR 2. Archivar y conservar historial**

- **Rutas**
  - `CRUD /api/clients`: CRUD y búsqueda de clientes.
- **Funciones del módulo**
  - 04 · Con proyectos activos no se archiva

### CC-203 · Encontrar un cliente y contactarlo

Depende de: CC-202.

**Criterios**

- Busca por nombre, contacto, teléfono y correo.
- Llama, abre WhatsApp o correo en un toque.

**PR 1. Buscar y contactar en un toque**

- **Pantallas**
  - [Llamar](maquetado/png/app/ClienteLlamar.png) `app/ClienteLlamar`: Llamada en un toque con confirmación
  - [Mensaje al cliente](maquetado/png/app/ClienteMensaje.png) `app/ClienteMensaje`: Mensaje precargado y editable para WhatsApp
  - [Mensaje al cliente](maquetado/png/web/WebClienteMensaje.png) `web/WebClienteMensaje`: Mensaje precargado y editable
- **Funciones del módulo**
  - 04 · Búsqueda por nombre, contacto, teléfono y correo
  - 04 · Llamar, WhatsApp y correo en un toque

**PR 2. Filtros y orden de clientes**

- **Pantallas**
  - [Filtrar clientes](maquetado/png/app/ClientesFiltros.png) `app/ClientesFiltros`: Filtros por saldo y obras y orden

### CC-204 · Mi catálogo de conceptos con costos

Depende de: CC-201.

**Criterios**

- Se edita nombre, unidad, costo y categoría.
- Se importa desde Excel con reporte de errores por fila.
- Cambiar un costo no altera cotizaciones existentes.

**PR 1. Catálogo de conceptos con costos**

- **Pantallas**
  - [Catálogo](maquetado/png/app/Catalogo.png) `app/Catalogo`: Catálogo de conceptos
  - [Catálogo de conceptos](maquetado/png/web/WebCatalogo.png) `web/WebCatalogo`: Catálogo en escritorio
  - [Nuevo concepto](maquetado/png/web/WebConceptoNuevo.png) `web/WebConceptoNuevo`: Alta de concepto
- **Rutas**
  - `CRUD /api/concepts`: Catálogo.
- **Funciones del módulo**
  - 06 · Catálogo de conceptos predefinidos: Cada empresa inicia con el catálogo cargado

**PR 2. Importar Excel con errores por fila**

- **Pantallas**
  - [Importar catálogo](maquetado/png/web/WebImportar.png) `web/WebImportar`: CSV, límite de 5 MB y plantilla de ejemplo
  - [Revisar antes de importar](maquetado/png/web/WebImportarRevisar.png) `web/WebImportarRevisar`: Errores por fila antes de importar
- **Rutas**
  - `POST /api/concepts/import`: Importación; agregar modo de validación dry_run.

### CC-205 · Plantillas por tipo de obra

Depende de: CC-204.

**Criterios**

- Incluye las 4 plantillas del documento.
- Cada concepto puede depender de m² o niveles.
- El dueño valida los precios iniciales.
- El dueño crea y edita plantillas, y cotiza desde una ya elegida.

**PR 1. Plantillas y cantidades por m² y niveles**

- **Pantallas**
  - [Detalle de plantilla](maquetado/png/app/PlantillaDetalle.png) `app/PlantillaDetalle`: Cotizar con esta plantilla (preseleccionada en el wizard)
  - [Detalle de plantilla](maquetado/png/web/WebPlantillaDetalle.png) `web/WebPlantillaDetalle`: Cotizar con esta plantilla
- **Rutas**
  - `CRUD /api/quote-templates`: Plantillas.

**PR 2. Cuatro plantillas iniciales**

- **Funciones del módulo**
  - 06 · Cuatro plantillas de obra

**PR 3. Crear y editar plantillas propias**

- **Pantallas**
  - [Plantillas](maquetado/png/app/CatalogoPlantillas.png) `app/CatalogoPlantillas`: Crear plantilla
  - [Plantillas](maquetado/png/web/WebPlantillas.png) `web/WebPlantillas`: Crear plantilla
- **Reglas y pruebas**
  - 0002 · Plantillas propias

## Sprint 3

### CC-301 · Capturar cliente y datos básicos

Depende de: CC-202, CC-205.

**Criterios**

- Se crea un cliente sin salir del wizard.
- Desde el cliente, llega preseleccionado.
- El indicador marca el paso correcto.

**PR 1. Wizard con cliente y datos de obra**

- **Pantallas**
  - [Cotizar 1. Cliente](maquetado/png/app/Cotizador.png) `app/Cotizador`: Cliente reciente, búsqueda y alta dentro del flujo
  - [Cotizar 2. Obra](maquetado/png/app/CotizadorPaso2.png) `app/CotizadorPaso2`: Datos de obra: tipo, m² y niveles
- **Funciones del módulo**
  - 04 · Nueva cotización desde el cliente preseleccionado
  - 06 · Wizard móvil de pasos: Indicador de paso
  - 06 · Nombre de obra y selección o alta de cliente

### CC-302 · Partir de una plantilla y ajustar

Depende de: CC-301.

**Criterios**

- Al cambiar m² se recalcula al instante.
- Una cantidad editada a mano no se sobrescribe.
- Se agregan conceptos del catálogo o manuales.
- Un concepto nuevo se puede guardar en el catálogo.
- Se puede cotizar sin plantilla.

**PR 1. Aplicar plantilla y recalcular**

- **Pantallas**
  - [Cotizar 3. Conceptos](maquetado/png/app/CotizadorPaso3.png) `app/CotizadorPaso3`: Plantilla, cantidades y conceptos
- **Funciones del módulo**
  - 06 · Plantilla inicial y recálculo por m² y niveles
  - 00 · Cotizar rápido desde el celular

**PR 2. Editar cantidades y agregar conceptos**

- **Pantallas**
  - [Cotizar 3. Conceptos](maquetado/png/app/CotizadorPaso3.png) `app/CotizadorPaso3`: Plantilla, cantidades y conceptos
  - [Agregar concepto](maquetado/png/app/AgregarConcepto.png) `app/AgregarConcepto`: Opción Guardar en mi catálogo
  - [Agregar concepto](maquetado/png/web/WebCotizadorConcepto.png) `web/WebCotizadorConcepto`: Guardar en mi catálogo
- **Funciones del módulo**
  - 06 · Plantilla personalizada desde cero: Permitir empezar sin plantilla
  - 06 · Editar cantidades y quitar conceptos
  - 06 · Agregar concepto del catálogo con búsqueda o manual
  - 00 · Cotizar rápido desde el celular

### CC-303 · Definir mi utilidad y ver el total

Depende de: CC-004, CC-302. **Riesgo alto.**

**Criterios**

- Con $425,000 y 25 % sobre costo: utilidad $106,250, IVA $85,000, total $616,250.
- Muestra también el margen sobre venta, 20 %.
- El servidor recalcula.
- Forma de pago, anticipo, vigencia y notas se guardan y aparecen en el PDF y el enlace.

**PR 1. Fórmulas de utilidad, IVA y total**

- **Funciones del módulo**
  - 06 · Utilidad sobre costo, margen y total con IVA
- **Reglas y pruebas**
  - 04 · Caso Cotización
  - 04 · Caso Margen equivalente: 20 % sobre venta.

**PR 2. Guardado y API que recalcula**

- **Rutas**
  - `CRUD /api/quotes`: Guardado y recálculo.

**PR 3. Pantalla de utilidad y margen**

- **Pantallas**
  - [Cotizar 4. Utilidad](maquetado/png/app/CotizadorPaso4.png) `app/CotizadorPaso4`: Forma de pago (con anticipo) y vigencia
  - [Nueva cotización](maquetado/png/web/WebCotizador.png) `web/WebCotizador`: Notas para el cliente, ubicación, vigencia, forma de pago y Ver como cliente en borrador
- **Funciones del módulo**
  - 06 · Vigencia y condiciones de pago
  - 06 · Utilidad sobre costo, margen y total con IVA
  - 06 · Notas para el cliente: Capturar y mostrar en PDF y vista pública

### CC-304 · Guardar borradores y duplicar

Depende de: CC-303.

**Criterios**

- El borrador sobrevive al cierre de la app y a la falta de red.
- La lista filtra por estado.
- Duplicar permite elegir cliente y toma los precios actuales del catálogo.
- Un conflicto entre dos teléfonos conserva ambas copias.

**PR 1. Base local por usuario y empresa, y borrador que no se pierde**

- **Funciones del módulo**
  - 06 · Guardar borrador
- **Reglas y pruebas**
  - 06 · Alcance Borrador de cotización y pedido: Conservar copia en conflicto (también CC-1103).

**PR 2. Lista, filtros y duplicado**

- **Pantallas**
  - [Cotizaciones](maquetado/png/app/Cotizaciones.png) `app/Cotizaciones`: Importe que espera respuesta y folio/estado por renglón
  - [Duplicar cotización](maquetado/png/app/CotizacionDuplicar.png) `app/CotizacionDuplicar`: Elección de cliente y precios actuales del catálogo
  - [Cotizaciones](maquetado/png/web/WebCotizaciones.png) `web/WebCotizaciones`: Totales en espera, aceptado del mes y en borrador
  - [Duplicar cotización](maquetado/png/web/WebCotizacionDuplicar.png) `web/WebCotizacionDuplicar`: Cliente destino y precios actuales
- **Rutas**
  - `POST /api/quotes/:id/duplicate`: Duplicar.
- **Funciones del módulo**
  - 06 · Lista de cotizaciones y filtro por estado

### CC-305 · Saber quién hizo qué

Depende de: CC-103. **Riesgo alto.**

**Criterios**

- Crear, editar, enviar y cancelar quedan registrados con autor y fecha.
- El registro no se puede modificar.
- La actividad se filtra por usuario y obra, y muestra solo registros que la persona puede consultar.

**PR 1. Consulta de actividad con filtros**

- **Rutas**
  - `GET /api/audit`: Consulta de actividad; agregar filtros y visibilidad por rol.
- **Funciones del módulo**
  - 01 · Historial de accesos
  - 15 · Auditoría por usuario y actividad: Filtro por usuario y obra
  - 00 · Historial de actividad por usuario
- **Reglas y pruebas**
  - 07 · Actividad solo de registros consultables: Filtrar por permiso.
  - 0001 · Pantalla actividad y auditoría: Diseñar pantalla.

## Sprint 4

### CC-401 · Un PDF profesional

Depende de: CC-106, CC-303, CC-108. **Riesgo alto.**

**Criterios**

- Lleva logo, RFC, conceptos, IVA y condiciones.
- No muestra costo ni utilidad.
- La suma de renglones coincide con el subtotal.
- El PDF se genera en segundo plano.

**PR 1. PDF con datos de empresa y conceptos**

- **Pantallas**
  - [Cotización en PDF](maquetado/png/app/CotizacionPDF.png) `app/CotizacionPDF`
- **Rutas**
  - `GET /api/quotes/:id/pdf`: PDF.
- **Tareas y avisos**
  - 02 · Generación de PDF en segundo plano: Ejecutar el PDF fuera de la petición.
- **Funciones del módulo**
  - 06 · Descargar PDF desde la app: PDF profesional
  - 06 · PDF con logo, RFC, conceptos y condiciones
- **Reglas y pruebas**
  - 11 · Renglones del PDF suman subtotal

**PR 2. Prueba de que nunca muestra costo ni utilidad**

- **Funciones del módulo**
  - 06 · PDF con logo, RFC, conceptos y condiciones

### CC-402 · Ver la cotización sin cuenta

Depende de: CC-303. **Riesgo alto.**

**Criterios**

- El enlace usa token aleatorio, vence y se puede revocar.
- La respuesta de la API no incluye costos.
- Los buscadores no lo indexan.
- La vista pública permite descargar el PDF y contactar a la empresa.
- Las rutas públicas limitan intentos.

**PR 1. Compartir: folio, token y revocación**

- **Rutas**
  - `POST /api/quotes/:id/share`: Folio, token y enlace.
  - `POST /api/quotes/:id/revoke-link`: Revocar enlace.
- **Funciones del módulo**
  - 06 · Copiar enlace público y revocarlo: Copiar enlace; revocar ya está
- **Reglas y pruebas**
  - 07 · Amenaza enlace reenviado: Token, vencimiento y revocación.
  - 07 · Límite de intentos: Rutas públicas, invitaciones y archivos.

**PR 2. Vista pública con lista cerrada de campos**

- **Pantallas**
  - [Lo que recibe el cliente](maquetado/png/web/CotizacionCliente.png) `web/CotizacionCliente`: Descargar PDF sin sesión; aceptar/rechazar va en CC-404 PR1
- **Rutas**
  - `GET /api/public/quotes/:token`: Vista pública.
- **Funciones del módulo**
  - 06 · Vista pública sin cuenta con total y condiciones
  - 06 · Descargar PDF desde la vista pública: La guía 05 no tiene ruta pública de PDF
  - 06 · Contactar a la empresa desde la vista pública: Teléfono de contacto
- **Reglas y pruebas**
  - 07 · Amenaza costo filtrado al cliente: Lista cerrada de campos.
  - 11 · Respuesta pública exacta: Lista cerrada.

### CC-403 · Enviarla por WhatsApp o correo

Depende de: CC-401, CC-402. **Riesgo alto.**

**Criterios**

- El menú de compartir adjunta el PDF donde el teléfono lo permite; si no, envía el enlace.
- “Enviada” se marca al confirmar el usuario.
- Editar un borrador compartido revoca su enlace.

**PR 1. Compartir desde el teléfono**

- **Pantallas**
  - [Cotizar 5. Enviada](maquetado/png/app/CotizadorPaso5.png) `app/CotizadorPaso5`: Compartir y confirmar envío
- **Funciones del módulo**
  - 06 · Enviar por WhatsApp o correo: Menú de compartir
  - 06 · Mensaje de WhatsApp con número y enlace precargados: El menú de compartir no precarga número

**PR 2. Confirmar envío y congelar**

- **Pantallas**
  - [Cotizar 5. Enviada](maquetado/png/app/CotizadorPaso5.png) `app/CotizadorPaso5`: Compartir y confirmar envío
- **Rutas**
  - `POST /api/quotes/:id/send`: Confirmar envío.
- **Estados**
  - Cotización → sent: Confirmar y congelar.
- **Funciones del módulo**
  - 06 · Enviar por WhatsApp o correo: Menú de compartir
- **Reglas y pruebas**
  - 0001 · Enviar en dos pasos: Confirmar envío.
  - 0001 · Borrador compartido y respuesta antes de confirmar: Registrar enviada si el cliente responde antes.

### CC-404 · Convertir una aceptada en proyecto

Depende de: CC-403. **Riesgo alto.**

**Criterios**

- El cliente acepta o rechaza desde el enlace, o se marca a mano.
- Crea proyecto y presupuesto una sola vez.
- La cotización queda congelada.
- Convertir pide la ubicación de la obra.
- El rechazo manual guarda motivo y nota.
- Un anticipo de $531,250 al 50 % produce una cuenta de $308,125.

**PR 1. Aceptar o rechazar**

- **Pantallas**
  - [Marcar como rechazada](maquetado/png/app/CotizacionRechazada.png) `app/CotizacionRechazada`: Motivo y nota del rechazo manual
- **Rutas**
  - `POST /api/quotes/:id/decide`: Marcar a mano.
  - `POST /api/public/quotes/:token/decide`: Decisión del cliente.
- **Estados**
  - Cotización → accepted: Cliente o a mano.
  - Cotización → rejected: Cliente o a mano.
- **Funciones del módulo**
  - 06 · Aceptar o rechazar

**PR 2. Convertir una sola vez en obra, partidas y anticipo**

- **Pantallas**
  - [Crear la obra](maquetado/png/app/ConvertirObra.png) `app/ConvertirObra`
- **Rutas**
  - `POST /api/quotes/:id/convert`: Convertir una sola vez.
- **Funciones del módulo**
  - 06 · Crear proyecto y presupuesto desde la aceptada: Una sola vez
- **Reglas y pruebas**
  - 04 · Caso Anticipo: $308,125.
  - 11 · Dos conversiones una obra: Una sola vez.
  - 11 · E2E registro a proyecto: Recorrido.
  - 0001 · Anticipo creado con la obra, puede haber varios: Alta manual de anticipo adicional.

### CC-405 · Medir el tiempo de cotización

Depende de: CC-403.

**Criterios**

- Registra duración y toques por paso, sin datos del cliente.
- La duración se registra como evento técnico, sin datos personales.

**PR 1. Duración y toques por paso**

- **Funciones del módulo**
  - 06 · Meta de 2 minutos, 15 toques y uso a una mano: Se mide duración y toques
- **Reglas y pruebas**
  - 11 · Campo R1 cinco cotizan en 2 minutos: Prueba con 5 personas.

### CC-406 · Dar seguimiento a mis cotizaciones enviadas

Depende de: CC-404. **Riesgo alto.**

**Criterios**

- Cancelar pide motivo y revoca el enlace, también en un borrador sin folio.
- Una nueva versión crea un borrador y deja intacta la enviada.
- Recordar abre WhatsApp con un mensaje editable y no cambia el estado.
- Una tarea diaria vence las cotizaciones según la zona de la empresa; una vencida solo se acepta a mano.

**PR 1. Cancelar y crear nueva versión**

- **Pantallas**
  - [COT-2026-0025](maquetado/png/app/CotizacionOpciones.png) `app/CotizacionOpciones`: Cancelar, crear nueva versión y accesos del menú
- **Rutas**
  - `POST /api/quotes/:id/cancel`
- **Estados**
  - Cotización → cancelled: Cancelar con motivo y revocar enlace.
- **Funciones del módulo**
  - 06 · Cancelar cotización con motivo
- **Reglas y pruebas**
  - 0001 · Cancelar borrador sin folio: Cancelar.

**PR 2. Recordar y mostrar si el cliente la vio**

- **Pantallas**
  - [Detalle de cotización](maquetado/png/app/CotizacionDetalle.png) `app/CotizacionDetalle`: Seguimiento: visto por el cliente, envío y motivo de la vista
  - [Recordar cotización](maquetado/png/app/CotizacionRecordar.png) `app/CotizacionRecordar`
  - [Detalle de cotización](maquetado/png/web/WebCotizacionDetalle.png) `web/WebCotizacionDetalle`: Seguimiento y comparación costo/precio por renglón
  - [Recordar cotización](maquetado/png/web/WebCotizacionRecordar.png) `web/WebCotizacionRecordar`
- **Funciones del módulo**
  - 06 · Recordatorio de cotización por WhatsApp

**PR 3. Vencimiento diario**

- **Estados**
  - Cotización → expired: Cambiar el estado; vencida solo se acepta a mano.
- **Tareas y avisos**
  - 08 · Vencimiento diario de cotizaciones: La tarea diaria según zona de la empresa.
- **Funciones del módulo**
  - 06 · Vencimiento de cotización: Estado Vencida y aceptación solo a mano

### CC-407 · Una bienvenida y ayuda dentro de la app

Depende de: CC-201.

**Criterios**

- La bienvenida aparece solo la primera vez y se puede saltar.
- La ayuda explica cómo cotizar, trabajar sin conexión, los roles y los límites, y abre sin red.

**PR 1. Bienvenida, ayuda y preguntas frecuentes**

- **Pantallas**
  - [Bienvenida 1](maquetado/png/app/Bienvenida1.png) `app/Bienvenida1`
  - [Bienvenida 2](maquetado/png/app/Bienvenida2.png) `app/Bienvenida2`
  - [Bienvenida 3](maquetado/png/app/Bienvenida3.png) `app/Bienvenida3`
  - [Ayuda](maquetado/png/app/Ayuda.png) `app/Ayuda`

## Sprint 5

### CC-501 · Seguir trabajando sin señal

Depende de: CC-103. **Riesgo alto.**

**Criterios**

- La app abre en modo avión.
- Reenviar una operación 5 veces crea un solo registro.
- Cerrar la app no pierde la cola.
- Un acceso revocado no sincroniza.
- Una captura se guarda en menos de 300 ms y funciona 7 días sin red.
- La base local no guarda sueldos ni costos prohibidos, y revocar el acceso la borra.
- Una versión antigua recibe 426 sin perder su cola.
- Un rechazo no detiene operaciones independientes.
- Otra persona en el mismo teléfono no ve ni envía la cola anterior.

**PR 1. Almacén local y cola**

- **Funciones del módulo**
  - 00 · Funcionar sin internet
- **Reglas y pruebas**
  - 01 · Guardar captura en menos de 300 ms: Meta medible.
  - 01 · 7 días de captura sin red: Prueba de 7 días.
  - 06 · Alcance Acciones solo en línea: Explicar que requieren conexión.
  - 06 · Base local por usuario y empresa: Base cc_usuario_empresa.
  - 06 · Sesión vencida y cambio de usuario: Otra persona no ve ni envía la cola.
  - 06 · Almacenamiento persistente y 80 %: Persist() y aviso de espacio.
  - 07 · Amenaza teléfono perdido: Datos mínimos y sin contraseñas.
  - 10 · Folio pendiente sin red: Mostrar Folio pendiente.

**PR 2. Envío idempotente**

- **Rutas**
  - `POST /api/sync/push`: Envío.
- **Reglas y pruebas**
  - 06 · Envío por lotes de 50 y estados de resultado: Applied, conflict, rejected, blocked, retry.
  - 06 · Idempotencia por sync_operations: Un solo registro.
  - 06 · Verificar operador y acceso: Revocado no sincroniza.
  - 06 · Mismo caso de uso que la ruta
  - 06 · Tipos de operación
  - 06 · Disparadores, espera y Web Locks: Disparadores y reintentos 5-15-60-300 s.
  - 06 · schema_version actual y anterior, 426: Versionado.
  - 06 · Prueba 5 envíos un registro
  - 06 · Prueba corte antes de responder: Prueba.
  - 06 · Prueba cierre a mitad del envío: No pierde la cola.
  - 06 · Prueba rechazo no detiene independientes: Prueba.
  - 06 · Prueba reloj adelantado: Instantes del servidor.
  - 12 · Alerta rechazos de sincronización: Más de 5 % por hora.

**PR 3. Descarga de cambios y revocación**

- **Rutas**
  - `GET /api/sync/pull`: Descarga.
- **Tareas y avisos**
  - 06 · Depuración de change_log a 90 días: La tarea y el 410 CURSOR_EXPIRED.
- **Funciones del módulo**
  - 01 · Borrar datos del teléfono al revocar
- **Reglas y pruebas**
  - 06 · Descarga de 60 días sin datos sensibles: Alcance y campos prohibidos.
  - 06 · Cursor xid seq: No omitir transacciones tardías.
  - 06 · Alta y baja de obras en el pull: Borrar obra retirada y bajar la nueva.
  - 06 · Revocación borra datos locales
  - 06 · Prueba revocación con 10 en cola: No sincroniza.
  - 06 · Prueba transacción lenta: Prueba.

**PR 4. Apertura en modo avión**

- **Funciones del módulo**
  - 00 · Funcionar sin internet
- **Reglas y pruebas**
  - 06 · Prueba actualizar app con pendientes: Prueba.
  - 12 · Service worker no borra la cola

### CC-502 · Saber qué falta por subir

Depende de: CC-501.

**Criterios**

- Muestra pendientes, última sincronización y rechazos con su motivo.
- Advierte antes de cerrar sesión con pendientes.
- Una captura rechazada se corrige y reenvía, o se descarta con confirmación.

**PR 1. Pendientes, rechazos y aviso al cerrar sesión**

- **Pantallas**
  - [Pendientes de subir](maquetado/png/app/Pendientes.png) `app/Pendientes`: Pendientes, rechazos y conflicto
  - [Subiendo registros](maquetado/png/app/Sincronizando.png) `app/Sincronizando`: Progreso de subida por registro
  - [Todo subido](maquetado/png/app/Sincronizado.png) `app/Sincronizado`: Confirmación del flujo de subida
  - [Cerrar sesión](maquetado/png/app/CerrarSesion.png) `app/CerrarSesion`: Aviso al cerrar sesión con pendientes
  - [Corregir gasto](maquetado/png/app/GastoCorregir.png) `app/GastoCorregir`: Corregir y reenviar una captura rechazada
  - [Descartar gasto](maquetado/png/app/GastoDescartar.png) `app/GastoDescartar`: Descartar una captura rechazada con confirmación
- **Reglas y pruebas**
  - 06 · Cerrar sesión con pendientes: Advertencia.
  - 09 · Estado Sin conexión: Banda discreta.
  - 09 · Estado Pendiente: Icono por registro.
  - 09 · Estado Rechazado: Botón Corregir.
  - Estados de datos y conectividad: Sincronizando, sincronizado y conflicto.

### CC-503 · Crear y consultar proyectos

Depende de: CC-404.

**Criterios**

- Acepta obras ya iniciadas.
- El valor de contrato se guarda sin IVA.
- Gerente y residente ven solo sus proyectos asignados.
- Cambiar estado exige motivo.
- Crear una obra con anticipo genera una sola cuenta por cobrar.
- Solo se permiten las transiciones de la guía 08; una obra terminada la reabre un Admin.
- Una obra suspendida, terminada o cancelada rechaza listas, pedidos y estimaciones, salvo capturas sin red anteriores.
- La lista se busca, filtra y ordena.

**PR 1. Crear y consultar obras según rol**

- **Pantallas**
  - [Obras](maquetado/png/app/Obras.png) `app/Obras`: Lista por rol; la marca Desfasada viene de CC-904
  - [Filtrar obras](maquetado/png/app/FiltrosObras.png) `app/FiltrosObras`: Filtrar por estado y cliente y ordenar
  - [Nueva obra](maquetado/png/app/ObraNueva.png) `app/ObraNueva`: Asignar gerente y crear el anticipo al dar de alta
  - [Resumen de obra](maquetado/png/app/ObraApp.png) `app/ObraApp`: Indicadores con CC-605
  - [Detalle de obra](maquetado/png/web/Obra.png) `web/Obra`: Detalle de obra; tabla de partidas con CC-1204
  - [Obras](maquetado/png/web/WebObras.png) `web/WebObras`: Lista en escritorio
  - [Nueva obra](maquetado/png/web/WebObraNueva.png) `web/WebObraNueva`: Asignar gerente y residente
- **Rutas**
  - `CRUD /api/projects`: Obras según rol.
- **Funciones del módulo**
  - 04 · Nuevo proyecto desde el cliente: Cliente preseleccionado al crear obra
  - 03 · Lista de obras con avance, utilidad y estado: Indicadores de CC-605
  - 03 · Filtros y orden de obras
  - 03 · Búsqueda de obras
  - 03 · Alta de obra con cliente, contrato, ubicación, inicio y días: Fecha pasada permitida
  - 03 · Crear cliente desde el alta de obra
  - 03 · Condiciones de pago y descripción de la obra
  - 03 · Anticipo de 0 a 100 % al crear la obra: Crear la cuenta por cobrar en el alta directa
  - 03 · Editar datos de la obra: El título solo dice crear y consultar
  - 03 · Contrato sin IVA y residente sin costos ni utilidad: También CC-504
  - 03 · Acciones rápidas desde la obra: Gasto, bitácora y reporte

**PR 2. Cambiar estado con motivo**

- **Pantallas**
  - [Cambiar estado](maquetado/png/app/ObraEstado.png) `app/ObraEstado`: Cambio con motivo; los bloqueos van en el módulo
  - [Suspender obra](maquetado/png/app/ObraSuspender.png) `app/ObraSuspender`: Contradice la guía 08 sobre gastos
  - [Terminar obra](maquetado/png/app/ObraTerminar.png) `app/ObraTerminar`: La lista de pendientes antes de terminar
  - [Cancelar obra](maquetado/png/app/ObraCancelar.png) `app/ObraCancelar`: Cambio de estado con motivo
  - [Cambiar estado](maquetado/png/web/WebObraEstado.png) `web/WebObraEstado`: Contradice la guía 08 sobre gastos
- **Rutas**
  - `POST /api/projects/:id/status`: Estado con motivo.
- **Estados**
  - Proyecto → active: Que solo Admin reactive una obra terminada.
  - Proyecto → suspended: Con motivo.
  - Proyecto → completed: Con motivo.
  - Proyecto → cancelled: Declarar que es definitivo.
- **Funciones del módulo**
  - 03 · Cambio de estado con motivo
  - 03 · Bloqueos en obra suspendida, terminada o cancelada: Impedir lista, pedidos y estimaciones
  - 03 · Transiciones válidas y reapertura solo por Admin
  - 03 · Cierre de obra con pendientes
- **Reglas y pruebas**
  - 08 · Regla obra no activa bloquea lista, pedidos y estimaciones: Bloqueo y aceptar capturas previas sin red.

**PR 3. Asignar gerente y residente a la obra**

- **Rutas**
  - `GET, PUT /api/projects/:id/members`: Asignar personas a la obra.
- **Funciones del módulo**
  - 03 · Asignar gerente y residente a la obra
- **Reglas y pruebas**
  - 07 · Quien crea la obra queda asignado

### CC-504 · Administrar el presupuesto por partidas

Depende de: CC-503. **Riesgo alto.**

**Criterios**

- Se agrega, edita e importa desde Excel.
- Modificar una obra activa deja registro.
- El residente no ve costos ni utilidad.

**PR 1. Partidas y conceptos**

- **Pantallas**
  - [Editar presupuesto](maquetado/png/web/WebObraPresupuesto.png) `web/WebObraPresupuesto`: Edición de partidas con registro
- **Rutas**
  - `CRUD /api/projects/:id/budget-categories`: Partidas y ajustes.
  - `CRUD /api/projects/:id/budget-items`: Conceptos por partida.
- **Funciones del módulo**
  - 03 · Partidas y conceptos con unidad, cantidad y precio
- **Reglas y pruebas**
  - 07 · Residente sin costo, precio ni utilidad: Incluir precio y contrato.
  - 0001 · Partida como tabla: Partidas.

**PR 2. Importar Excel**

- **Rutas**
  - `POST /api/projects/:id/budget-items/import`: Importar Excel.
- **Funciones del módulo**
  - 03 · Importar presupuesto desde Excel

**PR 3. Ajustes con registro**

- **Pantallas**
  - [Ajustar presupuesto](maquetado/png/app/PartidaEditar.png) `app/PartidaEditar`: Ajuste con registro
  - [Editar presupuesto](maquetado/png/web/WebObraPresupuesto.png) `web/WebObraPresupuesto`: Edición de partidas con registro
- **Rutas**
  - `CRUD /api/projects/:id/budget-categories`: Partidas y ajustes.

## Sprint 6

### CC-601 · Registrar un gasto en obra

Depende de: CC-501, CC-503. **Riesgo alto.**

**Criterios**

- Funciona sin red.
- Pide monto total, si hay factura, categoría, proyecto y método.
- El residente ve solo los suyos.
- Guarda subtotal, IVA y total si hay factura.
- Avisa antes de guardar si requerirá autorización.
- Rechaza fechas futuras y la partida es opcional.

**PR 1. Reglas de gasto y separación de IVA**

- **Pantallas**
  - [Registrar gasto](maquetado/png/web/WebGastoNuevo.png) `web/WebGastoNuevo`: Elegir partida, fecha y adjuntar PDF o XML; Admin queda aprobado (CC-603)
- **Rutas**
  - `CRUD /api/transactions`: Gastos; ingresos en CC-604.
- **Funciones del módulo**
  - 05 · Registrar gasto: Captura de gasto
  - 05 · Validaciones de fecha, descripción y monto: Fecha no futura, descripción de 3 caracteres, monto mayor a cero
  - 05 · Categorías de gasto e ingreso: Categoría obligatoria
  - 05 · Métodos de pago
  - 05 · Separar subtotal, IVA y total: Regla vigente
  - 05 · Residente ve solo sus gastos: Regla vigente
- **Reglas y pruebas**
  - 04 · Caso Gasto con factura: Separación de IVA.
  - 04 · Caso Gasto sin factura: IVA cero.
  - 0001 · Gasto con total y factura
  - 0001 · Supuesto IVA acreditable: Confirmar con contador antes del Sprint 6.

**PR 2. Captura sin red**

- **Pantallas**
  - [Mis gastos](maquetado/png/app/GastosResidente.png) `app/GastosResidente`: El residente ve solo los suyos
  - [Registrar gasto](maquetado/png/app/Gasto.png) `app/Gasto`: Avisar antes de guardar que requiere autorización y recordar obra, método y fecha (guía 09)
- **Funciones del módulo**
  - 05 · Registrar gasto: Captura de gasto
- **Reglas y pruebas**
  - 06 · Alcance Gasto sin red: Captura sin red.

### CC-602 · Adjuntar fotos sin gastar mis datos

Depende de: CC-601, CC-108. **Riesgo alto.**

**Criterios**

- Se comprimen en el teléfono.
- La subida se reanuda.
- El registro se sincroniza aunque la foto siga pendiente.
- Los archivos son privados.
- Las fotos miden hasta 1600 px y 1 MB, sin datos EXIF; PDF y XML admiten hasta 10 MB.
- El comprobante se sube también desde computadora, se ve, se descarga y se comparte.

**PR 1. Comprimir y guardar fotos en el teléfono**

- **Pantallas**
  - [Cámara](maquetado/png/app/CamaraFoto.png) `app/CamaraFoto`: Captura de foto
  - [Revisar foto](maquetado/png/app/FotoRevisar.png) `app/FotoRevisar`: Revisar, describir y comprimir foto
- **Funciones del módulo**
  - 05 · Foto de comprobante (cámara o galería): Comprimir y subir
  - 00 · Gastos con foto de comprobante
- **Reglas y pruebas**
  - 01 · Fotos 1 MB y 1600 px: Límites numéricos.
  - 06 · Alcance Fotos diferidas: Subida posterior.
  - 06 · Fotos sin EXIF y borrado tras confirmar: Quitar EXIF y confirmar antes de borrar.

**PR 2. Subida privada con reintento**

- **Pantallas**
  - [Comprobante](maquetado/png/app/Comprobante.png) `app/Comprobante`: Ver, descargar y compartir el comprobante con subtotal e IVA
  - [Subir archivo](maquetado/png/web/WebSubirArchivo.png) `web/WebSubirArchivo`: Subir desde computadora foto, PDF o XML con límite de tamaño
- **Rutas**
  - `POST /api/files`: URL de subida privada.
- **Funciones del módulo**
  - 05 · Foto de comprobante (cámara o galería): Comprimir y subir
  - 05 · Ver y descargar comprobante: Visor, descarga y compartir
  - 00 · Gastos con foto de comprobante
- **Reglas y pruebas**
  - 06 · Alcance Fotos diferidas: Subida posterior.
  - 06 · Fotos sin EXIF y borrado tras confirmar: Quitar EXIF y confirmar antes de borrar.
  - 06 · Registro antes que foto: Foto pendiente no bloquea.

### CC-603 · Aprobar o rechazar gastos

Depende de: CC-601. **Riesgo alto.**

**Criterios**

- Aplica los límites de aprobación, incluido el acumulado del día.
- Con los valores iniciales: $2,000 pasa directo, $2,001 va al gerente y $20,001 al Admin.
- Rechazar pide motivo.
- Nadie aprueba su propio gasto, salvo el Admin.
- El Admin edita los límites y el siguiente gasto usa los nuevos.
- La autorización muestra presupuesto, ejercido y exceso de la partida.
- Un gasto rechazado se corrige y regresa a pendiente.

**PR 1. Límites y acumulado del día**

- **Pantallas**
  - [Límites de autorización](maquetado/png/app/AjustesLimites.png) `app/AjustesLimites`: Que el Admin edite los límites por empresa
  - [Límites y avisos](maquetado/png/web/WebLimites.png) `web/WebLimites`: Editar límites
- **Estados**
  - Gasto → approved: Límites y aprobación.
  - Gasto → pending: Reenvío de rechazado.
- **Funciones del módulo**
  - 15 · Límites de aprobación por empresa: La edición
  - 05 · Aprobación por límites acumulados: Regla vigente
- **Reglas y pruebas**
  - 04 · Caso Aprobación acumulada: Acumulado del día.
  - 10 · Sin gerente autoriza el Admin

**PR 2. Aprobar, rechazar y pedir corrección**

- **Pantallas**
  - [Autorizar gasto](maquetado/png/app/AutorizarGasto.png) `app/AutorizarGasto`: Mostrar el impacto en la partida, la nota del solicitante y el comprobante
  - [Rechazar gasto](maquetado/png/app/RechazarGasto.png) `app/RechazarGasto`: Rechazar pide motivo
  - [Gasto autorizado](maquetado/png/app/GastoAutorizado.png) `app/GastoAutorizado`: Avisa a quien lo capturó
  - [Pedir corrección](maquetado/png/app/GastoCorreccion.png) `app/GastoCorreccion`
  - [Autorizar gasto](maquetado/png/web/WebAutorizar.png) `web/WebAutorizar`: Mostrar presupuesto, ejercido y exceso de la partida
  - [Rechazar gasto](maquetado/png/web/WebGastoRechazar.png) `web/WebGastoRechazar`
  - [Pedir corrección](maquetado/png/web/WebGastoCorreccion.png) `web/WebGastoCorreccion`
- **Rutas**
  - `POST /api/transactions/:id/decide`: Aprobar o rechazar.
  - `POST /api/transactions/:id/resubmit`: Reenviar un gasto rechazado.
  - `POST /api/transactions/:id/request-correction`: Pedir corrección; detallar copia ligada.
- **Estados**
  - Gasto → approved: Límites y aprobación.
  - Gasto → pending: Reenvío de rechazado.
  - Gasto → rejected: Pide motivo.
- **Tareas y avisos**
  - 08 · Aviso Corrección solicitada: Avisar a quien capturó el gasto.
- **Funciones del módulo**
  - 05 · Editar transacción: Solo pendiente o rechazada
  - 00 · Aprobar gastos y pedidos desde el celular: Pedidos en CC-1104
- **Reglas y pruebas**
  - 07 · Pedir corrección según rol y límite: Admin o gerente dentro de límite.
  - 07 · Nadie aprueba lo propio salvo Admin
  - 0001 · Pedir corrección con copia: PR lo nombra.

### CC-604 · Registrar ingresos y ver movimientos

Depende de: CC-601. **Riesgo alto.**

**Criterios**

- Filtra por fecha, proyecto, tipo y categoría.
- Un movimiento se cancela con motivo, no se elimina.
- Se filtra por estado, categoría, partida, obra e importe.
- Cancelar un gasto restaura los indicadores.

**PR 1. Ingresos y lista con filtros**

- **Pantallas**
  - [Movimientos](maquetado/png/app/Movimientos.png) `app/Movimientos`: Lista con filtros por tipo y estado
  - [Detalle de movimiento](maquetado/png/app/MovimientoDetalle.png) `app/MovimientoDetalle`: Detalle propio de la lista de movimientos
  - [Filtrar movimientos](maquetado/png/app/MovimientosFiltros.png) `app/MovimientosFiltros`: Filtros por partida e importe
  - [Filtrar movimientos](maquetado/png/web/WebFinanzasFiltros.png) `web/WebFinanzasFiltros`: Filtro por estado
  - [Detalle de gasto](maquetado/png/web/WebGastoDetalle.png) `web/WebGastoDetalle`: Detalle con quien registró y autorizó
- **Funciones del módulo**
  - 03 · Gastos e ingresos de la obra con filtros
  - 05 · Movimientos recientes e historial: Lista de movimientos
  - 05 · Registrar ingreso: Ingresos
  - 05 · Detalle de transacción: Parte de la lista

**PR 2. Cancelar con motivo**

- **Pantallas**
  - [Cancelar gasto](maquetado/png/app/CancelarGasto.png) `app/CancelarGasto`: Cancelar con motivo
  - [Cemento, 50 bultos](maquetado/png/app/MovimientoOpciones.png) `app/MovimientoOpciones`: Ver comprobante, pedir corrección (CC-603) y cancelar
  - [Cancelar gasto](maquetado/png/web/WebGastoCancelar.png) `web/WebGastoCancelar`: Cancelar con motivo
- **Rutas**
  - `POST /api/transactions/:id/cancel`: Cancelar con motivo.
- **Estados**
  - Gasto → cancelled: Con motivo; verificar reverso de costo.
- **Reglas y pruebas**
  - 11 · Cancelar gasto restaura indicadores: Prueba.

### CC-605 · Ver cuánto gano en cada obra

Depende de: CC-504, CC-603, CC-604. **Riesgo alto.**

**Criterios**

- Separa flujo, costo ejercido y utilidad estimada.
- Un anticipo no aumenta la utilidad.
- Los gastos sin aprobar aparecen aparte.
- El panel muestra el flujo del periodo elegido y su comparación con el anterior.

**PR 1. Costo ejercido y flujo**

- **Pantallas**
  - [Gastos de obra](maquetado/png/app/ObraGastos.png) `app/ObraGastos`: Costo ejercido por categoría y últimos gastos
  - [Obra: gastos](maquetado/png/web/WebObraGastos.png) `web/WebObraGastos`: Gastos por autorizar aparte
- **Funciones del módulo**
  - 02 · Flujo distinto de utilidad; anticipo no es utilidad
  - 03 · Resumen financiero y gastos por categoría: Flujo y costo ejercido
  - 05 · Flujo y utilidad estimada separados

**PR 2. Utilidad estimada por obra**

- **Rutas**
  - `GET /api/projects/:id/summary`: Resumen de obra filtrado por rol.
- **Funciones del módulo**
  - 02 · Flujo distinto de utilidad; anticipo no es utilidad
  - 02 · Utilidad por obra
  - 03 · Utilidad y gasto contra presupuesto: También CC-1204
  - 05 · Flujo y utilidad estimada separados
  - 00 · Rentabilidad real por obra
- **Reglas y pruebas**
  - 11 · Anticipo no cambia utilidad

**PR 3. Panel de finanzas por periodo**

- **Pantallas**
  - [Finanzas](maquetado/png/app/Finanzas.png) `app/Finanzas`: El panel de finanzas de la empresa: flujo, por cobrar, por pagar y últimos movimientos
  - [Elegir periodo](maquetado/png/app/FinanzasPeriodo.png) `app/FinanzasPeriodo`: Elegir periodo del panel (mes, año, rango)
  - [Finanzas](maquetado/png/web/WebFinanzas.png) `web/WebFinanzas`: El panel de finanzas con flujo, cuentas y movimientos
- **Funciones del módulo**
  - 05 · Panel financiero con KPI del periodo: Ingresos, gastos, flujo, por cobrar y por pagar de la empresa
  - 05 · Filtro de periodo del panel: Este mes, anterior, año o rango
  - 05 · Variación contra periodo anterior

## Sprint 7

### CC-701 · Registrar trabajadores y asignarlos

Depende de: CC-503.

**Criterios**

- Guarda categoría, sueldo diario y hora extra.
- Cambiar el sueldo no altera asistencias pasadas.
- El trabajador no requiere cuenta.
- La baja pide último día y conserva historial y saldo.
- Distingue personal de obra y de oficina, con categorías propias.
- No se capturan CURP, NSS, datos bancarios ni biométricos.

**PR 1. Trabajadores y sueldos**

- **Pantallas**
  - [Personal](maquetado/png/app/Personal.png) `app/Personal`: Lista de trabajadores
  - [Ficha de trabajador](maquetado/png/app/TrabajadorDetalle.png) `app/TrabajadorDetalle`: Ficha; recibos de CC-803
  - [Nuevo trabajador](maquetado/png/app/TrabajadorNuevo.png) `app/TrabajadorNuevo`: Horas de jornada, pago de hora extra opcional y teléfono
  - [Dar de baja](maquetado/png/app/TrabajadorBaja.png) `app/TrabajadorBaja`
  - [Personal](maquetado/png/web/WebPersonal.png) `web/WebPersonal`: Pestañas de activos, inactivos y plantilla
  - [Nuevo trabajador](maquetado/png/web/WebTrabajadorNuevo.png) `web/WebTrabajadorNuevo`: Alta de trabajador
  - [Ficha de trabajador](maquetado/png/web/WebTrabajador.png) `web/WebTrabajador`: Ficha con edición; recibos de CC-803
  - [Dar de baja](maquetado/png/web/WebTrabajadorBaja.png) `web/WebTrabajadorBaja`: Dar de baja con último día y saldo pendiente
- **Rutas**
  - `CRUD /api/employees`: Trabajadores.
- **Funciones del módulo**
  - 01 · Trabajador sin cuenta
  - 07 · Sueldo del día guardado en la asistencia
  - 07 · Lista y ficha de personal de obra
  - 07 · Alta con jornada, comida, hora extra y teléfono
  - 07 · Crear nueva categoría de trabajador: Categoría propia de la empresa
  - 07 · Estados del trabajador y baja: Activo, descanso, no disponible y baja
  - 07 · Personal administrativo
- **Reglas y pruebas**
  - 07 · No capturar CURP, NSS, bancarios ni biométricos: Restricción.

**PR 2. Asignación a obras**

- **Pantallas**
  - [Obra: personal](maquetado/png/web/WebObraPersonal.png) `web/WebObraPersonal`: Asignados y asistencia de hoy (CC-702)
  - [Nuevo trabajador](maquetado/png/app/TrabajadorNuevo.png) `app/TrabajadorNuevo`: Horas de jornada, pago de hora extra opcional y teléfono
  - [Nuevo trabajador](maquetado/png/web/WebTrabajadorNuevo.png) `web/WebTrabajadorNuevo`: Alta de trabajador
- **Funciones del módulo**
  - 03 · Personal asignado a la obra
  - 03 · Días y total pagado por trabajador en la obra
  - 07 · Asignación a varias obras

### CC-702 · Pasar lista rápido

Depende de: CC-501, CC-701. **Riesgo alto.**

**Criterios**

- Funciona sin red.
- “Todos completos” se aplica en un toque.
- La suma del trabajador no supera un día entre todas las obras.
- Dos capturas del mismo día avisan del conflicto.
- Se capturan horas extra y partida opcional sin mostrar importes.
- Un día no pagado se corrige con motivo.

**PR 1. Regla de un día por trabajador**

- **Funciones del módulo**
  - 07 · Completo, medio o falta
  - 07 · Un día máximo entre obras

**PR 2. Lista rápida sin red**

- **Pantallas**
  - [Pase de lista](maquetado/png/app/PaseDeLista.png) `app/PaseDeLista`: Horas extra y partida opcional en la captura
- **Rutas**
  - `GET, PUT /api/attendance`: Lista del día.
- **Funciones del módulo**
  - 07 · Pase de lista diario por obra
  - 07 · Completo, medio o falta
  - 07 · Horas de entrada, salida y extra: Capturar horas extra; entrada y salida opcionales
  - 00 · Pase de lista con horas extra y prenómina automática: Capturar horas extra
- **Reglas y pruebas**
  - 06 · Alcance Pase de lista y conflicto: Conflicto de dos capturas.
  - 07 · Mano de obra y equipo ligados a partida: Elegir partida sin ver importes.
  - 0001 · Partida opcional en asistencia: Partida.
  - 0001 · Supuesto días laborables: Confirmar antes del Sprint 7.

**PR 3. Conflicto entre dos capturas**

- **Pantallas**
  - [Resolver conflicto](maquetado/png/app/ConflictoLista.png) `app/ConflictoLista`: Conflicto entre capturas
- **Reglas y pruebas**
  - 06 · Alcance Pase de lista y conflicto: Conflicto de dos capturas.
  - 06 · Prueba dos teléfonos pase de lista: Conflicto.

**PR 4. Consulta semanal y corrección de asistencia**

- **Pantallas**
  - [Asistencia del trabajador](maquetado/png/app/TrabajadorAsistencia.png) `app/TrabajadorAsistencia`
  - [Asistencia semanal](maquetado/png/web/WebAsistencia.png) `web/WebAsistencia`: La vista semanal por obra con días sin lista
  - [Asistencia, semana anterior](maquetado/png/web/WebAsistenciaAnterior.png) `web/WebAsistenciaAnterior`: Navegar entre semanas
  - [Corregir asistencia](maquetado/png/web/WebAsistenciaCorregir.png) `web/WebAsistenciaCorregir`: Corregir un día con motivo; no si ya está pagado
- **Funciones del módulo**
  - 07 · Resumen de asistencia del trabajador

### CC-703 · Llenar la bitácora del día

Depende de: CC-702. **Riesgo alto.**

**Criterios**

- Funciona sin red.
- Toma los trabajadores del pase de lista.
- Admite actividades, materiales, incidentes, decisiones y hasta 20 fotos.
- Admite los tipos de bitácora e incidente del modelo y el clima extremo.
- Dos personas que capturan la misma bitácora no pierden sus entradas.

**PR 1. Bitácora con actividades e incidentes**

- **Pantallas**
  - [Nueva bitácora](maquetado/png/app/BitacoraNueva.png) `app/BitacoraNueva`: Captura diaria; cierre en CC-704
  - [Agregar actividad](maquetado/png/app/BitacoraActividad.png) `app/BitacoraActividad`: Actividad con resultado
  - [Bitácora guardada](maquetado/png/app/BitacoraLista.png) `app/BitacoraLista`: Confirmación de borrador guardado
- **Rutas**
  - `CRUD /api/daily-logs`: Bitácoras; filtros en CC-705.
- **Funciones del módulo**
  - 13 · Fecha, clima y personal presente: Trabajadores del pase de lista
  - 13 · Actividades, materiales, incidentes y decisiones
  - 13 · Tipo y resolución de incidente
  - 13 · Tipos semanal, hito, incidente y visita
  - 00 · Bitácora con fotos

**PR 2. Fotos y captura sin red**

- **Pantallas**
  - [Agregar foto](maquetado/png/app/Camara.png) `app/Camara`
- **Funciones del módulo**
  - 13 · Fotos, hasta 20
  - 13 · Ubicación GPS y hora de captura de las fotos: Docs/06 la guarda con permiso
  - 00 · Bitácora con fotos
- **Reglas y pruebas**
  - 06 · Alcance Bitácora borrador y fusión: Unir entradas de dos personas y elegir datos generales.

### CC-704 · Que la bitácora sirva como evidencia

Depende de: CC-703. **Riesgo alto.**

**Criterios**

- Al cerrarla queda bloqueada con autor y hora del servidor.
- Las correcciones son notas aclaratorias.
- Nadie puede eliminarla.
- No se cierra sin clima y al menos una actividad o incidente.

**PR 1. Cierre inmutable y notas aclaratorias**

- **Pantallas**
  - [Bitácora cerrada](maquetado/png/app/BitacoraDetalle.png) `app/BitacoraDetalle`
  - [Nota aclaratoria](maquetado/png/app/BitacoraNota.png) `app/BitacoraNota`
  - [Detalle de bitácora](maquetado/png/web/WebBitacoraDetalle.png) `web/WebBitacoraDetalle`: Detalle y notas
  - [Nota aclaratoria](maquetado/png/web/WebBitacoraNota.png) `web/WebBitacoraNota`
- **Rutas**
  - `POST /api/daily-logs/:id/close`: Cerrar.
  - `POST /api/daily-logs/:id/notes`: Nota aclaratoria.
- **Estados**
  - Bitácora → closed: Sin regreso.
- **Funciones del módulo**
  - 13 · Requisitos para cerrar y folio: Exigir clima y una actividad o incidente
  - 13 · Cierre inmutable y notas aclaratorias
- **Reglas y pruebas**
  - 06 · Alcance Cerrar bitácora en cola: Cierre encolado.
  - 07 · Amenaza alteración de evidencia: Inmutabilidad.
  - 08 · Regla bitácora requiere clima y actividad: Requisitos de cierre.

### CC-705 · Consultar y exportar bitácoras

Depende de: CC-704.

**Criterios**

- Filtra por obra y fecha.
- El PDF incluye fotos, notas y folio.

**PR 1. Consulta por obra y fecha**

- **Pantallas**
  - [Bitácoras](maquetado/png/app/Bitacoras.png) `app/Bitacoras`: Consulta por obra
  - [Enero 2026](maquetado/png/app/BitacoraFecha.png) `app/BitacoraFecha`: Filtro por fecha en calendario
  - [Bitácoras](maquetado/png/web/WebBitacoras.png) `web/WebBitacoras`: Consulta por obra y fecha
  - [Obra: bitácora](maquetado/png/web/WebObraBitacora.png) `web/WebObraBitacora`: Bitácoras de la obra
- **Funciones del módulo**
  - 03 · Bitácoras dentro de la obra
  - 13 · Lista de bitácoras por obra

**PR 2. PDF con fotos**

- **Pantallas**
  - [Bitácora en PDF](maquetado/png/app/BitacoraPDF.png) `app/BitacoraPDF`
  - [Bitácora en PDF](maquetado/png/web/WebBitacoraPDF.png) `web/WebBitacoraPDF`
- **Rutas**
  - `GET /api/daily-logs/:id/pdf`: PDF.
- **Funciones del módulo**
  - 13 · PDF y consulta por fecha

### CC-706 · Ver todas las fotos de una obra

Depende de: CC-703.

**Criterios**

- Se filtran por partida y fecha.
- El detalle muestra fecha, autor, lugar y enlace a su bitácora.
- Se pueden subir fotos desde la galería.
- Nadie ve fotos de una obra ajena.

**PR 1. Galería, detalle y subida de fotos**

- **Pantallas**
  - [Fotos de la obra](maquetado/png/app/ObraFotos.png) `app/ObraFotos`
  - [Foto](maquetado/png/app/FotoDetalle.png) `app/FotoDetalle`: Detalle de foto con partida, autor y bitácora
  - [Obra: fotos](maquetado/png/web/WebObraFotos.png) `web/WebObraFotos`: Galería por partida con subida de fotos
  - [Cimbra de losa](maquetado/png/web/WebFoto.png) `web/WebFoto`: Detalle de foto de la galería

## Sprint 8

### CC-801 · Registrar adelantos

Depende de: CC-604, CC-701. **Riesgo alto.**

**Criterios**

- El trabajador tiene saldo.
- El descuento puede ser parcial.
- El adelanto genera su salida de dinero una sola vez.
- Un adelanto mayor al pago deja neto $0 y el saldo pendiente correcto.

**PR 1. Adelantos, saldo y salida de dinero**

- **Pantallas**
  - [Registrar adelanto](maquetado/png/app/Adelanto.png) `app/Adelanto`
  - [Registrar adelanto](maquetado/png/web/WebAdelanto.png) `web/WebAdelanto`: Mostrar lo ganado en el periodo al registrar el adelanto
- **Rutas**
  - `CRUD /api/salary-advances`: Adelantos.
  - `POST /api/salary-advances/:id/cancel`: Cancelar adelanto sin descuentos.
- **Funciones del módulo**
  - 07 · Adelantos con saldo y descuento
  - 00 · Control de adelantos
- **Reglas y pruebas**
  - 04 · Caso Adelanto mayor al pago: Neto $0 y saldo $975.

### CC-802 · Calcular la prenómina

Depende de: CC-702, CC-801. **Riesgo alto.**

**Criterios**

- José: 12 días, 1 medio y 6 horas extra da $5,300.
- Miguel: 10 días y 3 medios a $350 da $4,025.
- Un día no se paga dos veces.
- Se reparte por obra y partida.
- No cierra si faltan listas.
- Se calcula por obra o general.
- Se cancela solo sin firmas ni pagos y libera sus asistencias.
- Dos cierres simultáneos no pagan el mismo día.

**PR 1. Cálculo con José y Miguel**

- **Pantallas**
  - [Prenómina](maquetado/png/app/Prenomina.png) `app/Prenomina`: Cálculo de prenómina
  - [Elegir periodo](maquetado/png/app/PrenominaPeriodo.png) `app/PrenominaPeriodo`: Elegir fechas del periodo
  - [Prenómina](maquetado/png/web/WebPrenomina.png) `web/WebPrenomina`
- **Rutas**
  - `CRUD /api/payroll-periods`: Periodos y cálculo.
- **Funciones del módulo**
  - 07 · Cálculo de prenómina por periodo y obra
  - 07 · Ejemplo de Miguel $4,025
- **Reglas y pruebas**
  - 04 · Caso Prenómina José: $5,300.
  - 04 · Caso Prenómina Miguel: $4,025.
  - 0001 · Prenómina por obra o general: Alcance.
  - 0001 · Supuesto hora extra: Confirmar antes del Sprint 8.

**PR 2. Cierre sin días faltantes ni pagos dobles**

- **Pantallas**
  - [Cerrar periodo](maquetado/png/app/PrenominaCerrar.png) `app/PrenominaCerrar`: No cierra si faltan listas
  - [Periodo cerrado](maquetado/png/app/PrenominaCerrada.png) `app/PrenominaCerrada`: Cancelar sin firmas ni pagos, o ajustar en el siguiente periodo
  - [Cerrar periodo](maquetado/png/web/WebPrenominaCerrar.png) `web/WebPrenominaCerrar`: No cierra si faltan listas
- **Rutas**
  - `POST /api/payroll-periods/:id/close`: Cerrar.
  - `POST /api/payroll-periods/:id/cancel`: Cancelar y liberar asistencias.
- **Estados**
  - Prenómina → closed: Cerrar.
  - Prenómina → cancelled: Cancelar sin firmas ni pagos.
- **Reglas y pruebas**
  - 11 · Dos cierres no pagan el mismo día: Concurrencia.

### CC-803 · Un recibo firmado

Depende de: CC-802. **Riesgo alto.**

**Criterios**

- Muestra asistencias, adelantos y total.
- Firmado ya no se edita.
- Aclara que es un comprobante interno, no un CFDI.
- El recibo firmado se descarga y comparte en PDF.
- El periodo pasa a pagado cuando todos lo están.

**PR 1. Firma y recibo inmutable**

- **Pantallas**
  - [Recibo con firma](maquetado/png/app/ReciboFirma.png) `app/ReciboFirma`: Firma y pago por el neto
- **Rutas**
  - `POST /api/payroll-items/:id/sign`: Firma.
- **Funciones del módulo**
  - 07 · Recibo con detalle de asistencias
  - 07 · Firma digital en el teléfono de quien paga
  - 07 · PDF y compartir el recibo de prenómina: PDF con la firma y opción de compartir

**PR 2. Pago por el neto**

- **Pantallas**
  - [Recibo con firma](maquetado/png/app/ReciboFirma.png) `app/ReciboFirma`: Firma y pago por el neto
- **Rutas**
  - `POST /api/payroll-items/:id/pay`: Pago.
- **Estados**
  - Prenómina → paid: Pasar el periodo a paid cuando todos estén pagados.
- **Funciones del módulo**
  - 07 · Confirmar pago
- **Reglas y pruebas**
  - 11 · E2E asistencia a pago: Recorrido.

### CC-804 · Ver mi negocio en 10 segundos

Depende de: CC-605, CC-702.

**Criterios**

- Muestra flujo, obras, personal y actividad según rol.
- Los totales coinciden con los movimientos.
- Sin red indica la fecha del último dato.
- El inicio muestra los pendientes de cada rol; el del residente no muestra dinero de la obra.

**PR 1. Resumen por rol**

- **Pantallas**
  - [Inicio](maquetado/png/app/Main.png) `app/Main`: Lista "Requiere tu atención" (cobros, autorizaciones, existencias) con acceso al registro
  - [Inicio del residente](maquetado/png/app/InicioResidente.png) `app/InicioResidente`: Inicio del residente: lista, bitácora, entregas y gastos propios del día
  - [Inicio](maquetado/png/web/Escritorio.png) `web/Escritorio`: Diseño de escritorio con barra lateral, por cobrar y autorizaciones pendientes
- **Rutas**
  - `GET /api/dashboard`: Resumen por rol.
- **Funciones del módulo**
  - 02 · Resumen de ingresos, gastos y flujo
  - 02 · Variación contra periodo anterior
  - 02 · Selector de periodo (mes, trimestre, año)
  - 02 · Filtro del resumen por obra
  - 02 · Obras activas resumidas
  - 02 · Widget de personal y nómina pendiente
  - 02 · Widget de equipos
  - 02 · Alertas y pendientes en inicio
  - 02 · Actualizar al jalar la pantalla
  - 02 · Permisos del inicio por rol
  - 00 · Panel de todos los proyectos
  - 00 · Resumen ejecutivo de la empresa
- **Reglas y pruebas**
  - Gráficas y avance

**PR 2. Actividad y dato sin conexión**

- **Pantallas**
  - [Inicio](maquetado/png/app/Main.png) `app/Main`: Lista "Requiere tu atención" (cobros, autorizaciones, existencias) con acceso al registro
  - [Inicio](maquetado/png/web/Escritorio.png) `web/Escritorio`: Diseño de escritorio con barra lateral, por cobrar y autorizaciones pendientes
- **Funciones del módulo**
  - 02 · Actividad reciente e historial
- **Reglas y pruebas**
  - 09 · Estado Dato guardado: Cubre dashboard; extender a listas.

### CC-805 · Probar un día completo en obra

Depende de: CC-502, CC-602, CC-603, CC-704. **Riesgo alto.**

**Criterios**

- Un residente captura gastos, lista y bitácora en modo avión.
- Al reconectar, cero pérdidas y cero duplicados.
- Se prueba en Android y iPhone.

**PR 1. Recorrido automático de un día sin red**

- **Reglas y pruebas**
  - 11 · E2E gasto sin red a indicador: Incluir aprobación e indicador.
  - 11 · Campo R2 jornada en modo avión: Cero pérdidas.
  - 12 · Publicar con prueba Android y iPhone: Solo cubre R2.

**PR 2. Correcciones de la prueba en obra**

- **Reglas y pruebas**
  - 11 · Campo R2 jornada en modo avión: Cero pérdidas.

### CC-806 · Buscar en todo desde un solo lugar

Depende de: CC-304, CC-503. **Riesgo alto.**

**Criterios**

- Busca por texto o folio en clientes, obras, cotizaciones y proveedores.
- Devuelve solo lo que el rol puede ver.
- Sin resultados, lo dice y sugiere qué hacer.

**PR 1. Búsqueda global por rol**

- **Pantallas**
  - [Buscar en todo](maquetado/png/app/Buscar.png) `app/Buscar`
  - [Búsqueda sin resultados](maquetado/png/app/BuscarVacio.png) `app/BuscarVacio`
  - [Buscar en todo](maquetado/png/web/WebBuscar.png) `web/WebBuscar`
- **Rutas**
  - `GET /api/search?q=`

## Sprint 9

### CC-901 · Generar una estimación del avance

Depende de: CC-504, CC-604. **Riesgo alto.**

**Criterios**

- Parte del presupuesto y muestra lo ya estimado.
- No permite superar lo contratado. $37,000 con 30 % de amortización e IVA da $30,044.
- No amortiza más que el anticipo pendiente.
- El residente captura cantidades sin ver importes.
- Dos estimaciones simultáneas no superan lo contratado.
- Admite fotos y notas; el vencimiento se captura.

**PR 1. Cuenta y cobro mínimo del anticipo**

- **Reglas y pruebas**
  - 04 · Caso Tope de anticipo: No excede pendiente.
  - 0001 · Supuesto IVA en anticipo: Confirmar antes del Sprint 9.

**PR 2. Avance y tope por concepto**

- **Pantallas**
  - [Agregar concepto](maquetado/png/app/EstimacionConcepto.png) `app/EstimacionConcepto`: Solo conceptos con avance por cobrar
  - [Agregar concepto](maquetado/png/web/WebEstimacionConcepto.png) `web/WebEstimacionConcepto`
- **Rutas**
  - `CRUD /api/estimates`: Estimaciones.
  - `GET /api/projects/:id/estimable`: Consultar pendiente por concepto y anticipo disponible.
- **Funciones del módulo**
  - 12 · Resumen de contrato cobrado y por cobrar al estimar
  - 12 · Conceptos del presupuesto con avance parcial y tope
  - 12 · Fotos de avance en la estimación
  - 12 · Notas de la estimación
  - 12 · Residente captura cantidades sin ver importes
- **Reglas y pruebas**
  - 04 · Caso Avance en 3 partes: Suma exacta.
  - 07 · Residente edita solo sus estimaciones en borrador: Permiso.
  - 11 · Estimar 100 % iguala contrato: Incluir ajuste por redondeo.
  - 11 · Dos estimaciones no superan presupuesto: Concurrencia.

**PR 3. Amortización, IVA y total**

- **Pantallas**
  - [Nueva estimación](maquetado/png/app/EstimacionNueva.png) `app/EstimacionNueva`: Fotos de avance
  - [Nueva estimación](maquetado/png/web/WebEstimacionNueva.png) `web/WebEstimacionNueva`: Fotos de avance
- **Rutas**
  - `CRUD /api/estimates`: Estimaciones.
- **Funciones del módulo**
  - 12 · Fecha de emisión y de vencimiento: Regla de vencimiento
  - 12 · Amortización de anticipo e IVA
- **Reglas y pruebas**
  - 04 · Caso Estimación: $30,044.
  - 04 · Caso Tope de anticipo: No excede pendiente.

### CC-902 · El PDF y las firmas de ambas partes

Depende de: CC-901. **Riesgo alto.**

**Criterios**

- Se firma en pantalla con nombre y hora.
- Editar tras una firma obliga a firmar de nuevo.
- El PDF firmado no cambia.
- Un Admin puede subir el documento firmado en papel.
- El PDF se comparte por WhatsApp o correo.

**PR 1. PDF de la estimación**

- **Pantallas**
  - [Estimación en PDF](maquetado/png/app/EstimacionPDF.png) `app/EstimacionPDF`: PDF de estimación
  - [Compartir](maquetado/png/app/EstimacionCompartir.png) `app/EstimacionCompartir`: Compartir por WhatsApp o correo y descargar
  - [Estimación en PDF](maquetado/png/web/WebEstimacionPDF.png) `web/WebEstimacionPDF`: PDF de estimación
- **Rutas**
  - `GET /api/estimates/:id/pdf`: PDF.
- **Funciones del módulo**
  - 12 · PDF de la estimación

**PR 2. Firmas ligadas al contenido**

- **Pantallas**
  - [Firmar estimación](maquetado/png/app/FirmarEstimacion.png) `app/FirmarEstimacion`: Subir documento firmado en papel
  - [Firma del cliente](maquetado/png/web/WebFirmaVer.png) `web/WebFirmaVer`: El campo Medio no existe en el modelo
- **Rutas**
  - `POST /api/estimates/:id/signatures`: Firmar.
- **Funciones del módulo**
  - 12 · Firmas en pantalla que se anulan al cambiar
- **Reglas y pruebas**
  - 09 · Accesibilidad alternativa a firma con dedo: Subir documento firmado.

### CC-903 · Seguir el estado de cada estimación

Depende de: CC-902. **Riesgo alto.**

**Criterios**

- Solo permite los cambios de estado válidos.
- Cancelar libera el avance y la amortización.
- Rechazar pide motivo.
- Aprobar exige ambas firmas o el documento firmado, y crea una sola cuenta por cobrar.

**PR 1. Enviar, aprobar, rechazar y reabrir**

- **Pantallas**
  - [Estimaciones](maquetado/png/app/Estimaciones.png) `app/Estimaciones`: Lista por estado
  - [Detalle de estimación](maquetado/png/app/EstimacionDetalle.png) `app/EstimacionDetalle`: Seguimiento; cobro en CC-1001
  - [Estimaciones](maquetado/png/web/WebEstimaciones.png) `web/WebEstimaciones`: Lista por estado
  - [Detalle de estimación](maquetado/png/web/WebEstimacionDetalle.png) `web/WebEstimacionDetalle`: Detalle y seguimiento
  - [Obra: estimaciones](maquetado/png/web/WebObraEstimaciones.png) `web/WebObraEstimaciones`: Estimaciones de la obra
- **Rutas**
  - `POST /api/estimates/:id/send`: Enviar.
  - `POST /api/estimates/:id/decide`: Aprobar o rechazar.
  - `POST /api/estimates/:id/reopen`: Reabrir.
- **Estados**
  - Estimación → draft: Reabrir anula firmas.
  - Estimación → sent: Enviar.
  - Estimación → approved: Aprobar.
  - Estimación → rejected: Con motivo.
- **Funciones del módulo**
  - 12 · Lista de estimaciones con filtro de estado
  - 12 · Búsqueda de estimaciones
  - 12 · Folio consecutivo por empresa y año: Folios de CC-004
  - 12 · Guardar borrador y estados
- **Reglas y pruebas**
  - 08 · Regla aprobar estimación exige firmas o papel: Exigir ambas firmas o documento subido por Admin.

**PR 2. Cancelar y liberar avance**

- **Rutas**
  - `POST /api/estimates/:id/cancel`: Cancelar.
- **Estados**
  - Estimación → cancelled: Libera avance y amortización.
- **Funciones del módulo**
  - 12 · Cancelar estimación

### CC-904 · Comparar avance físico y financiero

Depende de: CC-605, CC-903.

**Criterios**

- El físico sale de conceptos ejecutados; el financiero, de lo cobrado.
- Avisa cuando la diferencia supera el límite configurado.

**PR 1. Avance físico y financiero con aviso**

- **Tareas y avisos**
  - 08 · Aviso Avance desfasado
- **Funciones del módulo**
  - 02 · Avance físico contra financiero
  - 03 · Avance físico y financiero

## Sprint 10

### CC-1001 · Controlar lo que me deben

Depende de: CC-903. **Riesgo alto.**

**Criterios**

- Una estimación aprobada o un anticipo crea la cuenta.
- Admite pagos parciales.
- Cada pago genera un solo ingreso.
- Separa vencidas y próximas.
- Dos cobros simultáneos no superan el saldo.
- El último pago absorbe la diferencia de centavos.
- Cancelar un cobro regresa la estimación a aprobada.
- El recibo indica que no es fiscal.

**PR 1. Cuentas por cobrar**

- **Pantallas**
  - [Cuentas por cobrar](maquetado/png/app/PorCobrar.png) `app/PorCobrar`: Vencidas y próximas; recordatorio aparte
  - [Cuentas por cobrar](maquetado/png/web/WebPorCobrar.png) `web/WebPorCobrar`: Cuentas por cobrar con totales
- **Rutas**
  - `CRUD /api/receivables`: Cuentas por cobrar.
- **Funciones del módulo**
  - 05 · Cuentas por cobrar con vencidas y próximas

**PR 2. Cobros parciales y cancelación**

- **Pantallas**
  - [Registrar cobro](maquetado/png/app/RegistrarCobro.png) `app/RegistrarCobro`: Cobro parcial; foto según CC-602
  - [Registrar cobro](maquetado/png/web/WebCobro.png) `web/WebCobro`: Cobro parcial
- **Rutas**
  - `POST /api/receivables/:id/cancel`: Cancelación.
  - `POST /api/receivables/:id/payments`: Cobro.
  - `POST /api/receivables/:id/payments/:payment_id/cancel`: Cancelar cobro.
- **Estados**
  - Estimación → paid: Que el sistema marque paid y regrese a approved al cancelar cobro.
  - CuentaPorCobrar → partial: Cobros parciales.
  - CuentaPorCobrar → paid: Por suma de pagos.
  - CuentaPorCobrar → open: Recalculo al cancelar cobro.
  - CuentaPorCobrar → cancelled: Solo sin pagos vigentes.
- **Funciones del módulo**
  - 04 · Marcar cuenta como pagada: Se sustituye por cobros parciales (módulo, Vigente)
  - 05 · Registrar cobro con pagos parciales
- **Reglas y pruebas**
  - 04 · Caso Cobro en 3 partes: Suma exacta de subtotal e IVA.
  - 11 · Cobros parciales suman subtotal e IVA: Prueba.
  - 11 · Dos cobros no superan saldo: Concurrencia.
  - 11 · E2E anticipo a cobro total: Recorrido.
  - 0001 · Último pago o avance toma los centavos

**PR 3. Recibo de cobro y recordatorio por WhatsApp**

- **Pantallas**
  - [Cobro registrado](maquetado/png/app/CobroListo.png) `app/CobroListo`: La acción Compartir recibo
  - [Recordar cobro](maquetado/png/app/CobroRecordar.png) `app/CobroRecordar`: Recordatorio por WhatsApp con mensaje prellenado
  - [Recibo de cobro](maquetado/png/app/CobroRecibo.png) `app/CobroRecibo`: El recibo de cobro en PDF, no fiscal
- **Funciones del módulo**
  - 05 · Imprimir recibo de movimiento: Recibo de cobro
  - 05 · Confirmación de cobro exitoso: Confirmación con compartir recibo

### CC-1002 · Avisos antes de que haya un problema

Depende de: CC-702, CC-1001.

**Criterios**

- Avisa por cobros, presupuesto excedido y lista pendiente.
- Se elige tipo y canal.
- No repite un aviso ya atendido.
- La bandeja filtra y marca como leídos, con contador.
- Cubre todos los avisos de la guía 08.

**PR 1. Motor de avisos sin repetición**

- **Tareas y avisos**
  - 02 · Generación de avisos: Motor de avisos.
  - 08 · Aviso Pase de lista pendiente: Cubierto; agregar hora 10:00 y días laborables.
  - 08 · Aviso Cobro por vencer: Menos de 3 días o vencido.
  - 08 · Aviso Cobro próximo: Menos de 7 días.
  - 08 · Aviso Presupuesto excedido: Ejercido más comprometido.
  - 08 · Aviso Autorización pendiente: Avisar a quien puede aprobar gastos y pedidos.
- **Funciones del módulo**
  - 02 · Avisos por tipo y severidad: Rige la guía 08
  - 02 · Aviso de presupuesto excedido
  - 00 · Alertas de desviación de presupuesto
- **Reglas y pruebas**
  - 0001 · Seis tipos de aviso

**PR 2. Preferencias y correo**

- **Pantallas**
  - [Notificaciones](maquetado/png/app/AjustesNotificaciones.png) `app/AjustesNotificaciones`: Tipo y canal
- **Tareas y avisos**
  - 02 · Envío de correos: Canal de correo.
- **Funciones del módulo**
  - 15 · Avisos en teléfono y por correo
  - 15 · Tipos de aviso por persona: Seis tipos de la decisión 0001

**PR 3. Avisos en el teléfono**

- **Pantallas**
  - [Notificaciones](maquetado/png/app/AjustesNotificaciones.png) `app/AjustesNotificaciones`: Tipo y canal
- **Rutas**
  - `POST /api/push-subscriptions, DELETE /api/push-subscriptions/:id`: Avisos en el teléfono.
- **Funciones del módulo**
  - 15 · Avisos en teléfono y por correo

**PR 4. Centro de avisos con leídos**

- **Pantallas**
  - [Avisos](maquetado/png/app/Avisos.png) `app/Avisos`: La pantalla de avisos con filtros y leídos
  - [Avisos](maquetado/png/web/WebAvisos.png) `web/WebAvisos`: Pantalla de avisos con filtros y marcar como leídos
- **Rutas**
  - `GET /api/notifications`: La bandeja de avisos propios.
  - `POST /api/notifications/:id/read`: Marcar como leído.
- **Funciones del módulo**
  - 02 · Contador de avisos sin leer: Campana y leídos

### CC-1003 · Reportes PDF para mí y mis clientes

Depende de: CC-1001.

**Criterios**

- Hay reporte mensual, por proyecto y por cliente.
- La versión para cliente no muestra costos ni utilidad.
- En pantalla muestra flujo por categoría, cobros por origen y resultado por obra.
- Permite elegir si incluye importes y agregar una nota.

**PR 1. Reporte mensual y por obra**

- **Pantallas**
  - [Reporte de obra](maquetado/png/app/ReporteObra.png) `app/ReporteObra`: Nota de avance editable y casillas de importes y costos
  - [Reporte de obra en PDF](maquetado/png/app/ReportePDF.png) `app/ReportePDF`: Reporte por obra
  - [Compartir](maquetado/png/app/ReporteCompartir.png) `app/ReporteCompartir`: Compartir por WhatsApp o correo
  - [Resultado en PDF](maquetado/png/app/ResultadoPDF.png) `app/ResultadoPDF`: Reporte PDF
  - [Reporte en PDF](maquetado/png/web/WebReportePDF.png) `web/WebReportePDF`: Vista previa, imprimir y descargar PDF
- **Rutas**
  - `POST /api/reports`: Reportes PDF.
- **Funciones del módulo**
  - 03 · Reporte PDF de la obra
  - 03 · Compartir reporte por WhatsApp, correo o descarga
  - 05 · Reporte por proyecto
  - 05 · Reporte por cliente
  - 05 · Reporte mensual

**PR 2. Versión para cliente sin costos**

- **Pantallas**
  - [Reporte de obra](maquetado/png/app/ReporteObra.png) `app/ReporteObra`: Nota de avance editable y casillas de importes y costos
- **Rutas**
  - `POST /api/reports`: Reportes PDF.
- **Funciones del módulo**
  - 05 · Reporte por cliente
  - 00 · Reportes PDF profesionales para clientes

**PR 3. Reportes en pantalla por periodo**

- **Pantallas**
  - [Reportes](maquetado/png/app/Reportes.png) `app/Reportes`: Reporte de flujo del periodo, avance de obra y selector de periodo
  - [Flujo de enero](maquetado/png/app/ReporteResultado.png) `app/ReporteResultado`: La vista en pantalla con desglose por categoría y aviso de anticipos
  - [Reportes](maquetado/png/web/WebReportes.png) `web/WebReportes`: La vista con cobros por origen, gasto por categoría y resultado por obra
- **Funciones del módulo**
  - 05 · Estado de resultados por categoría: Desglose por categoría y gráfica; llamarlo flujo, no utilidad neta
  - 05 · Gráficas en reportes: Gráfica de distribución de gastos

### CC-1004 · Contratar y cambiar mi plan

Depende de: CC-104, CC-503. **Riesgo alto.**

**Criterios**

- Ofrece los tres planes y 30 días de prueba.
- Superar un límite impide agregar, pero no bloquea lo existente.
- El cobro usa un proveedor externo; no se guardan tarjetas.
- Un pago fallido da un periodo de gracia.
- Al vencer, los datos quedan en solo lectura.
- El Admin cancela al fin del periodo y consulta sus pagos.
- Un aviso de cobro falso o repetido no cambia la suscripción.

**PR 1. Planes y límites**

- **Pantallas**
  - [Plan](maquetado/png/app/AjustesPlan.png) `app/AjustesPlan`: Planes y prueba
- **Rutas**
  - `GET /api/settings/subscription`: Plan, uso y vencimiento.
- **Estados**
  - Suscripción → trialing: 30 días.
- **Funciones del módulo**
  - 15 · Planes y 30 días de prueba
- **Reglas y pruebas**
  - 10 · Planes, precios y límites: Usuarios y obras activas por plan; prueba sin tarjeta.
  - 0001 · Nombres de planes: Nombrar planes.

**PR 2. Contratación con el proveedor de cobros**

- **Pantallas**
  - [Plan](maquetado/png/app/AjustesPlan.png) `app/AjustesPlan`: Planes y prueba
  - [Contratar plan](maquetado/png/app/PlanPago.png) `app/PlanPago`: Contratación con proveedor de cobros; solo con tarjeta
  - [Plan contratado](maquetado/png/app/PlanListo.png) `app/PlanListo`: Confirmación de contratación
  - [Contratar Constructora](maquetado/png/web/WebPlanPago.png) `web/WebPlanPago`: Contratación; solo con tarjeta
- **Rutas**
  - `POST /api/settings/subscription/checkout`: Contratar o cambiar plan.
  - `POST /api/settings/subscription/refresh`: Consultar al proveedor si se perdió un aviso.
  - `POST /api/webhooks/billing`: Webhook con firma e idempotencia.
- **Tablas**
  - `subscription_consents`: Permiso para el cobro de cada mes.
  - `subscription_payments`: Cobros confirmados del plan.
  - `kept_billing`: Permisos y cobros que se conservan de una empresa borrada.
- **Estados**
  - Suscripción → active: Contratar o pagar.
- **Funciones del módulo**
  - 15 · Planes y 30 días de prueba
- **Reglas y pruebas**
  - 07 · Amenaza webhook falso o repetido: Firma, fecha e id único.

**PR 3. Gracia y solo lectura**

- **Estados**
  - Suscripción → past_due: Gracia.
  - Suscripción → read_only: Solo lectura.
- **Tareas y avisos**
  - 08 · Fin de prueba, gracia y periodo de suscripción: La tarea que aplica los plazos.
- **Reglas y pruebas**
  - 08 · Regla solo lectura acepta capturas previas: Aceptar lo capturado antes.
  - 0001 · Supuesto gracia y precios: Confirmar antes del Sprint 10.

**PR 4. Cancelar el plan e historial de pagos**

- **Pantallas**
  - [Cancelar plan](maquetado/png/app/PlanCancelar.png) `app/PlanCancelar`: Cancelar plan al fin del periodo
  - [Plan y pago](maquetado/png/web/WebPlan.png) `web/WebPlan`: Cobros confirmados, también en el teléfono
  - [Cancelar plan](maquetado/png/web/WebPlanCancelar.png) `web/WebPlanCancelar`: Cancelar plan al fin del periodo
- **Rutas**
  - `POST, DELETE /api/settings/subscription/cancel`: Cancelar al fin del periodo.
  - `GET /api/settings/subscription/payments`: Pagos del plan.
- **Estados**
  - Suscripción → cancelled: Cancelar al fin del periodo.
- **Funciones del módulo**
  - 15 · Cancelar suscripción

**PR 5. Correo antes de cada renovación**

- **Pantallas**
  - Inicio y la de PR 4, para cada Admin: aviso con la nueva fecha y el total mientras el cobro espera porque no salió el correo, hasta 15 días.
- **Tareas y avisos**
  - 08 · Correo antes de cada cobro del plan: A cada Admin, al menos 5 días naturales antes; no se puede apagar.

**PR 6. Cambiar de plan**

- **Pantallas**
  - Las de PR 2 y 4, con el plan ya contratado: cuánto se cobra hoy, desde cuándo y el plan que sigue.
- **Rutas**
  - `GET, POST /api/settings/subscription/change`: Ver cuánto cuesta cambiar y cambiar.

### CC-1005 · Exportar mis listas

Depende de: CC-802, CC-1001. **Riesgo alto.**

**Criterios**

- Clientes, cuentas, reportes y prenómina se exportan a Excel, CSV o PDF, completos o filtrados.
- Respeta los permisos de la lista.
- Una celda que inicia con =, +, - o @ se escribe como texto.

**PR 1. Motor de exportación y listas; el de cuentas por pagar llega con CC-1105**

- **Pantallas**
  - [Exportar](maquetado/png/web/WebExportarClientes.png) `web/WebExportarClientes`
  - [Exportar](maquetado/png/web/WebExportarComparar.png) `web/WebExportarComparar`: Exportar comparación
  - [Exportar](maquetado/png/web/WebExportarCobrar.png) `web/WebExportarCobrar`: Exportar la lista a Excel, PDF o CSV (guía 05, POST /api/exports)
  - [Exportar](maquetado/png/web/WebExportarReporte.png) `web/WebExportarReporte`
  - [Exportar](maquetado/png/web/WebExportarPrenomina.png) `web/WebExportarPrenomina`: Exportar la prenómina a Excel, PDF o CSV
- **Rutas**
  - `POST /api/exports`
- **Funciones del módulo**
  - 07 · Reporte general de prenómina: Exportar la prenómina
- **Reglas y pruebas**
  - 07 · Amenaza fórmulas en Excel exportado

### CC-1006 · Ver todo lo de un cliente en un lugar

Depende de: CC-202, CC-503, CC-1001. **Riesgo alto.**

**Criterios**

- Muestra contratado y cobrado sin IVA, por cobrar hoy, obras, cotizaciones y pagos.
- Los montos coinciden con sus cuentas.
- La lista de clientes muestra obras activas y saldo, y se puede ordenar y filtrar por saldo.

**PR 1. Resumen del cliente y saldos en la lista**

- **Pantallas**
  - [Detalle de cliente](maquetado/png/app/ClienteDetalle.png) `app/ClienteDetalle`
  - [Clientes](maquetado/png/web/WebClientes.png) `web/WebClientes`: Columnas de obras, contratado, por cobrar y totales
  - [Detalle de cliente](maquetado/png/web/WebClienteDetalle.png) `web/WebClienteDetalle`
- **Rutas**
  - `GET /api/clients/:id/summary`: El resumen de obras, facturado y saldo.
- **Funciones del módulo**
  - 04 · Lista de clientes con contacto, obras y saldo: Mostrar obras activas y saldo en la lista
  - 04 · Filtro de clientes con saldo pendiente: Filtro por saldo
  - 04 · Detalle con datos de contacto y resumen financiero: Resumen del cliente (GET /clients/:id/summary)
  - 04 · Obras del cliente con avance: Obras activas y terminadas
  - 04 · Cuentas por cobrar del cliente: Vista por cliente
  - 04 · Historial de pagos del cliente: Pagos por cliente
  - 04 · Historial de cotizaciones del cliente: Listar folio, total y estado en el detalle
  - 04 · Historial conserva el nombre del cliente

## Sprint 11

### CC-1101 · Un directorio de proveedores

Depende de: CC-201.

**Criterios**

- Busca por nombre y categoría.
- Contacta en un toque.
- El residente crea, pero no edita.
- El detalle muestra compras, pedidos y saldo; solo un Admin archiva.

**PR 1. Directorio y contacto de proveedores**

- **Pantallas**
  - [Proveedores](maquetado/png/app/Proveedores.png) `app/Proveedores`: Directorio
  - [Detalle de proveedor](maquetado/png/app/ProveedorDetalle.png) `app/ProveedorDetalle`: Compras, número de pedidos y saldo
  - [Nuevo proveedor](maquetado/png/app/ProveedorNuevo.png) `app/ProveedorNuevo`: Alta de proveedor
  - [Filtrar proveedores](maquetado/png/app/ProveedoresFiltros.png) `app/ProveedoresFiltros`: Filtrar por saldo y material y ordenar
  - [Llamar](maquetado/png/app/ProveedorLlamar.png) `app/ProveedorLlamar`: Contacto en un toque
  - [Mensaje al proveedor](maquetado/png/app/ProveedorMensaje.png) `app/ProveedorMensaje`: Contacto por WhatsApp
  - [Proveedores](maquetado/png/web/WebProveedores.png) `web/WebProveedores`: Columnas de compras y saldo con totales
  - [Nuevo proveedor](maquetado/png/web/WebProveedorNuevo.png) `web/WebProveedorNuevo`: Alta de proveedor
  - [Detalle de proveedor](maquetado/png/web/WebProveedorDetalle.png) `web/WebProveedorDetalle`: Compras, pedidos y saldo con vencimiento
- **Rutas**
  - `CRUD /api/suppliers`: Proveedores.
- **Funciones del módulo**
  - 08 · Directorio con búsqueda por nombre y categoría
  - 08 · Alta y edición de proveedor
  - 08 · Archivar proveedor (solo Admin)
  - 08 · Llamar y WhatsApp
  - 08 · Estadísticas e historial de compras del proveedor

### CC-1102 · Productos con historial de precios

Depende de: CC-1101.

**Criterios**

- Cada cambio guarda fecha y autor.
- Muestra la variación.
- Compara el mismo producto entre proveedores.

**PR 1. Materiales, productos e historial de precios**

- **Pantallas**
  - [Agregar material](maquetado/png/app/MaterialNuevo.png) `app/MaterialNuevo`: Alta de material con existencia inicial
  - [Actualizar precios](maquetado/png/web/WebPreciosActualizar.png) `web/WebPreciosActualizar`
  - [Agregar al inventario](maquetado/png/web/WebMaterialNuevo.png) `web/WebMaterialNuevo`: Alta con existencia inicial y foto
- **Rutas**
  - `CRUD /api/products`: Productos.
  - `POST /api/products/:id/prices`: Precio nuevo.
  - `CRUD /api/materials`: CRUD de materiales.
- **Funciones del módulo**
  - 08 · Catálogo de productos y alta de producto: Pantalla por diseñar
  - 08 · Historial, variación y actualización de precios
- **Reglas y pruebas**
  - 0001 · Pantalla alta de producto: Diseñar pantalla.

**PR 2. Comparación entre proveedores**

- **Pantallas**
  - [Comparar precios](maquetado/png/app/CompararPrecios.png) `app/CompararPrecios`: Comparación entre proveedores
  - [Comparar precios](maquetado/png/web/WebPrecios.png) `web/WebPrecios`: Comparación por proveedor
- **Rutas**
  - `GET /api/materials/:id/prices`: Comparación.
- **Funciones del módulo**
  - 08 · Comparar precios por material maestro

### CC-1103 · Pedir material

Depende de: CC-501, CC-504, CC-1102. **Riesgo alto.**

**Criterios**

- Toma precios del catálogo y los congela en el pedido.
- Se guarda borrador sin red.
- Se comparte por WhatsApp.
- Cada renglón de un pedido para obra lleva una partida.
- El pedido se comparte en PDF por WhatsApp o correo.

**PR 1. Bodegas y obras como lugar de entrega**

- **Rutas**
  - `CRUD /api/inventory/locations`: Alta y edición de bodegas y obras.
- **Funciones del módulo**
  - 11 · Crear bodega: Decisión 0001: pantalla por diseñar
- **Reglas y pruebas**
  - 0001 · Pantalla alta de bodega

**PR 2. Pedido con precios congelados**

- **Pantallas**
  - [Obra: pedidos](maquetado/png/web/WebObraPedidos.png) `web/WebObraPedidos`: Pedidos de la obra
  - [Pedidos](maquetado/png/app/Pedidos.png) `app/Pedidos`: Lista por estado
  - [Nuevo pedido](maquetado/png/app/PedidoNuevo.png) `app/PedidoNuevo`: Elegir partida por renglón 
  - [Detalle de pedido](maquetado/png/app/PedidoDetalle.png) `app/PedidoDetalle`: Detalle y seguimiento
  - [Agregar material](maquetado/png/app/PedidoMaterial.png) `app/PedidoMaterial`: Selector del catálogo
  - [Pedidos](maquetado/png/web/WebPedidos.png) `web/WebPedidos`: Lista por estado
  - [Nuevo pedido](maquetado/png/web/WebPedidoNuevo.png) `web/WebPedidoNuevo`: Elegir partida por renglón 
  - [Detalle de pedido](maquetado/png/web/WebPedidoDetalle.png) `web/WebPedidoDetalle`: Recibido y faltante por renglón (CC-1201)
  - [Agregar material](maquetado/png/web/WebPedidoMaterial.png) `web/WebPedidoMaterial`: Selector del catálogo
- **Rutas**
  - `CRUD /api/purchase-orders`: Pedidos.
- **Funciones del módulo**
  - 08 · Crear pedido desde el proveedor
  - 09 · Lista de pedidos por estado
  - 09 · Crear pedido con obra, fecha requerida, renglones y notas
  - 09 · Partida por renglón del pedido: La guía 08 carga el costo a la partida del renglón
  - 09 · Precios congelados desde el catálogo
  - 00 · Pedir y recibir material: Recepción en CC-1201
- **Reglas y pruebas**
  - 07 · Residente ve precio de catálogo de proveedor

**PR 3. Borrador sin red y compartir**

- **Funciones del módulo**
  - 09 · Borrador sin red
  - 09 · Contactar o compartir con el proveedor

**PR 4. Orden de compra en PDF y repetir pedido**

- **Pantallas**
  - [PED-2026-0045](maquetado/png/app/PedidoOpciones.png) `app/PedidoOpciones`: Ver PDF y Repetir pedido
  - [Pedido en PDF](maquetado/png/app/PedidoPDF.png) `app/PedidoPDF`: PDF de orden de compra
  - [Compartir](maquetado/png/app/PedidoCompartir.png) `app/PedidoCompartir`
  - [Compartir pedido](maquetado/png/web/WebPedidoCompartir.png) `web/WebPedidoCompartir`: Correo y PDF
  - [Pedido en PDF](maquetado/png/web/WebPedidoPDF.png) `web/WebPedidoPDF`: PDF de orden de compra
- **Reglas y pruebas**
  - 0002 · Repetir y compartir pedido

### CC-1104 · Autorizar pedidos grandes

Depende de: CC-603, CC-1103. **Riesgo alto.**

**Criterios**

- Agrega el estado “Por aprobar”.
- Usa los mismos límites que los gastos.
- No se envía ni recibe sin aprobación.
- Editar uno aprobado reinicia la aprobación.
- Rechazar pide motivo.

**PR 1. Autorización por límites**

- **Rutas**
  - `POST /api/purchase-orders/:id/submit`: Enviar a aprobación.
  - `POST /api/purchase-orders/:id/decide`: Aprobar o rechazar.
- **Estados**
  - Pedido → pending_approval: Estado Por aprobar.
  - Pedido → approved: Por límites.
  - Pedido → rejected: Rechazo con motivo.
- **Funciones del módulo**
  - 09 · Estados Por aprobar y Rechazado con corrección

**PR 2. Reabrir y cancelar**

- **Pantallas**
  - [Cancelar pedido](maquetado/png/app/PedidoCancelar.png) `app/PedidoCancelar`: Cancelación con motivo
- **Rutas**
  - `POST /api/purchase-orders/:id/reopen`: Reabrir.
  - `POST /api/purchase-orders/:id/cancel`: Cancelar.
- **Estados**
  - Pedido → draft: Reabrir.
  - Pedido → cancelled: Cancelar.
- **Funciones del módulo**
  - 09 · Estados Por aprobar y Rechazado con corrección
  - 09 · Editar y cancelar pedido

## Sprint 12

### CC-1201 · Recibir material aunque llegue incompleto

Depende de: CC-1104. **Riesgo alto.**

**Criterios**

- Funciona sin red.
- Separa cantidad correcta, faltante y dañada.
- Solo la correcta cuenta como recibida.
- Dos recepciones simultáneas no exceden lo pedido sin aviso.
- La recepción admite foto o remisión y nota.
- Un pedido parcial se cierra con faltantes y muestra su historial.
- Recibir sin red un pedido ya cancelado se rechaza de forma visible.

**PR 1. Recepción parcial y simultánea con entrada a existencias**

- **Pantallas**
  - [Recibir material](maquetado/png/app/RecibirPedido.png) `app/RecibirPedido`: Foto de la entrega y nota
  - [Registrar entrega](maquetado/png/web/WebPedidoEntrega.png) `web/WebPedidoEntrega`: Foto o remisión
- **Rutas**
  - `POST /api/purchase-orders/:id/close`: Cerrar con faltantes.
  - `POST /api/purchase-orders/:id/receptions`: Recibir.
  - `POST /api/purchase-orders/:id/excess`: Decidir qué pasó con el material de más.
- **Estados**
  - Pedido → partial: Recepción parcial.
  - Pedido → received: Recepción total.
  - Pedido → closed: Cerrar con faltantes.
- **Funciones del módulo**
  - 09 · Cerrar pedido con faltantes
  - 09 · Recepción parcial con correcto, faltante y dañado
  - 09 · Motivo del faltante y fotos de recepción
  - 09 · Historial de recepciones del pedido: Decisión 0001: pantalla por diseñar
- **Reglas y pruebas**
  - 0001 · Pantalla historial de recepciones
  - 0002 · Entrada a existencias al recibir

**PR 2. Cuenta por pagar y costo de obra**

- **Funciones del módulo**
  - 09 · Recepción crea cuenta por pagar sin duplicar costo: También CC-1105
- **Reglas y pruebas**
  - 11 · E2E pedido a pago: Recorrido.

**PR 3. Captura sin red**

- **Pantallas**
  - [Entrega registrada](maquetado/png/app/EntregaLista.png) `app/EntregaLista`: Confirmación sin red
- **Reglas y pruebas**
  - 06 · Alcance Recepción sin red: Aceptar exceso y marcarlo por revisar.
  - 08 · Regla recepción sobre pedido cancelado: Rechazo visible.

### CC-1105 · Controlar lo que debo

Depende de: CC-1001, CC-1104, CC-1201. **Riesgo alto.**

**Criterios**

- La recepción genera el saldo por pagar.
- Admite pagos parciales y fecha de vencimiento.
- Pagar un pedido no duplica el gasto.
- La cuenta nace de la recepción.
- Cancelar un pago pide motivo y recalcula el saldo.

**PR 1. Cuentas por pagar**

- **Pantallas**
  - [Cuentas por pagar](maquetado/png/app/PorPagar.png) `app/PorPagar`
  - [Cuentas por pagar](maquetado/png/web/WebPorPagar.png) `web/WebPorPagar`
- **Rutas**
  - `GET /api/payables`: Cuentas por pagar.
- **Funciones del módulo**
  - 05 · Cuentas por pagar

**PR 2. Pagos parciales sin duplicar gasto**

- **Pantallas**
  - [Registrar pago](maquetado/png/app/RegistrarPago.png) `app/RegistrarPago`: Pagos parciales
  - [Registrar pago](maquetado/png/web/WebPago.png) `web/WebPago`: Pago parcial
  - [Exportar](maquetado/png/web/WebExportarPagar.png) `web/WebExportarPagar`: Exportar la lista a Excel, PDF o CSV
- **Rutas**
  - `POST /api/payables/:id/payments`: Pago.
  - `POST /api/payables/:id/payments/:payment_id/cancel`: Cancelar pago con motivo.
- **Estados**
  - CuentaPorPagar → partial: Pagos parciales.
  - CuentaPorPagar → paid: Por suma de pagos.
  - CuentaPorPagar → open: Recálculo al cancelar pago.
  - CuentaPorPagar → cancelled: Cancelar la cuenta sin pagos.
- **Funciones del módulo**
  - 05 · Cuentas por pagar
- **Reglas y pruebas**
  - 11 · Recibir y pagar carga costo una vez: No duplica gasto.

### CC-1202 · Existencias por bodega y obra

Depende de: CC-1201. **Riesgo alto.**

**Criterios**

- La existencia se calcula de los movimientos.
- Recibir, consumir, trasladar y ajustar dejan registro.
- Un saldo negativo genera alerta.
- Una existencia inicial se registra como ajuste.
- Las existencias muestran su valor.
- El traslado anota quién lo lleva.

**PR 1. Movimientos y existencias**

- **Pantallas**
  - [Inventario de materiales](maquetado/png/app/Inventario.png) `app/Inventario`: Existencias y aviso de mínimo
  - [Detalle de material](maquetado/png/app/MaterialDetalle.png) `app/MaterialDetalle`: Dónde hay y movimientos
  - [Movimientos de inventario](maquetado/png/app/MovimientosInventario.png) `app/MovimientosInventario`
  - [¿Dónde?](maquetado/png/app/UbicacionElegir.png) `app/UbicacionElegir`: Selector de ubicación
  - [Filtrar movimientos](maquetado/png/app/InventarioFiltros.png) `app/InventarioFiltros`
  - [Inventario](maquetado/png/web/WebInventario.png) `web/WebInventario`: Materiales por ubicación y herramienta
  - [Detalle de material](maquetado/png/web/WebMaterialDetalle.png) `web/WebMaterialDetalle`: Existencias por ubicación
  - [Movimientos de inventario](maquetado/png/web/WebInventarioMovimientos.png) `web/WebInventarioMovimientos`
- **Rutas**
  - `GET /api/inventory/stock`: Existencias.
- **Tareas y avisos**
  - 08 · Aviso Existencia negativa: Saldo negativo genera alerta.
- **Funciones del módulo**
  - 11 · Existencias por ubicación e inventario maestro
  - 11 · Valor del inventario por ubicación
  - 11 · Historial de movimientos

**PR 2. Traslado, consumo y ajuste**

- **Pantallas**
  - [Trasladar](maquetado/png/app/Traslado.png) `app/Traslado`: Registrar quién lo lleva
  - [Usar material](maquetado/png/app/MaterialUsar.png) `app/MaterialUsar`: Consumo con partida
  - [Ajustar existencia](maquetado/png/app/MaterialAjuste.png) `app/MaterialAjuste`: Ajuste con motivo
  - [Trasladar material](maquetado/png/web/WebTraslado.png) `web/WebTraslado`: Traslado entre ubicaciones
  - [Ajustar existencia](maquetado/png/web/WebMaterialAjuste.png) `web/WebMaterialAjuste`: Ajuste con motivo
- **Rutas**
  - `POST /api/inventory/movements`: Traslado, consumo y ajuste.
- **Funciones del módulo**
  - 11 · Traslado entre ubicaciones: Herramienta en CC-1301
- **Reglas y pruebas**
  - 06 · Alcance Consumo y traslado sin red: Captura sin red.

**PR 3. Efecto en el costo de obra**

- **Pantallas**
  - [Usar material](maquetado/png/app/MaterialUsar.png) `app/MaterialUsar`: Consumo con partida
- **Reglas y pruebas**
  - 11 · Material por bodega se carga una vez: Prueba.

### CC-1203 · Saber qué material se acaba

Depende de: CC-1002, CC-1202.

**Criterios**

- El mínimo se define por material y ubicación.
- Desde la alerta se crea el pedido.

**PR 1. Mínimos, alerta y pedido desde el aviso**

- **Tareas y avisos**
  - 08 · Aviso Material bajo: Mínimo por material y ubicación.
- **Funciones del módulo**
  - 11 · Mínimos y alerta de material bajo

### CC-1204 · Comparar gasto contra presupuesto

Depende de: CC-605, CC-1201. **Riesgo alto.**

**Criterios**

- Muestra presupuestado, comprometido, ejercido y disponible por partida.
- Lo comprometido no se suma dos veces al recibirse.
- El reporte incluye un renglón Sin partida.

**PR 1. Presupuesto contra gasto por partida**

- **Pantallas**
  - [Presupuesto de obra](maquetado/png/app/ObraPresupuesto.png) `app/ObraPresupuesto`: Presupuesto contra gasto por partida
  - [Detalle de partida](maquetado/png/app/PartidaDetalle.png) `app/PartidaDetalle`: Detalle por partida
- **Rutas**
  - `GET /api/projects/:id/budget-report`: El renglón Sin partida.
- **Funciones del módulo**
  - 05 · Gastos contra presupuesto

### CC-1205 · Conciliar un mes real con un contador

Depende de: CC-1105, CC-1204.

**Criterios**

- Los saldos por cobrar y pagar de un mes real coinciden al centavo con el contador.
- Toda diferencia queda como issue.

**PR 1. Correcciones de la conciliación**

- **Reglas y pruebas**
  - 11 · Campo R3 conciliación con contador

## Sprint 13

### CC-1301 · Trasladar, rentar y dar de baja herramienta

Depende de: CC-1001, CC-1202. **Riesgo alto.**

**Criterios**

- Un activo no puede estar en dos lugares.
- La renta crea su cuenta por cobrar.
- La baja exige motivo y conserva historial.
- Se listan rentas activas y vencidas, y la herramienta puede estar en reparación o en tránsito.

**PR 1. Herramienta y traslados**

- **Pantallas**
  - [Herramienta](maquetado/png/app/Herramienta.png) `app/Herramienta`: Lista de herramienta
  - [Detalle de herramienta](maquetado/png/app/HerramientaDetalle.png) `app/HerramientaDetalle`: La clave HER no existe en el modelo
  - [Agregar herramienta](maquetado/png/app/HerramientaNueva.png) `app/HerramientaNueva`: Alta de herramienta
  - [Detalle de herramienta](maquetado/png/web/WebHerramientaDetalle.png) `web/WebHerramientaDetalle`
- **Rutas**
  - `CRUD /api/assets`: Herramienta.
  - `POST /api/assets/:id/events`: Traslado y baja; agregar reparación.
- **Estados**
  - Herramienta → available: Devolución y traslado.
  - Herramienta → in_use: Asignar en uso con responsable.
  - Herramienta → in_transit: Traslado.
  - Herramienta → in_repair: Enviar a reparación.
- **Funciones del módulo**
  - 11 · Alta de herramienta, una por pieza

**PR 2. Renta, devolución y baja**

- **Pantallas**
  - [Rentar herramienta](maquetado/png/app/RentarHerramienta.png) `app/RentarHerramienta`: Renta con cuenta por cobrar
  - [Dar de baja](maquetado/png/app/BajaHerramienta.png) `app/BajaHerramienta`: Baja con motivo
  - [Dar de baja](maquetado/png/web/WebHerramientaBaja.png) `web/WebHerramientaBaja`: Motivos distintos a los de la app
- **Rutas**
  - `POST /api/assets/:id/events`: Traslado y baja; agregar reparación.
  - `POST /api/assets/:id/rentals`: Renta.
  - `POST /api/assets/:id/return`: Devolución.
- **Estados**
  - Herramienta → available: Devolución y traslado.
  - Herramienta → rented: Renta.
  - Herramienta → retired: Baja con motivo.
- **Funciones del módulo**
  - 11 · Renta a terceros con cobro y fecha de pago
  - 11 · Devolución de herramienta rentada: Pantalla por diseñar
  - 11 · Vista de rentas activas y vencidas
  - 11 · Baja con motivo, descripción y responsable
  - 11 · Estados En reparación y En tránsito
- **Reglas y pruebas**
  - 0001 · Pantalla devolver herramienta: Diseñar pantalla.

### CC-1302 · Conocer el costo por hora de cada equipo

Depende de: CC-701. **Riesgo alto.**

**Criterios**

- Suma costo fijo, combustible y operador. $250 + $62.50 + $175 da $487.50.
- Cero horas de uso no produce error.

**PR 1. Equipos y costo por hora**

- **Pantallas**
  - [Equipos](maquetado/png/app/Equipos.png) `app/Equipos`: Lista con estado y costo por hora
  - [Nuevo equipo](maquetado/png/app/EquipoNuevo.png) `app/EquipoNuevo`: Alta con datos de costo
  - [Equipos](maquetado/png/web/WebEquipos.png) `web/WebEquipos`: Lista de equipos en escritorio
  - [Agregar equipo](maquetado/png/web/WebEquipoNuevo.png) `web/WebEquipoNuevo`: Alta; la ubicación inicial depende de asignación
- **Rutas**
  - `CRUD /api/equipment`: Equipos.
- **Funciones del módulo**
  - 10 · Lista de equipos con estado, contador y ubicación: PR1 equipos
  - 10 · Alta de equipo: PR1
  - 10 · Editar equipo: Edición (10 Vigente)
  - 10 · Costo por hora y caso sin horas
  - 00 · Estado de flota de equipos: Equipos en CC-1301 y CC-1303
- **Reglas y pruebas**
  - 04 · Caso Equipo: $487.50.
  - 04 · Caso Equipo sin horas: Sin error.

### CC-1303 · Reportar una falla

Depende de: CC-501, CC-1002, CC-1302.

**Criterios**

- Funciona sin red y admite foto.
- Una falla leve no detiene el equipo; una crítica sí.
- El mantenimiento avisa según horas o kilómetros.
- Reparar con costo crea un solo gasto, con los límites de aprobación.
- Una falla crítica avisa a Admin y gerente.

**PR 1. Reportar y resolver fallas**

- **Pantallas**
  - [Reportar falla](maquetado/png/app/FallaEquipo.png) `app/FallaEquipo`: Falla con foto y severidad
  - [Equipo con falla](maquetado/png/app/CamionetaDetalle.png) `app/CamionetaDetalle`: Equipo con falla abierta
  - [Detalle de falla](maquetado/png/app/FallaDetalle.png) `app/FallaDetalle`
  - [Marcar reparada](maquetado/png/app/FallaResolver.png) `app/FallaResolver`: Que el costo de reparación crea un gasto
  - [Reportar falla](maquetado/png/web/WebFalla.png) `web/WebFalla`
  - [Equipo con falla](maquetado/png/web/WebCamioneta.png) `web/WebCamioneta`
  - [Marcar reparada](maquetado/png/web/WebFallaResolver.png) `web/WebFallaResolver`: Gasto por costo de reparación
- **Rutas**
  - `POST /api/equipment/:id/failures/:event_id/resolve`: Resolver falla.
- **Estados**
  - Equipo → active: Al resolver fallas críticas.
  - Equipo → failure: Falla crítica detiene.
- **Tareas y avisos**
  - 08 · Aviso Falla de equipo: Aviso crítico a Admin y gerente.
- **Funciones del módulo**
  - 10 · Reportar falla con tipo, severidad y foto
  - 10 · Falla crítica detiene el equipo
  - 10 · Aviso de falla crítica: Avisar a Admin y gerente (guía 08)
- **Reglas y pruebas**
  - 08 · Regla reparación con costo crea gasto: Crear gasto con límites.

**PR 2. Aviso de mantenimiento**

- **Tareas y avisos**
  - 08 · Aviso Mantenimiento: Por horas o kilómetros.
- **Funciones del módulo**
  - 10 · Aviso de mantenimiento por horas o km

### CC-1304 · Registrar uso y combustible

Depende de: CC-601, CC-1302. **Riesgo alto.**

**Criterios**

- El contador no retrocede.
- El combustible genera un gasto de la obra una sola vez.
- El uso de un equipo propio carga solo su costo base: 8 h × $250 da $2,000.
- El uso se captura sin red, con foto del contador y partida opcional; un equipo rentado carga $0.
- En un equipo asignado, solo un Admin elige «Sin obra».
- Un Admin anula el último uso con motivo: la obra recupera el cargo, el contador vuelve a su valor anterior y el historial lo conserva como anulado.

**PR 1. Uso con costo base**

- **Pantallas**
  - [Registrar uso](maquetado/png/app/UsoEquipo.png) `app/UsoEquipo`: Captura sin red y foto del contador
  - [Registrar uso](maquetado/png/web/WebUso.png) `web/WebUso`: Uso y combustible
- **Rutas**
  - `POST /api/equipment/:id/events`: Uso y combustible; falla en CC-1303.
- **Funciones del módulo**
  - 10 · Registrar uso y cargar costo base
- **Reglas y pruebas**
  - 04 · Caso Uso de equipo propio: $2,000.
  - 04 · Caso Uso de equipo rentado: Carga $0.
  - 06 · Alcance Uso y falla de equipo sin red: Uso sin red y rechazar contador menor.
  - 0001 · Uso de equipo solo costo base
  - 0001 · Partida en Registrar uso: Partida.

**PR 2. Combustible como gasto**

- **Pantallas**
  - [Registrar uso](maquetado/png/app/UsoEquipo.png) `app/UsoEquipo`: Captura sin red y foto del contador
  - [Registrar uso](maquetado/png/web/WebUso.png) `web/WebUso`: Uso y combustible
- **Rutas**
  - `POST /api/equipment/:id/events`: Uso y combustible; falla en CC-1303.
- **Funciones del módulo**
  - 10 · Cargar combustible como gasto
- **Reglas y pruebas**
  - 11 · Equipo, operador y diésel sin duplicar: Prueba.

**PR 3. «Sin obra» solo para el Admin y cargo por horas en kilómetros**

- **Reglas y pruebas**
  - En un equipo asignado, solo un Admin registra un uso sin obra; lo capturado sin red se envía a la obra del equipo.
  - Un equipo en kilómetros carga sus horas: 2.5 h × $250 da $625.

**PR 4. Servidor: anular el último uso**

- **Rutas**
  - `POST /api/equipment/:id/events/:event_id/void`: Anular el último uso con motivo.

**PR 5. «Anular uso» en el historial del equipo**

### CC-1305 · Asignar equipos, darles mantenimiento y ver su historial

Depende de: CC-1303, CC-1304. **Riesgo alto.**

**Criterios**

- Un equipo no puede estar en dos obras a la vez.
- Solo se permiten las transiciones de la guía 08, con motivo.
- Registrar un servicio guarda costo y contador y reinicia el intervalo.
- La ficha reúne uso, combustible, fallas, servicios y asignaciones.

**PR 1. Asignación y estados del equipo**

- **Pantallas**
  - [Asignar a una obra](maquetado/png/app/AsignarEquipo.png) `app/AsignarEquipo`
- **Rutas**
  - `POST /api/equipment/:id/status`: Cambiar estado del equipo con motivo.
- **Estados**
  - Equipo → inactive: Cambiar a inactivo.
  - Equipo → in_transit: Traslado de equipo.
- **Funciones del módulo**
  - 10 · Estados del equipo y cambio con motivo: Mantenimiento, inactivo y en tránsito (guía 08)
  - 10 · Asignar equipo a una obra

**PR 2. Registrar mantenimiento**

- **Pantallas**
  - [Registrar servicio](maquetado/png/app/MantenimientoEquipo.png) `app/MantenimientoEquipo`: Registrar el servicio; solo hay aviso
- **Estados**
  - Equipo → maintenance: Registrar mantenimiento y reiniciar contador.
- **Funciones del módulo**
  - 10 · Registrar mantenimiento y reiniciar intervalo: Solo está el aviso

**PR 3. Historial del equipo**

- **Pantallas**
  - [Ficha de equipo](maquetado/png/app/EquipoDetalle.png) `app/EquipoDetalle`
  - [Ficha de equipo](maquetado/png/web/WebEquipoDetalle.png) `web/WebEquipoDetalle`
- **Funciones del módulo**
  - 10 · Historial del equipo con filtro

## Sprint 14

### CC-1401 · Probar un precio sin cotizar

Depende de: CC-303. **Riesgo alto.**

**Criterios**

- Costo de $4,240 y precio de $5,000 da margen de 15.2 %.
- Para 25 % sugiere $5,653.
- Es privado de la empresa.
- Con costo de $4,240 y margen de 25 % sugiere $5,653.34, y calcula el costo máximo.
- Una simulación se guarda, lista, edita y elimina.

**PR 1. Simular precio, costo y margen**

- **Pantallas**
  - [Simular costos](maquetado/png/app/SimuladorEditar.png) `app/SimuladorEditar`: Cálculo de precio, costo y margen
  - [Simulador](maquetado/png/app/Simulador.png) `app/Simulador`: Guardar, listar y reabrir simulaciones
  - [Agregar costo](maquetado/png/app/SimuladorCosto.png) `app/SimuladorCosto`: Alta de costo en la simulación
  - [Simulador](maquetado/png/web/WebSimulador.png) `web/WebSimulador`: Simulador; convertir está en CC-1402 PR2
  - [Agregar costo](maquetado/png/web/WebSimuladorCosto.png) `web/WebSimuladorCosto`
- **Funciones del módulo**
  - 14 · Nueva simulación con costos y resultado en vivo: PR1
  - 14 · Precio sugerido y costo máximo para el margen meta: Precio sugerido cubierto; agregar costo máximo
  - 14 · Indicadores de color por rango de margen
  - 14 · Simulador privado de la empresa y sin residente: 14 Vigente y guía 07
- **Reglas y pruebas**
  - 04 · Caso Simulador: 15.2 %.
  - 04 · Caso Precio sugerido
  - 04 · Caso Costo máximo: Costo máximo $3,750.

**PR 2. Guardar, listar y editar simulaciones**

- **Pantallas**
  - [Guardar simulación](maquetado/png/web/WebSimuladorGuardar.png) `web/WebSimuladorGuardar`: Guardar con nombre
- **Rutas**
  - `CRUD /api/simulations`
- **Funciones del módulo**
  - 14 · Lista de simulaciones guardadas: Guardar, listar y reabrir
  - 14 · Editar y eliminar simulación: Edición y eliminación

### CC-1402 · Comparar y convertir en cotización

Depende de: CC-1401. **Riesgo alto.**

**Criterios**

- Compara 2 o más escenarios y exporta.
- Al convertir, el precio final no cambia aunque cambie la forma de expresar la utilidad.
- No convierte un precio menor al costo.

**PR 1. Comparar escenarios**

- **Pantallas**
  - [Comparar simulaciones](maquetado/png/app/SimuladorComparar.png) `app/SimuladorComparar`: Comparar y exportar
  - [Comparación en PDF](maquetado/png/app/SimuladorPDF.png) `app/SimuladorPDF`: Exportar comparación en PDF
  - [Comparar simulaciones](maquetado/png/web/WebComparar.png) `web/WebComparar`: Comparación
- **Funciones del módulo**
  - 14 · Comparar escenarios
  - 14 · Exportar PDF y Excel

**PR 2. Convertir en cotización con precio fijo**

- **Rutas**
  - `POST /api/simulations/:id/convert`: Rechazar precio menor al costo.
- **Funciones del módulo**
  - 14 · Convertir en cotización: Precio fijo
- **Reglas y pruebas**
  - 04 · Caso Simulador a cotización: Precio fijo.
  - 04 · Caso Precio menor al costo: PRICE_BELOW_COST.
  - 0001 · Precio de simulador fijo: Quitar fijación al editar y rechazar menor al costo.

### CC-1403 · Que mi información esté protegida

Depende de: CC-1004, CC-1204, CC-1301, CC-1402. **Riesgo alto.**

**Criterios**

- Se revisan accesos entre empresas, archivos, enlaces y sesiones.
- No quedan hallazgos críticos ni altos.
- Se ensaya la restauración.

**PR 1. Pruebas de acceso entre empresas**

- **Funciones del módulo**
  - 01 · Límite de intentos (fuerza bruta): Revisión de accesos; lo aplica nuestro acceso (CC-101)

**PR 2. Correcciones y restauración ensayada**

- Lo que indica su título y los criterios de la historia.

### CC-1404 · Que sea rápida y legible al sol

Depende de: CC-805, CC-1303, CC-1304.

**Criterios**

- Se usa bien en un Android económico y con red lenta.
- El contraste cumple WCAG AA.
- Las acciones principales funcionan con guantes.
- La app carga en 2 s con caché y la API responde en menos de 500 ms en el percentil 95.
- Cumple WCAG 2.2 AA: foco visible, teclado y texto al 200 %.

**PR 1. Rendimiento en Android económico**

- **Reglas y pruebas**
  - 01 · Carga con caché en 2 s: Fijar la meta de 2 s.
  - 01 · API p95 menor a 500 ms: Meta medible.

**PR 2. Contraste y uso con guantes**

- **Funciones del módulo**
  - 00 · Botones grandes y uso en obra
- **Reglas y pruebas**
  - 01 · WCAG 2.2 AA
  - 09 · Accesibilidad contraste y foco: Foco visible.
  - 09 · Accesibilidad teclado en escritorio
  - 09 · Accesibilidad texto al 200 %

### CC-1405 · Llevarme mis datos o cerrar mi cuenta

Depende de: CC-1403. **Riesgo alto.**

**Criterios**

- Exporta datos y archivos.
- El cierre se confirma y tiene plazo de recuperación.
- Hay aviso de privacidad vigente.
- El cierre da 30 días para arrepentirse y después elimina los datos.

**PR 1. Exportar datos y archivos**

- **Rutas**
  - `POST /api/account/export`: Exportar datos.

**PR 2. Cierre con plazo de recuperación**

- **Rutas**
  - `POST /api/account/close`: Cierre de cuenta.
  - `POST /api/account/close/cancel`: Plazo de recuperación.
- **Tareas y avisos**
  - 07 · Borrado definitivo a los 30 días del cierre: La tarea de eliminación.
- **Reglas y pruebas**
  - 07 · Cierre con 30 días y eliminación: Fijar 30 días y eliminación.

**PR 3. Pantalla de la copia de datos**

- **Pantallas y ventanas**
  - `/ajustes/cuenta`: Datos y cierre. Sin maquetado: sigue las demás pantallas de ajustes.
- **Rutas**
  - `GET /api/account/export`: Cómo va la última copia y cuántas quedan hoy.

**PR 4. Avisos y constancia del cierre**

- **Tareas y avisos**
  - 08 · Cierre de la cuenta: al pedirlo, 7 días antes y 1 día antes del borrado.
- **Tablas**
  - `closed_accounts`: La constancia de cada borrado.

**PR 5. Pantalla para cerrar la cuenta**

- **Pantallas y ventanas**
  - `/ajustes/cuenta/cerrar`: Qué se borra, qué se debe conservar, la copia y la confirmación. Sin maquetado.
- **Reglas y pruebas**
  - Aviso sobre todas las pantallas mientras el cierre está pendiente, y cancelarlo.

**PR 6. Plazos de los avisos y borrado apagado**

- **Rutas**
  - `GET /api/account/close`: Cómo va el cierre, y si de verdad se va a borrar.
- **Reglas y pruebas**
  - Cada aviso conserva su anticipación; sin saber quién pidió el cierre, se pide de nuevo.
  - El borrado no se enciende mientras la copia esté incompleta. Apagado, ningún aviso anuncia una fecha.

**PR 7. Fallas del borrado y de la copia**

- **Reglas y pruebas**
  - Un borrado que empezó no se cancela, y los archivos que quedan se buscan después.
  - Una copia que falló no cuenta para el límite, y una que ya no existe no empieza de nuevo.

**PR 8. Textos según lo que hace el servidor**

- **Reglas y pruebas**
  - Con el borrado apagado, ninguna pantalla promete una fecha.
  - La pantalla dice qué trae la copia y qué no, y pide sincronizar los teléfonos antes de cerrar.

**PR 9. Borrar también las cuentas de las personas**

- **Tablas**
  - `kept_acceptances`: La prueba de que cada persona borrada aceptó los términos.
- **Reglas y pruebas**
  - Con la empresa se va la cuenta de quien no esté en otra, también si ya no trabajaba. Una invitación que no se aceptó no borra a nadie.
  - Quien entra a otra empresa durante el borrado se queda.

**PR 10. Empresa de solo lectura durante el borrado**

- **Reglas y pruebas**
  - Cuando el borrado empieza, la pantalla lo dice, no se cancela y no entra nada nuevo, tampoco lo que un teléfono capturó antes.
  - Los archivos que llegan tarde a una empresa borrada se buscan aunque el borrado se apague.

### CC-1406 · Validar el producto con uso diario

Depende de: CC-1404, CC-1405.

**Criterios**

- Una constructora lo usa a diario durante dos semanas sin fallas críticas abiertas.
- Se cumple la lista de seguridad de la guía 07.

**PR 1. Correcciones de la prueba de uso diario**

- **Reglas y pruebas**
  - 11 · Campo R4 uso diario 2 semanas

## Historias agregadas el 30 de diciembre de 2026

Salen de la [decisión 0004](decisiones/0004-reglas-del-product-owner.md).

### CC-807 · Pagar la prenómina conforme a la ley

Depende de: CC-802, CC-803.

**Criterios**

- La hora extra se paga al menos al doble de la hora normal (sueldo por día ÷ 8); desde la 10 de la semana, al menos al triple. La tarifa capturada solo cuenta si es mayor. José pasa de $5,300 a $5,600.
- La semana va de lunes a domingo y suma las horas de todas las obras del trabajador.
- Ya no existe la opción de no pagar horas extra.
- Avisa, sin impedir guardar, si alguien pasa de 4 horas extra en un día, 4 días con horas extra, el máximo de la semana o 12 horas de trabajo en un día.
- Cada empresa define sus horas por día (inicio: 8 de lunes a viernes y 6 el sábado) y no puede pasar del máximo del año: 46 en 2027, 44 en 2028, 42 en 2029 y 40 en 2030.
- La empresa indica si el sueldo ya incluye el descanso, y puede cambiarlo por trabajador. Si no lo incluye, se suma 1/6 de lo ganado en días, repartido entre sus obras.
- La lista tiene la opción «Festivo». Sin trabajar se paga el día normal; trabajado, el día más el doble.
- No se guarda un sueldo menor que el mínimo general de su zona, y avisa si es menor que el de su oficio.
- Solo se descuentan adelantos entregados hasta el último día del periodo.
- El adelanto por días ya trabajados se descuenta completo. El resto es préstamo: como máximo 30 % de lo que gana arriba del mínimo, sin contar horas extra, y con deuda total de hasta un mes de sueldo.
- Una lista tomada tarde paga el sueldo que tenía el día trabajado.
- El recibo muestra días, descanso, horas extra, descuentos y total, se puede imprimir y dice «Antes de impuestos y cuotas. No sustituye la nómina timbrada (CFDI)».
- Avisa que la utilidad no incluye cargas sociales, y que un domingo trabajado lo revise su contador.
- Las cantidades de cada año se guardan en una tabla con fecha de inicio, no en el código.

**PR 1. Tablas por año, jornada y sueldo mínimo**

- **Pantallas**
  - `/ajustes/jornada`, sin maquetado: horas de cada día, descanso y zona del salario mínimo
- **Rutas**
  - `GET, PATCH /api/settings/work-week`: Horas de cada día, descanso y zona del salario mínimo.

**PR 2. Horas extra, descanso y festivos**

**PR 3. Adelantos y préstamos**

**PR 4. Recibo y avisos**

- **Pantallas**
  - Lista y semana: avisos de horas extra, de horas de trabajo y de domingo
  - Recibo, su PDF, prenómina y su exportación: «Antes de impuestos y cuotas. No sustituye la nómina timbrada (CFDI)»
  - Inicio, obras, resumen, flujo y reporte de la obra: la utilidad no incluye cargas sociales

### CC-905 · Cobrar cada obra con su tipo de IVA

Depende de: CC-303, CC-901.

**Criterios**

- Cada cotización y cada obra guardan su tipo: «General», con 16 %, o «Exenta».
- La app pregunta «¿Es para vivienda?» y «¿Tu empresa hace la construcción o la ampliación con mano de obra y materiales?». Con dos «sí» propone exenta; la persona puede cambiarlo.
- En una obra exenta, la cotización pregunta qué parte del costo es material y le suma ese IVA. Casa García: costo de $425,000 con 60 % de material y 25 % de utilidad da $582,250, sin IVA.
- Exenta no es 0 %: el PDF dice «Exento de IVA».
- El anticipo y las estimaciones de una obra exenta van sin IVA: $37,000 con 30 % de amortización da $25,900.
- En una obra con 16 %, un contrato de $100,000 con 30 % de anticipo y dos estimaciones de $50,000 suma $116,000.
- La última estimación descuenta todo el anticipo pendiente.
- Las cotizaciones ya enviadas no cambian.
- Recomienda adjuntar la licencia de construcción en una obra exenta.

**PR 1. Tipo de IVA en la cotización y en la obra**

**PR 2. Anticipo y estimaciones**

- **Rutas**
  - `GET /api/receivables/:id`: Una cuenta con su aviso de anticipo tardío.

### CC-606 · Cargar a la obra el IVA que no se recupera

Depende de: CC-905.

**Criterios**

- A la obra se le carga el subtotal solo si cobra IVA, hay factura a nombre de la empresa con el IVA separado y se pagó como pide la ley. Si falla una condición, se le carga el total.
- El efectivo solo sirve hasta $2,000 y nunca para combustible.
- Si una cuenta por pagar de más de $2,000 se paga en efectivo, su IVA se carga a la obra al registrar el pago.
- El material que sale de la bodega hacia una obra exenta se carga con su IVA.

**PR 1. Gastos y compras**

**PR 2. Material de la bodega y pagos en efectivo**

### CC-1007 · Registrar la retención de ISR con un cobro

Depende de: CC-1001.

**Criterios**

- Al registrar un cobro se puede capturar el ISR retenido.
- Una factura de $11,600 con 1.25 % de retención sobre $10,000 recibe $11,475 y la cuenta queda pagada.
- La retención no cuenta como dinero recibido y se ve aparte en el detalle.
- Cancelar el cobro cancela también su retención.

**PR 1. Retención en el cobro**

### CC-1106 · Que nadie baje un precio para evitar la autorización

Depende de: CC-1104.

**Criterios**

- Solo un gerente o un Admin puede bajar el precio de un material del catálogo.
- Un gerente puede corregir y autorizar el pedido de un residente, pero si su corrección sube el total por encima del límite directo, lo autoriza un Admin.

**PR 1. Quién baja un precio y quién autoriza**

### CC-1008 · Facturar cada cobro de la suscripción

Depende de: CC-1004.

**Criterios**

- Cada cobro confirmado genera su CFDI 4.0 en las siguientes 24 horas, con un proveedor autorizado por el SAT.
- La app pide RFC, nombre, código postal, régimen y uso del CFDI.
- Los cobros sin datos fiscales entran en una factura global del mes.
- Una devolución lleva su nota de crédito.
- El comprobante de Stripe se llama «recibo de cobro», no factura.

**PR 1. Factura por cobro y factura global**

### CC-1206 · Anular una entrega con motivo

Depende de: CC-1201, CC-606. **Riesgo alto.**

**Criterios**

- Un Admin o un gerente puede anular cualquier entrega de un pedido, con motivo, aunque no pase de lo pedido.
- La entrega anulada sigue en el historial, con quién la anuló, cuándo y por qué.
- El material sale de lo recibido y del inventario, su cuenta por pagar se cancela y su costo se compensa.
- No se anula si su cuenta tiene pagos o si ya se decidió sobre su material de más, y la app explica por qué.
- Repetir la solicitud no la anula dos veces.

**PR 1. Servidor: anular con motivo**

- **Rutas**
  - `POST /api/purchase-orders/:id/receptions/:receptionId/void`: Anular una entrega con motivo.

**PR 2. Servidor: entregas con material de más aceptado, usado o trasladado**

**PR 3. «Anular entrega» en el detalle del pedido**

- **Pantallas**
  - [Detalle de pedido](maquetado/png/app/PedidoDetalle.png) `app/PedidoDetalle` y [de escritorio](maquetado/png/web/WebPedidoDetalle.png) `web/WebPedidoDetalle`: «Anular entrega» con motivo, solo para un Admin o un gerente, y la entrega anulada en el historial con quién, cuándo y por qué
