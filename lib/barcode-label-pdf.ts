import { jsPDF } from "jspdf";
import JsBarcode from "jsbarcode";
import { cleanBarcodeScan, isValidEan13, normalizeToValidEan13 } from "@/lib/barcode";

/**
 * Especificación física verificada en impresora térmica TT434B (doble columna 65 × 20 mm).
 * Coordenadas originales medidas desde la esquina inferior izquierda (en milímetros).
 */
export const THERMAL_LABEL_SPEC = {
  pageWidthMm: 65,
  pageHeightMm: 20,
  col1CenterXMm: 14.6,
  col2CenterXMm: 47.6,
  maxTextWidthMm: 28.0,
  nameFontSizePt: 7,
  nameMinFontSizePt: 5.5,
  nameBaselineBottomYMm: 17.45,
  modelFontSizePt: 6,
  modelBaselineBottomYMm: 14.85,
  barcodeModuleWidthMm: 0.254,
  barcodeHeightMm: 7.25,
  barcodeBottomYMm: 6.55,
  barcodeTargetWidthMm: 24.13, // 95 módulos EAN-13 × 0.254 mm
  digitsFontSizePt: 7,
  digitsBaselineBottomYMm: 4.15,
} as const;

export interface BarcodeLabelItem {
  name: string;
  model?: string;
  barcode: string;
  quantity?: number;
}

export interface EncodedBarcodeResult {
  bits: string;
  format: "EAN13" | "CODE128";
  displayCode: string;
  isValidEan13: boolean;
  warning?: string;
}

/**
 * Convierte una coordenada Y medida desde la esquina inferior izquierda (mm)
 * a la coordenada Y de jsPDF medida desde el borde superior (mm).
 */
function bottomYToTopY(yFromBottomMm: number): number {
  return THERMAL_LABEL_SPEC.pageHeightMm - yFromBottomMm;
}

/**
 * Codifica un código en secuencia binaria vectorial ("1" = barra negra, "0" = espacio blanco)
 * usando JsBarcode sin renderizar a DOM/canvas.
 */
export function encodeBarcodeBits(rawCode: string): EncodedBarcodeResult {
  const cleaned = cleanBarcodeScan(rawCode);
  const digitsOnly = cleaned.replace(/\D/g, "");

  // Si es 12 dígitos numéricos, completar el dígito verificador EAN-13 oficial
  let candidate = cleaned;
  if (/^\d{12}$/.test(cleaned)) {
    candidate = normalizeToValidEan13(cleaned);
  }

  const isThirteenDigits = /^\d{13}$/.test(candidate);
  const validEan = isThirteenDigits && isValidEan13(candidate);

  if (validEan) {
    const holder: any = {};
    JsBarcode(holder, candidate, {
      format: "EAN13",
      displayValue: false,
      flat: true,
    });
    const bits: string = holder?.encodings?.[0]?.data || "";
    if (bits && bits.length === 95) {
      return {
        bits,
        format: "EAN13",
        displayCode: candidate,
        isValidEan13: true,
      };
    }
  }

  // Fallback a CODE128 conservando los dígitos/caracteres originales del producto
  const safeCode = (cleaned || "000000").replace(/[^\x20-\x7E]/g, "") || "000000";
  const holder: any = {};
  JsBarcode(holder, safeCode, {
    format: "CODE128",
    displayValue: false,
  });
  const bits: string = holder?.encodings?.[0]?.data || "";

  const warning =
    isThirteenDigits && !validEan
      ? `El código "${cleaned}" tiene 13 dígitos pero su dígito verificador EAN-13 no es válido; se imprimió en Code 128 conservando el código original.`
      : undefined;

  return {
    bits,
    format: "CODE128",
    displayCode: cleaned || safeCode,
    isValidEan13: false,
    warning,
  };
}

/**
 * Ajusta un texto para que no supere el ancho máximo de la columna (28 mm),
 * reduciendo ligeramente la fuente si es necesario y truncando con "…" sin invadir la columna vecina.
 */
function fitTextToColumn(
  pdf: jsPDF,
  text: string,
  maxFontSizePt: number,
  minFontSizePt: number,
  maxWidthMm: number
): { text: string; fontSizePt: number } {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  if (!clean) return { text: "", fontSizePt: maxFontSizePt };

  let fontSize = maxFontSizePt;
  pdf.setFontSize(fontSize);

  while (pdf.getTextWidth(clean) > maxWidthMm && fontSize > minFontSizePt) {
    fontSize = Math.max(minFontSizePt, Math.round((fontSize - 0.5) * 10) / 10);
    pdf.setFontSize(fontSize);
  }

  if (pdf.getTextWidth(clean) <= maxWidthMm) {
    return { text: clean, fontSizePt: fontSize };
  }

  // Truncar carácter a carácter manteniendo el sufijo "…"
  let truncated = clean;
  while (truncated.length > 1 && pdf.getTextWidth(`${truncated}…`) > maxWidthMm) {
    truncated = truncated.slice(0, -1).trimEnd();
  }
  return { text: `${truncated}…`, fontSizePt: fontSize };
}

/**
 * Dibuja una etiqueta individual centrada en `centerXMm` con geometría vectorial exacta.
 */
function drawLabelInColumn(
  pdf: jsPDF,
  item: BarcodeLabelItem,
  centerXMm: number
): void {
  const spec = THERMAL_LABEL_SPEC;

  // 1. Nombre del producto (Helvetica Bold, 7pt, línea base Y = 17.45 mm desde abajo)
  const productName = String(item.name || "").trim();
  if (productName) {
    pdf.setTextColor(0, 0, 0);
    pdf.setFont("helvetica", "bold");
    const fittedName = fitTextToColumn(
      pdf,
      productName,
      spec.nameFontSizePt,
      spec.nameMinFontSizePt,
      spec.maxTextWidthMm
    );
    pdf.setFontSize(fittedName.fontSizePt);
    pdf.text(fittedName.text, centerXMm, bottomYToTopY(spec.nameBaselineBottomYMm), {
      align: "center",
    });
  }

  // 2. Modelo o referencia (Helvetica, 6pt, línea base Y = 14.85 mm desde abajo)
  const modelText = String(item.model || "").trim();
  if (modelText) {
    pdf.setTextColor(0, 0, 0);
    pdf.setFont("helvetica", "normal");
    const fittedModel = fitTextToColumn(
      pdf,
      modelText,
      spec.modelFontSizePt,
      5.0,
      spec.maxTextWidthMm
    );
    pdf.setFontSize(fittedModel.fontSizePt);
    pdf.text(fittedModel.text, centerXMm, bottomYToTopY(spec.modelBaselineBottomYMm), {
      align: "center",
    });
  }

  // 3. Código de barras vectorial puro (barras negras sobre fondo blanco)
  const encoded = encodeBarcodeBits(item.barcode);
  const bits = encoded.bits;
  if (bits.length > 0) {
    const moduleWidthMm =
      encoded.format === "EAN13"
        ? spec.barcodeModuleWidthMm
        : Math.min(spec.barcodeModuleWidthMm, spec.barcodeTargetWidthMm / bits.length);

    const totalBarsWidthMm = bits.length * moduleWidthMm;
    const startXMm = centerXMm - totalBarsWidthMm / 2;
    const barTopYMm = bottomYToTopY(spec.barcodeBottomYMm + spec.barcodeHeightMm);

    pdf.setFillColor(0, 0, 0);

    // Agrupar módulos negros contiguos en un solo rectángulo para trazado vectorial nítido
    let i = 0;
    while (i < bits.length) {
      if (bits[i] === "1") {
        let runLen = 1;
        while (i + runLen < bits.length && bits[i + runLen] === "1") {
          runLen++;
        }
        const rectX = startXMm + i * moduleWidthMm;
        const rectW = runLen * moduleWidthMm;
        pdf.rect(rectX, barTopYMm, rectW, spec.barcodeHeightMm, "F");
        i += runLen;
      } else {
        i++;
      }
    }
  }

  // 4. Numeración inferior (Courier Bold, 7pt, línea base Y = 4.15 mm desde abajo)
  const digits = encoded.displayCode;
  if (digits) {
    pdf.setTextColor(0, 0, 0);
    pdf.setFont("courier", "bold");
    const fittedDigits = fitTextToColumn(
      pdf,
      digits,
      spec.digitsFontSizePt,
      5.5,
      spec.maxTextWidthMm
    );
    pdf.setFontSize(fittedDigits.fontSizePt);
    pdf.text(fittedDigits.text, centerXMm, bottomYToTopY(spec.digitsBaselineBottomYMm), {
      align: "center",
    });
  }
}

/**
 * Expande una lista de productos con cantidades a la cola plana de etiquetas individuales.
 */
export function expandLabelQueue(items: BarcodeLabelItem[]): BarcodeLabelItem[] {
  const queue: BarcodeLabelItem[] = [];
  for (const item of items) {
    const qty = Math.max(0, Math.floor(Number(item.quantity ?? 1) || 0));
    for (let i = 0; i < qty; i++) {
      queue.push({
        name: item.name,
        model: item.model,
        barcode: item.barcode,
      });
    }
  }
  return queue;
}

/**
 * Genera el documento PDF vectorial de doble columna (65 × 20 mm por fila de 2 etiquetas).
 * - 1 etiqueta  -> 1 página (solo columna izquierda)
 * - 2 etiquetas -> 1 página (izquierda + derecha)
 * - 3 etiquetas -> 2 páginas (página 1 doble, página 2 solo izquierda)
 * - 10 etiquetas -> 5 páginas dobles
 * Sin encabezados, sin pies de página, sin bordes, sin páginas vacías.
 */
export function generateThermalBarcodePdf(items: BarcodeLabelItem[]): {
  pdf: jsPDF;
  totalLabels: number;
  totalPages: number;
} {
  const queue = expandLabelQueue(items);
  const effectiveQueue = queue.length > 0 ? queue : [];

  const pdf = new jsPDF({
    orientation: "landscape",
    unit: "mm",
    format: [THERMAL_LABEL_SPEC.pageWidthMm, THERMAL_LABEL_SPEC.pageHeightMm],
    compress: false,
  });

  if (effectiveQueue.length === 0) {
    return { pdf, totalLabels: 0, totalPages: 0 };
  }

  let totalPages = 0;
  for (let i = 0; i < effectiveQueue.length; i += 2) {
    if (i > 0) {
      pdf.addPage(
        [THERMAL_LABEL_SPEC.pageWidthMm, THERMAL_LABEL_SPEC.pageHeightMm],
        "landscape"
      );
    }
    totalPages++;

    // Fondo blanco limpio explícito (sin bordes)
    pdf.setFillColor(255, 255, 255);
    pdf.rect(
      0,
      0,
      THERMAL_LABEL_SPEC.pageWidthMm,
      THERMAL_LABEL_SPEC.pageHeightMm,
      "F"
    );

    // Columna izquierda (siempre presente en la fila)
    drawLabelInColumn(pdf, effectiveQueue[i], THERMAL_LABEL_SPEC.col1CenterXMm);

    // Columna derecha (solo si existe etiqueta impar+1; nunca duplica)
    if (i + 1 < effectiveQueue.length) {
      drawLabelInColumn(pdf, effectiveQueue[i + 1], THERMAL_LABEL_SPEC.col2CenterXMm);
    }
  }

  return {
    pdf,
    totalLabels: effectiveQueue.length,
    totalPages,
  };
}
