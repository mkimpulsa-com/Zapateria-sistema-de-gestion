import JsBarcode from "jsbarcode";

export interface ThermalSalePrintData {
  sale: any;
  settings?: any;
  paperWidth?: "80mm" | "58mm";
}

export interface ThermalCashPrintData {
  movement: any;
  settings?: any;
  paperWidth?: "80mm" | "58mm";
}

export interface ThermalShiftPrintData {
  shift: any;
  settings?: any;
  paperWidth?: "80mm" | "58mm";
  pettyCashMovements?: any[];
}

/**
 * Normaliza y sanea cualquier texto para impresoras térmicas ESC/POS:
 * - Elimina acentos/tildes diacríticas (ó -> o, í -> i, etc.)
 * - Convierte la ñ/Ñ en n/N
 * - Reemplaza espacios de no separación (\\u00A0) por espacio ASCII estándar (evita caracteres extraños como 'ù' o '¿')
 * - Reemplaza guiones largos (—, –) y puntos medios (·) por guión estándar (-)
 * - Reemplaza viñetas (•, ●) por asterisco (*)
 * - Reemplaza comillas tipográficas por comillas ASCII
 */
export function cleanThermalText(str: any): string {
  if (str === null || str === undefined) return "";
  return String(str)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "") // quita tildes
    .replace(/[ñ]/g, "n")
    .replace(/[Ñ]/g, "N")
    .replace(/\u00A0/g, " ") // espacio indivisible a espacio simple
    .replace(/[—–]/g, "-")
    .replace(/[•●▪]/g, "*")
    .replace(/·/g, "-")
    .replace(/°/g, ".")
    .replace(/[«»“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[¡]/g, "")
    .replace(/[¿]/g, "")
    .trim();
}

/**
 * Formatea un monto monetario para impresora térmica asegurando caracteres 100% compatibles
 */
export function thermalMoney(value: number | string | null | undefined, curr: string = "ARS"): string {
  const n = Number(value || 0);
  const formatted = n.toLocaleString("es-AR", {
    minimumFractionDigits: curr === "ARS" ? 0 : 2,
    maximumFractionDigits: curr === "ARS" ? 0 : 2,
  }).replace(/\u00A0/g, " ");

  const symbol = curr === "USD" ? "US$" : (curr === "BRL" ? "R$" : "$");
  return `${symbol} ${formatted}`;
}

const dateFmt = (value?: string) => {
  if (!value) return "-";
  try {
    const d = new Date(value);
    return new Intl.DateTimeFormat("es-AR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    }).format(d);
  } catch {
    return cleanThermalText(value);
  }
};

const timeFmt = (value?: string) => {
  if (!value) return "";
  try {
    const d = new Date(value);
    return new Intl.DateTimeFormat("es-AR", {
      hour: "2-digit",
      minute: "2-digit",
    }).format(d);
  } catch {
    return "";
  }
};

/**
 * Genera un código de barra en formato base64 usando JsBarcode sobre un canvas temporal
 */
function generateBarcodeBase64(value: string): string {
  if (typeof document === "undefined" || !value) return "";
  try {
    const canvas = document.createElement("canvas");
    JsBarcode(canvas, String(value).trim(), {
      format: "CODE128",
      width: 1.5,
      height: 32,
      displayValue: true,
      fontSize: 10,
      margin: 4,
      background: "#ffffff",
      lineColor: "#000000",
    });
    return canvas.toDataURL("image/png");
  } catch (err) {
    console.warn("No se pudo generar el código de barra para el ticket térmico:", err);
    return "";
  }
}

/**
 * Imprime un ticket térmico de venta discreto, limpio y profesional
 */
export function printSaleThermalTicket({ sale, settings = {}, paperWidth = "80mm" }: ThermalSalePrintData) {
  if (typeof window === "undefined" || !sale) return;

  const rawBusinessName = settings.business_name || "CR BAZAR";
  const businessName = cleanThermalText(rawBusinessName).toUpperCase();
  const branchName = cleanThermalText(settings.branch_name || "");
  const address = cleanThermalText(settings.address || "");
  const phone = cleanThermalText(settings.phone || settings.whatsapp || "");
  const receiptNo = cleanThermalText(sale.receipt_no || "TICKET");

  const curr = (sale.currency || settings.currency || "ARS") as "ARS" | "BRL" | "USD";
  const items: any[] = Array.isArray(sale.items) ? sale.items : [];
  const brlRate = Number(sale.exchange_rate_ars || sale.exchange_rate) || 250;
  const usdRate = Number(sale.exchange_rate_usd) || 5.70;

  const resolvedItems = items.map((item) => {
    const qty = Number(item.quantity || 1);
    const rawUnitPrice = Number(item.unit_price || 0);
    const rawTotal = Number(item.total || (qty * rawUnitPrice));
    let itemTotal = rawTotal;
    let unitPrice = rawUnitPrice;

    if (curr === "BRL") {
      itemTotal = item.total_brl !== undefined
        ? Number(item.total_brl)
        : (rawTotal > 0 && brlRate > 0 ? Math.round((rawTotal / brlRate) * 100) / 100 : rawTotal);
      unitPrice = item.unit_price_brl !== undefined
        ? Number(item.unit_price_brl)
        : (rawUnitPrice > 0 && brlRate > 0 ? Math.round((rawUnitPrice / brlRate) * 100) / 100 : (qty > 0 ? Math.round((itemTotal / qty) * 100) / 100 : rawUnitPrice));
    } else if (curr === "USD") {
      itemTotal = item.total_usd !== undefined
        ? Number(item.total_usd)
        : (rawTotal > 0 && brlRate > 0 && usdRate > 0 ? Math.round((rawTotal / (brlRate * usdRate)) * 100) / 100 : rawTotal);
      unitPrice = item.unit_price_usd !== undefined
        ? Number(item.unit_price_usd)
        : (rawUnitPrice > 0 && brlRate > 0 && usdRate > 0 ? Math.round((rawUnitPrice / (brlRate * usdRate)) * 100) / 100 : (qty > 0 ? Math.round((itemTotal / qty) * 100) / 100 : rawUnitPrice));
    } else {
      itemTotal = item.total_ars !== undefined ? Number(item.total_ars) : rawTotal;
      unitPrice = item.unit_price_ars !== undefined ? Number(item.unit_price_ars) : rawUnitPrice;
    }

    return {
      ...item,
      qty,
      unitPrice,
      itemTotal,
    };
  });
  const totalUnits = resolvedItems.reduce((acc, it) => acc + it.qty, 0);
  const itemsSum = resolvedItems.reduce((sum, it) => sum + it.itemTotal, 0);

  // Resolver total real según la moneda de la venta y asegurar compatibilidad con ventas existentes
  let total = Number(sale.total || 0);
  if (curr === "ARS" && sale.total_ars !== undefined) {
    total = Number(sale.total_ars);
  } else if (curr === "USD" && sale.total_usd !== undefined) {
    total = Number(sale.total_usd);
  } else if (curr === "BRL" && sale.total_brl !== undefined) {
    total = Number(sale.total_brl);
  } else if (curr === "ARS" && itemsSum > 0 && total > 0 && itemsSum >= total * 5) {
    total = Math.max(0, itemsSum - Number(sale.discount || 0) + Number(sale.additional_charge || 0));
  }

  const discount = curr === "BRL"
    ? (sale.discount_brl !== undefined ? Number(sale.discount_brl) : (sale.discount && Number(sale.discount) > total * 2 ? Math.round((Number(sale.discount) / brlRate) * 100) / 100 : Number(sale.discount || 0)))
    : curr === "USD"
    ? (sale.discount_usd !== undefined ? Number(sale.discount_usd) : (sale.discount && Number(sale.discount) > total * 2 ? Math.round((Number(sale.discount) / (brlRate * usdRate)) * 100) / 100 : Number(sale.discount || 0)))
    : Number(sale.discount_ars || sale.discount || 0);

  const additionalCharge = curr === "BRL"
    ? (sale.additional_charge_brl !== undefined ? Number(sale.additional_charge_brl) : (sale.additional_charge && Number(sale.additional_charge) > total * 2 ? Math.round((Number(sale.additional_charge) / brlRate) * 100) / 100 : Number(sale.additional_charge || 0)))
    : curr === "USD"
    ? (sale.additional_charge_usd !== undefined ? Number(sale.additional_charge_usd) : (sale.additional_charge && Number(sale.additional_charge) > total * 2 ? Math.round((Number(sale.additional_charge) / (brlRate * usdRate)) * 100) / 100 : Number(sale.additional_charge || 0)))
    : Number(sale.additional_charge_ars || sale.additional_charge || 0);

  const subtotal = curr === "BRL"
    ? (sale.subtotal_brl !== undefined ? Number(sale.subtotal_brl) : (sale.subtotal && Number(sale.subtotal) > total * 2 ? Math.round((Number(sale.subtotal) / brlRate) * 100) / 100 : (itemsSum > 0 ? itemsSum : total)))
    : curr === "USD"
    ? (sale.subtotal_usd !== undefined ? Number(sale.subtotal_usd) : (sale.subtotal && Number(sale.subtotal) > total * 2 ? Math.round((Number(sale.subtotal) / (brlRate * usdRate)) * 100) / 100 : (itemsSum > 0 ? itemsSum : total)))
    : Number(sale.subtotal_ars || sale.subtotal || total);

  let paidAmount = Number(sale.paid_amount !== undefined ? sale.paid_amount : total);
  if (curr === "ARS" && sale.paid_amount_ars !== undefined) {
    paidAmount = Number(sale.paid_amount_ars);
  } else if (curr === "USD" && sale.paid_amount_usd !== undefined) {
    paidAmount = Number(sale.paid_amount_usd);
  } else if (curr === "BRL" && sale.paid_amount_brl !== undefined) {
    paidAmount = Number(sale.paid_amount_brl);
  }

  const debtAmount = Math.max(0, total - paidAmount);
  const rawPayment = sale.payment_method || "Efectivo";
  const paymentMethod = cleanThermalText(rawPayment);

  const rawCustomerName = sale.customer_name && sale.customer_name !== "Consumidor final" && sale.customer_name !== "Consumidor Final"
    ? sale.customer_name
    : "Consumidor Final";
  const customerName = cleanThermalText(rawCustomerName);
  const customerDoc = sale.customer_document ? cleanThermalText(String(sale.customer_document).trim()) : "";
  const cashierName = sale.cashier_name ? cleanThermalText(sale.cashier_name) : "";

  const barcodeImg = generateBarcodeBase64(receiptNo);
  const is58mm = paperWidth === "58mm";

  const printHtml = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <title>Ticket - ${receiptNo}</title>
  <style>
    @page {
      size: ${is58mm ? "58mm auto" : "80mm auto"};
      margin: 0mm;
    }
    *, *::before, *::after {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    body {
      margin: 0;
      padding: ${is58mm ? "2mm 2mm 6mm 2mm" : "3mm 4mm 8mm 4mm"};
      width: ${is58mm ? "54mm" : "74mm"};
      max-width: 100%;
      background: #ffffff;
      color: #000000;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Courier New", monospace, sans-serif;
      font-size: ${is58mm ? "11px" : "12px"};
      line-height: 1.25;
      text-align: left;
    }
    .text-center { text-align: center; }
    .text-right { text-align: right; }
    .font-bold { font-weight: bold; }

    .divider {
      border-top: 1px dashed #000000;
      margin: 4px 0;
    }
    .divider-double {
      border-top: 2px solid #000000;
      margin: 5px 0;
    }

    /* Encabezado */
    .brand-title {
      font-size: ${is58mm ? "14px" : "16px"};
      font-weight: 900;
      letter-spacing: 0.5px;
      margin-bottom: 2px;
      text-transform: uppercase;
    }
    .brand-subtitle {
      font-size: ${is58mm ? "9.5px" : "11px"};
      font-weight: normal;
      margin-bottom: 2px;
    }
    .brand-info {
      font-size: ${is58mm ? "9px" : "10px"};
      margin-bottom: 2px;
    }

    /* Metadatos */
    .meta-row {
      display: flex;
      justify-content: space-between;
      font-size: ${is58mm ? "9.5px" : "11px"};
      margin: 1.5px 0;
    }

    /* Tabla de artículos */
    .items-header {
      display: flex;
      justify-content: space-between;
      font-weight: bold;
      font-size: ${is58mm ? "9.5px" : "10.5px"};
      padding-bottom: 2px;
      border-bottom: 1px dashed #000000;
      margin-bottom: 3px;
    }
    .item-block {
      margin-bottom: 3px;
    }
    .item-main {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      font-size: ${is58mm ? "10px" : "11.5px"};
    }
    .col-qty {
      width: ${is58mm ? "20px" : "26px"};
      flex-shrink: 0;
      font-weight: bold;
    }
    .col-desc {
      flex: 1;
      padding: 0 4px;
      word-break: break-word;
    }
    .col-tot {
      width: ${is58mm ? "55px" : "70px"};
      text-align: right;
      flex-shrink: 0;
      font-weight: bold;
      white-space: nowrap;
    }
    .item-desc {
      font-size: ${is58mm ? "8.5px" : "9.5px"};
      padding-left: ${is58mm ? "20px" : "26px"};
      color: #333333;
    }

    /* Totales */
    .totals-block {
      margin: 4px 0;
      font-size: ${is58mm ? "10px" : "11.5px"};
    }
    .total-row {
      display: flex;
      justify-content: space-between;
      margin: 1.5px 0;
    }
    .grand-total {
      display: flex;
      justify-content: space-between;
      font-size: ${is58mm ? "13px" : "15px"};
      font-weight: 900;
      padding: 3px 0;
      border-top: 1px solid #000000;
      border-bottom: 1px solid #000000;
      margin: 4px 0;
    }

    /* Pie de ticket */
    .footer-block {
      text-align: center;
      margin-top: 6px;
      font-size: ${is58mm ? "9px" : "10px"};
      line-height: 1.35;
    }
    .footer-highlight {
      font-weight: bold;
      font-size: ${is58mm ? "10px" : "11px"};
      margin-bottom: 2px;
    }
    .barcode-container {
      margin-top: 6px;
      text-align: center;
    }
    .barcode-container img {
      max-width: ${is58mm ? "46mm" : "56mm"};
      height: auto;
    }

    /* Espacio de corte */
    .cut-feed {
      height: 12mm;
    }
  </style>
</head>
<body>
  <!-- Encabezado del Local -->
  <div class="text-center">
    <div class="brand-title">${businessName}</div>
    ${branchName ? `<div class="brand-subtitle">${branchName}</div>` : ""}
    ${address ? `<div class="brand-info">${address}</div>` : ""}
    ${phone ? `<div class="brand-info">Tel: ${phone}</div>` : ""}
  </div>

  <div class="divider"></div>

  <!-- Información de la Venta -->
  <div class="meta-row">
    <span><strong>Ticket:</strong> ${receiptNo}</span>
    <span><strong>${dateFmt(sale.created_at)}</strong> ${timeFmt(sale.created_at)}</span>
  </div>
  <div class="meta-row">
    <span>Cliente: ${customerName}</span>
    ${customerDoc ? `<span>Doc: ${customerDoc}</span>` : ""}
  </div>
  ${cashierName ? `<div class="meta-row"><span>Atendido por: ${cashierName}</span></div>` : ""}

  <div class="divider"></div>

  <!-- Detalle de Productos -->
  <div class="items-header">
    <span class="col-qty">CANT</span>
    <span class="col-desc">DESCRIPCION</span>
    <span class="col-tot">TOTAL</span>
  </div>

  ${resolvedItems.map((item) => {
    const qty = item.qty;
    const unitPrice = item.unitPrice;
    const itemTotal = item.itemTotal;
    const name = cleanThermalText(item.name || "Articulo");
    const size = cleanThermalText(item.size || "");
    const sku = cleanThermalText(item.sku || "");

    const extraDetails = [
      size && !["Unico", "General", "Estandar"].includes(size) ? `Var: ${size}` : null,
      sku ? `Cod: ${sku}` : null,
      qty > 1 ? `(${qty} x ${thermalMoney(unitPrice, curr)})` : null,
    ].filter(Boolean).join(" - ");

    return `
      <div class="item-block">
        <div class="item-main">
          <span class="col-qty">${qty}</span>
          <span class="col-desc font-bold">${name}</span>
          <span class="col-tot font-bold">${thermalMoney(itemTotal, curr)}</span>
        </div>
        ${extraDetails ? `<div class="item-desc">${extraDetails}</div>` : ""}
      </div>
    `;
  }).join("")}

  <div class="divider"></div>

  <!-- Totales y Pago -->
  <div class="totals-block">
    <div class="meta-row">
      <span>Total de articulos:</span>
      <span>${totalUnits} ${totalUnits === 1 ? "unidad" : "unidades"}</span>
    </div>

    ${discount > 0 ? `
      <div class="total-row">
        <span>Subtotal:</span>
        <span>${thermalMoney(subtotal, curr)}</span>
      </div>
      <div class="total-row">
        <span>Descuento${sale.discount_percent ? ` (${sale.discount_percent}%)` : ""}:</span>
        <span>-${thermalMoney(discount, curr)}</span>
      </div>
    ` : ""}

    ${additionalCharge > 0 ? `
      <div class="total-row">
        <span>Cargo Adicional:</span>
        <span>+${thermalMoney(additionalCharge, curr)}</span>
      </div>
    ` : ""}

    <div class="grand-total">
      <span>TOTAL:</span>
      <span>${thermalMoney(total, curr)}</span>
    </div>

    <div class="total-row">
      <span>Medio de pago:</span>
      <span><strong>${paymentMethod}</strong></span>
    </div>

    ${sale.is_split_ars_payment ? `
      <div class="total-row" style="padding-left: 6px; font-size: 0.9em;"><span>· Tramo Efectivo:</span><span>${thermalMoney(sale.split_cash_ars || 0, "ARS")}</span></div>
      <div class="total-row" style="padding-left: 6px; font-size: 0.9em;"><span>· Tramo ${cleanThermalText(sale.split_transfer_method || "Transferencia")}:</span><span>${thermalMoney(sale.split_transfer_ars || 0, "ARS")}</span></div>
    ` : sale.is_split_payment ? `
      ${Number(sale.split_ars || 0) > 0 ? `<div class="total-row" style="padding-left: 6px; font-size: 0.9em;"><span>· Abonado ARS (${cleanThermalText(sale.split_ars_method || "Efectivo")}):</span><span>${thermalMoney(sale.split_ars, "ARS")}</span></div>` : ""}
      ${Number(sale.split_brl || 0) > 0 ? `<div class="total-row" style="padding-left: 6px; font-size: 0.9em;"><span>· Abonado BRL (${cleanThermalText(sale.split_brl_method || "Efectivo")}):</span><span>${thermalMoney(sale.split_brl, "BRL")}</span></div>` : ""}
    ` : ""}

    ${debtAmount > 0 ? `
      <div class="total-row" style="color: #000; font-weight: bold;">
        <span>Monto abonado:</span>
        <span>${thermalMoney(paidAmount, curr)}</span>
      </div>
      <div class="total-row" style="font-weight: 900;">
        <span>SALDO PENDIENTE:</span>
        <span>${thermalMoney(debtAmount, curr)}</span>
      </div>
      <div style="margin-top: 15px; text-align: center;">
        <div style="border-top: 1px dashed #000; width: 80%; margin: 0 auto 3px auto;"></div>
        <div style="font-size: 9px;">Firma del cliente (Conforme saldo)</div>
      </div>
    ` : `
      <div class="total-row">
        <span>Estado:</span>
        <span><strong>PAGADO TOTAL</strong></span>
      </div>
    `}
  </div>

  <div class="divider-double"></div>

  <!-- Mensaje de Despedida Discreto -->
  <div class="footer-block">
    <div class="footer-highlight">GRACIAS POR SU COMPRA</div>
    <div>Cambios dentro de los 7 dias</div>
    <div>presentando este comprobante.</div>
  </div>

  ${barcodeImg ? `
    <div class="barcode-container">
      <img src="${barcodeImg}" alt="${receiptNo}" />
    </div>
  ` : ""}

  <!-- Espacio para corte de papel -->
  <div class="cut-feed"></div>
</body>
</html>`;

  executeThermalPrint(printHtml, receiptNo);
}

/**
 * Imprime el ticket térmico de Cierre y Arqueo Z de Caja (Turno)
 */
export function printShiftCloseThermalTicket({ shift, settings = {}, paperWidth = "80mm", pettyCashMovements = [] }: ThermalShiftPrintData) {
  if (typeof window === "undefined" || !shift) return;

  const rawBusinessName = settings.business_name || "CR BAZAR";
  const businessName = cleanThermalText(rawBusinessName).toUpperCase();
  const branchName = cleanThermalText(settings.branch_name || "");
  const shiftNumber = shift.shift_number || 1;
  const is58mm = paperWidth === "58mm";

  const initialCash = Number(shift.initial_cash || 0);
  const cashSales = Number(shift.cash_sales || 0);
  const otherSales = Number(shift.other_sales || 0);
  const totalSales = Number(shift.total_sales || (cashSales + otherSales));
  const salesCount = Number(shift.sales_count || 0);
  const cashIncomes = Number(shift.cash_incomes || 0);
  const debtPaymentsCash = Number(shift.debt_payments_cash || 0);
  const debtPaymentsOther = Number(shift.debt_payments_other || 0);
  const debtPaymentsList: any[] = Array.isArray(shift.debt_payments_list) ? shift.debt_payments_list : [];
  const otherCashIncomes = Math.max(0, cashIncomes - debtPaymentsCash);
  const cashExpenses = Number(shift.cash_expenses || 0);
  const expectedCash = Number(shift.expected_cash || 0);
  const actualCash = Number(shift.actual_cash !== undefined ? shift.actual_cash : expectedCash);
  const difference = Number(shift.difference !== undefined ? shift.difference : (actualCash - expectedCash));
  const withdrawnCash = Number(shift.withdrawn_cash || 0);
  const retainedCash = Number(shift.retained_cash !== undefined ? shift.retained_cash : (actualCash - withdrawnCash));

  // Datos de Caja Chica en este turno (snapshot del cierre o cálculo por ventana temporal)
  const openTime = shift.opened_at ? String(shift.opened_at) : "";
  const closeTime = shift.closed_at ? String(shift.closed_at) : "";
  const fallbackPettyMoves = (pettyCashMovements || []).filter((m: any) => {
    if (!openTime) return false;
    const t = String(m.created_at || "");
    return closeTime ? (t >= openTime && t <= closeTime) : (t >= openTime);
  });
  const pettyInArs = shift.petty_cash_incomes_ars !== undefined
    ? Number(shift.petty_cash_incomes_ars)
    : fallbackPettyMoves.filter((m: any) => (m.currency || "ARS") === "ARS" && m.type === "ingreso").reduce((s: number, m: any) => s + Number(m.amount || 0), 0);
  const pettyOutArs = shift.petty_cash_expenses_ars !== undefined
    ? Number(shift.petty_cash_expenses_ars)
    : fallbackPettyMoves.filter((m: any) => (m.currency || "ARS") === "ARS" && m.type !== "ingreso").reduce((s: number, m: any) => s + Number(m.amount || 0), 0);
  const pettyInBrl = shift.petty_cash_incomes_brl !== undefined
    ? Number(shift.petty_cash_incomes_brl)
    : fallbackPettyMoves.filter((m: any) => m.currency === "BRL" && m.type === "ingreso").reduce((s: number, m: any) => s + Number(m.amount || 0), 0);
  const pettyOutBrl = shift.petty_cash_expenses_brl !== undefined
    ? Number(shift.petty_cash_expenses_brl)
    : fallbackPettyMoves.filter((m: any) => m.currency === "BRL" && m.type !== "ingreso").reduce((s: number, m: any) => s + Number(m.amount || 0), 0);
  const pettyBalArs = shift.petty_cash_balance_ars !== undefined
    ? Number(shift.petty_cash_balance_ars)
    : (pettyCashMovements || []).filter((m: any) => (m.currency || "ARS") === "ARS").reduce((s: number, m: any) => s + (m.type === "ingreso" ? Number(m.amount || 0) : -Number(m.amount || 0)), 0);
  const pettyBalBrl = shift.petty_cash_balance_brl !== undefined
    ? Number(shift.petty_cash_balance_brl)
    : (pettyCashMovements || []).filter((m: any) => m.currency === "BRL").reduce((s: number, m: any) => s + (m.type === "ingreso" ? Number(m.amount || 0) : -Number(m.amount || 0)), 0);
  const hasPettyData = pettyInArs > 0 || pettyOutArs > 0 || pettyInBrl > 0 || pettyOutBrl > 0 || pettyBalArs !== 0 || pettyBalBrl !== 0 || shift.petty_cash_balance_ars !== undefined;

  const diffLabel = difference === 0 
    ? "EXACTA ($ 0)" 
    : difference > 0 
      ? `SOBRANTE (+${thermalMoney(difference, "ARS")})` 
      : `FALTANTE (-${thermalMoney(Math.abs(difference), "ARS")})`;

  const openedByName = cleanThermalText(shift.opened_by_name || "Administrador");
  const closedByName = cleanThermalText(shift.closed_by_name || "Administrador");

  const printHtml = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <title>Cierre de Caja - Turno #${shiftNumber}</title>
  <style>
    @page {
      size: ${is58mm ? "58mm auto" : "80mm auto"};
      margin: 0mm;
    }
    *, *::before, *::after {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    body {
      margin: 0;
      padding: ${is58mm ? "2mm 2mm 6mm 2mm" : "3mm 4mm 8mm 4mm"};
      width: ${is58mm ? "54mm" : "74mm"};
      max-width: 100%;
      background: #ffffff;
      color: #000000;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Courier New", monospace, sans-serif;
      font-size: ${is58mm ? "10.5px" : "11.5px"};
      line-height: 1.25;
    }
    .text-center { text-align: center; }
    .text-right { text-align: right; }
    .font-bold { font-weight: bold; }
    .divider { border-top: 1px dashed #000000; margin: 4px 0; }
    .divider-double { border-top: 2px solid #000000; margin: 5px 0; }
    .row { display: flex; justify-content: space-between; margin: 1.5px 0; }
    .title {
      font-size: ${is58mm ? "13px" : "15px"};
      font-weight: 900;
      text-transform: uppercase;
      margin-bottom: 2px;
    }
    .subtitle {
      font-size: ${is58mm ? "10.5px" : "12px"};
      font-weight: bold;
      margin-top: 2px;
    }
    .highlight-box {
      border: 1px solid #000;
      padding: 4px;
      margin: 4px 0;
    }
    .grand-row {
      display: flex;
      justify-content: space-between;
      font-size: ${is58mm ? "12px" : "13.5px"};
      font-weight: 900;
      border-top: 1px solid #000;
      border-bottom: 1px solid #000;
      padding: 2.5px 0;
      margin: 3px 0;
    }
    .cut-feed { height: 12mm; }
  </style>
</head>
<body>
  <div class="text-center">
    <div class="title">${businessName}</div>
    ${branchName ? `<div>${branchName}</div>` : ""}
    <div class="subtitle">CIERRE Y ARQUEO DE CAJA</div>
    <div class="font-bold">TURNO N. ${shiftNumber}</div>
  </div>

  <div class="divider"></div>

  <div class="row">
    <span>Apertura:</span>
    <span>${dateFmt(shift.opened_at)} ${timeFmt(shift.opened_at)}</span>
  </div>
  <div class="row">
    <span>Abierto por:</span>
    <span><strong>${openedByName}</strong></span>
  </div>

  <div class="row" style="margin-top: 3px;">
    <span>Cierre:</span>
    <span>${dateFmt(shift.closed_at)} ${timeFmt(shift.closed_at)}</span>
  </div>
  <div class="row">
    <span>Cerrado por:</span>
    <span><strong>${closedByName}</strong></span>
  </div>

  <div class="divider"></div>

  <!-- MOVIMIENTOS EN EFECTIVO -->
  <div class="font-bold text-center" style="margin: 2px 0;">CONTROL DE EFECTIVO (CAJON)</div>

  <div class="row">
    <span>(+) Fondo Inicial de Caja:</span>
    <span>${thermalMoney(initialCash, "ARS")}</span>
  </div>
  ${(shift.initial_cash_brl > 0) ? `
    ${shift.initial_cash_ars > 0 ? `<div class="row" style="padding-left: 8px; font-size: 0.9em; color: #444;"><span>· ARS:</span><span>${thermalMoney(shift.initial_cash_ars, "ARS")}</span></div>` : ""}
    ${shift.initial_cash_brl > 0 ? `<div class="row" style="padding-left: 8px; font-size: 0.9em; color: #444;"><span>· BRL:</span><span>${thermalMoney(shift.initial_cash_brl, "BRL")}</span></div>` : ""}
  ` : ""}
  <div class="row">
    <span>(+) Ventas en Efectivo (${salesCount}):</span>
    <span>${thermalMoney(cashSales, "ARS")}</span>
  </div>
  ${(shift.cash_sales_brl > 0) ? `
    ${shift.cash_sales_ars > 0 ? `<div class="row" style="padding-left: 8px; font-size: 0.9em; color: #444;"><span>· Ventas ARS:</span><span>${thermalMoney(shift.cash_sales_ars, "ARS")}</span></div>` : ""}
    ${shift.cash_sales_brl > 0 ? `<div class="row" style="padding-left: 8px; font-size: 0.9em; color: #444;"><span>· Ventas BRL:</span><span>${thermalMoney(shift.cash_sales_brl, "BRL")}</span></div>` : ""}
  ` : ""}
  ${debtPaymentsCash > 0 ? `
    <div class="row">
      <span>(+) Cobros Deudas (Efectivo):</span>
      <span>+${thermalMoney(debtPaymentsCash, "ARS")}</span>
    </div>
  ` : ""}
  ${otherCashIncomes > 0 ? `
    <div class="row">
      <span>(+) Otros Ingresos / Aportes:</span>
      <span>+${thermalMoney(otherCashIncomes, "ARS")}</span>
    </div>
  ` : ""}
  ${debtPaymentsOther > 0 ? `
    <div class="row" style="font-size: 0.92em; color: #333;">
      <span>(+) Cobros Deudas (Digital/Transf):</span>
      <span>+${thermalMoney(debtPaymentsOther, "ARS")}</span>
    </div>
  ` : ""}
  ${debtPaymentsList.length > 0 ? `
    <div style="margin: 3px 0; padding-left: 6px; font-size: 0.88em; border-left: 1px dashed #666;">
      ${debtPaymentsList.map((d: any) => `
        <div class="row">
          <span>· ${String(d.customer_name || d.debt_payment_kind || "Cobro").replace(/[<>&]/g, "")} (${String(d.payment_method || "Efectivo").replace(/[<>&]/g, "")})</span>
          <span>+${thermalMoney(Number(d.amount || 0), "ARS")}</span>
        </div>
      `).join("")}
    </div>
  ` : ""}
  ${cashExpenses > 0 ? `
    <div class="row">
      <span>(-) Retiros / Gastos Caja:</span>
      <span>-${thermalMoney(cashExpenses, "ARS")}</span>
    </div>
  ` : ""}

  <div class="divider"></div>

  <div class="row font-bold">
    <span>EFECTIVO ESPERADO:</span>
    <span>${thermalMoney(expectedCash, "ARS")}</span>
  </div>
  <div class="row font-bold" style="font-size: ${is58mm ? "11.5px" : "13px"};">
    <span>EFECTIVO REAL CONTADO:</span>
    <span>${thermalMoney(actualCash, "ARS")}</span>
  </div>

  <div class="highlight-box">
    <div class="row font-bold">
      <span>DIFERENCIA:</span>
      <span>${diffLabel}</span>
    </div>
  </div>

  <div class="divider"></div>

  <!-- DESTINO DE FONDOS -->
  <div class="font-bold text-center" style="margin: 2px 0;">DESTINO DEL EFECTIVO</div>
  <div class="row">
    <span>Retiro / Entrega Tesoreria:</span>
    <span><strong>${thermalMoney(withdrawnCash, "ARS")}</strong></span>
  </div>
  <div class="row">
    <span>Queda en Cajon (Sig. Turno):</span>
    <span><strong>${thermalMoney(retainedCash, "ARS")}</strong></span>
  </div>
  ${(shift.retained_cash_brl > 0) ? `
    ${shift.retained_cash_ars !== undefined ? `<div class="row" style="padding-left: 8px; font-size: 0.9em; color: #444;"><span>· ARS:</span><span>${thermalMoney(shift.retained_cash_ars, "ARS")}</span></div>` : ""}
    ${shift.retained_cash_brl > 0 ? `<div class="row" style="padding-left: 8px; font-size: 0.9em; color: #444;"><span>· BRL:</span><span>${thermalMoney(shift.retained_cash_brl, "BRL")}</span></div>` : ""}
  ` : ""}

  <div class="divider"></div>

  <!-- OTROS MEDIOS DE PAGO -->
  <div class="font-bold text-center" style="margin: 2px 0;">TOTAL FACTURADO DEL TURNO</div>
  <div class="row">
    <span>Ventas Efectivo:</span>
    <span>${thermalMoney(cashSales, "ARS")}</span>
  </div>
  <div class="row">
    <span>Transferencia / Tarjeta:</span>
    <span>${thermalMoney(otherSales, "ARS")}</span>
  </div>
  <div class="grand-row">
    <span>TOTAL VENDIDO:</span>
    <span>${thermalMoney(totalSales, "ARS")}</span>
  </div>

  ${hasPettyData ? `
    <div class="divider"></div>
    <div class="font-bold text-center" style="margin: 2px 0;">CAJA CHICA (POR FUERA)</div>
    ${pettyInArs > 0 ? `<div class="row"><span>(+) Ingresos ARS Turno:</span><span>+${thermalMoney(pettyInArs, "ARS")}</span></div>` : ""}
    ${pettyOutArs > 0 ? `<div class="row"><span>(-) Gastos ARS Turno:</span><span>-${thermalMoney(pettyOutArs, "ARS")}</span></div>` : ""}
    ${pettyInBrl > 0 ? `<div class="row"><span>(+) Ingresos BRL Turno:</span><span>+${thermalMoney(pettyInBrl, "BRL")}</span></div>` : ""}
    ${pettyOutBrl > 0 ? `<div class="row"><span>(-) Gastos BRL Turno:</span><span>-${thermalMoney(pettyOutBrl, "BRL")}</span></div>` : ""}
    <div class="row font-bold">
      <span>Saldo Caja Chica ARS:</span>
      <span>${thermalMoney(pettyBalArs, "ARS")}</span>
    </div>
    ${pettyBalBrl !== 0 ? `
      <div class="row font-bold">
        <span>Saldo Caja Chica BRL:</span>
        <span>${thermalMoney(pettyBalBrl, "BRL")}</span>
      </div>
    ` : ""}
  ` : ""}

  ${shift.closing_notes ? `
    <div class="divider"></div>
    <div style="font-size: 9.5px; margin: 3px 0;">
      <strong>Observaciones:</strong> ${cleanThermalText(shift.closing_notes)}
    </div>
  ` : ""}

  <div class="divider-double"></div>

  <!-- FIRMAS DE CONFORMIDAD -->
  <div style="margin-top: 16px; text-align: center;">
    <div style="border-top: 1px dashed #000; width: 75%; margin: 0 auto 2px auto;"></div>
    <div style="font-size: 9px;">Firma Cajero (${closedByName})</div>
  </div>

  <div style="margin-top: 16px; text-align: center;">
    <div style="border-top: 1px dashed #000; width: 75%; margin: 0 auto 2px auto;"></div>
    <div style="font-size: 9px;">Firma Encargado / Supervisor</div>
  </div>

  <div class="cut-feed"></div>
</body>
</html>`;

  executeThermalPrint(printHtml, `Cierre-Turno-${shiftNumber}`);
}

/**
 * Imprime un ticket térmico de movimiento de caja (ingreso / egreso)
 */
export function printCashThermalTicket({ movement, settings = {}, paperWidth = "80mm" }: ThermalCashPrintData) {
  if (typeof window === "undefined" || !movement) return;

  const rawBusinessName = settings.business_name || "CR BAZAR";
  const businessName = cleanThermalText(rawBusinessName).toUpperCase();
  const branchName = cleanThermalText(settings.branch_name || "");
  const isIncome = movement.type === "ingreso";
  const receiptNo = `CAJA-${String(movement.id).slice(-6).toUpperCase()}`;
  const amount = Number(movement.amount || 0);
  const is58mm = paperWidth === "58mm";
  const category = cleanThermalText(movement.category || "General");
  const description = cleanThermalText(movement.description || "");
  const reference = cleanThermalText(movement.reference || "");

  const printHtml = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <title>Movimiento de Caja - ${receiptNo}</title>
  <style>
    @page {
      size: ${is58mm ? "58mm auto" : "80mm auto"};
      margin: 0mm;
    }
    *, *::before, *::after {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    body {
      margin: 0;
      padding: ${is58mm ? "2mm 2mm 6mm 2mm" : "3mm 4mm 8mm 4mm"};
      width: ${is58mm ? "54mm" : "74mm"};
      max-width: 100%;
      background: #ffffff;
      color: #000000;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Courier New", monospace, sans-serif;
      font-size: ${is58mm ? "11px" : "12px"};
      line-height: 1.25;
    }
    .text-center { text-align: center; }
    .divider { border-top: 1px dashed #000000; margin: 4px 0; }
    .divider-double { border-top: 2px solid #000000; margin: 5px 0; }
    .row { display: flex; justify-content: space-between; margin: 2px 0; font-size: 11px; }
    .amount-box {
      font-size: 15px;
      font-weight: 900;
      border: 1px solid #000;
      padding: 5px;
      text-align: center;
      margin: 6px 0;
    }
    .cut-feed { height: 12mm; }
  </style>
</head>
<body>
  <div class="text-center">
    <div style="font-size: 15px; font-weight: 900; text-transform: uppercase;">${businessName}</div>
    ${branchName ? `<div style="font-size: 10px;">${branchName}</div>` : ""}
    <div style="font-size: 11px; font-weight: bold; margin-top: 3px;">
      COMPROBANTE DE ${isIncome ? "INGRESO" : "EGRESO"}
    </div>
  </div>

  <div class="divider"></div>

  <div class="row">
    <span><strong>N.:</strong> ${receiptNo}</span>
    <span><strong>${dateFmt(movement.created_at)}</strong> ${timeFmt(movement.created_at)}</span>
  </div>
  <div class="row">
    <span>Categoria: ${category}</span>
  </div>
  ${description ? `<div class="row"><span>Concepto: ${description}</span></div>` : ""}
  ${reference ? `<div class="row"><span>Ref: ${reference}</span></div>` : ""}

  <div class="amount-box">
    ${isIncome ? "+ " : "- "}${thermalMoney(amount, "ARS")}
  </div>

  <div class="divider"></div>

  <div style="margin-top: 18px; text-align: center;">
    <div style="border-top: 1px dashed #000; width: 75%; margin: 0 auto 3px auto;"></div>
    <div style="font-size: 9px;">Firma y Aclaracion (Responsable)</div>
  </div>

  <div class="cut-feed"></div>
</body>
</html>`;

  executeThermalPrint(printHtml, receiptNo);
}

/**
 * Función interna para enviar el HTML al iframe de impresión
 */
function executeThermalPrint(html: string, title: string) {
  try {
    const existingFrame = document.getElementById("thermal-print-frame");
    if (existingFrame) existingFrame.remove();

    const iframe = document.createElement("iframe");
    iframe.id = "thermal-print-frame";
    iframe.title = title || "Ticket Termico";
    iframe.setAttribute(
      "style",
      "position:fixed;top:-9999px;left:-9999px;width:80mm;height:400px;border:0;opacity:0;pointer-events:none;"
    );
    document.body.appendChild(iframe);

    const iframeDoc = iframe.contentWindow?.document;
    if (!iframeDoc) {
      console.warn("No se pudo acceder al iframe de impresion termica, usando ventana auxiliar.");
      openPrintWindow(html);
      return;
    }

    iframeDoc.open();
    iframeDoc.write(html);
    iframeDoc.close();

    setTimeout(() => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } catch (e) {
        console.warn("Fallo impresion por iframe, abriendo ventana auxiliar:", e);
        openPrintWindow(html);
      } finally {
        setTimeout(() => {
          iframe.remove();
        }, 1500);
      }
    }, 250);
  } catch (err) {
    console.warn("Error general en executeThermalPrint, usando ventana auxiliar:", err);
    openPrintWindow(html);
  }
}

/**
 * Fallback seguro que abre una pequeña ventana para imprimir sólo el ticket térmico
 * sin afectar la interfaz principal de la aplicación
 */
function openPrintWindow(html: string) {
  try {
    const win = window.open("", "_blank", "width=380,height=550,top=100,left=100");
    if (!win) return;
    win.document.open();
    win.document.write(html);
    win.document.close();
    win.focus();
    setTimeout(() => {
      try {
        win.print();
        setTimeout(() => {
          try {
            win.close();
          } catch {}
        }, 800);
      } catch {}
    }, 250);
  } catch (e) {
    console.error("No se pudo abrir la ventana de impresion termica:", e);
  }
}
