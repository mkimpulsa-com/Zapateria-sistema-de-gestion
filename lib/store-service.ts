import {
  collection, doc, getDoc, getDocs, setDoc, addDoc, updateDoc, writeBatch,
  runTransaction, deleteDoc, onSnapshot, query, orderBy, limit, type DocumentData,
} from "firebase/firestore";
import { getDownloadURL, ref, uploadBytes } from "firebase/storage";
import { getApp, getApps, initializeApp } from "firebase/app";
import { getAuth, createUserWithEmailAndPassword, signOut } from "firebase/auth";
import { auth, db, storage, firebaseConfig } from "@/lib/firebase";
import { compressImageFile } from "./image-compressor";
import {
  generateValidEan13,
  normalizeToValidEan13,
  cleanBarcodeScan,
  isBarcodeMatch,
} from "./barcode";

const now = () => new Date().toISOString();
const bool = (value: unknown, fallback=false) => value===undefined ? fallback : value===true||value===1||value==="1"||value==="true"||value==="on";
const text = (value: unknown, fallback="") => value===undefined ? fallback : String(value??"").trim();
const number = (value: unknown, fallback=0) => value===undefined ? fallback : Number(value)||0;

const defaultSettings = {
  business_name:"CR BAZAR", branch_name:"Sucursal principal", tax_id:"", email:"", whatsapp:"", logo_url:"",
  vat_condition:"responsable_inscripto", pos_number:"0001", default_vat_rate:0, prices_include_vat:true,
  iibb_number:"", activity_start_date:"",
  receipt_type:"X", receipt_prefix:"X", next_receipt_number:1, currency:"ARS", secondary_currency:"BRL",
  exchange_rate_brl:250, exchange_rate_ars:250, exchange_rate_usd:5.70, default_channel:"minorista",
  payment_methods:"Efectivo,Transferencia,Tarjeta,PIX,Mercado Pago,Cuenta corriente", max_discount_percent:20, rounding_mode:"none",
  wholesale_min_qty:0, allow_mixed_sale:true, wholesale_terms:"Precios mayoristas directos sin mínimo de compra.",
  low_stock_at:3, default_sizes:"35,36,37,38,39,40", allow_negative_stock:false, barcode_prefix:"",
  catalog_default_price:"wholesale", catalog_in_stock_only:true, catalog_show_barcode:true, catalog_contact:"",
  catalog_terms:"Precios sujetos a disponibilidad.", theme_default:"system", motion_level:"full", nav_density:"normal",
  scan_sound:true, camera_enabled:true, phone:"", address:"", updated_at:now(),
};

function requireFirebase(){if(!db)throw new Error("Firebase no está configurado.");return db;}
const withId=(snapshot:any)=>snapshot.docs.map((item:any)=>({id:item.id,...item.data()}));

export interface CashShift {
  id: string;
  shift_number: number;
  status: "open" | "closed";
  opened_at: string;
  opened_by_id?: string;
  opened_by_name: string;
  initial_cash: number;
  opening_notes?: string;

  closed_at?: string;
  closed_by_id?: string;
  closed_by_name?: string;

  cash_sales: number;
  other_sales: number;
  total_sales: number;
  sales_count: number;
  cash_incomes: number;
  cash_expenses: number;
  expected_cash: number;
  actual_cash?: number;
  difference?: number;
  withdrawn_cash?: number;
  retained_cash?: number;
  closing_notes?: string;
}

export function getStoreUid(explicitUid?: string): string {
  const uid = explicitUid || auth?.currentUser?.uid;
  if (!uid) throw new Error("Debes iniciar sesión para operar el sistema.");
  return uid;
}

export function userCol(name: string, uid?: string) {
  const database = requireFirebase();
  const userId = getStoreUid(uid);
  return collection(database, "users", userId, name);
}

export function userDoc(name: string, id: string, uid?: string) {
  const database = requireFirebase();
  const userId = getStoreUid(uid);
  return doc(database, "users", userId, name, id);
}

export function userSettingsDoc(uid?: string) {
  return userDoc("settings", "main", uid);
}

async function ensureSeed(uid?: string) {
  const database = requireFirebase();
  const userId = getStoreUid(uid);
  const settingsRef = userSettingsDoc(userId);
  const snap = await getDoc(settingsRef);
  if (snap.exists()) return;

  // Inicialización limpia para nuevo usuario en producción:
  // Cada usuario comienza con su propio espacio aislado y configuraciones básicas
  const currentUser = auth?.currentUser;
  const initialBusinessName = currentUser?.displayName
    ? `CR BAZAR - ${currentUser.displayName.split(" ")[0]}`
    : "CR BAZAR";

  await setDoc(settingsRef, {
    ...defaultSettings,
    business_name: initialBusinessName,
    email: currentUser?.email || "",
    created_at: now(),
    updated_at: now(),
  });
}

export async function seedDemoData(uid?: string) {
  const database = requireFirebase();
  const userId = getStoreUid(uid);
  const batch = writeBatch(database);
  const products = [
    {id:"urban-street",sku:"URB-101",barcode:"7791000001013",name:"Urban Street",brand:"Nómade",category:"Zapatillas",color:"Blanco",gender:"Unisex",cost:38000,retail_price:69900,wholesale_price:57900,min_stock:3,image_url:"https://images.unsplash.com/photo-1549298916-b41d501d3772?w=600&auto=format&fit=crop&q=80",variants:[["36",2],["37",5],["38",4],["39",2],["40",1],["41",0]]},
    {id:"runner-pro",sku:"RUN-204",barcode:"7791000002041",name:"Runner Pro",brand:"Velox",category:"Deportivo",color:"Negro",gender:"Hombre",cost:46500,retail_price:84900,wholesale_price:71900,min_stock:3,image_url:"https://images.unsplash.com/photo-1542291026-7eec264c27ff?w=600&auto=format&fit=crop&q=80",variants:[["39",3],["40",4],["41",6],["42",4],["43",2],["44",1]]},
    {id:"bota-siena",sku:"BTA-330",barcode:"7791000003307",name:"Bota Siena",brand:"Terrana",category:"Botas",color:"Suela",gender:"Mujer",cost:52000,retail_price:94900,wholesale_price:79900,min_stock:2,image_url:"https://images.unsplash.com/photo-1520639888713-7851133b1ed0?w=600&auto=format&fit=crop&q=80",variants:[["35",2],["36",3],["37",3],["38",1],["39",0],["40",1]]},
    {id:"mini-flex",sku:"KID-086",barcode:"7791000000863",name:"Mini Flex",brand:"Pasitos",category:"Infantil",color:"Azul",gender:"Niños",cost:25000,retail_price:46900,wholesale_price:38900,min_stock:3,image_url:"https://images.unsplash.com/photo-1514989940723-e8e51635b782?w=600&auto=format&fit=crop&q=80",variants:[["28",4],["29",3],["30",2],["31",1],["32",3],["33",2]]},
  ];
  for (const product of products) {
    const { id, variants, ...rest } = product;
    batch.set(userDoc("products", id, userId), {
      ...rest,
      active: true,
      created_at: now(),
      variants: variants.map(([size, stock]) => ({ id: `${id}-${size}`, size, stock })),
    });
  }
  batch.set(userDoc("customers", "maria-gonzalez", userId), { name: "Boutique Elegance (María González)", type: "mayorista", phone: "3757 555-018", email: "", balance: 0, credit_limit: 200000, created_at: now() });
  batch.set(userDoc("customers", "calzados-norte", userId), { name: "Calzados Norte (Distribuidora)", type: "mayorista", phone: "3757 555-221", email: "", balance: 125000, credit_limit: 500000, created_at: now() });
  batch.set(userDoc("suppliers", "distribuidora-andina", userId), { name: "Distribuidora Andina", contact: "Lucas", phone: "11 5555-1300", balance: 280000, created_at: now() });
  batch.set(userDoc("suppliers", "fabrica-sur", userId), { name: "Fábrica Sur", contact: "Carla", phone: "341 555-9090", balance: 0, created_at: now() });
  batch.set(userDoc("cashMovements", "saldo-apertura", userId), { type: "ingreso", category: "Aporte inicial", amount: 350000, description: "Saldo de apertura", reference: "", created_at: now() });
  await batch.commit();
}

export async function createCashierAccount({
  email,
  password,
  name,
  ownerUid,
  storeName,
}: {
  email: string;
  password: string;
  name: string;
  ownerUid: string;
  storeName: string;
}) {
  const secondaryAppName = "SecondaryStaffAuthApp";
  const existingApp = getApps().find((app) => app.name === secondaryAppName);
  const secondaryApp = existingApp || initializeApp(firebaseConfig, secondaryAppName);
  const secondaryAuth = getAuth(secondaryApp);

  try {
    const cred = await createUserWithEmailAndPassword(secondaryAuth, email.trim(), password);
    const cashierUid = cred.user.uid;
    await signOut(secondaryAuth);

    const staffData = {
      uid: cashierUid,
      email: email.trim().toLowerCase(),
      name: name.trim(),
      role: "cajera",
      storeId: ownerUid,
      storeName: storeName || "CR BAZAR",
      active: true,
      created_at: now(),
      created_by: ownerUid,
    };

    const database = requireFirebase();
    const batch = writeBatch(database);
    batch.set(doc(database, "staff_users", cashierUid), staffData);
    batch.set(userDoc("staff", cashierUid, ownerUid), staffData);
    await batch.commit();

    return staffData;
  } catch (error: any) {
    try {
      await signOut(secondaryAuth);
    } catch {}
    const code = String(error?.code || "");
    if (code.includes("email-already-in-use")) {
      throw new Error("Ese correo electrónico ya está registrado en Firebase.");
    } else if (code.includes("weak-password")) {
      throw new Error("La contraseña debe tener al menos 6 caracteres.");
    } else if (code.includes("invalid-email")) {
      throw new Error("El formato del correo electrónico no es válido.");
    }
    throw error;
  }
}

export async function toggleCashierStatus({
  cashierUid,
  ownerUid,
  active,
}: {
  cashierUid: string;
  ownerUid: string;
  active: boolean;
}) {
  const database = requireFirebase();
  const batch = writeBatch(database);
  batch.update(doc(database, "staff_users", cashierUid), { active, updated_at: now() });
  batch.update(userDoc("staff", cashierUid, ownerUid), { active, updated_at: now() });
  await batch.commit();
}

export async function deleteCashierAccount({
  cashierUid,
  ownerUid,
}: {
  cashierUid: string;
  ownerUid: string;
}) {
  const database = requireFirebase();
  const batch = writeBatch(database);
  batch.delete(doc(database, "staff_users", cashierUid));
  batch.delete(userDoc("staff", cashierUid, ownerUid));
  await batch.commit();
}

function isCashMovementPhysical(m: any): boolean {
  if (m.is_cash === false) return false;
  if (m.is_cash === true) return true;
  const pm = String(m.payment_method || m.description || "").toLowerCase();
  if (
    pm.includes("transferencia") ||
    pm.includes("mercado pago") ||
    pm.includes("tarjeta") ||
    pm.includes("pix") ||
    pm.includes("cheque") ||
    pm.includes("qr")
  ) {
    return false;
  }
  return true;
}

function isDebtPaymentMovement(m: any): boolean {
  if (m.is_debt_payment === true) return true;
  const cat = String(m.category || "").toLowerCase();
  return cat === "cobro de deuda" || cat === "cobro cliente" || cat.includes("cta. cte");
}

function accumulateShiftCashMovements(shiftMoves: any[], defaultRateArs = 250) {
  let cashIncomes = 0;
  let cashIncomesArs = 0;
  let cashIncomesBrl = 0;
  let cashExpenses = 0;
  let cashExpensesArs = 0;
  let cashExpensesBrl = 0;
  let otherIncomes = 0;
  let debtPaymentsCash = 0;
  let debtPaymentsCashArs = 0;
  let debtPaymentsCashBrl = 0;
  let debtPaymentsOther = 0;
  const debtPaymentsList: any[] = [];

  for (const m of shiftMoves) {
    const isCash = isCashMovementPhysical(m);
    const isDebt = isDebtPaymentMovement(m);
    const cur = String(m.currency || "ARS").toUpperCase();
    const rawAmt = Number(m.amount || 0);
    const rawCurAmt = Number(m.amount_currency !== undefined ? m.amount_currency : (cur === "BRL" && m.amount_brl !== undefined ? m.amount_brl : rawAmt));
    const amtArs = cur === "BRL" && m.amount_currency !== undefined
      ? rawAmt
      : (cur === "BRL" && rawAmt === rawCurAmt ? Math.round(rawCurAmt * defaultRateArs) : rawAmt);

    if (m.type === "ingreso") {
      if (isCash) {
        cashIncomes += amtArs;
        if (cur === "BRL") cashIncomesBrl += rawCurAmt;
        else cashIncomesArs += amtArs;
      } else {
        otherIncomes += amtArs;
      }

      if (isDebt) {
        if (isCash) {
          debtPaymentsCash += amtArs;
          if (cur === "BRL") debtPaymentsCashBrl += rawCurAmt;
          else debtPaymentsCashArs += amtArs;
        } else {
          debtPaymentsOther += amtArs;
        }
        debtPaymentsList.push({
          id: m.id || "",
          customer_name: m.customer_name || "",
          description: m.description || "Cobro de deuda",
          debt_payment_kind: m.debt_payment_kind || "Cobro de deuda",
          payment_method: m.payment_method || (isCash ? "Efectivo" : "Transferencia"),
          currency: cur === "BRL" ? "BRL" : "ARS",
          amount: amtArs,
          amount_currency: rawCurAmt,
          is_cash: isCash,
          bank_account_name: m.bank_account_name || "",
          created_at: m.created_at || "",
        });
      }
    } else if (m.type === "egreso") {
      if (isCash) {
        cashExpenses += amtArs;
        if (cur === "BRL") cashExpensesBrl += rawCurAmt;
        else cashExpensesArs += amtArs;
      }
    }
  }

  return {
    cashIncomes,
    cashIncomesArs,
    cashIncomesBrl: Math.round(cashIncomesBrl * 100) / 100,
    cashExpenses,
    cashExpensesArs,
    cashExpensesBrl: Math.round(cashExpensesBrl * 100) / 100,
    otherIncomes,
    debtPaymentsCash,
    debtPaymentsCashArs,
    debtPaymentsCashBrl: Math.round(debtPaymentsCashBrl * 100) / 100,
    debtPaymentsOther,
    debtPaymentsTotal: debtPaymentsCash + debtPaymentsOther,
    debtPaymentsCount: debtPaymentsList.length,
    debtPaymentsList,
  };
}

function accumulateShiftSaleTotals(shiftSales: any[], defaultRateArs = 250) {
  let cashSales = 0;
  let otherSales = 0;
  let cashSalesArs = 0;
  let cashSalesBrl = 0;
  let cashSalesUsd = 0;

  shiftSales.forEach((s: any) => {
    if (s.status === "cancelled") return;
    if (s.is_split_brl_pix_payment || (s.is_split_payment && (Number(s.split_cash_brl || 0) > 0 || Number(s.split_pix_brl || 0) > 0))) {
      const cBrl = Number(s.split_cash_brl || 0);
      const pBrl = Number(s.split_pix_brl || 0);
      const sRate = Math.max(0.0001, Number(s.exchange_rate_ars || s.exchange_rate || defaultRateArs));
      if (cBrl > 0) {
        cashSales += Math.round(cBrl * sRate);
        cashSalesBrl = Math.round((cashSalesBrl + cBrl) * 100) / 100;
      }
      if (pBrl > 0) {
        otherSales += Math.round(pBrl * sRate);
      }
      return;
    }
    if (s.is_split_ars_payment || (s.is_split_payment && (Number(s.split_cash_ars || 0) > 0 || Number(s.split_transfer_ars || 0) > 0))) {
      const cArs = Number(s.split_cash_ars || 0);
      const tArs = Number(s.split_transfer_ars || 0);
      cashSales += cArs;
      cashSalesArs += cArs;
      otherSales += tArs;
      return;
    }
    if (s.is_split_payment) {
      const sArs = Number(s.split_ars || 0);
      const sBrl = Number(s.split_brl || 0);
      const sRate = Math.max(0.0001, Number(s.exchange_rate_ars || s.exchange_rate || defaultRateArs));
      const arsIsCash = String(s.split_ars_method || s.payment_method || "Efectivo").toLowerCase().includes("efectivo");
      const brlIsCash = String(s.split_brl_method || s.payment_method || "Efectivo").toLowerCase().includes("efectivo");

      if (sArs > 0) {
        if (arsIsCash) {
          cashSales += sArs;
          cashSalesArs += sArs;
        } else {
          otherSales += sArs;
        }
      }
      if (sBrl > 0) {
        const brlEquivArs = Math.round(sBrl * sRate);
        if (brlIsCash) {
          cashSales += brlEquivArs;
          cashSalesBrl = Math.round((cashSalesBrl + sBrl) * 100) / 100;
        } else {
          otherSales += brlEquivArs;
        }
      }
      return;
    }

    const amount = Number(s.paid_amount_ars !== undefined ? s.paid_amount_ars : (s.paid_amount || s.total || 0));
    const method = String(s.payment_method || "").toLowerCase();
    const saleCur = String(s.currency || "ARS").toUpperCase();

    if (method.includes("efectivo")) {
      cashSales += amount;
      if (saleCur === "BRL") {
        cashSalesBrl = Math.round((cashSalesBrl + Number(s.paid_amount_brl !== undefined ? s.paid_amount_brl : (s.paid_amount || 0))) * 100) / 100;
      } else if (saleCur === "USD") {
        cashSalesUsd = Math.round((cashSalesUsd + Number(s.paid_amount_usd !== undefined ? s.paid_amount_usd : (s.paid_amount || 0))) * 100) / 100;
      } else {
        cashSalesArs += Number(s.paid_amount_ars !== undefined ? s.paid_amount_ars : amount);
      }
    } else {
      otherSales += amount;
    }
  });

  return { cashSales, otherSales, cashSalesArs, cashSalesBrl, cashSalesUsd };
}

export async function loadStore(uid?: string) {
  const userId = getStoreUid(uid);
  await ensureSeed(userId);
  const [settingsSnap, productsSnap, customersSnap, suppliersSnap, salesSnap, movementsSnap, stockSnap, customerMovesSnap, supplierMovesSnap, bankAccountsSnap, bankMovesSnap, categoriesSnap, staffSnap, cashShiftsSnap, pettyCashSnap, expensesSnap] = await Promise.all([
    getDoc(userSettingsDoc(userId)),
    getDocs(userCol("products", userId)),
    getDocs(userCol("customers", userId)),
    getDocs(userCol("suppliers", userId)),
    getDocs(query(userCol("sales", userId), orderBy("created_at", "desc"), limit(300))),
    getDocs(query(userCol("cashMovements", userId), orderBy("created_at", "desc"), limit(300))),
    getDocs(query(userCol("stockMovements", userId), orderBy("created_at", "desc"), limit(40))),
    getDocs(query(userCol("customerMovements", userId), orderBy("created_at", "desc"), limit(100))),
    getDocs(query(userCol("supplierMovements", userId), orderBy("created_at", "desc"), limit(100))),
    getDocs(userCol("bankAccounts", userId)),
    getDocs(query(userCol("bankMovements", userId), orderBy("created_at", "desc"), limit(100))),
    getDocs(userCol("categories", userId)),
    getDocs(userCol("staff", userId)),
    getDocs(query(userCol("cashShifts", userId), orderBy("opened_at", "desc"), limit(50))),
    getDocs(query(userCol("pettyCashMovements", userId), orderBy("created_at", "desc"), limit(300))),
    getDocs(query(userCol("expenses", userId), orderBy("created_at", "desc"), limit(500))),
  ]);
  const rawSettings = settingsSnap.data() || {};
  const settings = { ...defaultSettings, ...rawSettings };
  if (!String(settings.payment_methods || "").toUpperCase().includes("PIX")) {
    settings.payment_methods = settings.payment_methods
      ? `${settings.payment_methods},PIX`
      : "Efectivo,Transferencia,Tarjeta,PIX,Mercado Pago,Cuenta corriente";
    updateDoc(userSettingsDoc(userId), { payment_methods: settings.payment_methods }).catch(() => {});
  }
  if (settings.currency === "USD") {
    settings.currency = "ARS";
    updateDoc(userSettingsDoc(userId), { currency: "ARS" }).catch(() => {});
  }
  if (!rawSettings.default_channel || rawSettings.default_channel === "mayorista") {
    settings.default_channel = "minorista";
    if (rawSettings.default_channel === "mayorista") {
      updateDoc(userSettingsDoc(userId), { default_channel: "minorista" }).catch(() => {});
    }
  }
  settings.wholesale_min_qty = Number(rawSettings.wholesale_min_qty) || 0;
  const products = withId(productsSnap)
    .filter((item: any) => item.active !== false)
    .map((item: any) => {
      const rawRetail = Number(item.retail_price) || 0;
      const rawWholesale = Number(item.wholesale_price) || 0;
      return {
        ...item,
        retail_price: rawRetail > 0 ? rawRetail : rawWholesale,
        wholesale_price: rawWholesale > 0 ? rawWholesale : rawRetail,
        variants: Array.isArray(item.variants) ? item.variants : [],
        total_stock: (item.variants || []).reduce(
          (sum: number, variant: any) => sum + Number(variant.stock || 0),
          0
        ),
      };
    })
    .sort((a: any, b: any) =>
      String(b.created_at).localeCompare(String(a.created_at))
    );
  const customers = withId(customersSnap).sort((a:any,b:any)=>String(a.name).localeCompare(String(b.name)));
  const suppliers = withId(suppliersSnap).sort((a:any,b:any)=>String(a.name).localeCompare(String(b.name)));
  const sales = withId(salesSnap)
    .map((s: any) => {
      const saleCurrency = String(s.currency || settings.currency || "ARS").toUpperCase();
      let realTotal = Number(s.total || 0);
      let realPaid = Number(s.paid_amount !== undefined ? s.paid_amount : realTotal);
      let realPending = Number(s.pending_amount !== undefined ? s.pending_amount : (s.debt_amount || 0));

      if (saleCurrency === "ARS" && s.total_ars !== undefined) {
        realTotal = Number(s.total_ars);
        if (s.paid_amount_ars !== undefined) realPaid = Number(s.paid_amount_ars);
        if (s.pending_amount_ars !== undefined) realPending = Number(s.pending_amount_ars);
      } else if (saleCurrency === "USD" && s.total_usd !== undefined) {
        realTotal = Number(s.total_usd);
        if (s.paid_amount_usd !== undefined) realPaid = Number(s.paid_amount_usd);
        if (s.pending_amount_usd !== undefined) realPending = Number(s.pending_amount_usd);
      } else if (saleCurrency === "BRL" && s.total_brl !== undefined) {
        realTotal = Number(s.total_brl);
        if (s.paid_amount_brl !== undefined) realPaid = Number(s.paid_amount_brl);
        if (s.pending_amount_brl !== undefined) realPending = Number(s.pending_amount_brl);
      }

      // Si los ítems suman un monto muy superior (caso histórico donde se guardó total_brl)
      const itemsSum = Array.isArray(s.items)
        ? s.items.reduce((sum: number, it: any) => sum + Number(it.total || (Number(it.quantity || 1) * Number(it.unit_price || 0))), 0)
        : 0;
      if (saleCurrency === "ARS" && itemsSum > 0 && realTotal > 0 && itemsSum >= realTotal * 5) {
        realTotal = itemsSum;
        realPaid = itemsSum;
        realPending = 0;
      }

      return {
        ...s,
        total: realTotal,
        paid_amount: realPaid,
        pending_amount: realPending,
        debt_amount: realPending,
      };
    })
    .sort((a: any, b: any) => String(b.created_at).localeCompare(String(a.created_at)))
    .slice(0, 50);
  const movements = withId(movementsSnap).sort((a:any,b:any)=>String(b.created_at).localeCompare(String(a.created_at))).slice(0,50);
  const stockMoves = withId(stockSnap).sort((a:any,b:any)=>String(b.created_at).localeCompare(String(a.created_at))).slice(0,30);
  const customerMoves = withId(customerMovesSnap).sort((a:any,b:any)=>String(b.created_at).localeCompare(String(a.created_at))).slice(0,100);
  const supplierMoves = withId(supplierMovesSnap).sort((a:any,b:any)=>String(b.created_at).localeCompare(String(a.created_at))).slice(0,100);
  const bankAccounts = withId(bankAccountsSnap).sort((a:any,b:any)=>String(a.name).localeCompare(String(b.name)));
  const bankMoves = withId(bankMovesSnap).sort((a:any,b:any)=>String(b.created_at).localeCompare(String(a.created_at))).slice(0,100);
  const staff = withId(staffSnap).sort((a:any,b:any)=>String(a.name||"").localeCompare(String(b.name||"")));
  const cashShifts = withId(cashShiftsSnap).sort((a:any,b:any)=>String(b.opened_at||"").localeCompare(String(a.opened_at||"")));
  const pettyCashMovements = withId(pettyCashSnap);
  const pettyCashBalanceArs = pettyCashMovements
    .filter((m: any) => (m.currency || "ARS") === "ARS")
    .reduce((sum: number, m: any) => sum + (m.type === "ingreso" ? Number(m.amount || 0) : -Number(m.amount || 0)), 0);
  const pettyCashBalanceBrl = pettyCashMovements
    .filter((m: any) => m.currency === "BRL")
    .reduce((sum: number, m: any) => sum + (m.type === "ingreso" ? Number(m.amount || 0) : -Number(m.amount || 0)), 0);

  // Turno de caja activo (si existe)
  const activeShift = cashShifts.find((s: any) => s.status === "open") || null;
  if (activeShift) {
    const shiftOpenedAt = activeShift.opened_at;
    const shiftSales = sales.filter((s: any) => 
      (s.shift_id && String(s.shift_id) === String(activeShift.id)) || 
      String(s.created_at) >= shiftOpenedAt
    );
    
    // Ventas en efectivo vs otros medios (en moneda de la venta, mixtas y consolidado en ARS)
    const {
      cashSales,
      otherSales,
      cashSalesArs,
      cashSalesBrl,
      cashSalesUsd,
    } = accumulateShiftSaleTotals(shiftSales, Number(activeShift.exchange_rate_ars || settings.exchange_rate_ars || 250));

    // Movimientos manuales y cobros de deuda durante el turno (excluyendo ventas, apertura y retiros de cierre)
    const shiftCashMoves = movements.filter((m: any) =>
      ((m.shift_id && String(m.shift_id) === String(activeShift.id)) || String(m.created_at) >= shiftOpenedAt) &&
      m.category !== "Venta" &&
      m.category !== "Venta Online" &&
      m.category !== "Apertura de Caja" &&
      !String(m.reference || "").startsWith("APERTURA") &&
      !String(m.reference || "").startsWith("CIERRE")
    );
    const shiftRateArs = Number(activeShift.exchange_rate_ars || settings.exchange_rate_ars || 250);
    const moveTotals = accumulateShiftCashMovements(shiftCashMoves, shiftRateArs);
    const {
      cashIncomes,
      cashIncomesArs,
      cashIncomesBrl,
      cashExpenses,
      cashExpensesArs,
      cashExpensesBrl,
      otherIncomes,
      debtPaymentsCash,
      debtPaymentsCashArs,
      debtPaymentsCashBrl,
      debtPaymentsOther,
      debtPaymentsTotal,
      debtPaymentsCount,
      debtPaymentsList,
    } = moveTotals;

    const initialCash = Number(activeShift.initial_cash || 0);
    const initialCashArs = Number(activeShift.initial_cash_ars !== undefined ? activeShift.initial_cash_ars : initialCash);
    const initialCashBrl = Number(activeShift.initial_cash_brl || 0);
    const initialCashUsd = Number(activeShift.initial_cash_usd || 0);

    const expectedCash = initialCash + cashSales + cashIncomes - cashExpenses;
    const expectedCashArs = initialCashArs + cashSalesArs + cashIncomesArs - cashExpensesArs;
    const expectedCashBrl = Math.round((initialCashBrl + cashSalesBrl + cashIncomesBrl - cashExpensesBrl) * 100) / 100;
    const expectedCashUsd = initialCashUsd + cashSalesUsd;

    // Movimientos de Caja Chica durante el turno actual
    const shiftPettyMoves = pettyCashMovements.filter((m: any) => String(m.created_at || "") >= shiftOpenedAt);
    const pettyIncomesArs = shiftPettyMoves.filter((m: any) => (m.currency || "ARS") === "ARS" && m.type === "ingreso").reduce((sum: number, m: any) => sum + Number(m.amount || 0), 0);
    const pettyExpensesArs = shiftPettyMoves.filter((m: any) => (m.currency || "ARS") === "ARS" && m.type !== "ingreso").reduce((sum: number, m: any) => sum + Number(m.amount || 0), 0);
    const pettyIncomesBrl = shiftPettyMoves.filter((m: any) => m.currency === "BRL" && m.type === "ingreso").reduce((sum: number, m: any) => sum + Number(m.amount || 0), 0);
    const pettyExpensesBrl = shiftPettyMoves.filter((m: any) => m.currency === "BRL" && m.type !== "ingreso").reduce((sum: number, m: any) => sum + Number(m.amount || 0), 0);

    activeShift.cash_sales = cashSales;
    activeShift.other_sales = otherSales;
    activeShift.total_sales = cashSales + otherSales;
    activeShift.sales_count = shiftSales.length;
    activeShift.cash_incomes = cashIncomes;
    activeShift.cash_incomes_ars = cashIncomesArs;
    activeShift.cash_incomes_brl = cashIncomesBrl;
    activeShift.other_incomes = otherIncomes;
    activeShift.cash_expenses = cashExpenses;
    activeShift.cash_expenses_ars = cashExpensesArs;
    activeShift.cash_expenses_brl = cashExpensesBrl;
    activeShift.debt_payments_cash = debtPaymentsCash;
    activeShift.debt_payments_cash_ars = debtPaymentsCashArs;
    activeShift.debt_payments_cash_brl = debtPaymentsCashBrl;
    activeShift.debt_payments_other = debtPaymentsOther;
    activeShift.debt_payments_total = debtPaymentsTotal;
    activeShift.debt_payments_count = debtPaymentsCount;
    activeShift.debt_payments_list = debtPaymentsList;
    activeShift.expected_cash = expectedCash;

    activeShift.cash_sales_ars = cashSalesArs;
    activeShift.cash_sales_brl = cashSalesBrl;
    activeShift.cash_sales_usd = cashSalesUsd;
    activeShift.initial_cash_ars = initialCashArs;
    activeShift.initial_cash_brl = initialCashBrl;
    activeShift.initial_cash_usd = initialCashUsd;
    activeShift.expected_cash_ars = expectedCashArs;
    activeShift.expected_cash_brl = expectedCashBrl;
    activeShift.expected_cash_usd = expectedCashUsd;

    activeShift.petty_cash_incomes_ars = pettyIncomesArs;
    activeShift.petty_cash_expenses_ars = pettyExpensesArs;
    activeShift.petty_cash_incomes_brl = pettyIncomesBrl;
    activeShift.petty_cash_expenses_brl = pettyExpensesBrl;
    activeShift.petty_cash_balance_ars = pettyCashBalanceArs;
    activeShift.petty_cash_balance_brl = pettyCashBalanceBrl;
    activeShift.petty_cash_count = shiftPettyMoves.length;
  }

  let categories = withId(categoriesSnap);
  if (categories.length === 0) {
    const baseNames = ["Zapatillas", "Zapatos", "Botas", "Sandalias", "Pantuflas", "Deportivo", "Urbano", "Infantil"];
    const productCategories = products.map((p: any) => text(p.category)).filter(Boolean);
    const uniqueNames = Array.from(new Set([...baseNames, ...productCategories]));
    const batch = writeBatch(requireFirebase());
    const seededCategories: any[] = [];
    for (const catName of uniqueNames) {
      const docRef = doc(userCol("categories", userId));
      const catData = { name: catName, description: "", created_at: now() };
      batch.set(docRef, catData);
      seededCategories.push({ id: docRef.id, ...catData });
    }
    await batch.commit();
    categories = seededCategories;
  }
  categories.sort((a: any, b: any) => String(a.name).localeCompare(String(b.name)));

  const expenses = withId(expensesSnap).sort((a: any, b: any) =>
    String(b.date || b.created_at || "").localeCompare(String(a.date || a.created_at || ""))
  );

  const today = new Date().toISOString().slice(0,10);
  const todaySales = sales.filter((sale:any)=>String(sale.created_at).slice(0,10)===today);

  return {settings,products,customers,suppliers,sales,movements,stockMoves,customerMoves,supplierMoves,bankAccounts,bankMoves,categories,staff,cashShifts,activeShift,pettyCashMovements,expenses,stats:{
    revenueToday:todaySales.reduce((sum:number,sale:any)=>sum+Number(sale.total !== undefined ? sale.total : (sale.total_ars || sale.total_brl || 0)),0),
    salesToday:todaySales.length,
    stockValue:products.reduce((sum:number,product:any)=>sum+Number(product.cost||0)*Number(product.total_stock||0),0),
    cashBalance:movements
      .filter((movement:any)=>movement.is_cash !== false && (!movement.payment_method || String(movement.payment_method).toLowerCase().includes("efectivo")))
      .reduce((sum:number,movement:any)=>sum+(movement.type==="ingreso"?Number(movement.amount||0):-Number(movement.amount||0)),0),
    bankBalance:bankAccounts.filter((acc:any)=>acc.currency==="ARS").reduce((sum:number,acc:any)=>sum+Number(acc.balance||0),0),
    bankBalanceArs:bankAccounts.filter((acc:any)=>acc.currency==="ARS").reduce((sum:number,acc:any)=>sum+Number(acc.balance||0),0),
    bankBalanceBrl:bankAccounts.filter((acc:any)=>acc.currency==="BRL" || !acc.currency).reduce((sum:number,acc:any)=>sum+Number(acc.balance||0),0),
    bankBalanceUsd:bankAccounts.filter((acc:any)=>acc.currency==="USD").reduce((sum:number,acc:any)=>sum+Number(acc.balance||0),0),
    pettyCashBalanceArs,
    pettyCashBalanceBrl,
    lowStock:products.filter((product:any)=>Number(product.total_stock)<=Number(settings.low_stock_at||3)).length, productCount:products.length,
  }};
}

async function deleteCollection(name: string, uid?: string) {
  const database = requireFirebase();
  const userId = getStoreUid(uid);
  const snapshots = await getDocs(userCol(name, userId));
  for (let start = 0; start < snapshots.docs.length; start += 400) {
    const batch = writeBatch(database);
    snapshots.docs.slice(start, start + 400).forEach((item: any) => batch.delete(item.ref));
    await batch.commit();
  }
}

async function resetOperationalData(uid?: string) {
  const userId = getStoreUid(uid);
  for (const name of ["stockMovements","cashMovements","customerMovements","supplierMovements","bankAccounts","bankMovements","sales","products","customers","suppliers","cashShifts","pettyCashMovements","expenses"]) {
    await deleteCollection(name, userId);
  }
  await updateDoc(userSettingsDoc(userId), { next_receipt_number: 1, updated_at: now() });
}

export async function createStoreBackup(uid?: string) {
  const userId = getStoreUid(uid);
  await ensureSeed(userId);
  const names = ["products","customers","suppliers","sales","cashMovements","stockMovements","customerMovements","supplierMovements","bankAccounts","bankMovements","categories","cashShifts","pettyCashMovements","expenses"];
  const data: any = { settings: (await getDoc(userSettingsDoc(userId))).data() };
  for (const name of names) {
    data[name] = withId(await getDocs(userCol(name, userId)));
  }
  return { format: "zapateria-firebase-backup", version: 1, exportedAt: now(), data };
}

async function restoreBackup(backup: any, uid?: string) {
  const database = requireFirebase();
  const userId = getStoreUid(uid);
  if (backup?.format === "zapateria-backup") backup = convertLegacyBackup(backup);
  if (backup?.format !== "zapateria-firebase-backup" || !backup?.data?.settings) throw new Error("La copia no corresponde a una versión compatible del sistema.");
  const names = ["products","customers","suppliers","sales","cashMovements","stockMovements","customerMovements","supplierMovements","bankAccounts","bankMovements","categories","cashShifts","pettyCashMovements","expenses"];
  const total = names.reduce((sum, name) => sum + (Array.isArray(backup.data[name]) ? backup.data[name].length : 0), 0);
  if (total > 5000) throw new Error("La copia supera el límite seguro de 5.000 registros.");
  await resetOperationalData(userId);
  await setDoc(userSettingsDoc(userId), { ...defaultSettings, ...backup.data.settings, updated_at: now() });
  for (const name of names) {
    const rows = Array.isArray(backup.data[name]) ? backup.data[name] : [];
    for (let start = 0; start < rows.length; start += 400) {
      const batch = writeBatch(database);
      for (const row of rows.slice(start, start + 400)) {
        const { id, ...values } = row;
        batch.set(userDoc(name, String(id), userId), values);
      }
      await batch.commit();
    }
  }
}

function convertLegacyBackup(legacy: any) {
  const source = legacy.data || {};
  const settings = Array.isArray(source.settings) ? source.settings[0] : source.settings;
  const variants = Array.isArray(source.product_variants) ? source.product_variants : [];
  const customers = Array.isArray(source.customers) ? source.customers : [];
  const customerNames = new Map(customers.map((customer: any) => [String(customer.id), customer.name]));
  const saleItems = Array.isArray(source.sale_items) ? source.sale_items : [];
  const products = (source.products || []).map((product: any) => ({
    ...product,
    id: String(product.id),
    active: Boolean(product.active),
    variants: variants.filter((variant: any) => String(variant.product_id) === String(product.id)).map((variant: any) => ({
      id: String(variant.id),
      size: String(variant.size),
      stock: Number(variant.stock) || 0,
    })),
  }));
  const sales = (source.sales || []).map((sale: any) => ({
    ...sale,
    id: String(sale.id),
    customer_id: sale.customer_id ? String(sale.customer_id) : null,
    customer_name: sale.customer_id ? customerNames.get(String(sale.customer_id)) || "Consumidor final" : "Consumidor final",
    items: saleItems.filter((item: any) => String(item.sale_id) === String(sale.id)).map((item: any) => ({
      ...item,
      id: String(item.id),
      product_id: String(item.product_id),
      variant_id: String(item.variant_id),
    })),
  }));
  const mapIds = (rows: any[] = []) => rows.map((row: any) => ({ ...row, id: String(row.id) }));
  return {
    format: "zapateria-firebase-backup",
    version: 1,
    exportedAt: now(),
    data: {
      settings: { ...defaultSettings, ...settings },
      products,
      customers: mapIds(customers),
      suppliers: mapIds(source.suppliers),
      sales,
      cashMovements: mapIds(source.cash_movements),
      stockMovements: mapIds(source.stock_movements),
    },
  };
}

export async function uploadBusinessLogo(file: File, uid?: string) {
  const userId = getStoreUid(uid);
  if (!storage) throw new Error("Iniciá sesión para subir el logo.");
  if (!file.type.startsWith("image/")) throw new Error("Seleccioná una imagen válida.");
  
  // Comprimir automáticamente el logo a WebP optimizado
  const { file: compressedLogo } = await compressImageFile(file, {
    maxWidth: 800,
    maxHeight: 800,
    quality: 0.85,
    outputFormat: "image/webp",
  });

  const target = ref(storage, `branding/${userId}/logo-${Date.now()}.webp`);
  await uploadBytes(target, compressedLogo, { contentType: "image/webp" });
  return getDownloadURL(target);
}

// Función robusta para restituir el stock al anular una venta
async function restoreSaleItemsStock(items: any[], receiptNo: string, userId: string) {
  const updatedProductsVariants: Array<{ id: string; variants: any[]; total_stock: number }> = [];
  if (!Array.isArray(items) || items.length === 0) return updatedProductsVariants;

  let allProductsCache: any[] | null = null;

  for (const it of items) {
    const prodId = String(it.product_id || it.productId || it.id || "").trim();
    const varId = it.variant_id !== undefined ? String(it.variant_id).trim() : (it.variantId !== undefined ? String(it.variantId).trim() : "");
    const size = String(it.size || "").trim();
    const qty = Math.max(1, Number(it.quantity || it.qty || 1));

    let targetDocId = prodId;
    let targetDocRef = prodId ? userDoc("products", prodId, userId) : null;
    let pSnap = targetDocRef ? await getDoc(targetDocRef) : null;

    if (!pSnap || !pSnap.exists()) {
      if (!allProductsCache) {
        const snap = await getDocs(userCol("products", userId));
        allProductsCache = withId(snap);
      }
      const found = ((allProductsCache || []) as any[]).find((p: any) =>
        (prodId && String(p.id) === prodId) ||
        (it.barcode && p.barcode && isBarcodeMatch(p.barcode, it.barcode)) ||
        (it.sku && p.sku && String(p.sku).trim().toLowerCase() === String(it.sku).trim().toLowerCase()) ||
        (it.name && p.name && String(p.name).trim().toLowerCase() === String(it.name).trim().toLowerCase())
      );
      if (found) {
        targetDocId = found.id;
        targetDocRef = userDoc("products", found.id, userId);
        pSnap = await getDoc(targetDocRef);
      }
    }

    if (pSnap && pSnap.exists() && targetDocRef) {
      const pData = pSnap.data() as any;
      let matched = false;
      let matchedVariantId = "";
      let matchedVariantSize = "";

      const updatedVariants = (pData.variants || []).map((v: any) => {
        const vIdStr = String(v.id || "").trim();
        const vSizeStr = String(v.size || "").trim();
        const matchId = Boolean(varId && vIdStr === varId);
        const matchSize = Boolean(size && vSizeStr.toLowerCase() === size.toLowerCase());

        if (!matched && (matchId || matchSize)) {
          matched = true;
          matchedVariantId = vIdStr;
          matchedVariantSize = vSizeStr;
          return { ...v, stock: Number(v.stock || 0) + qty };
        }
        return v;
      });

      if (!matched && updatedVariants.length === 1) {
        matched = true;
        matchedVariantId = String(updatedVariants[0].id || "");
        matchedVariantSize = String(updatedVariants[0].size || "");
        updatedVariants[0].stock = Number(updatedVariants[0].stock || 0) + qty;
      }

      if (!matched) {
        const newVarId = varId || `${targetDocId}-${size || "U"}`;
        const newVar = { id: newVarId, size: size || "Único", stock: qty };
        updatedVariants.push(newVar);
        matchedVariantId = newVarId;
        matchedVariantSize = size || "Único";
      }

      const total_stock = updatedVariants.reduce((sum: number, v: any) => sum + Number(v.stock || 0), 0);

      await updateDoc(targetDocRef, {
        variants: updatedVariants,
        total_stock,
        updated_at: now(),
      });

      try {
        await addDoc(userCol("stockMovements", userId), {
          product_id: targetDocId,
          variant_id: matchedVariantId,
          product_name: it.name || pData.name,
          size: matchedVariantSize || size || "Único",
          type: "anulacion_venta",
          quantity: qty,
          note: `Restitución por anulación de comprobante ${receiptNo || "de venta"}`,
          created_at: now(),
        });
      } catch (smErr) {
        console.warn("No se pudo registrar stockMovement de anulación:", smErr);
      }

      updatedProductsVariants.push({
        id: targetDocId,
        variants: updatedVariants,
        total_stock,
      });
    }
  }

  return updatedProductsVariants;
}

export async function runStoreAction(body: any, uid?: string) {
  const database = requireFirebase();
  const userId = getStoreUid(uid);
  await ensureSeed(userId);
  const action = String(body.action || "");

  if (action === "create_product") {
    const name = text(body.name);
    if (!name) throw new Error("El nombre del modelo es obligatorio.");
    const skuRaw = text(body.sku);
    const rawBarcode = cleanBarcodeScan(body.barcode);
    const existing = withId(await getDocs(userCol("products", userId)));

    // Si se especifica SKU, verificar que no esté duplicado
    if (skuRaw && existing.some((item: any) => String(item.sku).toLowerCase() === skuRaw.toLowerCase())) {
      throw new Error("El SKU ingresado ya está en uso en otro modelo.");
    }

    // Respetar fielmente el código de barras ingresado o autogenerar código EAN-13 oficial GS1
    let barcode = "";
    if (rawBarcode) {
      barcode = rawBarcode;
    } else {
      const settingsSnap = await getDoc(userDoc("settings", "main", userId));
      const settingsData = settingsSnap.exists() ? (settingsSnap.data() as any) : {};
      const prefix = settingsData.barcode_prefix || "779";
      barcode = generateValidEan13(prefix);
    }

    // Verificar que no esté duplicado usando comparación inteligente (12 vs 13 dígitos)
    if (existing.some((item: any) => isBarcodeMatch(item.barcode, barcode))) {
      throw new Error("El código de barras ingresado ya está en uso en otro modelo.");
    }

    // Autogenerar SKU si no se proporcionó
    const sku = skuRaw || `MOD-${Math.floor(1000 + Math.random() * 9000)}`;

    const target = doc(userCol("products", userId));

    // Procesar variantes con cantidad por talle
    let variantsList: Array<{ id: string; size: string; stock: number }> = [];
    if (Array.isArray(body.variants) && body.variants.length > 0) {
      variantsList = body.variants.map((v: any) => ({
        id: `${target.id}-${String(v.size).trim()}`,
        size: String(v.size).trim(),
        stock: Math.max(0, Number(v.stock) || 0),
      }));
    } else if (body.variantsJson) {
      try {
        const parsed = JSON.parse(body.variantsJson);
        if (Array.isArray(parsed)) {
          variantsList = parsed.map((v: any) => ({
            id: `${target.id}-${String(v.size).trim()}`,
            size: String(v.size).trim(),
            stock: Math.max(0, Number(v.stock) || 0),
          }));
        }
      } catch {}
    }

    if (variantsList.length === 0) {
      const sizes = text(body.sizes, "35,36,37,38,39,40").split(",").map(item => item.trim()).filter(Boolean);
      const stockPerSize = Math.max(0, number(body.initialStock, 0));
      variantsList = sizes.map(size => ({
        id: `${target.id}-${size}`,
        size,
        stock: stockPerSize,
      }));
    }

    // Procesar lista de imágenes (hasta 10 fotos optimizadas)
    let imagesList: string[] = [];
    if (Array.isArray(body.images)) {
      imagesList = body.images.map((img: any) => String(img || "").trim()).filter(Boolean);
    } else if (body.imagesJson) {
      try {
        const parsed = JSON.parse(body.imagesJson);
        if (Array.isArray(parsed)) {
          imagesList = parsed.map((img: any) => String(img || "").trim()).filter(Boolean);
        }
      } catch {}
    }
    const singleImageFallback = text(body.imageUrl || body.image_url || body.image, "");
    if (singleImageFallback && !imagesList.includes(singleImageFallback)) {
      imagesList.unshift(singleImageFallback);
    }
    imagesList = imagesList.slice(0, 10);
    const primaryImageUrl = imagesList[0] || singleImageFallback || "";

    const parsedRetail = number(body.retailPrice);
    const parsedWholesale = number(body.wholesalePrice);

    const total_stock = variantsList.reduce((sum, v) => sum + Number(v.stock || 0), 0);

    await setDoc(target, {
      sku,
      barcode,
      name,
      brand: text(body.brand),
      category: text(body.category, "Bazar General"),
      color: text(body.color),
      location: text(body.location),
      gender: text(body.gender, "No aplica"),
      cost: number(body.cost),
      retail_price: parsedRetail > 0 ? parsedRetail : parsedWholesale,
      wholesale_price: parsedWholesale > 0 ? parsedWholesale : parsedRetail,
      ...(body.costCurrency ? { cost_currency: String(body.costCurrency), cost_original: number(body.costOriginal, number(body.cost)) } : {}),
      ...(body.wholesaleCurrency ? { wholesale_currency: String(body.wholesaleCurrency), wholesale_original: number(body.wholesaleOriginal, parsedWholesale) } : {}),
      ...(body.retailCurrency ? { retail_currency: String(body.retailCurrency), retail_original: number(body.retailOriginal, parsedRetail) } : {}),
      vat_rate: Number(body.vatRate !== undefined ? body.vatRate : (body.vat_rate !== undefined ? body.vat_rate : 0)),
      min_stock: Math.max(0, number(body.minStock, 3)),
      image_url: primaryImageUrl,
      images: imagesList,
      active: true,
      created_at: now(),
      variants: variantsList,
      total_stock,
    });
  } else if (action === "edit_product") {
    const productId = String(body.productId || body.id || "").trim();
    if (!productId) throw new Error("ID de producto no especificado.");
    const productRef = userDoc("products", productId, userId);
    const existingSnap = await getDoc(productRef);
    if (!existingSnap.exists()) throw new Error("El producto no existe.");
    const current = existingSnap.data() as any;

    const name = text(body.name, current.name);
    if (!name) throw new Error("El nombre del modelo no puede estar vacío.");

    const skuRaw = text(body.sku, current.sku);
    let barcodeRaw = text(body.barcode, current.barcode);
    if (barcodeRaw) {
      barcodeRaw = cleanBarcodeScan(barcodeRaw);
    }
    const allProducts = withId(await getDocs(userCol("products", userId)));

    if (skuRaw && allProducts.some((item: any) => String(item.id) !== productId && String(item.sku).toLowerCase() === skuRaw.toLowerCase())) {
      throw new Error("El SKU ingresado ya está asignado a otro modelo.");
    }
    if (barcodeRaw && allProducts.some((item: any) => String(item.id) !== productId && isBarcodeMatch(item.barcode, barcodeRaw))) {
      throw new Error("El código de barras ya está asignado a otro modelo.");
    }

    let variantsList: Array<{ id: string; size: string; stock: number }> = current.variants || [];
    if (Array.isArray(body.variants) && body.variants.length > 0) {
      variantsList = body.variants.map((v: any) => ({
        id: v.id || `${productId}-${String(v.size).trim()}`,
        size: String(v.size).trim(),
        stock: Math.max(0, Number(v.stock) || 0),
      }));
    } else if (body.variantsJson) {
      try {
        const parsed = JSON.parse(body.variantsJson);
        if (Array.isArray(parsed) && parsed.length > 0) {
          variantsList = parsed.map((v: any) => ({
            id: v.id || `${productId}-${String(v.size).trim()}`,
            size: String(v.size).trim(),
            stock: Math.max(0, Number(v.stock) || 0),
          }));
        }
      } catch {}
    }

    // Procesar actualización de imágenes (hasta 10 fotos)
    let imagesList: string[] = Array.isArray(current.images) && current.images.length > 0
      ? [...current.images]
      : (current.image_url ? [current.image_url] : []);

    if (Array.isArray(body.images)) {
      imagesList = body.images.map((img: any) => String(img || "").trim()).filter(Boolean);
    } else if (body.imagesJson !== undefined) {
      try {
        const parsed = JSON.parse(body.imagesJson);
        if (Array.isArray(parsed)) {
          imagesList = parsed.map((img: any) => String(img || "").trim()).filter(Boolean);
        }
      } catch {}
    } else if (body.imageUrl !== undefined || body.image_url !== undefined) {
      const single = text(body.imageUrl !== undefined ? body.imageUrl : body.image_url);
      imagesList = single ? [single] : [];
    }
    imagesList = imagesList.slice(0, 10);
    const primaryImageUrl = imagesList[0] || (body.imageUrl !== undefined ? text(body.imageUrl) : (body.image_url !== undefined ? text(body.image_url) : (current.image_url || "")));

    const total_stock = variantsList.reduce((sum, v) => sum + Number(v.stock || 0), 0);

    await updateDoc(productRef, {
      name,
      brand: text(body.brand, current.brand),
      category: text(body.category, current.category || "Bazar General"),
      color: text(body.color, current.color),
      location: body.location !== undefined ? text(body.location) : (current.location || ""),
      gender: text(body.gender, current.gender || "No aplica"),
      sku: skuRaw || current.sku,
      barcode: barcodeRaw || current.barcode,
      cost: body.cost !== undefined ? number(body.cost) : current.cost,
      retail_price: body.retailPrice !== undefined ? number(body.retailPrice) : (body.retail_price !== undefined ? number(body.retail_price) : current.retail_price),
      wholesale_price: body.wholesalePrice !== undefined ? number(body.wholesalePrice) : (body.wholesale_price !== undefined ? number(body.wholesale_price) : current.wholesale_price),
      ...(body.costCurrency ? { cost_currency: String(body.costCurrency), cost_original: number(body.costOriginal, number(body.cost)) } : {}),
      ...(body.wholesaleCurrency ? { wholesale_currency: String(body.wholesaleCurrency), wholesale_original: number(body.wholesaleOriginal, number(body.wholesalePrice)) } : {}),
      ...(body.retailCurrency ? { retail_currency: String(body.retailCurrency), retail_original: number(body.retailOriginal, number(body.retailPrice)) } : {}),
      vat_rate: body.vatRate !== undefined ? Number(body.vatRate) : (body.vat_rate !== undefined ? Number(body.vat_rate) : (current.vat_rate !== undefined ? current.vat_rate : 0)),
      min_stock: body.minStock !== undefined ? Math.max(0, number(body.minStock)) : (body.min_stock !== undefined ? Math.max(0, number(body.min_stock)) : current.min_stock),
      image_url: primaryImageUrl,
      images: imagesList,
      variants: variantsList,
      total_stock,
      updated_at: now(),
    });
  } else if (action === "delete_product") {
    const productId = String(body.productId || body.id || "").trim();
    if (!productId) throw new Error("ID de producto no especificado.");
    const productRef = userDoc("products", productId, userId);
    await deleteDoc(productRef);
  } else if (action === "bulk_import_products") {
    const items = Array.isArray(body.items) ? body.items : [];
    if (items.length === 0) throw new Error("No se encontraron productos válidos en el archivo CSV.");
    const updateExisting = body.updateExisting !== false;

    const [existingProductsSnap, settingsSnap, categoriesSnap] = await Promise.all([
      getDocs(userCol("products", userId)),
      getDoc(userDoc("settings", "main", userId)),
      getDocs(userCol("categories", userId)),
    ]);
    const existingProducts = withId(existingProductsSnap);
    const settingsData = settingsSnap.exists() ? (settingsSnap.data() as any) : {};
    const prefix = settingsData.barcode_prefix || "779";
    const existingCategories = new Set(
      withId(categoriesSnap).map((c: any) => String(c.name || "").trim().toLowerCase())
    );
    const newCategoriesToCreate = new Set<string>();

    const usedSkus = new Set(existingProducts.map((p: any) => String(p.sku || "").toLowerCase()));
    const usedBarcodes = new Set(existingProducts.map((p: any) => String(p.barcode || "")));

    type Operation = { ref: any; data: any; merge: boolean };
    const ops: Operation[] = [];

    for (const raw of items) {
      const name = text(raw.name);
      if (!name) continue;

      const rawSku = text(raw.sku);
      const rawBarcode = cleanBarcodeScan(raw.barcode);

      // Buscar coincidencia existente por SKU o código de barras
      const matched = updateExisting
        ? existingProducts.find(
            (p: any) =>
              (rawSku && String(p.sku || "").toLowerCase() === rawSku.toLowerCase()) ||
              (rawBarcode && isBarcodeMatch(p.barcode, rawBarcode))
          )
        : null;

      const targetRef = matched
        ? userDoc("products", String(matched.id), userId)
        : doc(userCol("products", userId));
      const targetId = matched ? String(matched.id) : targetRef.id;

      // Resolver SKU único
      let sku = rawSku || matched?.sku || "";
      if (!sku) {
        do {
          sku = `MOD-${Math.floor(1000 + Math.random() * 9000)}`;
        } while (usedSkus.has(sku.toLowerCase()));
      }
      usedSkus.add(sku.toLowerCase());

      // Resolver código de barras único (si el archivo o el producto trae un código de barras explícito, se respeta fielmente)
      let barcode = rawBarcode || matched?.barcode || "";
      if (!barcode) {
        do {
          barcode = generateValidEan13(prefix);
        } while (usedBarcodes.has(barcode));
      }
      usedBarcodes.add(barcode);

      // Resolver variantes
      let variantsList: Array<{ id: string; size: string; stock: number }> = [];
      if (Array.isArray(raw.variants) && raw.variants.length > 0) {
        variantsList = raw.variants.map((v: any) => ({
          id: `${targetId}-${String(v.size || "Único").trim()}`,
          size: String(v.size || "Único").trim(),
          stock: Math.max(0, Number(v.stock) || 0),
        }));
      } else {
        const stockNum = Math.max(0, Number(raw.stock) || 0);
        variantsList = [
          {
            id: `${targetId}-Único`,
            size: "Único",
            stock: stockNum,
          },
        ];
      }

      const categoryName = text(raw.category, matched?.category || "General");
      if (categoryName && !existingCategories.has(categoryName.toLowerCase())) {
        existingCategories.add(categoryName.toLowerCase());
        newCategoriesToCreate.add(categoryName);
      }

      const parsedCost = raw.cost !== undefined && raw.cost !== "" ? number(raw.cost) : number(matched?.cost, 0);
      const parsedRetail = raw.retailPrice !== undefined && raw.retailPrice !== "" ? number(raw.retailPrice) : number(matched?.retail_price, 0);
      const parsedWholesale = raw.wholesalePrice !== undefined && raw.wholesalePrice !== "" ? number(raw.wholesalePrice) : number(matched?.wholesale_price, 0);

      const finalRetail = parsedRetail > 0 ? parsedRetail : parsedWholesale;
      const finalWholesale = parsedWholesale > 0 ? parsedWholesale : parsedRetail;

      const imgUrl = text(raw.imageUrl, matched?.image_url || "");
      const imagesList = imgUrl
        ? [imgUrl]
        : Array.isArray(matched?.images)
        ? matched.images
        : [];

      const productData: any = {
        sku,
        barcode,
        name,
        brand: text(raw.brand, matched?.brand || ""),
        category: categoryName,
        color: text(raw.color, matched?.color || ""),
        location: text(raw.location, matched?.location || ""),
        gender: text(raw.gender, matched?.gender || "No aplica"),
        cost: parsedCost,
        retail_price: finalRetail,
        wholesale_price: finalWholesale,
        vat_rate: raw.vatRate !== undefined && raw.vatRate !== "" ? Number(raw.vatRate) : Number(matched?.vat_rate || 0),
        min_stock: raw.minStock !== undefined && raw.minStock !== "" ? Math.max(0, number(raw.minStock, 3)) : Math.max(0, number(matched?.min_stock, 3)),
        image_url: imgUrl,
        images: imagesList,
        active: true,
        variants: variantsList,
        updated_at: now(),
      };

      if (!matched) {
        productData.created_at = now();
      }

      ops.push({ ref: targetRef, data: productData, merge: Boolean(matched) });
    }

    for (const catName of newCategoriesToCreate) {
      const catRef = doc(userCol("categories", userId));
      ops.push({
        ref: catRef,
        data: { name: catName, description: "", created_at: now() },
        merge: false,
      });
    }

    for (let i = 0; i < ops.length; i += 400) {
      const batch = writeBatch(database);
      for (const op of ops.slice(i, i + 400)) {
        if (op.merge) {
          batch.set(op.ref, op.data, { merge: true });
        } else {
          batch.set(op.ref, op.data);
        }
      }
      await batch.commit();
    }
  } else if (action === "adjust_stock") {
    const products = withId(await getDocs(userCol("products", userId)));
    const product = products.find((item: any) => (item.variants || []).some((variant: any) => String(variant.id) === String(body.variantId)));
    if (!product) throw new Error("No se encontró el talle seleccionado.");
    const quantity = Number(body.quantity);
    const variant = (product.variants || []).find((item: any) => String(item.id) === String(body.variantId));
    if (!Number.isFinite(quantity) || Number(variant.stock) + quantity < 0) throw new Error("Ajuste de stock inválido.");
    await updateDoc(userDoc("products", product.id, userId), {
      variants: product.variants.map((item: any) => String(item.id) === String(body.variantId) ? { ...item, stock: Number(item.stock) + quantity } : item),
    });
    await addDoc(userCol("stockMovements", userId), {
      product_id: product.id,
      variant_id: variant.id,
      product_name: product.name,
      size: variant.size,
      type: quantity >= 0 ? "ingreso" : "egreso",
      quantity,
      note: text(body.note, "Ajuste manual"),
      created_at: now(),
    });
  } else if (action === "create_customer") {
    if (!text(body.name)) throw new Error("Ingresá el nombre o razón social del cliente.");
    const balance = number(body.balance, 0);
    const customerRef = await addDoc(userCol("customers", userId), {
      name: text(body.name),
      type: text(body.type, "minorista"),
      phone: text(body.phone),
      email: text(body.email),
      document_type: text(body.documentType || body.document_type, "DNI"),
      document: text(body.document || body.dni || body.cuit),
      vat_condition: text(body.vatCondition || body.vat_condition, "Consumidor Final"),
      address: text(body.address),
      city: text(body.city),
      balance,
      credit_limit: Math.max(0, number(body.creditLimit || body.credit_limit, 0)),
      notes: text(body.notes),
      created_at: now(),
      updated_at: now(),
    });
    if (balance !== 0) {
      await addDoc(userCol("customerMovements", userId), {
        customer_id: customerRef.id,
        customer_name: text(body.name),
        type: balance > 0 ? "cargo" : "pago",
        amount: Math.abs(balance),
        balance_before: 0,
        balance_after: balance,
        note: "Saldo inicial registrado al crear cliente",
        created_at: now(),
      });
    }
    const store = await loadStore(userId);
    (store as any).createdCustomer = {
      id: customerRef.id,
      name: text(body.name),
      type: text(body.type, "minorista"),
      vat_condition: text(body.vatCondition || body.vat_condition, "Consumidor Final"),
    };
    return store;
  } else if (action === "edit_customer") {
    const customerId = String(body.customerId || body.id || "").trim();
    if (!customerId) throw new Error("ID de cliente no especificado.");
    const customerRef = userDoc("customers", customerId, userId);
    const existingSnap = await getDoc(customerRef);
    if (!existingSnap.exists()) throw new Error("El cliente no existe.");
    const current = existingSnap.data() as any;

    const name = text(body.name, current.name);
    if (!name) throw new Error("El nombre no puede estar vacío.");

    await updateDoc(customerRef, {
      name,
      type: body.type !== undefined ? text(body.type) : (current.type || "minorista"),
      phone: body.phone !== undefined ? text(body.phone) : (current.phone || ""),
      email: body.email !== undefined ? text(body.email) : (current.email || ""),
      document_type: body.documentType !== undefined ? text(body.documentType) : (body.document_type !== undefined ? text(body.document_type) : (current.document_type || "DNI")),
      document: body.document !== undefined ? text(body.document) : (body.dni !== undefined ? text(body.dni) : (current.document || "")),
      vat_condition: body.vatCondition !== undefined ? text(body.vatCondition) : (body.vat_condition !== undefined ? text(body.vat_condition) : (current.vat_condition || "Consumidor Final")),
      address: body.address !== undefined ? text(body.address) : (current.address || ""),
      city: body.city !== undefined ? text(body.city) : (current.city || ""),
      credit_limit: body.creditLimit !== undefined ? Math.max(0, number(body.creditLimit)) : (body.credit_limit !== undefined ? Math.max(0, number(body.credit_limit)) : (current.credit_limit || 0)),
      notes: body.notes !== undefined ? text(body.notes) : (current.notes || ""),
      updated_at: now(),
    });
  } else if (action === "delete_customer") {
    const customerId = String(body.customerId || body.id || "").trim();
    if (!customerId) throw new Error("ID de cliente no especificado.");
    const customerRef = userDoc("customers", customerId, userId);
    await deleteDoc(customerRef);
  } else if (action === "adjust_customer_debt") {
    const customerId = String(body.customerId || body.id || "").trim();
    if (!customerId) throw new Error("ID de cliente no especificado.");
    const customerRef = userDoc("customers", customerId, userId);
    const existingSnap = await getDoc(customerRef);
    if (!existingSnap.exists()) throw new Error("El cliente no existe.");
    const customer = existingSnap.data() as any;

    const adjustType = String(body.type || "pago");
    const rawAmount = Math.abs(number(body.amount));
    const cur: "ARS" | "BRL" = body.currency === "BRL" ? "BRL" : "ARS";
    const settingsSnap = await getDoc(userSettingsDoc(userId));
    const currentSettings = settingsSnap.data() || {};
    const rateArs = Math.max(0.0001, Number(currentSettings.exchange_rate_ars || currentSettings.exchange_rate_brl || 250));
    const amountArs = cur === "BRL" ? Math.round(rawAmount * rateArs) : rawAmount;
    const currentBalance = number(customer.balance, 0);
    let newBalance = currentBalance;
    let effectiveAmount = amountArs;

    if (adjustType === "pago") {
      if (rawAmount <= 0) throw new Error("El importe del cobro debe ser mayor a 0.");
      newBalance = currentBalance - amountArs;
      effectiveAmount = amountArs;
    } else if (adjustType === "cargo") {
      if (rawAmount <= 0) throw new Error("El importe del cargo debe ser mayor a 0.");
      newBalance = currentBalance + amountArs;
      effectiveAmount = amountArs;
    } else if (adjustType === "ajuste_manual") {
      newBalance = number(body.newBalance !== undefined ? body.newBalance : body.amount);
      effectiveAmount = Math.abs(newBalance - currentBalance);
    }

    const paymentKind = adjustType === "pago"
      ? (newBalance <= 0 ? "Cancelación total de deuda" : "Pago parcial de deuda")
      : (adjustType === "cargo" ? "Cargo en cuenta corriente" : "Ajuste manual de saldo");
    const note = text(body.note, paymentKind);
    const paymentMethod = text(body.paymentMethod, "Efectivo");
    const isCashPayment = paymentMethod.toLowerCase().includes("efectivo");
    const bankAccountId = text(body.bankAccountId || body.bank_account_id);
    let bankAccountName = text(body.bankAccountName || body.bank_account_name);
    const time = now();

    // Detectar turno de caja abierto para vincular el cobro de deuda al cierre
    const shiftsSnap = await getDocs(userCol("cashShifts", userId));
    const activeOpenShift = withId(shiftsSnap).find((s: any) => s.status === "open") || null;

    await updateDoc(customerRef, {
      balance: newBalance,
      updated_at: time,
    });

    const registerCash = bool(body.registerCashMovement, true);

    // Si es un pago por medio digital/bancario y se seleccionó cuenta bancaria, acreditar saldo
    if (adjustType === "pago" && registerCash && !isCashPayment && bankAccountId && rawAmount > 0) {
      const accRef = userDoc("bankAccounts", bankAccountId, userId);
      const accSnap = await getDoc(accRef);
      if (accSnap.exists()) {
        const accData = accSnap.data() as any;
        bankAccountName = accData.name || bankAccountName;
        const prevBal = number(accData.balance, 0);
        const accCur = accData.currency || "ARS";
        const depositAmt = accCur === cur
          ? rawAmount
          : (accCur === "ARS" ? amountArs : Math.round((amountArs / rateArs) * 100) / 100);
        const nextBal = prevBal + depositAmt;
        await updateDoc(accRef, { balance: nextBal, updated_at: time });
        await addDoc(userCol("bankMovements", userId), {
          account_id: bankAccountId,
          account_name: bankAccountName,
          type: "ingreso",
          category: "Cobro de deuda",
          amount: depositAmt,
          currency: accCur,
          balance_before: prevBal,
          balance_after: nextBal,
          reference: text(body.reference, `Cobro deuda · ${customer.name}`),
          description: `${paymentKind} · ${customer.name} (${paymentMethod})`,
          created_at: time,
        });
      }
    }

    await addDoc(userCol("customerMovements", userId), {
      customer_id: customerId,
      customer_name: customer.name,
      type: adjustType,
      amount: effectiveAmount,
      amount_currency: rawAmount,
      currency: cur,
      balance_before: currentBalance,
      balance_after: newBalance,
      payment_method: paymentMethod,
      is_cash: isCashPayment,
      bank_account_id: bankAccountId || null,
      bank_account_name: bankAccountName || null,
      shift_id: activeOpenShift ? activeOpenShift.id : null,
      shift_number: activeOpenShift ? activeOpenShift.shift_number : null,
      note,
      created_at: time,
    });

    if (adjustType === "pago" && registerCash && effectiveAmount > 0) {
      await addDoc(userCol("cashMovements", userId), {
        type: "ingreso",
        category: "Cobro de deuda",
        amount: effectiveAmount,
        amount_currency: rawAmount,
        currency: cur,
        payment_method: paymentMethod,
        is_cash: isCashPayment,
        is_debt_payment: true,
        debt_payment_kind: paymentKind,
        customer_id: customerId,
        customer_name: customer.name,
        bank_account_id: bankAccountId || null,
        bank_account_name: bankAccountName || null,
        shift_id: activeOpenShift ? activeOpenShift.id : null,
        shift_number: activeOpenShift ? activeOpenShift.shift_number : null,
        description: `${paymentKind} · ${customer.name} (${paymentMethod})${note && note !== paymentKind ? ` — ${note}` : ""}`,
        reference: text(body.reference, `Cobro deuda · ${customer.name}`),
        created_at: time,
      });
    }
  } else if (action === "create_supplier") {
    if (!text(body.name)) throw new Error("Ingresá el nombre o razón social del proveedor.");
    const balance = number(body.balance, 0);
    const supplierRef = await addDoc(userCol("suppliers", userId), {
      name: text(body.name),
      contact: text(body.contact),
      phone: text(body.phone),
      email: text(body.email),
      document_type: text(body.documentType || body.document_type, "CUIT"),
      document: text(body.document || body.cuit),
      vat_condition: text(body.vatCondition || body.vat_condition, "Responsable Inscripto"),
      address: text(body.address),
      city: text(body.city),
      bank_info: text(body.bankInfo || body.bank_info || body.cbu || body.alias),
      category: text(body.category, "Calzado"),
      balance,
      notes: text(body.notes),
      created_at: now(),
      updated_at: now(),
    });
    if (balance !== 0) {
      await addDoc(userCol("supplierMovements", userId), {
        supplier_id: supplierRef.id,
        supplier_name: text(body.name),
        supplier_tax_id: text(body.document || body.cuit),
        supplier_vat_condition: text(body.vatCondition || body.vat_condition, "Responsable Inscripto"),
        type: balance > 0 ? "cargo" : "pago",
        amount: Math.abs(balance),
        balance_before: 0,
        balance_after: balance,
        note: "Saldo inicial registrado al crear proveedor",
        created_at: now(),
      });
    }
  } else if (action === "edit_supplier") {
    const supplierId = String(body.supplierId || body.id || "").trim();
    if (!supplierId) throw new Error("ID de proveedor no especificado.");
    const supplierRef = userDoc("suppliers", supplierId, userId);
    const existingSnap = await getDoc(supplierRef);
    if (!existingSnap.exists()) throw new Error("El proveedor no existe.");
    const current = existingSnap.data() as any;

    const name = text(body.name, current.name);
    if (!name) throw new Error("El nombre no puede estar vacío.");

    await updateDoc(supplierRef, {
      name,
      contact: body.contact !== undefined ? text(body.contact) : (current.contact || ""),
      phone: body.phone !== undefined ? text(body.phone) : (current.phone || ""),
      email: body.email !== undefined ? text(body.email) : (current.email || ""),
      document_type: body.documentType !== undefined ? text(body.documentType) : (body.document_type !== undefined ? text(body.document_type) : (current.document_type || "CUIT")),
      document: body.document !== undefined ? text(body.document) : (body.cuit !== undefined ? text(body.cuit) : (current.document || "")),
      vat_condition: body.vatCondition !== undefined ? text(body.vatCondition) : (body.vat_condition !== undefined ? text(body.vat_condition) : (current.vat_condition || "Responsable Inscripto")),
      address: body.address !== undefined ? text(body.address) : (current.address || ""),
      city: body.city !== undefined ? text(body.city) : (current.city || ""),
      bank_info: body.bankInfo !== undefined ? text(body.bankInfo) : (body.bank_info !== undefined ? text(body.bank_info) : (current.bank_info || "")),
      category: body.category !== undefined ? text(body.category) : (current.category || "Calzado"),
      notes: body.notes !== undefined ? text(body.notes) : (current.notes || ""),
      updated_at: now(),
    });
  } else if (action === "delete_supplier") {
    const supplierId = String(body.supplierId || body.id || "").trim();
    if (!supplierId) throw new Error("ID de proveedor no especificado.");
    const supplierRef = userDoc("suppliers", supplierId, userId);
    await deleteDoc(supplierRef);
  } else if (action === "adjust_supplier_debt") {
    const supplierId = String(body.supplierId || body.id || "").trim();
    if (!supplierId) throw new Error("ID de proveedor no especificado.");
    const supplierRef = userDoc("suppliers", supplierId, userId);
    const existingSnap = await getDoc(supplierRef);
    if (!existingSnap.exists()) throw new Error("El proveedor no existe.");
    const supplier = existingSnap.data() as any;

    const adjustType = String(body.type || "pago");
    const amount = Math.abs(number(body.amount));
    const currentBalance = number(supplier.balance, 0);
    const isPaidDirectly = Boolean(body.isPaidDirectly);
    let newBalance = currentBalance;
    let effectiveAmount = amount;

    if (adjustType === "pago") {
      if (amount <= 0) throw new Error("El importe del pago debe ser mayor a 0.");
      newBalance = currentBalance - amount;
      effectiveAmount = amount;
    } else if (adjustType === "cargo") {
      if (amount <= 0) throw new Error("El importe de la factura o cargo debe ser mayor a 0.");
      newBalance = isPaidDirectly ? currentBalance : currentBalance + amount;
      effectiveAmount = amount;
    } else if (adjustType === "ajuste_manual") {
      newBalance = number(body.newBalance !== undefined ? body.newBalance : body.amount);
      effectiveAmount = Math.abs(newBalance - currentBalance);
    }

    const note = text(body.note, adjustType === "pago" ? "Pago a cuenta de saldo" : (adjustType === "cargo" ? (isPaidDirectly ? "Compra de contado / factura pagada" : "Compra o factura en cuenta corriente") : "Ajuste manual de saldo"));
    const paymentMethod = text(body.paymentMethod, "Transferencia");
    const time = now();

    await updateDoc(supplierRef, {
      balance: newBalance,
      updated_at: time,
    });

    const invoiceType = body.invoiceType || (adjustType === "cargo" ? "A" : undefined);
    const invoiceNumber = text(body.invoiceNumber, "");
    const netAmount = number(body.netAmount, 0);
    const vatAmount = number(body.vatAmount, 0);
    const vat21 = number(body.vat21, 0);
    const vat105 = number(body.vat105, 0);
    const vat27 = number(body.vat27, 0);
    const exemptAmount = number(body.exemptAmount, 0);
    const perceptions = number(body.perceptions, 0);

    await addDoc(userCol("supplierMovements", userId), {
      supplier_id: supplierId,
      supplier_name: supplier.name,
      supplier_tax_id: supplier.document || "",
      supplier_vat_condition: supplier.vat_condition || "Responsable Inscripto",
      type: adjustType,
      amount: effectiveAmount,
      balance_before: currentBalance,
      balance_after: newBalance,
      payment_method: paymentMethod,
      note,
      invoice_type: invoiceType,
      invoice_number: invoiceNumber,
      invoice_date: body.invoiceDate || time,
      net_amount: netAmount,
      vat_amount: vatAmount,
      vat_21: vat21,
      vat_105: vat105,
      vat_27: vat27,
      exempt_amount: exemptAmount,
      perceptions: perceptions,
      payment_status: isPaidDirectly ? "pagada" : "cuenta_corriente",
      created_at: time,
    });

    const registerCash = bool(body.registerCashMovement, true);
    if (adjustType === "pago" && registerCash && effectiveAmount > 0) {
      await addDoc(userCol("cashMovements", userId), {
        type: "egreso",
        category: "Pago a proveedor",
        amount: effectiveAmount,
        description: `Pago proveedor - ${supplier.name} (${paymentMethod})`,
        reference: text(body.reference, `Pago prov. ${supplier.name}`),
        created_at: time,
      });
    } else if (adjustType === "cargo" && isPaidDirectly && registerCash && effectiveAmount > 0) {
      await addDoc(userCol("cashMovements", userId), {
        type: "egreso",
        category: "Compra mercadería",
        amount: effectiveAmount,
        description: `Compra proveedor - ${supplier.name} (${invoiceType ? `Factura ${invoiceType}` : "Factura"}${invoiceNumber ? ` N° ${invoiceNumber}` : ""})`,
        reference: text(body.reference, invoiceNumber ? `Fac. ${invoiceNumber}` : `Compra ${supplier.name}`),
        created_at: time,
      });
    }
  } else if (action === "cash_movement") {
    if (!(number(body.amount) > 0)) throw new Error("Ingresá un importe válido.");
    await addDoc(userCol("cashMovements", userId), {
      type: body.type === "egreso" ? "egreso" : "ingreso",
      category: text(body.category, "General"),
      amount: number(body.amount),
      description: text(body.description),
      reference: text(body.reference),
      created_at: now(),
    });
  } else if (action === "update_cash_movement" || action === "edit_cash_movement") {
    const movementId = String(body.id || body.movementId || "");
    if (!movementId) throw new Error("Movimiento de caja no encontrado.");
    if (!(number(body.amount) > 0)) throw new Error("Ingresá un importe válido.");
    const pm = body.payment_method ? text(body.payment_method) : undefined;
    const isCash = body.is_cash !== undefined ? Boolean(body.is_cash) : (pm ? pm.toLowerCase().includes("efectivo") : undefined);
    const movUpdates: any = {
      type: body.type === "egreso" ? "egreso" : "ingreso",
      category: text(body.category, "General"),
      amount: number(body.amount),
      description: text(body.description),
      reference: text(body.reference),
      updated_at: now(),
    };
    if (pm !== undefined) movUpdates.payment_method = pm;
    if (isCash !== undefined) movUpdates.is_cash = isCash;
    await updateDoc(userDoc("cashMovements", movementId, userId), movUpdates);

    // Si tiene venta asociada, actualizar también el método de pago en la venta
    const saleId = body.sale_id ? String(body.sale_id) : "";
    if (saleId && pm) {
      try {
        await updateDoc(userDoc("sales", saleId, userId), {
          payment_method: pm,
          is_cash: isCash,
          updated_at: now(),
        });
      } catch {}
    }
  } else if (action === "petty_cash_movement" || action === "create_petty_cash_movement") {
    const amt = number(body.amount);
    if (!(amt > 0)) throw new Error("Ingresá un importe válido.");
    const cur = body.currency === "BRL" ? "BRL" : "ARS";
    await addDoc(userCol("pettyCashMovements", userId), {
      type: (body.type === "egreso" || body.type === "gasto") ? "egreso" : "ingreso",
      currency: cur,
      amount: amt,
      category: text(body.category, "General"),
      description: text(body.description),
      reference: text(body.reference),
      created_at: body.created_at ? new Date(body.created_at).toISOString() : now(),
      created_by: text(body.cashierId || body.userId),
      created_by_name: text(body.cashierName || "Administrador"),
    });
  } else if (action === "update_petty_cash_movement" || action === "edit_petty_cash_movement") {
    const movementId = String(body.id || body.movementId || "");
    if (!movementId) throw new Error("Movimiento de caja chica no encontrado.");
    const amt = number(body.amount);
    if (!(amt > 0)) throw new Error("Ingresá un importe válido.");
    const cur = body.currency === "BRL" ? "BRL" : "ARS";
    await updateDoc(userDoc("pettyCashMovements", movementId, userId), {
      type: (body.type === "egreso" || body.type === "gasto") ? "egreso" : "ingreso",
      currency: cur,
      amount: amt,
      category: text(body.category, "General"),
      description: text(body.description),
      reference: text(body.reference),
      ...(body.created_at ? { created_at: new Date(body.created_at).toISOString() } : {}),
      updated_at: now(),
    });
  } else if (action === "delete_petty_cash_movement") {
    const movementId = String(body.id || body.movementId || "");
    if (!movementId) throw new Error("Movimiento de caja chica no encontrado.");
    await deleteDoc(userDoc("pettyCashMovements", movementId, userId));
  } else if (action === "create_expense") {
    const title = text(body.title || body.description);
    if (!title) throw new Error("Ingresá un concepto o descripción para el gasto.");
    const amt = number(body.amount);
    if (!(amt > 0)) throw new Error("Ingresá un monto válido mayor a cero.");
    const cur: "ARS" | "BRL" = body.currency === "BRL" ? "BRL" : "ARS";
    const settingsSnap = await getDoc(userSettingsDoc(userId));
    const currentSettings = settingsSnap.data() || {};
    const rateArs = Math.max(0.0001, Number(currentSettings.exchange_rate_ars || currentSettings.exchange_rate_brl || 250));
    const amountArs = cur === "BRL" ? Math.round(amt * rateArs) : amt;
    const status = body.status === "pendiente" ? "pendiente" : "pagado";
    const category = text(body.category, "Gastos Generales");
    const paymentMethod = text(body.paymentMethod || body.payment_method, "Efectivo");
    const deductFrom = String(body.deductFrom || body.deduct_from || "none");
    const expenseDate = body.date ? String(body.date).slice(0, 10) : new Date().toISOString().slice(0, 10);
    const receiptRef = text(body.receiptRef || body.reference);
    const notes = text(body.notes);
    const createdAt = now();
    const bankAccountId = text(body.bankAccountId || body.bank_account_id);
    let bankAccountName = text(body.bankAccountName || body.bank_account_name);

    const expenseRef = await addDoc(userCol("expenses", userId), {
      title,
      category,
      amount: amt,
      currency: cur,
      amount_ars: amountArs,
      exchange_rate_ars: rateArs,
      date: expenseDate,
      status,
      payment_method: paymentMethod,
      deduct_from: status === "pagado" ? deductFrom : "none",
      bank_account_id: bankAccountId || null,
      bank_account_name: bankAccountName || null,
      receipt_ref: receiptRef,
      notes,
      created_by: text(body.cashierId || body.userId),
      created_by_name: text(body.cashierName || "Administrador"),
      created_at: createdAt,
      paid_at: status === "pagado" ? createdAt : null,
    });

    // Si está pagado y se eligió descontar de un origen, reflejar el egreso
    if (status === "pagado" && deductFrom === "cash") {
      const openShiftsSnap = await getDocs(userCol("cashShifts", userId));
      const openShift = withId(openShiftsSnap).find((s: any) => s.status === "open") || null;
      await addDoc(userCol("cashMovements", userId), {
        type: "egreso",
        category: `Gasto · ${category}`,
        amount: amountArs,
        amount_currency: amt,
        currency: cur,
        payment_method: "Efectivo",
        is_cash: true,
        shift_id: openShift ? openShift.id : null,
        shift_number: openShift ? openShift.shift_number : null,
        expense_id: expenseRef.id,
        description: `${title}${notes ? ` (${notes})` : ""}`,
        reference: receiptRef || `GTO-${expenseRef.id.slice(-5).toUpperCase()}`,
        created_at: createdAt,
      });
    } else if (status === "pagado" && deductFrom === "petty_cash") {
      await addDoc(userCol("pettyCashMovements", userId), {
        type: "egreso",
        currency: cur,
        amount: amt,
        category,
        description: `${title}${notes ? ` (${notes})` : ""}`,
        reference: receiptRef || `GTO-${expenseRef.id.slice(-5).toUpperCase()}`,
        expense_id: expenseRef.id,
        created_at: createdAt,
        created_by: text(body.cashierId || body.userId),
        created_by_name: text(body.cashierName || "Administrador"),
      });
    } else if (status === "pagado" && deductFrom === "bank" && bankAccountId) {
      const accRef = userDoc("bankAccounts", bankAccountId, userId);
      const accSnap = await getDoc(accRef);
      if (accSnap.exists()) {
        const accData = accSnap.data() as any;
        bankAccountName = accData.name || bankAccountName;
        const prevBal = number(accData.balance, 0);
        const accCur = accData.currency || "ARS";
        const deductAmt = accCur === cur ? amt : (accCur === "ARS" ? Math.round(amt * rateArs) : Math.round((amt / rateArs) * 100) / 100);
        const nextBal = prevBal - deductAmt;
        await updateDoc(accRef, { balance: nextBal, updated_at: createdAt });
        await addDoc(userCol("bankMovements", userId), {
          account_id: bankAccountId,
          account_name: bankAccountName,
          type: "egreso",
          category: `Gasto · ${category}`,
          amount: deductAmt,
          currency: accCur,
          balance_before: prevBal,
          balance_after: nextBal,
          reference: receiptRef || `GTO-${expenseRef.id.slice(-5).toUpperCase()}`,
          expense_id: expenseRef.id,
          description: `${title}${notes ? ` (${notes})` : ""}`,
          created_at: createdAt,
        });
        await updateDoc(expenseRef, { bank_account_name: bankAccountName });
      }
    }
  } else if (action === "update_expense" || action === "edit_expense") {
    const expenseId = String(body.id || body.expenseId || "");
    if (!expenseId) throw new Error("Gasto no encontrado.");
    const title = text(body.title || body.description);
    if (!title) throw new Error("Ingresá un concepto o descripción para el gasto.");
    const amt = number(body.amount);
    if (!(amt > 0)) throw new Error("Ingresá un monto válido mayor a cero.");
    const cur: "ARS" | "BRL" = body.currency === "BRL" ? "BRL" : "ARS";
    const settingsSnap = await getDoc(userSettingsDoc(userId));
    const currentSettings = settingsSnap.data() || {};
    const rateArs = Math.max(0.0001, Number(currentSettings.exchange_rate_ars || currentSettings.exchange_rate_brl || 250));
    const amountArs = cur === "BRL" ? Math.round(amt * rateArs) : amt;
    const status = body.status === "pendiente" ? "pendiente" : "pagado";
    await updateDoc(userDoc("expenses", expenseId, userId), {
      title,
      category: text(body.category, "Gastos Generales"),
      amount: amt,
      currency: cur,
      amount_ars: amountArs,
      date: body.date ? String(body.date).slice(0, 10) : new Date().toISOString().slice(0, 10),
      status,
      payment_method: text(body.paymentMethod || body.payment_method, "Efectivo"),
      receipt_ref: text(body.receiptRef || body.reference),
      notes: text(body.notes),
      ...(status === "pagado" ? { paid_at: now() } : { paid_at: null }),
      updated_at: now(),
    });
  } else if (action === "toggle_expense_status") {
    const expenseId = String(body.id || body.expenseId || "");
    if (!expenseId) throw new Error("Gasto no encontrado.");
    const nextStatus = body.status === "pendiente" ? "pendiente" : "pagado";
    await updateDoc(userDoc("expenses", expenseId, userId), {
      status: nextStatus,
      paid_at: nextStatus === "pagado" ? now() : null,
      updated_at: now(),
    });
  } else if (action === "delete_expense") {
    const expenseId = String(body.id || body.expenseId || "");
    if (!expenseId) throw new Error("Gasto no encontrado.");
    const expenseRef = userDoc("expenses", expenseId, userId);
    const expenseSnap = await getDoc(expenseRef);
    const expenseData = expenseSnap.exists() ? (expenseSnap.data() as any) : null;

    // Si el gasto había descontado de Caja, Caja Chica o Banco, revertir el movimiento vinculado
    if (expenseData?.deduct_from === "cash") {
      const cashSnap = await getDocs(query(userCol("cashMovements", userId), orderBy("created_at", "desc"), limit(200)));
      const linked = withId(cashSnap).filter((m: any) => String(m.expense_id || "") === expenseId);
      for (const m of linked) {
        await deleteDoc(userDoc("cashMovements", m.id, userId));
      }
    } else if (expenseData?.deduct_from === "petty_cash") {
      const pettySnap = await getDocs(query(userCol("pettyCashMovements", userId), orderBy("created_at", "desc"), limit(300)));
      const linked = withId(pettySnap).filter((m: any) => String(m.expense_id || "") === expenseId);
      for (const m of linked) {
        await deleteDoc(userDoc("pettyCashMovements", m.id, userId));
      }
    } else if (expenseData?.deduct_from === "bank") {
      const bankMovesSnap = await getDocs(query(userCol("bankMovements", userId), orderBy("created_at", "desc"), limit(200)));
      const linked = withId(bankMovesSnap).filter((m: any) => String(m.expense_id || "") === expenseId);
      for (const bm of linked) {
        if (bm.account_id && bm.amount) {
          const bRef = userDoc("bankAccounts", String(bm.account_id), userId);
          const bSnap = await getDoc(bRef);
          if (bSnap.exists()) {
            await updateDoc(bRef, {
              balance: Number(bSnap.data().balance || 0) + Number(bm.amount || 0),
              updated_at: now(),
            });
          }
        }
        await deleteDoc(userDoc("bankMovements", bm.id, userId));
      }
    }

    await deleteDoc(expenseRef);
  } else if (action === "transfer_petty_cash") {
    const amt = number(body.amount);
    if (!(amt > 0)) throw new Error("Ingresá un importe válido.");
    const cur = body.currency === "BRL" ? "BRL" : "ARS";
    const direction = String(body.direction || "to_petty");
    const time = now();
    const note = text(body.description);
    const refCode = text(body.reference, `TRF-${Date.now().toString().slice(-6)}`);

    if (direction === "to_petty") {
      await addDoc(userCol("cashMovements", userId), {
        type: "egreso",
        category: "Pase a Caja Chica",
        amount: amt,
        currency: cur,
        description: note || `Traspaso de mostrador a Caja Chica (${cur})`,
        reference: refCode,
        created_at: time,
      });
      await addDoc(userCol("pettyCashMovements", userId), {
        type: "ingreso",
        category: "Pase desde Mostrador",
        amount: amt,
        currency: cur,
        description: note || `Fondeo recibido desde Caja Mostrador (${cur})`,
        reference: refCode,
        created_at: time,
        created_by: text(body.cashierId || body.userId),
        created_by_name: text(body.cashierName || "Administrador"),
      });
    } else {
      await addDoc(userCol("pettyCashMovements", userId), {
        type: "egreso",
        category: "Pase a Mostrador",
        amount: amt,
        currency: cur,
        description: note || `Traspaso a Caja Mostrador (${cur})`,
        reference: refCode,
        created_at: time,
        created_by: text(body.cashierId || body.userId),
        created_by_name: text(body.cashierName || "Administrador"),
      });
      await addDoc(userCol("cashMovements", userId), {
        type: "ingreso",
        category: "Pase desde Caja Chica",
        amount: amt,
        currency: cur,
        description: note || `Efectivo recibido desde Caja Chica (${cur})`,
        reference: refCode,
        created_at: time,
      });
    }
  } else if (action === "delete_cash_movement") {
    const movementId = String(body.id || body.movementId || "");
    if (!movementId) throw new Error("Movimiento de caja no encontrado.");
    const moveRef = userDoc("cashMovements", movementId, userId);
    const moveSnap = await getDoc(moveRef);
    let updatedProductsVariants: any[] = [];
    let linkedSaleId: string | null = null;
    let linkedReceiptNo: string | null = null;

    if (moveSnap.exists()) {
      const moveData = moveSnap.data() as any;
      // Si el movimiento proviene de una venta, anular y sincronizar la venta para que no siga figurando en el Resumen
      const desc = String(moveData.description || "");
      let receiptToFind = moveData.reference || "";
      if (!receiptToFind) {
        const match = desc.match(/(?:comprobante|recibo|ticket|factura)\s+([A-Z0-9-]+)/i);
        if (match) receiptToFind = match[1];
      }

      if (moveData.category === "Venta" || desc.toLowerCase().includes("venta") || receiptToFind || moveData.sale_id) {
        const salesSnap = await getDocs(query(userCol("sales", userId), orderBy("created_at", "desc"), limit(100)));
        const linkedSale = withId(salesSnap).find((s: any) => 
          (receiptToFind && s.receipt_no === receiptToFind) || 
          (moveData.sale_id && s.id === moveData.sale_id) ||
          (moveData.reference && s.receipt_no === moveData.reference)
        );
        if (linkedSale) {
          linkedSaleId = linkedSale.id;
          linkedReceiptNo = linkedSale.receipt_no;
          // Revertir stock de productos vendidos de manera robusta
          if (Array.isArray(linkedSale.items)) {
            updatedProductsVariants = await restoreSaleItemsStock(linkedSale.items, linkedSale.receipt_no || "", userId);
          }
          if (linkedSale.order_id) {
            try {
              const orderRef = userDoc("orders", String(linkedSale.order_id), userId);
              await updateDoc(orderRef, {
                status: "pendiente",
                convertedToSaleId: null,
                saleReceiptNo: null,
                sale_id: null,
                updatedAt: now(),
              });
            } catch (e) {}
          }
          await deleteDoc(userDoc("sales", linkedSale.id, userId));
        }
      }
      await deleteDoc(moveRef);
    }

    return {
      deletedMovementId: movementId,
      deletedSaleId: linkedSaleId,
      receiptNo: linkedReceiptNo,
      updatedProductsVariants,
    };
  } else if (action === "delete_sale") {
    let saleId = String(body.saleId || body.id || "").trim();
    let saleRef = saleId ? userDoc("sales", saleId, userId) : null;
    let saleSnap = saleRef ? await getDoc(saleRef) : null;

    if (!saleSnap || !saleSnap.exists()) {
      if (body.receiptNo || body.orderId) {
        const salesSnap = await getDocs(query(userCol("sales", userId), orderBy("created_at", "desc"), limit(100)));
        const found = withId(salesSnap).find((s: any) => 
          (body.receiptNo && s.receipt_no === body.receiptNo) ||
          (body.receiptNo && s.receiptNo === body.receiptNo) ||
          (body.orderId && (s.order_id === body.orderId || s.orderId === body.orderId))
        );
        if (found) {
          saleId = found.id;
          saleRef = userDoc("sales", saleId, userId);
          saleSnap = await getDoc(saleRef);
        }
      }
    }

    if (!saleRef || !saleSnap || !saleSnap.exists()) {
      throw new Error("La venta no existe o ya fue eliminada.");
    }
    const saleData = saleSnap.data() as any;
    const receiptNo = saleData.receipt_no || "";

    // 1. Restablecer stock de productos vendidos con verificación infalible
    const restoreStock = body.restoreStock !== false;
    let updatedProductsVariants: any[] = [];
    if (restoreStock && Array.isArray(saleData.items) && saleData.items.length > 0) {
      updatedProductsVariants = await restoreSaleItemsStock(saleData.items, receiptNo, userId);
    }

    // 2. Eliminar movimientos de caja y banco vinculados a esta venta
    if (receiptNo) {
      const movesSnap = await getDocs(query(userCol("cashMovements", userId), orderBy("created_at", "desc"), limit(100)));
      const linkedMoves = withId(movesSnap).filter((m: any) => m.reference === receiptNo || m.sale_id === saleId);
      for (const m of linkedMoves) {
        await deleteDoc(userDoc("cashMovements", m.id, userId));
      }

      const bankMovesSnap = await getDocs(query(userCol("bankMovements", userId), orderBy("created_at", "desc"), limit(100)));
      const linkedBankMoves = withId(bankMovesSnap).filter((m: any) => m.reference === receiptNo);
      for (const bm of linkedBankMoves) {
        if (bm.account_id && bm.amount) {
          const bRef = userDoc("bankAccounts", bm.account_id, userId);
          const bSnap = await getDoc(bRef);
          if (bSnap.exists()) {
            await updateDoc(bRef, { balance: Math.max(0, Number(bSnap.data().balance || 0) - Number(bm.amount)) });
          }
        }
        await deleteDoc(userDoc("bankMovements", bm.id, userId));
      }
    }

    // 3. Revertir saldo en cuenta corriente si el cliente acumuló deuda
    const debtAmount = Number(saleData.pending_amount_ars !== undefined ? saleData.pending_amount_ars : (saleData.debt_amount || saleData.pending_amount || 0));
    if (saleData.customer_id && debtAmount > 0) {
      const cRef = userDoc("customers", String(saleData.customer_id), userId);
      const cSnap = await getDoc(cRef);
      if (cSnap.exists()) {
        const cData = cSnap.data() as any;
        const newBal = Math.max(0, Number(cData.balance || 0) - debtAmount);
        await updateDoc(cRef, { balance: newBal, updated_at: now() });
        await addDoc(userCol("customerMovements", userId), {
          customer_id: saleData.customer_id,
          customer_name: saleData.customer_name || cData.name,
          type: "pago",
          amount: debtAmount,
          balance_before: Number(cData.balance || 0),
          balance_after: newBal,
          payment_method: "Anulación venta",
          note: `Anulación de comprobante ${receiptNo}`,
          created_at: now(),
        });
      }
    }

    // 4. Si la venta provino de un pedido online, devolver el pedido a pendiente o cancelado
    const targetOrderId = saleData.order_id || body.orderId;
    if (targetOrderId) {
      try {
        const orderRef = userDoc("orders", String(targetOrderId), userId);
        const oSnap = await getDoc(orderRef);
        if (oSnap.exists()) {
          const nextStatus = body.cancelOrder ? "cancelado" : (body.orderStatus || "pendiente");
          await updateDoc(orderRef, {
            status: nextStatus,
            convertedToSaleId: null,
            saleReceiptNo: null,
            sale_id: null,
            updatedAt: now(),
          });
        }
      } catch (err) {
        console.warn("No se pudo revertir el estado del pedido:", err);
      }
    }

    // 5. Eliminar el documento de la venta
    await deleteDoc(saleRef);

    return {
      deletedSaleId: saleId,
      receiptNo,
      updatedProductsVariants,
    };
  } else if (action === "open_cash_shift") {
    // Verificar si ya existe un turno abierto
    const existingOpenSnap = await getDocs(query(userCol("cashShifts", userId), orderBy("opened_at", "desc"), limit(10)));
    const openShift = withId(existingOpenSnap).find((s: any) => s.status === "open");
    if (openShift) {
      throw new Error(`Ya hay un turno abierto (#${openShift.shift_number || 1}) iniciado el ${new Date(openShift.opened_at).toLocaleTimeString("es-AR")}. Debes cerrarlo antes de abrir uno nuevo.`);
    }

    const allShifts = withId(existingOpenSnap);
    const lastNumber = allShifts.reduce((max: number, s: any) => Math.max(max, Number(s.shift_number || 0)), 0);
    const nextNumber = lastNumber + 1;

    const settingsSnap = await getDoc(userSettingsDoc(userId));
    const currentSettings = settingsSnap.data() || {};
    const rateArs = Math.max(0.0001, Number(body.exchangeRateArs || body.exchange_rate_ars || currentSettings.exchange_rate_ars || currentSettings.exchange_rate_brl || 250));
    const rateUsd = Math.max(0.0001, Number(body.exchangeRateUsd || body.exchange_rate_usd || currentSettings.exchange_rate_usd || 5.70));

    const initialCashArs = Math.max(0, Number(body.initialCashArs !== undefined ? body.initialCashArs : body.initial_cash_ars) || 0);
    const initialCashBrl = Math.max(0, Number(body.initialCashBrl !== undefined ? body.initialCashBrl : body.initial_cash_brl) || 0);
    const initialCashUsd = Math.max(0, Number(body.initialCashUsd !== undefined ? body.initialCashUsd : body.initial_cash_usd) || 0);

    const calculatedTotalArs = initialCashArs + Math.round(initialCashBrl * rateArs) + Math.round(initialCashUsd * rateUsd * rateArs);
    const initialCash = body.initialCash !== undefined ? Number(body.initialCash) : (body.initial_cash !== undefined ? Number(body.initial_cash) : calculatedTotalArs);

    const cashierName = text(body.cashierName || body.cashier_name, "Administrador");
    const cashierId = body.cashierId ? String(body.cashierId) : null;
    const openingNotes = text(body.openingNotes || body.opening_notes, "");
    const time = now();

    const shiftRef = await addDoc(userCol("cashShifts", userId), {
      shift_number: nextNumber,
      status: "open",
      opened_at: time,
      opened_by_id: cashierId,
      opened_by_name: cashierName,
      initial_cash: initialCash,
      initial_cash_ars: initialCashArs,
      initial_cash_brl: initialCashBrl,
      initial_cash_usd: initialCashUsd,
      exchange_rate_ars: rateArs,
      exchange_rate_usd: rateUsd,
      opening_notes: openingNotes,
      created_at: time,
      updated_at: time,
    });

    // Registrar en cashMovements los fondos iniciales discriminados por moneda
    if (initialCashArs > 0) {
      await addDoc(userCol("cashMovements", userId), {
        type: "ingreso",
        category: "Apertura de Caja",
        amount: initialCashArs,
        currency: "ARS",
        description: `Fondo inicial en efectivo ($ ARS) · Turno #${nextNumber}`,
        reference: `APERTURA-#${nextNumber}`,
        created_at: time,
      });
    }
    if (initialCashBrl > 0) {
      await addDoc(userCol("cashMovements", userId), {
        type: "ingreso",
        category: "Apertura de Caja",
        amount: Math.round(initialCashBrl * rateArs),
        amount_brl: initialCashBrl,
        currency: "BRL",
        description: `Fondo inicial en efectivo (R$ ${initialCashBrl.toFixed(2)} BRL) · Turno #${nextNumber}`,
        reference: `APERTURA-#${nextNumber}`,
        created_at: time,
      });
    }
    if (initialCashUsd > 0) {
      await addDoc(userCol("cashMovements", userId), {
        type: "ingreso",
        category: "Apertura de Caja",
        amount: Math.round(initialCashUsd * rateUsd * rateArs),
        amount_usd: initialCashUsd,
        currency: "USD",
        description: `Fondo inicial en efectivo (US$ ${initialCashUsd.toFixed(2)} USD) · Turno #${nextNumber}`,
        reference: `APERTURA-#${nextNumber}`,
        created_at: time,
      });
    }
    if (initialCash > 0 && initialCashArs === 0 && initialCashBrl === 0 && initialCashUsd === 0) {
      await addDoc(userCol("cashMovements", userId), {
        type: "ingreso",
        category: "Apertura de Caja",
        amount: initialCash,
        currency: "ARS",
        description: `Fondo inicial de cambio · Turno #${nextNumber}`,
        reference: `APERTURA-#${nextNumber}`,
        created_at: time,
      });
    }

    const store = await loadStore(userId);
    (store as any).shiftId = shiftRef.id;
    (store as any).shiftNumber = nextNumber;
    return store;
  } else if (action === "close_cash_shift") {
    const shiftId = String(body.shiftId || body.shift_id || "");
    if (!shiftId) throw new Error("ID de turno no provisto para el cierre.");

    const shiftDocRef = userDoc("cashShifts", shiftId, userId);
    const shiftSnap = await getDoc(shiftDocRef);
    if (!shiftSnap.exists()) throw new Error("El turno de caja especificado no existe.");
    const shiftData = shiftSnap.data() as any;
    if (shiftData.status !== "open") throw new Error("Este turno de caja ya se encuentra cerrado.");

    const shiftOpenedAt = shiftData.opened_at;
    const time = now();

    // Consultar ventas ocurridas durante el turno
    const salesSnap = await getDocs(query(userCol("sales", userId), orderBy("created_at", "desc"), limit(200)));
    const shiftSales = withId(salesSnap).filter((s: any) => 
      (s.shift_id && String(s.shift_id) === String(shiftId)) || 
      String(s.created_at) >= shiftOpenedAt
    );

    const {
      cashSales,
      otherSales,
      cashSalesArs,
      cashSalesBrl,
      cashSalesUsd,
    } = accumulateShiftSaleTotals(shiftSales, Number(shiftData.exchange_rate_ars || 250));

    // Consultar movimientos de caja manuales y cobros de deuda durante el turno (excluyendo ventas, apertura y retiros de cierre)
    const movesSnap = await getDocs(query(userCol("cashMovements", userId), orderBy("created_at", "desc"), limit(200)));
    const shiftMoves = withId(movesSnap).filter((m: any) =>
      ((m.shift_id && String(m.shift_id) === String(shiftId)) || String(m.created_at) >= shiftOpenedAt) &&
      m.category !== "Venta" &&
      m.category !== "Venta Online" &&
      m.category !== "Apertura de Caja" &&
      !String(m.reference || "").startsWith("APERTURA") &&
      !String(m.reference || "").startsWith("CIERRE")
    );

    const rateArs = Math.max(0.0001, Number(shiftData.exchange_rate_ars || 250));
    const rateUsd = Math.max(0.0001, Number(shiftData.exchange_rate_usd || 5.70));

    const {
      cashIncomes,
      cashIncomesArs,
      cashIncomesBrl,
      cashExpenses,
      cashExpensesArs,
      cashExpensesBrl,
      otherIncomes,
      debtPaymentsCash,
      debtPaymentsCashArs,
      debtPaymentsCashBrl,
      debtPaymentsOther,
      debtPaymentsTotal,
      debtPaymentsCount,
      debtPaymentsList,
    } = accumulateShiftCashMovements(shiftMoves, rateArs);

    // Consultar movimientos y saldo de Caja Chica durante el turno
    const pettySnap = await getDocs(query(userCol("pettyCashMovements", userId), orderBy("created_at", "desc"), limit(300)));
    const allPettyMoves = withId(pettySnap);
    const shiftPettyMoves = allPettyMoves.filter((m: any) => String(m.created_at || "") >= shiftOpenedAt && String(m.created_at || "") <= time);
    const pettyIncomesArs = shiftPettyMoves.filter((m: any) => (m.currency || "ARS") === "ARS" && m.type === "ingreso").reduce((sum: number, m: any) => sum + Number(m.amount || 0), 0);
    const pettyExpensesArs = shiftPettyMoves.filter((m: any) => (m.currency || "ARS") === "ARS" && m.type !== "ingreso").reduce((sum: number, m: any) => sum + Number(m.amount || 0), 0);
    const pettyIncomesBrl = shiftPettyMoves.filter((m: any) => m.currency === "BRL" && m.type === "ingreso").reduce((sum: number, m: any) => sum + Number(m.amount || 0), 0);
    const pettyExpensesBrl = shiftPettyMoves.filter((m: any) => m.currency === "BRL" && m.type !== "ingreso").reduce((sum: number, m: any) => sum + Number(m.amount || 0), 0);

    const pettyBalanceArs = allPettyMoves
      .filter((m: any) => (m.currency || "ARS") === "ARS")
      .reduce((sum: number, m: any) => sum + (m.type === "ingreso" ? Number(m.amount || 0) : -Number(m.amount || 0)), 0);
    const pettyBalanceBrl = allPettyMoves
      .filter((m: any) => m.currency === "BRL")
      .reduce((sum: number, m: any) => sum + (m.type === "ingreso" ? Number(m.amount || 0) : -Number(m.amount || 0)), 0);

    const initialCash = Number(shiftData.initial_cash || 0);
    const initialCashArs = Number(shiftData.initial_cash_ars !== undefined ? shiftData.initial_cash_ars : initialCash);
    const initialCashBrl = Number(shiftData.initial_cash_brl || 0);
    const initialCashUsd = Number(shiftData.initial_cash_usd || 0);

    const expectedCash = initialCash + cashSales + cashIncomes - cashExpenses;
    const expectedCashArs = initialCashArs + cashSalesArs + cashIncomesArs - cashExpensesArs;
    const expectedCashBrl = Math.round((initialCashBrl + cashSalesBrl + cashIncomesBrl - cashExpensesBrl) * 100) / 100;
    const expectedCashUsd = initialCashUsd + cashSalesUsd;

    const actualCashArs = body.actualCashArs !== undefined ? Number(body.actualCashArs) : undefined;
    const actualCashBrl = body.actualCashBrl !== undefined ? Number(body.actualCashBrl) : undefined;
    const actualCashUsd = body.actualCashUsd !== undefined ? Number(body.actualCashUsd) : undefined;

    let actualCash = number(body.actualCash !== undefined ? body.actualCash : body.actual_cash, expectedCash);
    if (actualCashArs !== undefined || actualCashBrl !== undefined || actualCashUsd !== undefined) {
      const aArs = actualCashArs || 0;
      const aBrl = actualCashBrl || 0;
      const aUsd = actualCashUsd || 0;
      actualCash = Math.round(aArs + (aBrl * rateArs) + (aUsd * rateUsd * rateArs));
    }

    const difference = Math.round((actualCash - expectedCash) * 100) / 100;
    const withdrawnCash = Math.max(0, number(body.withdrawnCash !== undefined ? body.withdrawnCash : body.withdrawn_cash, 0));
    const retainedCash = Math.max(0, number(body.retainedCash !== undefined ? body.retainedCash : body.retained_cash, Math.max(0, actualCash - withdrawnCash)));

    const retainedCashArs = body.retainedCashArs !== undefined ? Number(body.retainedCashArs) : undefined;
    const retainedCashBrl = body.retainedCashBrl !== undefined ? Number(body.retainedCashBrl) : undefined;
    const retainedCashUsd = body.retainedCashUsd !== undefined ? Number(body.retainedCashUsd) : undefined;

    const withdrawnCashArs = body.withdrawnCashArs !== undefined ? Number(body.withdrawnCashArs) : undefined;
    const withdrawnCashBrl = body.withdrawnCashBrl !== undefined ? Number(body.withdrawnCashBrl) : undefined;
    const withdrawnCashUsd = body.withdrawnCashUsd !== undefined ? Number(body.withdrawnCashUsd) : undefined;

    const closingNotes = text(body.closingNotes || body.closing_notes, "");
    const cashierName = text(body.cashierName || body.cashier_name, "Administrador");

    const closedData: any = {
      status: "closed",
      closed_at: time,
      closed_by_name: cashierName,
      closed_by_id: body.cashierId ? String(body.cashierId) : null,
      cash_sales: cashSales,
      other_sales: otherSales,
      total_sales: cashSales + otherSales,
      sales_count: shiftSales.length,
      cash_incomes: cashIncomes,
      cash_incomes_ars: cashIncomesArs,
      cash_incomes_brl: cashIncomesBrl,
      other_incomes: otherIncomes,
      cash_expenses: cashExpenses,
      cash_expenses_ars: cashExpensesArs,
      cash_expenses_brl: cashExpensesBrl,
      debt_payments_cash: debtPaymentsCash,
      debt_payments_cash_ars: debtPaymentsCashArs,
      debt_payments_cash_brl: debtPaymentsCashBrl,
      debt_payments_other: debtPaymentsOther,
      debt_payments_total: debtPaymentsTotal,
      debt_payments_count: debtPaymentsCount,
      debt_payments_list: debtPaymentsList,
      expected_cash: expectedCash,
      actual_cash: actualCash,
      difference,
      withdrawn_cash: withdrawnCash,
      retained_cash: retainedCash,
      closing_notes: closingNotes,
      cash_sales_ars: cashSalesArs,
      cash_sales_brl: cashSalesBrl,
      cash_sales_usd: cashSalesUsd,
      expected_cash_ars: expectedCashArs,
      expected_cash_brl: expectedCashBrl,
      expected_cash_usd: expectedCashUsd,
      petty_cash_incomes_ars: pettyIncomesArs,
      petty_cash_expenses_ars: pettyExpensesArs,
      petty_cash_incomes_brl: pettyIncomesBrl,
      petty_cash_expenses_brl: pettyExpensesBrl,
      petty_cash_balance_ars: pettyBalanceArs,
      petty_cash_balance_brl: pettyBalanceBrl,
      petty_cash_count: shiftPettyMoves.length,
      updated_at: time,
    };

    if (actualCashArs !== undefined) closedData.actual_cash_ars = actualCashArs;
    if (actualCashBrl !== undefined) closedData.actual_cash_brl = actualCashBrl;
    if (actualCashUsd !== undefined) closedData.actual_cash_usd = actualCashUsd;

    if (retainedCashArs !== undefined) closedData.retained_cash_ars = retainedCashArs;
    if (retainedCashBrl !== undefined) closedData.retained_cash_brl = retainedCashBrl;
    if (retainedCashUsd !== undefined) closedData.retained_cash_usd = retainedCashUsd;

    if (withdrawnCashArs !== undefined) closedData.withdrawn_cash_ars = withdrawnCashArs;
    if (withdrawnCashBrl !== undefined) closedData.withdrawn_cash_brl = withdrawnCashBrl;
    if (withdrawnCashUsd !== undefined) closedData.withdrawn_cash_usd = withdrawnCashUsd;

    await updateDoc(shiftDocRef, closedData);

    // Si hubo retiro de dinero del cajón, registrar el egreso
    if (withdrawnCash > 0) {
      await addDoc(userCol("cashMovements", userId), {
        type: "egreso",
        category: "Retiro de Recaudación",
        amount: withdrawnCash,
        description: `Retiro por cierre de turno #${shiftData.shift_number} · Entregado a tesorería`,
        reference: `CIERRE-#${shiftData.shift_number}`,
        created_at: time,
      });
    }

    const store = await loadStore(userId);
    (store as any).closedShift = {
      id: shiftId,
      ...shiftData,
      ...closedData,
    };
    return store;
  } else if (action === "delete_cash_shift") {
    const shiftId = String(body.shiftId || body.id || "");
    if (!shiftId) throw new Error("ID de turno no provisto.");
    await deleteDoc(userDoc("cashShifts", shiftId, userId));
    const store = await loadStore(userId);
    (store as any).deletedId = shiftId;
    return store;
  } else if (action === "create_bank_account") {
    const name = text(body.name);
    if (!name) throw new Error("Ingresá el nombre o alias de la cuenta bancaria.");
    const bankName = text(body.bankName || body.bank_name, "Banco / Entidad");
    const accountType = text(body.accountType || body.account_type, "corriente");
    const accountNumber = text(body.accountNumber || body.account_number || body.cbu || body.alias, "");
    const initialBalance = number(body.initialBalance !== undefined ? body.initialBalance : body.balance, 0);
    const notes = text(body.notes, "");
    const time = now();

    const currency = body.currency === "BRL" ? "BRL" : "ARS";

    const accountRef = await addDoc(userCol("bankAccounts", userId), {
      name,
      bank_name: bankName,
      account_type: accountType,
      account_number: accountNumber,
      balance: initialBalance,
      initial_balance: initialBalance,
      currency,
      notes,
      created_at: time,
      updated_at: time,
    });

    if (initialBalance !== 0) {
      await addDoc(userCol("bankMovements", userId), {
        account_id: accountRef.id,
        account_name: name,
        type: initialBalance > 0 ? "ingreso" : "egreso",
        category: "Saldo inicial",
        amount: Math.abs(initialBalance),
        currency,
        balance_before: 0,
        balance_after: initialBalance,
        reference: "Apertura",
        description: `Saldo inicial registrado al crear cuenta ${name}`,
        created_at: time,
      });
    }

    const store = await loadStore(userId);
    (store as any).createdBankAccount = {
      id: accountRef.id,
      name,
      bank_name: bankName,
      account_type: accountType,
      balance: initialBalance,
      currency,
    };
    return store;
  } else if (action === "edit_bank_account") {
    const accountId = String(body.accountId || body.id || "").trim();
    if (!accountId) throw new Error("ID de cuenta bancaria no especificado.");
    const accountRef = userDoc("bankAccounts", accountId, userId);
    const existingSnap = await getDoc(accountRef);
    if (!existingSnap.exists()) throw new Error("La cuenta bancaria no existe.");
    const current = existingSnap.data() as any;

    const name = text(body.name, current.name);
    if (!name) throw new Error("El nombre de la cuenta no puede estar vacío.");

    await updateDoc(accountRef, {
      name,
      bank_name: body.bankName !== undefined ? text(body.bankName) : (body.bank_name !== undefined ? text(body.bank_name) : current.bank_name),
      account_type: body.accountType !== undefined ? text(body.accountType) : (body.account_type !== undefined ? text(body.account_type) : current.account_type),
      account_number: body.accountNumber !== undefined ? text(body.accountNumber) : (body.account_number !== undefined ? text(body.account_number) : (current.account_number || "")),
      currency: body.currency !== undefined ? (body.currency === "BRL" ? "BRL" : "ARS") : (current.currency || "ARS"),
      notes: body.notes !== undefined ? text(body.notes) : (current.notes || ""),
      updated_at: now(),
    });
  } else if (action === "delete_bank_account") {
    const accountId = String(body.accountId || body.id || "").trim();
    if (!accountId) throw new Error("ID de cuenta bancaria no especificado.");
    const accountRef = userDoc("bankAccounts", accountId, userId);
    await deleteDoc(accountRef);
  } else if (action === "create_category") {
    const name = text(body.name);
    if (!name) throw new Error("El nombre de la categoría es obligatorio.");
    const existing = withId(await getDocs(userCol("categories", userId)));
    if (existing.some((c: any) => String(c.name).toLowerCase() === name.toLowerCase())) {
      throw new Error(`La categoría "${name}" ya existe.`);
    }
    const catRef = await addDoc(userCol("categories", userId), {
      name,
      description: text(body.description, ""),
      created_at: now(),
      updated_at: now(),
    });
    const store = await loadStore(userId);
    (store as any).createdCategory = {
      id: catRef.id,
      name,
      description: text(body.description, ""),
    };
    return store;
  } else if (action === "edit_category") {
    const categoryId = String(body.categoryId || body.id || "").trim();
    if (!categoryId) throw new Error("ID de categoría no especificado.");
    const name = text(body.name);
    if (!name) throw new Error("El nombre de la categoría no puede estar vacío.");

    const catRef = userDoc("categories", categoryId, userId);
    const snap = await getDoc(catRef);
    if (!snap.exists()) throw new Error("La categoría no existe.");
    const current = snap.data() as any;

    const existing = withId(await getDocs(userCol("categories", userId)));
    if (existing.some((c: any) => String(c.id) !== categoryId && String(c.name).toLowerCase() === name.toLowerCase())) {
      throw new Error(`Ya existe otra categoría con el nombre "${name}".`);
    }

    await updateDoc(catRef, {
      name,
      description: body.description !== undefined ? text(body.description) : (current.description || ""),
      updated_at: now(),
    });

    // Si cambió el nombre, sincronizar productos que tengan la categoría vieja
    if (current.name && current.name !== name) {
      const prodsSnap = await getDocs(userCol("products", userId));
      const batch = writeBatch(database);
      let count = 0;
      prodsSnap.docs.forEach((docItem: any) => {
        if (docItem.data().category === current.name) {
          batch.update(docItem.ref, { category: name, updated_at: now() });
          count++;
        }
      });
      if (count > 0) {
        await batch.commit();
      }
    }
  } else if (action === "delete_category") {
    const categoryId = String(body.categoryId || body.id || "").trim();
    if (!categoryId) throw new Error("ID de categoría no especificado.");
    const catRef = userDoc("categories", categoryId, userId);
    await deleteDoc(catRef);
  } else if (action === "transfer_bank_balance") {
    const fromId = String(body.fromAccountId || "").trim();
    const toId = String(body.toAccountId || "").trim();
    const amount = number(body.amount, 0);
    const note = text(body.note || body.concept, "Transferencia entre cuentas");
    const reference = text(body.reference, "");

    if (!fromId || !toId) throw new Error("Debes seleccionar la cuenta de origen y destino.");
    if (fromId === toId) throw new Error("La cuenta de origen y destino no pueden ser la misma.");
    if (amount <= 0) throw new Error("El importe a transferir debe ser mayor a 0.");

    await runTransaction(database, async (transaction: any) => {
      const fromRef = userDoc("bankAccounts", fromId, userId);
      const toRef = userDoc("bankAccounts", toId, userId);

      const [fromSnap, toSnap] = await Promise.all([
        transaction.get(fromRef),
        transaction.get(toRef),
      ]);

      if (!fromSnap.exists()) throw new Error("La cuenta de origen no existe.");
      if (!toSnap.exists()) throw new Error("La cuenta de destino no existe.");

      const fromData = fromSnap.data() as any;
      const toData = toSnap.data() as any;

      const fromBalBefore = number(fromData.balance, 0);
      const toBalBefore = number(toData.balance, 0);

      if (fromBalBefore < amount) {
        throw new Error(`Saldo insuficiente en "${fromData.name}". Saldo disponible: ${fromBalBefore}`);
      }

      const fromCurr = fromData.currency || "BRL";
      const toCurr = toData.currency || "BRL";
      let toAmount = amount;

      if (body.destinationAmount !== undefined && Number(body.destinationAmount) > 0) {
        toAmount = Number(body.destinationAmount);
      } else if (fromCurr !== toCurr) {
        const rateArs = Math.max(0.0001, Number(body.exchangeRateArs || body.exchangeRate || 250));
        const rateUsd = Math.max(0.0001, Number(body.exchangeRateUsd || 5.70));
        if (fromCurr === "BRL" && toCurr === "ARS") toAmount = Math.round(amount * rateArs);
        else if (fromCurr === "ARS" && toCurr === "BRL") toAmount = Math.round((amount / rateArs) * 100) / 100;
        else if (fromCurr === "USD" && toCurr === "BRL") toAmount = Math.round((amount * rateUsd) * 100) / 100;
        else if (fromCurr === "BRL" && toCurr === "USD") toAmount = Math.round((amount / rateUsd) * 100) / 100;
        else if (fromCurr === "USD" && toCurr === "ARS") toAmount = Math.round(amount * rateUsd * rateArs);
        else if (fromCurr === "ARS" && toCurr === "USD") toAmount = Math.round(((amount / rateArs) / rateUsd) * 100) / 100;
      }

      const fromBalAfter = fromBalBefore - amount;
      const toBalAfter = toBalBefore + toAmount;
      const time = now();

      transaction.update(fromRef, { balance: fromBalAfter, updated_at: time });
      transaction.update(toRef, { balance: toBalAfter, updated_at: time });

      transaction.set(doc(userCol("bankMovements", userId)), {
        account_id: fromId,
        account_name: fromData.name,
        type: "egreso",
        category: "Transferencia enviada",
        amount,
        currency: fromCurr,
        balance_before: fromBalBefore,
        balance_after: fromBalAfter,
        destination_account_id: toId,
        destination_account_name: toData.name,
        reference: reference || `Hacia ${toData.name}`,
        description: note ? `${note} (hacia ${toData.name})` : `Transferencia a ${toData.name}`,
        created_at: time,
      });

      transaction.set(doc(userCol("bankMovements", userId)), {
        account_id: toId,
        account_name: toData.name,
        type: "ingreso",
        category: "Transferencia recibida",
        amount: toAmount,
        currency: toCurr,
        balance_before: toBalBefore,
        balance_after: toBalAfter,
        origin_account_id: fromId,
        origin_account_name: fromData.name,
        reference: reference || `Desde ${fromData.name}`,
        description: note ? `${note} (desde ${fromData.name})` : `Transferencia desde ${fromData.name}`,
        created_at: time,
      });
    });
  } else if (action === "save_settings") {
    const refSettings = userSettingsDoc(userId);
    const current = { ...defaultSettings, ...(await getDoc(refSettings)).data() };
    const map: any = {
      businessName: "business_name", branchName: "branch_name", taxId: "tax_id", email: "email", whatsapp: "whatsapp", logoUrl: "logo_url",
      phone: "phone", address: "address", receiptPrefix: "receipt_prefix", nextReceiptNumber: "next_receipt_number", defaultChannel: "default_channel",
      paymentMethods: "payment_methods", maxDiscountPercent: "max_discount_percent", roundingMode: "rounding_mode", wholesaleMinQty: "wholesale_min_qty",
      allowMixedSale: "allow_mixed_sale", wholesaleTerms: "wholesale_terms", lowStockAt: "low_stock_at", defaultSizes: "default_sizes",
      allowNegativeStock: "allow_negative_stock", barcodePrefix: "barcode_prefix", catalogDefaultPrice: "catalog_default_price",
      catalogInStockOnly: "catalog_in_stock_only", catalogShowBarcode: "catalog_show_barcode", catalogContact: "catalog_contact",
      catalogTerms: "catalog_terms", themeDefault: "theme_default", motionLevel: "motion_level", navDensity: "nav_density",
      scanSound: "scan_sound", cameraEnabled: "camera_enabled",
      currency: "currency",
      exchangeRateArs: "exchange_rate_ars",
      exchangeRateUsd: "exchange_rate_usd",
      exchangeRateBrl: "exchange_rate_brl",
      vatCondition: "vat_condition",
      posNumber: "pos_number",
      defaultVatRate: "default_vat_rate",
      pricesIncludeVat: "prices_include_vat",
      iibbNumber: "iibb_number",
      activityStartDate: "activity_start_date",
    };
    const changes: any = { updated_at: now() };
    for (const [source, target] of Object.entries(map) as Array<[string, string]>) {
      if (body[source] !== undefined) changes[target] = body[source];
    }
    // Sincronizar exchange_rate_brl y exchange_rate_ars por compatibilidad
    if (changes.exchange_rate_ars !== undefined && changes.exchange_rate_brl === undefined) {
      changes.exchange_rate_brl = changes.exchange_rate_ars;
    } else if (changes.exchange_rate_brl !== undefined && changes.exchange_rate_ars === undefined) {
      changes.exchange_rate_ars = changes.exchange_rate_brl;
    }
    for (const key of ["allow_mixed_sale", "allow_negative_stock", "catalog_in_stock_only", "catalog_show_barcode", "scan_sound", "camera_enabled", "prices_include_vat"]) {
      if (changes[key] !== undefined) changes[key] = bool(changes[key]);
    }
    for (const key of ["next_receipt_number", "max_discount_percent", "wholesale_min_qty", "low_stock_at", "exchange_rate_brl", "exchange_rate_ars", "exchange_rate_usd", "default_vat_rate"]) {
      if (changes[key] !== undefined) changes[key] = number(changes[key]);
    }
    changes.receipt_prefix = changes.receipt_prefix === undefined ? current.receipt_prefix : text(changes.receipt_prefix, "X").toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 8) || "X";
    await updateDoc(refSettings, changes);
  } else if (action === "create_sale" || action === "confirm_store_order_as_sale") {
    if (action === "confirm_store_order_as_sale") {
      const orderId = String(body.orderId || body.order_id || "").trim();
      if (!orderId) throw new Error("ID de pedido no especificado.");
      const orderRef = userDoc("orders", orderId, userId);
      const orderSnap = await getDoc(orderRef);
      if (!orderSnap.exists()) throw new Error("El pedido web no existe o fue eliminado.");
      const orderData = orderSnap.data() as any;
      if (orderData.convertedToSaleId) {
        throw new Error(`Este pedido ya fue confirmado y facturado previamente (${orderData.saleReceiptNo || ""}).`);
      }

      const prodsSnap = await getDocs(userCol("products", userId));
      const allProducts = withId(prodsSnap);
      const itemsToSell: any[] = [];

      for (const item of (orderData.items || [])) {
        let prod = allProducts.find((p: any) =>
          (item.productId !== undefined && String(p.id) === String(item.productId)) ||
          (item.name && p.name && p.name.trim().toLowerCase() === String(item.name).trim().toLowerCase())
        );
        if (!prod && allProducts.length > 0) {
          prod = allProducts[0];
        }
        if (!prod) throw new Error(`No se encontró el producto ${item.name} en el inventario.`);

        let variant: any = null;
        if (item.variantId) {
          variant = (prod.variants || []).find((v: any) => String(v.id) === String(item.variantId));
        }
        if (!variant && item.size) {
          variant = (prod.variants || []).find((v: any) => String(v.size) === String(item.size));
        }
        if (!variant && (prod.variants || []).length > 0) {
          variant = prod.variants[0];
        }
        if (!variant) {
          variant = { id: `${prod.id}-std`, size: item.size || "Estándar", stock: 999 };
        }

        const qty = Math.max(1, Number(item.qty || item.quantity || 1));
        const unitPrice = Number(item.price || item.unitPrice || 0);

        itemsToSell.push({
          productId: prod.id,
          variantId: variant.id,
          name: item.name || prod.name,
          size: item.size || variant.size || "Estándar",
          quantity: qty,
          unitPrice: unitPrice,
        });
      }

      let customerId = "";
      const cleanOrderPhone = String(orderData.customerPhone || "").replace(/[^0-9]/g, "");
      const custsSnap = await getDocs(userCol("customers", userId));
      const allCustomers = withId(custsSnap);
      const matchedCustomer = allCustomers.find((c: any) =>
        (cleanOrderPhone && c.phone && String(c.phone).replace(/[^0-9]/g, "") === cleanOrderPhone) ||
        (c.name && orderData.customerName && c.name.trim().toLowerCase() === String(orderData.customerName).trim().toLowerCase())
      );

      if (matchedCustomer) {
        customerId = matchedCustomer.id;
      } else if (orderData.customerName && orderData.customerName.trim()) {
        const newCustRef = await addDoc(userCol("customers", userId), {
          name: orderData.customerName.trim(),
          phone: orderData.customerPhone || "",
          address: orderData.customerAddress || "",
          city: "",
          type: orderData.channel === "mayorista" ? "mayorista" : "minorista",
          balance: 0,
          credit_limit: 0,
          created_at: now(),
          source: "tienda_online",
        });
        customerId = newCustRef.id;
      }

      body = {
        ...body,
        items: itemsToSell,
        channel: "online",
        orderId: orderId,
        orderNumber: orderData.orderNumber,
        customerId: customerId,
        paymentMethod: body.paymentMethod || "Transferencia",
        bankAccountId: body.bankAccountId || "",
        paidAmount: body.paidAmount !== undefined ? Number(body.paidAmount) : Number(orderData.totalAmount || 0),
        currency: "ARS",
        invoiceType: body.invoiceType || "X",
      };
    }

    const items = Array.isArray(body.items) ? body.items : [];
    if (!items.length) throw new Error("La venta no tiene productos.");
    const bankAccountId = String(body.bankAccountId || "").trim();
    const customerId = String(body.customerId || "").trim();

    // Obtener turno de caja activo para asociar la venta
    const openShiftsSnap = await getDocs(query(userCol("cashShifts", userId), orderBy("opened_at", "desc"), limit(5)));
    const activeOpenShift = withId(openShiftsSnap).find((s: any) => s.status === "open");

    let createdSaleData: any = null;
    let deltaResult: any = null;
    await runTransaction(database, async (transaction: any) => {
      const settingsRef = userSettingsDoc(userId);
      const uniqueIds: string[] = Array.from(new Set<string>(items.map((item: any) => String(item.productId))));
      const productRefs = uniqueIds.map(id => userDoc("products", id, userId));
      const customerRef = customerId ? userDoc("customers", customerId, userId) : null;
      const bankAccountRef = bankAccountId ? userDoc("bankAccounts", bankAccountId, userId) : null;
      const splitBrlBankId = String(body.splitBrlBankAccountId || "");
      const splitBrlBankRef = (body.isSplitPayment && splitBrlBankId && splitBrlBankId !== bankAccountId)
        ? userDoc("bankAccounts", splitBrlBankId, userId)
        : null;

      const [settingsSnapshot, bankAccountSnapshot, splitBrlBankSnapshot, customerSnapshot, ...productSnapshots] = await Promise.all([
        transaction.get(settingsRef),
        bankAccountRef ? transaction.get(bankAccountRef) : null,
        splitBrlBankRef ? transaction.get(splitBrlBankRef) : null,
        customerRef ? transaction.get(customerRef) : null,
        ...productRefs.map(item => transaction.get(item)),
      ]);

      let bankAccountData: any = null;
      let bankAccountName = "Caja general";
      if (bankAccountSnapshot && bankAccountSnapshot.exists()) {
        bankAccountData = bankAccountSnapshot.data() as any;
        bankAccountName = bankAccountData.name || "Cuenta Bancaria";
      }

      let splitBrlBankData: any = null;
      let splitBrlBankName = "Caja general";
      if (splitBrlBankSnapshot && splitBrlBankSnapshot.exists()) {
        splitBrlBankData = splitBrlBankSnapshot.data() as any;
        splitBrlBankName = splitBrlBankData.name || "Cuenta Bancaria";
      } else if (splitBrlBankId && splitBrlBankId === bankAccountId && bankAccountData) {
        splitBrlBankData = bankAccountData;
        splitBrlBankName = bankAccountName;
      }

      let customerData: any = null;
      let customerName = "Consumidor final";
      if (customerSnapshot && customerSnapshot.exists()) {
        customerData = customerSnapshot.data() as any;
        customerName = customerData.name || "Cliente";
      }

      const settings = { ...defaultSettings, ...settingsSnapshot.data() };
      const products = new Map(productSnapshots.map(snapshot => [snapshot.id, { ...snapshot.data(), id: snapshot.id }]));
      let subtotal = 0;
      const checked: any[] = [];

      for (const item of items) {
        const product: any = products.get(String(item.productId));
        const variant = product?.variants?.find((entry: any) => String(entry.id) === String(item.variantId));
        const quantity = Math.max(1, Number(item.quantity) || 1);
        if (!product || !variant || (!settings.allow_negative_stock && Number(variant.stock) < quantity)) {
          throw new Error("Stock insuficiente para uno de los talles.");
        }
        const unitPrice = Number(item.unitPrice) || 0;
        subtotal += unitPrice * quantity;
        checked.push({ ...item, product, variant, quantity, unitPrice });
      }

      if (body.channel === "mayorista") {
        const minimum = Number(settings.wholesale_min_qty) || 0;
        if (minimum > 1) {
          const perProduct = new Map<string, number>();
          checked.forEach(item => perProduct.set(item.product.id, (perProduct.get(item.product.id) || 0) + item.quantity));
          const qualifies = settings.allow_mixed_sale ? checked.reduce((sum, item) => sum + item.quantity, 0) >= minimum : [...perProduct.values()].every(value => value >= minimum);
          if (!qualifies) throw new Error(`La venta mayorista requiere al menos ${minimum} pares${settings.allow_mixed_sale ? " en total" : " por modelo"}.`);
        }
      }

      const discount = Math.max(0, Number(body.discount) || 0);
      const maxDiscountPercent = Number(settings.max_discount_percent) || 0;
      const maxDiscount = subtotal * (Math.min(100, maxDiscountPercent) / 100);
      if (maxDiscountPercent > 0 && discount > maxDiscount + 0.01) {
        throw new Error(`El descuento supera el máximo permitido de ${maxDiscountPercent}%.`);
      }

      const additionalCharge = Math.max(0, Number(body.additionalCharge || body.additional_charge || body.surcharge) || 0);
      const additionalChargeDescription = text(body.additionalChargeDescription || body.additional_charge_description || body.surchargeNote || "");
      const discountPercent = Number(body.discountPercent || body.discount_percent) || (subtotal > 0 ? (discount / subtotal) * 100 : 0);

      const applyVat = body.applyVat !== undefined ? Boolean(body.applyVat) : (body.apply_vat !== undefined ? Boolean(body.apply_vat) : false);
      const selectedVatRate = applyVat ? Number(body.vatRate !== undefined ? body.vatRate : (settings.default_vat_rate !== undefined ? settings.default_vat_rate : 21)) : 0;
      const taxableBase = Math.max(0, subtotal - discount);
      const calculatedVatAmount = applyVat
        ? (body.vatAmount !== undefined ? Number(body.vatAmount) : Math.round((taxableBase * (selectedVatRate / 100)) * 100) / 100)
        : 0;

      let total = Math.max(0, taxableBase + additionalCharge + calculatedVatAmount);
      const rounding = settings.rounding_mode === "100" ? 100 : settings.rounding_mode === "10" ? 10 : 0;
      if (rounding) total = Math.round(total / rounding) * rounding;

      const baseCurrency = (settings.currency || "ARS").toUpperCase();
      const saleCurrency = ["BRL", "ARS", "USD"].includes(String(body.currency || "").toUpperCase())
        ? String(body.currency).toUpperCase()
        : baseCurrency;

      const rateArs = Math.max(0.0001, Number(body.exchangeRateArs || settings.exchange_rate_ars || settings.exchange_rate_brl || 250));
      const rateUsd = Math.max(0.0001, Number(body.exchangeRateUsd || settings.exchange_rate_usd || 5.70));

      let totalArs = 0;
      let totalBrl = 0;
      let totalUsd = 0;
      let subtotalArs = 0;
      let subtotalBrl = 0;
      let subtotalUsd = 0;
      let discountArs = 0;
      let discountBrl = 0;
      let discountUsd = 0;
      let additionalChargeArs = 0;
      let additionalChargeBrl = 0;
      let additionalChargeUsd = 0;

      if (baseCurrency === "BRL") {
        totalBrl = total;
        totalArs = Math.round(total * rateArs);
        totalUsd = Math.round((total / rateUsd) * 100) / 100;

        subtotalBrl = subtotal;
        subtotalArs = Math.round(subtotal * rateArs);
        subtotalUsd = Math.round((subtotal / rateUsd) * 100) / 100;

        discountBrl = discount;
        discountArs = Math.round(discount * rateArs);
        discountUsd = Math.round((discount / rateUsd) * 100) / 100;

        additionalChargeBrl = additionalCharge;
        additionalChargeArs = Math.round(additionalCharge * rateArs);
        additionalChargeUsd = Math.round((additionalCharge / rateUsd) * 100) / 100;
      } else {
        // Base es ARS (predeterminada)
        totalArs = total;
        totalBrl = Math.round((total / rateArs) * 100) / 100;
        totalUsd = Math.round((totalBrl / rateUsd) * 100) / 100;

        subtotalArs = subtotal;
        subtotalBrl = Math.round((subtotal / rateArs) * 100) / 100;
        subtotalUsd = Math.round((subtotalBrl / rateUsd) * 100) / 100;

        discountArs = discount;
        discountBrl = Math.round((discount / rateArs) * 100) / 100;
        discountUsd = Math.round((discountBrl / rateUsd) * 100) / 100;

        additionalChargeArs = additionalCharge;
        additionalChargeBrl = Math.round((additionalCharge / rateArs) * 100) / 100;
        additionalChargeUsd = Math.round((additionalChargeBrl / rateUsd) * 100) / 100;
      }

      const isSplitPayment = Boolean(body.isSplitPayment);
      const isSplitArsPayment = Boolean(body.isSplitArsPayment) || (isSplitPayment && Number(body.splitCashArs || 0) > 0 && Number(body.splitTransferArs || 0) > 0);
      const isSplitBrlPixPayment = Boolean(body.isSplitBrlPixPayment) || (isSplitPayment && Number(body.splitCashBrl || 0) > 0 && Number(body.splitPixBrl || 0) > 0);
      const splitCashBrl = isSplitBrlPixPayment ? Math.max(0, Math.round((Number(body.splitCashBrl) || 0) * 100) / 100) : 0;
      const splitPixBrl = isSplitBrlPixPayment ? Math.max(0, Math.round((Number(body.splitPixBrl) || 0) * 100) / 100) : 0;
      const splitCashArs = isSplitArsPayment ? Math.max(0, Number(body.splitCashArs) || 0) : 0;
      const splitTransferArs = isSplitArsPayment ? Math.max(0, Number(body.splitTransferArs) || 0) : 0;
      const splitTransferMethod = isSplitArsPayment ? text(body.splitTransferMethod, "Transferencia") : "Transferencia";
      const splitArs = isSplitPayment && !isSplitArsPayment && !isSplitBrlPixPayment ? Math.max(0, Number(body.splitArs) || 0) : 0;
      const splitBrl = isSplitPayment && !isSplitArsPayment && !isSplitBrlPixPayment ? Math.max(0, Math.round((Number(body.splitBrl) || 0) * 100) / 100) : 0;
      const splitArsMethod = isSplitPayment && !isSplitArsPayment && !isSplitBrlPixPayment ? text(body.splitArsMethod || body.paymentMethod, "Efectivo") : "";
      const splitBrlMethod = isSplitPayment && !isSplitArsPayment && !isSplitBrlPixPayment ? text(body.splitBrlMethod || body.paymentMethod, "Efectivo") : "";

      let paidAmountBrl = 0;
      let pendingAmountBrl = 0;
      let paidAmountArs = 0;
      let pendingAmountArs = 0;
      let paidAmountUsd = 0;
      let pendingAmountUsd = 0;

      if (isSplitBrlPixPayment) {
        paidAmountBrl = Math.min(totalBrl, splitCashBrl + splitPixBrl);
        pendingAmountBrl = Math.max(0, Math.round((totalBrl - paidAmountBrl) * 100) / 100);
        paidAmountArs = Math.round(paidAmountBrl * rateArs);
        pendingAmountArs = Math.round(pendingAmountBrl * rateArs);
        paidAmountUsd = Math.round((paidAmountBrl / rateUsd) * 100) / 100;
        pendingAmountUsd = Math.round((pendingAmountBrl / rateUsd) * 100) / 100;
      } else if (isSplitArsPayment) {
        paidAmountArs = Math.min(totalArs, splitCashArs + splitTransferArs);
        pendingAmountArs = Math.max(0, totalArs - paidAmountArs);
        paidAmountBrl = Math.round((paidAmountArs / rateArs) * 100) / 100;
        pendingAmountBrl = Math.round((pendingAmountArs / rateArs) * 100) / 100;
        paidAmountUsd = Math.round((paidAmountBrl / rateUsd) * 100) / 100;
        pendingAmountUsd = Math.round((pendingAmountBrl / rateUsd) * 100) / 100;
      } else if (isSplitPayment) {
        const rawSplitEquivArs = Math.round(splitArs + (splitBrl * rateArs));
        // Tolerancia de redondeo hasta $2 cuando el tramo BRL tiene centavos al cubrir el total exacto
        const isCoveredWithRounding = (splitArs > 0 || splitBrl > 0) && Math.abs(rawSplitEquivArs - totalArs) <= 2 && rawSplitEquivArs >= totalArs - 2;
        paidAmountArs = isCoveredWithRounding ? totalArs : Math.max(0, Math.min(totalArs, rawSplitEquivArs));
        pendingAmountArs = Math.max(0, totalArs - paidAmountArs);
        paidAmountBrl = Math.round((paidAmountArs / rateArs) * 100) / 100;
        pendingAmountBrl = Math.round((pendingAmountArs / rateArs) * 100) / 100;
        paidAmountUsd = Math.round((paidAmountBrl / rateUsd) * 100) / 100;
        pendingAmountUsd = Math.round((pendingAmountBrl / rateUsd) * 100) / 100;
      } else if (saleCurrency === "ARS") {
        const rawPaid = body.paidAmountArs !== undefined ? Number(body.paidAmountArs) : (body.paidAmount !== undefined ? Number(body.paidAmount) : totalArs);
        paidAmountArs = Math.max(0, Math.min(totalArs, isNaN(rawPaid) ? totalArs : rawPaid));
        pendingAmountArs = Math.max(0, totalArs - paidAmountArs);
        paidAmountBrl = Math.round((paidAmountArs / rateArs) * 100) / 100;
        pendingAmountBrl = Math.round((pendingAmountArs / rateArs) * 100) / 100;
        paidAmountUsd = Math.round((paidAmountBrl / rateUsd) * 100) / 100;
        pendingAmountUsd = Math.round((pendingAmountBrl / rateUsd) * 100) / 100;
      } else if (saleCurrency === "BRL") {
        const rawPaid = body.paidAmountBrl !== undefined ? Number(body.paidAmountBrl) : (body.paidAmount !== undefined ? Number(body.paidAmount) : totalBrl);
        paidAmountBrl = Math.max(0, Math.min(totalBrl, isNaN(rawPaid) ? totalBrl : rawPaid));
        pendingAmountBrl = Math.max(0, Math.round((totalBrl - paidAmountBrl) * 100) / 100);
        paidAmountArs = Math.round(paidAmountBrl * rateArs);
        pendingAmountArs = Math.round(pendingAmountBrl * rateArs);
        paidAmountUsd = Math.round((paidAmountBrl / rateUsd) * 100) / 100;
        pendingAmountUsd = Math.round((pendingAmountBrl / rateUsd) * 100) / 100;
      } else {
        const rawPaid = body.paidAmountUsd !== undefined ? Number(body.paidAmountUsd) : (body.paidAmount !== undefined ? Number(body.paidAmount) : totalUsd);
        paidAmountUsd = Math.max(0, Math.min(totalUsd, isNaN(rawPaid) ? totalUsd : rawPaid));
        pendingAmountUsd = Math.max(0, Math.round((totalUsd - paidAmountUsd) * 100) / 100);
        paidAmountBrl = Math.round((paidAmountUsd * rateUsd) * 100) / 100;
        pendingAmountBrl = Math.round((pendingAmountUsd * rateUsd) * 100) / 100;
        paidAmountArs = Math.round(paidAmountBrl * rateArs);
        pendingAmountArs = Math.round(pendingAmountBrl * rateArs);
      }

      const paidAmount = saleCurrency === "BRL" ? paidAmountBrl : (saleCurrency === "ARS" ? paidAmountArs : paidAmountUsd);
      const pendingAmount = saleCurrency === "BRL" ? pendingAmountBrl : (saleCurrency === "ARS" ? pendingAmountArs : pendingAmountUsd);

      const saleStatus: "pagada" | "pago_parcial" | "con_deuda" =
        pendingAmount === 0 ? "pagada" : paidAmount > 0 ? "pago_parcial" : "con_deuda";

      const receiptNumber = Math.max(1, Number(settings.next_receipt_number) || 1);
      const sellerVatCondition = settings.vat_condition || "responsable_inscripto";
      const customerVatCondition = customerData?.vat_condition || (customerData?.type === "mayorista" ? "Responsable Inscripto" : "Consumidor Final");
      const customerDocType = customerData?.document_type || (customerData?.document && customerData.document.replace(/[^0-9]/g, "").length === 11 ? "CUIT" : "DNI");

      // Determinar letra del comprobante (A, B, C, X)
      let invoiceLetter = text(body.invoiceType || body.invoice_type || "").toUpperCase();
      if (!invoiceLetter || !["A", "B", "C", "X"].includes(invoiceLetter)) {
        if (sellerVatCondition === "responsable_inscripto") {
          invoiceLetter = customerVatCondition === "Responsable Inscripto" ? "A" : "B";
        } else if (sellerVatCondition === "monotributo") {
          invoiceLetter = "C";
        } else {
          invoiceLetter = text(settings.receipt_prefix || "X", "X").toUpperCase();
        }
      }
      const posNumber = String(settings.pos_number || "0001").padStart(4, "0");
      const receiptNo = `${invoiceLetter}-${posNumber}-${String(receiptNumber).padStart(8, "0")}`;
      const createdAt = now();

      for (const productRef of productRefs) {
        const product: any = products.get(productRef.id);
        const productItems = checked.filter(item => item.product.id === productRef.id);
        const variants = product.variants.map((variant: any) => {
          const sold = productItems.filter(item => String(item.variant.id) === String(variant.id)).reduce((sum, item) => sum + item.quantity, 0);
          return sold ? { ...variant, stock: Number(variant.stock) - sold } : variant;
        });
        transaction.update(productRef, { variants });
      }

      const saleRef = doc(userCol("sales", userId));

      // Cálculos de IVA por cada ítem y acumulación
      const totalNetAmount = taxableBase;
      const totalVatAmount = calculatedVatAmount;
      let vatAmount21 = 0;
      let vatAmount105 = 0;
      let vatAmount27 = 0;
      let exemptAmount = 0;

      if (applyVat) {
        if (selectedVatRate === 21) vatAmount21 = calculatedVatAmount;
        else if (selectedVatRate === 10.5) vatAmount105 = calculatedVatAmount;
        else if (selectedVatRate === 27) vatAmount27 = calculatedVatAmount;
        else vatAmount21 = calculatedVatAmount;
      } else {
        exemptAmount = taxableBase;
      }

      const itemsDetailed = checked.map(item => {
        const itemGrossTotal = item.quantity * item.unitPrice;
        const itemVatRate = applyVat ? selectedVatRate : 0;
        const itemVat = applyVat ? Math.round((itemGrossTotal * (itemVatRate / 100)) * 100) / 100 : 0;
        const netUnitPrice = item.unitPrice;
        const netTotal = itemGrossTotal;

        const totalArs = itemGrossTotal + itemVat;
        const totalBrl = Math.round((totalArs / rateArs) * 100) / 100;
        const totalUsd = Math.round((totalBrl / rateUsd) * 100) / 100;

        const unitPriceArs = item.unitPrice;
        const unitPriceBrl = Math.round((unitPriceArs / rateArs) * 100) / 100;
        const unitPriceUsd = Math.round((unitPriceBrl / rateUsd) * 100) / 100;

        return {
          product_id: item.product.id,
          variant_id: item.variant.id,
          name: item.product.name,
          brand: item.product.brand || "",
          sku: item.product.sku || "",
          size: item.variant.size,
          quantity: item.quantity,
          unit_price: item.unitPrice,
          total: totalArs,
          unit_price_ars: unitPriceArs,
          unit_price_brl: unitPriceBrl,
          unit_price_usd: unitPriceUsd,
          total_ars: totalArs,
          total_brl: totalBrl,
          total_usd: totalUsd,
          vat_rate: itemVatRate,
          net_unit_price: netUnitPrice,
          net_total: netTotal,
          vat_amount: itemVat,
          image_url: item.product.image_url || (Array.isArray(item.product.images) && item.product.images[0]) || "",
        };
      });

      const arsIsCash = isSplitPayment ? splitArsMethod.toLowerCase().includes("efectivo") : String(body.paymentMethod || "Efectivo").toLowerCase().includes("efectivo");
      const brlIsCash = isSplitPayment ? splitBrlMethod.toLowerCase().includes("efectivo") : String(body.paymentMethod || "Efectivo").toLowerCase().includes("efectivo");
      const effectivePaymentMethod = isSplitBrlPixPayment
        ? "Mixto (Efectivo + PIX)"
        : isSplitArsPayment
        ? `Mixto (Efectivo + ${splitTransferMethod})`
        : isSplitPayment
        ? ((arsIsCash && brlIsCash)
          ? "Mixto · Efectivo (ARS + BRL)"
          : `Mixto (${splitArsMethod} ARS + ${splitBrlMethod} BRL)`)
        : text(body.paymentMethod, "Efectivo");

      createdSaleData = {
        id: saleRef.id,
        receipt_no: receiptNo,
        invoice_type: invoiceLetter,
        invoice_letter: invoiceLetter,
        pos_number: posNumber,
        seller_tax_id: settings.tax_id || "",
        seller_vat_condition: sellerVatCondition,
        seller_iibb: settings.iibb_number || "",
        customer_id: customerId,
        customer_name: customerName,
        customer_document_type: customerDocType,
        customer_document: customerData?.document || "",
        customer_vat_condition: customerVatCondition,
        customer_phone: customerData?.phone || "",
        customer_address: customerData?.address || "",
        customer_city: customerData?.city || "",
        customer_type: customerData?.type || (body.channel === "minorista" ? "minorista" : "mayorista"),
        channel: body.channel || "minorista",
        apply_vat: applyVat,
        vat_rate: applyVat ? selectedVatRate : 0,
        vat_charge: calculatedVatAmount,
        subtotal: saleCurrency === "ARS" ? subtotalArs : (saleCurrency === "USD" ? subtotalUsd : subtotalBrl),
        subtotal_ars: subtotalArs,
        subtotal_brl: subtotalBrl,
        subtotal_usd: subtotalUsd,
        discount: saleCurrency === "ARS" ? discountArs : (saleCurrency === "USD" ? discountUsd : discountBrl),
        discount_ars: discountArs,
        discount_brl: discountBrl,
        discount_usd: discountUsd,
        discount_percent: Math.round(discountPercent * 100) / 100,
        additional_charge: saleCurrency === "ARS" ? additionalChargeArs : (saleCurrency === "USD" ? additionalChargeUsd : additionalChargeBrl),
        additional_charge_ars: additionalChargeArs,
        additional_charge_brl: additionalChargeBrl,
        additional_charge_usd: additionalChargeUsd,
        additional_charge_description: additionalChargeDescription,
        currency: saleCurrency,
        exchange_rate: rateArs,
        exchange_rate_ars: rateArs,
        exchange_rate_usd: rateUsd,
        is_split_payment: isSplitPayment || isSplitArsPayment || isSplitBrlPixPayment,
        is_split_ars_payment: isSplitArsPayment,
        is_split_brl_pix_payment: isSplitBrlPixPayment,
        split_type: isSplitBrlPixPayment ? "brl_pix_mixed" : (isSplitArsPayment ? "ars_mixed" : (isSplitPayment ? "currency_mixed" : "single")),
        split_cash_brl: isSplitBrlPixPayment ? splitCashBrl : 0,
        split_pix_brl: isSplitBrlPixPayment ? splitPixBrl : 0,
        split_cash_ars: isSplitArsPayment ? splitCashArs : 0,
        split_transfer_ars: isSplitArsPayment ? splitTransferArs : 0,
        split_transfer_method: isSplitArsPayment ? splitTransferMethod : "",
        split_ars: isSplitPayment ? splitArs : (isSplitArsPayment ? splitCashArs : 0),
        split_brl: isSplitPayment ? splitBrl : (isSplitBrlPixPayment ? splitCashBrl + splitPixBrl : 0),
        split_ars_method: isSplitPayment ? splitArsMethod : (isSplitArsPayment ? "Efectivo" : ""),
        split_brl_method: isSplitPayment ? splitBrlMethod : (isSplitBrlPixPayment ? "Mixto (Efectivo + PIX)" : ""),
        total_brl: totalBrl,
        paid_amount_brl: paidAmountBrl,
        pending_amount_brl: pendingAmountBrl,
        debt_amount_brl: pendingAmountBrl,
        total_ars: totalArs,
        paid_amount_ars: paidAmountArs,
        pending_amount_ars: pendingAmountArs,
        total_usd: totalUsd,
        paid_amount_usd: paidAmountUsd,
        pending_amount_usd: pendingAmountUsd,
        total: saleCurrency === "ARS" ? totalArs : (saleCurrency === "USD" ? totalUsd : totalBrl),
        net_amount: Math.round(totalNetAmount * 100) / 100,
        vat_amount: Math.round(totalVatAmount * 100) / 100,
        vat_amount_21: Math.round(vatAmount21 * 100) / 100,
        vat_amount_105: Math.round(vatAmount105 * 100) / 100,
        vat_amount_27: Math.round(vatAmount27 * 100) / 100,
        exempt_amount: Math.round(exemptAmount * 100) / 100,
        paid_amount: paidAmount,
        debt_amount: pendingAmount,
        pending_amount: pendingAmount,
        payment_method: effectivePaymentMethod,
        bank_account_id: bankAccountId,
        bank_account_name: bankAccountName,
        cashier_id: body.cashierId ? String(body.cashierId) : null,
        cashier_name: body.cashierName ? String(body.cashierName) : "Administrador",
        status: saleStatus,
        shift_id: activeOpenShift ? activeOpenShift.id : null,
        shift_number: activeOpenShift ? activeOpenShift.shift_number : null,
        order_id: body.orderId || null,
        order_number: body.orderNumber || null,
        created_at: createdAt,
        items: itemsDetailed,
      };

      transaction.set(saleRef, createdSaleData);

      if (body.orderId) {
        const orderRef = userDoc("orders", String(body.orderId), userId);
        transaction.update(orderRef, {
          status: "confirmado",
          convertedToSaleId: saleRef.id,
          saleReceiptNo: receiptNo,
          sale_id: saleRef.id,
          updatedAt: createdAt,
          updated_at: createdAt,
        });
      }

      checked.forEach(item => transaction.set(doc(userCol("stockMovements", userId)), {
        product_id: item.product.id,
        variant_id: item.variant.id,
        product_name: item.product.name,
        size: item.variant.size,
        type: "venta",
        quantity: -item.quantity,
        note: receiptNo + (body.orderNumber ? ` · ${body.orderNumber}` : ""),
        created_at: createdAt,
      }));

      const isOnline = body.channel === "online";
      const isCashPayment = (isSplitArsPayment || isSplitBrlPixPayment) ? false : (isSplitPayment ? (arsIsCash && brlIsCash) : String(body.paymentMethod || "Efectivo").toLowerCase().includes("efectivo"));
      const effectiveCashAmount = saleCurrency === "ARS" ? paidAmountArs : (saleCurrency === "BRL" ? paidAmountBrl : paidAmountUsd);

      let depositAmount = 0;
      let splitArsDeposit = 0;
      let splitBrlDeposit = 0;

      if (isSplitBrlPixPayment) {
        // 1) Tramo Efectivo en Reales (R$ BRL) -> ingresa al cajón de mostrador
        if (splitCashBrl > 0) {
          transaction.set(doc(userCol("cashMovements", userId)), {
            type: "ingreso",
            category: "Venta",
            amount: Math.round(splitCashBrl * rateArs),
            amount_brl: splitCashBrl,
            currency: "BRL",
            amount_currency: splitCashBrl,
            payment_method: "Efectivo",
            is_cash: true,
            shift_id: activeOpenShift ? activeOpenShift.id : null,
            shift_number: activeOpenShift ? activeOpenShift.shift_number : null,
            description: `Venta mixta ${receiptNo} · Tramo Efectivo (R$ BRL)`,
            reference: receiptNo,
            sale_id: saleRef.id,
            created_at: createdAt,
          });
        }

        // 2) Tramo PIX en Reales (R$ BRL) -> ingresa a la cuenta bancaria BRL
        if (splitPixBrl > 0) {
          if (bankAccountRef && bankAccountData) {
            const prevAccBal = number(bankAccountData.balance, 0);
            const amtToAcc = bankAccountData.currency === "ARS" ? Math.round(splitPixBrl * rateArs) : splitPixBrl;
            const nextAccBal = prevAccBal + amtToAcc;
            transaction.update(bankAccountRef, { balance: nextAccBal, updated_at: createdAt });
            splitBrlDeposit = amtToAcc;
            transaction.set(doc(userCol("bankMovements", userId)), {
              account_id: bankAccountId,
              account_name: bankAccountName,
              type: "ingreso",
              category: "Venta",
              amount: amtToAcc,
              currency: bankAccountData.currency || "BRL",
              exchange_rate: bankAccountData.currency === "ARS" ? rateArs : 1,
              balance_before: prevAccBal,
              balance_after: nextAccBal,
              reference: receiptNo,
              sale_id: saleRef.id,
              description: `Venta mixta ${receiptNo} · Tramo PIX (R$ BRL)`,
              created_at: createdAt,
            });
          }
          // Asentar en el libro de caja con is_cash: false
          transaction.set(doc(userCol("cashMovements", userId)), {
            type: "ingreso",
            category: "Venta",
            amount: Math.round(splitPixBrl * rateArs),
            amount_brl: splitPixBrl,
            currency: "BRL",
            amount_currency: splitPixBrl,
            payment_method: "PIX",
            is_cash: false,
            bank_account_id: bankAccountId || null,
            bank_account_name: bankAccountName || null,
            shift_id: activeOpenShift ? activeOpenShift.id : null,
            shift_number: activeOpenShift ? activeOpenShift.shift_number : null,
            description: `Venta mixta ${receiptNo} · Tramo PIX (R$ BRL)`,
            reference: receiptNo,
            sale_id: saleRef.id,
            created_at: createdAt,
          });
        }
      } else if (isSplitArsPayment) {
        // 1) Tramo Efectivo en Pesos ($ ARS) -> ingresa al cajón de mostrador
        if (splitCashArs > 0) {
          transaction.set(doc(userCol("cashMovements", userId)), {
            type: "ingreso",
            category: "Venta",
            amount: splitCashArs,
            currency: "ARS",
            amount_currency: splitCashArs,
            payment_method: "Efectivo",
            is_cash: true,
            shift_id: activeOpenShift ? activeOpenShift.id : null,
            shift_number: activeOpenShift ? activeOpenShift.shift_number : null,
            description: `Venta mixta ${receiptNo} · Tramo Efectivo ($ ARS)`,
            reference: receiptNo,
            sale_id: saleRef.id,
            created_at: createdAt,
          });
        }

        // 2) Tramo Transferencia en Pesos ($ ARS) -> ingresa a la cuenta bancaria
        if (splitTransferArs > 0) {
          if (bankAccountRef && bankAccountData) {
            const prevAccBal = number(bankAccountData.balance, 0);
            const amtToAcc = bankAccountData.currency === "BRL" ? Math.round((splitTransferArs / rateArs) * 100) / 100 : splitTransferArs;
            const nextAccBal = prevAccBal + amtToAcc;
            transaction.update(bankAccountRef, { balance: nextAccBal, updated_at: createdAt });
            splitArsDeposit = amtToAcc;
            transaction.set(doc(userCol("bankMovements", userId)), {
              account_id: bankAccountId,
              account_name: bankAccountName,
              type: "ingreso",
              category: "Venta",
              amount: amtToAcc,
              currency: bankAccountData.currency || "ARS",
              exchange_rate: bankAccountData.currency === "BRL" ? rateArs : 1,
              balance_before: prevAccBal,
              balance_after: nextAccBal,
              reference: receiptNo,
              sale_id: saleRef.id,
              description: `Venta mixta ${receiptNo} · Tramo ${splitTransferMethod}`,
              created_at: createdAt,
            });
          }
          // Asentar en el libro de caja con is_cash: false
          transaction.set(doc(userCol("cashMovements", userId)), {
            type: "ingreso",
            category: "Venta",
            amount: splitTransferArs,
            currency: "ARS",
            amount_currency: splitTransferArs,
            payment_method: splitTransferMethod,
            is_cash: false,
            bank_account_id: bankAccountId || null,
            bank_account_name: bankAccountName || null,
            shift_id: activeOpenShift ? activeOpenShift.id : null,
            shift_number: activeOpenShift ? activeOpenShift.shift_number : null,
            description: `Venta mixta ${receiptNo} · Tramo ${splitTransferMethod}`,
            reference: receiptNo,
            sale_id: saleRef.id,
            created_at: createdAt,
          });
        }
      } else if (isSplitPayment) {
        // 1) Tramo en Pesos (ARS)
        if (splitArs > 0) {
          if (!arsIsCash && bankAccountRef && bankAccountData) {
            const prevAccBal = number(bankAccountData.balance, 0);
            const amtToAcc = bankAccountData.currency === "BRL" ? Math.round((splitArs / rateArs) * 100) / 100 : splitArs;
            const nextAccBal = prevAccBal + amtToAcc;
            transaction.update(bankAccountRef, { balance: nextAccBal, updated_at: createdAt });
            splitArsDeposit = amtToAcc;
            transaction.set(doc(userCol("bankMovements", userId)), {
              account_id: bankAccountId,
              account_name: bankAccountName,
              type: "ingreso",
              category: "Venta",
              amount: amtToAcc,
              currency: bankAccountData.currency || "ARS",
              exchange_rate: bankAccountData.currency === "BRL" ? rateArs : 1,
              balance_before: prevAccBal,
              balance_after: nextAccBal,
              reference: receiptNo,
              sale_id: saleRef.id,
              description: `Venta mixta ${receiptNo} · Tramo ARS (${splitArsMethod})`,
              created_at: createdAt,
            });
          }
          // Siempre registrar en el libro de movimientos de caja (con is_cash: false si es digital)
          transaction.set(doc(userCol("cashMovements", userId)), {
            type: "ingreso",
            category: "Venta",
            amount: splitArs,
            currency: "ARS",
            amount_currency: splitArs,
            payment_method: splitArsMethod,
            is_cash: arsIsCash,
            bank_account_id: !arsIsCash ? (bankAccountId || null) : null,
            bank_account_name: !arsIsCash ? (bankAccountName || null) : null,
            shift_id: activeOpenShift ? activeOpenShift.id : null,
            shift_number: activeOpenShift ? activeOpenShift.shift_number : null,
            description: `Venta mixta ${receiptNo} · Tramo Pesos ($ ARS - ${splitArsMethod})`,
            reference: receiptNo,
            sale_id: saleRef.id,
            created_at: createdAt,
          });
        }

        // 2) Tramo en Reales (BRL)
        if (splitBrl > 0) {
          const targetBrlRef = splitBrlBankRef || (splitBrlBankId && splitBrlBankId === bankAccountId ? bankAccountRef : null);
          if (!brlIsCash && targetBrlRef && splitBrlBankData) {
            const prevBrlBal = number(splitBrlBankData.balance, 0) + (targetBrlRef === bankAccountRef ? splitArsDeposit : 0);
            const amtBrlAcc = splitBrlBankData.currency === "ARS" ? Math.round(splitBrl * rateArs) : splitBrl;
            const nextBrlBal = prevBrlBal + amtBrlAcc;
            transaction.update(targetBrlRef, { balance: nextBrlBal, updated_at: createdAt });
            splitBrlDeposit = amtBrlAcc;
            transaction.set(doc(userCol("bankMovements", userId)), {
              account_id: splitBrlBankId,
              account_name: splitBrlBankName,
              type: "ingreso",
              category: "Venta",
              amount: amtBrlAcc,
              currency: splitBrlBankData.currency || "BRL",
              exchange_rate: splitBrlBankData.currency === "ARS" ? rateArs : 1,
              balance_before: prevBrlBal,
              balance_after: nextBrlBal,
              reference: receiptNo,
              sale_id: saleRef.id,
              description: `Venta mixta ${receiptNo} · Tramo BRL (${splitBrlMethod})`,
              created_at: createdAt,
            });
          }
          // Siempre registrar en el libro de movimientos de caja (con is_cash: false si es digital)
          transaction.set(doc(userCol("cashMovements", userId)), {
            type: "ingreso",
            category: "Venta",
            amount: splitBrl,
            currency: "BRL",
            amount_currency: splitBrl,
            payment_method: splitBrlMethod,
            is_cash: brlIsCash,
            bank_account_id: !brlIsCash ? (splitBrlBankId || bankAccountId || null) : null,
            bank_account_name: !brlIsCash ? (splitBrlBankName || bankAccountName || null) : null,
            shift_id: activeOpenShift ? activeOpenShift.id : null,
            shift_number: activeOpenShift ? activeOpenShift.shift_number : null,
            description: `Venta mixta ${receiptNo} · Tramo Reales (R$ BRL - ${splitBrlMethod})`,
            reference: receiptNo,
            sale_id: saleRef.id,
            created_at: createdAt,
          });
        }
      } else {
        // Venta simple (1 sola moneda)
        if (bankAccountData?.currency === "ARS") depositAmount = paidAmountArs;
        else if (bankAccountData?.currency === "USD") depositAmount = paidAmountUsd;
        else depositAmount = paidAmountBrl;

        const effectivePaymentAmount = isCashPayment ? effectiveCashAmount : (depositAmount > 0 ? depositAmount : effectiveCashAmount);

        if (!isCashPayment && depositAmount > 0 && bankAccountRef && bankAccountData) {
          const prevAccBal = number(bankAccountData.balance, 0);
          const nextAccBal = prevAccBal + depositAmount;
          transaction.update(bankAccountRef, {
            balance: nextAccBal,
            updated_at: createdAt,
          });

          transaction.set(doc(userCol("bankMovements", userId)), {
            account_id: bankAccountId,
            account_name: bankAccountName,
            type: "ingreso",
            category: isOnline ? "Venta Online" : "Venta",
            amount: depositAmount,
            currency: bankAccountData.currency || saleCurrency,
            exchange_rate: saleCurrency === "BRL" ? rateArs : 1,
            balance_before: prevAccBal,
            balance_after: nextAccBal,
            reference: receiptNo,
            sale_id: saleRef.id,
            description: isOnline
              ? `Venta online comprobante ${receiptNo}${body.orderNumber ? ` (${body.orderNumber})` : ""} · ${body.paymentMethod || "Transferencia"}`
              : `Venta comprobante ${receiptNo} (${saleStatus === "pago_parcial" ? "Cobro parcial" : "Cobro total"} - ${saleCurrency === "BRL" ? `R$ ${paidAmountBrl.toFixed(2)}` : (saleCurrency === "USD" ? `US$ ${paidAmountUsd.toFixed(2)}` : `$${paidAmountArs}`)} - ${effectivePaymentMethod})`,
            created_at: createdAt,
          });
        }

        // Siempre registrar el movimiento de venta en cashMovements (con is_cash: false si es digital)
        if (effectivePaymentAmount > 0) {
          transaction.set(doc(userCol("cashMovements", userId)), {
            type: "ingreso",
            category: isOnline ? "Venta Online" : "Venta",
            amount: effectivePaymentAmount,
            currency: saleCurrency,
            amount_currency: effectivePaymentAmount,
            payment_method: effectivePaymentMethod,
            is_cash: isCashPayment,
            bank_account_id: !isCashPayment ? (bankAccountId || null) : null,
            bank_account_name: !isCashPayment ? (bankAccountName || null) : null,
            shift_id: activeOpenShift ? activeOpenShift.id : null,
            shift_number: activeOpenShift ? activeOpenShift.shift_number : null,
            description: isOnline
              ? `Venta online comprobante ${receiptNo}${body.orderNumber ? ` (${body.orderNumber})` : ""} · ${effectivePaymentMethod}`
              : isCashPayment
              ? `Venta en efectivo ${body.channel === "minorista" ? "minorista" : "mayorista"} comprobante ${receiptNo}`
              : `Venta ${body.channel === "minorista" ? "minorista" : "mayorista"} comprobante ${receiptNo} (${effectivePaymentMethod})`,
            reference: receiptNo,
            sale_id: saleRef.id,
            created_at: createdAt,
          });
        }
      }

      // El saldo pendiente (deuda) se acumula en la cuenta corriente del cliente (si hay cliente seleccionado)
      if (pendingAmount > 0) {
        if (!customerRef || !customerData) {
          throw new Error("Para ventas con saldo pendiente / deuda es obligatorio seleccionar un cliente registrado.");
        }
        const prevBal = number(customerData.balance, 0);
        const effectivePending = saleCurrency === "ARS" ? pendingAmountArs : (saleCurrency === "USD" ? pendingAmountUsd : pendingAmountBrl);
        const nextBal = prevBal + effectivePending;
        transaction.update(customerRef, {
          balance: nextBal,
          updated_at: createdAt,
        });
        transaction.set(doc(userCol("customerMovements", userId)), {
          customer_id: customerId,
          customer_name: customerName,
          type: "cargo",
          amount: effectivePending,
          amount_ars: pendingAmountArs,
          amount_usd: pendingAmountUsd,
          currency: saleCurrency,
          balance_before: prevBal,
          balance_after: nextBal,
          payment_method: text(body.paymentMethod, "Cuenta corriente"),
          note: `Saldo pendiente venta ${receiptNo} (Total: ${saleCurrency === "ARS" ? `$${totalArs}` : (saleCurrency === "USD" ? `US$ ${totalUsd.toFixed(2)}` : `R$ ${totalBrl.toFixed(2)}`)} · Abonó: ${saleCurrency === "ARS" ? `$${paidAmountArs}` : (saleCurrency === "USD" ? `US$ ${paidAmountUsd.toFixed(2)}` : `R$ ${paidAmountBrl.toFixed(2)}`)} · Deuda: ${saleCurrency === "ARS" ? `$${pendingAmountArs}` : (saleCurrency === "USD" ? `US$ ${pendingAmountUsd.toFixed(2)}` : `R$ ${pendingAmountBrl.toFixed(2)}`)})`,
          receipt_no: receiptNo,
          sale_id: saleRef.id,
          created_at: createdAt,
        });
      }

      transaction.update(settingsRef, { next_receipt_number: receiptNumber + 1, updated_at: createdAt });

      deltaResult = {
        _fastUpdate: true,
        createdSale: createdSaleData,
        updatedProductsVariants: productRefs.map(pRef => {
          const p: any = products.get(pRef.id);
          const productItems = checked.filter(item => item.product.id === pRef.id);
          const variants = p.variants.map((v: any) => {
            const sold = productItems.filter(item => String(item.variant.id) === String(v.id)).reduce((sum, item) => sum + item.quantity, 0);
            return sold ? { ...v, stock: Number(v.stock) - sold } : v;
          });
          return { id: pRef.id, variants };
        }),
        nextReceiptNumber: receiptNumber + 1,
        paidAmountBrl,
        paidAmountArs,
        paidAmount: effectiveCashAmount,
        isCashPayment,
        isSplitPayment,
        isSplitArsPayment,
        isSplitBrlPixPayment,
        splitCashBrl,
        splitPixBrl,
        splitCashArs,
        splitTransferArs,
        splitTransferMethod,
        splitArs,
        splitBrl,
        arsIsCash,
        brlIsCash,
        splitArsDeposit,
        splitBrlDeposit,
        splitBrlBankId: splitBrlBankId || null,
        rateArs,
        isOnlinePayment: isOnline,
        orderId: body.orderId || null,
        orderNumber: body.orderNumber || null,
        totalArs,
        totalBrl,
        totalUsd,
        saleCurrency,
        depositAmount: depositAmount > 0 ? depositAmount : 0,
        bankAccountId: bankAccountId || null,
        bankAccountName: bankAccountName || null,
        customerId: (pendingAmount > 0 && customerId) ? customerId : null,
        pendingAmountBrl: (pendingAmount > 0) ? pendingAmountBrl : 0,
        pendingAmountArs: (pendingAmount > 0) ? pendingAmountArs : 0,
        pendingAmountUsd: (pendingAmount > 0) ? pendingAmountUsd : 0,
        pendingAmount: (pendingAmount > 0) ? (saleCurrency === "ARS" ? pendingAmountArs : (saleCurrency === "USD" ? pendingAmountUsd : pendingAmountBrl)) : 0,
        createdAt,
      };
    });

    return deltaResult;
  } else if (action === "create_cashier") {
    const email = text(body.email).toLowerCase();
    const password = String(body.password || "");
    const name = text(body.name);
    if (!email || !password || !name) {
      throw new Error("Nombre, correo y contraseña son obligatorios.");
    }
    if (password.length < 6) {
      throw new Error("La contraseña debe tener al menos 6 caracteres.");
    }
    const storeSettings = (await getDoc(userSettingsDoc(userId))).data() || {};
    const storeName = storeSettings.business_name || "CR BAZAR";
    await createCashierAccount({
      email,
      password,
      name,
      ownerUid: userId,
      storeName,
    });
  } else if (action === "toggle_cashier_status") {
    const cashierUid = String(body.cashierUid || "");
    const active = Boolean(body.active);
    if (!cashierUid) throw new Error("ID de cajera no especificado.");
    await toggleCashierStatus({ cashierUid, ownerUid: userId, active });
  } else if (action === "delete_cashier") {
    const cashierUid = String(body.cashierUid || "");
    if (!cashierUid) throw new Error("ID de cajera no especificado.");
    await deleteCashierAccount({ cashierUid, ownerUid: userId });
  } else if (action === "reset_database") {
    if (body.confirmation !== "ELIMINAR TODO") throw new Error("La frase de confirmación no coincide.");
    await resetOperationalData(userId);
  } else if (action === "import_backup") {
    if (body.confirmation !== "IMPORTAR COPIA") throw new Error("La restauración no fue confirmada.");
    await restoreBackup(body.backup, userId);
  } else if (action === "seed_demo_data") {
    await seedDemoData(userId);
  } else {
    throw new Error("Acción no reconocida.");
  }


  return loadStore(userId);
}

export async function uploadImageFile(file: File, folder = "products", uid?: string): Promise<string> {
  const userId = uid || auth?.currentUser?.uid || "general";
  
  // Comprimir y optimizar siempre antes de subir a Storage o guardar
  const { file: compressedFile, dataUrl } = await compressImageFile(file, {
    maxWidth: 1200,
    maxHeight: 1200,
    quality: 0.82,
    outputFormat: "image/webp",
  });

  if (storage && auth?.currentUser) {
    try {
      const cleanName = `${folder}/${userId}/${Date.now()}_${Math.random().toString(36).slice(2, 7)}.webp`;
      const fileRef = ref(storage, cleanName);
      await uploadBytes(fileRef, compressedFile, { contentType: "image/webp" });
      return await getDownloadURL(fileRef);
    } catch (e) {
      console.warn("Firebase Storage no disponible o bloqueado por reglas, optimizando imagen en base64...", e);
    }
  }

  // Fallback liviano: dataUrl WebP ya comprimido
  return dataUrl;
}

export const uploadProductImage = (file: File, uid?: string) => uploadImageFile(file, "products", uid);

export async function loadPublicStore(storeUid: string) {
  const cleanUid = String(storeUid || "").trim();
  if (!cleanUid) throw new Error("Identificador de tienda no especificado.");
  const database = requireFirebase();
  const [settingsSnap, productsSnap] = await Promise.all([
    getDoc(doc(database, "users", cleanUid, "settings", "main")),
    getDocs(collection(database, "users", cleanUid, "products")),
  ]);

  const rawSettings = settingsSnap.exists() ? settingsSnap.data() : {};
  const settings = { ...defaultSettings, ...rawSettings };
  settings.wholesale_min_qty = Number(rawSettings.wholesale_min_qty) || 0;
  const products = withId(productsSnap)
    .filter((item: any) => item.active !== false)
    .map((item: any) => {
      const rawRetail = Number(item.retail_price) || 0;
      const rawWholesale = Number(item.wholesale_price) || 0;
      return {
        ...item,
        retail_price: rawRetail > 0 ? rawRetail : rawWholesale,
        wholesale_price: rawWholesale > 0 ? rawWholesale : rawRetail,
        variants: Array.isArray(item.variants) ? item.variants : [],
        total_stock: (item.variants || []).reduce((sum: number, variant: any) => sum + Number(variant.stock || 0), 0),
      };
    })
    .sort((a: any, b: any) => String(a.name).localeCompare(String(b.name)));

  return { settings, products, storeUid: cleanUid };
}

export type OrderStatus =
  | "pendiente"
  | "confirmado"
  | "en_preparacion"
  | "listo"
  | "entregado"
  | "cancelado";

export type OrderItem = {
  productId: number | string;
  variantId?: number | string;
  name: string;
  brand?: string;
  size?: string;
  qty: number;
  price: number;
  subtotal: number;
  imageUrl?: string;
};

export type StoreOrder = {
  id: string;
  orderNumber: string;
  channel: "minorista" | "mayorista";
  status: OrderStatus;
  statusNotes?: string;
  customerName: string;
  customerPhone: string;
  customerAddress?: string;
  deliveryType: "delivery" | "pickup";
  customerNotes?: string;
  items: OrderItem[];
  totalUnits: number;
  totalAmount: number;
  currency?: string;
  createdAt: string;
  updatedAt?: string;
  convertedToSaleId?: string;
  saleReceiptNo?: string;
};

function mapOrderDoc(docSnap: any): StoreOrder {
  const data = docSnap.data() || {};
  return {
    id: docSnap.id,
    orderNumber: data.orderNumber || data.order_number || `#PED-${docSnap.id.slice(-5).toUpperCase()}`,
    channel: data.channel === "mayorista" ? "mayorista" : "minorista",
    status: (data.status as OrderStatus) || "pendiente",
    statusNotes: data.statusNotes || data.status_notes || "",
    customerName: data.customerName || data.customer_name || "",
    customerPhone: data.customerPhone || data.customer_phone || "",
    customerAddress: data.customerAddress || data.customer_address || "",
    deliveryType: data.deliveryType === "pickup" ? "pickup" : "delivery",
    customerNotes: data.customerNotes || data.customer_notes || "",
    items: Array.isArray(data.items) ? data.items : [],
    totalUnits: Number(data.totalUnits ?? data.total_units ?? 0),
    totalAmount: Number(data.totalAmount ?? data.total_amount ?? data.total ?? 0),
    currency: data.currency || "BRL",
    createdAt: data.createdAt || data.created_at || now(),
    updatedAt: data.updatedAt || data.updated_at || undefined,
    convertedToSaleId: data.convertedToSaleId || data.converted_to_sale_id || data.sale_id || undefined,
    saleReceiptNo: data.saleReceiptNo || data.sale_receipt_no || undefined,
  };
}

export async function createStoreOrder(
  storeUid: string,
  orderInput: Omit<StoreOrder, "id" | "orderNumber" | "status" | "createdAt">
): Promise<StoreOrder> {
  const cleanUid = String(storeUid || "").trim();
  if (!cleanUid) throw new Error("ID de tienda inválido para generar el pedido.");

  const database = requireFirebase();
  const ordersCollection = collection(database, "users", cleanUid, "orders");

  const todayStr = new Date().toISOString().slice(2, 10).replace(/-/g, "");
  const randomSuffix = Math.floor(1000 + Math.random() * 9000);
  const orderNumber = `#${todayStr}-${randomSuffix}`;
  const timestamp = now();

  const docPayload = {
    orderNumber,
    channel: orderInput.channel,
    status: "pendiente" as OrderStatus,
    customerName: orderInput.customerName.trim(),
    customerPhone: orderInput.customerPhone.trim(),
    customerAddress: (orderInput.customerAddress || "").trim(),
    deliveryType: orderInput.deliveryType,
    customerNotes: (orderInput.customerNotes || "").trim(),
    items: orderInput.items,
    totalUnits: orderInput.totalUnits,
    totalAmount: orderInput.totalAmount,
    currency: orderInput.currency || "BRL",
    createdAt: timestamp,
    updatedAt: timestamp,
  };

  const newDocRef = await addDoc(ordersCollection, docPayload);

  return {
    id: newDocRef.id,
    ...docPayload,
  };
}

export function subscribeStoreOrders(
  storeUid: string,
  onUpdate: (orders: StoreOrder[]) => void,
  onError?: (error: any) => void
): () => void {
  const cleanUid = String(storeUid || "").trim();
  if (!cleanUid) {
    if (onError) onError(new Error("UID de tienda no disponible."));
    return () => {};
  }

  const database = requireFirebase();
  const ordersCollection = collection(database, "users", cleanUid, "orders");

  return onSnapshot(
    ordersCollection,
    (snapshot) => {
      const orders = snapshot.docs.map(mapOrderDoc);
      orders.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
      onUpdate(orders);
    },
    (err) => {
      console.error("Error en listener de pedidos:", err);
      if (onError) onError(err);
    }
  );
}

export function subscribeOrder(
  storeUid: string,
  orderId: string,
  onUpdate: (order: StoreOrder | null) => void,
  onError?: (error: any) => void
): () => void {
  const cleanUid = String(storeUid || "").trim();
  const cleanOrderId = String(orderId || "").trim();
  if (!cleanUid || !cleanOrderId) {
    if (onError) onError(new Error("ID de tienda u orden no disponible."));
    return () => {};
  }

  const database = requireFirebase();
  const orderDocRef = doc(database, "users", cleanUid, "orders", cleanOrderId);

  return onSnapshot(
    orderDocRef,
    (snapshot) => {
      if (!snapshot.exists()) {
        onUpdate(null);
      } else {
        onUpdate(mapOrderDoc(snapshot));
      }
    },
    (err) => {
      console.error("Error en listener de pedido único:", err);
      if (onError) onError(err);
    }
  );
}

export async function updateStoreOrderStatus(
  storeUid: string,
  orderId: string,
  status: OrderStatus,
  statusNotes?: string
) {
  const cleanUid = String(storeUid || "").trim();
  const cleanOrderId = String(orderId || "").trim();
  if (!cleanUid || !cleanOrderId) throw new Error("Faltan identificadores para actualizar estado.");

  const database = requireFirebase();
  const orderDocRef = doc(database, "users", cleanUid, "orders", cleanOrderId);

  const payload: any = {
    status,
    updatedAt: now(),
  };
  if (statusNotes !== undefined) {
    payload.statusNotes = statusNotes;
  }

  await updateDoc(orderDocRef, payload);
}

export async function deleteStoreOrder(storeUid: string, orderId: string) {
  const cleanUid = String(storeUid || "").trim();
  const cleanOrderId = String(orderId || "").trim();
  if (!cleanUid || !cleanOrderId) throw new Error("Faltan identificadores para eliminar pedido.");

  const database = requireFirebase();
  const orderDocRef = doc(database, "users", cleanUid, "orders", cleanOrderId);
  const oSnap = await getDoc(orderDocRef);
  if (oSnap.exists()) {
    const oData = oSnap.data() as any;
    const saleId = oData.convertedToSaleId || oData.converted_to_sale_id || oData.sale_id;
    const receiptNo = oData.saleReceiptNo || oData.sale_receipt_no;
    if (saleId || receiptNo) {
      try {
        await runStoreAction({
          action: "delete_sale",
          saleId: saleId || "",
          receiptNo: receiptNo || "",
          orderId: cleanOrderId,
          restoreStock: true,
        }, cleanUid);
      } catch (err) {
        console.warn("No se pudo anular la venta vinculada al eliminar el pedido:", err);
      }
    }
  }

  await deleteDoc(orderDocRef);
}

export async function cancelStoreOrderSale(
  storeUid: string,
  orderId: string,
  options?: { cancelOrder?: boolean; saleId?: string; receiptNo?: string }
) {
  return runStoreAction(
    {
      action: "delete_sale",
      orderId,
      saleId: options?.saleId,
      receiptNo: options?.receiptNo,
      cancelOrder: Boolean(options?.cancelOrder),
      restoreStock: true,
    },
    storeUid
  );
}

export async function confirmStoreOrderAsSale(
  storeUid: string,
  orderId: string,
  options?: {
    paymentMethod?: string;
    bankAccountId?: string;
    paidAmount?: number;
    invoiceType?: string;
    cashierName?: string;
  }
) {
  return runStoreAction(
    {
      action: "confirm_store_order_as_sale",
      orderId,
      ...options,
    },
    storeUid
  );
}

