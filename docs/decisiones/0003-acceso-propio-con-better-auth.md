# 0003. Acceso propio con Better Auth

**Fecha:** 27 de diciembre de 2026. **Estado:** aprobada por el Product Owner.

## Contexto

Las guías proponían Clerk, un servicio externo, para el registro y las sesiones. Aún no se había construido nada sobre él. El Product Owner pidió no depender de terceros.

## Decisión

- El acceso usa [Better Auth](https://better-auth.com/docs), una librería con licencia MIT que corre dentro de la app. Usuarios, contraseñas cifradas y sesiones viven en nuestra base.
- Empieza con correo y contraseña. **Google queda para después**, porque siempre depende de un tercero.
- El rol y las obras asignadas siguen en `team_members` y `project_members`; la sesión solo dice quién es y en qué empresa trabaja.
- Las empresas y las invitaciones usan nuestras tablas, no el complemento de organizaciones de la librería.

## Consecuencias

- La seguridad del acceso es responsabilidad nuestra: límite de intentos, actualizaciones de la librería y revisión independiente de cada cambio.
- Desaparecen las claves y los avisos de Clerk. La persona invitada acepta en `POST /api/invitations/:token/accept`.
- Los códigos salen por correo: el laboratorio usa un buzón local y producción necesita un servicio de envío, pendiente en CC-1002.
