# 11. Pruebas

Se prueba más donde un error cuesta dinero o confianza: cálculos, permisos y sincronización.

| Nivel | Herramienta sugerida | Alcance |
| --- | --- | --- |
| Unitaria | Vitest | `core/*/domain` y `core/shared` |
| Integración | Vitest con PostgreSQL real | Casos de uso, rutas y base |
| Extremo a extremo | Playwright | Recorridos críticos en Chromium y WebKit |
| Campo | Teléfonos reales | Modo avión, sol, guantes y red lenta |

La base no se simula: RLS, disparadores y bloqueos solo se prueban contra PostgreSQL. El rol de prueba no puede ser superusuario, porque ignoraría RLS.

## Datos de prueba

- Empresa A con un usuario por rol, dos obras y el residente asignado a una.
- Empresa B con datos equivalentes y nombres distintos.
- Una persona que pertenece a ambas empresas con roles diferentes.
- Cotización, prenómina y estimación con los [casos numéricos](04-reglas-de-calculo.md#casos-de-prueba-obligatorios).

Todos los datos son ficticios. Nunca se copia producción.

## Pruebas que bloquean la integración

### Aislamiento y permisos

- [ ] Por cada ruta: 4 roles, sin sesión, sin empresa y empresa ajena.
- [ ] Un registro ajeno responde `404`, igual que uno inexistente.
- [ ] Una referencia a un cliente, obra o archivo de otra empresa se rechaza.
- [ ] La respuesta al residente no contiene costo, precio de contrato, utilidad ni sueldo.
- [ ] La respuesta pública de una cotización contiene exactamente los campos permitidos.
- [ ] Revocar una membresía rechaza la siguiente petición.

### Dinero

- [ ] Todos los casos obligatorios.
- [ ] Los renglones impresos en el PDF suman el subtotal impreso.
- [ ] Un anticipo no cambia la utilidad estimada.
- [ ] Recibir y después pagar un pedido carga el costo una vez.
- [ ] Cancelar un gasto regresa los indicadores a su valor anterior.
- [ ] Un material que pasa por bodega se carga a la obra una vez.
- [ ] Usar un equipo propio, pagar a su operador y cargarle diésel no duplica costos.
- [ ] Los cobros parciales de una cuenta suman exactamente su subtotal y su IVA.
- [ ] Estimar el 100 % de una obra iguala su contrato, aun con ajuste por redondeo.

### Concurrencia

- [ ] 20 folios simultáneos resultan distintos y consecutivos.
- [ ] Dos conversiones de la misma cotización crean un proyecto.
- [ ] Dos estimaciones simultáneas no superan lo presupuestado.
- [ ] Dos cierres de prenómina no pagan el mismo día.
- [ ] Dos cobros simultáneos no superan el saldo.

### Sincronización

La lista completa está en [06](06-sincronizacion-offline.md#pruebas-obligatorias).

## Recorridos de extremo a extremo

1. Registro → empresa → cliente → cotización → enlace → aceptación → proyecto.
2. Gasto con foto en modo avión → reconexión → aprobación → indicador de obra.
3. Asistencia → prenómina → firma → pago.
4. Anticipo → estimación → firmas → aprobación → cobro parcial → cobro total.
5. Pedido → autorización → recepción incompleta → inventario → pago.

`npm run test:journeys` recorre los cinco en el navegador, con el servidor y PostgreSQL reales. En el 2, el modo avión es el del navegador; en un teléfono se comprueba en la prueba de campo.

`tests/e2e/legible.ts` mide en cada pantalla y hoja abierta el contraste, el foco con teclado, el área táctil y el texto al 200 %. Toda pantalla nueva la usa en su prueba.

`tests/e2e/slow-phone.spec.ts` mide, con sesión y tras la primera visita, cuánto tarda el inicio en mostrar sus importes. Lo abre cinco veces, cada una en una página nueva, y la mediana debe ser menor de 2 s. Corre sola, después de las demás, e imprime los cinco tiempos.

- **Simula:** un procesador lento y 400 ms de espera en `/api/me` y `/api/dashboard`. El teléfono es una computadora a velocidad normal, frenada cuatro veces. Antes de cada visita mide cuánto tarda en dibujar: si ya va lenta, la frena menos. La prueba imprime cuánto frenó. Si cinco visitas tardan de más, las repite hasta dos veces: otros programas solo pueden sumar tiempo.
- **No simula:** la red de la propia página ni de sus archivos, que entrega el service worker sin esa espera, ni el tiempo del servidor y la base. Con red lenta real, abrir la página suma al menos una espera más. No demuestra los 2 s en un teléfono real: eso se comprueba en la prueba de campo.

## Prueba de campo por release

| Release | Prueba | Aprueba si |
| --- | --- | --- |
| R1 | 5 personas cotizan con plantilla | Al menos 4 terminan en 2 minutos |
| R2 | Una jornada completa en modo avión | 0 pérdidas y 0 duplicados |
| R3 | Un mes de datos conciliado con el contador | Saldos idénticos al centavo |
| R4 | Uso diario de una constructora por 2 semanas | Sin fallas críticas |

Las 5 personas detectan problemas graves de uso; no son una muestra estadística.
