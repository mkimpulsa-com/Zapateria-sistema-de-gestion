"use client";

import { FormEvent, useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  Coins,
  ArrowDownLeft,
  ArrowUpRight,
  SlidersHorizontal,
  WalletCards,
  CheckCircle2,
  AlertTriangle,
} from "lucide-react";

interface AdjustCustomerDebtModalProps {
  customer: any | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  busy: boolean;
  bankAccounts?: any[];
  settings?: any;
  onSubmit: (payload: any) => Promise<boolean>;
}

const money = (val: number) =>
  new Intl.NumberFormat("es-AR", {
    style: "currency",
    currency: "ARS",
    maximumFractionDigits: 0,
  }).format(val || 0);

export function AdjustCustomerDebtModal({
  customer,
  open,
  onOpenChange,
  busy,
  bankAccounts = [],
  settings = {},
  onSubmit,
}: AdjustCustomerDebtModalProps) {
  const [type, setType] = useState<"pago" | "cargo" | "ajuste_manual">("pago");
  const [amount, setAmount] = useState<string>("");
  const [currency, setCurrency] = useState<"ARS" | "BRL">("ARS");
  const [paymentMethod, setPaymentMethod] = useState("Efectivo");
  const [bankAccountId, setBankAccountId] = useState("");
  const [registerCash, setRegisterCash] = useState(true);
  const [note, setNote] = useState("");

  const rateArs = Math.max(0.0001, Number(settings?.exchange_rate_ars || settings?.exchange_rate_brl || 250));
  const currentBalance = Number(customer?.balance || 0);
  const numericRawAmount = Math.abs(Number(amount) || 0);
  const numericAmount = currency === "BRL" && type !== "ajuste_manual"
    ? Math.round(numericRawAmount * rateArs)
    : numericRawAmount;
  const isCashMethod = paymentMethod.toLowerCase().includes("efectivo");

  let resultingBalance = currentBalance;
  if (type === "pago") {
    resultingBalance = currentBalance - numericAmount;
  } else if (type === "cargo") {
    resultingBalance = currentBalance + numericAmount;
  } else if (type === "ajuste_manual") {
    resultingBalance = Number(amount) || 0;
  }

  useEffect(() => {
    if (open && customer) {
      // Default to "pago" if customer has debt, or "cargo" if customer balance is 0
      setType(currentBalance > 0 ? "pago" : "cargo");
      setAmount("");
      setCurrency("ARS");
      setNote("");
      setRegisterCash(true);
      setPaymentMethod("Efectivo");
      const firstArs = (bankAccounts || []).find((a: any) => (a.currency || "ARS") === "ARS") || bankAccounts[0];
      setBankAccountId(firstArs ? String(firstArs.id) : "");
    }
  }, [open, customer, currentBalance, bankAccounts]);

  if (!customer) return null;

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (type !== "ajuste_manual" && numericRawAmount <= 0) return;

    const payload = {
      action: "adjust_customer_debt",
      customerId: customer.id,
      type,
      amount: numericRawAmount,
      currency: type === "ajuste_manual" ? "ARS" : currency,
      newBalance: type === "ajuste_manual" ? Number(amount) || 0 : undefined,
      paymentMethod,
      bankAccountId: type === "pago" && registerCash && !isCashMethod ? bankAccountId : undefined,
      registerCashMovement: type === "pago" ? registerCash : false,
      note: note.trim() || (type === "pago" ? (resultingBalance <= 0 ? "Cancelación total de deuda" : "Pago parcial de deuda") : type === "cargo" ? "Cargo en cuenta corriente" : "Ajuste manual de saldo"),
    };

    const ok = await onSubmit(payload);
    if (ok) {
      onOpenChange(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <div className="flex items-center gap-3">
            <span className="grid size-10 place-items-center rounded-xl bg-amber-500/10 text-amber-600">
              <Coins className="size-5" />
            </span>
            <div>
              <DialogTitle className="text-xl">Ajustar saldo / Cobrar</DialogTitle>
              <DialogDescription>
                Cuenta corriente de <span className="font-semibold text-foreground">{customer.name}</span>
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="mt-2 space-y-4">
          {/* Selector de operación */}
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => setType("pago")}
              className={`flex flex-col items-center gap-1.5 rounded-xl border p-2.5 text-xs font-bold transition ${
                type === "pago"
                  ? "border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 shadow-xs"
                  : "border-border bg-card text-muted-foreground hover:bg-muted/40"
              }`}
            >
              <ArrowDownLeft className="size-4 text-emerald-600" />
              <span>Cobrar / Pago</span>
              <span className="text-[10px] font-normal text-muted-foreground">Baja deuda</span>
            </button>

            <button
              type="button"
              onClick={() => setType("cargo")}
              className={`flex flex-col items-center gap-1.5 rounded-xl border p-2.5 text-xs font-bold transition ${
                type === "cargo"
                  ? "border-red-500 bg-red-500/10 text-red-700 dark:text-red-400 shadow-xs"
                  : "border-border bg-card text-muted-foreground hover:bg-muted/40"
              }`}
            >
              <ArrowUpRight className="size-4 text-red-600" />
              <span>Nuevo cargo</span>
              <span className="text-[10px] font-normal text-muted-foreground">Suma deuda</span>
            </button>

            <button
              type="button"
              onClick={() => setType("ajuste_manual")}
              className={`flex flex-col items-center gap-1.5 rounded-xl border p-2.5 text-xs font-bold transition ${
                type === "ajuste_manual"
                  ? "border-primary bg-primary/10 text-primary shadow-xs"
                  : "border-border bg-card text-muted-foreground hover:bg-muted/40"
              }`}
            >
              <SlidersHorizontal className="size-4" />
              <span>Fijar saldo</span>
              <span className="text-[10px] font-normal text-muted-foreground">Saldo exacto</span>
            </button>
          </div>

          {/* Tarjeta de simulación de saldos */}
          <div className="rounded-2xl border bg-muted/25 p-4">
            <div className="flex items-center justify-between text-xs text-muted-foreground mb-1">
              <span>Saldo actual</span>
              <span>{type === "pago" ? "Menos entrega" : type === "cargo" ? "Más nuevo cargo" : "Nuevo saldo"}</span>
              <span className="font-bold">Saldo resultante</span>
            </div>
            <div className="flex items-center justify-between font-bold">
              <span className={`text-base ${currentBalance > 0 ? "text-amber-600 dark:text-amber-400" : "text-foreground"}`}>
                {money(currentBalance)}
              </span>
              <span className="text-muted-foreground text-sm font-normal">
                {type === "pago" && `− ${money(numericAmount)}`}
                {type === "cargo" && `+ ${money(numericAmount)}`}
                {type === "ajuste_manual" && "➔"}
              </span>
              <span className={`text-lg font-black ${resultingBalance > 0 ? "text-red-600" : resultingBalance < 0 ? "text-blue-600" : "text-emerald-600"}`}>
                {money(resultingBalance)}
              </span>
            </div>
            <div className="mt-2 text-xs flex items-center gap-1.5 text-muted-foreground">
              {resultingBalance === 0 ? (
                <span className="flex items-center gap-1 text-emerald-600 font-medium">
                  <CheckCircle2 className="size-3.5" /> El cliente quedará al día (sin deuda).
                </span>
              ) : resultingBalance < 0 ? (
                <span className="text-blue-600 font-medium">
                  El cliente quedará con saldo a favor de {money(Math.abs(resultingBalance))}.
                </span>
              ) : (
                <span className="flex items-center gap-1 text-amber-600 font-medium">
                  <AlertTriangle className="size-3.5" /> Saldo pendiente restante: {money(resultingBalance)}.
                </span>
              )}
            </div>
          </div>

          {/* Campo de Importe */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold">
                {type === "pago"
                  ? "Monto a cobrar / entregar *"
                  : type === "cargo"
                  ? "Monto a cargar a la cuenta *"
                  : "Nuevo saldo exacto en cuenta *"}
              </span>
              {type === "pago" && (
                <div className="inline-flex rounded-lg border bg-muted/60 p-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setCurrency("ARS");
                      if (paymentMethod === "PIX") setPaymentMethod("Transferencia");
                    }}
                    className={`px-2 py-0.5 text-[10px] font-bold rounded-md cursor-pointer ${
                      currency === "ARS" ? "bg-primary text-primary-foreground" : "text-muted-foreground"
                    }`}
                  >
                    $ ARS
                  </button>
                  <button
                    type="button"
                    onClick={() => setCurrency("BRL")}
                    className={`px-2 py-0.5 text-[10px] font-bold rounded-md cursor-pointer ${
                      currency === "BRL" ? "bg-emerald-600 text-white" : "text-muted-foreground"
                    }`}
                  >
                    R$ BRL
                  </button>
                </div>
              )}
            </div>
            <div className="relative">
              <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground font-bold">
                {type === "pago" && currency === "BRL" ? "R$" : "$"}
              </span>
              <Input
                type="number"
                min={type === "ajuste_manual" ? undefined : "0.01"}
                step="any"
                required
                autoFocus
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0"
                className="pl-10 text-lg font-bold rounded-xl h-11"
              />
            </div>
            {type === "pago" && currency === "BRL" && numericRawAmount > 0 && (
              <p className="text-[11px] font-mono text-emerald-700 dark:text-emerald-400">
                Equivalente a descontar de deuda: <strong>{money(numericAmount)}</strong> (1 R$ = ${rateArs.toLocaleString("es-AR")} ARS)
              </p>
            )}
          </div>

          {/* Opciones para Pago / Cobro */}
          {type === "pago" && (
            <div className="space-y-3 rounded-xl border bg-card p-3">
              <label className="grid gap-1.5 text-xs font-semibold">
                <span>Medio de cobro</span>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value)}
                  className="h-10 rounded-xl border bg-background px-3 text-sm font-medium"
                >
                  <option value="Efectivo">Efectivo</option>
                  <option value="Transferencia">Transferencia bancaria</option>
                  {currency === "BRL" && <option value="PIX">⚡ PIX (Reales R$)</option>}
                  <option value="Mercado Pago">Mercado Pago</option>
                  <option value="Tarjeta">Tarjeta Débito / Crédito</option>
                  <option value="Cheque">Cheque</option>
                </select>
              </label>

              {registerCash && !isCashMethod && bankAccounts.length > 0 && (
                <label className="grid gap-1.5 text-xs font-semibold">
                  <span>Cuenta bancaria destino (acredita saldo)</span>
                  <select
                    value={bankAccountId}
                    onChange={(e) => setBankAccountId(e.target.value)}
                    className="h-9 rounded-xl border bg-background px-3 text-xs font-medium"
                  >
                    <option value="">Sin asignar a cuenta bancaria</option>
                    {bankAccounts.map((acc: any) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.name} ({acc.currency || "ARS"})
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <div className="flex items-center justify-between pt-1">
                <div className="space-y-0.5">
                  <p className="text-xs font-bold flex items-center gap-1.5">
                    <WalletCards className="size-3.5 text-primary" />
                    Impactar en el Cierre de Caja del turno
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {isCashMethod
                      ? "Suma positivamente (+) al efectivo esperado del cajón en el cierre."
                      : `Suma positivamente (+) al cierre en medios digitales (${paymentMethod}) sin inflar el efectivo físico.`}
                  </p>
                </div>
                <Switch
                  checked={registerCash}
                  onCheckedChange={setRegisterCash}
                />
              </div>
            </div>
          )}

          {/* Motivo o Nota */}
          <label className="grid gap-1.5 text-sm font-semibold">
            <span>Concepto o nota de referencia</span>
            <Input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={
                type === "pago"
                  ? "Ej. Pago cuota 1 / Cancelación de deuda en efectivo"
                  : type === "cargo"
                  ? "Ej. Retiro de mercadería adicional / Flete especial"
                  : "Ej. Regularización de saldo acordado"
              }
              className="rounded-xl"
            />
          </label>

          <div className="flex justify-end gap-2 border-t pt-4">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={busy}
              className="rounded-xl"
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              disabled={busy || (type !== "ajuste_manual" && numericAmount <= 0)}
              className="rounded-xl bg-[#ff7a5c] hover:bg-[#e9684c] text-white"
            >
              {busy
                ? "Guardando..."
                : type === "pago"
                ? `Registrar cobro de ${money(numericAmount)}`
                : type === "cargo"
                ? `Cargar ${money(numericAmount)} a la cuenta`
                : "Aplicar ajuste de saldo"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
