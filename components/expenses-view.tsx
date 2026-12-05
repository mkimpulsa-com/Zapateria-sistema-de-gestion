"use client";

import { useState, useMemo, FormEvent } from "react";
import {
  Receipt,
  Plus,
  Search,
  Pencil,
  Trash2,
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  Tag,
  Calendar,
  Wallet,
  Building2,
  TrendingDown,
  Filter,
  Coins,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatMoney } from "@/lib/currency";

export interface ExpenseItem {
  id: string;
  title: string;
  category: string;
  amount: number;
  currency: "ARS" | "BRL";
  amount_ars?: number;
  date: string;
  status: "pagado" | "pendiente";
  payment_method?: string;
  deduct_from?: "none" | "cash" | "petty_cash" | "bank" | string;
  bank_account_id?: string | null;
  bank_account_name?: string | null;
  receipt_ref?: string;
  notes?: string;
  created_by?: string;
  created_by_name?: string;
  created_at: string;
  paid_at?: string | null;
}

interface ExpensesViewProps {
  data: any;
  action: (payload: any, successMessage: string) => Promise<any>;
  isCashier?: boolean;
  user?: any;
  staffProfile?: any;
}

const EXPENSE_CATEGORIES = [
  "Alquiler del Local",
  "Servicios (Luz / Agua / Internet)",
  "Sueldos y Personal",
  "Mercadería / Compras",
  "Fletes y Envíos",
  "Limpieza e Insumos",
  "Mantenimiento y Reparaciones",
  "Impuestos y Tasas",
  "Publicidad y Marketing",
  "Refrigerio / Viáticos",
  "Retiro del Dueño",
  "Gastos Generales",
];

function formatDateLabel(dateStr?: string) {
  if (!dateStr) return "-";
  const clean = dateStr.slice(0, 10);
  const parts = clean.split("-");
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
  return clean;
}

export function ExpensesView({
  data,
  action,
  isCashier = false,
  user,
  staffProfile,
}: ExpensesViewProps) {
  const expenses: ExpenseItem[] = useMemo(() => {
    return Array.isArray(data?.expenses) ? data.expenses : [];
  }, [data?.expenses]);

  const rateArs = Math.max(
    0.0001,
    Number(data?.settings?.exchange_rate_ars || data?.settings?.exchange_rate_brl || 250)
  );
  const bankAccounts = Array.isArray(data?.bankAccounts) ? data.bankAccounts : [];

  // Filtros
  const [periodFilter, setPeriodFilter] = useState<"today" | "7d" | "this_month" | "last_month" | "all">("this_month");
  const [statusFilter, setStatusFilter] = useState<"all" | "pagado" | "pendiente">("all");
  const [currencyFilter, setCurrencyFilter] = useState<"ALL" | "ARS" | "BRL">("ALL");
  const [categoryFilter, setCategoryFilter] = useState<string>("ALL");
  const [search, setSearch] = useState("");

  // Modal crear / editar
  const [modalOpen, setModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<ExpenseItem | null>(null);
  const [deletingExpense, setDeletingExpense] = useState<ExpenseItem | null>(null);
  const [busy, setBusy] = useState(false);

  // Campos del formulario
  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState<"ARS" | "BRL">("ARS");
  const [category, setCategory] = useState(EXPENSE_CATEGORIES[0]);
  const [customCategory, setCustomCategory] = useState("");
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [status, setStatus] = useState<"pagado" | "pendiente">("pagado");
  const [paymentMethod, setPaymentMethod] = useState("Efectivo");
  const [deductFrom, setDeductFrom] = useState<"none" | "cash" | "petty_cash" | "bank">("none");
  const [bankAccountId, setBankAccountId] = useState("");
  const [receiptRef, setReceiptRef] = useState("");
  const [notes, setNotes] = useState("");

  const allCategories = useMemo(() => {
    const set = new Set<string>(EXPENSE_CATEGORIES);
    expenses.forEach((e) => {
      if (e.category) set.add(e.category);
    });
    return Array.from(set);
  }, [expenses]);

  const openCreateModal = () => {
    setEditingExpense(null);
    setTitle("");
    setAmount("");
    setCurrency(data?.settings?.currency === "BRL" ? "BRL" : "ARS");
    setCategory("Gastos Generales");
    setCustomCategory("");
    setDate(new Date().toISOString().slice(0, 10));
    setStatus("pagado");
    setPaymentMethod("Efectivo");
    setDeductFrom("none");
    setBankAccountId(bankAccounts[0]?.id ? String(bankAccounts[0].id) : "");
    setReceiptRef("");
    setNotes("");
    setModalOpen(true);
  };

  const openEditModal = (exp: ExpenseItem) => {
    setEditingExpense(exp);
    setTitle(exp.title || "");
    setAmount(String(exp.amount || ""));
    setCurrency(exp.currency === "BRL" ? "BRL" : "ARS");
    if (EXPENSE_CATEGORIES.includes(exp.category)) {
      setCategory(exp.category);
      setCustomCategory("");
    } else {
      setCategory("__custom__");
      setCustomCategory(exp.category || "");
    }
    setDate((exp.date || exp.created_at || new Date().toISOString()).slice(0, 10));
    setStatus(exp.status === "pendiente" ? "pendiente" : "pagado");
    setPaymentMethod(exp.payment_method || "Efectivo");
    setDeductFrom((exp.deduct_from as any) || "none");
    setBankAccountId(exp.bank_account_id ? String(exp.bank_account_id) : "");
    setReceiptRef(exp.receipt_ref || "");
    setNotes(exp.notes || "");
    setModalOpen(true);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const numAmount = Number(amount);
    if (!title.trim() || !(numAmount > 0)) return;
    const finalCategory = category === "__custom__" ? (customCategory.trim() || "Gastos Generales") : category;

    setBusy(true);
    try {
      if (editingExpense) {
        const res = await action(
          {
            action: "update_expense",
            id: editingExpense.id,
            title: title.trim(),
            amount: numAmount,
            currency,
            category: finalCategory,
            date,
            status,
            paymentMethod,
            receiptRef: receiptRef.trim(),
            notes: notes.trim(),
          },
          "Gasto actualizado correctamente"
        );
        if (res) setModalOpen(false);
      } else {
        const res = await action(
          {
            action: "create_expense",
            title: title.trim(),
            amount: numAmount,
            currency,
            category: finalCategory,
            date,
            status,
            paymentMethod,
            deductFrom: status === "pagado" ? deductFrom : "none",
            bankAccountId: status === "pagado" && deductFrom === "bank" ? bankAccountId : undefined,
            receiptRef: receiptRef.trim(),
            notes: notes.trim(),
            cashierId: user?.uid || null,
            cashierName: isCashier ? (staffProfile?.name || user?.email || "Cajera") : "Administrador",
          },
          status === "pagado" ? "Gasto registrado correctamente" : "Gasto pendiente anotado correctamente"
        );
        if (res) setModalOpen(false);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleToggleStatus = async (exp: ExpenseItem) => {
    const nextStatus = exp.status === "pendiente" ? "pagado" : "pendiente";
    await action(
      {
        action: "toggle_expense_status",
        id: exp.id,
        status: nextStatus,
      },
      nextStatus === "pagado" ? "Gasto marcado como pagado" : "Gasto marcado como pendiente"
    );
  };

  const handleDelete = async () => {
    if (!deletingExpense) return;
    setBusy(true);
    try {
      await action(
        { action: "delete_expense", id: deletingExpense.id },
        "Gasto eliminado del registro"
      );
      setDeletingExpense(null);
    } finally {
      setBusy(false);
    }
  };

  // Filtrado de gastos
  const filteredExpenses = useMemo(() => {
    const nowDate = new Date();
    const todayStr = nowDate.toISOString().slice(0, 10);
    const sevenDaysAgo = new Date(nowDate);
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
    const sevenDaysStr = sevenDaysAgo.toISOString().slice(0, 10);

    const thisMonthPrefix = todayStr.slice(0, 7);
    const lastMonthDate = new Date(nowDate.getFullYear(), nowDate.getMonth() - 1, 1);
    const lastMonthPrefix = `${lastMonthDate.getFullYear()}-${String(lastMonthDate.getMonth() + 1).padStart(2, "0")}`;
    const q = search.trim().toLowerCase();

    return expenses.filter((exp) => {
      const expDate = String(exp.date || exp.created_at || "").slice(0, 10);
      if (periodFilter === "today" && expDate !== todayStr) return false;
      if (periodFilter === "7d" && expDate < sevenDaysStr) return false;
      if (periodFilter === "this_month" && !expDate.startsWith(thisMonthPrefix)) return false;
      if (periodFilter === "last_month" && !expDate.startsWith(lastMonthPrefix)) return false;

      if (statusFilter !== "all" && exp.status !== statusFilter) return false;
      if (currencyFilter !== "ALL" && (exp.currency || "ARS") !== currencyFilter) return false;
      if (categoryFilter !== "ALL" && exp.category !== categoryFilter) return false;

      if (q) {
        const hay = [exp.title, exp.category, exp.receipt_ref, exp.notes, exp.payment_method, exp.created_by_name]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [expenses, periodFilter, statusFilter, currencyFilter, categoryFilter, search]);

  // Métricas del período filtrado
  const stats = useMemo(() => {
    let totalArs = 0;
    let totalBrl = 0;
    let totalEquivArs = 0;
    let paidEquivArs = 0;
    let paidCount = 0;
    let pendingEquivArs = 0;
    let pendingCount = 0;
    const byCategory: Record<string, number> = {};

    filteredExpenses.forEach((exp) => {
      const amt = Number(exp.amount) || 0;
      const cur = exp.currency === "BRL" ? "BRL" : "ARS";
      const equiv = cur === "BRL" ? Math.round(amt * rateArs) : amt;

      if (cur === "BRL") totalBrl += amt;
      else totalArs += amt;
      totalEquivArs += equiv;

      if (exp.status === "pendiente") {
        pendingEquivArs += equiv;
        pendingCount += 1;
      } else {
        paidEquivArs += equiv;
        paidCount += 1;
      }

      const cat = exp.category || "Gastos Generales";
      byCategory[cat] = (byCategory[cat] || 0) + equiv;
    });

    const sortedCategories = Object.entries(byCategory).sort((a, b) => b[1] - a[1]);
    const topCategory = sortedCategories[0] || null;

    return {
      totalArs,
      totalBrl,
      totalEquivArs,
      paidEquivArs,
      paidCount,
      pendingEquivArs,
      pendingCount,
      topCategory,
      sortedCategories: sortedCategories.slice(0, 5),
    };
  }, [filteredExpenses, rateArs]);

  const exportCsv = () => {
    const headers = ["Fecha", "Concepto", "Categoría", "Estado", "Moneda", "Monto", "Equiv. ARS", "Medio de Pago", "Comprobante", "Notas", "Registrado por"];
    const rows = filteredExpenses.map((e) => {
      const equiv = e.currency === "BRL" ? Math.round((Number(e.amount) || 0) * rateArs) : Number(e.amount) || 0;
      return [
        formatDateLabel(e.date || e.created_at),
        e.title || "",
        e.category || "",
        e.status === "pendiente" ? "Pendiente" : "Pagado",
        e.currency || "ARS",
        String(e.amount || 0),
        String(equiv),
        e.payment_method || "",
        e.receipt_ref || "",
        e.notes || "",
        e.created_by_name || "",
      ].map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(",");
    });
    const csv = "\uFEFF" + [headers.join(","), ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `gastos-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const parsedFormAmount = Number(amount) || 0;
  const equivPreview = currency === "BRL"
    ? formatMoney(Math.round(parsedFormAmount * rateArs), "ARS")
    : formatMoney(Math.round((parsedFormAmount / rateArs) * 100) / 100, "BRL");

  return (
    <div className="space-y-6">
      {/* Encabezado */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-primary">
            Administración financiera
          </p>
          <h2 className="mt-1 text-2xl sm:text-3xl font-extrabold tracking-tight text-foreground">
            Control de Gastos
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Anotá y controlá todos los gastos del local en Pesos o Reales, pagados o pendientes por vencer.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={exportCsv}
            disabled={filteredExpenses.length === 0}
            className="gap-2 rounded-xl"
          >
            <FileSpreadsheet className="size-4 text-emerald-600" />
            Exportar Excel
          </Button>
          <Button
            type="button"
            onClick={openCreateModal}
            className="gap-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold shadow-md"
          >
            <Plus className="size-4" />
            Anotar gasto
          </Button>
        </div>
      </div>

      {/* Tarjetas KPI */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="border-rose-500/20 bg-gradient-to-br from-rose-500/5 to-transparent">
          <CardContent className="p-5">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Total Gastos (Período)
                </p>
                <p className="mt-2 text-2xl font-black tracking-tight text-rose-600 dark:text-rose-400 tabular-nums">
                  {formatMoney(stats.totalEquivArs, "ARS")}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {stats.totalArs > 0 && <span>{formatMoney(stats.totalArs, "ARS")}</span>}
                  {stats.totalArs > 0 && stats.totalBrl > 0 && <span> · </span>}
                  {stats.totalBrl > 0 && <span className="text-emerald-600 font-semibold">{formatMoney(stats.totalBrl, "BRL")}</span>}
                  {stats.totalArs === 0 && stats.totalBrl === 0 && <span>Sin gastos en el período</span>}
                </p>
              </div>
              <span className="grid size-11 place-items-center rounded-2xl bg-rose-500/15 text-rose-600">
                <TrendingDown className="size-5" />
              </span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Gastos Pagados
                </p>
                <p className="mt-2 text-2xl font-black tracking-tight text-foreground tabular-nums">
                  {formatMoney(stats.paidEquivArs, "ARS")}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {stats.paidCount} {stats.paidCount === 1 ? "gasto abonado" : "gastos abonados"}
                </p>
              </div>
              <span className="grid size-11 place-items-center rounded-2xl bg-emerald-500/15 text-emerald-600">
                <CheckCircle2 className="size-5" />
              </span>
            </div>
          </CardContent>
        </Card>

        <Card className={stats.pendingCount > 0 ? "border-amber-500/35 bg-amber-500/5" : ""}>
          <CardContent className="p-5">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Pendientes por Pagar
                </p>
                <p className="mt-2 text-2xl font-black tracking-tight text-amber-600 dark:text-amber-400 tabular-nums">
                  {formatMoney(stats.pendingEquivArs, "ARS")}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {stats.pendingCount} {stats.pendingCount === 1 ? "gasto pendiente" : "gastos pendientes"}
                </p>
              </div>
              <span className="grid size-11 place-items-center rounded-2xl bg-amber-500/15 text-amber-600">
                <Clock className="size-5" />
              </span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <div className="flex items-start justify-between">
              <div className="min-w-0 pr-2">
                <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Mayor Categoría
                </p>
                <p className="mt-2 text-lg font-extrabold tracking-tight text-foreground truncate">
                  {stats.topCategory ? stats.topCategory[0] : "—"}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {stats.topCategory && stats.totalEquivArs > 0
                    ? `${formatMoney(stats.topCategory[1], "ARS")} (${Math.round((stats.topCategory[1] / stats.totalEquivArs) * 100)}%)`
                    : "Aún sin registros"}
                </p>
              </div>
              <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-primary/15 text-primary">
                <Tag className="size-5" />
              </span>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Distribución rápida por categoría */}
      {stats.sortedCategories.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold text-muted-foreground flex items-center gap-1">
            <Filter className="size-3.5" /> Top rubros:
          </span>
          {stats.sortedCategories.map(([cat, val]) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(categoryFilter === cat ? "ALL" : cat)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-all cursor-pointer ${
                categoryFilter === cat
                  ? "bg-primary text-primary-foreground border-primary shadow-xs"
                  : "bg-card hover:bg-muted text-foreground border-border"
              }`}
            >
              <span>{cat}</span>
              <span className="font-mono font-bold opacity-85">{formatMoney(val, "ARS")}</span>
            </button>
          ))}
        </div>
      )}

      {/* Barra de filtros */}
      <Card>
        <CardContent className="p-4 space-y-3">
          <div className="grid gap-3 md:grid-cols-[1fr_auto_auto_auto]">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar gasto por concepto, comprobante o nota..."
                className="pl-9 h-10 rounded-xl"
              />
            </div>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="h-10 rounded-xl border bg-background px-3 text-xs font-semibold"
            >
              <option value="ALL">Todas las categorías</option>
              {allCategories.map((cat) => (
                <option key={cat} value={cat}>{cat}</option>
              ))}
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as any)}
              className="h-10 rounded-xl border bg-background px-3 text-xs font-semibold"
            >
              <option value="all">Todos los estados</option>
              <option value="pagado">✓ Solo Pagados</option>
              <option value="pendiente">⏳ Solo Pendientes</option>
            </select>

            <select
              value={currencyFilter}
              onChange={(e) => setCurrencyFilter(e.target.value as any)}
              className="h-10 rounded-xl border bg-background px-3 text-xs font-semibold"
            >
              <option value="ALL">Todas las monedas</option>
              <option value="ARS">🇦🇷 Solo Pesos ($ ARS)</option>
              <option value="BRL">🇧🇷 Solo Reales (R$ BRL)</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ["today", "Hoy"],
                  ["7d", "Últimos 7 días"],
                  ["this_month", "Este mes"],
                  ["last_month", "Mes pasado"],
                  ["all", "Todo el historial"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setPeriodFilter(key)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-all cursor-pointer ${
                    periodFilter === key
                      ? "bg-primary text-primary-foreground shadow-xs"
                      : "bg-muted/60 text-muted-foreground hover:text-foreground hover:bg-muted"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <span className="text-xs text-muted-foreground font-medium">
              Mostrando <strong>{filteredExpenses.length}</strong> {filteredExpenses.length === 1 ? "gasto" : "gastos"}
            </span>
          </div>
        </CardContent>
      </Card>

      {/* Tabla de Gastos */}
      <Card className="overflow-hidden">
        <CardHeader className="pb-2 flex-row items-center justify-between">
          <CardTitle className="text-base font-bold flex items-center gap-2">
            <Receipt className="size-4 text-rose-600" />
            Listado de Gastos Registrados
          </CardTitle>
        </CardHeader>
        <CardContent className="px-2 sm:px-5 pb-4">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="text-xs font-bold">Fecha</TableHead>
                  <TableHead className="text-xs font-bold">Concepto / Detalle</TableHead>
                  <TableHead className="text-xs font-bold">Categoría</TableHead>
                  <TableHead className="text-xs font-bold">Medio / Origen</TableHead>
                  <TableHead className="text-xs font-bold">Estado</TableHead>
                  <TableHead className="text-right text-xs font-bold">Monto</TableHead>
                  <TableHead className="text-right text-xs font-bold">Acciones</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredExpenses.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="py-12 text-center">
                      <div className="flex flex-col items-center gap-2 text-muted-foreground">
                        <Receipt className="size-10 opacity-30" />
                        <p className="font-semibold text-sm text-foreground">No hay gastos registrados en este filtro</p>
                        <p className="text-xs">Usá el botón "Anotar gasto" para cargar tu primer gasto.</p>
                        <Button type="button" size="sm" onClick={openCreateModal} className="mt-2 gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white">
                          <Plus className="size-4" /> Anotar gasto
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredExpenses.map((exp) => {
                    const isBrl = exp.currency === "BRL";
                    const equivArs = isBrl ? Math.round((Number(exp.amount) || 0) * rateArs) : Number(exp.amount) || 0;
                    const originLabel =
                      exp.deduct_from === "cash"
                        ? "Descontado de Caja"
                        : exp.deduct_from === "petty_cash"
                          ? "Descontado de Caja Chica"
                          : exp.deduct_from === "bank"
                            ? `Banco: ${exp.bank_account_name || "Cuenta"}`
                            : "Solo anotado";

                    return (
                      <TableRow key={exp.id} className="hover:bg-muted/30">
                        <TableCell className="whitespace-nowrap font-mono text-xs font-semibold text-muted-foreground">
                          <div className="flex items-center gap-1.5">
                            <Calendar className="size-3.5 opacity-70" />
                            {formatDateLabel(exp.date || exp.created_at)}
                          </div>
                        </TableCell>
                        <TableCell className="max-w-xs">
                          <p className="font-bold text-sm text-foreground">{exp.title}</p>
                          <div className="flex flex-wrap items-center gap-2 mt-0.5 text-[11px] text-muted-foreground">
                            {exp.receipt_ref && <span className="font-mono bg-muted px-1.5 py-0.2 rounded">Comp: {exp.receipt_ref}</span>}
                            {exp.notes && <span className="truncate max-w-[240px]">{exp.notes}</span>}
                          </div>
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline" className="text-[11px] font-semibold">
                            {exp.category || "Gastos Generales"}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs">
                          <p className="font-semibold text-foreground">{exp.payment_method || "Efectivo"}</p>
                          <p className="text-[10px] text-muted-foreground">{originLabel}</p>
                        </TableCell>
                        <TableCell>
                          <button
                            type="button"
                            onClick={() => handleToggleStatus(exp)}
                            title="Hacé clic para cambiar entre Pagado y Pendiente"
                            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold border transition-all cursor-pointer ${
                              exp.status === "pendiente"
                                ? "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35 hover:bg-amber-500/25"
                                : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/35 hover:bg-emerald-500/25"
                            }`}
                          >
                            {exp.status === "pendiente" ? (
                              <>
                                <Clock className="size-3" /> Pendiente
                              </>
                            ) : (
                              <>
                                <CheckCircle2 className="size-3" /> Pagado
                              </>
                            )}
                          </button>
                        </TableCell>
                        <TableCell className="text-right whitespace-nowrap">
                          <p className="font-mono font-black text-sm text-rose-600 dark:text-rose-400">
                            - {formatMoney(exp.amount, exp.currency || "ARS")}
                          </p>
                          {isBrl && (
                            <p className="font-mono text-[10px] text-muted-foreground">
                              ≈ {formatMoney(equivArs, "ARS")}
                            </p>
                          )}
                        </TableCell>
                        <TableCell className="text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              onClick={() => openEditModal(exp)}
                              className="size-8 rounded-lg text-muted-foreground hover:text-primary"
                              title="Editar gasto"
                            >
                              <Pencil className="size-3.5" />
                            </Button>
                            {!isCashier && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                onClick={() => setDeletingExpense(exp)}
                                className="size-8 rounded-lg text-muted-foreground hover:text-destructive"
                                title="Eliminar gasto"
                              >
                                <Trash2 className="size-3.5" />
                              </Button>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      {/* Modal Crear / Editar Gasto */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg rounded-3xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-lg font-extrabold">
              <span className="grid size-9 place-items-center rounded-xl bg-rose-500/15 text-rose-600">
                <Receipt className="size-5" />
              </span>
              {editingExpense ? "Editar gasto" : "Anotar nuevo gasto"}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Registrá el concepto, el monto en Pesos o Reales y el estado del pago.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="space-y-4 pt-2">
            <div>
              <label className="grid gap-1.5 text-xs font-bold">
                <span>Concepto / Descripción del gasto *</span>
                <Input
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Ej: Pago de luz local, Flete mercadería, Artículos de limpieza..."
                  className="h-10 rounded-xl"
                />
              </label>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-bold">Monto *</span>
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
                </div>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-muted-foreground font-mono">
                    {currency === "BRL" ? "R$" : "$"}
                  </span>
                  <Input
                    type="number"
                    min={0.01}
                    step="any"
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="0.00"
                    className="h-10 rounded-xl pl-9 font-mono font-bold text-base"
                  />
                </div>
                {parsedFormAmount > 0 && (
                  <p className="mt-1 text-[10px] font-mono text-muted-foreground text-right">
                    ≈ {equivPreview}
                  </p>
                )}
              </div>

              <div>
                <label className="grid gap-1.5 text-xs font-bold">
                  <span>Fecha del gasto *</span>
                  <Input
                    type="date"
                    required
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="h-10 rounded-xl"
                  />
                </label>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="grid gap-1.5 text-xs font-bold">
                  <span>Categoría / Rubro</span>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="h-10 w-full rounded-xl border bg-background px-3 text-sm"
                  >
                    {EXPENSE_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>{cat}</option>
                    ))}
                    <option value="__custom__">+ Otra categoría...</option>
                  </select>
                </label>
                {category === "__custom__" && (
                  <Input
                    value={customCategory}
                    onChange={(e) => setCustomCategory(e.target.value)}
                    placeholder="Escribí el nombre de la categoría"
                    className="mt-2 h-9 rounded-xl text-xs"
                  />
                )}
              </div>

              <div>
                <label className="grid gap-1.5 text-xs font-bold">
                  <span>Medio de pago</span>
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value)}
                    className="h-10 w-full rounded-xl border bg-background px-3 text-sm"
                  >
                    <option value="Efectivo">Efectivo</option>
                    <option value="Transferencia">Transferencia</option>
                    {currency === "BRL" && <option value="PIX">⚡ PIX</option>}
                    <option value="Tarjeta">Tarjeta</option>
                    <option value="Mercado Pago">Mercado Pago</option>
                    <option value="Otro">Otro</option>
                  </select>
                </label>
              </div>
            </div>

            {/* Estado */}
            <div className="space-y-1.5">
              <span className="text-xs font-bold block">Estado del gasto</span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setStatus("pagado")}
                  className={`flex items-center justify-center gap-2 rounded-xl border p-2.5 text-xs font-bold transition-all cursor-pointer ${
                    status === "pagado"
                      ? "border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                      : "border-border bg-background text-muted-foreground hover:bg-muted"
                  }`}
                >
                  <CheckCircle2 className="size-4" /> Ya Pagado
                </button>
                <button
                  type="button"
                  onClick={() => setStatus("pendiente")}
                  className={`flex items-center justify-center gap-2 rounded-xl border p-2.5 text-xs font-bold transition-all cursor-pointer ${
                    status === "pendiente"
                      ? "border-amber-500 bg-amber-500/15 text-amber-700 dark:text-amber-300"
                      : "border-border bg-background text-muted-foreground hover:bg-muted"
                  }`}
                >
                  <Clock className="size-4" /> Pendiente por Pagar
                </button>
              </div>
            </div>

            {/* Descontar de origen (solo al crear un gasto pagado) */}
            {!editingExpense && status === "pagado" && (
              <div className="rounded-xl border border-border/80 bg-muted/30 p-3 space-y-2.5">
                <label className="grid gap-1.5 text-xs font-bold">
                  <span className="flex items-center gap-1.5">
                    <Wallet className="size-3.5 text-primary" />
                    ¿Descontar este gasto de alguna caja o banco?
                  </span>
                  <select
                    value={deductFrom}
                    onChange={(e) => setDeductFrom(e.target.value as any)}
                    className="h-9 w-full rounded-lg border bg-background px-2.5 text-xs font-semibold"
                  >
                    <option value="none">No — Solo anotar en el registro de gastos</option>
                    <option value="cash">Sí — Descontar de Caja del turno (Efectivo)</option>
                    <option value="petty_cash">Sí — Descontar de Caja Chica</option>
                    {bankAccounts.length > 0 && (
                      <option value="bank">Sí — Descontar de Cuenta Bancaria</option>
                    )}
                  </select>
                </label>

                {deductFrom === "bank" && bankAccounts.length > 0 && (
                  <label className="grid gap-1 text-xs font-semibold">
                    <span className="flex items-center gap-1 text-muted-foreground">
                      <Building2 className="size-3.5" /> Cuenta bancaria a debitar
                    </span>
                    <select
                      value={bankAccountId}
                      onChange={(e) => setBankAccountId(e.target.value)}
                      className="h-9 w-full rounded-lg border bg-background px-2.5 text-xs font-semibold"
                    >
                      {bankAccounts.map((acc: any) => (
                        <option key={acc.id} value={acc.id}>
                          {acc.name} ({acc.currency || "ARS"} · Saldo: {formatMoney(acc.balance || 0, acc.currency || "ARS")})
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1.5 text-xs font-bold">
                <span>Nº Factura / Comprobante (opcional)</span>
                <Input
                  value={receiptRef}
                  onChange={(e) => setReceiptRef(e.target.value)}
                  placeholder="Ej: FC-0001-00234"
                  className="h-9 rounded-xl text-xs"
                />
              </label>
              <label className="grid gap-1.5 text-xs font-bold">
                <span>Observaciones / Notas (opcional)</span>
                <Input
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Detalle adicional..."
                  className="h-9 rounded-xl text-xs"
                />
              </label>
            </div>

            <DialogFooter className="pt-2 gap-2">
              <Button type="button" variant="outline" onClick={() => setModalOpen(false)} className="rounded-xl">
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={busy || !title.trim() || !(parsedFormAmount > 0)}
                className="rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold"
              >
                {busy ? "Guardando…" : editingExpense ? "Guardar cambios" : "Registrar gasto"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Confirmación de eliminación */}
      <AlertDialog open={Boolean(deletingExpense)} onOpenChange={(v) => !v && setDeletingExpense(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Eliminar este gasto?</AlertDialogTitle>
            <AlertDialogDescription>
              Vas a eliminar <strong>{deletingExpense?.title}</strong> por{" "}
              <strong>{deletingExpense ? formatMoney(deletingExpense.amount, deletingExpense.currency || "ARS") : ""}</strong>.
              Esta acción no se puede deshacer.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Eliminar gasto
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
