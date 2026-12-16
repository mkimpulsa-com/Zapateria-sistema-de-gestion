"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Printer,
  Download,
  Barcode,
  Copy,
  Check,
  Plus,
  Trash2,
  Search,
  AlertTriangle,
  FileText,
  Layers,
} from "lucide-react";
import { toast } from "sonner";

import {
  encodeBarcodeBits,
  generateThermalBarcodePdf,
  THERMAL_LABEL_SPEC,
} from "@/lib/barcode-label-pdf";

interface QueueProductItem {
  id: string;
  name: string;
  model: string;
  barcode: string;
  stock: number;
  quantity: number;
}

interface ProductBarcodeModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  product: any | null;
  products?: any[];
  settings?: any;
}

function toQueueItem(prod: any, qty = 1): QueueProductItem {
  const barcode = String(prod?.barcode || prod?.sku || "000000").trim();
  const model = String(prod?.sku || prod?.model || prod?.brand || "").trim();
  const stock = Math.max(0, Number(prod?.total_stock || 0));
  return {
    id: String(prod?.id || barcode || Math.random()),
    name: String(prod?.name || "Producto").trim(),
    model,
    barcode,
    stock,
    quantity: Math.max(1, qty),
  };
}

export function ProductBarcodeModal({
  open,
  onOpenChange,
  product,
  products = [],
}: ProductBarcodeModalProps) {
  const [queue, setQueue] = useState<QueueProductItem[]>([]);
  const [copied, setCopied] = useState<boolean>(false);
  const [showAddPicker, setShowAddPicker] = useState<boolean>(false);
  const [pickerSearch, setPickerSearch] = useState<string>("");
  const [pdfUrl, setPdfUrl] = useState<string>("");
  const [pdfStats, setPdfStats] = useState<{ totalLabels: number; totalPages: number }>({
    totalLabels: 0,
    totalPages: 0,
  });
  const pdfFrameRef = useRef<HTMLIFrameElement | null>(null);

  // Inicializar cola con el producto seleccionado al abrir el modal
  useEffect(() => {
    if (open && product) {
      setQueue([toQueueItem(product, 1)]);
      setShowAddPicker(false);
      setPickerSearch("");
      setCopied(false);
    }
  }, [open, product]);

  // Validaciones EAN-13 para los productos en cola
  const queueValidations = useMemo(() => {
    return queue.map((item) => {
      const encoded = encodeBarcodeBits(item.barcode);
      return {
        id: item.id,
        format: encoded.format,
        isValidEan13: encoded.isValidEan13,
        displayCode: encoded.displayCode,
        warning: encoded.warning,
      };
    });
  }, [queue]);

  // Generar PDF vectorial 65×20 mm real para vista previa e impresión
  useEffect(() => {
    if (!open || queue.length === 0) {
      setPdfUrl("");
      setPdfStats({ totalLabels: 0, totalPages: 0 });
      return;
    }

    let objectUrl = "";
    try {
      const { pdf, totalLabels, totalPages } = generateThermalBarcodePdf(
        queue.map((item) => ({
          name: item.name,
          model: item.model,
          barcode: item.barcode,
          quantity: item.quantity,
        }))
      );
      const blob = pdf.output("blob");
      objectUrl = URL.createObjectURL(blob);
      setPdfUrl(objectUrl);
      setPdfStats({ totalLabels, totalPages });
    } catch (err) {
      console.error("Error generando vista previa PDF:", err);
      setPdfUrl("");
      setPdfStats({ totalLabels: 0, totalPages: 0 });
    }

    return () => {
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [open, queue]);

  const availableToAdd = useMemo(() => {
    if (!showAddPicker || !Array.isArray(products)) return [];
    const q = pickerSearch.trim().toLowerCase();
    const inQueueIds = new Set(queue.map((item) => item.id));
    return products
      .filter((p) => {
        if (inQueueIds.has(String(p.id))) return false;
        if (!q) return true;
        return [p.name, p.sku, p.barcode, p.brand]
          .filter(Boolean)
          .join(" ")
          .toLowerCase()
          .includes(q);
      })
      .slice(0, 12);
  }, [showAddPicker, products, pickerSearch, queue]);

  if (!product) return null;

  const updateItemQuantity = (id: string, nextQty: number) => {
    const safeQty = Math.max(1, Math.min(500, Math.floor(nextQty) || 1));
    setQueue((prev) =>
      prev.map((item) => (item.id === id ? { ...item, quantity: safeQty } : item))
    );
  };

  const removeItemFromQueue = (id: string) => {
    setQueue((prev) => {
      if (prev.length <= 1) return prev;
      return prev.filter((item) => item.id !== id);
    });
  };

  const addProductToQueue = (prod: any) => {
    setQueue((prev) => [...prev, toQueueItem(prod, 1)]);
    setPickerSearch("");
  };

  const applyStockToAll = () => {
    setQueue((prev) =>
      prev.map((item) => ({
        ...item,
        quantity: Math.max(1, item.stock || 1),
      }))
    );
  };

  const handleDownloadPdf = () => {
    if (queue.length === 0) return;
    try {
      const { pdf, totalLabels, totalPages } = generateThermalBarcodePdf(
        queue.map((item) => ({
          name: item.name,
          model: item.model,
          barcode: item.barcode,
          quantity: item.quantity,
        }))
      );
      const baseName =
        queue.length === 1
          ? (queue[0].model || queue[0].barcode || queue[0].name).replace(/[^a-zA-Z0-9_-]/g, "_")
          : `lote_${queue.length}_productos`;
      pdf.save(`etiquetas_65x20_${baseName}_${totalLabels}u.pdf`);
      toast.success(
        `PDF vectorial generado: ${totalLabels} ${totalLabels === 1 ? "etiqueta" : "etiquetas"} en ${totalPages} ${totalPages === 1 ? "página" : "páginas"} (65 × 20 mm)`
      );
    } catch (err: any) {
      toast.error(err?.message || "No se pudo descargar el PDF de etiquetas");
    }
  };

  const handlePrintPdf = () => {
    if (!pdfUrl) {
      toast.error("El PDF todavía no está listo para imprimir.");
      return;
    }

    try {
      // Imprimir directamente el PDF vectorial generado (evita que Chrome reacomode HTML)
      const frame = pdfFrameRef.current;
      if (frame?.contentWindow) {
        frame.contentWindow.focus();
        frame.contentWindow.print();
        return;
      }
    } catch {
      // Fallback: abrir el Blob PDF en nueva pestaña para imprimir a escala 100%
    }

    window.open(pdfUrl, "_blank", "noopener,noreferrer");
  };

  const handleCopyCode = () => {
    const primaryCode = queue[0]?.barcode || product.barcode || product.sku || "";
    navigator.clipboard.writeText(primaryCode);
    setCopied(true);
    toast.success(`Código ${primaryCode} copiado al portapapeles`);
    setTimeout(() => setCopied(false), 2000);
  };

  const primaryValidation = queueValidations[0];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[94vh] overflow-y-auto sm:max-w-2xl p-6">
        <DialogHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-primary font-bold text-xs uppercase tracking-wider">
              <Barcode className="size-4" />
              Etiquetas Térmicas Doble Columna · TT434B
            </div>
            <Badge variant="outline" className="font-mono text-[10px]">
              {THERMAL_LABEL_SPEC.pageWidthMm} × {THERMAL_LABEL_SPEC.pageHeightMm} mm · Escala 100%
            </Badge>
          </div>
          <DialogTitle className="text-lg font-black text-foreground">
            Imprimir Códigos de Barras (PDF Vectorial)
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            Genera un PDF vectorial exacto de 65 × 20 mm por fila (2 columnas) sin márgenes ni bordes. Imprimí a escala real del 100%.
          </DialogDescription>
        </DialogHeader>

        {/* Cola de productos a imprimir (permite 1 o varios productos en la misma fila) */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
              <Layers className="size-3.5 text-primary" />
              Cola de etiquetas ({pdfStats.totalLabels} {pdfStats.totalLabels === 1 ? "etiqueta" : "etiquetas"} →{" "}
              {pdfStats.totalPages} {pdfStats.totalPages === 1 ? "página" : "páginas"})
            </span>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={applyStockToAll}
                className="h-7 px-2.5 text-[11px] font-semibold"
                title="Asignar la cantidad según el stock disponible de cada producto"
              >
                Según stock
              </Button>
              {products.length > 1 && (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => setShowAddPicker((prev) => !prev)}
                  className="h-7 px-2.5 text-[11px] font-semibold gap-1 border-primary/40 text-primary hover:bg-primary/10"
                >
                  <Plus className="size-3" />
                  Agregar otro producto
                </Button>
              )}
            </div>
          </div>

          {/* Buscador para agregar otros productos a la misma fila */}
          {showAddPicker && (
            <div className="rounded-xl border border-primary/30 bg-primary/5 p-2.5 space-y-2">
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
                <Input
                  value={pickerSearch}
                  onChange={(e) => setPickerSearch(e.target.value)}
                  placeholder="Buscar producto por nombre, modelo/SKU o código de barras..."
                  className="h-8 pl-8 text-xs bg-background"
                  autoFocus
                />
              </div>
              <div className="max-h-36 overflow-y-auto divide-y divide-border/50 rounded-lg border bg-background">
                {availableToAdd.length === 0 ? (
                  <p className="p-2.5 text-center text-[11px] text-muted-foreground">
                    No se encontraron productos disponibles para agregar.
                  </p>
                ) : (
                  availableToAdd.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => addProductToQueue(p)}
                      className="w-full px-2.5 py-1.5 text-left hover:bg-muted/60 flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer"
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-foreground truncate">{p.name}</p>
                        <p className="text-[10px] font-mono text-muted-foreground truncate">
                          {[p.sku, p.barcode].filter(Boolean).join(" · ")}
                        </p>
                      </div>
                      <span className="shrink-0 text-[10px] font-bold text-primary flex items-center gap-0.5">
                        <Plus className="size-3" /> Sumar
                      </span>
                    </button>
                  ))
                )}
              </div>
            </div>
          )}

          {/* Lista de productos en cola */}
          <div className="space-y-1.5 max-h-44 overflow-y-auto pr-0.5">
            {queue.map((item, idx) => {
              const val = queueValidations[idx];
              return (
                <div
                  key={item.id}
                  className="rounded-xl border bg-card p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-bold text-foreground truncate max-w-[240px]">
                        {item.name}
                      </span>
                      {item.model && (
                        <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                          {item.model}
                        </span>
                      )}
                      <Badge
                        variant="outline"
                        className={`text-[9.5px] h-4 px-1.5 font-mono ${
                          val?.isValidEan13
                            ? "border-emerald-500/40 text-emerald-700 dark:text-emerald-400"
                            : "border-amber-500/40 text-amber-700 dark:text-amber-400"
                        }`}
                      >
                        {val?.format || "EAN13"}
                      </Badge>
                    </div>
                    <p className="text-[10.5px] font-mono text-muted-foreground mt-0.5">
                      Código: <strong>{val?.displayCode || item.barcode}</strong> · Stock: {item.stock} u.
                    </p>
                    {val?.warning && (
                      <p className="text-[10px] text-amber-700 dark:text-amber-400 flex items-center gap-1 mt-0.5">
                        <AlertTriangle className="size-3 shrink-0" />
                        {val.warning}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => updateItemQuantity(item.id, Math.max(1, item.stock || 1))}
                      className="h-8 px-2 text-[10.5px] font-semibold"
                      title={`Usar stock disponible (${item.stock || 1})`}
                    >
                      Stock ({item.stock || 1})
                    </Button>
                    <Input
                      type="number"
                      min={1}
                      max={500}
                      value={item.quantity}
                      onChange={(e) => updateItemQuantity(item.id, Number(e.target.value))}
                      className="h-8 w-16 text-center font-mono font-bold text-xs"
                      aria-label={`Cantidad para ${item.name}`}
                    />
                    {queue.length > 1 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => removeItemFromQueue(item.id)}
                        className="size-8 text-muted-foreground hover:text-destructive"
                        title="Quitar de la cola"
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Vista previa real del PDF generado (65 × 20 mm por página) */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-foreground flex items-center gap-1.5">
              <FileText className="size-3.5 text-primary" />
              Vista previa real del PDF vectorial
            </span>
            <button
              type="button"
              onClick={handleCopyCode}
              className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline font-semibold cursor-pointer"
            >
              {copied ? <Check className="size-3 text-emerald-600" /> : <Copy className="size-3" />}
              {copied ? "Copiado" : "Copiar código"}
            </button>
          </div>

          <div className="rounded-xl border bg-muted/40 overflow-hidden">
            {pdfUrl ? (
              <iframe
                ref={pdfFrameRef}
                src={`${pdfUrl}#toolbar=1&navpanes=0&view=FitH`}
                title="Vista previa PDF de etiquetas 65x20 mm"
                className="w-full h-56 sm:h-64 bg-slate-200 dark:bg-slate-900 border-0"
              />
            ) : (
              <div className="h-44 flex items-center justify-center text-xs text-muted-foreground">
                Generando vista previa vectorial…
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
            <span>
              {primaryValidation?.isValidEan13
                ? "EAN-13 vectorial (módulo 0.254 mm · altura 7.25 mm · sin deformación)"
                : "Code 128 vectorial (código original preservado · sin deformación)"}
            </span>
            <span className="font-mono font-semibold">
              {pdfStats.totalLabels % 2 === 1
                ? "Cantidad impar: última página solo columna izquierda"
                : "Filas completas (2 columnas por página)"}
            </span>
          </div>
        </div>

        {/* Botones de acción */}
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t pt-3">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            className="text-xs h-9"
          >
            Cerrar
          </Button>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={handleDownloadPdf}
              disabled={pdfStats.totalLabels === 0}
              className="gap-1.5 text-xs h-9 font-bold"
            >
              <Download className="size-3.5" />
              Descargar PDF ({pdfStats.totalPages} {pdfStats.totalPages === 1 ? "pág." : "págs."})
            </Button>
            <Button
              type="button"
              onClick={handlePrintPdf}
              disabled={!pdfUrl || pdfStats.totalLabels === 0}
              className="gap-1.5 bg-primary text-primary-foreground hover:bg-primary/90 text-xs h-9 font-bold"
            >
              <Printer className="size-3.5" />
              Imprimir {pdfStats.totalLabels} {pdfStats.totalLabels === 1 ? "etiqueta" : "etiquetas"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
