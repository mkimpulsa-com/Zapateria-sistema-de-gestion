"use client";

import { useMemo, useState } from "react";
import { doc, updateDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { uploadProductImage } from "@/lib/store-service";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { UploadCloud, CheckCircle2, AlertTriangle, Loader2, RefreshCw } from "lucide-react";

interface MigrateExternalImagesCardProps {
  products: any[];
  uid: string;
  onFinished?: () => void;
  setToast?: (msg: string) => void;
}

const isExternalHttpUrl = (url?: string) => {
  const clean = String(url || "").trim();
  if (!clean.startsWith("http://") && !clean.startsWith("https://")) return false;
  if (clean.includes("firebasestorage.googleapis.com") || clean.includes("storage.googleapis.com")) {
    return false;
  }
  return true;
};

async function fetchExternalImageBlob(url: string): Promise<Blob | null> {
  // 1. Intento vía wsrv.nl (devuelve WebP optimizado + cabeceras CORS)
  try {
    const proxyUrl = `https://wsrv.nl/?url=${encodeURIComponent(url)}&output=webp&w=1000&q=82`;
    const res = await fetch(proxyUrl, { mode: "cors" });
    if (res.ok) {
      const blob = await res.blob();
      if (blob && blob.size > 100 && blob.type.startsWith("image/")) return blob;
    }
  } catch {}

  // 2. Fallback directo con CORS
  try {
    const res = await fetch(url, { mode: "cors", referrerPolicy: "no-referrer" });
    if (res.ok) {
      const blob = await res.blob();
      if (blob && blob.size > 100 && blob.type.startsWith("image/")) return blob;
    }
  } catch {}

  return null;
}

export function MigrateExternalImagesCard({
  products = [],
  uid,
  onFinished,
  setToast,
}: MigrateExternalImagesCardProps) {
  const externalProducts = useMemo(() => {
    return (products || []).filter((p: any) => {
      const imgs: string[] = Array.isArray(p.images) && p.images.length > 0
        ? p.images
        : (p.image_url ? [p.image_url] : []);
      return imgs.some((u) => isExternalHttpUrl(u));
    });
  }, [products]);

  const [running, setRunning] = useState(false);
  const [processed, setProcessed] = useState(0);
  const [migratedCount, setMigratedCount] = useState(0);
  const [failedItems, setFailedItems] = useState<Array<{ name: string; sku?: string }>>([]);
  const [done, setDone] = useState(false);

  const handleMigrate = async () => {
    if (!db || !uid || externalProducts.length === 0) return;
    setRunning(true);
    setProcessed(0);
    setMigratedCount(0);
    setFailedItems([]);
    setDone(false);

    let okCount = 0;
    const failed: Array<{ name: string; sku?: string }> = [];
    const total = externalProducts.length;
    const batchSize = 3;

    for (let i = 0; i < total; i += batchSize) {
      const chunk = externalProducts.slice(i, i + batchSize);
      await Promise.all(
        chunk.map(async (p: any) => {
          try {
            const rawImgs: string[] = Array.isArray(p.images) && p.images.length > 0
              ? [...p.images]
              : (p.image_url ? [String(p.image_url)] : []);

            let changed = false;
            const nextImgs: string[] = [];

            for (const imgUrl of rawImgs) {
              if (!isExternalHttpUrl(imgUrl)) {
                nextImgs.push(imgUrl);
                continue;
              }
              const blob = await fetchExternalImageBlob(imgUrl);
              if (blob) {
                const file = new File([blob], `migrated-${p.id}-${Date.now()}.webp`, {
                  type: blob.type || "image/webp",
                });
                const permanentUrl = await uploadProductImage(file, uid);
                if (permanentUrl && !isExternalHttpUrl(permanentUrl)) {
                  nextImgs.push(permanentUrl);
                  changed = true;
                  continue;
                }
              }
              nextImgs.push(imgUrl);
            }

            if (changed) {
              const primary = nextImgs[0] || "";
              await updateDoc(doc(db!, "users", uid, "products", String(p.id)), {
                image_url: primary,
                images: nextImgs,
                updated_at: new Date().toISOString(),
              });
              okCount += 1;
            } else {
              failed.push({ name: p.name || "Producto", sku: p.sku });
            }
          } catch {
            failed.push({ name: p.name || "Producto", sku: p.sku });
          } finally {
            setProcessed((prev) => prev + 1);
            setMigratedCount(okCount);
            setFailedItems([...failed]);
          }
        })
      );
    }

    setRunning(false);
    setDone(true);
    setToast?.(`Migración finalizada: ${okCount} fotos guardadas permanentemente en tu servidor.`);
    onFinished?.();
  };

  const progressPct = externalProducts.length > 0
    ? Math.min(100, Math.round((processed / externalProducts.length) * 100))
    : 0;

  return (
    <div className="rounded-2xl border border-primary/30 bg-primary/5 p-5 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <UploadCloud className="size-5 text-primary" />
            <p className="font-bold text-sm text-foreground">
              Migrar fotos externas a tu servidor (Firebase Storage)
            </p>
            <Badge
              variant="outline"
              className={
                externalProducts.length > 0
                  ? "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 text-[11px] font-bold"
                  : "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold"
              }
            >
              {externalProducts.length} {externalProducts.length === 1 ? "producto externo" : "productos externos"}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground max-w-2xl">
            Descarga automáticamente las fotos que hoy apuntan a sitios de terceros (Mercado Libre, Saphirus, Bing, etc.) y las guarda en formato WebP en tu propio Firebase Storage para que carguen siempre en todos los celulares, iPhone y WhatsApp.
          </p>
        </div>

        <Button
          type="button"
          disabled={running || externalProducts.length === 0}
          onClick={handleMigrate}
          className="rounded-xl gap-2 font-bold shrink-0"
        >
          {running ? (
            <>
              <Loader2 className="size-4 animate-spin" />
              Migrando ({processed}/{externalProducts.length})…
            </>
          ) : (
            <>
              <RefreshCw className="size-4" />
              {externalProducts.length > 0 ? "Migrar fotos ahora" : "Todas las fotos están migradas"}
            </>
          )}
        </Button>
      </div>

      {running && (
        <div className="space-y-1.5 pt-1">
          <div className="h-2.5 w-full rounded-full bg-muted overflow-hidden">
            <div
              className="h-full bg-primary transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <div className="flex justify-between text-[11px] font-semibold text-muted-foreground">
            <span>Procesados: {processed} de {externalProducts.length} ({progressPct}%)</span>
            <span className="text-emerald-600 dark:text-emerald-400">Migradas: {migratedCount}</span>
          </div>
        </div>
      )}

      {done && (
        <div className="rounded-xl border bg-background/80 p-3 space-y-2 text-xs">
          <div className="flex items-center gap-2 font-bold text-emerald-700 dark:text-emerald-400">
            <CheckCircle2 className="size-4 shrink-0" />
            <span>{migratedCount} productos migrados permanentemente a tu Firebase Storage.</span>
          </div>
          {failedItems.length > 0 && (
            <div className="space-y-1 pt-1 border-t">
              <p className="font-bold text-amber-700 dark:text-amber-400 flex items-center gap-1.5">
                <AlertTriangle className="size-3.5 shrink-0" />
                {failedItems.length} productos tienen enlaces externos caídos/bloqueados (reemplazalos con Ctrl+V desde Productos):
              </p>
              <div className="max-h-28 overflow-y-auto flex flex-wrap gap-1.5 pt-1">
                {failedItems.map((item, idx) => (
                  <span key={idx} className="rounded bg-amber-500/10 border border-amber-500/30 px-2 py-0.5 text-[10.5px] font-semibold text-foreground">
                    {item.name}{item.sku ? ` (${item.sku})` : ""}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
