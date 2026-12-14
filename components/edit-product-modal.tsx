"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Pencil,
  Plus,
  Minus,
  Trash2,
  Package,
  Layers,
  Sparkles,
  RefreshCw,
  Tag,
  DollarSign,
  PackageCheck,
} from "lucide-react";
import { ProductImageUpload } from "@/components/product-image-upload";
import { BarcodeInputScanner } from "@/components/barcode-input-scanner";
import { formatMoney, convertAmount } from "@/lib/currency";

interface VariantItem {
  id?: string;
  size: string;
  stock: number;
}

interface EditProductModalProps {
  product: any | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  categories?: Array<any>;
  settings?: any;
  busy: boolean;
  onSubmit: (payload: any) => Promise<boolean>;
}

const DEFAULT_CATEGORIES = [
  "General",
  "Bazar",
  "Indumentaria",
  "Calzado",
  "Accesorios",
  "Marroquinería",
  "Electrónica",
  "Hogar",
  "Juguetería",
  "Librería",
];

export function EditProductModal({
  product,
  open,
  onOpenChange,
  categories = [],
  settings,
  busy,
  onSubmit,
}: EditProductModalProps) {
  const [variants, setVariants] = useState<VariantItem[]>([]);
  const [isSimple, setIsSimple] = useState<boolean>(false);
  const [simpleStock, setSimpleStock] = useState<number>(0);
  const [customSize, setCustomSize] = useState("");
  const [bulkQty, setBulkQty] = useState<number>(0);
  const [cost, setCost] = useState<number>(0);
  const [wholesalePrice, setWholesalePrice] = useState<number>(0);
  const [retailPrice, setRetailPrice] = useState<number>(0);
  const [vatRate, setVatRate] = useState<number>(0);
  const [isCustomVat, setIsCustomVat] = useState<boolean>(false);
  const [barcode, setBarcode] = useState<string>("");
  const [uploadedImages, setUploadedImages] = useState<string[]>([]);
  const [isUploadingImages, setIsUploadingImages] = useState<boolean>(false);

  const currency: "ARS" | "BRL" = settings?.currency === "BRL" ? "BRL" : "ARS";
  const isArs = currency === "ARS";
  const currLabel = isArs ? "$ AR" : "R$ BRL";
  const rateArs = Number(settings?.exchange_rate_ars || settings?.exchange_rate_brl) || 250;

  const [costCurrency, setCostCurrency] = useState<"ARS" | "BRL">(currency);
  const [wholesaleCurrency, setWholesaleCurrency] = useState<"ARS" | "BRL">(currency);
  const [retailCurrency, setRetailCurrency] = useState<"ARS" | "BRL">(currency);

  const toBase = (amount: number, from: "ARS" | "BRL") =>
    convertAmount({ amount, from, to: currency, rates: { exchange_rate_ars: rateArs } });

  const toOther = (amount: number, from: "ARS" | "BRL") => {
    const other: "ARS" | "BRL" = from === "ARS" ? "BRL" : "ARS";
    return convertAmount({ amount, from, to: other, rates: { exchange_rate_ars: rateArs } });
  };

  const setAllCurrencies = (c: "ARS" | "BRL") => {
    setCostCurrency(c);
    setWholesaleCurrency(c);
    setRetailCurrency(c);
  };

  const categoryNames = useMemo(() => {
    const list: string[] = [];
    if (Array.isArray(categories) && categories.length > 0) {
      categories.forEach((c) => {
        const name = typeof c === "string" ? c : c?.name;
        if (name && !list.includes(name)) list.push(name);
      });
    }
    DEFAULT_CATEGORIES.forEach((cat) => {
      if (!list.includes(cat)) list.push(cat);
    });
    if (product?.category && !list.includes(product.category)) {
      list.unshift(product.category);
    }
    return list;
  }, [categories, product]);

  useEffect(() => {
    if (product) {
      const vars: VariantItem[] = (product.variants || []).map((v: any) => ({
        id: v.id,
        size: String(v.size),
        stock: Number(v.stock) || 0,
      }));
      setVariants(vars);

      const simpleCheck =
        vars.length === 1 &&
        ["Único", "Unico", "General", "Estándar", "Estandar"].includes(vars[0].size);

      setIsSimple(simpleCheck);
      setSimpleStock(simpleCheck ? vars[0].stock : (product.total_stock || 0));

      const cCurr: "ARS" | "BRL" = product.cost_currency === "BRL" ? "BRL" : product.cost_currency === "ARS" ? "ARS" : currency;
      const wCurr: "ARS" | "BRL" = product.wholesale_currency === "BRL" ? "BRL" : product.wholesale_currency === "ARS" ? "ARS" : currency;
      const rCurr: "ARS" | "BRL" = product.retail_currency === "BRL" ? "BRL" : product.retail_currency === "ARS" ? "ARS" : currency;
      setCostCurrency(cCurr);
      setWholesaleCurrency(wCurr);
      setRetailCurrency(rCurr);
      setCost(product.cost_currency && product.cost_original !== undefined ? Number(product.cost_original) || 0 : Number(product.cost) || 0);
      setWholesalePrice(product.wholesale_currency && product.wholesale_original !== undefined ? Number(product.wholesale_original) || 0 : Number(product.wholesale_price) || 0);
      setRetailPrice(product.retail_currency && product.retail_original !== undefined ? Number(product.retail_original) || 0 : Number(product.retail_price) || 0);
      setBarcode(String(product.barcode || ""));
      const initialImgs = Array.isArray(product.images) && product.images.length > 0
        ? product.images.filter(Boolean)
        : (product.image_url ? [String(product.image_url)] : []);
      setUploadedImages(initialImgs);
      setIsUploadingImages(false);
      const initialVat = Number(product.vat_rate !== undefined ? product.vat_rate : (settings?.default_vat_rate !== undefined ? settings.default_vat_rate : 0));
      setVatRate(initialVat);
      setIsCustomVat(![0, 10.5, 21, 27].includes(initialVat));
    }
  }, [product, settings?.default_vat_rate, currency]);

  if (!product) return null;

  const totalStock = isSimple
    ? Math.max(0, Number(simpleStock) || 0)
    : variants.reduce((sum, v) => sum + (Number(v.stock) || 0), 0);

  const setStockForSize = (size: string, stock: number) => {
    setVariants((prev) =>
      prev.map((v) => (v.size === size ? { ...v, stock: Math.max(0, stock) } : v))
    );
  };

  const removeSize = (size: string) => {
    setVariants((prev) => prev.filter((v) => v.size !== size));
  };

  const addCustomSize = () => {
    const clean = customSize.trim();
    if (!clean) return;
    if (variants.some((v) => v.size.toLowerCase() === clean.toLowerCase())) {
      setCustomSize("");
      return;
    }
    setVariants((prev) => [...prev, { size: clean, stock: 0 }]);
    setCustomSize("");
  };

  const applyBulkStock = () => {
    setVariants((prev) =>
      prev.map((v) => ({ ...v, stock: Math.max(0, bulkQty) }))
    );
  };

  const switchToVariants = () => {
    setIsSimple(false);
    if (variants.length === 1 && ["Único", "Unico", "General"].includes(variants[0].size)) {
      setVariants([
        { size: "S", stock: Math.floor(simpleStock / 3) },
        { size: "M", stock: Math.floor(simpleStock / 3) },
        { size: "L", stock: Math.floor(simpleStock / 3) },
      ]);
    }
  };

  const switchToSimple = () => {
    setIsSimple(true);
    setSimpleStock(totalStock);
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    const data = Object.fromEntries(formData.entries());

    let finalVariants: VariantItem[] = [];

    if (isSimple) {
      finalVariants = [
        {
          id: variants[0]?.id || `${product.id}-unico`,
          size: "Único",
          stock: Math.max(0, Number(simpleStock) || 0),
        },
      ];
    } else {
      finalVariants = variants.map((v) => ({
        ...v,
        size: String(v.size).trim(),
        stock: Math.max(0, Number(v.stock) || 0),
      }));
      if (finalVariants.length === 0) {
        finalVariants = [{ size: "Único", stock: 0 }];
      }
    }

    let imagesList: string[] = uploadedImages.filter(Boolean);
    if (imagesList.length === 0 && typeof data.imagesJson === "string") {
      try {
        const parsed = JSON.parse(data.imagesJson);
        if (Array.isArray(parsed) && parsed.length > 0) imagesList = parsed.filter(Boolean);
      } catch {}
    }

    const costBaseVal = toBase(cost, costCurrency);
    const wholesaleBaseVal = toBase(wholesalePrice, wholesaleCurrency);
    const retailBaseVal = toBase(retailPrice, retailCurrency);

    const payload = {
      action: "edit_product",
      productId: product.id,
      ...data,
      cost: costBaseVal,
      wholesalePrice: wholesaleBaseVal,
      retailPrice: retailBaseVal,
      costCurrency,
      costOriginal: Number(cost) || 0,
      wholesaleCurrency,
      wholesaleOriginal: Number(wholesalePrice) || 0,
      retailCurrency,
      retailOriginal: Number(retailPrice) || 0,
      barcode: barcode.trim(),
      vatRate: isNaN(Number(vatRate)) ? 0 : Number(vatRate),
      images: imagesList,
      imagesJson: JSON.stringify(imagesList),
      imageUrl: imagesList[0] || "",
      variants: finalVariants,
      variantsJson: JSON.stringify(finalVariants),
    };

    const ok = await onSubmit(payload);
    if (ok) {
      onOpenChange(false);
    }
  };

  const costBase = toBase(cost, costCurrency);
  const retailBase = toBase(retailPrice, retailCurrency);
  const marginAmount = retailBase - costBase;
  const marginPercent = costBase > 0 ? Math.round((marginAmount / costBase) * 100) : 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl p-6 sm:p-7 rounded-3xl border border-border/80 shadow-2xl">
        <DialogHeader className="border-b border-border/60 pb-4">
          <div className="flex items-center gap-3">
            <div className="grid size-11 place-items-center rounded-2xl bg-gradient-to-br from-primary/20 via-primary/10 to-transparent border border-primary/20 text-primary shadow-xs">
              <Pencil className="size-5" />
            </div>
            <div>
              <DialogTitle className="text-xl font-bold tracking-tight text-foreground">
                Editar producto: {product.name}
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                Modificá los datos generales, precios e inventario disponible.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-6 pt-3">
          {/* SECCIÓN 1: DATOS DEL PRODUCTO */}
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <span className="flex size-5 items-center justify-center rounded-md bg-primary/10 text-[11px] font-black text-primary">
                1
              </span>
              <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Identificación del artículo
              </h3>
            </div>

            {/* Subida y preview de fotos (hasta 10 fotos) */}
            <div className="rounded-2xl border border-border/70 bg-card/60 p-3.5 shadow-2xs">
              <ProductImageUpload
                values={uploadedImages}
                onChange={setUploadedImages}
                onUploadingChange={setIsUploadingImages}
                maxImages={10}
              />
            </div>

            <div className="grid gap-3.5 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label className="grid gap-1.5 text-xs font-semibold text-foreground/90">
                  <span>Nombre del producto / artículo *</span>
                  <Input
                    name="name"
                    required
                    defaultValue={product.name}
                    className="h-10 rounded-xl bg-card border-border/70 focus-visible:ring-primary/20"
                  />
                </label>
              </div>

              <div>
                <label className="grid gap-1.5 text-xs font-semibold text-foreground/90">
                  <span>Marca / Fabricante</span>
                  <Input
                    name="brand"
                    defaultValue={product.brand || ""}
                    className="h-10 rounded-xl bg-card border-border/70 focus-visible:ring-primary/20"
                  />
                </label>
              </div>

              <div>
                <label className="grid gap-1.5 text-xs font-semibold text-foreground/90">
                  <span>Categoría</span>
                  <select
                    name="category"
                    defaultValue={product.category || categoryNames[0] || "General"}
                    className="h-10 w-full rounded-xl border border-border/70 bg-card px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20"
                  >
                    {categoryNames.map((cat: string) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div>
                <label className="grid gap-1.5 text-xs font-semibold text-foreground/90">
                  <span>Color / Presentación</span>
                  <Input
                    name="color"
                    defaultValue={product.color || ""}
                    placeholder="Ej. Negro, Acero, Rojo..."
                    className="h-10 rounded-xl bg-card border-border/70 focus-visible:ring-primary/20"
                  />
                </label>
              </div>

              <div>
                <label className="grid gap-1.5 text-xs font-semibold text-foreground/90">
                  <span>Público / Género</span>
                  <select
                    name="gender"
                    defaultValue={product.gender || "No aplica"}
                    className="h-10 w-full rounded-xl border border-border/70 bg-card px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20"
                  >
                    <option value="No aplica">No aplica / General</option>
                    <option value="Unisex">Unisex</option>
                    <option value="Hombre">Hombre</option>
                    <option value="Mujer">Mujer</option>
                    <option value="Niños">Niños</option>
                  </select>
                </label>
              </div>

              <div>
                <label className="grid gap-1.5 text-xs font-semibold text-foreground/90">
                  <span>SKU (Opcional)</span>
                  <Input
                    name="sku"
                    defaultValue={product.sku || ""}
                    className="h-10 rounded-xl font-mono text-xs bg-card border-border/70 focus-visible:ring-primary/20"
                  />
                </label>
              </div>

              <div className="sm:col-span-2">
                <BarcodeInputScanner
                  value={barcode}
                  onChange={setBarcode}
                  modalOpen={open}
                  inputName="barcode"
                />
              </div>
            </div>
          </div>

          {/* SECCIÓN 2: PRECIOS */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex size-5 items-center justify-center rounded-md bg-primary/10 text-[11px] font-black text-primary">
                  2
                </span>
                <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Precios y rentabilidad
                </h3>
                <span className="text-[10px] font-mono font-semibold text-muted-foreground bg-muted px-2 py-0.5 rounded-md">
                  1 R$ = ${rateArs.toLocaleString("es-AR")} ARS
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setAllCurrencies("ARS")}
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-md border transition-colors cursor-pointer ${
                      costCurrency === "ARS" && wholesaleCurrency === "ARS" && retailCurrency === "ARS"
                        ? "bg-primary text-primary-foreground border-primary"
                        : "bg-background hover:bg-muted text-muted-foreground border-border"
                    }`}
                  >
                    🇦🇷 Todos $ ARS
                  </button>
                  <button
                    type="button"
                    onClick={() => setAllCurrencies("BRL")}
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-md border transition-colors cursor-pointer ${
                      costCurrency === "BRL" && wholesaleCurrency === "BRL" && retailCurrency === "BRL"
                        ? "bg-emerald-600 text-white border-emerald-600"
                        : "bg-background hover:bg-muted text-muted-foreground border-border"
                    }`}
                  >
                    🇧🇷 Todos R$ BRL
                  </button>
                </div>
                {costBase > 0 && retailBase > 0 && (
                  <div className="flex items-center gap-1.5 text-xs">
                    <span className="text-muted-foreground">Margen:</span>
                    <span
                      className={`font-bold px-2 py-0.5 rounded-md ${
                        marginAmount >= 0
                          ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                          : "bg-red-500/10 text-red-600"
                      }`}
                    >
                      {marginAmount >= 0 ? `+${formatMoney(marginAmount, currency)}` : formatMoney(marginAmount, currency)} ({marginPercent}%)
                    </span>
                  </div>
                )}
              </div>
            </div>

            <div className="grid gap-3.5 sm:grid-cols-3">
              {/* Costo de compra */}
              <div className="rounded-xl border border-border/70 bg-card/60 p-3">
                <div className="flex items-center justify-between gap-1 mb-1.5">
                  <span className="text-xs font-semibold text-foreground/90">Costo de compra *</span>
                  <div className="inline-flex rounded-lg border bg-muted/60 p-0.5">
                    <button
                      type="button"
                      onClick={() => setCostCurrency("ARS")}
                      className={`px-2 py-0.5 text-[10px] font-bold rounded-md transition-all cursor-pointer ${
                        costCurrency === "ARS" ? "bg-primary text-primary-foreground shadow-2xs" : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      $ ARS
                    </button>
                    <button
                      type="button"
                      onClick={() => setCostCurrency("BRL")}
                      className={`px-2 py-0.5 text-[10px] font-bold rounded-md transition-all cursor-pointer ${
                        costCurrency === "BRL" ? "bg-emerald-600 text-white shadow-2xs" : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      R$ BRL
                    </button>
                  </div>
                </div>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-muted-foreground font-mono">
                    {costCurrency === "BRL" ? "R$" : "$"}
                  </span>
                  <Input
                    name="cost"
                    type="number"
                    min={0}
                    step="any"
                    required
                    value={cost || ""}
                    onChange={(e) => setCost(Number(e.target.value) || 0)}
                    placeholder="0.00"
                    className="h-10 rounded-xl pl-9 font-mono font-bold bg-card border-border/70 focus-visible:ring-primary/20"
                  />
                </div>
                {cost > 0 && (
                  <p className="mt-1 text-[10px] font-mono font-semibold text-muted-foreground text-right">
                    ≈ {formatMoney(toOther(cost, costCurrency), costCurrency === "ARS" ? "BRL" : "ARS")}
                  </p>
                )}
              </div>

              {/* Precio Mayorista */}
              <div className="rounded-xl border border-orange-400/40 bg-orange-500/5 p-3">
                <div className="flex items-center justify-between gap-1 mb-1.5">
                  <span className="text-xs font-semibold text-orange-600 dark:text-orange-400">Precio Mayorista *</span>
                  <div className="inline-flex rounded-lg border bg-background/80 p-0.5">
                    <button
                      type="button"
                      onClick={() => setWholesaleCurrency("ARS")}
                      className={`px-2 py-0.5 text-[10px] font-bold rounded-md transition-all cursor-pointer ${
                        wholesaleCurrency === "ARS" ? "bg-primary text-primary-foreground shadow-2xs" : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      $ ARS
                    </button>
                    <button
                      type="button"
                      onClick={() => setWholesaleCurrency("BRL")}
                      className={`px-2 py-0.5 text-[10px] font-bold rounded-md transition-all cursor-pointer ${
                        wholesaleCurrency === "BRL" ? "bg-emerald-600 text-white shadow-2xs" : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      R$ BRL
                    </button>
                  </div>
                </div>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-orange-600/80 dark:text-orange-400/80 font-mono">
                    {wholesaleCurrency === "BRL" ? "R$" : "$"}
                  </span>
                  <Input
                    name="wholesalePrice"
                    type="number"
                    min={0}
                    step="any"
                    required
                    value={wholesalePrice || ""}
                    onChange={(e) => setWholesalePrice(Number(e.target.value) || 0)}
                    placeholder="0.00"
                    className="h-10 rounded-xl pl-9 font-mono font-bold bg-card border-orange-400/60 text-orange-600 dark:text-orange-400 focus-visible:ring-orange-400/20"
                  />
                </div>
                {wholesalePrice > 0 && (
                  <p className="mt-1 text-[10px] font-mono font-semibold text-muted-foreground text-right">
                    ≈ {formatMoney(toOther(wholesalePrice, wholesaleCurrency), wholesaleCurrency === "ARS" ? "BRL" : "ARS")}
                  </p>
                )}
              </div>

              {/* Precio Minorista */}
              <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/5 p-3">
                <div className="flex items-center justify-between gap-1 mb-1.5">
                  <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">Precio Minorista *</span>
                  <div className="inline-flex rounded-lg border bg-background/80 p-0.5">
                    <button
                      type="button"
                      onClick={() => setRetailCurrency("ARS")}
                      className={`px-2 py-0.5 text-[10px] font-bold rounded-md transition-all cursor-pointer ${
                        retailCurrency === "ARS" ? "bg-primary text-primary-foreground shadow-2xs" : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      $ ARS
                    </button>
                    <button
                      type="button"
                      onClick={() => setRetailCurrency("BRL")}
                      className={`px-2 py-0.5 text-[10px] font-bold rounded-md transition-all cursor-pointer ${
                        retailCurrency === "BRL" ? "bg-emerald-600 text-white shadow-2xs" : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      R$ BRL
                    </button>
                  </div>
                </div>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-emerald-600/80 dark:text-emerald-400/80 font-mono">
                    {retailCurrency === "BRL" ? "R$" : "$"}
                  </span>
                  <Input
                    name="retailPrice"
                    type="number"
                    min={0}
                    step="any"
                    required
                    value={retailPrice || ""}
                    onChange={(e) => setRetailPrice(Number(e.target.value) || 0)}
                    placeholder="0.00"
                    className="h-10 rounded-xl pl-9 font-mono font-bold bg-card border-emerald-500/50 text-emerald-600 dark:text-emerald-400 focus-visible:ring-emerald-400/20"
                  />
                </div>
                {retailPrice > 0 && (
                  <p className="mt-1 text-[10px] font-mono font-semibold text-muted-foreground text-right">
                    ≈ {formatMoney(toOther(retailPrice, retailCurrency), retailCurrency === "ARS" ? "BRL" : "ARS")}
                  </p>
                )}
              </div>
            </div>

            <div className="grid gap-3.5 sm:grid-cols-2">

              <div>
                <label className="grid gap-1.5 text-xs font-semibold text-foreground/90">
                  <span className="flex items-center justify-between text-blue-600 dark:text-blue-400">
                    <span>Alícuota IVA</span>
                    <Badge variant="outline" className="text-[9px] px-1 py-0 h-4 border-blue-400 text-blue-600">
                      AFIP
                    </Badge>
                  </span>
                  {isCustomVat ? (
                    <div className="flex gap-1 items-center">
                      <div className="relative flex-1">
                        <Input
                          name="vatRate"
                          type="number"
                          min={0}
                          max={100}
                          step="any"
                          value={vatRate}
                          onChange={(e) => {
                            const val = parseFloat(e.target.value);
                            setVatRate(isNaN(val) ? 0 : val);
                          }}
                          placeholder="0"
                          className="h-10 rounded-xl pr-6 font-bold text-xs bg-card"
                          autoFocus
                        />
                        <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs font-bold text-muted-foreground">%</span>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        onClick={() => {
                          setIsCustomVat(false);
                          setVatRate(0);
                        }}
                        className="h-10 px-2 text-[10px]"
                        title="Volver a lista de alícuotas"
                      >
                        Lista
                      </Button>
                    </div>
                  ) : (
                    <select
                      name="vatRate"
                      value={[0, 10.5, 21, 27].includes(vatRate) ? vatRate : "custom"}
                      onChange={(e) => {
                        if (e.target.value === "custom") {
                          setIsCustomVat(true);
                        } else {
                          const val = parseFloat(e.target.value);
                          setVatRate(isNaN(val) ? 0 : val);
                        }
                      }}
                      className="h-10 w-full rounded-xl border border-border/70 bg-card px-2.5 text-xs font-bold text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20"
                    >
                      <option value={0}>0% (Sin IVA / Exento)</option>
                      <option value={21}>21% (Estándar AFIP)</option>
                      <option value={10.5}>10.5% (Reducido AFIP)</option>
                      <option value={27}>27% (Especial AFIP)</option>
                      <option value="custom">✏️ Personalizado (%)</option>
                    </select>
                  )}
                  <span className="text-[10px] text-muted-foreground">
                    {isCustomVat ? "Alícuota personalizada" : vatRate === 0 ? "Sin IVA (Exento)" : `IVA ${vatRate}%`}
                  </span>
                </label>
              </div>

              <div>
                <label className="grid gap-1.5 text-xs font-semibold text-foreground/90">
                  <span>Alerta stock bajo</span>
                  <Input
                    name="minStock"
                    type="number"
                    min={0}
                    defaultValue={product.min_stock || 3}
                    className="h-10 rounded-xl bg-card border-border/70 focus-visible:ring-primary/20"
                  />
                </label>
              </div>
            </div>

            {wholesalePrice > 0 && (
              <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-muted/40 border border-border/60 px-3 py-2 text-xs text-muted-foreground">
                <span className="font-semibold text-foreground">Desglose fiscal (IVA {vatRate}% incluido):</span>
                <Badge variant="outline" className="bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 font-mono font-bold">
                  Neto: {isArs ? `$ ${Math.round(wholesalePrice / (1 + vatRate / 100)).toLocaleString("es-AR")}` : `R$ ${(wholesalePrice / (1 + vatRate / 100)).toFixed(2)}`}
                </Badge>
                <Badge variant="outline" className="bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/30 font-mono font-bold">
                  IVA ({vatRate}%): {isArs ? `$ ${Math.round(wholesalePrice - (wholesalePrice / (1 + vatRate / 100))).toLocaleString("es-AR")}` : `R$ ${(wholesalePrice - (wholesalePrice / (1 + vatRate / 100))).toFixed(2)}`}
                </Badge>
                <Badge variant="outline" className="bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/30 font-bold ml-auto">
                  {isArs ? `🇧🇷 R$ ${(wholesalePrice / rateArs).toFixed(2)} BRL` : `🇦🇷 $ ${Math.round(wholesalePrice * rateArs).toLocaleString("es-AR")} ARS`}
                </Badge>
              </div>
            )}

            {wholesalePrice > 0 && (
              <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-muted/40 border border-border/60 px-3 py-2 text-xs text-muted-foreground">
                <span className="font-semibold text-foreground">Equivalencia mayorista estimada:</span>
                <Badge variant="outline" className="bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/30 font-bold">
                  {isArs ? `🇧🇷 R$ ${(wholesalePrice / rateArs).toFixed(2)} BRL` : `🇦🇷 $ ${Math.round(wholesalePrice * rateArs).toLocaleString("es-AR")} ARS`}
                </Badge>
              </div>
            )}
          </div>

          {/* SECCIÓN 3: GESTIÓN DE INVENTARIO */}
          <div className="rounded-3xl border border-border/80 bg-gradient-to-b from-muted/40 via-card/70 to-card p-5 space-y-4 shadow-sm">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border/60 pb-3.5">
              <div className="flex items-center gap-3">
                <div className="size-10 rounded-2xl bg-gradient-to-br from-primary/20 to-primary/5 text-primary flex items-center justify-center border border-primary/20 shadow-xs">
                  {isSimple ? <Package className="size-5" /> : <Layers className="size-5" />}
                </div>
                <div>
                  <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                    {isSimple ? "Stock de artículo simple" : "Stock por variante / talle"}
                    <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20">
                      {totalStock} {totalStock === 1 ? "unidad" : "unidades"}
                    </span>
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    {isSimple
                      ? "Este artículo no requiere selección de talle en el punto de venta."
                      : "Ajustá la cantidad directa de cada variante o incorporá nuevas."}
                  </p>
                </div>
              </div>

              {/* Botón para alternar modo */}
              <div>
                {isSimple ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={switchToVariants}
                    className="text-xs rounded-xl h-8"
                  >
                    <Layers className="size-3.5 mr-1" />
                    Dividir en talles / variantes
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={switchToSimple}
                    className="text-xs rounded-xl h-8"
                  >
                    <Package className="size-3.5 mr-1" />
                    Convertir a stock simple
                  </Button>
                )}
              </div>
            </div>

            {isSimple ? (
              /* MODO SIMPLE EN EDICIÓN */
              <div className="flex flex-col sm:flex-row items-center gap-4 bg-background/80 border border-border/60 p-4 rounded-2xl">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSimpleStock(Math.max(0, simpleStock - 1))}
                    disabled={simpleStock <= 0}
                    className="size-10 rounded-xl bg-muted hover:bg-muted/80 flex items-center justify-center text-foreground font-bold border border-border/50 disabled:opacity-40"
                  >
                    <Minus className="size-4" />
                  </button>
                  <input
                    type="number"
                    min={0}
                    value={simpleStock}
                    onChange={(e) => setSimpleStock(Math.max(0, Number(e.target.value) || 0))}
                    className="w-24 h-10 text-center text-xl font-black bg-transparent border-2 border-primary/40 rounded-xl focus:outline-none focus:border-primary"
                  />
                  <button
                    type="button"
                    onClick={() => setSimpleStock(simpleStock + 1)}
                    className="size-10 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 flex items-center justify-center font-bold"
                  >
                    <Plus className="size-4" />
                  </button>
                  <span className="text-sm font-bold text-muted-foreground ml-2">unidades en depósito</span>
                </div>
              </div>
            ) : (
              /* MODO CON VARIANTES EN EDICIÓN */
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 text-xs px-1">
                  <div className="flex items-center gap-2 bg-background/80 border border-border/60 rounded-xl px-2.5 py-1 shadow-2xs">
                    <span className="text-[11px] font-medium text-muted-foreground">Fijar todos a:</span>
                    <input
                      type="number"
                      min={0}
                      value={bulkQty}
                      onChange={(e) => setBulkQty(Number(e.target.value) || 0)}
                      className="w-10 text-center font-bold border-b border-border text-xs bg-transparent focus:outline-none focus:border-primary"
                    />
                    <button
                      type="button"
                      onClick={applyBulkStock}
                      className="rounded-md bg-primary/10 text-primary hover:bg-primary/20 px-2 py-0.5 font-bold text-[11px] transition-colors"
                    >
                      Aplicar
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5 bg-background border border-border/80 rounded-xl p-1 shadow-2xs focus-within:ring-2 focus-within:ring-primary/20 focus-within:border-primary transition-all ml-auto">
                    <input
                      type="text"
                      placeholder="Nueva variante (ej. 46, XL)"
                      value={customSize}
                      onChange={(e) => setCustomSize(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          addCustomSize();
                        }
                      }}
                      className="w-36 bg-transparent px-2.5 text-xs font-medium focus:outline-none placeholder:text-muted-foreground/60"
                    />
                    <Button
                      type="button"
                      size="sm"
                      onClick={addCustomSize}
                      className="h-7 rounded-lg text-xs font-semibold px-2.5 shadow-xs"
                    >
                      <Plus className="size-3.5 mr-1" />
                      Agregar
                    </Button>
                  </div>
                </div>

                {variants.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-border/80 p-8 text-center bg-card/50">
                    <p className="text-xs text-muted-foreground">
                      No hay variantes configuradas. Agregá una con el botón superior.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3 pt-1">
                    {variants.map((v) => {
                      const hasStock = v.stock > 0;
                      return (
                        <div
                          key={v.size}
                          className="group relative rounded-2xl border border-border/80 bg-card hover:border-primary/50 hover:shadow-md transition-all duration-200 p-3 flex flex-col justify-between gap-2.5 overflow-hidden"
                        >
                          <div className="flex items-start justify-between">
                            <div className="flex flex-col min-w-0">
                              <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground/70">
                                Opción
                              </span>
                              <span className="text-lg font-black tracking-tight text-foreground group-hover:text-primary transition-colors leading-tight mt-0.5 truncate">
                                {v.size}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => removeSize(v.size)}
                              title={`Quitar ${v.size}`}
                              className="opacity-40 hover:opacity-100 group-hover:opacity-80 text-muted-foreground hover:text-destructive hover:bg-destructive/10 p-1.5 rounded-lg transition-all shrink-0"
                            >
                              <Trash2 className="size-3.5" />
                            </button>
                          </div>

                          <div className="flex items-center justify-between bg-muted/60 dark:bg-muted/40 rounded-xl p-1 border border-border/50">
                            <button
                              type="button"
                              onClick={() => setStockForSize(v.size, v.stock - 1)}
                              disabled={v.stock <= 0}
                              className="size-7 rounded-lg bg-background hover:bg-muted active:scale-95 text-foreground disabled:opacity-25 disabled:pointer-events-none shadow-2xs font-bold text-xs flex items-center justify-center transition-all border border-border/40"
                            >
                              <Minus className="size-3.5" />
                            </button>
                            <input
                              type="number"
                              min={0}
                              value={v.stock}
                              onChange={(e) => setStockForSize(v.size, Number(e.target.value) || 0)}
                              className="w-12 text-center text-sm font-black text-foreground bg-transparent focus:outline-none tabular-nums"
                            />
                            <button
                              type="button"
                              onClick={() => setStockForSize(v.size, v.stock + 1)}
                              className="size-7 rounded-lg bg-background hover:bg-primary hover:text-primary-foreground active:scale-95 text-foreground shadow-2xs font-bold text-xs flex items-center justify-center transition-all border border-border/40"
                            >
                              <Plus className="size-3.5" />
                            </button>
                          </div>

                          <div className="flex items-center justify-center text-[11px] font-medium pt-0.5">
                            {hasStock ? (
                              <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-medium text-[11px] bg-emerald-500/10 px-2 py-0.5 rounded-md">
                                <span className="size-1.5 rounded-full bg-emerald-500" />
                                {v.stock} u.
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 text-amber-600 dark:text-amber-400 font-semibold text-[10px] bg-amber-500/10 px-2 py-0.5 rounded-md">
                                <span className="size-1.5 rounded-full bg-amber-500 animate-pulse" />
                                Sin stock
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>

          {/* BOTONES DE ACCIÓN */}
          <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-border/60">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={busy}
              className="rounded-xl px-4 text-xs font-semibold"
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              disabled={busy || isUploadingImages}
              className="rounded-xl px-6 bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-bold shadow-md hover:shadow-lg transition-all"
            >
              {isUploadingImages ? "Subiendo foto..." : busy ? "Guardando..." : "Guardar cambios"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
