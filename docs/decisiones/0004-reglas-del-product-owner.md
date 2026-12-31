# 0004. Reglas que decidió el Product Owner

**Fecha:** 30 de diciembre de 2026. **Estado:** aprobada por el Product Owner.

> Las reglas fiscales, laborales y de privacidad las preparó una IA con las leyes de esa fecha. Sirven para construir y probar. **Antes de cobrar a clientes, deben revisarlas un contador y un abogado titulados.**

## Contexto

Varias historias esperaban una respuesta de negocio. Este documento reúne las decisiones y dice en qué historia se construye cada una. Donde contradiga a una guía, manda este documento hasta que la guía se corrija.

## Operación

| Tema | Decisión | Historia |
| --- | --- | --- |
| Lista de asistencia | Se pide de lunes a sábado. «Todos completos» no cambia lo ya marcado ni incluye a quien descansa o no está disponible | CC-702 |
| Salud de un trabajador | Solo se guarda «No disponible», sin el motivo | CC-702 |
| Hora de entrada y salida | No se pide en la primera versión. La app no dice que la lista cumple con el registro de jornada | CC-707 |
| Gerente | Recibe pedidos, registra uso de equipos y reporta fallas, solo en sus obras | CC-103 |
| Material de más | Un gerente o un Admin decide: entrega repetida, se anula; llegó de más, se suma a la cuenta y al costo; devuelto, sale del inventario y no se paga. Sobre el límite del gerente decide un Admin | CC-1201 |
| Material que sale de una obra | La partida es opcional y se sugiere la de origen. La existencia inicial pregunta si ya está en los gastos de la obra | CC-1202 |
| Renta de herramienta | Periodos completos, con la cuenta visible: 2 semanas × $500 = $1,000 | CC-1301 |
| Bajar un precio | Solo un gerente o un Admin baja el precio de un material | CC-1106 |
| Autorizar un pedido corregido | Si la corrección lo pasa del límite directo, lo autoriza un Admin | CC-1106 |
| Obra cancelada | Muestra lo cobrado, lo gastado, lo que falta cobrar y lo que falta pagar, sin utilidad estimada | CC-605 |
| Ingreso por estimación | No se registra mientras la obra tenga una estimación sin aprobar | CC-604 |
| Cuenta por pagar | Solo un Admin la cancela, si no tiene pagos. El costo se queda en la obra | CC-1105 |
| Trabajos adicionales | Se cobran con una cuenta de tipo «Otro» y no aumentan el contrato. La obra avisa que la utilidad no los suma | CC-906 |

## Prenómina conforme a la ley (CC-807)

Reemplaza la regla de pagar la hora extra con la tarifa capturada. Hasta que esté construida, la app no debe usarse para pagar.

- **Hora extra.** La hora normal es el sueldo por día entre 8. En 2027, las primeras 9 horas de la semana se pagan al menos al doble y las siguientes al menos al triple. La tarifa capturada vale solo si es mayor. La semana va de lunes a domingo y suma todas las obras.
- **Jornada.** Máximo de horas normales por semana: 46 en 2027, 44 en 2028, 42 en 2029 y 40 en 2030.
- **Descanso.** Por cada 6 días trabajados se paga 1. La empresa indica si el sueldo ya lo incluye.
- **Festivos.** Sin trabajar se paga el día. Trabajado se paga el triple en total.
- **Sueldo mínimo.** No se guarda un sueldo menor que el general de su zona; se avisa si es menor que el de su oficio.
- **Sueldo de un día.** Es el que tenía el trabajador ese día, aunque la lista se guarde después de un aumento.
- **Adelantos.** Se descuentan los entregados hasta el último día del periodo. Lo que cubre días ya trabajados se resta completo; lo demás es un préstamo y cada pago descuenta como máximo 30 % de lo que pasa del mínimo.
- **Recibo.** Dice «Antes de impuestos y cuotas. No sustituye la nómina timbrada (CFDI)».

Las cantidades cambian cada año: se guardan en una tabla con fecha de inicio, no en el código.

**Casos de prueba.** Sueldo de $480 por día, descanso aparte, jornada de 8 horas:

| Semana | Total |
| --- | --- |
| 6 días | $3,360 |
| 4 días | $2,240 |
| 6 días y 3 horas extra | $3,720 |
| 6 días y 11 horas extra | $4,800 |
| 6 días, uno festivo trabajado | $4,320 |

José, con $400 por día, 12 días, 1 medio y 6 horas extra, pasa de $5,300 a **$5,600**.

## Impuestos

| Tema | Decisión | Historia |
| --- | --- | --- |
| IVA de la obra | Cada cotización y cada obra guardan su tipo: 16 % o exenta. Exenta no es 0 %. Se propone exenta al construir o ampliar vivienda con mano de obra y materiales | CC-905 |
| IVA del anticipo | Se calcula sobre la estimación menos el anticipo descontado: $37,000 − $11,100 = $25,900, más $4,144 = $30,044 | CC-905 |
| IVA de un gasto | La obra recibe el subtotal solo si cobra IVA, hay factura y el pago lo permite. Si falla una condición, recibe el total | CC-606 |
| Retención de ISR | Se registra junto con el cobro. De una factura de $11,600 del régimen 626 se reciben $11,475 | CC-1007 |
| Régimen fiscal | Se elige de una lista que depende del RFC y se guarda la clave | CC-102 |
| Factura de la suscripción | Un CFDI por cada cobro, en las siguientes 24 horas. Falta elegir el proveedor autorizado | CC-1008 |

## Privacidad y cierre de cuenta

- La persona acepta los términos y el aviso de privacidad en una casilla sin marcar; se guardan versión y fecha (CC-101).
- La constructora es responsable de los datos de sus trabajadores y clientes; ContruControl los trata por su encargo.
- Una cuenta cerrada tiene 30 días para arrepentirse. El borrado sigue apagado hasta que la empresa pueda descargar todo, confirme lo que debe conservar y reciba los avisos de 7 días y de 1 día antes (CC-1405).

## Después del lanzamiento

Entrar con Google (CC-109), hora de entrada y salida (CC-707), domingos y cargas sociales (CC-808), convenios adicionales (CC-906) e IVA de 8 % en la frontera (CC-907).

## Consecuencias

- La prueba de uso diario (CC-1406) espera a CC-807, CC-905, CC-606 y CC-1007.
- La factura de la suscripción (CC-1008) debe estar lista antes de cobrar al primer cliente.
