/* ==========================================================================
   MediStore — Pharmacy Inventory, Box Locator & Billing
   Pure vanilla JavaScript. No frameworks, no build step, no backend.

   Sections:
     1.  Configuration & constants     8.  Medicine form (add / edit / delete)
     2.  State & DOM helpers           9.  Billing / POS & invoice creation
     3.  Formatting & date helpers     10. Receipt builder & print preview
     4.  Domain helpers (status, etc.) 11. Sales history
     5.  Storage & sample data         12. Reset data
     6.  Toasts, modals & sidebar      13. Event bindings & initialisation
     7.  Dashboard & inventory
   ========================================================================== */
(function () {
  'use strict';

  /* ======================================================================
     1. CONFIGURATION & CONSTANTS
     ====================================================================== */

  // Edit these details to put your own pharmacy name, address and GSTIN on receipts.
  const PHARMACY = {
    name: 'MediStore',
    tagline: 'Pharmacy & Wellness',
    address: 'Shop 12, Green Park Market, New Delhi 110016',
    phone: '+91 11 4100 2233',
    gstin: '07ABCDE1234F1Z5'
  };

  const LOW_STOCK_THRESHOLD = 15;      // stock below this is a low-stock alert
  const EXPIRING_SOON_DAYS = 30;       // batches expiring within this many days
  const DEFAULT_GST_PERCENT = 12;
  const MAX_STOCK = 100000;
  const MAX_PRICE = 1000000;

  const STORAGE_KEYS = {
    medicines: 'medistore_medicines_v1',
    invoices: 'medistore_invoices_v1'
  };

  const CATEGORY_META = {
    Tablet:    { icon: 'tablet',    tone: 'teal'   },
    Syrup:     { icon: 'syrup',     tone: 'blue'   },
    Capsule:   { icon: 'capsule',   tone: 'violet' },
    Injection: { icon: 'injection', tone: 'rose'   },
    Ointment:  { icon: 'ointment',  tone: 'amber'  }
  };
  const CATEGORIES = Object.keys(CATEGORY_META);

  const LOCATION_SUGGESTIONS = [
    'Rack A - Box 01', 'Rack A - Box 02', 'Rack A - Box 03', 'Rack A - Box 04',
    'Rack B - Box 01', 'Rack B - Box 02', 'Rack B - Box 03', 'Rack B - Box 04',
    'Rack C - Box 01', 'Rack C - Box 02', 'Rack D - Box 03', 'Rack D - Box 05',
    'Rack E - Box 01', 'Rack E - Box 03', 'Rack F - Box 01 (Fridge)'
  ];

  const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  const VIEW_TITLES = {
    dashboard: 'Dashboard',
    inventory: 'Inventory & Box Locator',
    billing: 'Billing / POS',
    history: 'Sales History'
  };

  /* ======================================================================
     2. STATE & DOM HELPERS
     ====================================================================== */

  const state = {
    view: 'dashboard',
    medicines: [],
    invoices: [],
    filters: { search: '', category: 'all', stock: 'all', expiry: 'all' },
    cart: [], // [{ medicineId, qty }]
    sale: { customerName: '', customerPhone: '', discountPercent: '0', gstPercent: String(DEFAULT_GST_PERCENT) },
    posSearch: '',
    historySearch: '',
    editingMedicineId: null,
    deletingMedicineId: null,
    activeReceipt: null,
    confirmCallback: null,
    sidebarOpen: false,
    storageAvailable: true,
    storageWarningShown: false
  };

  const memoryStore = {};
  let openModalId = null;
  let modalReturnFocus = null;
  let toastSequence = 0;

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

  function icon(name, extraClass = '') {
    const cls = extraClass ? `icon ${extraClass}` : 'icon';
    return `<svg class="${cls}" aria-hidden="true" focusable="false"><use href="#i-${name}"></use></svg>`;
  }

  function escapeHTML(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    }[ch]));
  }

  function clampNumber(value, min, max) {
    const n = Number(value);
    if (!Number.isFinite(n)) return min;
    return Math.min(max, Math.max(min, n));
  }

  function round2(value) {
    return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
  }

  function pluralize(count, singular, plural) {
    return `${count} ${count === 1 ? singular : (plural || singular + 's')}`;
  }

  /* ======================================================================
     3. FORMATTING & DATE HELPERS
     ====================================================================== */

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function startOfDay(date) {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate());
  }

  function addDays(date, days) {
    const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    d.setDate(d.getDate() + days);
    return d;
  }

  function toISODate(date) {
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
  }

  function parseISODate(iso) {
    if (typeof iso !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
    const [y, m, d] = iso.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
    return dt;
  }

  function daysUntil(iso, today = startOfDay(new Date())) {
    const date = parseISODate(iso);
    if (!date) return NaN;
    return Math.round((date.getTime() - today.getTime()) / 86400000);
  }

  function dateKey(date) {
    return `${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}`;
  }

  function formatDateObj(date) {
    return `${pad2(date.getDate())} ${MONTHS_SHORT[date.getMonth()]} ${date.getFullYear()}`;
  }

  function formatDateISO(iso) {
    const d = parseISODate(iso);
    return d ? formatDateObj(d) : '—';
  }

  function formatTime(date) {
    let hours = date.getHours();
    const suffix = hours >= 12 ? 'PM' : 'AM';
    hours = hours % 12 || 12;
    return `${pad2(hours)}:${pad2(date.getMinutes())} ${suffix}`;
  }

  function formatDateTime(value) {
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return '—';
    return `${formatDateObj(date)}, ${formatTime(date)}`;
  }

  function formatLongDate(date) {
    return `${WEEKDAYS[date.getDay()]}, ${date.getDate()} ${MONTHS_LONG[date.getMonth()]} ${date.getFullYear()}`;
  }

  function formatCurrency(value) {
    const n = Number(value) || 0;
    const sign = n < 0 ? '-' : '';
    return `${sign}₹${Math.abs(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }

  function formatNumber(value) {
    const n = Number(value) || 0;
    return n.toLocaleString('en-IN');
  }

  function formatPercent(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return '0';
    return String(Math.round(n * 100) / 100);
  }

  function formatPhone(digits) {
    const d = String(digits || '').replace(/\D/g, '');
    if (d.length === 10) return `${d.slice(0, 5)} ${d.slice(5)}`;
    return d || '—';
  }

  function normalizePhone(value) {
    let digits = String(value || '').replace(/\D/g, '');
    if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
    else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
    return digits;
  }

  /* ======================================================================
     4. DOMAIN HELPERS
     ====================================================================== */

  function getStockInfo(stock) {
    const qty = Number(stock) || 0;
    if (qty <= 0) return { status: 'out', label: 'Out of Stock', badgeClass: 'badge-red', tone: 'red' };
    if (qty < LOW_STOCK_THRESHOLD) return { status: 'low', label: 'Low Stock', badgeClass: 'badge-amber', tone: 'amber' };
    return { status: 'in', label: 'In Stock', badgeClass: 'badge-green', tone: 'green' };
  }

  function getExpiryInfo(expiryDate, today = startOfDay(new Date())) {
    const daysLeft = daysUntil(expiryDate, today);
    if (!Number.isFinite(daysLeft)) {
      return { status: 'expired', label: 'Expired', badgeClass: 'badge-red', tone: 'red', daysLeft: -Infinity, relative: 'Invalid date' };
    }
    if (daysLeft < 0) {
      const n = Math.abs(daysLeft);
      return {
        status: 'expired', label: 'Expired', badgeClass: 'badge-red', tone: 'red', daysLeft,
        relative: n === 1 ? 'Expired 1 day ago' : `Expired ${n} days ago`
      };
    }
    if (daysLeft <= EXPIRING_SOON_DAYS) {
      return {
        status: 'expiring', label: 'Expiring Soon', badgeClass: 'badge-amber', tone: 'amber', daysLeft,
        relative: daysLeft === 0 ? 'Expires today' : daysLeft === 1 ? 'Expires tomorrow' : `Expires in ${daysLeft} days`
      };
    }
    return {
      status: 'safe', label: 'Safe', badgeClass: 'badge-green', tone: 'green', daysLeft,
      relative: `${formatNumber(daysLeft)} days left`
    };
  }

  // A medicine can be sold only when it is in stock and not expired.
  function getAvailability(medicine, today = startOfDay(new Date())) {
    const expiry = getExpiryInfo(medicine.expiryDate, today);
    if (expiry.status === 'expired') {
      return { sellable: false, code: 'expired', label: 'Expired', expiry };
    }
    if (Number(medicine.stock) <= 0) {
      return { sellable: false, code: 'out', label: 'Out of Stock', expiry };
    }
    return { sellable: true, code: 'ok', label: '', expiry };
  }

  function getCategoryInfo(category) {
    return CATEGORY_META[category] || { icon: 'capsule', tone: 'teal' };
  }

  function categoryAvatar(category, extraClass = '') {
    const meta = getCategoryInfo(category);
    const cls = `med-avatar cat-${meta.tone}${extraClass ? ' ' + extraClass : ''}`;
    return `<span class="${cls}" aria-hidden="true">${icon(meta.icon)}</span>`;
  }

  function sortMedicinesByName(list) {
    return list.slice().sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
  }

  function findMedicine(id) {
    return state.medicines.find((m) => m.id === id) || null;
  }

  function clampPercent(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return 0;
    return Math.min(100, Math.max(0, n));
  }

  // Central money math used by both the live cart and the final invoice.
  function computeTotals(items, discountPercent, gstPercent) {
    const discount = clampPercent(discountPercent);
    const gst = clampPercent(gstPercent);
    const subtotal = round2(items.reduce((sum, item) => sum + round2((Number(item.qty) || 0) * (Number(item.unitPrice) || 0)), 0));
    const discountAmount = round2((subtotal * discount) / 100);
    const taxableAmount = round2(subtotal - discountAmount);
    const gstAmount = round2((taxableAmount * gst) / 100);
    const grandTotal = round2(taxableAmount + gstAmount);
    return {
      subtotal,
      discountPercent: discount,
      discountAmount,
      taxableAmount,
      gstPercent: gst,
      gstAmount,
      grandTotal
    };
  }

  function getTodayInvoices(today = startOfDay(new Date())) {
    return state.invoices.filter((invoice) => {
      const d = new Date(invoice.createdAt);
      if (Number.isNaN(d.getTime())) return false;
      return startOfDay(d).getTime() === today.getTime();
    });
  }

  function getDashboardStats() {
    const today = startOfDay(new Date());
    const lowStockAlerts = state.medicines.filter((m) => Number(m.stock) < LOW_STOCK_THRESHOLD);
    const expiringSoon = state.medicines.filter((m) => {
      const days = daysUntil(m.expiryDate, today);
      return Number.isFinite(days) && days >= 0 && days <= EXPIRING_SOON_DAYS;
    });
    const expired = state.medicines.filter((m) => daysUntil(m.expiryDate, today) < 0);
    const todayInvoices = getTodayInvoices(today);
    const todaysSales = round2(todayInvoices.reduce((sum, inv) => sum + (Number(inv.grandTotal) || 0), 0));
    const totalUnits = state.medicines.reduce((sum, m) => sum + (Number(m.stock) || 0), 0);
    const categoryCounts = CATEGORIES.filter((cat) => state.medicines.some((m) => m.category === cat)).length;

    return {
      totalMedicines: state.medicines.length,
      totalUnits,
      categoryCounts,
      lowStockAlerts,
      lowStockCount: lowStockAlerts.length,
      lowOnlyCount: lowStockAlerts.filter((m) => Number(m.stock) > 0).length,
      outOfStockCount: lowStockAlerts.filter((m) => Number(m.stock) <= 0).length,
      expiringSoon,
      expiringSoonCount: expiringSoon.length,
      expired,
      expiredCount: expired.length,
      todayInvoices,
      todaysSales
    };
  }

  /* ======================================================================
     5. STORAGE & SAMPLE DATA
     ====================================================================== */

  const SAMPLE_MEDICINES = [
    { id: 'med-pcm-650', name: 'Paracetamol 650 mg', saltName: 'Paracetamol', category: 'Tablet', batchNo: 'PCM-2401', location: 'Rack A - Box 04', stock: 180, unitPrice: 32.5, expiryOffset: 420 },
    { id: 'med-azi-500', name: 'Azithromycin 500 mg', saltName: 'Azithromycin', category: 'Tablet', batchNo: 'AZI-2318', location: 'Rack B - Box 02', stock: 42, unitPrice: 118, expiryOffset: 240 },
    { id: 'med-amx-500', name: 'Amoxicillin 500 mg', saltName: 'Amoxicillin', category: 'Capsule', batchNo: 'AMX-2210', location: 'Rack C - Box 01', stock: 26, unitPrice: 86, expiryOffset: -18 },
    { id: 'med-ctz-10', name: 'Cetirizine 10 mg', saltName: 'Cetirizine', category: 'Tablet', batchNo: 'CTZ-2405', location: 'Rack A - Box 01', stock: 64, unitPrice: 24, expiryOffset: 300 },
    { id: 'med-pan-40', name: 'Pantoprazole 40 mg', saltName: 'Pantoprazole', category: 'Tablet', batchNo: 'PAN-2402', location: 'Rack B - Box 03', stock: 11, unitPrice: 76, expiryOffset: 150 },
    { id: 'med-met-500', name: 'Metformin 500 mg', saltName: 'Metformin Hydrochloride', category: 'Tablet', batchNo: 'MET-2399', location: 'Rack D - Box 03', stock: 120, unitPrice: 42, expiryOffset: 365 },
    { id: 'med-atv-10', name: 'Atorvastatin 10 mg', saltName: 'Atorvastatin', category: 'Tablet', batchNo: 'ATV-2411', location: 'Rack D - Box 05', stock: 8, unitPrice: 95, expiryOffset: 210 },
    { id: 'med-bny-syrup', name: 'Benadryl Cough Syrup 100 ml', saltName: 'Diphenhydramine', category: 'Syrup', batchNo: 'BNY-2388', location: 'Rack E - Box 01', stock: 18, unitPrice: 128, expiryOffset: 12 },
    { id: 'med-ins-glargine', name: 'Insulin Glargine Injection 100 IU', saltName: 'Insulin Glargine', category: 'Injection', batchNo: 'INS-2307', location: 'Rack F - Box 01 (Fridge)', stock: 6, unitPrice: 640, expiryOffset: 26 },
    { id: 'med-vol-gel', name: 'Volini Pain Relief Gel 50 g', saltName: 'Diclofenac Diethylamine', category: 'Ointment', batchNo: 'VOL-2404', location: 'Rack E - Box 03', stock: 22, unitPrice: 172, expiryOffset: 540 },
    { id: 'med-ibu-400', name: 'Ibuprofen 400 mg', saltName: 'Ibuprofen', category: 'Tablet', batchNo: 'IBU-2392', location: 'Rack A - Box 04', stock: 0, unitPrice: 38, expiryOffset: 480 },
    { id: 'med-ond-4', name: 'Ondansetron 4 mg', saltName: 'Ondansetron', category: 'Tablet', batchNo: 'OND-2315', location: 'Rack C - Box 02', stock: 35, unitPrice: 54, expiryOffset: -45 }
  ];

  // 12 realistic medicines + 3 sample bills, all dated relative to "now" so the
  // dashboard always has meaningful low-stock, expiry and today's-sales data.
  function createSeedData(now = new Date()) {
    const today = startOfDay(now);
    const stamp = now.toISOString();

    const medicines = SAMPLE_MEDICINES.map((sample) => ({
      id: sample.id,
      name: sample.name,
      saltName: sample.saltName,
      category: sample.category,
      batchNo: sample.batchNo,
      location: sample.location,
      stock: sample.stock,
      unitPrice: sample.unitPrice,
      expiryDate: toISODate(addDays(today, sample.expiryOffset)),
      createdAt: stamp,
      updatedAt: stamp
    }));

    const prefix = `INV-${dateKey(today)}-`;
    const atFractionOfToday = (fraction) => {
      const dayStart = startOfDay(now).getTime();
      const elapsed = Math.max(0, now.getTime() - dayStart);
      return new Date(dayStart + Math.floor(elapsed * fraction));
    };

    const buildInvoice = (sequence, fraction, customerName, customerPhone, lines, discountPercent, gstPercent) => {
      const items = lines.map((line) => {
        const med = medicines.find((m) => m.id === line.medicineId);
        const qty = line.qty;
        return {
          medicineId: med.id,
          name: med.name,
          saltName: med.saltName,
          category: med.category,
          batchNo: med.batchNo,
          location: med.location,
          qty,
          unitPrice: med.unitPrice,
          lineTotal: round2(qty * med.unitPrice)
        };
      });
      const totals = computeTotals(items, discountPercent, gstPercent);
      return {
        id: `${prefix}${String(sequence).padStart(3, '0')}`,
        createdAt: atFractionOfToday(fraction).toISOString(),
        customerName,
        customerPhone,
        items,
        ...totals
      };
    };

    const invoices = [
      buildInvoice(1, 0.34, 'Rohan Mehta', '9876543210', [
        { medicineId: 'med-pcm-650', qty: 2 },
        { medicineId: 'med-ctz-10', qty: 1 }
      ], 5, 12),
      buildInvoice(2, 0.62, 'Priya Sharma', '9811122334', [
        { medicineId: 'med-azi-500', qty: 1 },
        { medicineId: 'med-pan-40', qty: 2 },
        { medicineId: 'med-vol-gel', qty: 1 }
      ], 10, 12),
      buildInvoice(3, 0.88, 'Arjun Nair', '9765432109', [
        { medicineId: 'med-met-500', qty: 3 },
        { medicineId: 'med-bny-syrup', qty: 1 }
      ], 0, 5)
    ];

    return { medicines, invoices };
  }

  function detectStorage() {
    try {
      const probe = '__medistore_probe__';
      window.localStorage.setItem(probe, '1');
      window.localStorage.removeItem(probe);
      return true;
    } catch (err) {
      return false;
    }
  }

  function readStoreRaw(key) {
    if (state.storageAvailable) {
      try {
        return window.localStorage.getItem(key);
      } catch (err) {
        // fall through to memory
      }
    }
    return Object.prototype.hasOwnProperty.call(memoryStore, key) ? memoryStore[key] : null;
  }

  // Persists both collections together. Falls back to in-memory storage if the
  // browser blocks localStorage (the app keeps working for the session).
  function writeState(medicines, invoices) {
    const medsJson = JSON.stringify(medicines);
    const invoicesJson = JSON.stringify(invoices);

    if (state.storageAvailable) {
      let previousMeds = null;
      let previousInvoices = null;
      try {
        previousMeds = window.localStorage.getItem(STORAGE_KEYS.medicines);
        previousInvoices = window.localStorage.getItem(STORAGE_KEYS.invoices);
        window.localStorage.setItem(STORAGE_KEYS.medicines, medsJson);
        window.localStorage.setItem(STORAGE_KEYS.invoices, invoicesJson);
        return { ok: true, persisted: true };
      } catch (err) {
        // Roll back a partial write, then continue in memory.
        try {
          if (previousMeds === null) window.localStorage.removeItem(STORAGE_KEYS.medicines);
          else window.localStorage.setItem(STORAGE_KEYS.medicines, previousMeds);
          if (previousInvoices === null) window.localStorage.removeItem(STORAGE_KEYS.invoices);
          else window.localStorage.setItem(STORAGE_KEYS.invoices, previousInvoices);
        } catch (rollbackErr) { /* ignore */ }
        state.storageAvailable = false;
        console.warn('MediStore: local storage is unavailable. Using in-memory storage for this session.', err);
      }
    }

    memoryStore[STORAGE_KEYS.medicines] = medsJson;
    memoryStore[STORAGE_KEYS.invoices] = invoicesJson;
    if (!state.storageWarningShown) {
      state.storageWarningShown = true;
      showToast('Browser storage is unavailable. Changes will last for this session only.', 'warning', { duration: 5200 });
    }
    return { ok: true, persisted: false };
  }

  function saveCurrentState(nextMedicines = state.medicines, nextInvoices = state.invoices) {
    return writeState(nextMedicines, nextInvoices).ok;
  }

  function isValidStoredMedicine(m) {
    return Boolean(
      m && typeof m === 'object' &&
      typeof m.id === 'string' &&
      typeof m.name === 'string' &&
      typeof m.expiryDate === 'string' &&
      Number.isFinite(Number(m.stock)) &&
      Number.isFinite(Number(m.unitPrice))
    );
  }

  function loadInitialData() {
    state.storageAvailable = detectStorage();
    const rawMeds = readStoreRaw(STORAGE_KEYS.medicines);
    const rawInvoices = readStoreRaw(STORAGE_KEYS.invoices);

    // First run: no keys at all — seed the sample data.
    if (rawMeds === null && rawInvoices === null) {
      const seed = createSeedData();
      state.medicines = seed.medicines;
      state.invoices = seed.invoices;
      saveCurrentState();
      return;
    }

    let meds = [];
    let invoices = [];
    let corrupted = false;

    try {
      meds = rawMeds === null ? [] : JSON.parse(rawMeds);
      if (!Array.isArray(meds) || !meds.every(isValidStoredMedicine)) corrupted = true;
    } catch (err) {
      corrupted = true;
    }

    try {
      invoices = rawInvoices === null ? [] : JSON.parse(rawInvoices);
      if (!Array.isArray(invoices)) corrupted = true;
    } catch (err) {
      corrupted = true;
    }

    if (corrupted) {
      const seed = createSeedData();
      state.medicines = seed.medicines;
      state.invoices = seed.invoices;
      saveCurrentState();
      setTimeout(() => showToast('Saved data could not be read, so sample data was restored.', 'warning', { duration: 4500 }), 500);
      return;
    }

    state.medicines = meds.map((m) => ({
      ...m,
      stock: Number(m.stock) || 0,
      unitPrice: Number(m.unitPrice) || 0
    }));
    state.invoices = invoices.map((inv) => ({
      ...inv,
      items: Array.isArray(inv.items) ? inv.items : []
    }));
  }

  /* ======================================================================
     6. TOASTS, MODALS & SIDEBAR
     ====================================================================== */

  function showToast(message, type = 'info', options = {}) {
    const container = $('#toast-container');
    if (!container) return;

    // Keep the stack short so notifications never bury the UI.
    while (container.children.length >= 4) {
      container.firstElementChild.remove();
    }

    const iconName = { success: 'check-circle', error: 'alert-circle', warning: 'alert-triangle', info: 'info' }[type] || 'info';
    const toast = document.createElement('div');
    toast.className = `toast toast--${type}`;
    toast.setAttribute('role', type === 'error' ? 'alert' : 'status');
    toast.dataset.toastId = String(++toastSequence);
    toast.innerHTML = `
      <span class="toast-icon">${icon(iconName)}</span>
      <p class="toast-message">${escapeHTML(message)}</p>
      <button type="button" class="toast-close" aria-label="Dismiss notification">${icon('x')}</button>
    `;

    let dismissed = false;
    let timer = null;

    const remove = () => {
      if (dismissed) return;
      dismissed = true;
      clearTimeout(timer);
      toast.classList.add('is-leaving');
      const cleanup = () => toast.remove();
      toast.addEventListener('animationend', cleanup, { once: true });
      setTimeout(cleanup, 280);
    };

    const schedule = (delay) => {
      clearTimeout(timer);
      timer = setTimeout(remove, delay);
    };

    toast.querySelector('.toast-close').addEventListener('click', remove);
    toast.addEventListener('mouseenter', () => clearTimeout(timer));
    toast.addEventListener('mouseleave', () => schedule(1400));

    container.appendChild(toast);
    schedule(options.duration != null ? options.duration : (type === 'error' ? 4200 : 3000));
  }

  // Elements that can actually receive keyboard focus. `a[href]` (not `[href]`)
  // keeps inline SVG <use href="..."> icons out of the tab order, and the
  // tabIndex / visibility checks skip anything hidden inside the dialog.
  function getFocusableElements(root) {
    return $$('button:not([disabled]), a[href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])', root)
      .filter((el) => el.tabIndex >= 0 && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden');
  }

  function openModal(id, preferredFocusSelector) {
    const modal = document.getElementById(id);
    if (!modal) return;

    if (openModalId && openModalId !== id) {
      closeModal(openModalId, { restoreFocus: false, silent: true });
    }

    modalReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    modal.hidden = false;
    openModalId = id;
    document.body.classList.add('modal-open');

    const focusTarget = (preferredFocusSelector && modal.querySelector(preferredFocusSelector)) ||
      modal.querySelector('[data-autofocus]') ||
      getFocusableElements(modal)[0];

    // Move focus once the dialog is painted. setTimeout (rather than rAF) also
    // runs when the tab is in the background, so the dialog is never opened
    // without an active focus target.
    window.setTimeout(() => {
      if (openModalId !== id) return;
      if (focusTarget && typeof focusTarget.focus === 'function') {
        focusTarget.focus({ preventScroll: true });
      }
    }, 0);
  }

  function closeModal(id, options = {}) {
    const modal = document.getElementById(id);
    if (!modal || modal.hidden) return;

    modal.hidden = true;
    if (openModalId === id) openModalId = null;
    if (!openModalId) document.body.classList.remove('modal-open');

    if (id === 'confirm-modal') state.confirmCallback = null;
    if (id === 'receipt-modal') {
      state.activeReceipt = null;
      const printArea = $('#print-area');
      if (printArea) printArea.innerHTML = '';
    }

    const shouldRestore = options.restoreFocus !== false && !options.silent;
    if (shouldRestore && modalReturnFocus && document.contains(modalReturnFocus)) {
      modalReturnFocus.focus({ preventScroll: true });
    }
    if (!openModalId) modalReturnFocus = null;
  }

  function openConfirm(options) {
    const tone = options.tone || 'danger';
    state.confirmCallback = typeof options.onConfirm === 'function' ? options.onConfirm : null;
    $('#confirm-title').textContent = options.title || 'Are you sure?';
    $('#confirm-message').innerHTML = options.messageHTML || '';
    $('#confirm-action-btn').textContent = options.confirmLabel || 'Confirm';
    $('#confirm-action-btn').className = `btn ${tone === 'danger' ? 'btn-danger' : 'btn-primary'}`;
    $('#confirm-cancel-btn').textContent = options.cancelLabel || 'Cancel';
    const iconBox = $('#confirm-icon');
    iconBox.className = `confirm-icon${tone === 'danger' ? ' confirm-icon--danger' : ''}`;
    iconBox.innerHTML = icon(tone === 'danger' ? 'alert-triangle' : 'refresh');
    openModal('confirm-modal', '#confirm-cancel-btn');
  }

  function handleConfirmAction() {
    const action = state.confirmCallback;
    state.confirmCallback = null;
    closeModal('confirm-modal', { restoreFocus: false });
    if (typeof action === 'function') action();
  }

  function openSidebar() {
    if (state.sidebarOpen) return;
    state.sidebarOpen = true;
    $('#sidebar').classList.add('is-open');
    $('#sidebar-overlay').classList.add('is-visible');
    $('#menu-toggle').setAttribute('aria-expanded', 'true');
    document.body.classList.add('sidebar-open');
    const closeBtn = $('#sidebar-close');
    if (closeBtn) window.setTimeout(() => closeBtn.focus({ preventScroll: true }), 60);
  }

  function closeSidebar(restoreFocus = true) {
    if (!state.sidebarOpen) return;
    state.sidebarOpen = false;
    $('#sidebar').classList.remove('is-open');
    $('#sidebar-overlay').classList.remove('is-visible');
    $('#menu-toggle').setAttribute('aria-expanded', 'false');
    document.body.classList.remove('sidebar-open');
    if (restoreFocus) {
      const toggle = $('#menu-toggle');
      if (toggle) toggle.focus({ preventScroll: true });
    }
  }

  function setView(view, options = {}) {
    if (!VIEW_TITLES[view]) view = 'dashboard';
    state.view = view;

    $$('[data-view-panel]').forEach((panel) => {
      panel.hidden = panel.dataset.viewPanel !== view;
    });

    $$('.nav-item[data-view]').forEach((item) => {
      const active = item.dataset.view === view;
      item.classList.toggle('is-active', active);
      if (active) item.setAttribute('aria-current', 'page');
      else item.removeAttribute('aria-current');
    });

    document.title = `${VIEW_TITLES[view]} · ${PHARMACY.name}`;

    // Refresh the view being shown so it always reflects current data.
    if (view === 'dashboard') renderDashboard();
    else if (view === 'inventory') renderInventory();
    else if (view === 'billing') renderBilling();
    else if (view === 'history') renderHistory();

    if (options.scroll !== false) window.scrollTo({ top: 0, behavior: 'auto' });
    closeSidebarNoFocus();

    if (options.focusHeading) {
      const heading = document.querySelector(`#view-${view} .page-heading h1`);
      if (heading) {
        heading.setAttribute('tabindex', '-1');
        heading.focus({ preventScroll: true });
      }
    }
  }

  function closeSidebarNoFocus() {
    if (!state.sidebarOpen) return;
    closeSidebar(false);
  }

  function updateNavBadges() {
    const invCount = $('#nav-count-inventory');
    const billCount = $('#nav-count-billing');
    const histCount = $('#nav-count-history');
    if (invCount) invCount.textContent = String(state.medicines.length);
    if (histCount) histCount.textContent = String(state.invoices.length);

    const cartUnits = getCartUnitCount();
    if (billCount) {
      billCount.textContent = String(cartUnits);
      billCount.hidden = cartUnits === 0;
    }
  }

  /* ======================================================================
     7A. DASHBOARD
     ====================================================================== */

  function renderAll() {
    updateNavBadges();
    renderDashboard();
    renderInventory();
    renderBilling();
    renderHistory();
    renderLocationSuggestions();
  }

  function renderDashboard() {
    const stats = getDashboardStats();
    const dateEl = $('#dashboard-date');
    if (dateEl) dateEl.textContent = formatLongDate(new Date());

    const kpiGrid = $('#kpi-grid');
    const lowTone = stats.lowStockCount > 0 ? 'amber' : 'emerald';
    const lowIcon = stats.lowStockCount > 0 ? 'alert-triangle' : 'check-circle';
    const expiryTone = (stats.expiringSoonCount > 0 || stats.expiredCount > 0) ? 'rose' : 'emerald';

    const lowMeta = stats.lowStockCount > 0
      ? `<strong>${formatNumber(stats.lowOnlyCount)}</strong> low &middot; <strong>${formatNumber(stats.outOfStockCount)}</strong> out of stock`
      : 'All medicines are well stocked';

    let expiryMeta = 'No batches near expiry';
    if (stats.expiringSoonCount > 0 && stats.expiredCount > 0) {
      expiryMeta = `<strong>${formatNumber(stats.expiringSoonCount)}</strong> within ${EXPIRING_SOON_DAYS} days &middot; <strong>${formatNumber(stats.expiredCount)}</strong> expired`;
    } else if (stats.expiringSoonCount > 0) {
      expiryMeta = `<strong>${formatNumber(stats.expiringSoonCount)}</strong> ${stats.expiringSoonCount === 1 ? 'batch' : 'batches'} within ${EXPIRING_SOON_DAYS} days`;
    } else if (stats.expiredCount > 0) {
      expiryMeta = `<strong>${formatNumber(stats.expiredCount)}</strong> expired ${stats.expiredCount === 1 ? 'batch needs' : 'batches need'} removal`;
    }

    const salesMeta = `<strong>${formatNumber(stats.todayInvoices.length)}</strong> ${stats.todayInvoices.length === 1 ? 'bill' : 'bills'} generated today`;

    kpiGrid.innerHTML = `
      <article class="kpi-card kpi-card--teal">
        <div class="kpi-top">
          <span class="kpi-label">Total Medicines</span>
          <span class="kpi-icon">${icon('package')}</span>
        </div>
        <p class="kpi-value" id="kpi-total-medicines">${formatNumber(stats.totalMedicines)}</p>
        <p class="kpi-meta"><strong>${formatNumber(stats.totalUnits)}</strong> units &middot; ${stats.categoryCounts} ${stats.categoryCounts === 1 ? 'category' : 'categories'}</p>
      </article>
      <article class="kpi-card kpi-card--${lowTone}">
        <div class="kpi-top">
          <span class="kpi-label">Low Stock Alerts</span>
          <span class="kpi-icon">${icon(lowIcon)}</span>
        </div>
        <p class="kpi-value" id="kpi-low-stock">${formatNumber(stats.lowStockCount)}</p>
        <p class="kpi-meta">${lowMeta}</p>
      </article>
      <article class="kpi-card kpi-card--${expiryTone}">
        <div class="kpi-top">
          <span class="kpi-label">Expiring Soon</span>
          <span class="kpi-icon">${icon('clock')}</span>
        </div>
        <p class="kpi-value" id="kpi-expiring-soon">${formatNumber(stats.expiringSoonCount)}</p>
        <p class="kpi-meta">${expiryMeta}</p>
      </article>
      <article class="kpi-card kpi-card--emerald">
        <div class="kpi-top">
          <span class="kpi-label">Today's Sales</span>
          <span class="kpi-icon">${icon('rupee')}</span>
        </div>
        <p class="kpi-value" id="kpi-todays-sales">${formatCurrency(stats.todaysSales)}</p>
        <p class="kpi-meta">${salesMeta}</p>
      </article>
    `;

    renderDashboardAlerts(stats);
  }

  function renderDashboardAlerts(stats) {
    const container = $('#dashboard-alerts');
    if (!container) return;
    const today = startOfDay(new Date());

    const lowSorted = stats.lowStockAlerts.slice().sort((a, b) => {
      return (Number(a.stock) - Number(b.stock)) || a.name.localeCompare(b.name);
    });

    const expiryList = state.medicines
      .filter((m) => {
        const status = getExpiryInfo(m.expiryDate, today).status;
        return status === 'expired' || status === 'expiring';
      })
      .sort((a, b) => {
        return (daysUntil(a.expiryDate, today) - daysUntil(b.expiryDate, today)) || a.name.localeCompare(b.name);
      });

    const lowRows = lowSorted.map((m) => {
      const stock = getStockInfo(m.stock);
      return `
        <tr>
          <td>
            <div class="med-cell">
              ${categoryAvatar(m.category)}
              <div>
                <p class="med-name">${escapeHTML(m.name)}</p>
                <p class="med-sub">${escapeHTML(m.saltName)}</p>
              </div>
            </div>
          </td>
          <td><span class="location-chip">${icon('pin')}${escapeHTML(m.location)}</span></td>
          <td><span class="alert-stock"><strong>${formatNumber(m.stock)}</strong><span>units</span></span></td>
          <td><span class="badge ${stock.badgeClass}">${stock.label}</span></td>
          <td class="td-right">
            <button type="button" class="icon-btn icon-btn-sm icon-btn-edit" data-edit-medicine="${escapeHTML(m.id)}" title="Restock or edit ${escapeHTML(m.name)}" aria-label="Edit ${escapeHTML(m.name)}">${icon('edit')}</button>
          </td>
        </tr>`;
    }).join('');

    const expiryRows = expiryList.map((m) => {
      const expiry = getExpiryInfo(m.expiryDate, today);
      return `
        <tr>
          <td>
            <div class="med-cell">
              ${categoryAvatar(m.category)}
              <div>
                <p class="med-name">${escapeHTML(m.name)}</p>
                <p class="med-sub">${escapeHTML(m.saltName)}</p>
              </div>
            </div>
          </td>
          <td><span class="batch-code">${escapeHTML(m.batchNo)}</span></td>
          <td>
            <span class="expiry-date">${formatDateISO(m.expiryDate)}</span>
            <span class="cell-note">${escapeHTML(expiry.relative)}</span>
          </td>
          <td><span class="badge ${expiry.badgeClass}">${expiry.label}</span></td>
          <td class="td-right">
            <button type="button" class="icon-btn icon-btn-sm icon-btn-edit" data-edit-medicine="${escapeHTML(m.id)}" title="Edit ${escapeHTML(m.name)}" aria-label="Edit ${escapeHTML(m.name)}">${icon('edit')}</button>
          </td>
        </tr>`;
    }).join('');

    const lowCount = stats.lowStockCount;
    const lowTone = lowCount > 0 ? 'amber' : 'green';
    const lowIconTone = lowCount > 0 ? 'amber' : 'green';
    const expiryCount = expiryList.length;
    const hasExpired = stats.expiredCount > 0;
    const expiryPillTone = hasExpired ? 'red' : (expiryCount > 0 ? 'amber' : 'green');
    const expiryIconTone = hasExpired ? 'red' : (expiryCount > 0 ? 'amber' : 'green');

    container.innerHTML = `
      <section class="card alert-card" aria-labelledby="low-stock-heading">
        <div class="alert-card-head">
          <div class="alert-title-wrap">
            <span class="alert-icon alert-icon--${lowIconTone}">${icon(lowCount > 0 ? 'alert-triangle' : 'check-circle')}</span>
            <div>
              <h2 id="low-stock-heading">Low Stock Medicines</h2>
              <p>Items with fewer than ${LOW_STOCK_THRESHOLD} units remaining</p>
            </div>
          </div>
          <span class="pill pill--${lowTone}">${escapeHTML(pluralize(lowCount, 'item'))}</span>
        </div>
        ${lowCount > 0 ? `
          <div class="alert-table-wrap">
            <table class="alert-table" aria-label="Low stock medicines">
              <thead>
                <tr>
                  <th scope="col">Medicine</th>
                  <th scope="col">Location</th>
                  <th scope="col">Stock</th>
                  <th scope="col">Status</th>
                  <th scope="col" class="th-right"><span class="sr-only">Action</span></th>
                </tr>
              </thead>
              <tbody>${lowRows}</tbody>
            </table>
          </div>` : `
          <div class="alert-empty">
            <span class="empty-icon">${icon('check-circle')}</span>
            <strong>All stocked up</strong>
            <span>No medicine is below ${LOW_STOCK_THRESHOLD} units.</span>
          </div>`}
        <div class="alert-card-foot">
          <span>${lowCount > 0 ? `${formatNumber(stats.lowOnlyCount)} low &middot; ${formatNumber(stats.outOfStockCount)} out of stock` : 'Stock levels look healthy.'}</span>
          <button type="button" class="text-link" data-goto="inventory">Open inventory ${icon('arrow-right')}</button>
        </div>
      </section>

      <section class="card alert-card" aria-labelledby="near-expiry-heading">
        <div class="alert-card-head">
          <div class="alert-title-wrap">
            <span class="alert-icon alert-icon--${expiryIconTone}">${icon(expiryCount > 0 ? 'clock' : 'check-circle')}</span>
            <div>
              <h2 id="near-expiry-heading">Near-Expiry / Expired Medicines</h2>
              <p>Expired batches and those expiring within ${EXPIRING_SOON_DAYS} days</p>
            </div>
          </div>
          <span class="pill pill--${expiryPillTone}">${escapeHTML(pluralize(expiryCount, 'batch', 'batches'))}</span>
        </div>
        ${expiryCount > 0 ? `
          <div class="alert-table-wrap">
            <table class="alert-table" aria-label="Near expiry and expired medicines">
              <thead>
                <tr>
                  <th scope="col">Medicine</th>
                  <th scope="col">Batch No.</th>
                  <th scope="col">Expiry Date</th>
                  <th scope="col">Status</th>
                  <th scope="col" class="th-right"><span class="sr-only">Action</span></th>
                </tr>
              </thead>
              <tbody>${expiryRows}</tbody>
            </table>
          </div>` : `
          <div class="alert-empty">
            <span class="empty-icon">${icon('check-circle')}</span>
            <strong>Nothing expiring soon</strong>
            <span>No batch is expiring within ${EXPIRING_SOON_DAYS} days.</span>
          </div>`}
        <div class="alert-card-foot">
          <span>${expiryCount > 0 ? `${formatNumber(stats.expiringSoonCount)} expiring soon &middot; ${formatNumber(stats.expiredCount)} expired` : 'All batches have a healthy shelf life.'}</span>
          <button type="button" class="text-link" data-goto="inventory">Review stock ${icon('arrow-right')}</button>
        </div>
      </section>
    `;
  }

  /* ======================================================================
     7B. INVENTORY & BOX LOCATOR
     ====================================================================== */

  function normalizeSearch(value) {
    return String(value == null ? '' : value).toLowerCase().replace(/\s+/g, ' ').trim();
  }

  function hasActiveInventoryFilters() {
    return Boolean(
      state.filters.search.trim() ||
      state.filters.category !== 'all' ||
      state.filters.stock !== 'all' ||
      state.filters.expiry !== 'all'
    );
  }

  function getFilteredMedicines() {
    const query = normalizeSearch(state.filters.search);
    const today = startOfDay(new Date());

    return sortMedicinesByName(state.medicines).filter((m) => {
      if (query) {
        const haystack = normalizeSearch([m.name, m.saltName, m.location, m.batchNo, m.category].join(' '));
        if (!haystack.includes(query)) return false;
      }
      if (state.filters.category !== 'all' && m.category !== state.filters.category) return false;
      if (state.filters.stock !== 'all' && getStockInfo(m.stock).status !== state.filters.stock) return false;
      if (state.filters.expiry !== 'all' && getExpiryInfo(m.expiryDate, today).status !== state.filters.expiry) return false;
      return true;
    });
  }

  function syncInventoryControls() {
    const searchInput = $('#inventory-search');
    if (searchInput && searchInput.value !== state.filters.search) searchInput.value = state.filters.search;
    const searchClear = $('#inventory-search-clear');
    if (searchClear) searchClear.hidden = state.filters.search.length === 0;
    const category = $('#inventory-category');
    if (category) category.value = state.filters.category;
    const stock = $('#inventory-stock');
    if (stock) stock.value = state.filters.stock;
    const expiry = $('#inventory-expiry');
    if (expiry) expiry.value = state.filters.expiry;
    const clearBtn = $('#inventory-clear-filters');
    if (clearBtn) clearBtn.hidden = !hasActiveInventoryFilters();
  }

  function renderInventory() {
    syncInventoryControls();

    const tbody = $('#inventory-tbody');
    const tableWrap = $('#inventory-table-wrap');
    const empty = $('#inventory-empty');
    const emptyTitle = $('#inventory-empty-title');
    const emptyText = $('#inventory-empty-text');
    const emptyAction = $('#inventory-empty-action');
    const info = $('#inventory-results-info');
    if (!tbody || !tableWrap || !empty) return;

    const total = state.medicines.length;
    const active = hasActiveInventoryFilters();
    const filtered = getFilteredMedicines();
    const today = startOfDay(new Date());

    if (total === 0) {
      info.textContent = 'No medicines in inventory yet';
    } else if (!active) {
      info.innerHTML = `Showing all <strong>${formatNumber(total)}</strong> ${total === 1 ? 'medicine' : 'medicines'}`;
    } else {
      info.innerHTML = `Showing <strong>${formatNumber(filtered.length)}</strong> of ${formatNumber(total)} ${total === 1 ? 'medicine' : 'medicines'} &middot; filters active`;
    }

    if (filtered.length === 0) {
      tableWrap.hidden = true;
      empty.hidden = false;
      if (total === 0) {
        emptyTitle.textContent = 'Your inventory is empty';
        emptyText.textContent = 'Add your first medicine to start tracking stock, batches and box locations.';
        emptyAction.textContent = 'Add Medicine';
        emptyAction.dataset.emptyAction = 'add';
        emptyAction.className = 'btn btn-primary';
      } else {
        emptyTitle.textContent = 'No medicines found';
        emptyText.textContent = 'No medicine matches your search and filters. Try a different name, salt or box location.';
        emptyAction.textContent = 'Clear all filters';
        emptyAction.dataset.emptyAction = 'clear';
        emptyAction.className = 'btn btn-secondary';
      }
      tbody.innerHTML = '';
      return;
    }

    tableWrap.hidden = false;
    empty.hidden = true;

    tbody.innerHTML = filtered.map((m) => {
      const stock = getStockInfo(m.stock);
      const expiry = getExpiryInfo(m.expiryDate, today);
      const safeName = escapeHTML(m.name);
      const safeId = escapeHTML(m.id);

      return `
        <tr>
          <td>
            <div class="med-cell">
              ${categoryAvatar(m.category)}
              <div>
                <p class="med-name">${safeName}</p>
                <p class="med-sub">${escapeHTML(m.saltName)}</p>
              </div>
            </div>
          </td>
          <td><span class="category-tag">${escapeHTML(m.category)}</span></td>
          <td><span class="batch-code">${escapeHTML(m.batchNo)}</span></td>
          <td><span class="location-chip" title="Storage location">${icon('pin')}${escapeHTML(m.location)}</span></td>
          <td>
            <div class="stock-cell">
              <div class="stock-number">
                <strong>${formatNumber(m.stock)}</strong><span>units</span>
                <span class="badge ${stock.badgeClass}">${stock.label}</span>
              </div>
            </div>
          </td>
          <td class="td-right price-cell">${formatCurrency(m.unitPrice)}</td>
          <td>
            <div class="expiry-cell">
              <div class="expiry-line">
                <span class="expiry-date">${formatDateISO(m.expiryDate)}</span>
                <span class="badge ${expiry.badgeClass}">${expiry.label}</span>
              </div>
              <span class="cell-note">${escapeHTML(expiry.relative)}</span>
            </div>
          </td>
          <td class="td-right">
            <div class="row-actions">
              <button type="button" class="icon-btn icon-btn-sm icon-btn-edit" data-edit-medicine="${safeId}" title="Edit ${safeName}" aria-label="Edit ${safeName}">${icon('edit')}</button>
              <button type="button" class="icon-btn icon-btn-sm icon-btn-danger" data-delete-medicine="${safeId}" title="Delete ${safeName}" aria-label="Delete ${safeName}">${icon('trash')}</button>
            </div>
          </td>
        </tr>`;
    }).join('');
  }

  function clearInventoryFilters(options = {}) {
    state.filters = { search: '', category: 'all', stock: 'all', expiry: 'all' };
    if (options.skipRender) return;
    renderInventory();
  }

  function renderLocationSuggestions() {
    const datalist = $('#location-suggestions');
    if (!datalist) return;
    const existing = state.medicines.map((m) => m.location).filter(Boolean);
    const unique = Array.from(new Set([...existing, ...LOCATION_SUGGESTIONS]))
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' }));
    datalist.innerHTML = unique.map((loc) => `<option value="${escapeHTML(loc)}"></option>`).join('');
  }

  /* ======================================================================
     7C. MEDICINE FORM (ADD / EDIT / DELETE)
     ====================================================================== */

  const MEDICINE_FIELD_NAMES = ['name', 'saltName', 'category', 'batchNo', 'location', 'stock', 'unitPrice', 'expiryDate'];
  const EXPIRY_HINT_DEFAULT = 'Expired batches can be recorded for stock records, but they cannot be billed.';

  function generateMedicineId() {
    return `med-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  }

  function clearMedicineErrors() {
    const form = $('#medicine-form');
    MEDICINE_FIELD_NAMES.forEach((name) => {
      const field = form.elements[name];
      if (field) field.removeAttribute('aria-invalid');
      const errorEl = document.getElementById(`error-${name}`);
      if (errorEl) {
        errorEl.hidden = true;
        errorEl.textContent = '';
      }
    });
  }

  function showMedicineErrors(errors) {
    clearMedicineErrors();
    const form = $('#medicine-form');
    MEDICINE_FIELD_NAMES.forEach((name) => {
      const message = errors[name];
      if (!message) return;
      const field = form.elements[name];
      if (field) field.setAttribute('aria-invalid', 'true');
      const errorEl = document.getElementById(`error-${name}`);
      if (errorEl) {
        errorEl.textContent = message;
        errorEl.hidden = false;
      }
    });
  }

  function validateMedicineInput(raw) {
    const errors = {};
    const name = String(raw.name || '').trim().replace(/\s+/g, ' ');
    const saltName = String(raw.saltName || '').trim().replace(/\s+/g, ' ');
    const category = String(raw.category || '').trim();
    const batchNo = String(raw.batchNo || '').trim().toUpperCase();
    const location = String(raw.location || '').trim().replace(/\s+/g, ' ');
    const stockRaw = String(raw.stock || '').trim();
    const priceRaw = String(raw.unitPrice || '').trim();
    const expiryDate = String(raw.expiryDate || '').trim();

    if (!name) errors.name = 'Medicine name is required.';
    else if (name.length < 2) errors.name = 'Name must be at least 2 characters.';
    else if (name.length > 80) errors.name = 'Name must be 80 characters or fewer.';

    if (!saltName) errors.saltName = 'Generic / salt name is required.';
    else if (saltName.length < 2) errors.saltName = 'Salt name must be at least 2 characters.';
    else if (saltName.length > 100) errors.saltName = 'Salt name must be 100 characters or fewer.';

    if (!CATEGORIES.includes(category)) errors.category = 'Select a category.';

    if (!batchNo) errors.batchNo = 'Batch number is required.';
    else if (!/^[A-Z0-9][A-Z0-9.\/\- ]{1,23}$/.test(batchNo)) errors.batchNo = 'Use 2–24 letters, numbers, dots, slashes or hyphens.';

    if (!location) errors.location = 'Storage location is required.';
    else if (location.length < 2) errors.location = 'Location must be at least 2 characters.';
    else if (location.length > 60) errors.location = 'Location must be 60 characters or fewer.';

    let stock = 0;
    if (!stockRaw) errors.stock = 'Stock quantity is required.';
    else if (!/^\d+$/.test(stockRaw)) errors.stock = 'Enter stock as a whole number (0 or more).';
    else {
      stock = Number(stockRaw);
      if (!Number.isFinite(stock) || stock < 0 || stock > MAX_STOCK) errors.stock = `Stock must be between 0 and ${formatNumber(MAX_STOCK)}.`;
    }

    let unitPrice = 0;
    if (!priceRaw) errors.unitPrice = 'Unit price is required.';
    else if (!/^\d+(\.\d{1,2})?$/.test(priceRaw)) errors.unitPrice = 'Enter a valid price with up to 2 decimals.';
    else {
      unitPrice = Number(priceRaw);
      if (!Number.isFinite(unitPrice) || unitPrice <= 0 || unitPrice > MAX_PRICE) errors.unitPrice = 'Price must be greater than 0 and up to ₹10,00,000.';
    }

    const expiryObj = parseISODate(expiryDate);
    if (!expiryDate) errors.expiryDate = 'Expiry date is required.';
    else if (!expiryObj) errors.expiryDate = 'Select a valid expiry date.';
    else {
      const year = expiryObj.getFullYear();
      if (year < 2000 || year > 2100) errors.expiryDate = 'Expiry year must be between 2000 and 2100.';
    }

    return {
      errors,
      data: {
        name, saltName, category, batchNo, location,
        stock: Number.isFinite(stock) ? stock : 0,
        unitPrice: Number.isFinite(unitPrice) ? round2(unitPrice) : 0,
        expiryDate
      }
    };
  }

  function updateExpiryHint() {
    const input = $('#med-expiry');
    const hint = $('#expiry-hint');
    if (!input || !hint) return;
    hint.classList.remove('is-warning');
    const exp = parseISODate(input.value);
    if (!exp) {
      hint.textContent = EXPIRY_HINT_DEFAULT;
      return;
    }
    const days = daysUntil(input.value);
    if (days < 0) {
      hint.classList.add('is-warning');
      hint.textContent = `This batch expired ${pluralize(Math.abs(days), 'day')} ago. It can be saved, but billing will block it.`;
    } else if (days <= EXPIRING_SOON_DAYS) {
      hint.classList.add('is-warning');
      hint.textContent = days === 0 ? 'This batch expires today and is still billable.' : `This batch expires in ${pluralize(days, 'day')} and is still billable.`;
    } else {
      hint.textContent = EXPIRY_HINT_DEFAULT;
    }
  }

  function openMedicineModal(mode, medicineId) {
    const form = $('#medicine-form');
    const editing = mode === 'edit';
    const medicine = editing ? findMedicine(medicineId) : null;

    if (editing && !medicine) {
      showToast('Medicine not found. It may have been deleted.', 'error');
      return;
    }

    form.reset();
    clearMedicineErrors();
    state.editingMedicineId = editing ? medicineId : null;

    $('#medicine-modal-eyebrow').textContent = editing ? 'Update record' : 'New record';
    $('#medicine-modal-title').textContent = editing ? 'Edit Medicine' : 'Add Medicine';
    const submitLabel = $('#medicine-submit-btn span');
    if (submitLabel) submitLabel.textContent = editing ? 'Save Changes' : 'Add Medicine';

    if (editing) {
      form.elements.name.value = medicine.name || '';
      form.elements.saltName.value = medicine.saltName || '';
      form.elements.category.value = medicine.category || '';
      form.elements.batchNo.value = medicine.batchNo || '';
      form.elements.location.value = medicine.location || '';
      form.elements.stock.value = medicine.stock != null ? String(medicine.stock) : '';
      form.elements.unitPrice.value = medicine.unitPrice != null ? String(medicine.unitPrice) : '';
      form.elements.expiryDate.value = medicine.expiryDate || '';
    }

    updateExpiryHint();
    renderLocationSuggestions();
    openModal('medicine-modal', '#med-name');
  }

  function focusAfterMedicineChange() {
    if (state.view === 'inventory') {
      const addBtn = $('#add-medicine-btn');
      if (addBtn) addBtn.focus({ preventScroll: true });
      return;
    }
    const heading = document.querySelector(`#view-${state.view} h1`);
    if (heading) {
      heading.setAttribute('tabindex', '-1');
      heading.focus({ preventScroll: true });
    }
  }

  function handleMedicineSubmit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const raw = {
      name: form.elements.name.value,
      saltName: form.elements.saltName.value,
      category: form.elements.category.value,
      batchNo: form.elements.batchNo.value,
      location: form.elements.location.value,
      stock: form.elements.stock.value,
      unitPrice: form.elements.unitPrice.value,
      expiryDate: form.elements.expiryDate.value
    };

    const { errors, data } = validateMedicineInput(raw);
    if (Object.keys(errors).length > 0) {
      showMedicineErrors(errors);
      const firstInvalidName = MEDICINE_FIELD_NAMES.find((name) => errors[name]);
      const firstInvalidField = firstInvalidName ? form.elements[firstInvalidName] : null;
      if (firstInvalidField) firstInvalidField.focus();
      showToast('Please fix the highlighted fields.', 'error');
      return;
    }

    const nowIso = new Date().toISOString();
    const editingId = state.editingMedicineId;
    let nextMedicines;
    let message;

    if (editingId) {
      const index = state.medicines.findIndex((m) => m.id === editingId);
      if (index === -1) {
        showToast('Medicine not found. It may have been deleted.', 'error');
        closeModal('medicine-modal');
        return;
      }
      nextMedicines = state.medicines.slice();
      nextMedicines[index] = { ...state.medicines[index], ...data, updatedAt: nowIso };
      message = 'Medicine updated';
    } else {
      nextMedicines = state.medicines.concat([{
        id: generateMedicineId(),
        ...data,
        createdAt: nowIso,
        updatedAt: nowIso
      }]);
      message = 'Medicine added';
    }

    const saved = saveCurrentState(nextMedicines, state.invoices);
    if (!saved) {
      showToast('Could not save the medicine. Please try again.', 'error');
      return;
    }

    state.medicines = nextMedicines;
    state.editingMedicineId = null;
    closeModal('medicine-modal', { restoreFocus: false });

    const cartChanged = reconcileCart(false);
    renderAll();
    showToast(message, 'success');
    if (cartChanged) showToast('Current bill was adjusted to match the available stock.', 'info');
    focusAfterMedicineChange();
  }

  function requestDeleteMedicine(medicineId) {
    const medicine = findMedicine(medicineId);
    if (!medicine) {
      showToast('Medicine not found. It may already have been deleted.', 'error');
      return;
    }

    openConfirm({
      title: 'Delete this medicine?',
      messageHTML: `
        <p>Remove <strong>${escapeHTML(medicine.name)}</strong> (Batch ${escapeHTML(medicine.batchNo)}) from inventory?</p>
        <p>It will also disappear from the Box Locator. Past invoices are not affected.</p>
      `,
      confirmLabel: 'Delete Medicine',
      cancelLabel: 'Keep Medicine',
      tone: 'danger',
      onConfirm: () => {
        const nextMedicines = state.medicines.filter((m) => m.id !== medicineId);
        if (!saveCurrentState(nextMedicines, state.invoices)) {
          showToast('Could not delete the medicine. Please try again.', 'error');
          return;
        }
        state.medicines = nextMedicines;
        const cartChanged = reconcileCart(false);
        renderAll();
        showToast('Medicine deleted', 'success');
        if (cartChanged) showToast('The deleted medicine was removed from the current bill.', 'info');
        focusAfterMedicineChange();
      }
    });
  }

  /* ======================================================================
     9. BILLING / POS & INVOICE CREATION
     ====================================================================== */

  const CHECKOUT_FIELDS = {
    customerName:    { inputId: 'customer-name',    errorId: 'error-customer-name' },
    customerPhone:   { inputId: 'customer-phone',   errorId: 'error-customer-phone' },
    discountPercent: { inputId: 'discount-percent', errorId: 'error-discount' },
    gstPercent:      { inputId: 'gst-percent',      errorId: 'error-gst' }
  };

  function getSaleInputsFromState() {
    return {
      customerName: state.sale.customerName,
      customerPhone: state.sale.customerPhone,
      discountPercent: state.sale.discountPercent,
      gstPercent: state.sale.gstPercent
    };
  }

  function readSaleInputsFromDom() {
    return {
      customerName: $('#customer-name') ? $('#customer-name').value : '',
      customerPhone: $('#customer-phone') ? $('#customer-phone').value : '',
      discountPercent: $('#discount-percent') ? $('#discount-percent').value : '0',
      gstPercent: $('#gst-percent') ? $('#gst-percent').value : String(DEFAULT_GST_PERCENT)
    };
  }

  function syncSaleInputsFromState() {
    Object.keys(CHECKOUT_FIELDS).forEach((key) => {
      const map = CHECKOUT_FIELDS[key];
      const el = document.getElementById(map.inputId);
      if (!el) return;
      // Never overwrite the field the user is actively editing.
      if (document.activeElement === el) return;
      const nextValue = state.sale[key] == null ? '' : String(state.sale[key]);
      if (el.value !== nextValue) el.value = nextValue;
    });
  }

  function sanitizeLivePercent(value) {
    if (String(value == null ? '' : value).trim() === '') return 0;
    const n = Number(value);
    if (!Number.isFinite(n)) return 0;
    return Math.min(100, Math.max(0, n));
  }

  function getCartUnitCount() {
    return state.cart.reduce((sum, entry) => sum + (Number(entry.qty) || 0), 0);
  }

  function getCartTotals() {
    const pricingLines = state.cart
      .map((entry) => {
        const medicine = findMedicine(entry.medicineId);
        return medicine ? { qty: entry.qty, unitPrice: medicine.unitPrice } : null;
      })
      .filter(Boolean);
    return computeTotals(
      pricingLines,
      sanitizeLivePercent(state.sale.discountPercent),
      sanitizeLivePercent(state.sale.gstPercent)
    );
  }

  // Drops deleted / expired / out-of-stock lines and caps quantities at the
  // available stock. Called after inventory edits, deletions and resets.
  function reconcileCart(showNotice = true) {
    let changed = false;
    const nextCart = [];

    state.cart.forEach((entry) => {
      const medicine = findMedicine(entry.medicineId);
      if (!medicine) {
        changed = true;
        return;
      }
      const availability = getAvailability(medicine);
      const stock = Number(medicine.stock) || 0;
      if (!availability.sellable || stock <= 0) {
        changed = true;
        return;
      }
      const nextQty = Math.min(Math.max(1, Number(entry.qty) || 1), stock);
      if (nextQty !== entry.qty) changed = true;
      nextCart.push({ medicineId: entry.medicineId, qty: nextQty });
    });

    if (changed) {
      state.cart = nextCart;
      if (showNotice) showToast('Current bill was adjusted to match available stock.', 'info');
    }
    return changed;
  }

  function renderBilling() {
    const posInput = $('#pos-search');
    if (posInput && posInput.value !== state.posSearch) posInput.value = state.posSearch;
    syncSaleInputsFromState();
    renderPosCatalog();
    renderCart();
  }

  function renderPosCatalog() {
    const input = $('#pos-search');
    if (input && input.value !== state.posSearch) input.value = state.posSearch;
    const clearBtn = $('#pos-search-clear');
    if (clearBtn) clearBtn.hidden = state.posSearch.length === 0;

    const billableCount = state.medicines.filter((m) => getAvailability(m).sellable).length;
    const countPill = $('#pos-billable-count');
    if (countPill) countPill.textContent = `${formatNumber(billableCount)} billable`;

    const results = $('#pos-results');
    const info = $('#pos-results-info');
    if (!results || !info) return;

    const today = startOfDay(new Date());
    const query = normalizeSearch(state.posSearch);
    let list = state.medicines.slice();

    if (query) {
      list = list.filter((m) => normalizeSearch([m.name, m.saltName, m.batchNo, m.location, m.category].join(' ')).includes(query));
    }

    // Billable medicines first, then alphabetical.
    list.sort((a, b) => {
      const availA = getAvailability(a, today).sellable ? 0 : 1;
      const availB = getAvailability(b, today).sellable ? 0 : 1;
      if (availA !== availB) return availA - availB;
      return a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
    });

    if (state.medicines.length === 0) {
      info.textContent = 'No medicines in inventory yet.';
    } else if (query) {
      info.textContent = `${list.length} ${list.length === 1 ? 'match' : 'matches'} for “${state.posSearch.trim()}”`;
    } else {
      info.textContent = `Showing all ${list.length} medicines — billable items appear first`;
    }

    if (list.length === 0) {
      if (state.medicines.length === 0) {
        results.innerHTML = `
          <div class="pos-empty">
            <span class="empty-icon">${icon('package')}</span>
            <h3>Inventory is empty</h3>
            <p>Add medicines in the Inventory tab before creating a bill.</p>
            <button type="button" class="btn btn-secondary btn-sm" data-goto="inventory">Go to Inventory</button>
          </div>`;
      } else {
        results.innerHTML = `
          <div class="pos-empty">
            <span class="empty-icon">${icon('search')}</span>
            <h3>No medicines found</h3>
            <p>Nothing matches “${escapeHTML(state.posSearch.trim())}”. Try another name, salt, batch or box location.</p>
            <button type="button" class="btn btn-secondary btn-sm" data-clear-pos-search>Clear search</button>
          </div>`;
      }
      return;
    }

    results.innerHTML = list.map((m) => buildPosItemHTML(m, today)).join('');
  }

  function buildPosItemHTML(medicine, today) {
    const availability = getAvailability(medicine, today);
    const expiry = availability.expiry;
    const stockInfo = getStockInfo(medicine.stock);
    const meta = getCategoryInfo(medicine.category);
    const cartEntry = state.cart.find((entry) => entry.medicineId === medicine.id);
    const inCart = cartEntry ? cartEntry.qty : 0;
    const stock = Number(medicine.stock) || 0;

    let badgeLabel = 'In Stock';
    let badgeClass = 'badge-green';
    let blocked = false;
    let buttonLabel = 'Add';

    if (!availability.sellable) {
      blocked = true;
      badgeLabel = availability.code === 'expired' ? 'Expired' : 'Out of Stock';
      badgeClass = 'badge-red';
      buttonLabel = availability.code === 'expired' ? 'Expired' : 'Out of Stock';
    } else {
      if (expiry.status === 'expiring') {
        badgeLabel = expiry.daysLeft === 0 ? 'Expires today' : `Expiring in ${expiry.daysLeft}d`;
        badgeClass = 'badge-amber';
      } else if (stockInfo.status === 'low') {
        badgeLabel = 'Low Stock';
        badgeClass = 'badge-amber';
      }
      if (inCart >= stock) {
        blocked = true;
        buttonLabel = 'Max in bill';
      } else if (inCart > 0) {
        buttonLabel = `Add · ${inCart}`;
      }
    }

    const stockText = availability.sellable
      ? `${formatNumber(stock)} in stock`
      : (availability.code === 'expired' ? `${formatNumber(stock)} in stock · blocked` : '0 in stock');

    return `
      <article class="pos-item${availability.sellable ? '' : ' pos-item--muted'}" data-pos-item="${escapeHTML(medicine.id)}">
        <span class="med-avatar cat-${meta.tone}" aria-hidden="true">${icon(meta.icon)}</span>
        <div class="pos-item-main">
          <div class="pos-item-head">
            <h3>${escapeHTML(medicine.name)}</h3>
            <span class="badge ${badgeClass}">${badgeLabel}</span>
          </div>
          <p class="pos-item-sub">${escapeHTML(medicine.saltName)} &middot; ${escapeHTML(medicine.category)} &middot; Batch ${escapeHTML(medicine.batchNo)}</p>
          <div class="pos-item-meta">
            <span class="location-chip" title="Storage location">${icon('pin')}${escapeHTML(medicine.location)}</span>
            <span class="pos-stock-text">${stockText}</span>
          </div>
        </div>
        <div class="pos-item-side">
          <p class="pos-price">${formatCurrency(medicine.unitPrice)}</p>
          <button type="button" class="btn-add${blocked ? ' btn-add--blocked' : ''}" data-add-medicine="${escapeHTML(medicine.id)}"${blocked ? ' aria-disabled="true"' : ''}>${buttonLabel}</button>
        </div>
      </article>`;
  }

  function renderCartHeader() {
    const units = getCartUnitCount();
    const lines = state.cart.length;
    const countBadge = $('#cart-item-count-badge');
    const summaryText = $('#cart-summary-text');
    const clearBtn = $('#clear-cart-btn');

    if (countBadge) countBadge.textContent = pluralize(units, 'item');
    if (summaryText) {
      summaryText.textContent = units === 0
        ? 'No items added yet'
        : `${pluralize(units, 'item')} · ${pluralize(lines, 'line')} in this bill`;
    }
    if (clearBtn) clearBtn.hidden = lines === 0;
    updateNavBadges();
  }

  function renderCartSummary() {
    const totals = getCartTotals();
    const subtotalEl = $('#summary-subtotal');
    const discountLabelEl = $('#summary-discount-label');
    const discountEl = $('#summary-discount');
    const taxableEl = $('#summary-taxable');
    const gstLabelEl = $('#summary-gst-label');
    const gstEl = $('#summary-gst');
    const totalEl = $('#summary-total');

    if (subtotalEl) subtotalEl.textContent = formatCurrency(totals.subtotal);
    if (discountLabelEl) discountLabelEl.textContent = `Discount (${formatPercent(totals.discountPercent)}%)`;
    if (discountEl) {
      discountEl.textContent = totals.discountAmount > 0 ? `-${formatCurrency(totals.discountAmount)}` : formatCurrency(0);
      discountEl.classList.toggle('is-positive', totals.discountAmount > 0);
    }
    if (taxableEl) taxableEl.textContent = formatCurrency(totals.taxableAmount);
    if (gstLabelEl) gstLabelEl.textContent = `GST (${formatPercent(totals.gstPercent)}%)`;
    if (gstEl) gstEl.textContent = formatCurrency(totals.gstAmount);
    if (totalEl) totalEl.textContent = formatCurrency(totals.grandTotal);
  }

  function renderCart() {
    const itemsEl = $('#cart-items');
    renderCartHeader();
    renderCartSummary();
    if (!itemsEl) return;

    if (state.cart.length === 0) {
      itemsEl.innerHTML = `
        <div class="cart-empty">
          <span class="cart-empty-icon">${icon('bag')}</span>
          <h3>Your bill is empty</h3>
          <p>Search for a medicine and add it to start billing. Expired and out-of-stock items are blocked automatically.</p>
        </div>`;
      return;
    }

    itemsEl.innerHTML = state.cart.map((entry) => {
      const medicine = findMedicine(entry.medicineId);
      if (!medicine) return '';
      const stock = Number(medicine.stock) || 0;
      const qty = entry.qty;
      const maxed = qty >= stock;
      const safeName = escapeHTML(medicine.name);
      const safeId = escapeHTML(medicine.id);

      return `
        <div class="cart-item" data-cart-item="${safeId}">
          <div class="cart-item-top">
            <div class="cart-item-name">
              <strong>${safeName}</strong>
              <span>${formatCurrency(medicine.unitPrice)} / unit &middot; ${formatNumber(stock)} in stock</span>
            </div>
            <button type="button" class="icon-btn icon-btn-sm icon-btn-danger" data-cart-remove="${safeId}" aria-label="Remove ${safeName} from bill" title="Remove from bill">${icon('trash')}</button>
          </div>
          <div class="cart-item-bottom">
            <div class="qty-wrap">
              <div class="qty-stepper" role="group" aria-label="Quantity for ${safeName}">
                <button type="button" class="qty-btn" data-cart-dec="${safeId}" aria-label="Decrease quantity of ${safeName}"${qty <= 1 ? ' disabled' : ''}>${icon('minus')}</button>
                <input type="number" class="qty-input" data-cart-qty="${safeId}" value="${qty}" min="1" max="${stock}" step="1" inputmode="numeric" aria-label="Quantity of ${safeName}">
                <button type="button" class="qty-btn${maxed ? ' is-blocked' : ''}" data-cart-inc="${safeId}" aria-label="Increase quantity of ${safeName}"${maxed ? ' aria-disabled="true"' : ''}>${icon('plus')}</button>
              </div>
              <span class="qty-max">Max ${formatNumber(stock)}</span>
            </div>
            <span class="cart-line-total">${formatCurrency(round2(qty * medicine.unitPrice))}</span>
          </div>
        </div>`;
    }).join('');
  }

  // Updates one cart row in place (quantity, line total and stepper button
  // states) without rebuilding the DOM, so focus stays inside the qty input
  // while the customer is typing.
  function updateCartItemControls(medicineId) {
    const entry = state.cart.find((item) => item.medicineId === medicineId);
    const medicine = findMedicine(medicineId);
    if (!entry || !medicine) return;
    const itemEl = document.querySelector(`.cart-item[data-cart-item="${CSS.escape(medicineId)}"]`);
    if (!itemEl) return;

    const stock = Number(medicine.stock) || 0;
    const maxed = entry.qty >= stock;
    const qtyInput = itemEl.querySelector('[data-cart-qty]');
    const decBtn = itemEl.querySelector('[data-cart-dec]');
    const incBtn = itemEl.querySelector('[data-cart-inc]');
    const lineTotal = itemEl.querySelector('.cart-line-total');

    if (qtyInput) {
      qtyInput.value = String(entry.qty);
      qtyInput.max = String(stock);
    }
    if (decBtn) decBtn.disabled = entry.qty <= 1;
    if (incBtn) {
      incBtn.classList.toggle('is-blocked', maxed);
      if (maxed) incBtn.setAttribute('aria-disabled', 'true');
      else incBtn.removeAttribute('aria-disabled');
    }
    if (lineTotal) lineTotal.textContent = formatCurrency(round2(entry.qty * medicine.unitPrice));
  }

  function addToCart(medicineId) {
    const medicine = findMedicine(medicineId);
    if (!medicine) {
      showToast('That medicine is no longer in inventory.', 'error');
      return;
    }

    const availability = getAvailability(medicine);
    if (!availability.sellable) {
      if (availability.code === 'expired') {
        showToast(`Cannot sell ${medicine.name} — this batch expired on ${formatDateISO(medicine.expiryDate)}.`, 'error');
      } else {
        showToast(`Cannot add ${medicine.name} — it is out of stock.`, 'error');
      }
      return;
    }

    const stock = Number(medicine.stock) || 0;
    const entry = state.cart.find((item) => item.medicineId === medicineId);
    const currentQty = entry ? entry.qty : 0;

    if (currentQty >= stock) {
      showToast(`Only ${pluralize(stock, 'unit')} of ${medicine.name} in stock.`, 'error');
      return;
    }

    if (entry) entry.qty += 1;
    else state.cart.push({ medicineId, qty: 1 });

    renderPosCatalog();
    renderCart();

    const nextQty = currentQty + 1;
    if (nextQty === 1) showToast(`${medicine.name} added to bill.`, 'success', { duration: 2400 });
    else showToast(`Quantity updated to ${nextQty} for ${medicine.name}.`, 'success', { duration: 2200 });
  }

  function incrementCart(medicineId) {
    const medicine = findMedicine(medicineId);
    const entry = state.cart.find((item) => item.medicineId === medicineId);
    if (!medicine || !entry) {
      addToCart(medicineId);
      return;
    }

    const availability = getAvailability(medicine);
    const stock = Number(medicine.stock) || 0;
    if (!availability.sellable) {
      showToast(`${medicine.name} is no longer available to sell.`, 'error');
      reconcileCart(false);
      renderPosCatalog();
      renderCart();
      return;
    }
    if (entry.qty >= stock) {
      showToast(`Only ${pluralize(stock, 'unit')} of ${medicine.name} in stock.`, 'error');
      return;
    }

    entry.qty += 1;
    renderPosCatalog();
    renderCart();
    showToast(`Quantity updated to ${entry.qty} for ${medicine.name}.`, 'success', { duration: 2000 });
  }

  function decrementCart(medicineId) {
    const medicine = findMedicine(medicineId);
    const entry = state.cart.find((item) => item.medicineId === medicineId);
    if (!entry) return;
    if (entry.qty <= 1) return; // the minus button is disabled at 1

    entry.qty -= 1;
    renderPosCatalog();
    renderCart();
    const name = medicine ? medicine.name : 'Item';
    showToast(`Quantity updated to ${entry.qty} for ${name}.`, 'success', { duration: 2000 });
  }

  function handleQtyInput(input) {
    const medicineId = input.dataset.cartQty;
    const entry = state.cart.find((item) => item.medicineId === medicineId);
    const medicine = medicineId ? findMedicine(medicineId) : null;
    if (!entry || !medicine) return;

    const raw = input.value.trim();
    if (raw === '') return; // wait for blur/change

    const num = Number(raw);
    if (!Number.isFinite(num) || !Number.isInteger(num) || num < 1) return; // handled on change

    const stock = Number(medicine.stock) || 0;
    if (num > stock) {
      entry.qty = stock;
      input.value = String(stock);
      input.dataset.justClamped = '1';
      renderPosCatalog();
      updateCartItemControls(medicineId);
      renderCartHeader();
      renderCartSummary();
      showToast(`Only ${pluralize(stock, 'unit')} of ${medicine.name} in stock — quantity capped at ${stock}.`, 'error');
      return;
    }

    if (num !== entry.qty) {
      entry.qty = num;
      renderPosCatalog();
      updateCartItemControls(medicineId);
      renderCartHeader();
      renderCartSummary();
    }
  }

  function handleQtyChange(input) {
    const medicineId = input.dataset.cartQty;
    const entry = state.cart.find((item) => item.medicineId === medicineId);
    const medicine = medicineId ? findMedicine(medicineId) : null;
    if (!entry || !medicine) return;

    const stock = Number(medicine.stock) || 0;
    const raw = input.value.trim();
    const num = Number(raw);
    const wasClamped = input.dataset.justClamped === '1';
    delete input.dataset.justClamped;

    if (wasClamped) return; // the error toast was already shown while typing

    if (raw === '' || !Number.isFinite(num) || !Number.isInteger(num) || num < 1) {
      entry.qty = 1;
      renderPosCatalog();
      renderCart();
      showToast('Quantity must be a whole number of at least 1.', 'error');
      return;
    }

    if (num > stock) {
      entry.qty = stock;
      renderPosCatalog();
      renderCart();
      showToast(`Only ${pluralize(stock, 'unit')} of ${medicine.name} in stock — quantity capped at ${stock}.`, 'error');
      return;
    }

    if (entry.qty !== num) {
      entry.qty = num;
      renderPosCatalog();
      renderCart();
    }
    showToast(`Quantity set to ${num} for ${medicine.name}.`, 'success', { duration: 2200 });
  }

  function removeFromCart(medicineId) {
    const index = state.cart.findIndex((item) => item.medicineId === medicineId);
    if (index === -1) return;
    const medicine = findMedicine(medicineId);
    state.cart.splice(index, 1);
    renderPosCatalog();
    renderCart();
    showToast(`${medicine ? medicine.name : 'Item'} removed from bill.`, 'info', { duration: 2200 });
  }

  function clearCart() {
    if (state.cart.length === 0) return;
    state.cart = [];
    renderPosCatalog();
    renderCart();
    showToast('Bill cleared.', 'info');
  }

  function clearPosSearch() {
    state.posSearch = '';
    renderPosCatalog();
    const input = $('#pos-search');
    if (input) input.focus({ preventScroll: true });
  }

  /* ---------- Checkout validation ---------- */

  function validatePercentField(raw, label) {
    const value = String(raw == null ? '' : raw).trim();
    const noun = label === 'GST rate' ? 'a GST rate' : 'a discount';
    if (value === '') return { valid: false, value: 0, error: `Enter ${noun} from 0 to 100.` };
    if (!/^\d+(\.\d{1,2})?$/.test(value)) return { valid: false, value: 0, error: `Enter ${noun} from 0 to 100 (up to 2 decimals).` };
    const n = Number(value);
    if (!Number.isFinite(n) || n < 0 || n > 100) {
      return { valid: false, value: clampPercent(n), error: `${label === 'GST rate' ? 'GST rate' : 'Discount'} must be between 0 and 100.` };
    }
    return { valid: true, value: n, error: '' };
  }

  function validateSaleDetails(raw) {
    const errors = {};
    const customerName = String(raw.customerName || '').trim().replace(/\s+/g, ' ');
    if (!customerName) errors.customerName = 'Customer name is required.';
    else if (customerName.length < 2) errors.customerName = 'Name must be at least 2 characters.';
    else if (customerName.length > 60) errors.customerName = 'Name must be 60 characters or fewer.';

    const rawPhone = String(raw.customerPhone || '').trim();
    let customerPhone = '';
    if (!rawPhone) {
      errors.customerPhone = 'Phone number is required.';
    } else if (!/^[+0-9()\-\s]+$/.test(rawPhone)) {
      errors.customerPhone = 'Use digits only (10-digit mobile number).';
    } else {
      customerPhone = normalizePhone(rawPhone);
      if (!/^[6-9]\d{9}$/.test(customerPhone)) errors.customerPhone = 'Enter a valid 10-digit mobile number.';
    }

    const discountCheck = validatePercentField(raw.discountPercent, 'discount');
    if (!discountCheck.valid) errors.discountPercent = discountCheck.error;

    const gstCheck = validatePercentField(raw.gstPercent, 'GST rate');
    if (!gstCheck.valid) errors.gstPercent = gstCheck.error;

    return {
      errors,
      data: {
        customerName,
        customerPhone,
        discountPercent: discountCheck.value,
        gstPercent: gstCheck.value
      }
    };
  }

  function clearCheckoutError(fieldKey) {
    const map = CHECKOUT_FIELDS[fieldKey];
    if (!map) return;
    const input = document.getElementById(map.inputId);
    const errorEl = document.getElementById(map.errorId);
    if (input) input.removeAttribute('aria-invalid');
    if (errorEl) {
      errorEl.hidden = true;
      errorEl.textContent = '';
    }
  }

  function clearCheckoutErrors() {
    Object.keys(CHECKOUT_FIELDS).forEach(clearCheckoutError);
  }

  function showCheckoutErrors(errors) {
    clearCheckoutErrors();
    Object.keys(CHECKOUT_FIELDS).forEach((fieldKey) => {
      const message = errors[fieldKey];
      if (!message) return;
      const map = CHECKOUT_FIELDS[fieldKey];
      const input = document.getElementById(map.inputId);
      const errorEl = document.getElementById(map.errorId);
      if (input) input.setAttribute('aria-invalid', 'true');
      if (errorEl) {
        errorEl.textContent = message;
        errorEl.hidden = false;
      }
    });
  }

  function focusFirstCheckoutError(errors) {
    const firstKey = Object.keys(CHECKOUT_FIELDS).find((key) => errors[key]);
    if (!firstKey) return;
    const input = document.getElementById(CHECKOUT_FIELDS[firstKey].inputId);
    if (input) input.focus({ preventScroll: false });
  }

  function handleSaleFieldInput(event) {
    const el = event.target;
    if (!el || !el.id) return;
    if (el.id === 'customer-name') {
      state.sale.customerName = el.value;
      clearCheckoutError('customerName');
    } else if (el.id === 'customer-phone') {
      state.sale.customerPhone = el.value;
      clearCheckoutError('customerPhone');
    } else if (el.id === 'discount-percent') {
      state.sale.discountPercent = el.value;
      clearCheckoutError('discountPercent');
      renderCartSummary();
    } else if (el.id === 'gst-percent') {
      state.sale.gstPercent = el.value;
      clearCheckoutError('gstPercent');
      renderCartSummary();
    }
  }

  function resetCheckoutFormDom() {
    const form = $('#checkout-form');
    if (form) form.reset();
    const name = $('#customer-name');
    const phone = $('#customer-phone');
    const discount = $('#discount-percent');
    const gst = $('#gst-percent');
    if (name) name.value = '';
    if (phone) phone.value = '';
    if (discount) discount.value = '0';
    if (gst) gst.value = String(DEFAULT_GST_PERCENT);
    clearCheckoutErrors();
  }

  function resetTransientUi() {
    state.cart = [];
    state.sale = {
      customerName: '',
      customerPhone: '',
      discountPercent: '0',
      gstPercent: String(DEFAULT_GST_PERCENT)
    };
    state.posSearch = '';
    state.historySearch = '';
    state.filters = { search: '', category: 'all', stock: 'all', expiry: 'all' };
    state.editingMedicineId = null;
    state.deletingMedicineId = null;
    resetCheckoutFormDom();
    const posInput = $('#pos-search');
    if (posInput) posInput.value = '';
    const historyInput = $('#history-search');
    if (historyInput) historyInput.value = '';
  }

  /* ---------- Invoice numbers & bill generation ---------- */

  function generateNextInvoiceId(now = new Date()) {
    const prefix = `INV-${dateKey(now)}-`;
    let maxSequence = 0;
    state.invoices.forEach((invoice) => {
      if (typeof invoice.id === 'string' && invoice.id.startsWith(prefix)) {
        const seq = parseInt(invoice.id.slice(prefix.length), 10);
        if (Number.isFinite(seq) && seq > maxSequence) maxSequence = seq;
      }
    });
    return `${prefix}${String(maxSequence + 1).padStart(3, '0')}`;
  }

  function buildInvoiceItems(cartEntries) {
    return cartEntries.map((entry) => {
      const medicine = findMedicine(entry.medicineId);
      return {
        medicineId: medicine.id,
        name: medicine.name,
        saltName: medicine.saltName,
        category: medicine.category,
        batchNo: medicine.batchNo,
        location: medicine.location,
        qty: entry.qty,
        unitPrice: medicine.unitPrice,
        lineTotal: round2(entry.qty * medicine.unitPrice)
      };
    });
  }

  function shakeCartCard() {
    const card = $('#pos-cart-card');
    if (!card) return;
    card.classList.remove('is-shaking');
    // Restart the CSS animation reliably.
    void card.offsetWidth;
    card.classList.add('is-shaking');
    window.setTimeout(() => card.classList.remove('is-shaking'), 480);
  }

  function handleGenerateBill(event) {
    event.preventDefault();

    // 1. Cart must contain at least one line.
    const cartEntries = state.cart.filter((entry) => findMedicine(entry.medicineId) && entry.qty > 0);
    if (cartEntries.length === 0) {
      shakeCartCard();
      showToast('Add at least one medicine before generating a bill.', 'error');
      const posInput = $('#pos-search');
      if (posInput) posInput.focus({ preventScroll: true });
      return;
    }

    // 2. Validate customer and charge fields.
    const rawSale = readSaleInputsFromDom();
    const validation = validateSaleDetails(rawSale);
    if (Object.keys(validation.errors).length > 0) {
      showCheckoutErrors(validation.errors);
      focusFirstCheckoutError(validation.errors);
      showToast('Please fix the highlighted bill details.', 'error');
      return;
    }
    clearCheckoutErrors();

    // 3. Re-check live stock and expiry right before charging.
    for (const entry of cartEntries) {
      const medicine = findMedicine(entry.medicineId);
      const availability = getAvailability(medicine);
      const stock = Number(medicine.stock) || 0;
      if (!availability.sellable) {
        reconcileCart(false);
        renderPosCatalog();
        renderCart();
        showToast(`${medicine.name} can no longer be sold (${availability.code === 'expired' ? 'expired batch' : 'out of stock'}). Bill not generated.`, 'error');
        return;
      }
      if (entry.qty > stock) {
        reconcileCart(false);
        renderPosCatalog();
        renderCart();
        showToast(`Only ${pluralize(stock, 'unit')} of ${medicine.name} in stock. Quantity adjusted — please review the bill.`, 'error');
        return;
      }
    }

    // 4. Build the invoice snapshot and totals.
    const now = new Date();
    const nowIso = now.toISOString();
    const items = buildInvoiceItems(cartEntries);
    const totals = computeTotals(items, validation.data.discountPercent, validation.data.gstPercent);
    const invoice = {
      id: generateNextInvoiceId(now),
      createdAt: nowIso,
      customerName: validation.data.customerName,
      customerPhone: validation.data.customerPhone,
      items,
      ...totals
    };

    // 5. Deduct stock and save both collections together.
    const qtyById = new Map(cartEntries.map((entry) => [entry.medicineId, entry.qty]));
    const nextMedicines = state.medicines.map((medicine) => {
      if (!qtyById.has(medicine.id)) return medicine;
      return {
        ...medicine,
        stock: Math.max(0, Number(medicine.stock) - qtyById.get(medicine.id)),
        updatedAt: nowIso
      };
    });
    const nextInvoices = [invoice].concat(state.invoices);

    if (!saveCurrentState(nextMedicines, nextInvoices)) {
      showToast('Could not save the bill. Please try again.', 'error');
      return;
    }

    state.medicines = nextMedicines;
    state.invoices = nextInvoices;

    // 6. Reset the checkout for the next customer and refresh every view.
    state.cart = [];
    state.posSearch = '';
    state.sale = {
      customerName: '',
      customerPhone: '',
      discountPercent: '0',
      gstPercent: String(DEFAULT_GST_PERCENT)
    };
    resetCheckoutFormDom();
    renderAll();

    // 7. Confirm and show the printable receipt.
    showToast(`Bill ${invoice.id} generated & stock updated.`, 'success', { duration: 3800 });
    openReceipt(invoice);
  }

  /* ======================================================================
     10. RECEIPT BUILDER & PRINT PREVIEW
     ====================================================================== */

  const BARCODE_PATTERN = [58, 86, 42, 74, 96, 52, 80, 36, 68, 92, 48, 76, 88, 44, 62, 98, 54, 72, 84, 40, 66, 90, 50, 70, 82, 46, 78, 94, 56, 60, 86, 42, 74, 68];

  // Returns a complete, self-contained receipt. Used in the modal preview and
  // copied into #print-area for printing (so only the bill is printed).
  function buildReceiptHTML(invoice) {
    const created = new Date(invoice.createdAt);
    const hasValidDate = !Number.isNaN(created.getTime());
    const dateLabel = hasValidDate ? formatDateObj(created) : '—';
    const timeLabel = hasValidDate ? formatTime(created) : '';
    const items = Array.isArray(invoice.items) ? invoice.items : [];

    const itemsHTML = items.map((item) => {
      const lineTotal = item.lineTotal != null ? item.lineTotal : round2((Number(item.qty) || 0) * (Number(item.unitPrice) || 0));
      return `
        <div class="receipt-item">
          <div class="receipt-item-name">${escapeHTML(item.name)}</div>
          <div class="receipt-item-row">
            <span>Batch ${escapeHTML(item.batchNo || '—')} &middot; ${formatNumber(item.qty)} &times; ${formatCurrency(item.unitPrice)}</span>
            <span>${formatCurrency(lineTotal)}</span>
          </div>
        </div>`;
    }).join('');

    const discountAmount = Number(invoice.discountAmount) || 0;
    const savingsHTML = discountAmount > 0
      ? `<p class="receipt-savings">You saved ${formatCurrency(discountAmount)} on this bill</p>`
      : '';

    const barcodeHTML = BARCODE_PATTERN.map((height) => `<span style="height:${height}%"></span>`).join('');
    const dateTimeLabel = timeLabel ? `${dateLabel}, ${timeLabel}` : dateLabel;

    return `
      <div class="receipt-paper" data-invoice-id="${escapeHTML(invoice.id)}">
        <div class="receipt-brand">
          <span class="receipt-logo" aria-hidden="true">+</span>
          <h3 class="receipt-store-name">${escapeHTML(PHARMACY.name)}</h3>
          <p class="receipt-store-tag">${escapeHTML(PHARMACY.tagline)}</p>
          <p class="receipt-store-meta">
            ${escapeHTML(PHARMACY.address)}<br>
            Phone: ${escapeHTML(PHARMACY.phone)}<br>
            GSTIN: ${escapeHTML(PHARMACY.gstin)}
          </p>
        </div>
        <hr class="receipt-rule">
        <div class="receipt-info">
          <div class="receipt-info-row"><span>Invoice No.</span><span>${escapeHTML(invoice.id)}</span></div>
          <div class="receipt-info-row"><span>Date &amp; Time</span><span>${escapeHTML(dateTimeLabel)}</span></div>
          <div class="receipt-info-row"><span>Customer</span><span>${escapeHTML(invoice.customerName || 'Walk-in Customer')}</span></div>
          <div class="receipt-info-row"><span>Phone</span><span>${escapeHTML(formatPhone(invoice.customerPhone))}</span></div>
        </div>
        <hr class="receipt-rule">
        <p class="receipt-section-label">Items</p>
        <div class="receipt-items">${itemsHTML || '<p class="receipt-item-name">No items recorded.</p>'}</div>
        <hr class="receipt-rule">
        <div class="receipt-totals">
          <div class="receipt-total-row"><span>Subtotal</span><span>${formatCurrency(invoice.subtotal)}</span></div>
          <div class="receipt-total-row"><span>Discount (${formatPercent(invoice.discountPercent)}%)</span><span>${discountAmount > 0 ? '-' : ''}${formatCurrency(discountAmount)}</span></div>
          <div class="receipt-total-row"><span>Taxable Value</span><span>${formatCurrency(invoice.taxableAmount)}</span></div>
          <div class="receipt-total-row"><span>GST (${formatPercent(invoice.gstPercent)}%)</span><span>${formatCurrency(invoice.gstAmount)}</span></div>
          <div class="receipt-total-row receipt-total-row--grand"><span>GRAND TOTAL</span><span>${formatCurrency(invoice.grandTotal)}</span></div>
        </div>
        ${savingsHTML}
        <hr class="receipt-rule">
        <div class="receipt-footer">
          <strong>Thank you for choosing ${escapeHTML(PHARMACY.name)}!</strong>
          <p>Wishing you good health. Keep all medicines out of reach of children.<br>Store in a cool, dry place.</p>
        </div>
        <div class="receipt-barcode" aria-hidden="true">${barcodeHTML}</div>
        <p class="receipt-invoice-id">${escapeHTML(invoice.id)}</p>
      </div>`;
  }

  function openReceipt(invoice) {
    if (!invoice) {
      showToast('Invoice not found.', 'error');
      return;
    }
    state.activeReceipt = invoice;
    const html = buildReceiptHTML(invoice);
    const receiptBody = $('#receipt-body');
    const printArea = $('#print-area');
    if (receiptBody) {
      receiptBody.innerHTML = html;
      receiptBody.scrollTop = 0;
    }
    if (printArea) printArea.innerHTML = html;

    const titleEl = $('#receipt-modal-title');
    const subtitleEl = $('#receipt-modal-subtitle');
    if (titleEl) titleEl.textContent = 'Bill Preview';
    if (subtitleEl) subtitleEl.textContent = `${invoice.id} · ${formatDateTime(invoice.createdAt)}`;
    openModal('receipt-modal', '#print-bill-btn');
  }

  function handlePrintBill() {
    if (!state.activeReceipt) {
      showToast('Open an invoice before printing.', 'error');
      return;
    }
    // The @media print rules hide everything except #print-area.
    window.print();
  }

  /* ======================================================================
     11. SALES HISTORY
     ====================================================================== */

  function getFilteredInvoices() {
    const query = normalizeSearch(state.historySearch);
    return state.invoices
      .filter((invoice) => {
        if (!query) return true;
        const haystack = normalizeSearch([
          invoice.id,
          invoice.customerName,
          invoice.customerPhone,
          formatPhone(invoice.customerPhone)
        ].join(' '));
        return haystack.includes(query);
      })
      .sort((a, b) => {
        const timeA = new Date(a.createdAt).getTime() || 0;
        const timeB = new Date(b.createdAt).getTime() || 0;
        if (timeB !== timeA) return timeB - timeA;
        return String(b.id || '').localeCompare(String(a.id || ''));
      });
  }

  function renderHistory() {
    const searchInput = $('#history-search');
    if (searchInput && searchInput.value !== state.historySearch) searchInput.value = state.historySearch;
    const searchClear = $('#history-search-clear');
    if (searchClear) searchClear.hidden = state.historySearch.length === 0;

    const summaryEl = $('#history-summary');
    const tbody = $('#history-tbody');
    const tableWrap = $('#history-table-wrap');
    const empty = $('#history-empty');
    const emptyTitle = $('#history-empty-title');
    const emptyText = $('#history-empty-text');
    const emptyAction = $('#history-empty-action');
    const info = $('#history-results-info');
    if (!summaryEl || !tbody || !tableWrap || !empty) return;

    const totalInvoices = state.invoices.length;
    const allTimeRevenue = round2(state.invoices.reduce((sum, inv) => sum + (Number(inv.grandTotal) || 0), 0));
    const today = startOfDay(new Date());
    const todayInvoices = getTodayInvoices(today);
    const todayRevenue = round2(todayInvoices.reduce((sum, inv) => sum + (Number(inv.grandTotal) || 0), 0));

    summaryEl.innerHTML = `
      <div class="summary-tile">
        <span class="summary-tile-icon summary-tile-icon--emerald">${icon('rupee')}</span>
        <div>
          <span class="summary-tile-label">All-time revenue</span>
          <strong id="history-revenue-total">${formatCurrency(allTimeRevenue)}</strong>
        </div>
      </div>
      <div class="summary-tile">
        <span class="summary-tile-icon summary-tile-icon--teal">${icon('receipt')}</span>
        <div>
          <span class="summary-tile-label">Invoices generated</span>
          <strong id="history-invoice-count">${formatNumber(totalInvoices)}</strong>
        </div>
      </div>
      <div class="summary-tile">
        <span class="summary-tile-icon summary-tile-icon--amber">${icon('trending-up')}</span>
        <div>
          <span class="summary-tile-label">Today's revenue</span>
          <strong id="history-today-total">${formatCurrency(todayRevenue)}</strong>
        </div>
      </div>
    `;

    const filtered = getFilteredInvoices();
    const query = normalizeSearch(state.historySearch);

    if (totalInvoices === 0) {
      info.textContent = 'No invoices yet';
    } else if (query) {
      info.innerHTML = `Showing <strong>${formatNumber(filtered.length)}</strong> of ${formatNumber(totalInvoices)} ${totalInvoices === 1 ? 'invoice' : 'invoices'}`;
    } else {
      info.innerHTML = `<strong>${formatNumber(totalInvoices)}</strong> ${totalInvoices === 1 ? 'invoice' : 'invoices'} &middot; newest first`;
    }

    if (filtered.length === 0) {
      tableWrap.hidden = true;
      empty.hidden = false;
      if (totalInvoices === 0) {
        emptyTitle.textContent = 'No bills yet';
        emptyText.textContent = 'Generated bills will appear here for review and reprinting.';
        emptyAction.textContent = 'Create your first bill';
        emptyAction.dataset.emptyAction = 'bill';
        emptyAction.className = 'btn btn-primary';
      } else {
        emptyTitle.textContent = 'No matching invoices';
        emptyText.textContent = `No invoice matches “${state.historySearch.trim()}”. Try an invoice number, customer name or phone number.`;
        emptyAction.textContent = 'Clear search';
        emptyAction.dataset.emptyAction = 'clear-search';
        emptyAction.className = 'btn btn-secondary';
      }
      tbody.innerHTML = '';
      return;
    }

    tableWrap.hidden = false;
    empty.hidden = true;

    tbody.innerHTML = filtered.map((invoice) => {
      const created = new Date(invoice.createdAt);
      const validDate = !Number.isNaN(created.getTime());
      const items = Array.isArray(invoice.items) ? invoice.items : [];
      const units = items.reduce((sum, item) => sum + (Number(item.qty) || 0), 0);
      const safeId = escapeHTML(invoice.id);

      return `
        <tr>
          <td><span class="invoice-code">${icon('receipt')}${safeId}</span></td>
          <td>
            <div class="history-when">
              <strong>${validDate ? formatDateObj(created) : '—'}</strong>
              <span>${validDate ? formatTime(created) : ''}</span>
            </div>
          </td>
          <td>
            <div class="history-customer">
              <strong>${escapeHTML(invoice.customerName || 'Walk-in Customer')}</strong>
              <span>${escapeHTML(formatPhone(invoice.customerPhone))}</span>
            </div>
          </td>
          <td><span class="items-count">${icon('bag')}${escapeHTML(pluralize(units, 'item'))}</span></td>
          <td class="td-right history-total">${formatCurrency(invoice.grandTotal)}</td>
          <td class="td-right">
            <button type="button" class="btn btn-secondary btn-sm" data-view-invoice="${safeId}">
              ${icon('eye')}
              <span>View / Reprint</span>
            </button>
          </td>
        </tr>`;
    }).join('');
  }

  function handleViewInvoice(invoiceId) {
    const invoice = state.invoices.find((inv) => inv.id === invoiceId);
    if (!invoice) {
      showToast('Invoice not found. It may have been removed by a reset.', 'error');
      return;
    }
    openReceipt(invoice);
  }

  function clearHistorySearch() {
    state.historySearch = '';
    renderHistory();
    const input = $('#history-search');
    if (input) input.focus({ preventScroll: true });
  }

  /* ======================================================================
     12. RESET / LOAD SAMPLE DATA
     ====================================================================== */

  function requestResetData() {
    openConfirm({
      title: 'Reset all data?',
      messageHTML: `
        <p>This replaces your current inventory and invoices with the original <strong>12 sample medicines</strong> and <strong>3 sample bills</strong>.</p>
        <p>Any medicines you added, edits you made and bills you generated will be removed. This cannot be undone.</p>
      `,
      confirmLabel: 'Reset & Load Sample Data',
      cancelLabel: 'Cancel',
      tone: 'danger',
      onConfirm: () => {
        const seed = createSeedData();
        if (!saveCurrentState(seed.medicines, seed.invoices)) {
          showToast('Could not reset data. Please try again.', 'error');
          return;
        }
        state.medicines = seed.medicines;
        state.invoices = seed.invoices;
        resetTransientUi();
        setView('dashboard', { focusHeading: true });
        renderAll();
        showToast('Sample data loaded — 12 medicines and 3 sample bills restored.', 'success', { duration: 3600 });
      }
    });
  }

  /* ======================================================================
     13. EVENT BINDINGS & INITIALISATION
     ====================================================================== */

  function bindEvents() {
    /* ----- Sidebar & navigation ----- */
    $('#menu-toggle').addEventListener('click', openSidebar);
    $('#sidebar-close').addEventListener('click', () => closeSidebar(true));
    $('#sidebar-overlay').addEventListener('click', () => closeSidebar(true));

    $$('.nav-item[data-view]').forEach((item) => {
      item.addEventListener('click', () => setView(item.dataset.view, { focusHeading: true }));
    });

    window.addEventListener('resize', () => {
      if (window.innerWidth > 1180 && state.sidebarOpen) closeSidebar(false);
    });

    /* ----- Dashboard / global action buttons (delegated) ----- */
    document.addEventListener('click', (event) => {
      const goto = event.target.closest('[data-goto]');
      if (goto) {
        setView(goto.dataset.goto, { focusHeading: true });
        return;
      }

      const closeTrigger = event.target.closest('[data-close-modal]');
      if (closeTrigger) {
        closeModal(closeTrigger.dataset.closeModal);
        return;
      }

      const addBtn = event.target.closest('[data-add-medicine]');
      if (addBtn) {
        addToCart(addBtn.dataset.addMedicine);
        return;
      }

      const editBtn = event.target.closest('[data-edit-medicine]');
      if (editBtn) {
        openMedicineModal('edit', editBtn.dataset.editMedicine);
        return;
      }

      const deleteBtn = event.target.closest('[data-delete-medicine]');
      if (deleteBtn) {
        requestDeleteMedicine(deleteBtn.dataset.deleteMedicine);
        return;
      }

      const viewInvoiceBtn = event.target.closest('[data-view-invoice]');
      if (viewInvoiceBtn) {
        handleViewInvoice(viewInvoiceBtn.dataset.viewInvoice);
        return;
      }

      const clearPosBtn = event.target.closest('[data-clear-pos-search]');
      if (clearPosBtn) {
        clearPosSearch();
      }
    });

    /* ----- Inventory: search, filters, add ----- */
    $('#add-medicine-btn').addEventListener('click', () => openMedicineModal('add'));

    $('#inventory-search').addEventListener('input', (event) => {
      state.filters.search = event.target.value;
      renderInventory();
    });

    $('#inventory-search-clear').addEventListener('click', () => {
      state.filters.search = '';
      renderInventory();
      $('#inventory-search').focus({ preventScroll: true });
    });

    $('#inventory-category').addEventListener('change', (event) => {
      state.filters.category = event.target.value;
      renderInventory();
    });

    $('#inventory-stock').addEventListener('change', (event) => {
      state.filters.stock = event.target.value;
      renderInventory();
    });

    $('#inventory-expiry').addEventListener('change', (event) => {
      state.filters.expiry = event.target.value;
      renderInventory();
    });

    $('#inventory-clear-filters').addEventListener('click', () => {
      clearInventoryFilters();
      showToast('Inventory filters cleared.', 'info', { duration: 2000 });
    });

    $('#inventory-empty-action').addEventListener('click', (event) => {
      if (event.currentTarget.dataset.emptyAction === 'add') {
        openMedicineModal('add');
      } else {
        clearInventoryFilters();
      }
    });

    /* ----- Medicine form ----- */
    $('#medicine-form').addEventListener('submit', handleMedicineSubmit);

    const clearFieldError = (field) => {
      if (!field || !field.name) return;
      if (!MEDICINE_FIELD_NAMES.includes(field.name)) return;
      field.removeAttribute('aria-invalid');
      const errorEl = document.getElementById(`error-${field.name}`);
      if (errorEl) {
        errorEl.hidden = true;
        errorEl.textContent = '';
      }
    };

    $('#medicine-form').addEventListener('input', (event) => {
      clearFieldError(event.target);
      if (event.target.name === 'expiryDate') updateExpiryHint();
    });

    $('#medicine-form').addEventListener('change', (event) => {
      clearFieldError(event.target);
      if (event.target.name === 'expiryDate') updateExpiryHint();
    });

    /* ----- POS: search, cart, checkout ----- */
    $('#pos-search').addEventListener('input', (event) => {
      state.posSearch = event.target.value;
      renderPosCatalog();
    });

    $('#pos-search-clear').addEventListener('click', clearPosSearch);
    $('#clear-cart-btn').addEventListener('click', clearCart);

    const cartItemsEl = $('#cart-items');

    cartItemsEl.addEventListener('click', (event) => {
      const removeBtn = event.target.closest('[data-cart-remove]');
      if (removeBtn) {
        removeFromCart(removeBtn.dataset.cartRemove);
        return;
      }
      const decBtn = event.target.closest('[data-cart-dec]');
      if (decBtn) {
        decrementCart(decBtn.dataset.cartDec);
        return;
      }
      const incBtn = event.target.closest('[data-cart-inc]');
      if (incBtn) {
        incrementCart(incBtn.dataset.cartInc);
      }
    });

    cartItemsEl.addEventListener('input', (event) => {
      if (event.target.matches('[data-cart-qty]')) handleQtyInput(event.target);
    });

    cartItemsEl.addEventListener('change', (event) => {
      if (event.target.matches('[data-cart-qty]')) handleQtyChange(event.target);
    });

    const checkoutForm = $('#checkout-form');
    checkoutForm.addEventListener('input', handleSaleFieldInput);
    checkoutForm.addEventListener('submit', handleGenerateBill);

    /* ----- Receipt modal & confirmation modal ----- */
    $('#print-bill-btn').addEventListener('click', handlePrintBill);
    $('#confirm-action-btn').addEventListener('click', handleConfirmAction);
    $('#confirm-cancel-btn').addEventListener('click', () => closeModal('confirm-modal'));

    /* ----- Sales history ----- */
    $('#history-search').addEventListener('input', (event) => {
      state.historySearch = event.target.value;
      renderHistory();
    });

    $('#history-search-clear').addEventListener('click', clearHistorySearch);

    $('#history-empty-action').addEventListener('click', (event) => {
      if (event.currentTarget.dataset.emptyAction === 'bill') {
        setView('billing', { focusHeading: true });
      } else {
        clearHistorySearch();
      }
    });

    /* ----- Reset button ----- */
    $('#reset-data-btn').addEventListener('click', requestResetData);

    /* ----- Keyboard: Escape closes the top layer, Tab is trapped in modals ----- */
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        if (openModalId) {
          event.preventDefault();
          closeModal(openModalId);
          return;
        }
        if (state.sidebarOpen) {
          event.preventDefault();
          closeSidebar(true);
        }
        return;
      }

      if (event.key === 'Tab' && openModalId) {
        const modal = document.getElementById(openModalId);
        if (!modal) return;
        const focusables = getFocusableElements(modal);
        if (focusables.length === 0) {
          event.preventDefault();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;

        if (!modal.contains(active)) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus();
        } else if (event.shiftKey && active === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && active === last) {
          event.preventDefault();
          first.focus();
        }
      }
    });
  }

  function init() {
    // Put the configured pharmacy name in the sidebar, mobile header and footer.
    $$('[data-pharmacy-name]').forEach((el) => { el.textContent = PHARMACY.name; });

    loadInitialData();
    bindEvents();

    // Keep the form defaults and initial state in sync, then paint every view.
    resetCheckoutFormDom();
    renderAll();
    setView('dashboard', { scroll: false, focusHeading: false });
  }

  init();
})();
