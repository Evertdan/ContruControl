# 04. Reglas de cálculo

Una sola biblioteca calcula para pantalla, API y PDF. La pantalla puede anticipar el resultado, pero el servidor recalcula y su valor es el que se guarda.

## Redondeo

- Todo importe es un entero en centavos.
- Se redondea al centavo más cercano; la mitad sube.
- Se redondea cada renglón y después se suma. Nunca se redondea solo el total.
- Las cantidades llegan como texto decimal (`"12.5"`) para evitar errores de punto flotante.

## Implementación de referencia

```ts
const SCALE = 1_000_000n;

/** Convierte un decimal en texto a millonésimas enteras. */
export function dec(value: string): bigint {
  const m = /^(\d+)(?:\.(\d{1,6}))?$/.exec(value);
  if (!m) throw new Error('INVALID_DECIMAL');
  return BigInt(m[1]) * SCALE + BigInt((m[2] ?? '').padEnd(6, '0'));
}

/** Divide redondeando al entero más cercano. Solo valores no negativos. */
export function divRound(a: bigint, b: bigint): bigint {
  if (a < 0n || b <= 0n) throw new Error('INVALID_DIVISION');
  return (2n * a + b) / (2n * b);
}

export const mul = (cents: bigint, factor: string): bigint => divRound(cents * dec(factor), SCALE);

const sum = (values: bigint[]): bigint => values.reduce((a, b) => a + b, 0n);
const min = (a: bigint, b: bigint): bigint => (a < b ? a : b);

// ---------- Cotización
/** Lo que el IVA de los materiales suma a cada peso de costo en una obra exenta: 60 % de material con 16 % es "0.096". */
export const materialBurden = (share: string, taxRate: string): string => decimalText(mul(dec(share), taxRate));

export function quote(
  items: { quantity: string; unitCost: bigint }[],
  markup: string,
  taxRate: string,
  targetSubtotal?: bigint,
  burden = '0',
) {
  const lines = items.map((i) => {
    const unitPrice = divRound(i.unitCost * (SCALE + dec(burden)) * (SCALE + dec(markup)), SCALE * SCALE);
    return { unitPrice, cost: mul(i.unitCost, i.quantity), total: mul(unitPrice, i.quantity) };
  });
  const itemsCost = sum(lines.map((l) => l.cost));
  const materialTax = mul(itemsCost, burden);
  const cost = itemsCost + materialTax;
  const itemsTotal = sum(lines.map((l) => l.total));
  const subtotal = targetSubtotal ?? itemsTotal;
  const tax = mul(subtotal, taxRate);
  return { lines, materialTax, cost, itemsTotal, rounding: subtotal - itemsTotal, subtotal, profit: subtotal - cost, tax, total: subtotal + tax };
}

/** Utilidad sobre costo que corresponde a un precio; se trunca a 6 decimales. */
export function markupFromPrice(price: bigint, cost: bigint): string {
  if (cost <= 0n || price < cost) throw new Error('PRICE_BELOW_COST');
  const micro = ((price - cost) * SCALE) / cost;
  return `${micro / SCALE}.${(micro % SCALE).toString().padStart(6, '0')}`;
}

/** Margen sobre venta en puntos base: 2000 = 20.00 %. */
export const marginBp = (price: bigint, cost: bigint): bigint => {
  const profit = price - cost;
  return profit < 0n ? -divRound(-profit * 10_000n, price) : divRound(profit * 10_000n, price);
};

// ---------- Simulador
/** Precio mínimo que alcanza el margen; redondea hacia arriba. */
export function priceForMargin(cost: bigint, margin: string): bigint {
  const rest = SCALE - dec(margin);
  if (rest <= 0n) throw new Error('INVALID_MARGIN');
  return (cost * SCALE + rest - 1n) / rest;
}

/** Costo máximo que respeta el margen; redondea hacia abajo. */
export const maxCostForMargin = (price: bigint, margin: string): bigint => (price * (SCALE - dec(margin))) / SCALE;

// ---------- IVA y pagos
/** Separa un total que ya incluye IVA. */
export function splitTaxIncluded(total: bigint, taxRate: string) {
  const subtotal = divRound(total * SCALE, SCALE + dec(taxRate));
  return { subtotal, tax: total - subtotal };
}

export function advance(contract: bigint, rate: string, taxRate: string) {
  const subtotal = mul(contract, rate);
  const tax = mul(subtotal, taxRate);
  return { subtotal, tax, total: subtotal + tax };
}

/** Parte sin IVA de un pago. `active` son los pagos vigentes de la misma cuenta. */
export function splitPayment(amount: bigint, account: { subtotal: bigint; total: bigint }, active: { amount: bigint; subtotal: bigint }[]) {
  const paid = amount + sum(active.map((p) => p.amount));
  if (amount <= 0n || paid > account.total) throw new Error('PAYMENT_EXCEEDS_BALANCE');
  const pending = divRound(paid * account.subtotal, account.total) - sum(active.map((p) => p.subtotal));
  const subtotal = pending < 0n ? 0n : min(pending, amount);
  return { subtotal, tax: amount - subtotal };
}

/** Importe de un avance parcial. El que completa la cantidad se lleva el resto del renglón. */
export function partialLine(quantity: string, unitPrice: bigint, line: { quantity: string; total: bigint }, previous: { quantity: string; total: bigint }[]): bigint {
  const accumulated = dec(quantity) + sum(previous.map((p) => dec(p.quantity)));
  if (accumulated > dec(line.quantity)) throw new Error('QUANTITY_EXCEEDED');
  const before = sum(previous.map((p) => p.total));
  if (accumulated === dec(line.quantity)) return line.total - before;
  return min(mul(unitPrice, quantity), line.total - before);
}

// ---------- Estimación
export function estimate(subtotal: bigint, rate: string, pendingAdvance: bigint, taxRate: string) {
  const amortization = min(mul(subtotal, rate), pendingAdvance);
  const base = subtotal - amortization;
  const tax = mul(base, taxRate);
  return { amortization, base, tax, total: base + tax };
}

// ---------- Prenómina
export function attendancePay(a: { fraction: '0' | '0.5' | '1'; wage: bigint; overtimeHours: string; overtimeRate: bigint }): bigint {
  return mul(a.wage, a.fraction) + mul(a.overtimeRate, a.overtimeHours);
}

export function payroll(days: Parameters<typeof attendancePay>[0][], requestedDeduction: bigint, advanceBalance: bigint) {
  const gross = sum(days.map(attendancePay));
  const deduction = min(min(requestedDeduction, advanceBalance), gross);
  return { gross, deduction, net: gross - deduction };
}

// ---------- Equipo
export function hourlyCost(e: { monthlyCost: bigint; monthlyHours: string; litersPerHour: string; fuelPrice: bigint; wage: bigint; workHours: string }) {
  const perHour = (cents: bigint, hours: string) => (dec(hours) === 0n ? null : divRound(cents * SCALE, dec(hours)));
  const base = perHour(e.monthlyCost, e.monthlyHours);
  const operator = e.wage === 0n ? 0n : perHour(e.wage, e.workHours);
  const fuel = mul(e.fuelPrice, e.litersPerHour);
  return { base, operator, fuel, total: base === null || operator === null ? null : base + operator + fuel };
}

/** Cargo a la obra por usar un equipo. Operador y combustible llegan por prenómina y gastos. */
export function usageCharge(e: { ownership: 'owned' | 'rented'; base: bigint | null }, hours: string): bigint {
  return e.ownership === 'owned' && e.base !== null ? mul(e.base, hours) : 0n;
}

// ---------- Aprobación de gastos y pedidos
export function requiredApprover(amount: bigint, otherToday: bigint, autoLimit: bigint, managerLimit: bigint): 'none' | 'manager' | 'admin' {
  const accumulated = amount + otherToday;
  return accumulated <= autoLimit ? 'none' : accumulated <= managerLimit ? 'manager' : 'admin';
}
```

## Casos de prueba obligatorios

| Caso | Entrada | Resultado |
| --- | --- | --- |
| Cotización | Costo $425,000; 25 % sobre costo; IVA 16 % | Utilidad $106,250; subtotal $531,250; IVA $85,000; total $616,250 |
| Cotización exenta | Costo $425,000; 60 % de material; 25 % sobre costo | IVA de materiales $40,800; costo $465,800; utilidad $116,450; total $582,250, exento de IVA |
| Margen equivalente | Los mismos valores | 20.00 % sobre venta |
| Simulador | Costo $4,240; precio $5,000 | Margen 15.20 % |
| Precio sugerido | Costo $4,240; margen 25 % | $5,653.34 |
| Costo máximo | Precio $5,000; margen 25 % | $3,750 |
| Estimación | $37,000; amortiza 30 %; pendiente $16,500 | Amortiza $11,100; IVA $4,144; total $30,044 |
| Estimación exenta | $37,000; amortiza 30 %; pendiente $16,500 | Amortiza $11,100; total $25,900, exento de IVA |
| Contrato completo | $100,000; anticipo de 30 %; dos estimaciones de $50,000; IVA 16 % | $34,800 + $40,600 + $40,600 = $116,000 |
| Última estimación | $50,000; pendiente $15,000, con cualquier porcentaje | Amortiza $15,000; IVA $5,600; total $40,600 |
| Tope de anticipo | $37,000; amortiza 30 %; pendiente $5,000 | Amortiza $5,000; total $37,120 |
| Prenómina José, antes de 2027 | 12 días, 1 medio, $400; 6 h extra a $50 | $5,300 |
| Prenómina José, desde 2027 | 12 días, 1 medio, $480 con descanso incluido; 6 h extra al doble, a $120 | $6,720 |
| Prenómina Miguel | 10 días, 3 medios, $350 | $4,025 |
| Adelanto mayor al pago | Bruto $4,025; adelanto $5,000 | Descuenta $4,025; neto $0; quedan $975 |
| Equipo | $250 base + $62.50 operador + $175 combustible | $487.50 por hora |
| Uso de equipo propio | 8 h; base $250 | Carga $2,000 a la obra |
| Uso de equipo rentado | 8 h | Carga $0; el costo es el gasto de la renta |
| Renta de herramienta | 10 días; $500 por semana | 2 semanas × $500 = $1,000 |
| Gasto con factura | Total $9,250; IVA 16 % | Subtotal $7,974.14; IVA $1,275.86 |
| Gasto sin factura | Total $9,250 | Subtotal $9,250; IVA $0 |
| Costo de un gasto | $1,160 con factura y transferencia, obra con 16 % | Carga $1,000 a la obra |
| Costo en obra exenta | $1,160 con factura y transferencia | Carga $1,160 |
| Costo sin factura | $1,160 | Carga $1,160 |
| Bodega a obra exenta | 10 bultos de $185 más IVA | Carga $2,146; a una General, $1,850 |
| Sale con un sobrante sin confirmar | Obra exenta: 4 de $245.44 y 4 de $156.56 más IVA; llegaron 11 y salen los 11 | Se le devuelven $1,865.28 y queda en $0 |
| Sale de una obra exenta | Se le cargaron $2,146 | Se le devuelven $2,146; la que recibe carga $2,146 si es exenta o $1,850 si es General |
| Costo pagado en efectivo | $3,480 con factura | Carga $3,480; con $2,000 exactos cargaría $1,724.14 |
| Combustible en efectivo | $580 con factura | Carga $580 |
| Pago a proveedor en efectivo | Cuenta de $2,320 con factura; $1,000 en efectivo y $1,320 por transferencia | Al recibir carga $2,000; el pago en efectivo suma $137.93 |
| Pago a proveedor sin factura | Cuenta de $116 por transferencia | Al recibir carga $100; el pago suma $16 |
| Anticipo | Contrato $531,250; 50 %; IVA 16 % | Subtotal $265,625; IVA $42,500; total $308,125 |
| Cobro en 3 partes | Cuenta de $100 (subtotal $86.21); pagos de $33.33, $33.33 y $33.34 | Los subtotales suman $86.21 y el IVA $13.79 |
| Cobro con ISR retenido | Cuenta de $11,600 (subtotal $10,000); recibe $11,475 y le retienen $125 | Pagada; ingreso de $11,475: subtotal $9,875 e IVA $1,600 |
| Avance en 3 partes | 1 unidad de $100; avances de 0.3333, 0.3333 y 0.3334 | Los importes suman $100 |
| Simulador a cotización | Costo $4,240; precio $5,000 | Utilidad 0.179245; subtotal fijo $5,000 |
| Precio menor al costo | Costo $5,000; precio $4,240 | `PRICE_BELOW_COST`; se simula, pero no se convierte |
| Equipo sin horas | 0 horas al mes | "Sin datos", no error |
| Aprobación | $1,500 después de otros $1,500 el mismo día | Gerente |

La pantalla del simulador puede mostrar el precio sugerido sin centavos ($5,653), pero al aplicarlo usa $5,653.34; con $5,653 el margen quedaría apenas abajo del 25 %.

## Definiciones de negocio

### Cotización

- **Costo:** suma de costo unitario por cantidad. En una cotización exenta incluye el IVA de los materiales.
- **Utilidad sobre costo:** porcentaje que captura el usuario. Se incluye dentro de cada precio unitario.
- **Margen sobre venta:** utilidad entre subtotal. Solo informativo.
- **Plantilla:** cantidad = fija + por m² × superficie + por nivel × niveles. Al cambiar m² o niveles solo se recalculan renglones que nadie editó a mano.
- **Desde el simulador:** `utilidad = precio / costo − 1`, truncada a 6 decimales, y el precio se guarda en `target_subtotal_cents`. La diferencia por redondeo se imprime como "Ajuste por redondeo" si no es cero.
- **Precio fijo:** cambiar conceptos, cantidades, costos, utilidad o tipo de IVA quita `target_subtotal_cents` y el subtotal vuelve a ser la suma de renglones. La app lo avisa antes de guardar.
- **Precio menor al costo:** el simulador lo muestra con margen negativo, pero no permite convertirlo.
- **Al crear la obra:** el contrato es el subtotal, incluido el ajuste. El ajuste pasa a `projects.rounding_cents`. Un concepto sin partida entra a "General".
- El precio del simulador se considera **sin IVA**.

### Obra

| Indicador | Fórmula |
| --- | --- |
| Avance físico | Σ (cantidad estimada aprobada × precio) ÷ Σ (cantidad presupuestada × precio) |
| Avance financiero | (Cobrado sin IVA + ISR retenido) ÷ contrato sin IVA |
| Costo ejercido | Σ `cost_entries` |
| Comprometido | Pedidos aprobados pendientes de recibir, sin IVA: el total de cada renglón menos lo ya registrado en sus recepciones. En una obra exenta se suma el IVA de lo que falta de cada renglón. Es una previsión: al recibir, ejercido más comprometido puede variar hasta un centavo por renglón del pedido |
| Costo presupuestado | Σ costo de conceptos + Σ `budget_categories.adjustment_cents` |
| Disponible | Costo presupuestado − ejercido − comprometido |
| Flujo | Entradas aprobadas − salidas aprobadas, con IVA |
| Utilidad estimada | Contrato sin IVA − máx(costo presupuestado, ejercido + comprometido) |

La utilidad estimada es una proyección prudente: solo baja cuando el gasto ya rebasa el presupuesto. Se etiqueta "estimada" en toda pantalla y reporte. A la obra solo se carga el sueldo: donde se muestra la utilidad, un aviso dice que no incluye cargas sociales.

Una obra cancelada no tiene utilidad estimada: muestra lo cobrado, lo gastado, lo que falta por cobrar y lo que falta por pagar, con IVA. Los trabajos que se cobran aparte del contrato, con una cuenta de tipo «Otro», no suman a la utilidad estimada, y la obra lo avisa.

Si el costo presupuestado es cero no hay utilidad estimada, ni margen ni costo estimado: las pantallas y el PDF dicen «Sin presupuesto» y la exportación deja la celda vacía.

Un avance que se estima y rechaza el cliente no cuenta. Los gastos pendientes de aprobación se muestran aparte y no afectan los indicadores.

### IVA

- Cada cotización y cada obra guardan su tipo: **General**, con la tasa de la empresa, o **Exenta**. La obra copia el de su cotización. Lo guardado antes de esta regla es General.
- La app propone Exenta si la persona contesta «sí» a las dos preguntas: si es para vivienda y si su empresa construye o amplía con mano de obra y materiales. Con un «no» propone General. La persona decide: una respuesta no cambia el tipo que ya eligió.
- Exenta no es 0 %: su tasa se guarda en cero, pero los documentos dicen «Exento de IVA».
- En una cotización exenta, el IVA de los materiales es costo: costo × parte de material × tasa. Se reparte en el precio de todos los conceptos, y la utilidad se calcula sobre el costo con ese IVA. Al crear la obra pasa a su presupuesto. El cliente no ve la parte de material ni su IVA.
- El tipo solo cambia en borrador: una cotización enviada queda como está.
- Lo que viene del simulador es General; se puede cambiar en el borrador.
- Una IA preparó estas reglas a petición del dueño. **Antes de cobrar a clientes, debe revisarlas un contador titulado** ([decisión 0004](decisiones/0004-reglas-del-product-owner.md)).
- El contrato se guarda **sin IVA**. El presupuesto y el costo solo incluyen el IVA que la empresa no recupera.
- Lo que se cobra y paga se guarda **con IVA** y su desglose.
- En un gasto la persona captura el **total pagado** y si tiene factura. El servidor calcula el resto.
- Un gasto sin factura tiene IVA cero: su costo es el total pagado.
- Con factura, el IVA propuesto sale de separar el total con la tasa de la empresa. Se puede corregir para igualar la factura, por ejemplo si incluye productos con tasa 0 %; debe ser menor al total.
- Un gasto carga a la obra el subtotal solo si se cumplen las tres condiciones; si falla una, carga el total (`core/shared/cost-vat.ts`):
  1. La obra cobra IVA.
  2. Hay factura.
  3. Se pagó con transferencia, cheque o tarjeta. El efectivo solo sirve hasta $2,000 de total, y nunca para combustible.
- Un gasto es combustible si su categoría es «Combustible» o si se registró como carga en la ficha de un equipo; la copia que corrige una carga también cuenta. Las cargas registradas antes de CC-606 siguen en la categoría «Equipos y herramienta». En un pedido lo es el producto marcado como «Es combustible». La app no detecta una compra dividida en varios gastos.
- El movimiento conserva su subtotal y su IVA; lo que cambia es el costo de la obra. Un gasto por autorizar muestra lo que costará. Cancelar devuelve exactamente lo que se cargó, y lo registrado antes de esta regla no cambia.
- Lo que se recibe de un pedido se carga sin IVA en una obra General. Al registrar cada pago al proveedor se suma el IVA **de ese pago** si no se recupera: no hay factura, o se pagó en efectivo y el total de la cuenta pasa de $2,000. En efectivo y hasta $2,000 se suma solo el IVA del combustible de esa cuenta, a las partidas del combustible. Se carga con la fecha del pago y se reparte entre las partidas en proporción al costo de esa entrega, redondeando lo acumulado.
- El límite de $2,000 se mide con el total que tiene la cuenta al registrar el pago, aunque se pague en partes. Cada entrega tiene su cuenta. Lo que se sume después a la cuenta no cambia los pagos ya registrados.
- Decide la marca del producto al registrar cada pago: cambiarla después no cambia lo pagado. Cada pago guarda qué parte de su IVA es de combustible, con cualquier forma de pago, redondeando lo acumulado: al pagar toda la cuenta, las partes suman el IVA exacto del combustible. Si la marca cambia entre dos pagos, el anterior cuenta con la proporción de hoy.
- En una obra Exenta el pago no suma nada, porque la entrega ya cargó su IVA. Una cuenta de bodega tampoco le suma a ninguna obra: el IVA que no se recupera sube el costo de su material. Cancelar el pago devuelve lo que sumó, y los pagos registrados antes de esta regla no cambian.
- Un pago parcial se separa en proporción a su cuenta con `splitPayment`. El último se lleva la diferencia, así que la suma siempre coincide.
- El ISR que retiene el cliente se captura en pesos junto con el cobro; la app no lo calcula. Lo recibido más lo retenido se separa con `splitPayment` y la retención se resta del subtotal, así que el IVA queda completo.
- La retención baja el saldo y deja pagada la cuenta, pero no es ingreso: no suma a lo cobrado ni al flujo, y se muestra aparte. Lo recibido más lo retenido no supera el saldo.
- La cuenta por pagar de una recepción parcial usa `partialLine` por renglón. Su IVA es el del subtotal recibido acumulado menos el ya registrado, para igualar el del pedido al completarlo.

### Anticipos

- Al crear una obra con anticipo mayor a cero se crea una cuenta por cobrar: contrato × porcentaje, más IVA si la obra es General. Vence el día de inicio y se puede ajustar.
- Un anticipo adicional se registra a mano como otra cuenta de tipo `advance`.
- El saldo por amortizar es lo **cobrado** de los anticipos, sin IVA y con el ISR retenido, menos lo ya amortizado.
- El IVA de una estimación es (estimación − anticipo descontado) × la tasa de la obra. En una obra exenta, el anticipo, las estimaciones y todo lo que se cobra van sin IVA, y los documentos dicen «Exento de IVA». Una obra General de una empresa con tasa 0 dice «IVA 0 %».
- La última estimación descuenta todo el anticipo pendiente, sin importar su porcentaje y sin pasar de lo que vale. Es la que llega al contrato: completar un presupuesto que se captura por partes no basta. Si después de ella queda anticipo, la pantalla lo avisa.
- Si se cobra anticipo después de guardar la última, hay que guardarla de nuevo antes de enviarla. Lo que se cobra después de enviarla ya no se descuenta: la app avisa que el cliente pagaría de más y ofrece cancelar esa estimación para hacerla de nuevo, si la obra sigue activa, la estimación no tiene cobros y todavía puede descontar algo. Volver a cobrar un anticipo que ya se descontó, porque el primer cobro no llegó, no da aviso.
- El IVA en el anticipo y en su amortización es un supuesto. Un contador titulado debe revisar estas reglas antes de cobrar a clientes.

### Material

- Lo que llega a una obra desde fuera se le carga una vez: al recibir un pedido, a su precio; al trasladarlo, al último costo. Usarlo ahí no carga nada.
- Lo que se recibe de un pedido en una obra General se carga sin IVA. En una **Exenta** se carga con el IVA del pedido, también lo que llega de más y se confirma: la obra carga lo mismo que se le debe al proveedor por cada entrega. Ese IVA se reparte entre los renglones redondeando lo acumulado, en el orden del pedido, así que la suma siempre coincide. Los costos registrados antes de esta regla no cambian, y al anular se compensa lo que se cargó.
- Lo que llega de más de un pedido no se debe ni se carga hasta que alguien confirma que sí llegó. Entonces se suma cantidad × precio del pedido a la cuenta por pagar de esa entrega, con su IVA, y a la partida del renglón, con la fecha de la entrega.
- Una entrega anulada, por estar registrada dos veces o con otro motivo, no cuenta: ni en lo recibido, ni en lo que se debe, ni en lo comprometido. Su costo se compensa con un `reversal` por renglón, sin quitarle a la obra más de lo que todavía tiene cargado de ese material: lo que ya se le devolvió al sacarlo no se devuelve otra vez. Ese resto se reparte entre los renglones en proporción a lo que cargó cada uno. Lo que llega después se cobra como si nunca se hubiera registrado.
- Lo que estaba de más en otra entrega y, al anular, cabe **entero** en su renglón se debe y se carga como material pedido, sin límite del gerente: el pedido ya estaba autorizado. Una entrega se toma solo si cabe todo lo que tiene por decidir, y primero la que llegó antes. Si algo no cabe, toda espera respuesta; si llegó, se carga completo y solo lo que pasa del pedido cuenta para el límite.
- El material guarda el IVA de su última compra. Al trasladarlo, una obra **Exenta** carga el total y una General, el subtotal. Si su costo se registró antes de esta regla, no se sabe su IVA: se carga sin él, y nada de lo anterior cambia.
- Al pagar una entrega de bodega sin poder recuperar su IVA, ese IVA pasa a ser costo del material para cualquier obra, desde ese momento: precio + IVA por unidad × (IVA perdido en los pagos vigentes ÷ IVA de la cuenta). El IVA perdido del combustible se compara con el IVA del combustible, y solo sube el costo de ese material; el de lo demás, igual. Cancelar el pago lo recalcula. Lo que ya salió de la bodega no cambia, ni un costo que otra entrega ya reemplazó. Una entrega anulada no cuenta para el último costo: vuelve al de la última que sí cuenta, y si no hay otra, el material conserva el que tenía.
- **Límite conocido:** si el material llegó directo a una obra General y al pagarlo se perdió su IVA, la obra lo carga, pero al sacar ese material se le devuelve el último costo sin ese IVA.
- Al escribir a mano el costo de la existencia inicial se pregunta «¿El costo unitario incluye IVA?». Con «sí», una obra Exenta carga lo escrito y una General le quita el IVA; con «no», la Exenta le suma el IVA con la tasa de la empresa.
- Lo que nunca se cargó a una obra no le descuenta costo al salir, y el costo neto de un material en una obra nunca es menor que cero. Primero sale lo cargado; lo demás, como el material de más sin confirmar o lo que aparece en un conteo, no le devuelve nada. Quien lo recibe lo paga al último costo, igual que si viniera de una bodega.
- Si algo se carga cuando ya había salido, como un sobrante que se confirma después o una entrega que se registra tarde, esa parte se compensa en el acto con un `reversal`, en la misma partida y con la misma fecha. Lo que se usó en la obra sí se queda en su costo.
- Lo que sale de una obra General se le devuelve al último costo, en negativo, hasta lo que tenga cargado. A una **Exenta** se le devuelve lo que se le cargó: primero lo último que llegó, porque se supone que usó antes lo más antiguo. Al salir todo queda en cero, y nunca se devuelve más de lo que sigue cargado. Contarlo no cambia ese saldo. La obra que lo recibe carga ese total si también es exenta, o su subtotal si cobra IVA.
- Si una entrega trae varios renglones del mismo material, entran en el orden del pedido: el último renglón es el último que llegó. Así el último costo, lo que se devuelve y el reparto de cada centavo son siempre los mismos. Lo guardado antes de esta regla conserva el orden con el que ya se calculó.
- La partida de donde sale es opcional: se sugiere la última donde se cargó ese material en esa obra. Sin ella queda en «Sin partida».
- Al capturar la existencia inicial en una obra se pregunta «¿Este material ya está en los gastos de la obra?». Si ya está, no se cobra otra vez; si no, se carga cantidad × costo unitario en «Sin partida», con IVA o sin él según la obra, y el costo no puede ser cero. En una bodega no se pregunta.

### Equipo

- El costo por hora completo (equipo, operador y combustible) es informativo: sirve para cotizar.
- A la obra se carga solo el costo base de un equipo **propio**. El operador se carga por prenómina y el combustible por su gasto; sumarlos aquí los duplicaría.
- Un equipo rentado no carga su uso: el costo es el gasto de la renta.
- Uno que se mide en kilómetros también carga por hora: al registrar el uso se escriben las horas que trabajó. Una camioneta de $40,000 al mes y 160 horas, usada 2.5 horas, carga $625.
- Sin horas al mes no hay costo por hora, y el uso no genera cargo.
- Anular un uso le quita a la obra lo mismo que cargó, aunque después haya cambiado el costo del equipo.

### Renta de herramienta

- Se cobran periodos completos: un día, una semana o un mes empezado cuenta entero, y siempre hay al menos uno.
- El periodo termina el mismo día de la semana o del mes en que empezó: del 10 al 17 es una semana; al 18 son dos. Si el mes no tiene ese día, termina en su último día.
- La pantalla propone el total y muestra la cuenta antes de guardar. La persona siempre puede cambiarlo, y lo que escribió no cambia con las fechas.
- Si regresa después de la fecha acordada, se propone un cobro extra por los periodos que pasan de los ya cobrados: ningún día se cobra dos veces. Se puede cambiar o dejar vacío.

### Aprobaciones

- El monto se compara con IVA contra el acumulado del día por persona, obra y tipo (gasto o pedido), sin contar rechazados ni cancelados.
- En gastos, el acumulado suma los de la misma fecha y los capturados el mismo día, cada uno una vez. La copia que corrige un gasto conserva el día en que se capturó el original.
- Un gasto capturado sin red se evalúa al sincronizar, con su fecha de gasto y el día en que llega.
- Nadie aprueba lo que creó, salvo el Admin. Lo que crea un Admin queda aprobado.
- Lo que crea un gerente y supera el límite directo lo aprueba el Admin.
- Confirmar material de más compara el nuevo total del pedido, con IVA y con lo ya confirmado, contra el límite del gerente. Si lo pasa, decide un Admin. En un pedido para bodega decide un Admin desde el límite directo.
- Si un gerente aumenta el pedido de otra persona y ese pedido necesita autorización, la da un Admin, aunque después lo envíe quien lo hizo. Si el total vuelve a lo que era antes del aumento, o a menos, se empieza de nuevo.
- Un pedido con un producto que registró quien lo hizo o lo envía siempre necesita autorización, aunque no pase del límite, hasta que otra persona confirme su precio. Lo confirma al registrar un precio de ese producto o al autorizar un pedido que lo lleva a ese precio o a uno menor. Un Admin no la necesita.
- Al guardar queda escrito quién debe autorizar. Cambiar los límites no reevalúa registros anteriores.

### Prenómina

- Se usa el sueldo guardado en cada asistencia, no el actual.
- Cada día pagado se carga a la obra y partida indicadas en la asistencia. La partida es opcional; sin ella, el costo aparece como "Sin partida" en el reporte y cuenta en el total de la obra.
- El descuento de adelantos nunca deja un neto negativo; el saldo pasa al siguiente periodo, del adelanto más antiguo al más reciente.
- La app no calcula ISR, IMSS ni prestaciones. Por eso el recibo, la prenómina y su exportación dicen «Antes de impuestos y cuotas. No sustituye la nómina timbrada (CFDI)».
- **Días antes de 2027:** la hora extra se paga a la tarifa capturada por la empresa y no se suma descanso.

### Prenómina conforme a la ley, desde 2027

La prenómina paga la hora extra, la semana, el descanso y el festivo con estas reglas en cada día trabajado desde el 1 de enero de 2027 (CC-807). Un periodo puede tener días de antes y de después. Las cantidades de cada año salen de `labor_rules`, con su fecha de inicio.

- **Hora extra:** sueldo por día ÷ 8 × 2 en las primeras horas de la semana (9 en 2027) y × 3 en las demás. La tarifa capturada es opcional y solo cuenta si es mayor. A todos se les pagan. Se redondea el importe, no la hora.
- **Semana:** de lunes a domingo, por fecha, con las horas de todas las obras y las ya pagadas. El día que cruza el límite se divide.
- **Descanso aparte:** lo ganado en días ÷ 6, sin horas extra ni el doble del festivo. Las partes de cada obra suman el total exacto.
- **Lista tardía:** si sube al triple horas ya pagadas al doble, la diferencia se paga una vez, en la prenómina que paga esa lista, con un renglón por día, y se carga a la obra de ese día.
- **Festivo:** sin trabajar, el día. Trabajado, el día más 2 × sueldo × la parte trabajada. Si se trabajó medio día, la otra mitad se paga como festivo sin trabajar. El festivo que marca una obra cuenta en todas las obras de esa persona ese día. Lo no trabajado se paga una vez, lo paga la obra que lo marcó y cuenta para el descanso; el doble no cuenta.
- **Festivo marcado tarde:** si un día ya se pagó como normal y otra obra lo marca festivo, el doble que faltaba se paga una vez, como diferencia. Si se cancela el recibo que pagó un festivo y otra obra también lo había marcado, lo paga esa otra en el siguiente recibo, con su descanso. Mientras otra lista sin pagar diga que ese día se trabajó, no se paga aquí: lo paga esa lista.
- **Avisos de horas:** más de 4 horas extra en un día, más de 4 días con horas extra en la semana, más horas extra que el máximo de la semana (dobles más triples de ese año: 13 en 2027) o más de 12 horas de trabajo en un día. Suman todas las obras, no impiden guardar y no cambian el pago. Un día completo vale las horas de la jornada de la empresa; si ese día no tiene, como casi todos los domingos, vale 8. Un festivo sin trabajar vale 0. En la semana que cruza el año solo cuentan los días desde 2027.
- **Domingo trabajado:** la lista, la semana y la prenómina avisan que lo revise el contador. La app no suma el 25 % ni el pago doble del descanso.
- **Mínimo con descanso incluido:** mínimo × 7 ÷ 6, hacia arriba: $401.60 da $468.54.
- **Adelanto:** al registrarlo se compara con los días trabajados hasta esa fecha que nadie ha pagado y que no respaldan otro adelanto. Hasta ahí es pago a cuenta; el resto es préstamo. Esa división se guarda y no cambia después.
- **A cuenta:** cada prenómina lo descuenta completo hasta lo que ella paga por días trabajados hasta la fecha del adelanto. Un día respalda un solo adelanto, del más antiguo al más reciente. Lo que ya no tiene días sin pagar que lo respalden se descuenta como préstamo, dentro del mismo límite.
- **Préstamo:** cada pago descuenta hasta 30 % × (días + descanso − mínimo de los mismos días), hacia abajo y nunca negativo. El mínimo es el de la zona o el del oficio, el mayor. No cuentan las horas extra ni los días de antes de 2027. Con días de dos años se usa el mínimo más alto.
- **Orden:** primero todo lo que va a cuenta y después los préstamos, cada uno del más antiguo al más reciente. Si se acuerda descontar menos, se respeta ese orden; nunca se descuenta más del límite.
- **Deuda:** los préstamos de un trabajador llegan a 30 días de su sueldo actual. Uno mayor no se registra. También cuenta lo que se dio a cuenta y ya no tiene días sin pagar que lo respalden.
- **Fecha:** un periodo solo descuenta adelantos entregados hasta su último día. Los posteriores siguen pendientes para el siguiente.
- **Adelantos registrados antes de 2027:** se descuentan completos, sin límite ni comparación de fechas, como hasta entonces. Uno registrado desde 2027 sigue las reglas nuevas aunque su fecha sea de 2026; los días de 2026 cuentan con lo que se paga por ellos.

Ejemplo: un oficial gana $3,360.00 en la semana y su mínimo suma $2,811.20. De un préstamo de $1,000.00 se descuentan $164.64 y quedan $835.36.

Ejemplo: gana $3,360.00 del 4 al 9 de enero y recibe $3,360.00 el lunes 11, antes de cobrar. El periodo del 4 al 9 no descuenta nada. El del 11 al 16 descuenta $560.00 del lunes, con su descanso, y $164.64 como préstamo: $724.64. Quedan $2,635.36.

Límite conocido: dos prenóminas de la misma semana pueden descontar juntas un poco más que una sola, si algunos días están por debajo del mínimo del oficio.

Límites de las diferencias:

- Un periodo no se puede cancelar si un recibo posterior ya firmado pagó una diferencia de sus días. Si no está firmado, se cancela primero ese otro periodo.
- Un festivo sin trabajar que ya se pagó no se recupera si después otra obra dice que esa persona sí trabajó.
- El doble de un festivo marcado por error no se recupera si ya se pagó y el recibo está firmado. Antes de la firma se cancela el recibo.
- Un festivo sin trabajar que se paga después aparece en el recibo como festivo, sin decir de qué día ni si es de otra obra.
- Las horas de un periodo cuentan las listas sin pagar de otras obras en esa semana. Si después una de ellas baja sus horas, lo pagado de más no se recupera.
- Una diferencia puede ser de un centavo, por el redondeo al dividir las horas de un día.
- El costo de una diferencia lleva la fecha en que termina el periodo que la pagó, también en la obra que corrige.
- En una semana con más de 9 horas extra, si dos recibos comparten una fecha y uno se cancela y se paga de nuevo, hasta 9 horas pueden pagarse al triple en lugar del doble. Nunca se paga menos.
- Los días de 2027 que se cerraron antes de este cambio no reciben diferencia.

## Validación externa pendiente

Un contador debe confirmar antes de los sprints indicados: hora extra conforme a la Ley Federal del Trabajo (Sprint 8), tipo de IVA de cada obra y su tratamiento en anticipos y amortización (Sprint 9) y acreditamiento de IVA en gastos (Sprint 6).
