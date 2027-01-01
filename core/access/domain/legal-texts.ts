import type { Point } from './legal.ts';

// Templates of the owner, in the words that a lawyer reviews: what is in brackets comes from the configuration (docs/12).
// Whoever changes them also changes TERMS_VERSION.
export const terms: Point[] = [
  { title: 'Quién presta el servicio', text: 'ContruControl es un servicio de [NOMBRE O RAZÓN SOCIAL], RFC [RFC], con domicilio en [DOMICILIO]. Para dudas, quejas o cancelaciones: [CORREO] y [TELÉFONO].' },
  { title: 'Aceptación', text: 'Aceptas estos términos al marcar la casilla y crear tu cuenta. Si lo haces por una empresa, declaras que puedes representarla. Debes ser mayor de edad.' },
  { title: 'Qué hace', text: 'ContruControl ayuda a cotizar y a controlar obras, gastos, personal, pedidos, inventario y equipo.' },
  { title: 'Qué no hace', text: 'No emite tus facturas ni tu nómina fiscal, no calcula ISR, IMSS ni Infonavit, y no sustituye a tu contador ni a tu abogado. Los resultados dependen de los datos que captures. Revísalos antes de cotizar, cobrar o pagar.' },
  { title: 'Tu cuenta', text: 'Tú decides quién entra y qué puede ver. Cada persona usa su propio acceso. Avísanos de inmediato si alguien entra sin permiso.' },
  { title: 'Prueba gratis', text: 'Dura 30 días, no pide tarjeta y usa los límites del plan Constructora. Al terminar no se cobra nada: tu cuenta queda en solo lectura hasta que contrates.' },
  { title: 'Precio y límites', text: 'Antes de contratar verás el precio en pesos mexicanos, con y sin IVA, y cuántos usuarios y obras activas incluye cada plan.' },
  { title: 'Cobro automático', text: 'Al contratar autorizas un cargo mensual a tu tarjeta por el monto y en la fecha que se te muestran. Te avisaremos por correo al menos cinco días naturales antes de cada renovación. Stripe procesa el pago; nosotros no guardamos el número completo de tu tarjeta.' },
  { title: 'Factura', text: 'Emitimos un CFDI por cada cobro con los datos fiscales que captures. Si no los capturas, el cobro se incluye en una factura global.' },
  { title: 'Si falla un pago', text: 'Te avisamos y conservas el servicio completo 7 días. Después, tu cuenta queda en solo lectura: puedes consultar y descargar, pero no capturar.' },
  { title: 'Cancelación', text: 'Puedes cancelar en la app en cualquier momento y sin penalización. No habrá más cobros, conservas el servicio hasta el final del mes pagado y después tu cuenta queda en solo lectura. No devolvemos los días sin usar, salvo por un cobro indebido, una falla nuestra o cuando la ley lo ordene.' },
  { title: 'Cambios', text: 'Te avisaremos por correo al menos 30 días naturales antes de cambiar el precio o estos términos. Si el cambio sube el precio o reduce tus derechos, necesitamos que lo aceptes en la app. Si no lo aceptas, conservas las condiciones anteriores hasta el final del periodo pagado y el plan no se renueva.' },
  { title: 'Tu información', text: 'Es tuya. Nos permites guardarla y procesarla solo para darte el servicio. Puedes descargarla cuando quieras, también en solo lectura.' },
  { title: 'Datos personales de tus trabajadores, clientes y proveedores', text: 'Tú eres el responsable de esos datos y nosotros los tratamos por tu cuenta, como encargados. Te toca darles tu aviso de privacidad y no capturar datos de salud ni otros datos sensibles. A nosotros nos toca:', list: [
    'usarlos solo para darte el servicio y conforme a tus instrucciones;',
    'protegerlos y guardar confidencialidad, también después de que termine el contrato;',
    'avisarte de inmediato si una vulneración los afecta;',
    'ayudarte a contestar solicitudes de acceso, rectificación, cancelación u oposición;',
    'avisarte si una autoridad los pide, salvo que la ley lo prohíba;',
    'borrarlos al terminar el servicio, conforme al punto 19.',
  ], after: 'Nos autorizas a usar estos proveedores: DigitalOcean (servidor y base de datos), Cloudflare (archivos), Backblaze (copias de seguridad), Resend (correos) y Sentry (registro de errores). Te avisaremos antes de agregar o cambiar uno.' },
  { title: 'Uso permitido', text: 'No uses el servicio para algo ilícito, para entrar a cuentas ajenas, para revenderlo sin permiso ni para afectar su funcionamiento.' },
  { title: 'Disponibilidad', text: 'Trabajamos para que el servicio funcione siempre, pero puede haber interrupciones por mantenimiento o fallas. Lo que capturas sin señal vive solo en tu teléfono hasta que se sincroniza. Si el teléfono se pierde o se borran sus datos antes, no podemos recuperarlo.' },
  { title: 'Responsabilidad', text: 'Respondemos por los daños directos que te causemos al incumplir estos términos, hasta por el equivalente a 12 meses de tu plan. No respondemos por datos mal capturados, por resultados que no revisaste ni por tus obligaciones fiscales o laborales. Este límite no aplica si actuamos con dolo ni en los casos en que la ley no lo permite.' },
  { title: 'Programa y marca', text: 'El programa, el diseño y la marca son de [NOMBRE O RAZÓN SOCIAL]. Puedes usarlos mientras tengas una cuenta.' },
  { title: 'Cierre y borrado', text: 'Puedes cerrar tu cuenta en la app. Tienes 30 días naturales para arrepentirte y descargar todo. Después borramos tu información, y las copias de seguridad desaparecen en otros 30 días como máximo. Conservamos solo lo que la ley nos exige: facturas, cobros, este contrato y tu aceptación. A ti te toca conservar tus nóminas, asistencias, contabilidad y contratos por los plazos legales. Si tu cuenta pasa 12 meses en solo lectura, podremos cerrarla; te avisaremos 60 y 30 días antes.' },
  { title: 'Suspensión o fin del servicio', text: 'Podemos suspender una cuenta que se use para algo ilícito o ponga en riesgo a otras personas, y te diremos el motivo. Si dejamos de ofrecer el servicio, te avisaremos al menos 60 días antes, podrás descargar tu información y te devolveremos lo que hayas pagado y no uses.' },
  { title: 'Ley y controversias', text: 'Se aplican las leyes federales de México y conocerán los tribunales de [CIUDAD]. Si te protege la Ley Federal de Protección al Consumidor, también puedes acudir a la Profeco.' },
];

export const privacy: Point[] = [
  { title: 'Responsable', text: '[NOMBRE O RAZÓN SOCIAL], con domicilio en [DOMICILIO], es responsable de los datos personales de quienes crean una cuenta o usan ContruControl. Atiende tus solicitudes [PUESTO O ÁREA], en [CORREO] y [TELÉFONO].' },
  { title: 'Qué datos usamos', text: 'No pedimos datos sensibles.', list: [
    'De tu cuenta: nombre, correo, teléfono, contraseña protegida, empresa y rol.',
    'De tu empresa: nombre, RFC, régimen fiscal, domicilio y logotipo.',
    'De cobro: datos de facturación, plan, pagos y los últimos cuatro dígitos de tu tarjeta. Stripe recibe los datos completos de la tarjeta.',
    'De uso: dirección IP, tipo de teléfono y navegador, fecha, hora y registro de acciones.',
    'La ubicación de tus fotos, solo si das permiso en tu teléfono.',
  ] },
  { title: 'Para qué los usamos', text: '', list: [
    'Necesario para el servicio: crear y proteger tu cuenta, darte servicio y soporte, cobrar y facturar, avisarte de vencimientos, cambios y fallas, y cumplir la ley.',
    'Opcional, solo con tu consentimiento: enviarte novedades y promociones, e invitarte a encuestas. Puedes negarte sin perder el servicio: no marques la casilla o escribe a [CORREO].',
    'Los datos de cobro son patrimoniales. Nos das tu consentimiento expreso al contratar un plan.',
  ] },
  { title: 'Datos que captura una constructora', text: 'Si trabajas para una constructora que usa ContruControl, o eres su cliente o proveedor, ella es la responsable de tus datos y nosotros los tratamos por su cuenta. Pídele su aviso de privacidad. Si nos escribes, le pasaremos tu solicitud.' },
  { title: 'Con quién los compartimos', text: 'No vendemos tus datos. Usamos proveedores que los tratan por nuestra cuenta y pueden estar fuera de México: DigitalOcean (servidor y base de datos), Cloudflare (archivos), Backblaze (copias de seguridad), Resend (correos), Sentry (registro de errores), Stripe (cobros) y [PROVEEDOR DE FACTURACIÓN]. Stripe también los usa conforme a su propio aviso. Los entregamos a una autoridad solo cuando la ley lo exige. No hacemos otras transferencias.' },
  { title: 'Cómo limitar su uso', text: 'Usa el enlace de baja de los correos promocionales, quita el permiso de ubicación en tu teléfono o escribe a [CORREO].' },
  { title: 'Tus derechos', text: 'Puedes pedir acceso a tus datos, corregirlos, cancelarlos u oponerte a su uso (derechos ARCO), y retirar tu consentimiento. Escribe a [CORREO] con tu nombre, un medio para contestarte, copia de una identificación, y qué derecho quieres ejercer y sobre qué datos. Si actúas por otra persona, agrega el documento que lo acredita. Contestamos en máximo 20 días hábiles y, si procede, lo cumplimos en los 15 días hábiles siguientes. No tiene costo. Si no estás de acuerdo con la respuesta, puedes acudir a la Secretaría Anticorrupción y Buen Gobierno.' },
  { title: 'Cuánto tiempo los guardamos', text: 'Mientras tengas una cuenta. Al cerrarla hay 30 días para arrepentirse; después se borran, y las copias de seguridad desaparecen en otros 30 días como máximo. Por ley conservamos facturas y contabilidad 5 años, y contratos y comprobantes de cobro 10 años.' },
  { title: 'Cookies y datos en tu teléfono', text: 'Usamos solo lo necesario para mantener tu sesión y trabajar sin señal. Al cerrar sesión se borra lo guardado en el teléfono.' },
  { title: 'Seguridad', text: 'Protegemos tus datos con cifrado, permisos por rol y copias de seguridad. Si una vulneración te afecta de forma significativa, te avisaremos de inmediato.' },
  { title: 'Cambios', text: 'Publicaremos los cambios en [ENLACE] y te avisaremos en la app o por correo antes de aplicarlos.' },
];
