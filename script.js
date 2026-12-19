/* ============================================================================
   ATASO BOOK INDUSTRIES — Stock Inventory Management & Billing ERP
   Supabase PostgreSQL + Realtime Cross-Device Sync (Direct Single-Owner Mode)
   ============================================================================ */

'use strict';

// ----------------------------------------------------------------------------
// 1. APPLICATION STATE
// ----------------------------------------------------------------------------
const APP_STATE = {
  supabase: null,
  profile: {
    id: null,
    username: '',
    email: '',
    full_name: 'Authorized User',
    role: 'staff',
    role_type: 'LIMITED_ACCESS',
    role_label: 'Limited Access User',
    is_original_owner: false,
    can_cancel_invoices: false,
    must_change_password: false,
    is_active: true,
    is_removed: false
  },
  userPermissions: {},
  allUsers: [],
  allUserPermissions: [],
  customRoles: [],
  securityDevices: [],
  securitySessions: [],
  securityActivity: [],
  currentSessionId: null,
  currentSessionCode: '',
  currentSessionStatus: 'CHECKING',
  currentDeviceInfo: null,
  sessionHeartbeatTimer: null,
  isSessionRevoked: false,
  isAuthBusy: false,
  activeUmTab: 'users',
  realtimeChannel: null,
  realtimeTimer: null,
  reconnectTimer: null,
  reconnectAttempts: 0,
  isSyncing: false,
  company: {
    company_name: 'ATASO BOOK INDUSTRIES',
    address: 'No. 5, Dehianga, Muruthalawa, Kandy, Sri Lanka.',
    phone_numbers: '0777 860 495 | 0777 278 126 | 0773 666 939',
    logo_data_url: null,
    default_first_discount_pct: 25
  },
  categories: [],
  products: [],
  duplicateReviews: [],
  customers: [],
  salespeople: [],
  salespersonStock: [],
  invoices: [],
  invoiceItems: [],
  factoryDispatches: [],
  salespersonDispatches: [],
  dispatchItems: [],
  returns: [],
  returnItems: [],
  returnApprovals: [],
  returnSettlements: [],
  stockMovements: [],
  users: [],
  billingCart: [],
  factoryDispatchCart: [],
  spDispatchCart: [],
  editingCartLine: { bill: null, spd: null },
  editingInvoiceId: null,
  editingInvoiceNo: '',
  editingInvoiceOriginalItems: [],
  editingInvoiceOriginalCustSpId: null,
  editingSpDispatchId: null,
  editingSpDispatchNo: '',
  editingSpDispatchOriginalItems: [],
  editingSpDispatchOriginalSpId: null,
  srEntryItems: [],
  crEntryItems: [],
  editingReturnId: { SALESPERSON: null, CUSTOMER: null },
  returnsSchemaReady: true,
  spStockSchemaReady: true,
  excelImportRows: [],
  lastReport: null,
  pendingLogoDataUrl: undefined,
  lastBillingCustId: '',
  printPrefs: { bill: 'a4', spd: 'a4' },
  currentView: 'dashboard',
  notificationsSchemaReady: true,
  notifications: [],
  notificationReadIds: new Set(),
  pushSubscriptions: [],
  notificationState: null,
  pushVapidPublicKey: '',
  pushRegistration: null,
  lowStockSchedulerTimer: null,
  lastPushedNotifIds: new Set()
};

const VIEW_META = {
  'dashboard': { title: 'Dashboard', subtitle: 'Real-time Warehouse Stock (Available Stock), dispatches & billing overview' },
  'stock': { title: 'Warehouse Stock Inventory', subtitle: 'Warehouse Stock (Available Stock): Opening stock, manual adjustments & alerts' },
  'categories': { title: 'Categories', subtitle: 'Manage book & stationery product categories' },
  'products': { title: 'Products', subtitle: 'Master item list, retail prices & duplicate review' },
  'factory-dispatch': { title: 'Factory Dispatch (Goods IN)', subtitle: 'Factory Dispatch: Goods IN to Warehouse (+ increases available stock)' },
  'customers': { title: 'Customers', subtitle: 'Manage customer accounts & individual additional discounts' },
  'billing': { title: 'Customer Billing (Goods OUT)', subtitle: 'Customer Billing: Goods OUT to Customer (- deducts warehouse stock)' },
  'invoices': { title: 'Invoice History', subtitle: 'Search, print, download PDF, cancel or delete invoices' },
  'salespeople': { title: 'Salespeople', subtitle: 'Manage sales representatives' },
  'salesperson-dispatch': { title: 'Salesperson Dispatch (Goods OUT)', subtitle: 'Salesperson Dispatch: Goods OUT to Salesperson (- deducts warehouse stock, no pricing)' },
  'salesperson-invoices': { title: 'Salesperson Invoice History', subtitle: 'Auto-linked Customer Billing dispatches & manual salesperson dispatch invoices' },
  'salesperson-returns': { title: 'Salesperson Returns (Goods IN)', subtitle: 'Salesperson Returns: Receive, inspect conditions & increase warehouse stock for approved good units' },
  'customer-returns': { title: 'Customer Returns (Goods IN)', subtitle: 'Customer Returns: Invoice-linked returns, condition inspection & credit/refund settlements' },
  'reports': { title: 'Reports', subtitle: 'Warehouse stock, IN/OUT dispatch, invoice, returns & movement reports with PDF/Excel export' },
  'notifications': { title: 'Notification Centre & Activity Log', subtitle: 'Real-time operational alerts, 2-hour low-stock checks & permanent Main ERP activity log' },
  'user-management': { title: 'User Management & Security', subtitle: 'Owner RBAC controls, module permissions, custom roles, sessions & login activity' },
  'settings': { title: 'Settings', subtitle: 'Company branding, account PIN/password & Realtime cloud sync' },
  'access-denied': { title: 'Access Denied', subtitle: 'Your role does not allow viewing this ERP module' }
};

const REALTIME_TABLES = [
  'products',
  'categories',
  'customers',
  'salespeople',
  'salesperson_product_stock',
  'customer_invoices',
  'invoice_items',
  'factory_dispatches',
  'salesperson_dispatches',
  'dispatch_items',
  'returns',
  'return_items',
  'return_approvals',
  'customer_return_settlements',
  'stock_movements',
  'company_settings',
  'product_duplicate_reviews',
  'user_profiles',
  'user_module_permissions',
  'custom_role_templates',
  'known_erp_devices',
  'erp_device_sessions',
  'security_login_activity',
  'erp_notifications',
  'erp_notification_reads',
  'erp_push_subscriptions',
  'erp_notification_state'
];

function applyColorTheme(themeName, persist = true) {
  const valid = {
    ataso: { label: 'ATASO Navy & Red', meta: '#172B4D' },
    white: { label: 'White Theme', meta: '#FFFFFF' },
    black: { label: 'Black Theme', meta: '#000000' },
    gray: { label: 'Gray Theme', meta: '#374151' }
  };
  const key = valid[themeName] ? themeName : 'ataso';
  if (document.documentElement) {
    document.documentElement.setAttribute('data-theme', key);
  }
  const metaEl = document.querySelector('meta[name="theme-color"]');
  if (metaEl) metaEl.setAttribute('content', valid[key].meta);
  const badge = document.getElementById('active-theme-badge');
  if (badge) badge.textContent = valid[key].label;
  document.querySelectorAll('[data-theme-pick]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.themePick === key);
  });
  if (persist) {
    try { localStorage.setItem('ATASO_UI_THEME', key); } catch (_) {}
  }
}

// ----------------------------------------------------------------------------
// 2. SUPABASE INITIALIZATION & REALTIME SYNCHRONIZATION
// ----------------------------------------------------------------------------
function initSupabaseClient() {
  const cfg = window.ATASO_SUPABASE_CONFIG || {};
  if (!cfg.SUPABASE_URL || !cfg.SUPABASE_PUBLISHABLE_KEY) {
    showToast('Missing supabase-config.js configuration.', 'error');
    return false;
  }

  APP_STATE.supabase = window.supabase.createClient(
    cfg.SUPABASE_URL.trim(),
    cfg.SUPABASE_PUBLISHABLE_KEY.trim(),
    {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false
      },
      realtime: {
        params: {
          eventsPerSecond: 10
        }
      }
    }
  );
  return true;
}

function updateRealtimeBadge(text, badgeClass) {
  const el = document.getElementById('realtime-status-badge');
  if (!el) return;
  el.textContent = text;
  el.className = `badge ${badgeClass}`;
}

function scheduleRealtimeRefresh(reason = '') {
  if (!APP_STATE.supabase) return;
  if (APP_STATE.realtimeTimer) clearTimeout(APP_STATE.realtimeTimer);
  APP_STATE.realtimeTimer = setTimeout(async () => {
    APP_STATE.realtimeTimer = null;
    try {
      await loadAllData();
      if (reason) {
        console.debug('[Realtime Sync] Refreshed after:', reason);
      }
    } catch (err) {
      console.warn('[Realtime Sync] Refresh error:', err.message);
    }
  }, 450);
}

function scheduleRealtimeReconnect() {
  if (!APP_STATE.supabase || APP_STATE.isTearingDownRealtime) return;
  if (APP_STATE.reconnectTimer) return;

  const delay = Math.min(20000, 3000 * Math.pow(1.6, APP_STATE.reconnectAttempts));
  APP_STATE.reconnectAttempts++;
  if (APP_STATE.reconnectAttempts >= 2) {
    updateRealtimeBadge('Reconnecting...', 'badge-warning');
  }

  APP_STATE.reconnectTimer = setTimeout(() => {
    APP_STATE.reconnectTimer = null;
    if (navigator.onLine) {
      setupRealtimeSubscriptions();
    }
  }, delay);
}

async function teardownRealtimeSubscriptions() {
  APP_STATE.isTearingDownRealtime = true;
  try {
    if (APP_STATE.realtimeTimer) {
      clearTimeout(APP_STATE.realtimeTimer);
      APP_STATE.realtimeTimer = null;
    }
    if (APP_STATE.reconnectTimer) {
      clearTimeout(APP_STATE.reconnectTimer);
      APP_STATE.reconnectTimer = null;
    }
    APP_STATE.realtimeChannel = null;
    if (APP_STATE.supabase) {
      const existing = typeof APP_STATE.supabase.getChannels === 'function'
        ? [...APP_STATE.supabase.getChannels()]
        : [];
      for (const ch of existing) {
        try {
          await APP_STATE.supabase.removeChannel(ch);
        } catch (_) {}
      }
    }
  } finally {
    APP_STATE.isTearingDownRealtime = false;
  }
}

let _realtimeChannelSeq = 0;

async function setupRealtimeSubscriptions() {
  if (!APP_STATE.supabase || APP_STATE.isSettingUpRealtime) return;
  const currentState = APP_STATE.realtimeChannel?.state;
  if (APP_STATE.realtimeChannel && (currentState === 'joined' || currentState === 'joining')) {
    return;
  }

  APP_STATE.isSettingUpRealtime = true;
  try {
    await teardownRealtimeSubscriptions();

    if (APP_STATE.reconnectAttempts === 0) {
      updateRealtimeBadge('Connecting...', 'badge-info');
    }
    _realtimeChannelSeq += 1;
    const channel = APP_STATE.supabase.channel(`ataso-erp-sync-${_realtimeChannelSeq}`);
    APP_STATE.realtimeChannel = channel;

    REALTIME_TABLES.forEach(table => {
      channel.on(
        'postgres_changes',
        { event: '*', schema: 'public', table },
        payload => {
          if (APP_STATE.realtimeChannel !== channel) return;
          if (payload.table === 'erp_notifications' && payload.eventType === 'INSERT' && payload.new) {
            handleRealtimeNotificationInsert(payload.new);
          }
          scheduleRealtimeRefresh(`${payload.table}:${payload.eventType}`);
        }
      );
    });

    channel.subscribe(status => {
      // Ignore events from stale or intentionally torn-down channels
      if (APP_STATE.isTearingDownRealtime || APP_STATE.realtimeChannel !== channel) return;
      if (status === 'SUBSCRIBED') {
        APP_STATE.reconnectAttempts = 0;
        if (APP_STATE.reconnectTimer) {
          clearTimeout(APP_STATE.reconnectTimer);
          APP_STATE.reconnectTimer = null;
        }
        updateRealtimeBadge('Live Sync', 'badge-success');
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        APP_STATE.realtimeChannel = null;
        scheduleRealtimeReconnect();
      }
    });
  } finally {
    APP_STATE.isSettingUpRealtime = false;
  }
}

function handleConnectivityOrVisibilityResume() {
  if (!APP_STATE.supabase) return;
  if (!navigator.onLine) {
    updateRealtimeBadge('Offline', 'badge-danger');
    return;
  }
  if (document.visibilityState === 'visible') {
    const now = Date.now();
    if (!APP_STATE.lastSyncAt || (now - APP_STATE.lastSyncAt) > 5000) {
      scheduleRealtimeRefresh('visibility/online');
    }
    const state = APP_STATE.realtimeChannel?.state;
    if (!APP_STATE.reconnectTimer && state !== 'joined' && state !== 'joining') {
      setupRealtimeSubscriptions();
    }
  }
}

// ----------------------------------------------------------------------------
// 3. FORMATTING, ALIGNMENT, CALCULATION & UI HELPERS
// ----------------------------------------------------------------------------
const RULING_SORT_ORDER = ['=', '= ST', '#', '1"□', '½"□', '≡', 'O', 'N/J', 'M', 'J'];

function getProductSortMeta(product, catOrderMap) {
  const catOrder = catOrderMap[product.category_id] ?? 999;
  const match = String(product.name || '').match(/(\d+)\s*P\b/i);
  const pages = match ? parseInt(match[1], 10) : 9999;
  const suffix = match ? String(product.name).slice(match.index + match[0].length).trim() : '';
  const idx = RULING_SORT_ORDER.indexOf(suffix);
  const rulingRank = idx !== -1 ? idx : (suffix === '' ? -1 : 100);
  const price = product.retail_price !== null && product.retail_price !== undefined
    ? Number(product.retail_price)
    : Number.MAX_SAFE_INTEGER;
  return { catOrder, pages, rulingRank, price };
}

function sortProductsAligned(products, categories) {
  const catOrderMap = Object.fromEntries(categories.map(c => [c.id, c.sort_order ?? 999]));
  return [...products].sort((a, b) => {
    const ma = getProductSortMeta(a, catOrderMap);
    const mb = getProductSortMeta(b, catOrderMap);
    return (
      ma.catOrder - mb.catOrder ||
      ma.pages - mb.pages ||
      ma.rulingRank - mb.rulingRank ||
      a.name.localeCompare(b.name) ||
      ma.price - mb.price ||
      a.product_code.localeCompare(b.product_code)
    );
  });
}

function escapeHtml(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function round2(num) {
  return Math.round((Number(num) + Number.EPSILON) * 100) / 100;
}

function formatCurrency(amount) {
  if (amount === null || amount === undefined || Number.isNaN(Number(amount))) return '-';
  return 'Rs. ' + Number(amount).toLocaleString('en-LK', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

function formatNumber(num) {
  return Number(num || 0).toLocaleString('en-LK');
}

function formatDateTime(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  return d.toLocaleString('en-GB', {
    timeZone: 'Asia/Colombo',
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  });
}

function getColomboDateString(iso) {
  const d = iso ? new Date(iso) : new Date();
  return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Colombo' });
}

function generateIdempotencyKey() {
  if (window.crypto && typeof window.crypto.randomUUID === 'function') {
    return window.crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, ch => {
    const r = Math.random() * 16 | 0;
    return (ch === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
  });
}

function saveDocItemOrder(docId, productIds) {
  if (!docId || !Array.isArray(productIds) || productIds.length === 0) return;
  try {
    const key = 'ATASO_TX_ITEM_ORDER_V1';
    const map = JSON.parse(localStorage.getItem(key) || '{}');
    map[docId] = productIds;
    const keys = Object.keys(map);
    if (keys.length > 200) {
      keys.slice(0, keys.length - 200).forEach(k => delete map[k]);
    }
    localStorage.setItem(key, JSON.stringify(map));
  } catch (_) {}
}

function getDocItemOrder(docId) {
  if (!docId) return null;
  try {
    const map = JSON.parse(localStorage.getItem('ATASO_TX_ITEM_ORDER_V1') || '{}');
    return Array.isArray(map[docId]) ? map[docId] : null;
  } catch (_) {
    return null;
  }
}

function sortFetchedLineItems(docId, items) {
  if (!Array.isArray(items) || items.length <= 1) return items || [];
  if (items.some(it => Number(it.line_no) > 0)) {
    return [...items].sort((a, b) => (Number(a.line_no) || 999999) - (Number(b.line_no) || 999999));
  }
  const localOrder = getDocItemOrder(docId);
  if (localOrder && localOrder.length > 0) {
    const rank = Object.fromEntries(localOrder.map((pid, idx) => [pid, idx]));
    return [...items].sort((a, b) => {
      const ra = rank[a.product_id] ?? 999999;
      const rb = rank[b.product_id] ?? 999999;
      return ra - rb;
    });
  }
  return items;
}

function moveCartLineItem(kind, index, dir) {
  const cartMap = { fd: 'factoryDispatchCart', bill: 'billingCart', spd: 'spDispatchCart' };
  const arr = APP_STATE[cartMap[kind]];
  if (!Array.isArray(arr)) return;
  const next = index + dir;
  if (index < 0 || next < 0 || next >= arr.length) return;
  const tmp = arr[index];
  arr[index] = arr[next];
  arr[next] = tmp;
  if (kind === 'fd') renderFactoryDispatchCart();
  else if (kind === 'bill') renderBillingCart();
  else if (kind === 'spd') renderSpDispatchCart();
}

function formatMovementLabel(type) {
  switch (type) {
    case 'FACTORY_DISPATCH': return 'Factory Dispatch (Goods IN)';
    case 'SALESPERSON_DISPATCH': return 'Salesperson Dispatch (Goods OUT)';
    case 'CUSTOMER_INVOICE': return 'Customer Billing (Goods OUT)';
    case 'SALESPERSON_INVOICE': return 'Salesperson Stock Sale (0 Warehouse Change)';
    case 'INVOICE_REVERSAL': return 'Cancelled Invoice Reversal (IN)';
    case 'SALESPERSON_RETURN': return 'Salesperson Return (Goods IN)';
    case 'CUSTOMER_RETURN': return 'Customer Return (Goods IN)';
    case 'RETURN_CANCELLATION': return 'Return Cancelled Reversal (OUT)';
    case 'OPENING_STOCK': return 'Opening Stock (IN)';
    case 'STOCK_ADJUSTMENT': return 'Manual Stock Adjustment';
    default: return (type || '').replace(/_/g, ' ');
  }
}

function getReturnStatusMeta(status) {
  switch (status) {
    case 'DRAFT': return { label: 'Draft', badge: 'badge-muted' };
    case 'PENDING_INSPECTION': return { label: 'Pending Inspection', badge: 'badge-warning' };
    case 'PARTIALLY_APPROVED': return { label: 'Partially Approved', badge: 'badge-info' };
    case 'APPROVED': return { label: 'Approved', badge: 'badge-success' };
    case 'REJECTED': return { label: 'Rejected', badge: 'badge-danger' };
    case 'CANCELLED': return { label: 'Cancelled', badge: 'badge-purple' };
    default: return { label: status || '-', badge: 'badge-muted' };
  }
}

function getHeldReturnStatsByProduct() {
  const activeRetMap = Object.fromEntries(
    APP_STATE.returns
      .filter(r => r.status !== 'CANCELLED' && r.status !== 'REJECTED')
      .map(r => [r.id, r])
  );
  const byProd = {};
  for (const ri of APP_STATE.returnItems) {
    const ret = activeRetMap[ri.return_id];
    if (!ret || !ri.product_id) continue;
    if (!byProd[ri.product_id]) byProd[ri.product_id] = { damaged: 0, defective: 0, pending: 0 };
    byProd[ri.product_id].damaged += Number(ri.damaged_qty || 0);
    byProd[ri.product_id].defective += Number(ri.defective_qty || 0);
    const pendingUnits = (ret.status === 'DRAFT' || ret.status === 'PENDING_INSPECTION')
      ? Number(ri.returned_qty || 0)
      : Number(ri.pending_qty || 0);
    byProd[ri.product_id].pending += pendingUnits;
  }
  return byProd;
}

function getStockStatus(product) {
  const stock = Number(product.current_stock || 0);
  const min = Number(product.minimum_stock || 0);
  if (!product.opening_stock_entered && stock <= 0) {
    return { key: 'needs_opening', label: 'Needs Opening Stock', badge: 'badge-muted' };
  }
  if (stock <= 0) {
    return { key: 'out', label: 'Out of Stock', badge: 'badge-danger' };
  }
  if (stock <= min) {
    return { key: 'low', label: 'Low Stock', badge: 'badge-warning' };
  }
  if (min > 0 && stock <= Math.ceil(min * 1.25)) {
    return { key: 'approaching', label: 'Approaching Min', badge: 'badge-info' };
  }
  return { key: 'healthy', label: 'In Stock', badge: 'badge-success' };
}

function calculateSequentialDiscounts(items, firstPct, additionalPct) {
  const originalTotal = round2(
    items.reduce((sum, item) => sum + round2(Number(item.retail_price) * Number(item.quantity)), 0)
  );
  const amountAfterFirst = round2(originalTotal * (1 - Number(firstPct) / 100));
  const firstDiscountAmount = round2(originalTotal - amountAfterFirst);
  const additionalDiscountAmount = round2(amountAfterFirst * (Number(additionalPct) / 100));
  const finalPayable = round2(amountAfterFirst - additionalDiscountAmount);

  return {
    originalTotal,
    firstDiscountPct: Number(firstPct),
    firstDiscountAmount,
    amountAfterFirst,
    additionalDiscountPct: Number(additionalPct),
    additionalDiscountAmount,
    finalPayable
  };
}

function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.remove();
  }, 4200);
}

function openModal(title, bodyHtml, wide = false) {
  const overlay = document.getElementById('modal-overlay');
  const dialog = document.getElementById('modal-dialog');
  document.getElementById('modal-title').textContent = title;
  document.getElementById('modal-body').innerHTML = bodyHtml;
  dialog.classList.toggle('modal-wide', Boolean(wide));
  overlay.classList.remove('hidden');
}

function closeModal() {
  document.getElementById('modal-overlay').classList.add('hidden');
  document.getElementById('modal-body').innerHTML = '';
}

function setButtonBusy(btn, busy, busyText = 'Processing...') {
  if (!btn) return;
  if (busy) {
    btn.dataset.origText = btn.textContent;
    btn.textContent = busyText;
    btn.disabled = true;
  } else {
    btn.textContent = btn.dataset.origText || btn.textContent;
    btn.disabled = false;
  }
}

function getCategoryName(categoryId) {
  const c = APP_STATE.categories.find(x => x.id === categoryId);
  return c ? c.name : '-';
}

function getProductById(productId) {
  return APP_STATE.products.find(x => x.id === productId) || null;
}

function getNextSequentialCode(list, field, prefix, startAt = 1) {
  let maxNum = startAt - 1;
  const re = new RegExp(`^${prefix}-(\\d+)$`, 'i');
  for (const item of list) {
    const m = String(item[field] || '').trim().match(re);
    if (m) {
      const n = parseInt(m[1], 10);
      if (n > maxNum) maxNum = n;
    }
  }
  return `${prefix}-${String(maxNum + 1).padStart(3, '0')}`;
}

function getActiveLogoDataUrl() {
  return APP_STATE.company.logo_data_url || null;
}

// ----------------------------------------------------------------------------
// 4. DIRECT SINGLE-OWNER CENTRAL SUPABASE DATA SYNC
// ----------------------------------------------------------------------------
async function loadAllData() {
  const sb = APP_STATE.supabase;
  if (!sb || APP_STATE.isSyncing) return;
  APP_STATE.isSyncing = true;

  try {
    const [
      settingsRes,
      catsRes,
      prodsRes,
      dupRes,
      custRes,
      spRes,
      invRes,
      invItemsRes,
      fdRes,
      spdRes,
      dispatchItemsRes,
      spStockRes,
      movRes,
      retRes,
      retItemRes,
      retAppRes,
      retSettleRes
    ] = await Promise.all([
      sb.from('company_settings').select('*').eq('id', 1).maybeSingle(),
      sb.from('categories').select('*').order('sort_order').order('name'),
      sb.from('products').select('*').order('product_code'),
      sb.from('product_duplicate_reviews').select('*').order('created_at'),
      sb.from('customers').select('*').order('customer_code'),
      sb.from('salespeople').select('*').order('salesperson_code'),
      sb.from('customer_invoices').select('*').order('invoice_date', { ascending: false }).limit(500),
      sb.from('invoice_items').select('*').limit(3000),
      sb.from('factory_dispatches').select('*').order('dispatch_date', { ascending: false }).limit(500),
      sb.from('salesperson_dispatches').select('*').order('dispatch_date', { ascending: false }).limit(500),
      sb.from('dispatch_items').select('*').limit(3000),
      sb.from('salesperson_product_stock').select('*').limit(3000),
      sb.from('stock_movements').select('*').order('created_at', { ascending: false }).limit(800),
      sb.from('returns').select('*').order('return_date', { ascending: false }).limit(500),
      sb.from('return_items').select('*').limit(3000),
      sb.from('return_approvals').select('*').order('acted_at', { ascending: false }).limit(1000),
      sb.from('customer_return_settlements').select('*').order('issued_at', { ascending: false }).limit(1000)
    ]);

    // Always re-verify active user, permissions & session validity from server during sync
    const accCtx = await refreshMyAccessContextSafe();
    if (accCtx.blocked) {
      await forceSignOutWithMessage(accCtx.reason);
      return;
    }
    if (APP_STATE.currentSessionId) {
      const { data: mySess } = await sb
        .from('erp_device_sessions')
        .select('status, revoke_reason')
        .eq('id', APP_STATE.currentSessionId)
        .maybeSingle();
      if (mySess?.status === 'REVOKED') {
        await forceSignOutWithMessage(mySess.revoke_reason || 'Session revoked by Owner / Super Admin.');
        return;
      }
    }

    if (retRes.error || retItemRes.error || retAppRes.error || retSettleRes.error) {
      APP_STATE.returnsSchemaReady = false;
      APP_STATE.returns = [];
      APP_STATE.returnItems = [];
      APP_STATE.returnApprovals = [];
      APP_STATE.returnSettlements = [];
    } else {
      APP_STATE.returnsSchemaReady = true;
      APP_STATE.returns = retRes.data || [];
      APP_STATE.returnItems = retItemRes.data || [];
      APP_STATE.returnApprovals = retAppRes.data || [];
      APP_STATE.returnSettlements = retSettleRes.data || [];
    }

    if (spStockRes && !spStockRes.error) {
      APP_STATE.spStockSchemaReady = true;
      APP_STATE.salespersonStock = spStockRes.data || [];
    } else {
      APP_STATE.spStockSchemaReady = false;
      APP_STATE.salespersonStock = [];
    }

    if (settingsRes?.data) {
      APP_STATE.company = settingsRes.data;
      updateBrandingElements();
    }
    APP_STATE.categories = (!catsRes?.error && catsRes?.data) ? catsRes.data : [];
    APP_STATE.products = (!prodsRes?.error && prodsRes?.data) ? sortProductsAligned(prodsRes.data, APP_STATE.categories) : [];
    APP_STATE.duplicateReviews = (!dupRes?.error && dupRes?.data) ? dupRes.data : [];
    APP_STATE.customers = (!custRes?.error && custRes?.data) ? custRes.data : [];
    APP_STATE.salespeople = (!spRes?.error && spRes?.data) ? spRes.data : [];
    APP_STATE.invoices = (!invRes?.error && invRes?.data) ? invRes.data : [];
    APP_STATE.invoiceItems = (!invItemsRes?.error && invItemsRes?.data) ? invItemsRes.data : [];
    APP_STATE.factoryDispatches = (!fdRes?.error && fdRes?.data) ? fdRes.data : [];
    APP_STATE.salespersonDispatches = (!spdRes?.error && spdRes?.data) ? spdRes.data : [];
    APP_STATE.dispatchItems = (!dispatchItemsRes?.error && dispatchItemsRes?.data) ? dispatchItemsRes.data : [];
    APP_STATE.stockMovements = (!movRes?.error && movRes?.data) ? movRes.data : [];

    if (isOwnerUser()) {
      await loadUserManagementAndSecurityDataSafe();
    } else {
      APP_STATE.allUsers = [];
      APP_STATE.allUserPermissions = [];
      APP_STATE.customRoles = [];
      APP_STATE.securityDevices = [];
      APP_STATE.securitySessions = [];
      APP_STATE.securityActivity = [];
    }

    await loadNotificationsDataSafe();

    APP_STATE.lastSyncAt = Date.now();
    applyUiPermissions();
    updateNotificationBadges();
    if (typeof updateBillingEditModeUi === 'function') updateBillingEditModeUi();
    if (typeof updateSpDispatchEditModeUi === 'function') updateSpDispatchEditModeUi();
    populateSharedDropdowns(true);
    if (APP_STATE.currentView && APP_STATE.currentView !== 'access-denied') {
      const stillAllowed = (APP_STATE.currentView === 'user-management' || APP_STATE.currentView === 'notifications')
        ? isOwnerUser()
        : hasPerm(APP_STATE.currentView, 'view');
      if (!stillAllowed) {
        navigateTo('access-denied');
        return;
      }
    }
    renderCurrentView();
    if (typeof renderQuickNotificationPopover === 'function' && !document.getElementById('notif-quick-popover')?.classList.contains('hidden')) {
      renderQuickNotificationPopover();
    }
  } finally {
    APP_STATE.isSyncing = false;
  }
}

function updateBrandingElements() {
  const logoUrl = APP_STATE.company.logo_data_url || '';
  const sideLogo = document.getElementById('sidebar-logo-img');
  const setLogo = document.getElementById('set-logo-preview');
  if (sideLogo) {
    if (logoUrl) {
      sideLogo.src = logoUrl;
      sideLogo.classList.remove('hidden');
    } else {
      sideLogo.removeAttribute('src');
      sideLogo.classList.add('hidden');
    }
  }
  if (setLogo) {
    if (logoUrl) {
      setLogo.src = logoUrl;
      setLogo.classList.remove('hidden');
    } else {
      setLogo.removeAttribute('src');
      setLogo.classList.add('hidden');
    }
  }
}

function populateSharedDropdowns(preserveActiveInputs = false) {
  const activeCategories = APP_STATE.categories.filter(c => c.is_active);
  const catOptionsAll = ['<option value="all">All Categories</option>']
    .concat(APP_STATE.categories.map(c => `<option value="${c.id}">${escapeHtml(c.name)}</option>`))
    .join('');

  const activeCatOptionsAll = ['<option value="all">All Categories</option>']
    .concat(activeCategories.map(c => `<option value="${c.id}">${escapeHtml(c.name)}</option>`))
    .join('');

  ['stock-category-filter', 'product-category-filter', 'rep-category-filter'].forEach(id => {
    const el = document.getElementById(id);
    if (el) {
      const prev = el.value;
      el.innerHTML = catOptionsAll;
      if ([...el.options].some(o => o.value === prev)) el.value = prev;
    }
  });

  ['fd-category-select', 'bill-category-select', 'spd-category-select', 'sr-category-select'].forEach(id => {
    const el = document.getElementById(id);
    if (el) {
      const prev = el.value;
      el.innerHTML = activeCatOptionsAll;
      if ([...el.options].some(o => o.value === prev)) el.value = prev;
    }
  });

  const prodOptionsAll = '<option value="all">All Products</option>' + APP_STATE.products.map(p =>
    `<option value="${p.id}">${escapeHtml(p.product_code)} — ${escapeHtml(p.name)} (${p.retail_price !== null ? formatCurrency(p.retail_price) : 'No Price'})</option>`
  ).join('');
  ['rep-product-filter', 'sr-product-filter', 'cr-product-filter'].forEach(id => {
    const el = document.getElementById(id);
    if (el) {
      const prev = el.value;
      el.innerHTML = prodOptionsAll;
      if ([...el.options].some(o => o.value === prev)) el.value = prev;
    }
  });

  const custOptionsAll = '<option value="all">All Customers</option>' + APP_STATE.customers.map(c =>
    `<option value="${c.id}">${escapeHtml(c.name)} (${escapeHtml(c.customer_code)})</option>`
  ).join('');
  ['rep-customer-filter', 'cr-cust-filter', 'sp-inv-cust-filter'].forEach(id => {
    const el = document.getElementById(id);
    if (el) {
      const prev = el.value;
      el.innerHTML = custOptionsAll;
      if ([...el.options].some(o => o.value === prev)) el.value = prev;
    }
  });

  const spOptionsAll = '<option value="all">All Salespeople</option>' + APP_STATE.salespeople.map(s =>
    `<option value="${s.id}">${escapeHtml(s.name)} (${escapeHtml(s.salesperson_code)})</option>`
  ).join('');
  ['rep-salesperson-filter', 'sr-sp-filter', 'spd-history-sp-filter', 'customer-sp-filter', 'sp-inv-sp-filter'].forEach(id => {
    const el = document.getElementById(id);
    if (el) {
      const prev = el.value;
      el.innerHTML = spOptionsAll;
      if ([...el.options].some(o => o.value === prev)) el.value = prev;
    }
  });

  populateFactoryDispatchProducts();
  populateBillingSelectors(preserveActiveInputs);
  populateSpDispatchSelectors(preserveActiveInputs);
  populateSrDirectProducts();
  populateSalespersonReturnSelectors();
  populateCustomerReturnSelectors();
}

// ----------------------------------------------------------------------------
// 6. NAVIGATION & RESPONSIVE SIDEBAR
// ----------------------------------------------------------------------------
function navigateTo(viewName) {
  if (!VIEW_META[viewName]) viewName = 'dashboard';

  if (viewName !== 'access-denied') {
    const allowed = (viewName === 'user-management' || viewName === 'notifications')
      ? isOwnerUser()
      : hasPerm(viewName, 'view');
    if (!allowed) {
      viewName = 'access-denied';
    }
  }

  APP_STATE.currentView = viewName;

  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  const target = document.getElementById(`view-${viewName}`);
  if (target) target.classList.add('active');

  document.querySelectorAll('.nav-item').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.view === viewName);
  });
  document.querySelectorAll('.mb-nav-btn[data-view]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.view === viewName);
  });
  const moreBtn = document.getElementById('mobile-more-btn');
  if (moreBtn) {
    const primaryTabs = new Set(['dashboard', 'stock', 'billing', 'factory-dispatch']);
    moreBtn.classList.toggle('active', viewName !== 'access-denied' && !primaryTabs.has(viewName));
  }

  document.getElementById('page-title').textContent = VIEW_META[viewName].title;
  document.getElementById('page-subtitle').textContent = VIEW_META[viewName].subtitle;

  toggleSidebar(false);
  renderCurrentView();
  if (viewName === 'user-management' && isOwnerUser()) {
    loadUserManagementAndSecurityDataSafe().then(() => renderUserManagementView());
  }
}

function toggleSidebar(open) {
  const sidebar = document.getElementById('sidebar');
  const backdrop = document.getElementById('sidebar-backdrop');
  sidebar.classList.toggle('open', open);
  backdrop.classList.toggle('hidden', !open);
}

function renderCurrentView() {
  switch (APP_STATE.currentView) {
    case 'dashboard': renderDashboard(); break;
    case 'stock': renderStockInventory(); break;
    case 'categories': renderCategories(); break;
    case 'products': renderProducts(); break;
    case 'factory-dispatch': renderFactoryDispatchHistory(); break;
    case 'customers': renderCustomers(); break;
    case 'billing': renderBillingCart(); break;
    case 'invoices': renderInvoiceHistory(); break;
    case 'salespeople': renderSalespeople(); break;
    case 'salesperson-dispatch': renderSpDispatchHistory(); break;
    case 'salesperson-invoices': renderSalespersonInvoiceHistory(); break;
    case 'salesperson-returns': renderSalespersonReturnsView(); break;
    case 'customer-returns': renderCustomerReturnsView(); break;
    case 'reports': generateReport(); break;
    case 'notifications': renderNotificationsView(); break;
    case 'user-management': renderUserManagementView(); break;
    case 'settings': renderSettings(); break;
    case 'access-denied': break;
  }
  enforceRenderedTablePermissions(APP_STATE.currentView);
}

// ----------------------------------------------------------------------------
// 7. DASHBOARD VIEW
// ----------------------------------------------------------------------------
function renderDashboard() {
  const activeProducts = APP_STATE.products.filter(p => p.is_active);
  const activeCategories = APP_STATE.categories.filter(c => c.is_active);
  const totalStock = activeProducts.reduce((sum, p) => sum + Number(p.current_stock || 0), 0);

  const todayStr = getColomboDateString();
  const todayInvoices = APP_STATE.invoices.filter(i =>
    getColomboDateString(i.invoice_date) === todayStr && i.status === 'FINALIZED'
  ).length;
  const todayFactory = APP_STATE.factoryDispatches.filter(d =>
    getColomboDateString(d.dispatch_date) === todayStr
  ).length;
  const todaySalesperson = APP_STATE.salespersonDispatches.filter(d =>
    getColomboDateString(d.dispatch_date) === todayStr
  ).length;

  const outStockProds = activeProducts.filter(p => p.opening_stock_entered && Number(p.current_stock) <= 0);
  const lowStockProds = activeProducts.filter(p => Number(p.current_stock) > 0 && Number(p.current_stock) <= Number(p.minimum_stock));

  document.getElementById('kpi-active-products').textContent = formatNumber(activeProducts.length);
  document.getElementById('kpi-categories').textContent = formatNumber(activeCategories.length);
  document.getElementById('kpi-total-stock').textContent = formatNumber(totalStock);
  document.getElementById('kpi-today-invoices').textContent = formatNumber(todayInvoices);
  document.getElementById('kpi-today-factory').textContent = formatNumber(todayFactory);
  document.getElementById('kpi-today-salesperson').textContent = formatNumber(todaySalesperson);
  document.getElementById('kpi-low-stock').textContent = formatNumber(lowStockProds.length);
  document.getElementById('kpi-out-stock').textContent = formatNumber(outStockProds.length);

  const todayReturnsGood = APP_STATE.returns
    .filter(r => getColomboDateString(r.return_date) === todayStr && r.status !== 'CANCELLED' && r.status !== 'REJECTED')
    .reduce((s, r) => s + Number(r.approved_stock_added_qty || 0), 0);
  const pendingReturnsCount = APP_STATE.returns.filter(r => r.status === 'PENDING_INSPECTION' || Number(r.total_pending_qty || 0) > 0).length;
  const heldNonSalableQty = APP_STATE.returns
    .filter(r => r.status !== 'CANCELLED' && r.status !== 'REJECTED')
    .reduce((s, r) => s + Number(r.total_damaged_qty || 0) + Number(r.total_defective_qty || 0), 0);

  document.getElementById('kpi-today-returns').textContent = formatNumber(todayReturnsGood);
  document.getElementById('kpi-pending-returns').textContent = formatNumber(pendingReturnsCount);
  document.getElementById('kpi-held-returns').textContent = formatNumber(heldNonSalableQty);

  const alertItems = activeProducts
    .map(p => ({ ...p, statusObj: getStockStatus(p) }))
    .filter(p => p.statusObj.key !== 'healthy')
    .sort((a, b) => Number(a.current_stock) - Number(b.current_stock))
    .slice(0, 15);

  const alertsTbody = document.getElementById('dashboard-alerts-tbody');
  if (alertItems.length === 0) {
    alertsTbody.innerHTML = '<tr><td colspan="5" class="text-center text-muted">All active products have healthy stock levels.</td></tr>';
  } else {
    alertsTbody.innerHTML = alertItems.map(p => `
      <tr>
        <td><strong>${escapeHtml(p.name)}</strong><br><small class="text-muted">${escapeHtml(p.product_code)} (${p.retail_price !== null ? formatCurrency(p.retail_price) : '-'})</small></td>
        <td>${escapeHtml(getCategoryName(p.category_id))}</td>
        <td class="num"><strong>${formatNumber(p.current_stock)}</strong></td>
        <td class="num">${formatNumber(p.minimum_stock)}</td>
        <td><span class="badge ${p.statusObj.badge}">${p.statusObj.label}</span></td>
      </tr>
    `).join('');
  }

  const recentTbody = document.getElementById('dashboard-recent-tbody');
  const recent = APP_STATE.stockMovements.slice(0, 12);
  if (recent.length === 0) {
    recentTbody.innerHTML = '<tr><td colspan="5" class="text-center text-muted">No stock transactions recorded yet.</td></tr>';
  } else {
    recentTbody.innerHTML = recent.map(m => {
      const prod = getProductById(m.product_id);
      const qtyClass = m.quantity_change >= 0 ? 'text-success' : 'text-danger';
      const qtySign = m.quantity_change > 0 ? '+' : '';
      return `
        <tr>
          <td><small>${escapeHtml(formatDateTime(m.created_at))}</small></td>
          <td><span class="badge ${m.quantity_change >= 0 ? 'badge-success' : 'badge-danger'}">${escapeHtml(formatMovementLabel(m.movement_type))}</span></td>
          <td>${prod ? escapeHtml(prod.name) : '-'}</td>
          <td class="num ${qtyClass}"><strong>${qtySign}${formatNumber(m.quantity_change)}</strong></td>
          <td><small>${escapeHtml(m.reference_no || '-')}</small></td>
        </tr>
      `;
    }).join('');
  }
}

// ----------------------------------------------------------------------------
// 8. CATEGORIES MANAGEMENT
// ----------------------------------------------------------------------------
function renderCategories() {
  const search = document.getElementById('category-search').value.trim().toLowerCase();
  const list = APP_STATE.categories.filter(c =>
    !search || c.name.toLowerCase().includes(search) || (c.description || '').toLowerCase().includes(search)
  );

  const tbody = document.getElementById('categories-table-tbody');
  if (list.length === 0) {
    tbody.innerHTML = '<tr><td colspan="7" class="text-center text-muted">No categories found.</td></tr>';
    return;
  }

  tbody.innerHTML = list.map(c => {
    const prods = APP_STATE.products.filter(p => p.category_id === c.id);
    const totalStock = prods.reduce((s, p) => s + Number(p.current_stock || 0), 0);
    return `
      <tr>
        <td>${c.sort_order}</td>
        <td><strong>${escapeHtml(c.name)}</strong></td>
        <td>${escapeHtml(c.description || '-')}</td>
        <td class="num">${formatNumber(prods.length)}</td>
        <td class="num"><strong>${formatNumber(totalStock)}</strong></td>
        <td><span class="badge ${c.is_active ? 'badge-success' : 'badge-muted'}">${c.is_active ? 'Active' : 'Inactive'}</span></td>
        <td class="table-actions">
          <button type="button" class="btn btn-sm btn-outline" onclick="openCategoryModal('${c.id}')">Edit</button>
          <button type="button" class="btn btn-sm btn-ghost" onclick="toggleCategoryActive('${c.id}')">${c.is_active ? 'Deactivate' : 'Activate'}</button>
          <button type="button" class="btn btn-sm btn-outline-danger" onclick="deleteCategory('${c.id}')">Delete</button>
        </td>
      </tr>
    `;
  }).join('');
}

function openCategoryModal(categoryId = null) {
  const cat = categoryId ? APP_STATE.categories.find(c => c.id === categoryId) : null;
  const html = `
    <form id="category-modal-form">
      <div class="form-group">
        <label for="cat-name-input">Category Name *</label>
        <input type="text" id="cat-name-input" value="${escapeHtml(cat ? cat.name : '')}" placeholder="e.g. Spiral Books" required />
      </div>
      <div class="form-group">
        <label for="cat-desc-input">Description</label>
        <input type="text" id="cat-desc-input" value="${escapeHtml(cat ? cat.description : '')}" placeholder="Optional description" />
      </div>
      <div class="form-group">
        <label for="cat-order-input">Display Order</label>
        <input type="number" id="cat-order-input" value="${cat ? cat.sort_order : (APP_STATE.categories.length + 1)}" min="1" />
      </div>
      <div class="form-actions">
        <button type="button" class="btn btn-ghost" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn btn-primary">${cat ? 'Save Changes' : 'Create Category'}</button>
      </div>
    </form>
  `;
  openModal(cat ? 'Edit Category' : 'Add New Category', html);
  document.getElementById('category-modal-form').addEventListener('submit', e => saveCategory(e, categoryId));
}

async function saveCategory(e, categoryId) {
  e.preventDefault();
  const payload = {
    name: document.getElementById('cat-name-input').value.trim(),
    description: document.getElementById('cat-desc-input').value.trim(),
    sort_order: parseInt(document.getElementById('cat-order-input').value, 10) || 100
  };
  if (!payload.name) return;

  try {
    if (categoryId) {
      const { error } = await APP_STATE.supabase.from('categories').update(payload).eq('id', categoryId);
      if (error) throw error;
      showToast('Category updated.', 'success');
    } else {
      const { error } = await APP_STATE.supabase.from('categories').insert(payload);
      if (error) throw error;
      showToast('Category created.', 'success');
    }
    closeModal();
    await loadAllData();
  } catch (err) {
    showToast(err.message || 'Failed to save category.', 'error');
  }
}

async function toggleCategoryActive(categoryId) {
  const cat = APP_STATE.categories.find(c => c.id === categoryId);
  if (!cat) return;
  try {
    const { error } = await APP_STATE.supabase
      .from('categories')
      .update({ is_active: !cat.is_active })
      .eq('id', categoryId);
    if (error) throw error;
    showToast(`Category ${cat.is_active ? 'deactivated' : 'activated'}.`, 'success');
    await loadAllData();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function deleteCategory(categoryId) {
  const cat = APP_STATE.categories.find(c => c.id === categoryId);
  if (!cat) return;
  const linkedCount = APP_STATE.products.filter(p => p.category_id === categoryId).length;
  if (linkedCount > 0) {
    showToast(`Cannot delete "${cat.name}" because ${linkedCount} product(s) belong to it. Reassign or delete those products first.`, 'error');
    return;
  }
  if (!window.confirm(`Delete category "${cat.name}"?`)) return;

  try {
    const { error } = await APP_STATE.supabase.from('categories').delete().eq('id', categoryId);
    if (error) throw error;
    showToast(`Category "${cat.name}" deleted.`, 'success');
    await loadAllData();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// ----------------------------------------------------------------------------
// 9. PRODUCTS MANAGEMENT & DUPLICATE REVIEW
// ----------------------------------------------------------------------------
function renderProducts() {
  const search = document.getElementById('product-search').value.trim().toLowerCase();
  const catFilter = document.getElementById('product-category-filter').value;
  const statusFilter = document.getElementById('product-status-filter').value;

  const pendingDups = APP_STATE.duplicateReviews.filter(d => d.status === 'pending');
  const dupBanner = document.getElementById('duplicate-review-banner');
  document.getElementById('duplicate-review-count').textContent = pendingDups.length;
  dupBanner.classList.toggle('hidden', pendingDups.length === 0);

  const missingPriceProds = APP_STATE.products.filter(p => p.is_active && (p.needs_price_entry || p.retail_price === null));
  const missingBanner = document.getElementById('missing-price-banner');
  document.getElementById('missing-price-count').textContent = missingPriceProds.length;
  missingBanner.classList.toggle('hidden', missingPriceProds.length === 0);

  const filtered = APP_STATE.products.filter(p => {
    const matchText = !search || p.name.toLowerCase().includes(search) || p.product_code.toLowerCase().includes(search);
    const matchCat = catFilter === 'all' || p.category_id === catFilter;
    let matchStatus = true;
    if (statusFilter === 'active') matchStatus = p.is_active;
    else if (statusFilter === 'inactive') matchStatus = !p.is_active;
    else if (statusFilter === 'missing_price') matchStatus = p.needs_price_entry || p.retail_price === null;
    else if (statusFilter === 'needs_opening') matchStatus = !p.opening_stock_entered && Number(p.current_stock) <= 0;
    return matchText && matchCat && matchStatus;
  });

  const tbody = document.getElementById('products-table-tbody');
  if (filtered.length === 0) {
    tbody.innerHTML = '<tr><td colspan="10" class="text-center text-muted">No products match your filters.</td></tr>';
    return;
  }

  tbody.innerHTML = filtered.map(p => {
    const priceCell = (p.needs_price_entry || p.retail_price === null)
      ? '<span class="badge badge-warning">Price Required (-)</span>'
      : `<strong>${formatCurrency(p.retail_price)}</strong>`;
    const spCostCell = (p.salesperson_cost !== null && p.salesperson_cost !== undefined)
      ? `<strong>${formatCurrency(p.salesperson_cost)}</strong>`
      : '<span class="badge badge-muted">Not Set</span>';
    const boxCell = p.units_per_box
      ? `<span class="badge badge-navy">${formatNumber(p.units_per_box)} / box</span>`
      : '<span class="badge badge-muted">Not Set</span>';
    const stockBadge = getStockStatus(p);
    return `
      <tr>
        <td><code>${escapeHtml(p.product_code)}</code></td>
        <td><strong>${escapeHtml(p.name)}</strong>${p.source_note ? `<br><small class="text-muted">${escapeHtml(p.source_note)}</small>` : ''}</td>
        <td>${escapeHtml(getCategoryName(p.category_id))}</td>
        <td class="num">${priceCell}</td>
        <td class="num">${spCostCell}</td>
        <td class="num">${boxCell}</td>
        <td class="num"><span class="badge ${stockBadge.badge}">${stockBadge.key === 'needs_opening' ? 'Needs Opening' : formatNumber(p.current_stock)}</span></td>
        <td class="num">${formatNumber(p.minimum_stock)}</td>
        <td><span class="badge ${p.is_active ? 'badge-success' : 'badge-muted'}">${p.is_active ? 'Active' : 'Inactive'}</span></td>
        <td class="table-actions">
          <button type="button" class="btn btn-sm btn-outline" onclick="openProductModal('${p.id}')">Edit</button>
          <button type="button" class="btn btn-sm btn-ghost" onclick="toggleProductActive('${p.id}')">${p.is_active ? 'Deactivate' : 'Activate'}</button>
          <button type="button" class="btn btn-sm btn-outline-danger" onclick="deleteProduct('${p.id}')">Delete</button>
        </td>
      </tr>
    `;
  }).join('');
}

async function openProductModal(productId = null) {
  const prod = productId ? getProductById(productId) : null;
  let suggestedCode = prod ? prod.product_code : getNextSequentialCode(APP_STATE.products, 'product_code', 'ABI', 1);

  const catOptions = APP_STATE.categories.map(c =>
    `<option value="${c.id}" ${prod && prod.category_id === c.id ? 'selected' : ''}>${escapeHtml(c.name)}</option>`
  ).join('');

  const html = `
    <div class="alert alert-info text-sm">
      <strong>Product Identification Rule:</strong> Products with the same name but a <em>different retail price</em> must remain separate inventory items with unique Product IDs. Exact symbols (=, #, 1"□, ½"□, ≡, etc.) are preserved.
    </div>
    <form id="product-modal-form">
      <div class="form-row">
        <div class="form-group">
          <label for="prod-code-input">Product ID *</label>
          <input type="text" id="prod-code-input" value="${escapeHtml(suggestedCode)}" ${prod ? 'readonly' : 'required'} />
        </div>
        <div class="form-group flex-2">
          <label for="prod-name-input">Product Name (exact symbols) *</label>
          <input type="text" id="prod-name-input" value="${escapeHtml(prod ? prod.name : '')}" placeholder="e.g. EX 200P =" required />
        </div>
      </div>

      <div class="form-row">
        <div class="form-group">
          <label for="prod-cat-input">Category *</label>
          <select id="prod-cat-input" required>${catOptions}</select>
        </div>
        <div class="form-group">
          <label for="prod-price-input">Retail Price (Rs. — Customer Billing)</label>
          <input type="number" id="prod-price-input" min="0" step="0.01" value="${prod && prod.retail_price !== null ? prod.retail_price : ''}" placeholder="Leave blank if missing (-)" />
        </div>
        <div class="form-group">
          <label for="prod-sp-cost-input">Salesperson Dispatch Cost / Pc (Rs.)</label>
          <input type="number" id="prod-sp-cost-input" min="0" step="0.01" value="${prod && prod.salesperson_cost !== null && prod.salesperson_cost !== undefined ? prod.salesperson_cost : ''}" placeholder="Optional (Dispatch only)" />
        </div>
      </div>

      <div class="form-row">
        ${!prod ? `
        <div class="form-group">
          <label for="prod-opening-input">Opening Stock (Pieces)</label>
          <input type="number" id="prod-opening-input" min="0" step="1" placeholder="Leave blank if pending" />
        </div>` : ''}
        <div class="form-group">
          <label for="prod-units-box-input">Units per Box (Pieces / Full Box)</label>
          <input type="number" id="prod-units-box-input" min="1" step="1" value="${prod && prod.units_per_box ? prod.units_per_box : ''}" placeholder="e.g. 120" />
        </div>
        <div class="form-group">
          <label for="prod-min-input">Minimum Stock Level (Pcs)</label>
          <input type="number" id="prod-min-input" min="0" step="1" value="${prod ? prod.minimum_stock : 1500}" required />
        </div>
      </div>

      <div class="form-group">
        <label style="display:flex;align-items:center;gap:8px;cursor:pointer;">
          <input type="checkbox" id="prod-missing-price-chk" style="width:auto;" ${prod && prod.needs_price_entry ? 'checked' : ''} />
          Mark as missing retail price (-) for manual entry later
        </label>
      </div>

      <div class="form-group">
        <label for="prod-note-input">Note / Price Tier Tag (Optional)</label>
        <input type="text" id="prod-note-input" value="${escapeHtml(prod ? prod.source_note : '')}" placeholder="e.g. Rs. 240 tier" />
      </div>

      <div class="form-actions">
        <button type="button" class="btn btn-ghost" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn btn-primary">${prod ? 'Save Changes' : 'Create Product'}</button>
      </div>
    </form>
  `;

  openModal(prod ? `Edit Product — ${prod.product_code}` : 'Add New Product', html);

  const priceInput = document.getElementById('prod-price-input');
  const missingChk = document.getElementById('prod-missing-price-chk');
  priceInput.addEventListener('input', () => {
    if (priceInput.value !== '') missingChk.checked = false;
  });
  missingChk.addEventListener('change', () => {
    if (missingChk.checked) priceInput.value = '';
  });

  document.getElementById('product-modal-form').addEventListener('submit', e => saveProduct(e, productId));
}

async function saveProduct(e, productId) {
  e.preventDefault();
  const code = document.getElementById('prod-code-input').value.trim();
  const name = document.getElementById('prod-name-input').value.trim();
  const categoryId = document.getElementById('prod-cat-input').value;
  const priceRaw = document.getElementById('prod-price-input').value.trim();
  const missingPrice = document.getElementById('prod-missing-price-chk').checked || priceRaw === '';
  const retailPrice = missingPrice ? null : round2(parseFloat(priceRaw));
  const spCostRaw = document.getElementById('prod-sp-cost-input')?.value.trim() || '';
  const salespersonCost = spCostRaw === '' ? null : round2(parseFloat(spCostRaw));
  const unitsBoxRaw = document.getElementById('prod-units-box-input').value.trim();
  const unitsPerBox = unitsBoxRaw === '' ? null : parseInt(unitsBoxRaw, 10);
  const minStock = parseInt(document.getElementById('prod-min-input').value, 10) || 0;
  const note = document.getElementById('prod-note-input').value.trim();

  if (unitsPerBox !== null && (Number.isNaN(unitsPerBox) || unitsPerBox <= 0)) {
    showToast('Units per Box must be greater than 0 (or leave blank if not set).', 'error');
    return;
  }

  if (!missingPrice && (Number.isNaN(retailPrice) || retailPrice < 0)) {
    showToast('Please enter a valid retail price or mark as missing price (-).', 'error');
    return;
  }
  if (salespersonCost !== null && (Number.isNaN(salespersonCost) || salespersonCost < 0)) {
    showToast('Salesperson dispatch cost must be 0 or greater (or leave blank).', 'error');
    return;
  }

  const exactDup = APP_STATE.products.find(p =>
    p.id !== productId &&
    p.name.trim().toLowerCase() === name.toLowerCase() &&
    ((p.retail_price === null && retailPrice === null) ||
      (p.retail_price !== null && retailPrice !== null && Number(p.retail_price) === retailPrice))
  );
  if (exactDup) {
    const proceed = window.confirm(
      `An existing product "${exactDup.name}" (${exactDup.product_code}) already has the EXACT same retail price (${retailPrice !== null ? formatCurrency(retailPrice) : '-'}).\n\nAre you sure you want to create a duplicate item instead of updating ${exactDup.product_code}?`
    );
    if (!proceed) return;
  }

  const hasSpCostCol = APP_STATE.products.some(p => Object.prototype.hasOwnProperty.call(p, 'salesperson_cost'));

  try {
    if (productId) {
      const updatePayload = {
        name,
        category_id: categoryId,
        retail_price: retailPrice,
        needs_price_entry: missingPrice,
        units_per_box: unitsPerBox,
        minimum_stock: minStock,
        source_note: note
      };
      if (hasSpCostCol || salespersonCost !== null) updatePayload.salesperson_cost = salespersonCost;
      const { error } = await APP_STATE.supabase
        .from('products')
        .update(updatePayload)
        .eq('id', productId);
      if (error) throw error;
      showToast('Product updated successfully.', 'success');
    } else {
      const openingRaw = document.getElementById('prod-opening-input').value.trim();
      const hasOpening = openingRaw !== '';
      const openingQty = hasOpening ? parseInt(openingRaw, 10) : null;
      if (hasOpening && (Number.isNaN(openingQty) || openingQty < 0)) {
        showToast('Opening stock must be 0 or greater, or leave blank if pending.', 'error');
        return;
      }
      const insertPayload = {
        product_code: code,
        name,
        category_id: categoryId,
        retail_price: retailPrice,
        needs_price_entry: missingPrice,
        units_per_box: unitsPerBox,
        minimum_stock: minStock,
        source_note: note
      };
      if (hasSpCostCol || salespersonCost !== null) insertPayload.salesperson_cost = salespersonCost;
      const { data: inserted, error } = await APP_STATE.supabase
        .from('products')
        .insert(insertPayload)
        .select()
        .single();
      if (error) throw error;

      if (hasOpening) {
        const { error: rpcErr } = await APP_STATE.supabase.rpc('rpc_set_opening_stock', {
          p_product_id: inserted.id,
          p_quantity: openingQty,
          p_minimum_stock: minStock,
          p_allow_overwrite: false
        });
        if (rpcErr) throw rpcErr;
      }
      showToast('Product created successfully.', 'success');
    }

    closeModal();
    await loadAllData();
  } catch (err) {
    showToast(err.message || 'Failed to save product.', 'error');
  }
}

async function toggleProductActive(productId) {
  const prod = getProductById(productId);
  if (!prod) return;
  try {
    const { error } = await APP_STATE.supabase
      .from('products')
      .update({ is_active: !prod.is_active })
      .eq('id', productId);
    if (error) throw error;
    showToast(`Product ${prod.is_active ? 'deactivated' : 'activated'}.`, 'success');
    await loadAllData();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function deleteProduct(productId) {
  const prod = getProductById(productId);
  if (!prod) return;
  if (!window.confirm(`Permanently delete product "${prod.name}" (${prod.product_code})?\n\nPast invoices and dispatch notes keep their saved item snapshots, while this product and its stock movements will be removed from Supabase.`)) {
    return;
  }

  try {
    const { error } = await APP_STATE.supabase.from('products').delete().eq('id', productId);
    if (error) throw error;
    APP_STATE.billingCart = APP_STATE.billingCart.filter(i => i.product_id !== productId);
    APP_STATE.factoryDispatchCart = APP_STATE.factoryDispatchCart.filter(i => i.product_id !== productId);
    APP_STATE.spDispatchCart = APP_STATE.spDispatchCart.filter(i => i.product_id !== productId);
    showToast(`Product "${prod.name}" deleted.`, 'success');
    await loadAllData();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function openDuplicateReviewModal() {
  const pending = APP_STATE.duplicateReviews.filter(d => d.status === 'pending');
  const html = pending.length === 0
    ? '<p class="text-muted">All duplicate records have been reviewed.</p>'
    : `
      <p class="text-sm text-muted">
        The following records appeared twice in <strong>ITEM LIST 2.pdf</strong> with the exact same product name and retail price. Review each entry and confirm merging into the single master SKU or keep as separate inventory item.
      </p>
      <div class="table-responsive">
        <table class="data-table">
          <thead>
            <tr>
              <th>Product Name</th>
              <th class="num">Retail Price</th>
              <th>First Occurrence</th>
              <th>Duplicate Occurrence</th>
              <th>Decision</th>
            </tr>
          </thead>
          <tbody>
            ${pending.map(d => {
              const prod = getProductById(d.matched_product_id);
              return `
                <tr>
                  <td><strong>${escapeHtml(d.product_name)}</strong><br><small class="text-muted">Master ID: ${prod ? escapeHtml(prod.product_code) : '-'}</small></td>
                  <td class="num">${d.retail_price !== null ? formatCurrency(d.retail_price) : '-'}</td>
                  <td><small>${escapeHtml(d.first_occurrence)}</small></td>
                  <td><small>${escapeHtml(d.duplicate_occurrence)}</small></td>
                  <td class="table-actions">
                    <button type="button" class="btn btn-sm btn-primary" onclick="resolveDuplicateReview('${d.id}', 'merged')">Confirm Merge</button>
                    <button type="button" class="btn btn-sm btn-outline" onclick="resolveDuplicateReview('${d.id}', 'kept_separate')">Keep Separate</button>
                  </td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    `;
  openModal('Duplicate Product Review (ITEM LIST 2.pdf)', html, true);
}

async function resolveDuplicateReview(reviewId, decision) {
  const review = APP_STATE.duplicateReviews.find(r => r.id === reviewId);
  if (!review) return;

  try {
    if (decision === 'kept_separate') {
      const matched = getProductById(review.matched_product_id);
      if (matched) {
        const nextCode = getNextSequentialCode(APP_STATE.products, 'product_code', 'ABI', 1);
        const { error: insErr } = await APP_STATE.supabase.from('products').insert({
          product_code: nextCode,
          name: matched.name,
          category_id: matched.category_id,
          retail_price: matched.retail_price,
          needs_price_entry: matched.needs_price_entry,
          minimum_stock: matched.minimum_stock,
          source_note: `Separated duplicate (${review.duplicate_occurrence})`
        });
        if (insErr) throw insErr;
      }
    }

    const { error } = await APP_STATE.supabase
      .from('product_duplicate_reviews')
      .update({
        status: decision,
        reviewed_by: null,
        reviewed_at: new Date().toISOString()
      })
      .eq('id', reviewId);
    if (error) throw error;

    showToast(decision === 'merged' ? 'Confirmed single merged product.' : 'Created separate inventory SKU.', 'success');
    await loadAllData();
    openDuplicateReviewModal();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// ----------------------------------------------------------------------------
// 10. STOCK INVENTORY, MANUAL OPENING STOCK, EXCEL IMPORT & ADJUSTMENTS
// ----------------------------------------------------------------------------
function getFilteredStockList() {
  const search = (document.getElementById('stock-search')?.value || '').trim().toLowerCase();
  const catFilter = document.getElementById('stock-category-filter')?.value || 'all';
  const alertFilter = document.getElementById('stock-alert-filter')?.value || 'all';

  return APP_STATE.products.filter(p => {
    const matchText = !search || p.name.toLowerCase().includes(search) || p.product_code.toLowerCase().includes(search);
    const matchCat = catFilter === 'all' || p.category_id === catFilter;
    const st = getStockStatus(p).key;
    const matchAlert = alertFilter === 'all' || st === alertFilter;
    return matchText && matchCat && matchAlert;
  });
}

function buildCurrentStockSheetHtml(list) {
  const co = APP_STATE.company;
  const logoHtml = co.logo_data_url ? `<img src="${co.logo_data_url}" alt="Logo" class="inv-logo" />` : '';
  const catSel = document.getElementById('stock-category-filter');
  const alertSel = document.getElementById('stock-alert-filter');
  const catLabel = catSel?.selectedOptions?.[0]?.textContent || 'All Categories';
  const alertLabel = alertSel?.selectedOptions?.[0]?.textContent || 'All Stock Levels';

  let totalStock = 0;
  let totalFullBoxes = 0;
  const rowsHtml = list.map((p, idx) => {
    const qty = Number(p.current_stock || 0);
    const pack = computePackingBreakdown(qty, p.units_per_box);
    totalStock += qty;
    totalFullBoxes += pack.fullBoxes;
    const st = getStockStatus(p);
    return `
      <tr>
        <td>${idx + 1}</td>
        <td><code>${escapeHtml(p.product_code)}</code></td>
        <td><strong>${escapeHtml(p.name)}</strong></td>
        <td>${escapeHtml(getCategoryName(p.category_id))}</td>
        <td class="num">${p.retail_price !== null ? formatCurrency(p.retail_price) : '-'}</td>
        <td class="num">${pack.unitsPerBox ? formatNumber(pack.unitsPerBox) : '-'}</td>
        <td class="num"><strong>${formatNumber(pack.fullBoxes)}</strong></td>
        <td class="num">${formatNumber(pack.loosePieces)}</td>
        <td class="num"><strong>${formatNumber(qty)}</strong></td>
        <td>${escapeHtml(st.label)}</td>
      </tr>
    `;
  }).join('');

  return `
    <div class="invoice-preview-box">
      <div class="inv-header">
        <div class="inv-company-block">
          ${logoHtml}
          <div>
            <h1 class="inv-company-name">${escapeHtml(co.company_name)}</h1>
            <div class="inv-company-meta">${escapeHtml(co.address)}</div>
            <div class="inv-company-meta">Tel: ${escapeHtml(co.phone_numbers)}</div>
          </div>
        </div>
        <div class="inv-doc-title">
          <h2>CURRENT WAREHOUSE STOCK</h2>
          <div><strong>${escapeHtml(formatNumber(list.length))} Products</strong></div>
          <div class="text-sm text-muted">${escapeHtml(formatDateTime(new Date().toISOString()))}</div>
        </div>
      </div>

      <div class="inv-meta-grid">
        <div class="inv-meta-card">
          <strong>Category Filter:</strong> ${escapeHtml(catLabel)}<br>
          <strong>Stock Status Filter:</strong> ${escapeHtml(alertLabel)}
        </div>
        <div class="inv-meta-card">
          <strong>Total Products:</strong> ${formatNumber(list.length)} &nbsp;|&nbsp; <strong>Total Full Boxes:</strong> ${formatNumber(totalFullBoxes)}<br>
          <strong>Total Available Stock:</strong> ${formatNumber(totalStock)} pcs
        </div>
      </div>

      <table class="data-table">
        <thead>
          <tr>
            <th>#</th>
            <th>Code</th>
            <th>Product Name</th>
            <th>Cat</th>
            <th class="num">Retail</th>
            <th class="num">Pcs/Box</th>
            <th class="num">Boxes</th>
            <th class="num">Loose</th>
            <th class="num">Avail (Pcs)</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}
          <tr class="doc-summary-row">
            <th colspan="6" class="num">TOTAL AVAILABLE STOCK</th>
            <th class="num">${formatNumber(totalFullBoxes)} Boxes</th>
            <th class="num text-muted">-</th>
            <th class="num">${formatNumber(totalStock)} Pcs</th>
            <th></th>
          </tr>
        </tbody>
      </table>
      <div class="doc-footer-note">${escapeHtml(co.company_name)} &bull; ${escapeHtml(co.address)} &bull; Tel: ${escapeHtml(co.phone_numbers)}</div>
    </div>
  `;
}

function printCurrentStock() {
  const list = getFilteredStockList();
  if (list.length === 0) {
    showToast('No stock items match your current filter.', 'warning');
    return;
  }
  triggerWindowPrint(buildCurrentStockSheetHtml(list), 'a4');
}

function downloadCurrentStockPdf() {
  const list = getFilteredStockList();
  if (list.length === 0) {
    showToast('No stock items match your current filter.', 'warning');
    return;
  }
  const doc = createAtasoJsPdf({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const catSel = document.getElementById('stock-category-filter');
  const alertSel = document.getElementById('stock-alert-filter');
  const catLabel = catSel?.selectedOptions?.[0]?.textContent || 'All Categories';
  const alertLabel = alertSel?.selectedOptions?.[0]?.textContent || 'All Stock Levels';
  const todayStr = getColomboDateString();

  const { marginX, pageW, navy, nextY } = createExecutivePdfHeader(doc, {
    docTitle: 'CURRENT WAREHOUSE STOCK REPORT',
    docNo: `${formatNumber(list.length)} Product(s)`,
    dateStr: formatDateTime(new Date().toISOString())
  });

  let totalStock = 0;
  let totalFullBoxes = 0;
  const rows = list.map((p, idx) => {
    const qty = Number(p.current_stock || 0);
    const pack = computePackingBreakdown(qty, p.units_per_box);
    totalStock += qty;
    totalFullBoxes += pack.fullBoxes;
    return [
      idx + 1,
      p.product_code,
      p.name,
      getCategoryName(p.category_id),
      p.retail_price !== null ? formatCurrency(p.retail_price) : '-',
      pack.unitsPerBox ? formatNumber(pack.unitsPerBox) : '-',
      formatNumber(pack.fullBoxes),
      formatNumber(pack.loosePieces),
      formatNumber(qty),
      getStockStatus(p).label
    ];
  });

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.25);
  doc.roundedRect(marginX, nextY, pageW - marginX * 2, 11.5, 1.2, 1.2, 'FD');
  doc.setFontSize(7.8);
  doc.setTextColor(22, 32, 51);
  doc.setFont('helvetica', 'bold');
  doc.text(`Filter: ${catLabel}  |  Status: ${alertLabel}`, marginX + 3, nextY + 4.3);
  doc.setFont('helvetica', 'normal');
  doc.text(`Total Products: ${formatNumber(list.length)}   |   Total Full Boxes: ${formatNumber(totalFullBoxes)}   |   Total Available Stock: ${formatNumber(totalStock)} pcs`, marginX + 3, nextY + 8.8);

  doc.autoTable({
    startY: nextY + 14,
    head: [['#', 'Code', 'Product Name', 'Cat', 'Retail', 'Pcs/Box', 'Boxes', 'Loose', 'Avail Pcs', 'Status']],
    body: rows,
    foot: [['', '', `TOTAL LINES: ${list.length}`, '', '', 'TOTAL', formatNumber(totalFullBoxes), '-', formatNumber(totalStock), '']],
    showFoot: 'lastPage',
    theme: 'grid',
    headStyles: { fillColor: [241, 245, 249], textColor: navy, lineColor: [148, 163, 184], lineWidth: 0.25, fontStyle: 'bold', fontSize: 7.2, cellPadding: { top: 1.3, right: 1.2, bottom: 1.3, left: 1.2 } },
    bodyStyles: { fontSize: 7.2, textColor: [22, 32, 51], lineColor: [203, 213, 225], lineWidth: 0.2, cellPadding: { top: 1.1, right: 1.2, bottom: 1.1, left: 1.2 } },
    alternateRowStyles: { fillColor: [250, 251, 253] },
    footStyles: { fillColor: [248, 250, 252], textColor: navy, lineColor: [148, 163, 184], lineWidth: 0.25, fontStyle: 'bold', fontSize: 7.2, cellPadding: { top: 1.3, right: 1.2, bottom: 1.3, left: 1.2 } },
    columnStyles: {
      0: { cellWidth: 8, halign: 'center' },
      1: { cellWidth: 16 },
      2: { cellWidth: 52 },
      3: { cellWidth: 16 },
      4: { cellWidth: 20, halign: 'right' },
      5: { cellWidth: 14, halign: 'right' },
      6: { cellWidth: 14, halign: 'right', fontStyle: 'bold' },
      7: { cellWidth: 14, halign: 'right' },
      8: { cellWidth: 16, halign: 'right', fontStyle: 'bold' },
      9: { cellWidth: 20 }
    },
    didParseCell: createA4ItemFontHook([2, 4, 5, 6, 7, 8], 8.6),
    margin: { left: marginX, right: marginX, bottom: 14 }
  });

  const co = APP_STATE.company;
  const pageH = doc.internal.pageSize.getHeight();
  const totalPages = doc.internal.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.25);
    doc.line(marginX, pageH - 11, pageW - marginX, pageH - 11);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(100, 116, 139);
    doc.text(`${co.company_name} — Current Warehouse Stock (${todayStr})`, marginX, pageH - 7);
    doc.text(`Page ${p} of ${totalPages}`, pageW - marginX, pageH - 7, { align: 'right' });
  }

  doc.save(`ATASO_Current_Stock_${todayStr}.pdf`);
}

function renderStockInventory() {
  const needsOpeningCount = APP_STATE.products.filter(
    p => p.is_active && !p.opening_stock_entered && Number(p.current_stock) <= 0
  ).length;
  const needsBanner = document.getElementById('needs-opening-banner');
  if (needsBanner) {
    document.getElementById('needs-opening-count').textContent = needsOpeningCount;
    needsBanner.classList.toggle('hidden', needsOpeningCount === 0);
  }

  const list = getFilteredStockList();

  const tbody = document.getElementById('stock-table-tbody');
  if (list.length === 0) {
    tbody.innerHTML = '<tr><td colspan="10" class="text-center text-muted">No stock records found.</td></tr>';
    return;
  }

  const heldByProduct = getHeldReturnStatsByProduct();

  tbody.innerHTML = list.map(p => {
    const st = getStockStatus(p);
    const openingCell = p.opening_stock_entered
      ? `${formatNumber(p.opening_stock)} <small class="text-success">&#10003;</small>`
      : '<span class="badge badge-muted">Not Entered</span>';
    const availCell = st.key === 'needs_opening'
      ? '<span class="text-muted">Pending Entry</span>'
      : `<strong>${formatNumber(p.current_stock)}</strong>`;
    const h = heldByProduct[p.id] || { damaged: 0, defective: 0, pending: 0 };
    const heldParts = [];
    if (h.damaged > 0) heldParts.push(`<span class="text-danger">Dmg:${formatNumber(h.damaged)}</span>`);
    if (h.defective > 0) heldParts.push(`<span class="text-warning">Def:${formatNumber(h.defective)}</span>`);
    if (h.pending > 0) heldParts.push(`<span class="text-info">Pend:${formatNumber(h.pending)}</span>`);
    const heldCell = heldParts.length > 0 ? `<small>${heldParts.join(' ')}</small>` : '<span class="text-muted">-</span>';
    return `
      <tr>
        <td><code>${escapeHtml(p.product_code)}</code></td>
        <td><strong>${escapeHtml(p.name)}</strong>${!p.is_active ? ' <span class="badge badge-muted">Inactive</span>' : ''}</td>
        <td>${escapeHtml(getCategoryName(p.category_id))}</td>
        <td class="num">${p.retail_price !== null ? formatCurrency(p.retail_price) : '<span class="badge badge-warning">-</span>'}</td>
        <td class="num">${openingCell}</td>
        <td class="num">${availCell}</td>
        <td class="num">${heldCell}</td>
        <td class="num">${formatNumber(p.minimum_stock)}</td>
        <td><span class="badge ${st.badge}">${st.label}</span></td>
        <td class="table-actions">
          <button type="button" class="btn btn-sm btn-outline" onclick="openManualOpeningStockModal('${p.id}')">Opening</button>
          <button type="button" class="btn btn-sm btn-ghost" onclick="openStockAdjustmentModal('${p.id}')">Adjust</button>
          <button type="button" class="btn btn-sm btn-outline-danger" onclick="deleteProduct('${p.id}')">Delete</button>
        </td>
      </tr>
    `;
  }).join('');
}

function openManualOpeningStockModal(preselectedId = null) {
  const options = APP_STATE.products.map(p =>
    `<option value="${p.id}" ${p.id === preselectedId ? 'selected' : ''}>${escapeHtml(p.product_code)} — ${escapeHtml(p.name)} (${p.retail_price !== null ? formatCurrency(p.retail_price) : '-'}) [Current: ${p.current_stock}]</option>`
  ).join('');

  const html = `
    <form id="manual-opening-form">
      <div class="form-group">
        <label for="mos-product">Select Product *</label>
        <select id="mos-product" required>${options}</select>
      </div>
      <div id="mos-status-banner" class="alert alert-warning hidden text-sm"></div>
      <div class="form-row">
        <div class="form-group">
          <label for="mos-qty">Opening Stock Quantity *</label>
          <input type="number" id="mos-qty" min="0" step="1" required />
        </div>
        <div class="form-group">
          <label for="mos-min">Minimum Stock Level</label>
          <input type="number" id="mos-min" min="0" step="1" />
        </div>
      </div>
      <div id="mos-overwrite-wrap" class="form-group hidden">
        <label style="display:flex;align-items:center;gap:8px;cursor:pointer;">
          <input type="checkbox" id="mos-overwrite-chk" style="width:auto;" />
          Administrator Override: overwrite previously recorded opening stock
        </label>
      </div>
      <div class="form-actions">
        <button type="button" class="btn btn-ghost" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn btn-primary">Save Opening Stock</button>
      </div>
    </form>
  `;

  openModal('Manual Opening Stock Entry', html);

  const prodSelect = document.getElementById('mos-product');
  const syncStatus = () => {
    const prod = getProductById(prodSelect.value);
    const banner = document.getElementById('mos-status-banner');
    const overwriteWrap = document.getElementById('mos-overwrite-wrap');
    if (prod) {
      document.getElementById('mos-min').value = prod.minimum_stock;
      if (prod.opening_stock_entered) {
        banner.textContent = `Opening stock (${prod.opening_stock}) was already entered for ${prod.name} (${prod.product_code}). Duplicate opening stock is blocked unless overridden by Admin.`;
        banner.classList.remove('hidden');
        overwriteWrap.classList.toggle('hidden', APP_STATE.profile?.role !== 'admin');
      } else {
        banner.classList.add('hidden');
        overwriteWrap.classList.add('hidden');
      }
    }
  };
  prodSelect.addEventListener('change', syncStatus);
  syncStatus();

  document.getElementById('manual-opening-form').addEventListener('submit', submitManualOpeningStock);
}

async function submitManualOpeningStock(e) {
  e.preventDefault();
  const productId = document.getElementById('mos-product').value;
  const qty = parseInt(document.getElementById('mos-qty').value, 10);
  const minRaw = document.getElementById('mos-min').value;
  const minStock = minRaw === '' ? null : parseInt(minRaw, 10);
  const allowOverwrite = document.getElementById('mos-overwrite-chk')?.checked || false;

  try {
    const { error } = await APP_STATE.supabase.rpc('rpc_set_opening_stock', {
      p_product_id: productId,
      p_quantity: qty,
      p_minimum_stock: minStock,
      p_allow_overwrite: allowOverwrite
    });
    if (error) throw error;
    showToast('Opening stock saved.', 'success');
    closeModal();
    await loadAllData();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function openExcelImportModal() {
  APP_STATE.excelImportRows = [];
  const html = `
    <div class="alert alert-info text-sm">
      <div>
        Upload an Excel (.xlsx / .xls / .csv) file with columns: <strong>Product ID</strong>, <strong>Product Name</strong>, <strong>Category</strong>, <strong>Retail Price</strong>, <strong>Opening Stock</strong>, <strong>Minimum Stock</strong>.
      </div>
      <button type="button" class="btn btn-sm btn-outline" onclick="downloadOpeningStockTemplate()">Download Template (.xlsx)</button>
    </div>

    <div class="form-group">
      <label for="excel-file-input">Select Excel File</label>
      <input type="file" id="excel-file-input" accept=".xlsx,.xls,.csv" />
    </div>

    <div id="excel-preview-container" class="hidden">
      <div id="excel-preview-summary" class="rep-summary-strip"></div>
      <div class="table-responsive" style="max-height:320px;overflow-y:auto;">
        <table class="data-table">
          <thead>
            <tr>
              <th>Row</th>
              <th>Product ID</th>
              <th>Product Name</th>
              <th>Category</th>
              <th class="num">Retail Price</th>
              <th class="num">Opening Stock</th>
              <th class="num">Min Stock</th>
              <th>Validation</th>
            </tr>
          </thead>
          <tbody id="excel-preview-tbody"></tbody>
        </table>
      </div>
      <div class="form-actions">
        <button type="button" class="btn btn-ghost" onclick="closeModal()">Cancel</button>
        <button type="button" id="excel-confirm-import-btn" class="btn btn-primary" onclick="confirmExcelImport()">Import Valid Rows</button>
      </div>
    </div>
  `;

  openModal('Excel Opening Stock Import', html, true);
  document.getElementById('excel-file-input').addEventListener('change', handleExcelFileSelect);
}

function downloadOpeningStockTemplate() {
  const rows = APP_STATE.products.map(p => ({
    'Product ID': p.product_code,
    'Product Name': p.name,
    'Category': getCategoryName(p.category_id),
    'Retail Price': p.retail_price !== null ? Number(p.retail_price) : '-',
    'Opening Stock': p.opening_stock_entered ? p.opening_stock : '',
    'Minimum Stock': p.minimum_stock
  }));

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Opening Stock');
  XLSX.writeFile(wb, 'ATASO_Opening_Stock_Template.xlsx');
}

function handleExcelFileSelect(e) {
  const file = e.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = evt => {
    try {
      const wb = XLSX.read(new Uint8Array(evt.target.result), { type: 'array' });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const rawRows = XLSX.utils.sheet_to_json(sheet, { defval: '' });
      validateAndPreviewExcelRows(rawRows);
    } catch (err) {
      showToast('Could not parse Excel file: ' + err.message, 'error');
    }
  };
  reader.readAsArrayBuffer(file);
}

function normalizeCol(obj, candidates) {
  for (const key of Object.keys(obj)) {
    const clean = key.trim().toLowerCase().replace(/[\s_-]+/g, '');
    if (candidates.includes(clean)) return obj[key];
  }
  return '';
}

function validateAndPreviewExcelRows(rawRows) {
  const seenCodes = new Set();
  const parsed = rawRows.map((row, idx) => {
    const code = String(normalizeCol(row, ['productid', 'code', 'id', 'productcode'])).trim();
    const name = String(normalizeCol(row, ['productname', 'name', 'itemname'])).trim();
    const cat = String(normalizeCol(row, ['category', 'categoryname'])).trim();
    const priceRaw = normalizeCol(row, ['retailprice', 'price', 'retail']);
    const openingRaw = normalizeCol(row, ['openingstock', 'opening', 'qty', 'quantity']);
    const minRaw = normalizeCol(row, ['minimumstock', 'minstock', 'minimum']);

    const openingBlank = openingRaw === '' || openingRaw === null || openingRaw === undefined;
    const openingQty = openingBlank ? NaN : Number(openingRaw);
    const minStock = minRaw === '' ? null : Number(minRaw);

    let matched = code ? APP_STATE.products.find(p => p.product_code.toLowerCase() === code.toLowerCase()) : null;
    if (!matched && name) {
      const priceNum = priceRaw === '-' || priceRaw === '' ? null : round2(Number(priceRaw));
      matched = APP_STATE.products.find(p =>
        p.name.trim().toLowerCase() === name.toLowerCase() &&
        ((p.retail_price === null && priceNum === null) || (p.retail_price !== null && priceNum !== null && Number(p.retail_price) === priceNum))
      );
    }

    let status = 'valid';
    let message = 'Ready to import';

    if (!matched) {
      status = 'error';
      message = 'Product ID / Name+Price not found';
    } else if (seenCodes.has(matched.product_code)) {
      status = 'error';
      message = 'Duplicate row in file';
    } else if (matched.opening_stock_entered) {
      status = 'duplicate';
      message = `Already entered (${matched.opening_stock})`;
    } else if (openingBlank) {
      status = 'skip';
      message = 'Blank qty (skipped)';
    } else if (!Number.isInteger(openingQty) || openingQty < 0) {
      status = 'error';
      message = 'Invalid Opening Stock qty';
    } else if (minStock !== null && (!Number.isInteger(minStock) || minStock < 0)) {
      status = 'error';
      message = 'Invalid Minimum Stock';
    }

    if (matched) seenCodes.add(matched.product_code);

    return {
      rowNum: idx + 2,
      product_id: matched ? matched.id : null,
      product_code: matched ? matched.product_code : code,
      product_name: matched ? matched.name : name,
      category: matched ? getCategoryName(matched.category_id) : cat,
      retail_price: matched ? matched.retail_price : priceRaw,
      opening_stock: openingQty,
      minimum_stock: minStock,
      status,
      message
    };
  });

  APP_STATE.excelImportRows = parsed;
  const validCount = parsed.filter(r => r.status === 'valid').length;
  const dupCount = parsed.filter(r => r.status === 'duplicate').length;
  const skipCount = parsed.filter(r => r.status === 'skip').length;
  const errCount = parsed.filter(r => r.status === 'error').length;

  document.getElementById('excel-preview-container').classList.remove('hidden');
  document.getElementById('excel-preview-summary').innerHTML = `
    <div class="rep-stat">Total Rows<strong>${parsed.length}</strong></div>
    <div class="rep-stat">Valid to Import<strong class="text-success">${validCount}</strong></div>
    <div class="rep-stat">Blocked Duplicates<strong>${dupCount}</strong></div>
    <div class="rep-stat">Blank Skipped<strong>${skipCount}</strong></div>
    <div class="rep-stat">Invalid Rows<strong class="text-danger">${errCount}</strong></div>
  `;

  document.getElementById('excel-preview-tbody').innerHTML = parsed.map(r => {
    const badge = r.status === 'valid'
      ? 'badge-success'
      : (r.status === 'duplicate' ? 'badge-warning' : (r.status === 'skip' ? 'badge-muted' : 'badge-danger'));
    return `
      <tr>
        <td>${r.rowNum}</td>
        <td><code>${escapeHtml(r.product_code)}</code></td>
        <td>${escapeHtml(r.product_name)}</td>
        <td>${escapeHtml(r.category)}</td>
        <td class="num">${r.retail_price !== null && r.retail_price !== '' && r.retail_price !== '-' ? formatCurrency(r.retail_price) : '-'}</td>
        <td class="num">${Number.isFinite(r.opening_stock) ? r.opening_stock : '-'}</td>
        <td class="num">${r.minimum_stock !== null && Number.isFinite(r.minimum_stock) ? r.minimum_stock : '-'}</td>
        <td><span class="badge ${badge}">${escapeHtml(r.message)}</span></td>
      </tr>
    `;
  }).join('');

  document.getElementById('excel-confirm-import-btn').disabled = validCount === 0;
}

async function confirmExcelImport() {
  const validRows = APP_STATE.excelImportRows.filter(r => r.status === 'valid');
  if (validRows.length === 0) return;

  const btn = document.getElementById('excel-confirm-import-btn');
  setButtonBusy(btn, true, 'Importing...');
  try {
    const payload = validRows.map(r => ({
      product_id: r.product_id,
      product_code: r.product_code,
      opening_stock: r.opening_stock,
      minimum_stock: r.minimum_stock
    }));
    const { data, error } = await APP_STATE.supabase.rpc('rpc_bulk_opening_stock', { p_items: payload });
    if (error) throw error;
    showToast(`Imported opening stock for ${data.imported_count} product(s).`, 'success');
    closeModal();
    await loadAllData();
  } catch (err) {
    showToast(err.message || 'Excel import failed.', 'error');
  } finally {
    setButtonBusy(btn, false);
  }
}

function openStockAdjustmentModal(preselectedId = null) {
  const options = APP_STATE.products.map(p =>
    `<option value="${p.id}" ${p.id === preselectedId ? 'selected' : ''}>${escapeHtml(p.product_code)} — ${escapeHtml(p.name)} (Stock: ${p.current_stock})</option>`
  ).join('');

  const html = `
    <form id="stock-adjust-form">
      <div class="form-group">
        <label for="adj-product">Select Product *</label>
        <select id="adj-product" required>${options}</select>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label for="adj-type">Adjustment Type *</label>
          <select id="adj-type" required>
            <option value="INCREASE">Stock Increase (+)</option>
            <option value="DECREASE">Stock Decrease (-)</option>
            <option value="CORRECTION">Stock Correction (+/-)</option>
          </select>
        </div>
        <div class="form-group">
          <label for="adj-qty">Quantity *</label>
          <input type="number" id="adj-qty" step="1" required placeholder="Enter quantity" />
        </div>
      </div>
      <div class="form-group">
        <label for="adj-reason">Reason *</label>
        <input type="text" id="adj-reason" required placeholder="e.g. New factory production batch / Damaged goods" />
      </div>
      <div class="form-actions">
        <button type="button" class="btn btn-ghost" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn btn-primary">Apply Adjustment</button>
      </div>
    </form>
  `;
  openModal('Manual Stock Adjustment', html);
  document.getElementById('stock-adjust-form').addEventListener('submit', submitStockAdjustment);
}

async function submitStockAdjustment(e) {
  e.preventDefault();
  const productId = document.getElementById('adj-product').value;
  const adjType = document.getElementById('adj-type').value;
  let qty = parseInt(document.getElementById('adj-qty').value, 10);
  const reason = document.getElementById('adj-reason').value.trim();

  if (!qty || Number.isNaN(qty)) {
    showToast('Enter a valid non-zero quantity.', 'error');
    return;
  }
  if (adjType === 'INCREASE' && qty < 0) qty = Math.abs(qty);
  if (adjType === 'DECREASE' && qty > 0) qty = -qty;

  try {
    const { error } = await APP_STATE.supabase.rpc('rpc_adjust_stock', {
      p_product_id: productId,
      p_adjustment_type: adjType,
      p_quantity_change: qty,
      p_reason: reason
    });
    if (error) throw error;
    showToast('Stock adjusted successfully.', 'success');
    closeModal();
    await loadAllData();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// ----------------------------------------------------------------------------
// 11. FACTORY DISPATCH OPERATIONS (STOCK IN TO WAREHOUSE)
// ----------------------------------------------------------------------------
function populateFactoryDispatchProducts() {
  populateComboProductSelect('fd');
  updateFactoryDispatchAvailableDisplay();
}

function updateFactoryDispatchAvailableDisplay() {
  const pid = document.getElementById('fd-product-select')?.value;
  const prod = getProductById(pid);
  const el = document.getElementById('fd-available-stock');
  if (el) el.textContent = prod ? formatNumber(prod.current_stock) : '0';
}

function addFactoryDispatchItem() {
  const pid = document.getElementById('fd-product-select').value;
  const qty = parseInt(document.getElementById('fd-qty-input').value, 10);
  const prod = getProductById(pid);

  if (!prod) {
    showToast('Select a valid product.', 'error');
    return;
  }
  if (!qty || qty <= 0) {
    showToast('Enter a dispatch IN quantity greater than 0.', 'error');
    return;
  }

  const existing = APP_STATE.factoryDispatchCart.find(i => i.product_id === pid);
  const newTotal = (existing ? existing.quantity : 0) + qty;

  if (existing) {
    existing.quantity = newTotal;
  } else {
    APP_STATE.factoryDispatchCart.push({
      product_id: prod.id,
      product_code: prod.product_code,
      name: prod.name,
      available: prod.current_stock,
      quantity: qty
    });
  }

  document.getElementById('fd-qty-input').value = '';
  renderFactoryDispatchCart();
}

function removeFactoryDispatchItem(index) {
  APP_STATE.factoryDispatchCart.splice(index, 1);
  renderFactoryDispatchCart();
}

function renderFactoryDispatchCart() {
  const tbody = document.getElementById('fd-cart-tbody');
  const totalEl = document.getElementById('fd-total-qty');

  if (APP_STATE.factoryDispatchCart.length === 0) {
    tbody.innerHTML = '<tr><td colspan="5" class="text-center text-muted">No products added yet.</td></tr>';
    totalEl.textContent = '0';
    return;
  }

  let totalQty = 0;
  tbody.innerHTML = APP_STATE.factoryDispatchCart.map((item, idx) => {
    const prod = getProductById(item.product_id);
    const avail = prod ? Number(prod.current_stock) : Number(item.available);
    const newStock = avail + Number(item.quantity);
    totalQty += item.quantity;
    return `
      <tr>
        <td><span class="text-muted">${idx + 1}.</span> <strong>${escapeHtml(item.name)}</strong><br><small class="text-muted">${escapeHtml(item.product_code)}</small></td>
        <td class="num">${formatNumber(avail)}</td>
        <td class="num text-success"><strong>+${formatNumber(item.quantity)}</strong></td>
        <td class="num text-success"><strong>${formatNumber(newStock)}</strong></td>
        <td class="table-actions">
          <button type="button" class="btn btn-sm btn-ghost" title="Move Up" ${idx === 0 ? 'disabled' : ''} onclick="moveCartLineItem('fd', ${idx}, -1)">&uarr;</button>
          <button type="button" class="btn btn-sm btn-ghost" title="Move Down" ${idx === APP_STATE.factoryDispatchCart.length - 1 ? 'disabled' : ''} onclick="moveCartLineItem('fd', ${idx}, 1)">&darr;</button>
          <button type="button" class="btn btn-sm btn-ghost text-danger" onclick="removeFactoryDispatchItem(${idx})">&times;</button>
        </td>
      </tr>
    `;
  }).join('');

  totalEl.textContent = formatNumber(totalQty);
}

async function confirmFactoryDispatch() {
  if (APP_STATE.factoryDispatchCart.length === 0) {
    showToast('Add at least one product to confirm factory dispatch.', 'error');
    return;
  }
  const btn = document.getElementById('fd-confirm-btn');
  setButtonBusy(btn, true, 'Adding to Warehouse...');
  try {
    const payload = APP_STATE.factoryDispatchCart.map((i, idx) => ({ product_id: i.product_id, quantity: i.quantity, line_no: idx + 1 }));
    const { data, error } = await APP_STATE.supabase.rpc('rpc_create_factory_dispatch', {
      p_items: payload,
      p_destination: document.getElementById('fd-destination').value.trim(),
      p_vehicle_no: document.getElementById('fd-vehicle').value.trim(),
      p_notes: document.getElementById('fd-notes').value.trim(),
      p_idempotency_key: generateIdempotencyKey()
    });
    if (error) throw error;
    saveDocItemOrder(data.dispatch_id, payload.map(i => i.product_id));

    APP_STATE.factoryDispatchCart = [];
    document.getElementById('fd-destination').value = '';
    document.getElementById('fd-vehicle').value = '';
    document.getElementById('fd-notes').value = '';
    renderFactoryDispatchCart();
    await loadAllData();

    showToast(`Factory Dispatch ${data.dispatch_no} saved & warehouse stock increased (+${data.total_quantity}).`, 'success');
    await viewDispatchNoteModal('factory', data.dispatch_id);
  } catch (err) {
    showToast(err.message || 'Factory dispatch failed.', 'error');
  } finally {
    setButtonBusy(btn, false);
  }
}

function renderFactoryDispatchHistory() {
  const search = (document.getElementById('fd-history-search')?.value || '').trim().toLowerCase();
  const list = APP_STATE.factoryDispatches.filter(d =>
    !search || d.dispatch_no.toLowerCase().includes(search) || (d.destination || '').toLowerCase().includes(search)
  );
  const tbody = document.getElementById('fd-history-tbody');
  if (list.length === 0) {
    tbody.innerHTML = '<tr><td colspan="5" class="text-center text-muted">No factory dispatches recorded yet.</td></tr>';
    return;
  }
  tbody.innerHTML = list.map(d => `
    <tr>
      <td><code>${escapeHtml(d.dispatch_no)}</code></td>
      <td><small>${escapeHtml(formatDateTime(d.dispatch_date))}</small></td>
      <td>${escapeHtml(d.destination || '-')}</td>
      <td class="num"><strong>${formatNumber(d.total_quantity)}</strong></td>
      <td class="table-actions">
        <button type="button" class="btn btn-sm btn-outline" onclick="viewDispatchNoteModal('factory', '${d.id}')">View</button>
        <button type="button" class="btn btn-sm btn-primary" onclick="downloadDispatchPdf('factory', '${d.id}')">PDF</button>
        <button type="button" class="btn btn-sm btn-outline-danger" onclick="deleteFactoryDispatch('${d.id}')">Delete</button>
      </td>
    </tr>
  `).join('');
}

async function deleteFactoryDispatch(dispatchId) {
  const disp = APP_STATE.factoryDispatches.find(d => d.id === dispatchId);
  if (!disp) return;
  if (!window.confirm(`Delete Factory Dispatch ${disp.dispatch_no} (+${disp.total_quantity} units IN)?\n\nThose received stock quantities will be subtracted back out of Warehouse Stock (fails if already sold/dispatched).`)) {
    return;
  }

  try {
    const { error } = await APP_STATE.supabase.rpc('rpc_delete_factory_dispatch', { p_dispatch_id: dispatchId });
    if (error) throw error;
    closeModal();
    showToast(`Factory Dispatch ${disp.dispatch_no} deleted & stock reversed.`, 'success');
    await loadAllData();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// ----------------------------------------------------------------------------
// 12. CUSTOMER MANAGEMENT & SALESPERSON ASSIGNMENT
// ----------------------------------------------------------------------------
function getSalespersonById(spId) {
  return APP_STATE.salespeople.find(s => s.id === spId) || null;
}

function getSalespersonHeldQty(spId, productId) {
  if (!spId || !productId) return 0;
  const row = APP_STATE.salespersonStock.find(r => r.salesperson_id === spId && r.product_id === productId);
  return row ? Number(row.available_quantity || 0) : 0;
}

function getBillingAvailableSummary(custId, productId) {
  const prod = getProductById(productId);
  let warehouseQty = prod ? Number(prod.current_stock || 0) : 0;
  const cust = APP_STATE.customers.find(c => c.id === custId);
  const spObj = cust && cust.assigned_salesperson_id ? getSalespersonById(cust.assigned_salesperson_id) : null;
  let spHeldQty = spObj ? getSalespersonHeldQty(spObj.id, productId) : 0;

  // When editing an existing FINALIZED invoice, add back what that invoice already consumed
  if (APP_STATE.editingInvoiceId && Array.isArray(APP_STATE.editingInvoiceOriginalItems)) {
    APP_STATE.editingInvoiceOriginalItems
      .filter(it => it.product_id === productId)
      .forEach(it => {
        const origSp = Number(it.from_salesperson_stock || 0);
        const origWh = (origSp === 0 && Number(it.from_warehouse_stock || 0) === 0)
          ? Number(it.quantity || 0)
          : Number(it.from_warehouse_stock || 0);
        warehouseQty += origWh;
        if (spObj && APP_STATE.editingInvoiceOriginalCustSpId === spObj.id) {
          spHeldQty += origSp;
        }
      });
  }

  return { spObj, warehouseQty, spHeldQty, totalAvailable: warehouseQty + spHeldQty };
}

function getSpDispatchAvailableQty(productId) {
  const prod = getProductById(productId);
  let avail = prod ? Number(prod.current_stock || 0) : 0;
  if (APP_STATE.editingSpDispatchId && Array.isArray(APP_STATE.editingSpDispatchOriginalItems)) {
    APP_STATE.editingSpDispatchOriginalItems
      .filter(it => it.product_id === productId)
      .forEach(it => {
        avail += Number(it.quantity || 0);
      });
  }
  return avail;
}

function renderCustomers() {
  const search = document.getElementById('customer-search').value.trim().toLowerCase();
  const statusFilter = document.getElementById('customer-status-filter').value;
  const spFilter = document.getElementById('customer-sp-filter')?.value || 'all';

  const list = APP_STATE.customers.filter(c => {
    const sp = c.assigned_salesperson_id ? getSalespersonById(c.assigned_salesperson_id) : null;
    const matchText = !search ||
      c.name.toLowerCase().includes(search) ||
      c.customer_code.toLowerCase().includes(search) ||
      (c.telephone || '').toLowerCase().includes(search) ||
      (sp && (sp.name.toLowerCase().includes(search) || sp.salesperson_code.toLowerCase().includes(search)));
    const matchStatus = statusFilter === 'all' || (statusFilter === 'active' ? c.is_active : !c.is_active);
    const matchSp = spFilter === 'all' || c.assigned_salesperson_id === spFilter;
    return matchText && matchStatus && matchSp;
  });

  const tbody = document.getElementById('customers-table-tbody');
  if (list.length === 0) {
    tbody.innerHTML = '<tr><td colspan="9" class="text-center text-muted">No customers found.</td></tr>';
    return;
  }

  tbody.innerHTML = list.map(c => {
    const sp = c.assigned_salesperson_id ? getSalespersonById(c.assigned_salesperson_id) : null;
    const spBadge = sp
      ? `<span class="badge badge-info">${escapeHtml(sp.name)} (${escapeHtml(sp.salesperson_code)})</span>`
      : '<span class="badge badge-muted">Unassigned</span>';
    return `
    <tr>
      <td><code>${escapeHtml(c.customer_code)}</code></td>
      <td><strong>${escapeHtml(c.name)}</strong></td>
      <td>${spBadge}</td>
      <td>${escapeHtml(c.contact_person || '-')}</td>
      <td>${escapeHtml(c.telephone || '-')}</td>
      <td><small>${escapeHtml(c.address || '-')}</small></td>
      <td class="num"><span class="badge badge-navy">${Number(c.additional_discount_pct).toFixed(2).replace(/\.00$/, '')}%</span></td>
      <td><span class="badge ${c.is_active ? 'badge-success' : 'badge-muted'}">${c.is_active ? 'Active' : 'Inactive'}</span></td>
      <td class="table-actions">
        <button type="button" class="btn btn-sm btn-outline" onclick="viewCustomerHistory('${c.id}')">History</button>
        <button type="button" class="btn btn-sm btn-outline" onclick="openCustomerModal('${c.id}')">Edit</button>
        <button type="button" class="btn btn-sm btn-ghost" onclick="toggleCustomerActive('${c.id}')">${c.is_active ? 'Deactivate' : 'Activate'}</button>
        <button type="button" class="btn btn-sm btn-outline-danger" onclick="deleteCustomer('${c.id}')">Delete</button>
      </td>
    </tr>`;
  }).join('');
}

async function openCustomerModal(customerId = null) {
  const cust = customerId ? APP_STATE.customers.find(c => c.id === customerId) : null;
  const code = cust ? cust.customer_code : getNextSequentialCode(APP_STATE.customers, 'customer_code', 'CUS', 1);
  const ownerDefaultSp = APP_STATE.salespeople.find(s => s.status === 'ACTIVE' && (s.salesperson_code === 'SP-001' || /riyas|riaz/i.test(s.name)));
  const selectedSpId = cust ? (cust.assigned_salesperson_id || '') : (ownerDefaultSp ? ownerDefaultSp.id : '');
  const spOptions = '<option value="">-- Unassigned --</option>' + APP_STATE.salespeople.map(s =>
    `<option value="${s.id}" ${s.id === selectedSpId ? 'selected' : ''}>${escapeHtml(s.name)} (${escapeHtml(s.salesperson_code)})${s.status !== 'ACTIVE' ? ' [Inactive]' : ''}</option>`
  ).join('');

  const html = `
    <form id="customer-modal-form">
      <div class="form-row">
        <div class="form-group">
          <label for="cust-code">Customer ID *</label>
          <input type="text" id="cust-code" value="${escapeHtml(code)}" ${cust ? 'readonly' : 'required'} />
        </div>
        <div class="form-group flex-2">
          <label for="cust-name">Customer Name *</label>
          <input type="text" id="cust-name" value="${escapeHtml(cust ? cust.name : '')}" required placeholder="e.g. ABC Bookshop" />
        </div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label for="cust-salesperson">Assigned Salesperson</label>
          <select id="cust-salesperson">${spOptions}</select>
          <small class="text-muted">Invoices for this customer auto-link to this salesperson.</small>
        </div>
        <div class="form-group">
          <label for="cust-disc">Additional Discount Percentage (%) *</label>
          <input type="number" id="cust-disc" min="0" max="100" step="0.01" value="${cust ? cust.additional_discount_pct : 0}" required />
          <small class="text-muted">Applied after standard 25% discount.</small>
        </div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label for="cust-contact">Contact Person</label>
          <input type="text" id="cust-contact" value="${escapeHtml(cust ? cust.contact_person : '')}" />
        </div>
        <div class="form-group">
          <label for="cust-tel">Telephone Number</label>
          <input type="text" id="cust-tel" value="${escapeHtml(cust ? cust.telephone : '')}" />
        </div>
      </div>
      <div class="form-group">
        <label for="cust-addr">Address</label>
        <textarea id="cust-addr" rows="2">${escapeHtml(cust ? cust.address : '')}</textarea>
      </div>
      <div class="form-actions">
        <button type="button" class="btn btn-ghost" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn btn-primary">${cust ? 'Save Changes' : 'Create Customer'}</button>
      </div>
    </form>
  `;
  openModal(cust ? `Edit Customer — ${cust.customer_code}` : 'Add Customer', html);
  document.getElementById('customer-modal-form').addEventListener('submit', e => saveCustomer(e, customerId));
}

async function saveCustomer(e, customerId) {
  e.preventDefault();
  const payload = {
    customer_code: document.getElementById('cust-code').value.trim(),
    name: document.getElementById('cust-name').value.trim(),
    assigned_salesperson_id: document.getElementById('cust-salesperson')?.value || null,
    contact_person: document.getElementById('cust-contact').value.trim(),
    telephone: document.getElementById('cust-tel').value.trim(),
    address: document.getElementById('cust-addr').value.trim(),
    additional_discount_pct: round2(parseFloat(document.getElementById('cust-disc').value) || 0)
  };
  if (payload.additional_discount_pct < 0 || payload.additional_discount_pct > 100) {
    showToast('Additional discount must be between 0% and 100%.', 'error');
    return;
  }

  try {
    if (customerId) {
      const { error } = await APP_STATE.supabase.from('customers').update(payload).eq('id', customerId);
      if (error) throw error;
      showToast('Customer updated.', 'success');
    } else {
      const { error } = await APP_STATE.supabase.from('customers').insert(payload);
      if (error) throw error;
      showToast('Customer added.', 'success');
    }
    closeModal();
    await loadAllData();
  } catch (err) {
    const msg = err?.message || 'Unable to save customer.';
    if (/assigned_salesperson_id/i.test(msg)) {
      showToast('Run database.sql in Supabase SQL Editor first to enable Customer Salesperson Assignment.', 'error');
    } else {
      showToast(msg, 'error');
    }
  }
}

async function toggleCustomerActive(customerId) {
  const cust = APP_STATE.customers.find(c => c.id === customerId);
  if (!cust) return;
  try {
    const { error } = await APP_STATE.supabase
      .from('customers')
      .update({ is_active: !cust.is_active })
      .eq('id', customerId);
    if (error) throw error;
    showToast(`Customer ${cust.is_active ? 'deactivated' : 'activated'}.`, 'success');
    await loadAllData();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function deleteCustomer(customerId) {
  const cust = APP_STATE.customers.find(c => c.id === customerId);
  if (!cust) return;
  const invCount = APP_STATE.invoices.filter(i => i.customer_id === customerId).length;
  const msg = invCount > 0
    ? `Delete customer "${cust.name}" (${cust.customer_code})?\n\nTheir ${invCount} past invoice(s) will retain their saved customer snapshot details.`
    : `Permanently delete customer "${cust.name}" (${cust.customer_code})?`;

  if (!window.confirm(msg)) return;
  try {
    const { error } = await APP_STATE.supabase.from('customers').delete().eq('id', customerId);
    if (error) throw error;
    showToast(`Customer "${cust.name}" deleted.`, 'success');
    await loadAllData();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function viewCustomerHistory(customerId) {
  const cust = APP_STATE.customers.find(c => c.id === customerId);
  if (!cust) return;
  const sp = cust.assigned_salesperson_id ? getSalespersonById(cust.assigned_salesperson_id) : null;
  const invs = APP_STATE.invoices.filter(i => i.customer_id === customerId);
  const totalFinalized = invs.filter(i => i.status === 'FINALIZED').reduce((s, i) => s + Number(i.final_payable_amount), 0);

  const html = `
    <div class="info-strip">
      <strong>${escapeHtml(cust.name)}</strong> (${escapeHtml(cust.customer_code)}) &mdash; Additional Discount: <strong>${cust.additional_discount_pct}%</strong> &bull; Salesperson: <strong>${sp ? `${escapeHtml(sp.name)} (${escapeHtml(sp.salesperson_code)})` : 'Unassigned'}</strong><br>
      <small class="text-muted">Tel: ${escapeHtml(cust.telephone || '-')} | Total Finalized Business: <strong>${formatCurrency(totalFinalized)}</strong></small>
    </div>
    <div class="table-responsive">
      <table class="data-table">
        <thead>
          <tr>
            <th>Invoice No</th>
            <th>Date/Time</th>
            <th class="num">Retail Total</th>
            <th class="num">Final Payable</th>
            <th>Status</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          ${invs.length === 0 ? '<tr><td colspan="6" class="text-center text-muted">No invoices for this customer yet.</td></tr>' : invs.map(i => `
            <tr>
              <td><code>${escapeHtml(i.invoice_no)}</code></td>
              <td><small>${escapeHtml(formatDateTime(i.invoice_date))}</small></td>
              <td class="num">${formatCurrency(i.original_retail_total)}</td>
              <td class="num"><strong>${formatCurrency(i.final_payable_amount)}</strong></td>
              <td><span class="badge ${i.status === 'FINALIZED' ? 'badge-success' : 'badge-danger'}">${i.status}</span></td>
              <td><button type="button" class="btn btn-sm btn-outline" onclick="viewInvoiceModal('${i.id}')">Open</button></td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
  openModal(`Customer History — ${cust.name}`, html, true);
}

// ----------------------------------------------------------------------------
// 13. BOX & LOOSE PACKING HELPERS + CUSTOMER BILLING
// ----------------------------------------------------------------------------
function computePackingBreakdown(totalPieces, unitsPerBox) {
  const total = Math.max(0, parseInt(totalPieces, 10) || 0);
  const u = Number(unitsPerBox) > 0 ? Math.floor(Number(unitsPerBox)) : 0;
  if (u > 0) {
    return {
      totalPieces: total,
      unitsPerBox: u,
      fullBoxes: Math.floor(total / u),
      loosePieces: total % u
    };
  }
  return { totalPieces: total, unitsPerBox: null, fullBoxes: 0, loosePieces: total };
}

function formatPackingShort(fullBoxes, loosePieces, unitsPerBox) {
  const b = Number(fullBoxes || 0);
  const l = Number(loosePieces || 0);
  if (Number(unitsPerBox) > 0) {
    return `${formatNumber(b)} Box${b === 1 ? '' : 'es'} + ${formatNumber(l)} Pcs`;
  }
  return `${formatNumber(b + l)} Loose Pcs`;
}

function updatePackingUiForProduct(prefix, selectId, preserveValues = false) {
  const pid = document.getElementById(selectId)?.value;
  const prod = getProductById(pid);
  const unitsEl = document.getElementById(`${prefix}-units-per-box`);
  const warnEl = document.getElementById(`${prefix}-no-box-warning`);
  const boxesEl = document.getElementById(`${prefix}-boxes-input`);
  const looseEl = document.getElementById(`${prefix}-loose-input`);
  const qtyEl = document.getElementById(`${prefix}-qty-input`);
  const formulaEl = document.getElementById(`${prefix}-qty-formula`);
  const quickEl = document.getElementById(`${prefix}-quick-box-input`);

  const hasUnits = Boolean(prod && Number(prod.units_per_box) > 0);
  if (unitsEl) unitsEl.textContent = hasUnits ? `${formatNumber(prod.units_per_box)} pcs` : 'Not Set';
  if (warnEl) warnEl.classList.toggle('hidden', !prod || hasUnits);
  if (!preserveValues && quickEl) quickEl.value = '';
  if (boxesEl) {
    boxesEl.disabled = !hasUnits;
    if (!preserveValues) boxesEl.value = '';
    boxesEl.placeholder = hasUnits ? '0' : 'Set Pcs/Box';
  }
  if (looseEl) {
    looseEl.disabled = !hasUnits;
    if (!preserveValues) looseEl.value = '';
    looseEl.placeholder = hasUnits ? '0' : '-';
  }
  if (qtyEl && !preserveValues) qtyEl.value = '';
  if (formulaEl) {
    if (preserveValues && hasUnits && qtyEl && qtyEl.value) {
      const normalized = computePackingBreakdown(parseInt(qtyEl.value, 10) || 0, prod.units_per_box);
      formulaEl.textContent = `${formatNumber(normalized.fullBoxes)} x ${formatNumber(prod.units_per_box)} + ${formatNumber(normalized.loosePieces)} = ${formatNumber(normalized.totalPieces)} pcs`;
    } else {
      formulaEl.textContent = hasUnits
        ? `0 x ${formatNumber(prod.units_per_box)} + 0 = 0 pcs`
        : (prod ? 'Enter Total Pieces directly (or set Units/Box above)' : 'Select product');
    }
  }
}

function syncBoxLooseControls(prefix, selectId, sourceField) {
  const pid = document.getElementById(selectId)?.value;
  const prod = getProductById(pid);
  const u = prod && Number(prod.units_per_box) > 0 ? Number(prod.units_per_box) : 0;

  const boxesEl = document.getElementById(`${prefix}-boxes-input`);
  const looseEl = document.getElementById(`${prefix}-loose-input`);
  const qtyEl = document.getElementById(`${prefix}-qty-input`);
  const formulaEl = document.getElementById(`${prefix}-qty-formula`);

  let total = 0;
  let boxes = 0;
  let loose = 0;

  if (sourceField === 'total') {
    total = Math.max(0, parseInt(qtyEl.value, 10) || 0);
    if (u > 0) {
      boxes = Math.floor(total / u);
      loose = total % u;
      if (boxesEl) boxesEl.value = total > 0 ? String(boxes) : '';
      if (looseEl) looseEl.value = total > 0 ? String(loose) : '';
    } else {
      boxes = 0;
      loose = total;
    }
  } else {
    if (u <= 0) {
      showToast('Enter and save Units per Box before using Full Boxes / Loose conversion.', 'warning');
      if (boxesEl) boxesEl.value = '';
      if (looseEl) looseEl.value = '';
      return;
    }
    boxes = Math.max(0, parseInt(boxesEl?.value, 10) || 0);
    loose = Math.max(0, parseInt(looseEl?.value, 10) || 0);
    total = (boxes * u) + loose;
    if (qtyEl) qtyEl.value = total > 0 ? String(total) : '';
  }

  if (formulaEl) {
    if (u > 0) {
      const normalized = computePackingBreakdown(total, u);
      formulaEl.textContent = `${formatNumber(normalized.fullBoxes)} x ${formatNumber(u)} + ${formatNumber(normalized.loosePieces)} = ${formatNumber(total)} pcs`;
    } else {
      formulaEl.textContent = `Total: ${formatNumber(total)} loose pcs (Units/Box not set)`;
    }
  }
}

async function quickSaveUnitsPerBox(prefix, selectId) {
  const pid = document.getElementById(selectId)?.value;
  const prod = getProductById(pid);
  const val = parseInt(document.getElementById(`${prefix}-quick-box-input`)?.value, 10);
  if (!prod) {
    showToast('Select a product first.', 'error');
    return;
  }
  if (!val || val <= 0) {
    showToast('Enter a valid Units per Box greater than 0.', 'error');
    return;
  }
  try {
    const { error } = await APP_STATE.supabase
      .from('products')
      .update({ units_per_box: val })
      .eq('id', prod.id);
    if (error) throw error;
    showToast(`Saved Units per Box (${val} pcs/box) for ${prod.name}.`, 'success');
    await loadAllData();
    const sel = document.getElementById(selectId);
    if (sel) {
      sel.value = prod.id;
      if (prefix === 'bill') updateBillingProductMeta();
      else updateSpDispatchAvailableDisplay();
    }
  } catch (err) {
    showToast(err.message || 'Failed to update Units per Box.', 'error');
  }
}

function populateBillingSelectors(preserveInputs = false) {
  const custSelect = document.getElementById('bill-customer-select');
  if (custSelect) {
    const prev = custSelect.value;
    const activeCustomers = APP_STATE.customers.filter(c => c.is_active);
    custSelect.innerHTML = '<option value="">-- Select Customer --</option>' + activeCustomers.map(c =>
      `<option value="${c.id}">${escapeHtml(c.name)} (${escapeHtml(c.customer_code)}) — Add. Disc: ${c.additional_discount_pct}%</option>`
    ).join('');
    if ([...custSelect.options].some(o => o.value === prev)) custSelect.value = prev;
  }
  populateBillingProducts(preserveInputs);
  updateBillingCustomerInfo();
}

const PRODUCT_COMBOS = {
  fd: {
    prefix: 'fd',
    catSelectId: 'fd-category-select',
    searchInputId: 'fd-product-search',
    selectId: 'fd-product-select',
    dropdownId: 'fd-product-dropdown',
    clearBtnId: 'fd-product-clear-btn',
    toggleBtnId: 'fd-product-toggle-btn',
    isFiltering: false,
    highlightedIdx: -1
  },
  bill: {
    prefix: 'bill',
    catSelectId: 'bill-category-select',
    searchInputId: 'bill-product-search',
    selectId: 'bill-product-select',
    dropdownId: 'bill-product-dropdown',
    clearBtnId: 'bill-product-clear-btn',
    toggleBtnId: 'bill-product-toggle-btn',
    isFiltering: false,
    highlightedIdx: -1
  },
  spd: {
    prefix: 'spd',
    catSelectId: 'spd-category-select',
    searchInputId: 'spd-product-search',
    selectId: 'spd-product-select',
    dropdownId: 'spd-product-dropdown',
    clearBtnId: 'spd-product-clear-btn',
    toggleBtnId: 'spd-product-toggle-btn',
    isFiltering: false,
    highlightedIdx: -1
  },
  sr: {
    prefix: 'sr',
    catSelectId: 'sr-category-select',
    searchInputId: 'sr-product-search',
    selectId: 'sr-product-select',
    dropdownId: 'sr-product-dropdown',
    clearBtnId: 'sr-product-clear-btn',
    toggleBtnId: 'sr-product-toggle-btn',
    isFiltering: false,
    highlightedIdx: -1
  }
};

function populateSrDirectProducts() {
  populateComboProductSelect('sr');
}

function formatProductDropdownLabel(prod) {
  if (!prod) return '';
  const priceLabel = (prod.needs_price_entry || prod.retail_price === null) ? 'Price Missing (-)' : formatCurrency(prod.retail_price);
  const boxLabel = Number(prod.units_per_box) > 0 ? `${formatNumber(prod.units_per_box)} pcs/box` : 'Units/Box Not Set';
  return `${prod.name} | ${priceLabel} | ${boxLabel}`;
}

function getFilteredProductsForCombo(prefix) {
  const cfg = PRODUCT_COMBOS[prefix];
  if (!cfg) return [];
  const catId = document.getElementById(cfg.catSelectId)?.value || 'all';
  const rawSearch = cfg.isFiltering ? (document.getElementById(cfg.searchInputId)?.value || '').trim().toLowerCase() : '';
  const tokens = rawSearch ? rawSearch.split(/\s+/).filter(Boolean) : [];

  return APP_STATE.products.filter(p => {
    if (!p.is_active) return false;
    if (catId !== 'all' && p.category_id !== catId) return false;
    if (tokens.length === 0) return true;
    const priceText = (p.needs_price_entry || p.retail_price === null) ? 'missing -' : `${Number(p.retail_price).toFixed(2)} ${p.retail_price}`;
    const boxText = Number(p.units_per_box) > 0 ? `${p.units_per_box} pcs/box` : 'units/box not set';
    const haystack = `${p.name} ${p.product_code} rs ${priceText} ${boxText}`.toLowerCase();
    return tokens.every(tok => haystack.includes(tok));
  });
}

function renderSearchableDropdownList(prefix) {
  const cfg = PRODUCT_COMBOS[prefix];
  const dd = document.getElementById(cfg?.dropdownId);
  const select = document.getElementById(cfg?.selectId);
  if (!dd || !select) return;

  const list = getFilteredProductsForCombo(prefix);
  const selectedId = select.value;

  if (list.length === 0) {
    dd.innerHTML = `<div class="searchable-dd-bar"><span>0 matching items</span><button type="button" class="searchable-dd-close" data-dd-close="${prefix}">Close</button></div><div class="searchable-empty">No matching active products found. Clear search or switch category.</div>`;
    cfg.highlightedIdx = -1;
    return;
  }

  if (cfg.highlightedIdx >= list.length) cfg.highlightedIdx = 0;

  dd.innerHTML = `<div class="searchable-dd-bar"><span>Showing ${list.length} item(s) — Tap to select</span><button type="button" class="searchable-dd-close" data-dd-close="${prefix}">Close</button></div>` + list.map((p, idx) => {
    const priceLabel = (p.needs_price_entry || p.retail_price === null) ? 'Price Missing (-)' : formatCurrency(p.retail_price);
    const hasBox = Number(p.units_per_box) > 0;
    const boxLabel = hasBox ? `${formatNumber(p.units_per_box)} pcs/box` : 'Units/Box Not Set';
    const isSel = p.id === selectedId ? ' is-selected' : '';
    const isHl = idx === cfg.highlightedIdx ? ' active-highlight' : '';
    const stockBadge = p.current_stock <= 0 ? 'text-danger' : (p.current_stock <= p.minimum_stock ? 'text-warning' : '');
    return `
      <button type="button" class="searchable-option${isSel}${isHl}" role="option" data-combo-prefix="${prefix}" data-product-id="${p.id}" aria-selected="${p.id === selectedId}">
        <span class="searchable-option-main">
          <strong>${escapeHtml(p.name)}</strong>
          <span class="dd-sep">|</span>
          <span class="dd-price">${escapeHtml(priceLabel)}</span>
          <span class="dd-sep">|</span>
          <span class="${hasBox ? 'dd-box' : 'dd-box-missing'}">${escapeHtml(boxLabel)}</span>
        </span>
        <span class="searchable-option-sub">
          <span>ID: <code>${escapeHtml(p.product_code)}</code></span>
          <span>&bull; Stock: <strong class="${stockBadge}">${formatNumber(p.current_stock)} pcs</strong></span>
          ${prefix === 'spd' ? `<span>&bull; Dispatch Cost: <strong>${(p.salesperson_cost !== null && p.salesperson_cost !== undefined) ? escapeHtml(formatCurrency(p.salesperson_cost)) : 'Not Set'}</strong></span>` : ''}
        </span>
      </button>
    `;
  }).join('');
}

function openSearchableDropdown(prefix, showAll = false) {
  const cfg = PRODUCT_COMBOS[prefix];
  const dd = document.getElementById(cfg?.dropdownId);
  const combo = dd?.closest('.searchable-select');
  if (!cfg || !dd) return;
  if (showAll) cfg.isFiltering = false;
  Object.keys(PRODUCT_COMBOS).forEach(k => {
    if (k !== prefix) {
      const otherDd = document.getElementById(PRODUCT_COMBOS[k].dropdownId);
      otherDd?.classList.add('hidden');
      clearMobileComboOpenState(otherDd?.closest('.searchable-select'));
    }
  });
  renderSearchableDropdownList(prefix);
  dd.classList.remove('hidden');
  if (combo && typeof window !== 'undefined' && window.innerWidth <= 768) {
    combo.classList.add('is-mobile-open');
    syncMobileComboViewportHeight(combo);
  }
}

function clearMobileComboOpenState(combo) {
  if (!combo) return;
  combo.classList.remove('is-mobile-open');
  combo.style.height = '';
  combo.style.maxHeight = '';
  combo.style.top = '';
}

function syncMobileComboViewportHeight(comboEl = null) {
  const activeCombo = comboEl || document.querySelector('.searchable-select.is-mobile-open');
  if (!activeCombo) return;
  const vv = window.visualViewport;
  if (vv && vv.height > 180) {
    const h = Math.max(220, Math.floor(vv.height - 20));
    activeCombo.style.top = `${Math.max(8, Math.floor(vv.offsetTop + 8))}px`;
    activeCombo.style.height = `${h}px`;
    activeCombo.style.maxHeight = `${h}px`;
  } else {
    activeCombo.style.top = '';
    activeCombo.style.height = '';
    activeCombo.style.maxHeight = '';
  }
}

function closeSearchableDropdown(prefix, restoreDisplay = true) {
  const cfg = PRODUCT_COMBOS[prefix];
  const dd = document.getElementById(cfg?.dropdownId);
  const combo = dd?.closest('.searchable-select');
  const input = document.getElementById(cfg?.searchInputId);
  const select = document.getElementById(cfg?.selectId);
  if (!cfg || !dd) return;
  dd.classList.add('hidden');
  clearMobileComboOpenState(combo);
  cfg.isFiltering = false;
  cfg.highlightedIdx = -1;
  if (restoreDisplay && input && select) {
    const prod = getProductById(select.value);
    input.value = prod ? formatProductDropdownLabel(prod) : '';
  }
}

function selectSearchableProduct(prefix, productId) {
  const cfg = PRODUCT_COMBOS[prefix];
  if (!cfg) return;
  const select = document.getElementById(cfg.selectId);
  const input = document.getElementById(cfg.searchInputId);
  const dd = document.getElementById(cfg.dropdownId);
  const prod = getProductById(productId);
  if (!select) return;

  select.value = prod ? prod.id : '';
  cfg.isFiltering = false;
  cfg.highlightedIdx = -1;
  if (input) input.value = prod ? formatProductDropdownLabel(prod) : '';
  dd?.classList.add('hidden');
  clearMobileComboOpenState(dd?.closest('.searchable-select'));

  if (prefix === 'bill') updateBillingProductMeta();
  else if (prefix === 'spd') updateSpDispatchAvailableDisplay();
  else if (prefix === 'fd') updateFactoryDispatchAvailableDisplay();
  if (input && typeof input.blur === 'function') {
    try { input.blur(); } catch (_) {}
  }
}

function populateComboProductSelect(prefix) {
  const cfg = PRODUCT_COMBOS[prefix];
  const select = document.getElementById(cfg?.selectId);
  const input = document.getElementById(cfg?.searchInputId);
  if (!cfg || !select) return;

  const prevSelectedId = select.value;
  const catId = document.getElementById(cfg.catSelectId)?.value || 'all';
  const catList = APP_STATE.products.filter(p => p.is_active && (catId === 'all' || p.category_id === catId));

  select.innerHTML = '<option value="">-- Select a product --</option>' + catList.map(p =>
    `<option value="${p.id}">${escapeHtml(formatProductDropdownLabel(p))}</option>`
  ).join('');

  if (prevSelectedId && catList.some(p => p.id === prevSelectedId)) {
    select.value = prevSelectedId;
  } else {
    select.value = '';
  }

  const dd = document.getElementById(cfg.dropdownId);
  if (input && !cfg.isFiltering) {
    const prod = getProductById(select.value);
    input.value = prod ? formatProductDropdownLabel(prod) : '';
  }
  if (dd && !dd.classList.contains('hidden')) {
    renderSearchableDropdownList(prefix);
  }
}

function bindSearchableProductCombo(prefix) {
  const cfg = PRODUCT_COMBOS[prefix];
  const input = document.getElementById(cfg?.searchInputId);
  const dd = document.getElementById(cfg?.dropdownId);
  const clearBtn = document.getElementById(cfg?.clearBtnId);
  const toggleBtn = document.getElementById(cfg?.toggleBtnId);
  const select = document.getElementById(cfg?.selectId);
  if (!cfg || !input || !dd || !select) return;

  let lastFocusOpenAt = 0;
  let lastTapHandledAt = 0;
  const isTouchDevice = () => (typeof window !== 'undefined' && (window.matchMedia?.('(pointer: coarse)')?.matches || 'ontouchstart' in window));

  const bindTapClick = (el, handler) => {
    if (!el) return;
    let tStartX = 0;
    let tStartY = 0;
    let tStartScrollTop = 0;
    let tStartAt = 0;
    let moved = false;
    el.addEventListener('touchstart', e => {
      const t = e.touches && e.touches[0];
      if (t) {
        tStartX = t.clientX;
        tStartY = t.clientY;
        tStartScrollTop = el.scrollTop || 0;
        tStartAt = Date.now();
        moved = false;
      }
    }, { passive: true });
    el.addEventListener('touchmove', e => {
      const t = e.touches && e.touches[0];
      if (t && (Math.abs(t.clientX - tStartX) > 10 || Math.abs(t.clientY - tStartY) > 10 || Math.abs((el.scrollTop || 0) - tStartScrollTop) > 2)) {
        moved = true;
      }
    }, { passive: true });
    el.addEventListener('touchcancel', () => {
      moved = true;
    }, { passive: true });
    el.addEventListener('touchend', e => {
      const elapsed = Date.now() - tStartAt;
      const scrolled = Math.abs((el.scrollTop || 0) - tStartScrollTop) > 2;
      if (moved || scrolled || elapsed > 380) {
        moved = false;
        return;
      }
      lastTapHandledAt = Date.now();
      handler(e, true);
    });
    el.addEventListener('click', e => {
      if (Date.now() - lastTapHandledAt < 350) return;
      handler(e, false);
    });
  };

  input.addEventListener('focus', () => {
    lastFocusOpenAt = Date.now();
    openSearchableDropdown(prefix, true);
    if (!isTouchDevice() && input.value && typeof input.select === 'function') {
      setTimeout(() => { try { input.select(); } catch (_) {} }, 0);
    }
  });

  bindTapClick(input, (e, isTouch) => {
    if (isTouch) input.focus();
    if (Date.now() - lastFocusOpenAt < 350 && !dd.classList.contains('hidden')) return;
    openSearchableDropdown(prefix, true);
  });

  input.addEventListener('input', () => {
    cfg.isFiltering = true;
    cfg.highlightedIdx = 0;
    openSearchableDropdown(prefix, false);
  });

  input.addEventListener('keydown', e => {
    const list = getFilteredProductsForCombo(prefix);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (dd.classList.contains('hidden')) openSearchableDropdown(prefix, false);
      if (list.length > 0) {
        cfg.highlightedIdx = (cfg.highlightedIdx + 1) % list.length;
        renderSearchableDropdownList(prefix);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (dd.classList.contains('hidden')) openSearchableDropdown(prefix, false);
      if (list.length > 0) {
        cfg.highlightedIdx = cfg.highlightedIdx <= 0 ? list.length - 1 : cfg.highlightedIdx - 1;
        renderSearchableDropdownList(prefix);
      }
    } else if (e.key === 'Enter') {
      if (!dd.classList.contains('hidden') && list.length > 0) {
        e.preventDefault();
        const pick = list[cfg.highlightedIdx >= 0 ? cfg.highlightedIdx : 0];
        if (pick) selectSearchableProduct(prefix, pick.id);
      }
    } else if (e.key === 'Escape') {
      closeSearchableDropdown(prefix, true);
    }
  });

  bindTapClick(dd, (e, isTouch) => {
    const closeBtn = e.target.closest('[data-dd-close]');
    if (closeBtn) {
      if (isTouch) e.preventDefault();
      e.stopPropagation();
      closeSearchableDropdown(prefix, true);
      if (input && typeof input.blur === 'function') try { input.blur(); } catch (_) {}
      return;
    }
    const opt = e.target.closest('.searchable-option');
    if (!opt) return;
    if (isTouch) e.preventDefault();
    e.stopPropagation();
    selectSearchableProduct(prefix, opt.dataset.productId);
  });

  if (clearBtn) {
    bindTapClick(clearBtn, (e, isTouch) => {
      if (isTouch) e.preventDefault();
      e.stopPropagation();
      select.value = '';
      input.value = '';
      cfg.isFiltering = true;
      openSearchableDropdown(prefix, false);
      if (prefix === 'bill') updateBillingProductMeta();
      else if (prefix === 'spd') updateSpDispatchAvailableDisplay();
      else if (prefix === 'fd') updateFactoryDispatchAvailableDisplay();
      input.focus();
    });
  }

  if (toggleBtn) {
    bindTapClick(toggleBtn, (e, isTouch) => {
      if (isTouch) e.preventDefault();
      e.stopPropagation();
      if (dd.classList.contains('hidden')) {
        openSearchableDropdown(prefix, true);
      } else {
        closeSearchableDropdown(prefix, true);
      }
    });
  }
}

function populateBillingProducts(preserveInputs = false) {
  const prevId = document.getElementById('bill-product-select')?.value || '';
  populateComboProductSelect('bill');
  const nextId = document.getElementById('bill-product-select')?.value || '';
  updateBillingProductMeta(preserveInputs && prevId !== '' && prevId === nextId);
}

function updateBillingCustomerInfo() {
  const custId = document.getElementById('bill-customer-select')?.value || '';
  const cust = APP_STATE.customers.find(c => c.id === custId);
  const box = document.getElementById('bill-customer-info');
  const firstInput = document.getElementById('bill-first-disc-input');
  const addInput = document.getElementById('bill-add-disc-input');

  if (firstInput && firstInput.dataset.userEdited !== '1') {
    firstInput.value = Number(APP_STATE.company.default_first_discount_pct ?? 25);
  }

  if (custId !== APP_STATE.lastBillingCustId) {
    APP_STATE.lastBillingCustId = custId;
    if (addInput) {
      addInput.value = cust ? Number(cust.additional_discount_pct || 0) : 0;
    }
  }

  if (!cust) {
    box.classList.add('hidden');
  } else {
    box.classList.remove('hidden');
    const sp = cust.assigned_salesperson_id ? getSalespersonById(cust.assigned_salesperson_id) : null;
    const spEl = document.getElementById('bill-cust-sp');
    if (spEl) {
      spEl.textContent = sp ? `${sp.name} (${sp.salesperson_code})` : 'Unassigned';
    }
    document.getElementById('bill-cust-name').textContent = cust.name;
    document.getElementById('bill-cust-code').textContent = cust.customer_code;
    document.getElementById('bill-cust-tel').textContent = cust.telephone || '-';
    const activeAddPct = addInput ? (parseFloat(addInput.value) || 0) : Number(cust.additional_discount_pct || 0);
    document.getElementById('bill-cust-disc').textContent = `${activeAddPct}% (Default: ${cust.additional_discount_pct}%)`;
  }
  updateBillingProductMeta(true);
  renderBillingCart();
}

function updateBillingProductMeta(preserveValues = false) {
  const pid = document.getElementById('bill-product-select')?.value;
  const custId = document.getElementById('bill-customer-select')?.value || '';
  const prod = getProductById(pid);
  const priceEl = document.getElementById('bill-unit-price');
  const stockEl = document.getElementById('bill-avail-stock');
  if (!prod) {
    priceEl.textContent = 'Rs. 0.00';
    stockEl.textContent = '0';
    updatePackingUiForProduct('bill', 'bill-product-select', false);
    return;
  }
  priceEl.textContent = (prod.needs_price_entry || prod.retail_price === null) ? 'Missing (-)' : formatCurrency(prod.retail_price);
  const availInfo = getBillingAvailableSummary(custId, prod.id);
  if (availInfo.spObj && availInfo.spHeldQty > 0) {
    stockEl.textContent = `${formatNumber(availInfo.warehouseQty)} WH + ${formatNumber(availInfo.spHeldQty)} ${availInfo.spObj.salesperson_code} Held`;
  } else {
    stockEl.textContent = formatNumber(availInfo.warehouseQty);
  }
  updatePackingUiForProduct('bill', 'bill-product-select', preserveValues);
}

function resetCartLineEditState(prefix) {
  APP_STATE.editingCartLine[prefix] = null;
  const addBtn = document.getElementById(`${prefix}-add-item-btn`);
  if (addBtn) {
    addBtn.textContent = prefix === 'bill' ? '+ Add Product to Invoice' : '+ Add Product to Issue Note';
  }
}

function loadCartLineForEdit(prefix, index) {
  const cart = prefix === 'bill' ? APP_STATE.billingCart : APP_STATE.spDispatchCart;
  const item = cart[index];
  if (!item) return;

  resetCartLineEditState(prefix);
  const catSel = document.getElementById(`${prefix}-category-select`);
  const prod = getProductById(item.product_id);
  if (catSel && prod) {
    catSel.value = 'all';
    populateComboProductSelect(prefix);
  }
  selectSearchableProduct(prefix, item.product_id);

  APP_STATE.editingCartLine[prefix] = index;
  const qtyEl = document.getElementById(`${prefix}-qty-input`);
  if (qtyEl) qtyEl.value = String(item.quantity);
  syncBoxLooseControls(prefix, `${prefix}-product-select`, 'total');

  const addBtn = document.getElementById(`${prefix}-add-item-btn`);
  if (addBtn) addBtn.textContent = 'Save Edited Line Item';
  document.getElementById(`${prefix}-boxes-input`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function addBillingItem() {
  const custId = document.getElementById('bill-customer-select')?.value || '';
  const pid = document.getElementById('bill-product-select').value;
  const prod = getProductById(pid);

  if (!prod) {
    showToast('Please select a product.', 'error');
    return;
  }
  if (prod.needs_price_entry || prod.retail_price === null) {
    showToast(`"${prod.name}" has a missing retail price (-). Enter its price in Products first.`, 'error');
    return;
  }

  const u = Number(prod.units_per_box) > 0 ? Number(prod.units_per_box) : 0;
  const boxesEntered = Math.max(0, parseInt(document.getElementById('bill-boxes-input')?.value, 10) || 0);
  const looseEntered = Math.max(0, parseInt(document.getElementById('bill-loose-input')?.value, 10) || 0);
  const totalEntered = Math.max(0, parseInt(document.getElementById('bill-qty-input')?.value, 10) || 0);

  if (boxesEntered > 0 && u <= 0) {
    showToast(`Please set Units per Box for "${prod.name}" before entering Full Boxes.`, 'error');
    return;
  }

  const qty = totalEntered > 0 ? totalEntered : (u > 0 ? boxesEntered * u + looseEntered : looseEntered);
  if (!qty || qty <= 0) {
    showToast('Enter Full Boxes, Loose Pieces, or Total Pieces greater than 0.', 'error');
    return;
  }

  const editIdx = APP_STATE.editingCartLine.bill;
  const isReplacingLine = editIdx !== null && APP_STATE.billingCart[editIdx];
  const existingIdx = APP_STATE.billingCart.findIndex((i, idx) => i.product_id === pid && idx !== editIdx);
  const nextQty = (isReplacingLine && APP_STATE.billingCart[editIdx].product_id === pid)
    ? qty
    : ((existingIdx >= 0 ? APP_STATE.billingCart[existingIdx].quantity : 0) + qty);

  const availInfo = getBillingAvailableSummary(custId, prod.id);
  if (nextQty > availInfo.totalAvailable) {
    showToast(
      `Insufficient stock for "${prod.name}". Available: ${availInfo.totalAvailable} pcs` +
      (availInfo.spHeldQty > 0 ? ` (${availInfo.spHeldQty} SP Held + ${availInfo.warehouseQty} Warehouse).` : '.'),
      'error'
    );
    return;
  }

  const pack = computePackingBreakdown(nextQty, prod.units_per_box);
  const nextObj = {
    product_id: prod.id,
    product_code: prod.product_code,
    name: prod.name,
    retail_price: Number(prod.retail_price),
    units_per_box: pack.unitsPerBox,
    full_boxes: pack.fullBoxes,
    loose_pieces: pack.loosePieces,
    quantity: pack.totalPieces
  };

  if (isReplacingLine) {
    if (existingIdx >= 0) {
      APP_STATE.billingCart[existingIdx] = nextObj;
      APP_STATE.billingCart.splice(editIdx, 1);
    } else {
      APP_STATE.billingCart[editIdx] = nextObj;
    }
    resetCartLineEditState('bill');
  } else if (existingIdx >= 0) {
    APP_STATE.billingCart[existingIdx] = nextObj;
  } else {
    APP_STATE.billingCart.push(nextObj);
  }

  updatePackingUiForProduct('bill', 'bill-product-select');
  renderBillingCart();
}

function updateBillingItemQty(index, newVal) {
  const item = APP_STATE.billingCart[index];
  if (!item) return;
  const prod = getProductById(item.product_id);
  let qty = parseInt(newVal, 10);
  if (!qty || qty <= 0) {
    APP_STATE.billingCart.splice(index, 1);
  } else {
    const custId = document.getElementById('bill-customer-select')?.value || '';
    const availInfo = getBillingAvailableSummary(custId, item.product_id);
    if (prod && qty > availInfo.totalAvailable) {
      showToast(`Max available stock for ${prod.name} is ${availInfo.totalAvailable} pcs.`, 'warning');
      qty = availInfo.totalAvailable;
    }
    const u = prod ? prod.units_per_box : item.units_per_box;
    const pack = computePackingBreakdown(qty, u);
    item.quantity = pack.totalPieces;
    item.units_per_box = pack.unitsPerBox;
    item.full_boxes = pack.fullBoxes;
    item.loose_pieces = pack.loosePieces;
  }
  renderBillingCart();
}

function removeBillingItem(index) {
  resetCartLineEditState('bill');
  APP_STATE.billingCart.splice(index, 1);
  renderBillingCart();
}

function updateBillingEditModeUi() {
  const isEditing = Boolean(APP_STATE.editingInvoiceId);
  document.getElementById('bill-edit-banner')?.classList.toggle('hidden', !isEditing);
  const invNoEl = document.getElementById('bill-edit-inv-no');
  if (invNoEl) invNoEl.textContent = APP_STATE.editingInvoiceNo || '';
  const titleEl = document.getElementById('bill-form-title');
  if (titleEl) titleEl.textContent = isEditing ? `Edit Customer Invoice (${APP_STATE.editingInvoiceNo})` : 'Create Customer Invoice';
  const confirmBtn = document.getElementById('bill-confirm-btn');
  if (confirmBtn && !confirmBtn.disabled) {
    confirmBtn.textContent = isEditing ? `Save Edited Invoice (${APP_STATE.editingInvoiceNo})` : 'Confirm Invoice & Generate PDF';
  }
  const clearBtn = document.getElementById('bill-clear-btn');
  if (clearBtn) clearBtn.textContent = isEditing ? 'Cancel Invoice Edit & Clear Cart' : 'Clear Invoice Cart';
}

function clearBillingCart() {
  APP_STATE.billingCart = [];
  APP_STATE.editingInvoiceId = null;
  APP_STATE.editingInvoiceNo = '';
  APP_STATE.editingInvoiceOriginalItems = [];
  APP_STATE.editingInvoiceOriginalCustSpId = null;
  resetCartLineEditState('bill');
  const notesEl = document.getElementById('bill-notes');
  if (notesEl) notesEl.value = '';
  const custId = document.getElementById('bill-customer-select')?.value || '';
  const cust = APP_STATE.customers.find(c => c.id === custId);
  const firstInput = document.getElementById('bill-first-disc-input');
  const addInput = document.getElementById('bill-add-disc-input');
  if (firstInput) {
    delete firstInput.dataset.userEdited;
    firstInput.value = Number(APP_STATE.company.default_first_discount_pct ?? 25);
  }
  if (addInput) {
    addInput.value = cust ? Number(cust.additional_discount_pct || 0) : 0;
  }
  updateBillingEditModeUi();
  updateBillingProductMeta(true);
  applyUiPermissions();
  renderBillingCart();
}

function getBillingDiscountInputs() {
  const firstEl = document.getElementById('bill-first-disc-input');
  const addEl = document.getElementById('bill-add-disc-input');
  const rawFirst = firstEl ? parseFloat(firstEl.value) : Number(APP_STATE.company.default_first_discount_pct ?? 25);
  const rawAdd = addEl ? parseFloat(addEl.value) : 0;
  const firstPct = Number.isFinite(rawFirst) ? Math.min(100, Math.max(0, round2(rawFirst))) : 0;
  const addPct = Number.isFinite(rawAdd) ? Math.min(100, Math.max(0, round2(rawAdd))) : 0;
  return { firstPct, addPct };
}

function renderBillingCart() {
  const tbody = document.getElementById('bill-cart-tbody');
  const custId = document.getElementById('bill-customer-select')?.value;
  const cust = APP_STATE.customers.find(c => c.id === custId);
  const { firstPct, addPct } = getBillingDiscountInputs();

  const custDiscEl = document.getElementById('bill-cust-disc');
  if (cust && custDiscEl) {
    custDiscEl.textContent = `${addPct}% (Default: ${cust.additional_discount_pct}%)`;
  }

  if (APP_STATE.billingCart.length === 0) {
    tbody.innerHTML = '<tr><td colspan="7" class="text-center text-muted">No items added to invoice yet.</td></tr>';
  } else {
    tbody.innerHTML = APP_STATE.billingCart.map((item, idx) => {
      const lineTotal = round2(item.retail_price * item.quantity);
      const pack = computePackingBreakdown(item.quantity, item.units_per_box);
      return `
        <tr>
          <td><span class="text-muted">${idx + 1}.</span> <strong>${escapeHtml(item.name)}</strong><br><small class="text-muted">${escapeHtml(item.product_code)}</small></td>
          <td class="num">${formatCurrency(item.retail_price)}</td>
          <td class="num">${pack.unitsPerBox ? `${formatNumber(pack.unitsPerBox)}` : '-'}</td>
          <td class="num"><small>${escapeHtml(formatPackingShort(pack.fullBoxes, pack.loosePieces, pack.unitsPerBox))}</small></td>
          <td class="num"><input type="number" min="1" value="${item.quantity}" style="width:76px;text-align:right;padding:4px 6px;" onchange="updateBillingItemQty(${idx}, this.value)" /></td>
          <td class="num"><strong>${formatCurrency(lineTotal)}</strong></td>
          <td class="table-actions">
            <button type="button" class="btn btn-sm btn-outline" title="Edit Qty / Boxes" onclick="loadCartLineForEdit('bill', ${idx})">Edit</button>
            <button type="button" class="btn btn-sm btn-ghost" title="Move Up" ${idx === 0 ? 'disabled' : ''} onclick="moveCartLineItem('bill', ${idx}, -1)">&uarr;</button>
            <button type="button" class="btn btn-sm btn-ghost" title="Move Down" ${idx === APP_STATE.billingCart.length - 1 ? 'disabled' : ''} onclick="moveCartLineItem('bill', ${idx}, 1)">&darr;</button>
            <button type="button" class="btn btn-sm btn-ghost text-danger" onclick="removeBillingItem(${idx})">&times;</button>
          </td>
        </tr>
      `;
    }).join('');
  }

  const totalUnits = APP_STATE.billingCart.reduce((s, i) => s + Number(i.quantity), 0);
  const totalBoxes = APP_STATE.billingCart.reduce((s, i) => s + Number(computePackingBreakdown(i.quantity, i.units_per_box).fullBoxes), 0);
  const calc = calculateSequentialDiscounts(APP_STATE.billingCart, firstPct, addPct);

  document.getElementById('bill-sum-units').textContent = `${APP_STATE.billingCart.length} lines / ${formatNumber(totalUnits)} pcs`;
  const sumBoxesEl = document.getElementById('bill-sum-boxes');
  if (sumBoxesEl) sumBoxesEl.textContent = `${formatNumber(totalBoxes)} Box${totalBoxes === 1 ? '' : 'es'}`;
  document.getElementById('bill-sum-original').textContent = formatCurrency(calc.originalTotal);
  document.getElementById('bill-sum-first-disc').textContent = '- ' + formatCurrency(calc.firstDiscountAmount);
  document.getElementById('bill-sum-after-first').textContent = formatCurrency(calc.amountAfterFirst);
  document.getElementById('bill-sum-add-disc').textContent = '- ' + formatCurrency(calc.additionalDiscountAmount);
  document.getElementById('bill-sum-final').textContent = formatCurrency(calc.finalPayable);
}

async function confirmCustomerInvoice() {
  const custId = document.getElementById('bill-customer-select').value;
  if (!custId) {
    showToast('Please select a customer before confirming the invoice.', 'error');
    return;
  }
  if (APP_STATE.billingCart.length === 0) {
    showToast('Add at least one product to the invoice.', 'error');
    return;
  }

  const rawFirst = parseFloat(document.getElementById('bill-first-disc-input').value);
  const rawAdd = parseFloat(document.getElementById('bill-add-disc-input').value);
  const firstPct = Number.isNaN(rawFirst) ? 0 : round2(rawFirst);
  const addPct = Number.isNaN(rawAdd) ? 0 : round2(rawAdd);
  if (firstPct < 0 || firstPct > 100 || addPct < 0 || addPct > 100) {
    showToast('Discount percentages must be between 0% and 100%.', 'error');
    return;
  }

  const btn = document.getElementById('bill-confirm-btn');
  const isEditing = Boolean(APP_STATE.editingInvoiceId);
  const editInvoiceId = APP_STATE.editingInvoiceId;
  setButtonBusy(btn, true, isEditing ? 'Saving Changes...' : 'Finalizing Invoice...');
  try {
    const payload = APP_STATE.billingCart.map((i, idx) => {
      const pack = computePackingBreakdown(i.quantity, i.units_per_box);
      return {
        product_id: i.product_id,
        full_boxes: pack.fullBoxes,
        loose_pieces: pack.loosePieces,
        quantity: pack.totalPieces,
        line_no: idx + 1
      };
    });
    const notes = document.getElementById('bill-notes').value.trim();

    const rpcName = isEditing ? 'rpc_update_customer_invoice' : 'rpc_create_customer_invoice';
    const rpcParams = isEditing
      ? {
          p_invoice_id: editInvoiceId,
          p_customer_id: custId,
          p_items: payload,
          p_notes: notes,
          p_first_discount_pct: firstPct,
          p_additional_discount_pct: addPct
        }
      : {
          p_customer_id: custId,
          p_items: payload,
          p_notes: notes,
          p_idempotency_key: generateIdempotencyKey(),
          p_first_discount_pct: firstPct,
          p_additional_discount_pct: addPct
        };

    const { data, error } = await APP_STATE.supabase.rpc(rpcName, rpcParams);
    if (error) throw error;
    saveDocItemOrder(data.invoice_id, payload.map(i => i.product_id));
    if (data.linked_dispatch_id) {
      saveDocItemOrder(data.linked_dispatch_id, payload.map(i => i.product_id));
    }

    clearBillingCart();
    await loadAllData();
    const spLabel = data.salesperson_name ? `${data.salesperson_name}${data.salesperson_code ? ` (${data.salesperson_code})` : ''}` : '';
    const spNote = spLabel ? ` • Salesperson: ${spLabel}` : '';
    const stockSplit = (Number(data.total_from_salesperson_stock || 0) > 0 && Number(data.total_from_warehouse_stock || 0) === 0)
      ? ` (from Salesperson Held Stock)`
      : (data.linked_dispatch_no ? ` • Auto-dispatched (${data.linked_dispatch_no})` : '');
    showToast(`Invoice ${data.invoice_no} ${isEditing ? 'updated' : 'finalized'}! Final Payable: ${formatCurrency(data.final_payable_amount)}${spNote}${stockSplit}`, 'success');
    const prefMode = APP_STATE.printPrefs.bill || 'a4';
    await viewInvoiceModal(data.invoice_id, prefMode);
    if (!isEditing && prefMode === 'thermal_a4') {
      await printThermalA4Invoice(data.invoice_id);
    } else if (!isEditing && prefMode === 'thermal') {
      await printThermalInvoice(data.invoice_id);
    }
  } catch (err) {
    showToast(err.message || (isEditing ? 'Invoice update failed.' : 'Invoice creation failed.'), 'error');
  } finally {
    setButtonBusy(btn, false);
    updateBillingEditModeUi();
  }
}

function openPickInvoiceToEditModal() {
  if (!isOwnerUser() && !hasPerm('billing', 'edit') && !hasPerm('invoices', 'edit')) {
    showToast('Permission denied: Billing / Invoice Edit permission required.', 'error');
    return;
  }
  const finalized = APP_STATE.invoices.filter(i => i.status === 'FINALIZED');
  const rowsHtml = finalized.slice(0, 60).map(inv => `
    <tr>
      <td><code>${escapeHtml(inv.invoice_no)}</code></td>
      <td><small>${escapeHtml(formatDateTime(inv.invoice_date))}</small></td>
      <td><strong>${escapeHtml(inv.customer_name_snapshot)}</strong></td>
      <td class="num"><strong>${formatCurrency(inv.final_payable_amount)}</strong></td>
      <td><button type="button" class="btn btn-sm btn-primary" onclick="editCustomerInvoice('${inv.id}')">Edit</button></td>
    </tr>
  `).join('') || '<tr><td colspan="5" class="text-center text-muted">No finalized invoices available to edit.</td></tr>';

  openModal('Select Customer Invoice to Edit', `
    <div class="form-group">
      <input type="search" id="pick-inv-edit-search" placeholder="Search invoice no or customer name..." />
    </div>
    <div class="table-responsive" style="max-height:55vh;">
      <table class="data-table">
        <thead><tr><th>Invoice No</th><th>Date/Time</th><th>Customer</th><th class="num">Payable</th><th></th></tr></thead>
        <tbody id="pick-inv-edit-tbody">${rowsHtml}</tbody>
      </table>
    </div>
  `, true);

  document.getElementById('pick-inv-edit-search')?.addEventListener('input', e => {
    const q = e.target.value.trim().toLowerCase();
    const filtered = finalized.filter(inv =>
      !q || inv.invoice_no.toLowerCase().includes(q) || inv.customer_name_snapshot.toLowerCase().includes(q)
    ).slice(0, 60);
    const tb = document.getElementById('pick-inv-edit-tbody');
    if (tb) {
      tb.innerHTML = filtered.map(inv => `
        <tr>
          <td><code>${escapeHtml(inv.invoice_no)}</code></td>
          <td><small>${escapeHtml(formatDateTime(inv.invoice_date))}</small></td>
          <td><strong>${escapeHtml(inv.customer_name_snapshot)}</strong></td>
          <td class="num"><strong>${formatCurrency(inv.final_payable_amount)}</strong></td>
          <td><button type="button" class="btn btn-sm btn-primary" onclick="editCustomerInvoice('${inv.id}')">Edit</button></td>
        </tr>
      `).join('') || '<tr><td colspan="5" class="text-center text-muted">No matching finalized invoices.</td></tr>';
    }
  });
}

async function editCustomerInvoice(invoiceId) {
  if (!isOwnerUser() && !hasPerm('billing', 'edit') && !hasPerm('invoices', 'edit')) {
    showToast('Permission denied: Billing / Invoice Edit permission required.', 'error');
    return;
  }
  const hasActiveReturn = APP_STATE.returns.some(r => r.customer_invoice_id === invoiceId && r.status !== 'CANCELLED');
  if (hasActiveReturn) {
    showToast('Cannot edit this invoice because an active customer return is linked to it.', 'warning');
    return;
  }

  try {
    const { inv, items } = await fetchInvoiceWithItems(invoiceId);
    if (inv.status !== 'FINALIZED') {
      showToast(`Only FINALIZED invoices can be edited (status is ${inv.status}).`, 'warning');
      return;
    }

    closeModal();
    resetCartLineEditState('bill');
    APP_STATE.editingInvoiceId = inv.id;
    APP_STATE.editingInvoiceNo = inv.invoice_no;
    APP_STATE.editingInvoiceOriginalItems = items;
    APP_STATE.editingInvoiceOriginalCustSpId = inv.salesperson_id || null;

    APP_STATE.billingCart = items.map(it => {
      const prod = getProductById(it.product_id);
      const u = Number(it.units_per_box_snapshot || (prod ? prod.units_per_box : 0)) || 0;
      const qty = Number(it.quantity || 0);
      const pack = computePackingBreakdown(qty, u);
      return {
        product_id: it.product_id,
        product_code: it.product_code_snapshot || prod?.product_code || '',
        name: it.product_name_snapshot || prod?.name || 'Product',
        retail_price: Number(it.retail_price),
        units_per_box: pack.unitsPerBox,
        full_boxes: pack.fullBoxes,
        loose_pieces: pack.loosePieces,
        quantity: pack.totalPieces
      };
    });

    const custSel = document.getElementById('bill-customer-select');
    if (custSel && inv.customer_id) {
      custSel.value = inv.customer_id;
      APP_STATE.lastBillingCustId = inv.customer_id;
    }
    const firstInput = document.getElementById('bill-first-disc-input');
    const addInput = document.getElementById('bill-add-disc-input');
    if (firstInput) {
      firstInput.dataset.userEdited = '1';
      firstInput.value = Number(inv.first_discount_pct ?? 25);
    }
    if (addInput) {
      addInput.value = Number(inv.additional_discount_pct ?? 0);
    }
    const notesEl = document.getElementById('bill-notes');
    if (notesEl) notesEl.value = inv.notes || '';

    updateBillingEditModeUi();
    updateBillingCustomerInfo();
    applyUiPermissions();
    navigateTo('billing');
    renderBillingCart();
    showToast(`Loaded Invoice ${inv.invoice_no} into Customer Billing for editing.`, 'info');
  } catch (err) {
    showToast(err.message || 'Unable to load invoice for editing.', 'error');
  }
}

// ----------------------------------------------------------------------------
// 14. INVOICE HISTORY, PREVIEW, A4 PDF, CANCELLATION & DELETE
// ----------------------------------------------------------------------------
function renderInvoiceHistory() {
  const search = (document.getElementById('inv-search')?.value || '').trim().toLowerCase();
  const status = document.getElementById('inv-status-filter')?.value || 'ALL';
  const from = document.getElementById('inv-date-from')?.value;
  const to = document.getElementById('inv-date-to')?.value;

  const list = APP_STATE.invoices.filter(inv => {
    const matchText = !search ||
      inv.invoice_no.toLowerCase().includes(search) ||
      inv.customer_name_snapshot.toLowerCase().includes(search) ||
      inv.customer_code_snapshot.toLowerCase().includes(search);
    const matchStatus = status === 'ALL' || inv.status === status;
    const dStr = getColomboDateString(inv.invoice_date);
    const matchFrom = !from || dStr >= from;
    const matchTo = !to || dStr <= to;
    return matchText && matchStatus && matchFrom && matchTo;
  });

  const canCancel = APP_STATE.profile && (APP_STATE.profile.role === 'admin' || APP_STATE.profile.can_cancel_invoices);
  const canEditInv = isOwnerUser() || hasPerm('billing', 'edit') || hasPerm('invoices', 'edit');
  const tbody = document.getElementById('invoices-table-tbody');

  if (list.length === 0) {
    tbody.innerHTML = '<tr><td colspan="8" class="text-center text-muted">No invoices match your search criteria.</td></tr>';
    return;
  }

  tbody.innerHTML = list.map(inv => {
    const linkedDisp = APP_STATE.salespersonDispatches.find(d => d.source_invoice_id === inv.id);
    const spLabel = inv.salesperson_name_snapshot
      ? `${inv.salesperson_name_snapshot}${inv.salesperson_code_snapshot ? ` (${inv.salesperson_code_snapshot})` : ''}`
      : (linkedDisp ? `${linkedDisp.salesperson_name_snapshot}${linkedDisp.salesperson_code_snapshot ? ` (${linkedDisp.salesperson_code_snapshot})` : ''}` : '');
    return `
    <tr>
      <td>
        <code>${escapeHtml(inv.invoice_no)}</code>
        ${spLabel ? `<div class="mt-half"><span class="badge badge-navy">${escapeHtml(spLabel)}</span>${linkedDisp ? ` <span class="badge badge-info">${escapeHtml(linkedDisp.dispatch_no)}</span>` : ''}</div>` : ''}
      </td>
      <td><small>${escapeHtml(formatDateTime(inv.invoice_date))}</small></td>
      <td><strong>${escapeHtml(inv.customer_name_snapshot)}</strong><br><small class="text-muted">${escapeHtml(inv.customer_code_snapshot)}</small></td>
      <td class="num">${formatCurrency(inv.original_retail_total)}</td>
      <td class="num">${Number(inv.additional_discount_pct)}%</td>
      <td class="num"><strong>${formatCurrency(inv.final_payable_amount)}</strong></td>
      <td><span class="badge ${inv.status === 'FINALIZED' ? 'badge-success' : 'badge-danger'}">${inv.status}</span></td>
      <td class="table-actions">
        <button type="button" class="btn btn-sm btn-outline" onclick="viewInvoiceModal('${inv.id}')">View</button>
        ${(canEditInv && inv.status === 'FINALIZED') ? `<button type="button" class="btn btn-sm btn-outline" onclick="editCustomerInvoice('${inv.id}')">Edit</button>` : ''}
        <button type="button" class="btn btn-sm btn-outline" onclick="APP_STATE.printPrefs.bill === 'thermal' ? printThermalInvoice('${inv.id}') : printThermalA4Invoice('${inv.id}')">Thermal</button>
        <button type="button" class="btn btn-sm btn-primary" onclick="downloadInvoicePdf('${inv.id}')">A4 PDF</button>
        ${(canCancel && inv.status === 'FINALIZED') ? `<button type="button" class="btn btn-sm btn-danger" onclick="openCancelInvoiceModal('${inv.id}')">Cancel</button>` : ''}
        ${canCancel ? `<button type="button" class="btn btn-sm btn-outline-danger" onclick="deleteCustomerInvoice('${inv.id}')">Delete</button>` : ''}
      </td>
    </tr>`;
  }).join('');
}

async function fetchInvoiceWithItems(invoiceId) {
  const { data: inv, error: invErr } = await APP_STATE.supabase
    .from('customer_invoices')
    .select('*')
    .eq('id', invoiceId)
    .single();
  if (invErr) throw invErr;

  const { data: items, error: itemErr } = await APP_STATE.supabase
    .from('invoice_items')
    .select('*')
    .eq('invoice_id', invoiceId);
  if (itemErr) throw itemErr;

  return { inv, items: sortFetchedLineItems(invoiceId, items || []) };
}

function patchPdfDocSymbols(doc) {
  if (!doc || doc._atasoSymbolsPatched) return doc;
  doc._atasoSymbolsPatched = true;

  // Characters in Windows-1252 / WinAnsiEncoding beyond U+00FF supported natively by Helvetica/Courier
  const WINANSI_EXTRA = new Set([
    338, 339, 352, 353, 376, 381, 382, 402, 710, 732,
    8211, 8212, 8216, 8217, 8218, 8220, 8221, 8222, 8224,
    8225, 8226, 8230, 8240, 8249, 8250, 8364, 8482
  ]);
  const SQUARE_CH = '\u25A1'; // □
  const TRIPLE_CH = '\u2261'; // ≡
  const SYMBOL_PLACEHOLDER = '   '; // 3 ASCII spaces (~0.834em in Helvetica) prevent UTF-16BE garbling

  const isWinAnsiCode = (code) =>
    (code >= 32 && code <= 126) || (code >= 160 && code <= 255) || WINANSI_EXTRA.has(code);

  const normalizeNonWinAnsiChar = (ch) => {
    const code = ch.charCodeAt(0);
    if (isWinAnsiCode(code)) return ch;
    if (code === 8722 || code === 8208 || code === 8209) return '-';
    return '?';
  };

  const toPdfRenderString = (str) => {
    let out = '';
    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      out += (ch === SQUARE_CH || ch === TRIPLE_CH) ? SYMBOL_PLACEHOLDER : normalizeNonWinAnsiChar(ch);
    }
    return out;
  };

  const needsSymbolProcessing = (str) => {
    if (typeof str !== 'string') return false;
    for (let i = 0; i < str.length; i++) {
      if (!isWinAnsiCode(str.charCodeAt(i))) return true;
    }
    return false;
  };

  const origGetStringUnitWidth = doc.getStringUnitWidth.bind(doc);
  const origText = doc.text.bind(doc);

  doc.getStringUnitWidth = function (text, options) {
    if (typeof text === 'string' && needsSymbolProcessing(text)) {
      return origGetStringUnitWidth(toPdfRenderString(text), options);
    }
    return origGetStringUnitWidth(text, options);
  };

  doc.text = function (text, x, y, options, transform) {
    if (doc._atasoInSymbolText) return origText(text, x, y, options, transform);
    const opts = options && typeof options === 'object' ? { ...options } : options;
    let lines;
    if (Array.isArray(text)) {
      lines = text.map((t) => String(t ?? ''));
    } else {
      const rawStr = String(text ?? '');
      if (opts && opts.maxWidth) {
        lines = doc.splitTextToSize(rawStr, opts.maxWidth, opts);
        delete opts.maxWidth;
      } else {
        lines = rawStr.split(/\r?\n/);
      }
    }

    if (!lines.some(needsSymbolProcessing)) {
      return origText(text, x, y, options, transform);
    }

    const cleanLines = lines.map(toPdfRenderString);
    const hasCustomSymbols = lines.some((l) => l.includes(SQUARE_CH) || l.includes(TRIPLE_CH));

    doc._atasoInSymbolText = true;
    let ret;
    try {
      ret = origText(Array.isArray(text) || lines.length > 1 ? cleanLines : cleanLines[0], x, y, opts, transform);
    } finally {
      doc._atasoInSymbolText = false;
    }

    if (!hasCustomSymbols) return ret;

    const k = doc.internal.scaleFactor || 1;
    const em = doc.getFontSize() / k;
    const lineStep = (typeof doc.getLineHeight === 'function' ? doc.getLineHeight() : doc.getFontSize() * 1.15) / k;
    const align = (opts && opts.align) || 'left';
    const baseline = (opts && opts.baseline) || 'alphabetic';
    let baselineAdjust = 0;
    if (baseline === 'top' || baseline === 'hanging') baselineAdjust = em * 0.85;
    else if (baseline === 'middle') baselineAdjust = em * 0.36;
    else if (baseline === 'bottom' || baseline === 'ideographic') baselineAdjust = -em * 0.15;

    const prevDrawColor = typeof doc.getDrawColor === 'function' ? doc.getDrawColor() : '#000000';
    const prevLineWidth = typeof doc.getLineWidth === 'function' ? doc.getLineWidth() : 0.2;
    const textColor = typeof doc.getTextColor === 'function' ? doc.getTextColor() : '#000000';

    try {
      doc.setDrawColor(textColor);
      const slotW = origGetStringUnitWidth(SYMBOL_PLACEHOLDER, opts) * em;
      const glyphSize = em * 0.52;

      for (let li = 0; li < lines.length; li++) {
        const rawLine = lines[li];
        if (!rawLine.includes(SQUARE_CH) && !rawLine.includes(TRIPLE_CH)) continue;

        const cleanLine = cleanLines[li];
        const totalW = origGetStringUnitWidth(cleanLine, opts) * em;
        let startX = x;
        if (align === 'right') startX = x - totalW;
        else if (align === 'center') startX = x - totalW / 2;

        const baselineY = y + li * lineStep + baselineAdjust;
        const gy = baselineY - em * 0.34 - glyphSize / 2;

        let prefixClean = '';
        for (let ci = 0; ci < rawLine.length; ci++) {
          const ch = rawLine[ci];
          if (ch === SQUARE_CH || ch === TRIPLE_CH) {
            const prefixW = origGetStringUnitWidth(prefixClean, opts) * em;
            const cx = startX + prefixW + slotW / 2;
            const gx = cx - glyphSize / 2;
            if (ch === SQUARE_CH) {
              doc.setLineWidth(Math.max(0.16, em * 0.075));
              doc.rect(gx, gy, glyphSize, glyphSize, 'S');
            } else {
              doc.setLineWidth(Math.max(0.17, em * 0.085));
              doc.line(gx, gy + glyphSize * 0.16, gx + glyphSize, gy + glyphSize * 0.16);
              doc.line(gx, gy + glyphSize * 0.50, gx + glyphSize, gy + glyphSize * 0.50);
              doc.line(gx, gy + glyphSize * 0.84, gx + glyphSize, gy + glyphSize * 0.84);
            }
            prefixClean += SYMBOL_PLACEHOLDER;
          } else {
            prefixClean += normalizeNonWinAnsiChar(ch);
          }
        }
      }
    } finally {
      doc.setDrawColor(prevDrawColor);
      doc.setLineWidth(prevLineWidth);
    }

    return ret;
  };
  return doc;
}

function createAtasoJsPdf(options = { orientation: 'portrait', unit: 'mm', format: 'a4' }) {
  const { jsPDF } = window.jspdf;
  return patchPdfDocSymbols(new jsPDF(options));
}

function createA4ItemFontHook(boostedCols, fontSize = 8.8) {
  const colSet = new Set(boostedCols);
  return data => {
    if ((data.section === 'body' || data.section === 'foot') && colSet.has(data.column.index)) {
      data.cell.styles.fontSize = fontSize;
    }
  };
}

function createExecutivePdfHeader(doc, { docTitle, docNo, dateStr, badgeText = '', badgeDanger = false }) {
  const co = APP_STATE.company;
  const pageW = doc.internal.pageSize.getWidth();
  const navy = [19, 41, 75];
  const marginX = 10;

  let textStartX = marginX;
  const logoData = getActiveLogoDataUrl();
  if (logoData) {
    try {
      doc.addImage(logoData, 'PNG', marginX, 7, 30, 11);
      textStartX = marginX + 33;
    } catch (_) {}
  }

  doc.setTextColor(...navy);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(co.company_name, textStartX, 11);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(71, 85, 105);
  doc.text(co.address, textStartX, 15);
  doc.text(`Tel: ${co.phone_numbers}`, textStartX, 18.6);

  doc.setTextColor(...navy);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.text(docTitle, pageW - marginX, 11, { align: 'right' });
  doc.setFontSize(9.5);
  doc.text(String(docNo || ''), pageW - marginX, 15.2, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(71, 85, 105);
  doc.text(String(dateStr || ''), pageW - marginX, 18.8, { align: 'right' });

  if (badgeText) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(...(badgeDanger ? [185, 28, 28] : navy));
    doc.text(badgeText, pageW - marginX, 22.4, { align: 'right' });
  }

  doc.setDrawColor(...navy);
  doc.setLineWidth(0.4);
  doc.line(marginX, 23.5, pageW - marginX, 23.5);
  return { marginX, pageW, navy, nextY: 26 };
}

function drawPdfSignaturesAndFooters(doc, { leftLabel, rightLabel, startAfterY }) {
  const co = APP_STATE.company;
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  let y = startAfterY + 14;
  if (y > pageH - 22) {
    doc.addPage();
    y = 24;
  }
  doc.setDrawColor(100, 116, 139);
  doc.setLineWidth(0.3);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(51, 65, 85);
  doc.line(16, y, 78, y);
  doc.text(leftLabel, 47, y + 4.2, { align: 'center' });
  doc.line(pageW - 78, y, pageW - 16, y);
  doc.text(`${rightLabel} (${co.company_name})`, pageW - 47, y + 4.2, { align: 'center' });

  const totalPages = doc.internal.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.25);
    doc.line(10, pageH - 11, pageW - 10, pageH - 11);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(100, 116, 139);
    doc.text(`${co.company_name} — ${co.address} | Tel: ${co.phone_numbers}`, 10, pageH - 7);
    doc.text(`Page ${p} of ${totalPages}`, pageW - 10, pageH - 7, { align: 'right' });
  }
}

function buildInvoiceSheetHtml(inv, items) {
  const co = APP_STATE.company;
  const logoHtml = co.logo_data_url ? `<img src="${co.logo_data_url}" alt="Logo" class="inv-logo" />` : '';
  const totalQty = items.reduce((s, x) => s + Number(x.quantity), 0);
  const invTotalBoxes = inv.total_full_boxes ?? items.reduce((s, it) => s + Number(it.full_boxes ?? computePackingBreakdown(it.quantity, getProductById(it.product_id)?.units_per_box).fullBoxes), 0);

  return `
    <div class="invoice-preview-box">
      <div class="inv-header">
        <div class="inv-company-block">
          ${logoHtml}
          <div>
            <h1 class="inv-company-name">${escapeHtml(co.company_name)}</h1>
            <div class="inv-company-meta">${escapeHtml(co.address)}</div>
            <div class="inv-company-meta">Tel: ${escapeHtml(co.phone_numbers)}</div>
          </div>
        </div>
        <div class="inv-doc-title">
          <h2>CUSTOMER INVOICE</h2>
          <div><strong>${escapeHtml(inv.invoice_no)}</strong></div>
          <div class="text-sm text-muted">${escapeHtml(formatDateTime(inv.invoice_date))}</div>
          ${inv.status === 'CANCELLED' ? '<div class="inv-cancelled-stamp">CANCELLED</div>' : ''}
        </div>
      </div>

      <div class="inv-meta-grid">
        <div class="inv-meta-card">
          <strong>Billed To:</strong> <span class="doc-party-name">${escapeHtml(inv.customer_name_snapshot)}</span> (${escapeHtml(inv.customer_code_snapshot)})<br>
          ${inv.salesperson_name_snapshot ? `<strong>Salesperson:</strong> <span class="doc-party-name">${escapeHtml(inv.salesperson_name_snapshot)}</span> (${escapeHtml(inv.salesperson_code_snapshot || '')})<br>` : ''}
          ${inv.customer_contact_snapshot ? `<strong>Attn:</strong> ${escapeHtml(inv.customer_contact_snapshot)} &nbsp;|&nbsp; ` : ''}<strong>Tel:</strong> ${escapeHtml(inv.customer_telephone_snapshot || '-')}<br>
          ${inv.customer_address_snapshot ? `${escapeHtml(inv.customer_address_snapshot)}` : ''}
        </div>
        <div class="inv-meta-card">
          <strong>Status:</strong> ${inv.status} &nbsp;|&nbsp; <strong>Currency:</strong> LKR (Rs.)<br>
          <strong>Lines:</strong> ${items.length} &nbsp;|&nbsp; <strong>Total Full Boxes:</strong> ${formatNumber(invTotalBoxes)} &nbsp;|&nbsp; <strong>Total Pcs:</strong> ${formatNumber(totalQty)}
          ${inv.notes ? `<br><strong>Notes:</strong> ${escapeHtml(inv.notes)}` : ''}
        </div>
      </div>

      ${inv.status === 'CANCELLED' ? `
        <div class="alert alert-danger text-sm" style="margin-bottom:8px;padding:6px 10px;">
          <div>
            <strong>Invoice Cancelled on ${escapeHtml(formatDateTime(inv.cancelled_at))}</strong> — Reason: ${escapeHtml(inv.cancellation_reason || '-')} (Stock reversed)
          </div>
        </div>` : ''}

      <table class="data-table">
        <thead>
          <tr>
            <th>#</th>
            <th>Code</th>
            <th>Product Name</th>
            <th class="num">Pcs/Box</th>
            <th class="num">Boxes</th>
            <th class="num">Loose</th>
            <th class="num">Total Pcs</th>
            <th class="num">Retail / Pc</th>
            <th class="num">Line Total</th>
          </tr>
        </thead>
        <tbody>
          ${items.map((it, idx) => {
            const uBox = it.units_per_box_snapshot ?? getProductById(it.product_id)?.units_per_box;
            const pack = it.units_per_box_snapshot
              ? { fullBoxes: Number(it.full_boxes || 0), loosePieces: Number(it.loose_pieces || 0), unitsPerBox: Number(it.units_per_box_snapshot) }
              : computePackingBreakdown(it.quantity, uBox);
            return `
            <tr>
              <td>${idx + 1}</td>
              <td><code>${escapeHtml(it.product_code_snapshot)}</code></td>
              <td><strong>${escapeHtml(it.product_name_snapshot)}</strong></td>
              <td class="num">${pack.unitsPerBox ? formatNumber(pack.unitsPerBox) : '-'}</td>
              <td class="num"><strong>${formatNumber(pack.fullBoxes)}</strong></td>
              <td class="num">${formatNumber(pack.loosePieces)}</td>
              <td class="num"><strong>${formatNumber(it.quantity)}</strong></td>
              <td class="num">${formatCurrency(it.retail_price)}</td>
              <td class="num"><strong>${formatCurrency(it.line_total)}</strong></td>
            </tr>
            `;
          }).join('')}
        </tbody>
        <tfoot>
          <tr>
            <th colspan="4" class="num">TOTAL SUMMARY</th>
            <th class="num">${formatNumber(invTotalBoxes)} Boxes</th>
            <th class="num text-muted">-</th>
            <th class="num">${formatNumber(totalQty)} Pcs</th>
            <th></th>
            <th class="num">${formatCurrency(inv.original_retail_total)}</th>
          </tr>
        </tfoot>
      </table>

      <div class="inv-totals-box">
        <div class="inv-total-row">
          <span>Original Retail Total</span>
          <strong>${formatCurrency(inv.original_retail_total)}</strong>
        </div>
        <div class="inv-total-row text-success">
          <span>First Discount (${Number(inv.first_discount_pct)}%)</span>
          <strong>- ${formatCurrency(inv.first_discount_amount)}</strong>
        </div>
        <div class="inv-total-row">
          <span>Amount After First Discount</span>
          <strong>${formatCurrency(inv.amount_after_first_discount)}</strong>
        </div>
        <div class="inv-total-row text-success">
          <span>Customer Additional Discount (${Number(inv.additional_discount_pct)}%)</span>
          <strong>- ${formatCurrency(inv.additional_discount_amount)}</strong>
        </div>
        <div class="inv-total-row inv-total-final">
          <span>Final Payable Amount</span>
          <span>${formatCurrency(inv.final_payable_amount)}</span>
        </div>
      </div>

      <div class="inv-signatures">
        <div class="sig-line">Customer Signature</div>
        <div class="sig-line">Authorized Signature — ${escapeHtml(co.company_name)}</div>
      </div>
      <div class="doc-footer-note">${escapeHtml(co.company_name)} &bull; ${escapeHtml(co.address)} &bull; Tel: ${escapeHtml(co.phone_numbers)}</div>
    </div>
  `;
}

function setPrintModePreference(target, mode, persist = true) {
  if (target !== 'bill' && target !== 'spd') return;
  const safeMode = (mode === 'thermal' || mode === 'thermal_a4') ? mode : 'a4';
  APP_STATE.printPrefs[target] = safeMode;
  if (persist) {
    try { localStorage.setItem('ATASO_PRINT_PREF_' + target, safeMode); } catch (_) {}
  }
  document.querySelectorAll(`.print-mode-btn[data-print-target="${target}"]`).forEach(btn => {
    btn.classList.toggle('active', btn.dataset.printMode === safeMode);
  });
  if (target === 'bill') {
    const btn = document.getElementById('bill-confirm-btn');
    if (btn && !btn.disabled) {
      btn.textContent = safeMode === 'thermal_a4'
        ? 'Confirm Invoice & Print Thermal A4 (2-Up)'
        : (safeMode === 'thermal' ? 'Confirm Invoice & Print 80mm Roll' : 'Confirm Invoice & Generate PDF');
    }
  } else {
    const btn = document.getElementById('spd-confirm-btn');
    if (btn && !btn.disabled) {
      btn.textContent = safeMode === 'thermal_a4'
        ? 'Confirm & Print Thermal A4 (2-Up)'
        : (safeMode === 'thermal' ? 'Confirm & Print 80mm Roll' : 'Confirm & Issue Stock OUT');
    }
  }
}

function triggerWindowPrint(htmlContent, mode = 'a4') {
  const isThermalRoll = mode === 'thermal';
  const isThermalA4 = mode === 'thermal_a4';
  const sheet = document.getElementById('print-sheet');
  if (!sheet) return;
  sheet.innerHTML = htmlContent;
  sheet.classList.toggle('thermal-mode', isThermalRoll);
  sheet.classList.toggle('thermal-a4-mode', isThermalA4);

  let dynStyle = document.getElementById('dynamic-print-page-style');
  if (!dynStyle) {
    dynStyle = document.createElement('style');
    dynStyle.id = 'dynamic-print-page-style';
    document.head.appendChild(dynStyle);
  }
  if (isThermalRoll) {
    dynStyle.textContent = '@page { size: 80mm auto; margin: 2mm 3mm; }';
  } else if (isThermalA4) {
    dynStyle.textContent = '@page { size: A4 portrait; margin: 8mm 8mm; }';
  } else {
    dynStyle.textContent = '';
  }
  window.print();
}

function formatThermalMoney(val) {
  return Number(val || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function buildThermalReceiptHeaderHtml(docTitle, copyLabel) {
  const co = APP_STATE.company;
  const logoHtml = co.logo_data_url ? `<img src="${co.logo_data_url}" alt="Logo" class="thermal-logo" />` : '';
  return `
    <div class="thermal-header">
      ${logoHtml}
      <h3>${escapeHtml(co.company_name)}</h3>
      <div class="thermal-sub">${escapeHtml(co.address)}</div>
      <div class="thermal-sub">Tel: ${escapeHtml(co.phone_numbers)}</div>
    </div>
    <div class="thermal-copy-strip">
      <span>${escapeHtml(docTitle)}</span>
      <span class="thermal-copy-pill">${escapeHtml(copyLabel)}</span>
    </div>
  `;
}

function drawThermalPdfHeader(doc, docTitle, copyLabel, offsetX = 0) {
  const co = APP_STATE.company;
  const w = 80;
  const mx = offsetX + 4;
  const rightX = offsetX + w - 4;
  const centerX = offsetX + w / 2;
  const maxW = w - 8;
  let y = 8;

  doc.setTextColor(0, 0, 0);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.8);
  doc.text(String(co.company_name || 'ATASO BOOK INDUSTRIES').toUpperCase(), centerX, y, { align: 'center' });
  y += 4;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.1);
  const addrLines = doc.splitTextToSize(co.address || '', maxW);
  doc.text(addrLines, centerX, y, { align: 'center' });
  y += addrLines.length * 3.1;
  doc.text(`Tel: ${co.phone_numbers || ''}`, centerX, y, { align: 'center' });
  y += 2.6;

  // High-contrast bordered strip (avoids heavy inkjet black fill) with crisp copy pill
  doc.setFillColor(241, 245, 249);
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.35);
  doc.rect(mx, y, maxW, 6.2, 'FD');
  doc.setTextColor(0, 0, 0);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.text(docTitle, mx + 2, y + 4.2);

  doc.setFontSize(6.4);
  const pillW = Math.min(34, Math.max(24, doc.getTextWidth(copyLabel) + 4));
  doc.setFillColor(17, 17, 17);
  doc.rect(rightX - pillW - 1.0, y + 1.1, pillW, 4.0, 'F');
  doc.setTextColor(255, 255, 255);
  doc.text(copyLabel, rightX - 1.0 - pillW / 2, y + 3.9, { align: 'center' });

  doc.setTextColor(0, 0, 0);
  return y + 9.2;
}

function buildThermalInvoiceCopyHtml(inv, items, copyLabel) {
  const totalQty = items.reduce((s, x) => s + Number(x.quantity || 0), 0);
  const invTotalBoxes = inv.total_full_boxes ?? items.reduce((s, it) => s + Number(it.full_boxes ?? computePackingBreakdown(it.quantity, getProductById(it.product_id)?.units_per_box).fullBoxes), 0);
  const totalSaved = Math.max(0, Number(inv.original_retail_total || 0) - Number(inv.final_payable_amount || 0));

  return `
    <div class="thermal-receipt-copy">
      ${buildThermalReceiptHeaderHtml('SALES INVOICE', copyLabel)}
      ${inv.status === 'CANCELLED' ? '<div class="thermal-cancelled">*** INVOICE CANCELLED ***</div>' : ''}
      <div class="thermal-meta">
        <div class="thermal-meta-row"><span class="thermal-meta-lbl">Bill No</span><span class="thermal-meta-val">${escapeHtml(inv.invoice_no)}</span></div>
        <div class="thermal-meta-row"><span class="thermal-meta-lbl">Date / Time</span><span class="thermal-meta-val">${escapeHtml(formatDateTime(inv.invoice_date))}</span></div>
        <div class="thermal-meta-row"><span class="thermal-meta-lbl">Customer</span><span class="thermal-meta-val thermal-party-val">${escapeHtml(inv.customer_name_snapshot)} (${escapeHtml(inv.customer_code_snapshot)})</span></div>
        ${inv.salesperson_name_snapshot ? `<div class="thermal-meta-row"><span class="thermal-meta-lbl">Salesperson</span><span class="thermal-meta-val thermal-party-val">${escapeHtml(inv.salesperson_name_snapshot)}</span></div>` : ''}
        ${inv.customer_telephone_snapshot ? `<div class="thermal-meta-row"><span class="thermal-meta-lbl">Tel</span><span class="thermal-meta-val">${escapeHtml(inv.customer_telephone_snapshot)}</span></div>` : ''}
        ${inv.notes ? `<div class="thermal-meta-row"><span class="thermal-meta-lbl">Notes</span><span class="thermal-meta-val">${escapeHtml(inv.notes)}</span></div>` : ''}
      </div>
      <table class="thermal-table">
        <thead>
          <tr>
            <th>Description</th>
            <th class="num">Qty</th>
            <th class="num">Rate</th>
            <th class="num">Amount</th>
          </tr>
        </thead>
        <tbody>
          ${items.map((it, idx) => {
            const uBox = it.units_per_box_snapshot ?? getProductById(it.product_id)?.units_per_box;
            const pack = it.units_per_box_snapshot
              ? { fullBoxes: Number(it.full_boxes || 0), loosePieces: Number(it.loose_pieces || 0), unitsPerBox: Number(it.units_per_box_snapshot) }
              : computePackingBreakdown(it.quantity, uBox);
            const packText = pack.unitsPerBox ? `${formatNumber(pack.fullBoxes)}B+${formatNumber(pack.loosePieces)}P (${formatNumber(pack.unitsPerBox)}/B)` : `${formatNumber(it.quantity)} Pcs`;
            return `
              <tr class="thermal-item-title">
                <td colspan="4">${idx + 1}. ${escapeHtml(it.product_name_snapshot)}</td>
              </tr>
              <tr class="thermal-item-sub">
                <td><span class="thermal-pack-meta">${escapeHtml(it.product_code_snapshot)} &bull; ${escapeHtml(packText)}</span></td>
                <td class="num"><strong>${formatNumber(it.quantity)}</strong></td>
                <td class="num">${formatThermalMoney(it.retail_price)}</td>
                <td class="num"><strong>${formatThermalMoney(it.line_total)}</strong></td>
              </tr>
            `;
          }).join('')}
        </tbody>
      </table>
      <div class="thermal-count-bar">
        <span>Items: ${items.length}</span>
        <span>Boxes: ${formatNumber(invTotalBoxes)}</span>
        <span>Total Pcs: ${formatNumber(totalQty)}</span>
      </div>
      <div class="thermal-totals">
        <div class="thermal-tot-row"><span>Gross Retail Total</span><strong>${formatCurrency(inv.original_retail_total)}</strong></div>
        <div class="thermal-tot-row thermal-tot-disc"><span>1st Discount (${Number(inv.first_discount_pct)}%)</span><span>- ${formatCurrency(inv.first_discount_amount)}</span></div>
        <div class="thermal-tot-row"><span>Subtotal After 1st Disc</span><span>${formatCurrency(inv.amount_after_first_discount)}</span></div>
        <div class="thermal-tot-row thermal-tot-disc"><span>Add. Discount (${Number(inv.additional_discount_pct)}%)</span><span>- ${formatCurrency(inv.additional_discount_amount)}</span></div>
      </div>
      <div class="thermal-net-box">
        <span>NET PAYABLE</span>
        <span>${formatCurrency(inv.final_payable_amount)}</span>
      </div>
      ${totalSaved > 0 ? `<div class="thermal-saved-banner">*** TOTAL YOU SAVED: ${formatCurrency(totalSaved)} ***</div>` : ''}
      <div class="thermal-signatures">
        <div class="thermal-sig-line">Customer Signature</div>
        <div class="thermal-sig-line">Authorized Signature</div>
      </div>
      <div class="thermal-footer">
        <strong>THANK YOU FOR YOUR BUSINESS!</strong>
        <div>Goods once sold are subject to company return policy.</div>
        <div class="thermal-ref-code">* ${escapeHtml(inv.invoice_no)} *</div>
      </div>
    </div>
  `;
}

function buildThermalInvoiceTwoCopiesHtml(inv, items) {
  return `
    <div class="thermal-preview-wrap">
      ${buildThermalInvoiceCopyHtml(inv, items, 'CUSTOMER COPY')}
      <div class="thermal-cut-line">CUT HERE &mdash; OFFICE / COMPANY COPY BELOW</div>
      ${buildThermalInvoiceCopyHtml(inv, items, 'OFFICE / COMPANY COPY')}
    </div>
  `;
}

function buildThermalInvoiceA4TwoUpHtml(inv, items) {
  return `
    <div class="thermal-a4-wrap">
      ${buildThermalInvoiceCopyHtml(inv, items, 'CUSTOMER COPY')}
      <div class="thermal-a4-vcut">CUT HERE</div>
      ${buildThermalInvoiceCopyHtml(inv, items, 'OFFICE / COMPANY COPY')}
    </div>
  `;
}

function switchModalPrintPreview(kind, recordId, mode) {
  const preview = document.getElementById('modal-doc-preview');
  const a4Tab = document.getElementById('modal-tab-a4');
  const thA4Tab = document.getElementById('modal-tab-thermal-a4');
  const thTab = document.getElementById('modal-tab-thermal');
  if (!preview) return;
  a4Tab?.classList.toggle('active', mode === 'a4');
  thA4Tab?.classList.toggle('active', mode === 'thermal_a4');
  thTab?.classList.toggle('active', mode === 'thermal');
  const cached = window.__modalDocCache;
  if (!cached || cached.id !== recordId) return;
  if (kind === 'invoice') {
    preview.innerHTML = mode === 'thermal_a4'
      ? buildThermalInvoiceA4TwoUpHtml(cached.doc, cached.items)
      : (mode === 'thermal' ? buildThermalInvoiceTwoCopiesHtml(cached.doc, cached.items) : buildInvoiceSheetHtml(cached.doc, cached.items));
  } else if (kind === 'salesperson') {
    preview.innerHTML = mode === 'thermal_a4'
      ? buildThermalSpDispatchA4TwoUpHtml(cached.doc, cached.items)
      : (mode === 'thermal' ? buildThermalSpDispatchTwoCopiesHtml(cached.doc, cached.items) : buildDispatchHtml('salesperson', cached.doc, cached.items));
  }
}

async function viewInvoiceModal(invoiceId, preferredMode = null) {
  try {
    const { inv, items } = await fetchInvoiceWithItems(invoiceId);
    const canCancel = APP_STATE.profile && (APP_STATE.profile.role === 'admin' || APP_STATE.profile.can_cancel_invoices);
    const canEditInv = isOwnerUser() || hasPerm('billing', 'edit') || hasPerm('invoices', 'edit');
    const mode = (preferredMode === 'thermal' || preferredMode === 'thermal_a4' || preferredMode === 'a4')
      ? preferredMode
      : (APP_STATE.printPrefs.bill || 'a4');
    const linkedDisp = APP_STATE.salespersonDispatches.find(d => d.source_invoice_id === inv.id);
    window.__modalDocCache = { kind: 'invoice', id: inv.id, doc: inv, items };

    const html = `
      <div class="toolbar" style="margin-bottom:12px;gap:8px;flex-wrap:wrap;">
        <div class="toolbar-actions" style="flex-wrap:wrap;">
          <button type="button" class="btn btn-primary btn-sm" onclick="printThermalA4Invoice('${inv.id}')">Print Thermal on A4 (2-Up)</button>
          <button type="button" class="btn btn-outline btn-sm" onclick="downloadThermalA4InvoicePdf('${inv.id}')">Thermal A4 PDF (2-Up)</button>
          <button type="button" class="btn btn-outline btn-sm" onclick="printThermalInvoice('${inv.id}')">Print 80mm Roll</button>
          <button type="button" class="btn btn-outline btn-sm" onclick="downloadThermalInvoicePdf('${inv.id}')">80mm Roll PDF</button>
          <button type="button" class="btn btn-outline btn-sm" onclick="printInvoice('${inv.id}')">Print Full A4</button>
          <button type="button" class="btn btn-outline btn-sm" onclick="downloadInvoicePdf('${inv.id}')">Full A4 PDF</button>
          ${(canEditInv && inv.status === 'FINALIZED') ? `<button type="button" class="btn btn-warning btn-sm" onclick="editCustomerInvoice('${inv.id}')">Edit Invoice</button>` : ''}
          ${linkedDisp ? `<button type="button" class="btn btn-outline btn-sm" onclick="viewDispatchNoteModal('salesperson', '${linkedDisp.id}')">Mr. Riyas Dispatch (${escapeHtml(linkedDisp.dispatch_no)})</button>` : ''}
          ${(canCancel && inv.status === 'FINALIZED') ? `<button type="button" class="btn btn-danger btn-sm" onclick="openCancelInvoiceModal('${inv.id}')">Cancel Invoice</button>` : ''}
          ${canCancel ? `<button type="button" class="btn btn-outline-danger btn-sm" onclick="deleteCustomerInvoice('${inv.id}')">Delete</button>` : ''}
        </div>
        <div class="print-mode-switch print-mode-switch-3" style="min-width:280px;">
          <button type="button" id="modal-tab-a4" class="print-mode-btn${mode === 'a4' ? ' active' : ''}" onclick="switchModalPrintPreview('invoice', '${inv.id}', 'a4')">Full A4</button>
          <button type="button" id="modal-tab-thermal-a4" class="print-mode-btn${mode === 'thermal_a4' ? ' active' : ''}" onclick="switchModalPrintPreview('invoice', '${inv.id}', 'thermal_a4')">Thermal A4 (2-Up)</button>
          <button type="button" id="modal-tab-thermal" class="print-mode-btn${mode === 'thermal' ? ' active' : ''}" onclick="switchModalPrintPreview('invoice', '${inv.id}', 'thermal')">80mm Roll</button>
        </div>
      </div>
      <div id="modal-doc-preview">
        ${mode === 'thermal_a4' ? buildThermalInvoiceA4TwoUpHtml(inv, items) : (mode === 'thermal' ? buildThermalInvoiceTwoCopiesHtml(inv, items) : buildInvoiceSheetHtml(inv, items))}
      </div>
    `;
    openModal(`Invoice ${inv.invoice_no}`, html, true);
  } catch (err) {
    showToast(err.message || 'Unable to load invoice.', 'error');
  }
}

async function printInvoice(invoiceId) {
  try {
    const { inv, items } = await fetchInvoiceWithItems(invoiceId);
    triggerWindowPrint(buildInvoiceSheetHtml(inv, items), 'a4');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function printThermalA4Invoice(invoiceId) {
  try {
    const { inv, items } = await fetchInvoiceWithItems(invoiceId);
    triggerWindowPrint(buildThermalInvoiceA4TwoUpHtml(inv, items), 'thermal_a4');
  } catch (err) {
    showToast(err.message || 'Unable to print thermal A4 invoice.', 'error');
  }
}

async function printThermalInvoice(invoiceId) {
  try {
    const { inv, items } = await fetchInvoiceWithItems(invoiceId);
    triggerWindowPrint(buildThermalInvoiceTwoCopiesHtml(inv, items), 'thermal');
  } catch (err) {
    showToast(err.message || 'Unable to print thermal invoice.', 'error');
  }
}

function drawThermalInvoiceCopyPdf(doc, inv, items, copyLabel, offsetX = 0) {
  const w = 80;
  const mx = offsetX + 4;
  const rightX = offsetX + w - 4;
  const centerX = offsetX + w / 2;
  const maxW = w - 8;
  let y = drawThermalPdfHeader(doc, 'SALES INVOICE', copyLabel, offsetX);

  if (inv.status === 'CANCELLED') {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.rect(mx, y - 3, maxW, 5);
    doc.text('*** INVOICE CANCELLED ***', centerX, y + 0.5, { align: 'center' });
    y += 5;
  }

  doc.setFontSize(7.2);
  const drawMeta = (lbl, val, valSize = 7.2, isBold = true) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.text(lbl, mx, y);
    doc.setFont('helvetica', isBold ? 'bold' : 'normal');
    doc.setFontSize(valSize);
    const lines = doc.splitTextToSize(String(val || '-'), 50);
    doc.text(lines, rightX, y, { align: 'right' });
    doc.setFontSize(7.2);
    y += lines.length * (valSize > 8 ? 3.7 : 3.1) + 0.6;
  };
  drawMeta('Bill No:', inv.invoice_no);
  drawMeta('Date / Time:', formatDateTime(inv.invoice_date));
  drawMeta('Customer:', `${inv.customer_name_snapshot} (${inv.customer_code_snapshot})`, 9.0, false);
  if (inv.salesperson_name_snapshot) drawMeta('Salesperson:', `${inv.salesperson_name_snapshot} (${inv.salesperson_code_snapshot || ''})`, 8.6, false);
  if (inv.customer_telephone_snapshot) drawMeta('Tel:', inv.customer_telephone_snapshot);
  if (inv.notes) drawMeta('Notes:', inv.notes);

  doc.setLineDashPattern([], 0);
  doc.setLineWidth(0.35);
  doc.line(mx, y, rightX, y);
  y += 3.3;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.0);
  doc.text('DESCRIPTION', mx, y);
  doc.text('QTY', offsetX + 45, y, { align: 'right' });
  doc.text('RATE', offsetX + 59, y, { align: 'right' });
  doc.text('AMOUNT', rightX, y, { align: 'right' });
  y += 1.6;
  doc.line(mx, y, rightX, y);
  y += 3.3;

  let totalQty = 0;
  let totalBoxes = 0;
  items.forEach((it, idx) => {
    totalQty += Number(it.quantity || 0);
    const uBox = it.units_per_box_snapshot ?? getProductById(it.product_id)?.units_per_box;
    const pack = it.units_per_box_snapshot
      ? { fullBoxes: Number(it.full_boxes || 0), loosePieces: Number(it.loose_pieces || 0), unitsPerBox: Number(it.units_per_box_snapshot) }
      : computePackingBreakdown(it.quantity, uBox);
    totalBoxes += pack.fullBoxes;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.4);
    const titleLines = doc.splitTextToSize(`${idx + 1}. ${it.product_name_snapshot}`, maxW);
    doc.text(titleLines, mx, y);
    y += titleLines.length * 3.1;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.6);
    const packInfo = pack.unitsPerBox ? `${pack.fullBoxes}B+${pack.loosePieces}P (${pack.unitsPerBox}/B)` : `${it.quantity} Pcs`;
    doc.text(`${it.product_code_snapshot} | ${packInfo}`, mx, y);

    doc.setFontSize(7.2);
    doc.setFont('helvetica', 'bold');
    doc.text(formatNumber(it.quantity), offsetX + 45, y, { align: 'right' });
    doc.setFont('helvetica', 'normal');
    doc.text(formatThermalMoney(it.retail_price), offsetX + 59, y, { align: 'right' });
    doc.setFont('helvetica', 'bold');
    doc.text(formatThermalMoney(it.line_total), rightX, y, { align: 'right' });
    y += 2.2;
    doc.setLineDashPattern([0.5, 0.8], 0);
    doc.setLineWidth(0.15);
    doc.line(mx, y, rightX, y);
    y += 3.2;
  });

  const finalBoxes = inv.total_full_boxes ?? totalBoxes;
  doc.setLineDashPattern([], 0);
  doc.setLineWidth(0.35);
  doc.line(mx, y - 1.5, rightX, y - 1.5);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.0);
  doc.text(`ITEMS: ${items.length}`, mx, y + 1.4);
  doc.text(`BOXES: ${formatNumber(finalBoxes)}`, centerX, y + 1.4, { align: 'center' });
  doc.text(`PCS: ${formatNumber(totalQty)}`, rightX, y + 1.4, { align: 'right' });
  y += 3.3;
  doc.setLineDashPattern([1, 1], 0);
  doc.setLineWidth(0.2);
  doc.line(mx, y, rightX, y);
  y += 3.6;

  const drawTotRow = (label, val, bold = false) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(7.4);
    doc.text(label, mx, y);
    doc.text(val, rightX, y, { align: 'right' });
    y += 3.5;
  };
  drawTotRow('Gross Retail Total', formatCurrency(inv.original_retail_total), true);
  drawTotRow(`1st Discount (${Number(inv.first_discount_pct)}%)`, `- ${formatCurrency(inv.first_discount_amount)}`);
  drawTotRow('Subtotal After 1st Disc', formatCurrency(inv.amount_after_first_discount));
  drawTotRow(`Add. Discount (${Number(inv.additional_discount_pct)}%)`, `- ${formatCurrency(inv.additional_discount_amount)}`);

  doc.setLineDashPattern([], 0);
  doc.setFillColor(243, 244, 246);
  doc.setDrawColor(0);
  doc.setLineWidth(0.45);
  doc.rect(mx, y - 0.8, maxW, 6.4, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.0);
  doc.text('NET PAYABLE', mx + 2, y + 3.4);
  doc.text(formatCurrency(inv.final_payable_amount), rightX - 2, y + 3.4, { align: 'right' });
  y += 7.4;

  const totalSaved = Math.max(0, Number(inv.original_retail_total || 0) - Number(inv.final_payable_amount || 0));
  if (totalSaved > 0) {
    doc.setLineDashPattern([1, 1], 0);
    doc.setLineWidth(0.25);
    doc.rect(mx, y - 0.5, maxW, 4.8);
    doc.setFontSize(7.2);
    doc.text(`*** TOTAL YOU SAVED: ${formatCurrency(totalSaved)} ***`, centerX, y + 2.8, { align: 'center' });
    y += 6.2;
  }

  y += 6;
  doc.setLineDashPattern([], 0);
  doc.setLineWidth(0.25);
  doc.line(mx, y, offsetX + 36, y);
  doc.line(offsetX + w - 36, y, rightX, y);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.7);
  doc.text('Customer Signature', offsetX + 20, y + 3, { align: 'center' });
  doc.text('Authorized Signature', offsetX + w - 20, y + 3, { align: 'center' });
  y += 5.5;
  doc.setLineDashPattern([1, 1], 0);
  doc.line(mx, y, rightX, y);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.text('THANK YOU FOR YOUR BUSINESS!', centerX, y + 3.6, { align: 'center' });
  doc.setFont('courier', 'bold');
  doc.setFontSize(7.5);
  doc.text(`* ${inv.invoice_no} *`, centerX, y + 7.4, { align: 'center' });
  return y + 10;
}

async function downloadThermalA4InvoicePdf(invoiceId) {
  try {
    const { inv, items } = await fetchInvoiceWithItems(invoiceId);
    const estH = Math.max(162, 112 + items.length * 11.2 + (inv.notes ? 12 : 0));
    const doc = createAtasoJsPdf({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    if (estH <= 282) {
      doc.setDrawColor(148, 163, 184);
      doc.setLineWidth(0.25);
      doc.rect(10, 5, 84, Math.min(286, estH));
      doc.rect(116, 5, 84, Math.min(286, estH));
      drawThermalInvoiceCopyPdf(doc, inv, items, 'CUSTOMER COPY', 12);
      doc.setLineDashPattern([2, 2], 0);
      doc.setDrawColor(100, 116, 139);
      doc.line(105, 6, 105, Math.min(290, estH + 4));
      drawThermalInvoiceCopyPdf(doc, inv, items, 'OFFICE / COMPANY COPY', 118);
    } else {
      drawThermalInvoiceCopyPdf(doc, inv, items, 'CUSTOMER COPY', 65);
      doc.addPage('a4', 'portrait');
      drawThermalInvoiceCopyPdf(doc, inv, items, 'OFFICE / COMPANY COPY', 65);
    }
    doc.save(`${inv.invoice_no}_Thermal_A4_2Copies.pdf`);
    showToast(`Thermal A4 (2-Up) PDF ${inv.invoice_no} downloaded.`, 'success');
  } catch (err) {
    showToast(err.message || 'Thermal A4 PDF generation failed.', 'error');
  }
}

async function downloadThermalInvoicePdf(invoiceId) {
  try {
    const { inv, items } = await fetchInvoiceWithItems(invoiceId);
    const estH = Math.max(162, 112 + items.length * 11.2 + (inv.notes ? 12 : 0));
    const doc = createAtasoJsPdf({ orientation: 'portrait', unit: 'mm', format: [80, estH] });
    drawThermalInvoiceCopyPdf(doc, inv, items, 'CUSTOMER COPY', 0);
    doc.addPage([80, estH], 'portrait');
    drawThermalInvoiceCopyPdf(doc, inv, items, 'OFFICE / COMPANY COPY', 0);
    doc.save(`${inv.invoice_no}_Thermal_80mm_2Copies.pdf`);
    showToast(`80mm Thermal PDF ${inv.invoice_no} downloaded.`, 'success');
  } catch (err) {
    showToast(err.message || 'Thermal PDF generation failed.', 'error');
  }
}

async function downloadInvoicePdf(invoiceId) {
  try {
    const { inv, items } = await fetchInvoiceWithItems(invoiceId);
    const doc = createAtasoJsPdf({ orientation: 'portrait', unit: 'mm', format: 'a4' });

    const { marginX, pageW, navy, nextY } = createExecutivePdfHeader(doc, {
      docTitle: 'CUSTOMER INVOICE',
      docNo: inv.invoice_no,
      dateStr: formatDateTime(inv.invoice_date),
      badgeText: inv.status === 'CANCELLED' ? 'CANCELLED' : '',
      badgeDanger: inv.status === 'CANCELLED'
    });

    const hasAttn = Boolean(inv.customer_contact_snapshot);
    const hasSp = Boolean(inv.salesperson_name_snapshot);
    const cardH = 14 + (hasAttn ? 3.8 : 0) + (hasSp ? 4.4 : 0);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.25);
    doc.roundedRect(marginX, nextY, pageW - marginX * 2, cardH, 1.2, 1.2, 'FD');

    let cardY = nextY + 5.0;
    doc.setFontSize(9.2);
    doc.setTextColor(...navy);
    doc.setFont('helvetica', 'bold');
    doc.text('BILL TO:', marginX + 3, cardY);
    doc.setTextColor(22, 32, 51);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10.5);
    doc.text(`${inv.customer_name_snapshot} (${inv.customer_code_snapshot})`, marginX + 20, cardY);
    cardY += 4.6;

    if (hasSp) {
      doc.setFontSize(8.4);
      doc.setTextColor(...navy);
      doc.setFont('helvetica', 'bold');
      doc.text('SALESPERSON:', marginX + 3, cardY);
      doc.setTextColor(22, 32, 51);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9.8);
      doc.text(`${inv.salesperson_name_snapshot} (${inv.salesperson_code_snapshot || ''})`, marginX + 30, cardY);
      cardY += 4.4;
    }

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    const addrLine = [inv.customer_address_snapshot, inv.customer_telephone_snapshot ? `Tel: ${inv.customer_telephone_snapshot}` : ''].filter(Boolean).join(' | ');
    doc.text(addrLine || '-', marginX + 3, cardY);
    if (hasAttn) {
      cardY += 3.9;
      doc.text(`Attn: ${inv.customer_contact_snapshot}`, marginX + 3, cardY);
    }

    const invTotalQty = items.reduce((s, it) => s + Number(it.quantity || 0), 0);
    const invTotalBoxes = inv.total_full_boxes ?? items.reduce((s, it) => {
      const p = it.units_per_box_snapshot ? Number(it.full_boxes || 0) : computePackingBreakdown(it.quantity, getProductById(it.product_id)?.units_per_box).fullBoxes;
      return s + p;
    }, 0);

    const rows = items.map((it, idx) => {
      const uBox = it.units_per_box_snapshot ?? getProductById(it.product_id)?.units_per_box;
      const pack = it.units_per_box_snapshot
        ? { fullBoxes: Number(it.full_boxes || 0), loosePieces: Number(it.loose_pieces || 0), unitsPerBox: Number(it.units_per_box_snapshot) }
        : computePackingBreakdown(it.quantity, uBox);
      return [
        idx + 1,
        it.product_code_snapshot,
        it.product_name_snapshot,
        pack.unitsPerBox ? formatNumber(pack.unitsPerBox) : '-',
        formatNumber(pack.fullBoxes),
        formatNumber(pack.loosePieces),
        formatNumber(it.quantity),
        formatCurrency(it.retail_price),
        formatCurrency(it.line_total)
      ];
    });

    doc.autoTable({
      startY: nextY + cardH + 3,
      head: [['#', 'Code', 'Product Name', 'Pcs/Box', 'Boxes', 'Loose', 'Total Pcs', 'Retail / Pc', 'Line Total']],
      body: rows,
      foot: [['', '', `TOTAL LINES: ${items.length}`, '', formatNumber(invTotalBoxes), '-', formatNumber(invTotalQty), '', formatCurrency(inv.original_retail_total)]],
      theme: 'grid',
      headStyles: { fillColor: [241, 245, 249], textColor: navy, lineColor: [148, 163, 184], lineWidth: 0.25, fontStyle: 'bold', fontSize: 7.5, cellPadding: { top: 1.5, right: 1.5, bottom: 1.5, left: 1.5 } },
      bodyStyles: { fontSize: 7.5, textColor: [22, 32, 51], lineColor: [203, 213, 225], lineWidth: 0.2, cellPadding: { top: 1.2, right: 1.5, bottom: 1.2, left: 1.5 } },
      alternateRowStyles: { fillColor: [250, 251, 253] },
      footStyles: { fillColor: [248, 250, 252], textColor: navy, lineColor: [148, 163, 184], lineWidth: 0.25, fontStyle: 'bold', fontSize: 7.5, cellPadding: { top: 1.4, right: 1.5, bottom: 1.4, left: 1.5 } },
      columnStyles: {
        0: { cellWidth: 8, halign: 'center' },
        1: { cellWidth: 18 },
        2: { cellWidth: 62 },
        3: { cellWidth: 14, halign: 'right' },
        4: { cellWidth: 14, halign: 'right' },
        5: { cellWidth: 14, halign: 'right' },
        6: { cellWidth: 16, halign: 'right', fontStyle: 'bold' },
        7: { cellWidth: 20, halign: 'right' },
        8: { cellWidth: 24, halign: 'right', fontStyle: 'bold' }
      },
      didParseCell: createA4ItemFontHook([2, 3, 4, 5, 6, 7, 8], 8.8),
      margin: { left: marginX, right: marginX, bottom: 15 }
    });

    let y = doc.lastAutoTable.finalY + 4.5;
    if (y > 235) {
      doc.addPage();
      y = 18;
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(...navy);
    doc.text(
      `Summary — Lines: ${items.length}  |  Total Full Boxes: ${formatNumber(invTotalBoxes)}  |  Total Quantity: ${formatNumber(invTotalQty)} Pieces`,
      marginX, y + 4, { maxWidth: 96 }
    );
    if (inv.status === 'CANCELLED') {
      doc.setTextColor(185, 28, 28);
      doc.setFontSize(7.8);
      doc.text(`CANCELLED: ${inv.cancellation_reason || ''}`, marginX, y + 11, { maxWidth: 96 });
    } else if (inv.notes) {
      doc.setTextColor(71, 85, 105);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.8);
      doc.text(`Notes: ${inv.notes}`, marginX, y + 11, { maxWidth: 96 });
    }

    const boxW = 84;
    const boxX = pageW - marginX - boxW;
    doc.setDrawColor(203, 213, 225);
    doc.setFillColor(248, 250, 252);
    doc.setLineWidth(0.25);
    doc.rect(boxX, y, boxW, 31, 'FD');

    const drawSumRow = (label, val, rowY, bold = false, color = [22, 32, 51]) => {
      doc.setFont('helvetica', bold ? 'bold' : 'normal');
      doc.setFontSize(8);
      doc.setTextColor(...color);
      doc.text(label, boxX + 2.5, rowY);
      doc.text(val, boxX + boxW - 2.5, rowY, { align: 'right' });
    };

    drawSumRow('Original Retail Total', formatCurrency(inv.original_retail_total), y + 4.5, true);
    drawSumRow(`First Discount (${Number(inv.first_discount_pct)}%)`, `- ${formatCurrency(inv.first_discount_amount)}`, y + 9.2, false, [21, 128, 61]);
    drawSumRow('After First Discount', formatCurrency(inv.amount_after_first_discount), y + 13.9, true);
    drawSumRow(`Additional Discount (${Number(inv.additional_discount_pct)}%)`, `- ${formatCurrency(inv.additional_discount_amount)}`, y + 18.6, false, [21, 128, 61]);

    doc.setFillColor(241, 245, 249);
    doc.setDrawColor(...navy);
    doc.setLineWidth(0.35);
    doc.rect(boxX, y + 22, boxW, 9, 'FD');
    doc.setTextColor(...navy);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.text('FINAL PAYABLE', boxX + 2.5, y + 27.8);
    doc.text(formatCurrency(inv.final_payable_amount), boxX + boxW - 2.5, y + 27.8, { align: 'right' });

    drawPdfSignaturesAndFooters(doc, {
      leftLabel: 'Customer Signature',
      rightLabel: 'Authorized Signature',
      startAfterY: y + 32
    });

    doc.save(`${inv.invoice_no}.pdf`);
  } catch (err) {
    showToast(err.message || 'Could not generate invoice PDF.', 'error');
  }
}

function openCancelInvoiceModal(invoiceId) {
  const inv = APP_STATE.invoices.find(i => i.id === invoiceId);
  if (!inv) return;
  if (inv.status === 'CANCELLED') {
    showToast('This invoice is already cancelled.', 'warning');
    return;
  }

  const html = `
    <div class="alert alert-danger text-sm">
      Cancelling <strong>${escapeHtml(inv.invoice_no)}</strong> (${formatCurrency(inv.final_payable_amount)}) will restore all originally deducted stock quantities back to their exact individual Product IDs. The invoice remains permanently in history as CANCELLED.
    </div>
    <form id="cancel-invoice-form">
      <div class="form-group">
        <label for="cancel-reason-input">Cancellation Reason *</label>
        <textarea id="cancel-reason-input" rows="3" required placeholder="Enter reason for cancelling this invoice..."></textarea>
      </div>
      <div class="form-actions">
        <button type="button" class="btn btn-ghost" onclick="closeModal()">Back</button>
        <button type="submit" class="btn btn-danger">Confirm Cancellation &amp; Reverse Stock</button>
      </div>
    </form>
  `;
  openModal(`Cancel Invoice ${inv.invoice_no}`, html);
  document.getElementById('cancel-invoice-form').addEventListener('submit', e => submitCancelInvoice(e, invoiceId));
}

async function submitCancelInvoice(e, invoiceId) {
  e.preventDefault();
  const reason = document.getElementById('cancel-reason-input').value.trim();
  if (!reason) return;

  try {
    const { data, error } = await APP_STATE.supabase.rpc('rpc_cancel_customer_invoice', {
      p_invoice_id: invoiceId,
      p_reason: reason
    });
    if (error) throw error;
    showToast(`Invoice ${data.invoice_no} cancelled & stock reversed.`, 'success');
    closeModal();
    await loadAllData();
  } catch (err) {
    showToast(err.message || 'Cancellation failed.', 'error');
  }
}

async function deleteCustomerInvoice(invoiceId) {
  const inv = APP_STATE.invoices.find(i => i.id === invoiceId);
  if (!inv) return;
  const isFinalized = inv.status === 'FINALIZED';
  const msg = isFinalized
    ? `Delete finalized invoice ${inv.invoice_no} (${formatCurrency(inv.final_payable_amount)})?\n\nIts billed stock quantities will be restored back to inventory.`
    : `Permanently delete cancelled invoice ${inv.invoice_no}?\n\n(Stock was already restored when cancelled and will not be changed again.)`;

  if (!window.confirm(msg)) return;
  try {
    const { error } = await APP_STATE.supabase.rpc('rpc_delete_customer_invoice', { p_invoice_id: invoiceId });
    if (error) throw error;
    if (APP_STATE.editingInvoiceId === invoiceId) clearBillingCart();
    closeModal();
    showToast(`Invoice ${inv.invoice_no} deleted${isFinalized ? ' & stock restored' : ''}.`, 'success');
    await loadAllData();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// ----------------------------------------------------------------------------
// 15. SALESPEOPLE & SALESPERSON DISPATCH (QUANTITY-ONLY, NO PRICES)
// ----------------------------------------------------------------------------
function renderSalespeople() {
  const search = (document.getElementById('sp-search')?.value || '').trim().toLowerCase();
  const statusFilter = document.getElementById('sp-status-filter')?.value || 'ALL';

  const list = APP_STATE.salespeople.filter(s => {
    const matchText = !search || s.name.toLowerCase().includes(search) || s.salesperson_code.toLowerCase().includes(search) || (s.contact_number || '').includes(search);
    const matchStatus = statusFilter === 'ALL' || s.status === statusFilter;
    return matchText && matchStatus;
  });

  const tbody = document.getElementById('salespeople-table-tbody');
  if (list.length === 0) {
    tbody.innerHTML = '<tr><td colspan="9" class="text-center text-muted">No salespeople found.</td></tr>';
    return;
  }

  tbody.innerHTML = list.map(s => {
    const count = APP_STATE.salespersonDispatches.filter(d => d.salesperson_id === s.id && d.status !== 'CANCELLED').length;
    const custCount = APP_STATE.customers.filter(c => c.assigned_salesperson_id === s.id).length;
    const heldPcs = APP_STATE.salespersonStock
      .filter(st => st.salesperson_id === s.id)
      .reduce((sum, st) => sum + Number(st.available_quantity || 0), 0);
    const netSales = round2(
      APP_STATE.invoices
        .filter(i => i.salesperson_id === s.id && i.status === 'FINALIZED')
        .reduce((sum, i) => sum + Number(i.final_payable_amount || 0), 0)
    );
    return `
      <tr>
        <td><code>${escapeHtml(s.salesperson_code)}</code></td>
        <td><strong>${escapeHtml(s.name)}</strong></td>
        <td>${escapeHtml(s.contact_number || '-')}</td>
        <td><span class="badge ${s.status === 'ACTIVE' ? 'badge-success' : 'badge-muted'}">${s.status}</span></td>
        <td class="num">${formatNumber(custCount)}</td>
        <td class="num">${formatNumber(count)}</td>
        <td class="num"><strong>${formatNumber(heldPcs)} pcs</strong></td>
        <td class="num"><strong>${formatCurrency(netSales)}</strong></td>
        <td class="table-actions">
          <button type="button" class="btn btn-sm btn-primary" onclick="viewSalespersonSalesModal('${s.id}')">Sales &amp; Stock</button>
          <button type="button" class="btn btn-sm btn-outline" onclick="openSalespersonModal('${s.id}')">Edit</button>
          <button type="button" class="btn btn-sm btn-ghost" onclick="toggleSalespersonStatus('${s.id}')">${s.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}</button>
          <button type="button" class="btn btn-sm btn-outline-danger" onclick="deleteSalesperson('${s.id}')">Delete</button>
        </td>
      </tr>
    `;
  }).join('');
}

function viewSalespersonSalesModal(spId) {
  const sp = getSalespersonById(spId);
  if (!sp) return;

  const assignedCustomers = APP_STATE.customers.filter(c => c.assigned_salesperson_id === spId);
  const invoices = APP_STATE.invoices.filter(i => i.salesperson_id === spId);
  const finalized = invoices.filter(i => i.status === 'FINALIZED');
  const heldRows = APP_STATE.salespersonStock.filter(st => st.salesperson_id === spId && Number(st.available_quantity || 0) > 0);

  const totGross = round2(finalized.reduce((s, i) => s + Number(i.original_retail_total || 0), 0));
  const totDisc = round2(finalized.reduce((s, i) => s + Number(i.first_discount_amount || 0) + Number(i.additional_discount_amount || 0), 0));
  const totNet = round2(finalized.reduce((s, i) => s + Number(i.final_payable_amount || 0), 0));
  const totPcs = finalized.reduce((s, i) => s + Number(i.total_quantity || 0), 0);
  const totBoxes = finalized.reduce((s, i) => s + Number(i.total_full_boxes || 0), 0);
  const totHeldPcs = heldRows.reduce((s, r) => s + Number(r.available_quantity || 0), 0);

  const byCust = {};
  for (const c of assignedCustomers) {
    byCust[c.id] = { code: c.customer_code, name: c.name, count: 0, boxes: 0, loose: 0, pcs: 0, gross: 0, disc: 0, net: 0 };
  }
  for (const inv of finalized) {
    const key = inv.customer_id || inv.customer_code_snapshot;
    if (!byCust[key]) {
      byCust[key] = {
        code: inv.customer_code_snapshot || '-',
        name: inv.customer_name_snapshot || 'Customer',
        count: 0, boxes: 0, loose: 0, pcs: 0, gross: 0, disc: 0, net: 0
      };
    }
    byCust[key].count += 1;
    byCust[key].boxes += Number(inv.total_full_boxes || 0);
    byCust[key].loose += Number(inv.total_loose_pieces || 0);
    byCust[key].pcs += Number(inv.total_quantity || 0);
    byCust[key].gross = round2(byCust[key].gross + Number(inv.original_retail_total || 0));
    byCust[key].disc = round2(byCust[key].disc + Number(inv.first_discount_amount || 0) + Number(inv.additional_discount_amount || 0));
    byCust[key].net = round2(byCust[key].net + Number(inv.final_payable_amount || 0));
  }
  const custRows = Object.values(byCust);

  const itemsByInv = {};
  for (const ii of APP_STATE.invoiceItems) {
    if (!itemsByInv[ii.invoice_id]) itemsByInv[ii.invoice_id] = [];
    itemsByInv[ii.invoice_id].push(ii);
  }

  const html = `
    <div class="box-summary-grid" style="margin-bottom:14px;">
      <div class="box-stat-card"><span>Assigned Customers</span><strong>${formatNumber(assignedCustomers.length)}</strong></div>
      <div class="box-stat-card"><span>Finalized Invoices</span><strong>${formatNumber(finalized.length)}</strong><small class="text-muted">${formatNumber(totBoxes)} Boxes &bull; ${formatNumber(totPcs)} pcs</small></div>
      <div class="box-stat-card"><span>Salesperson Held Stock</span><strong>${formatNumber(totHeldPcs)} pcs</strong><small class="text-muted">${formatNumber(heldRows.length)} SKUs in hand</small></div>
      <div class="box-stat-card box-stat-primary"><span>Total Net Sales</span><strong>${formatCurrency(totNet)}</strong><small>Gross ${formatCurrency(totGross)} &bull; Disc ${formatCurrency(totDisc)}</small></div>
    </div>

    <h4 style="margin-bottom:8px;">Customer-wise Sales under ${escapeHtml(sp.name)} (${escapeHtml(sp.salesperson_code)})</h4>
    <div class="table-responsive" style="margin-bottom:16px;">
      <table class="data-table">
        <thead><tr><th>Customer</th><th class="num">Invoices</th><th class="num">Boxes + Loose</th><th class="num">Total Pcs</th><th class="num">Gross</th><th class="num">Discounts</th><th class="num">Net Sales</th></tr></thead>
        <tbody>
          ${custRows.length === 0 ? '<tr><td colspan="7" class="text-center text-muted">No customers assigned to this salesperson yet.</td></tr>' : custRows.map(c => `
            <tr>
              <td><strong>${escapeHtml(c.name)}</strong> <small class="text-muted">(${escapeHtml(c.code)})</small></td>
              <td class="num">${formatNumber(c.count)}</td>
              <td class="num">${formatNumber(c.boxes)}B + ${formatNumber(c.loose)}</td>
              <td class="num"><strong>${formatNumber(c.pcs)}</strong></td>
              <td class="num">${formatCurrency(c.gross)}</td>
              <td class="num text-danger">-${formatCurrency(c.disc)}</td>
              <td class="num"><strong>${formatCurrency(c.net)}</strong></td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>

    <h4 style="margin-bottom:8px;">Linked Customer Invoices (${formatNumber(invoices.length)})</h4>
    <div class="table-responsive" style="margin-bottom:16px;">
      <table class="data-table">
        <thead><tr><th>Invoice No</th><th>Date</th><th>Customer</th><th class="num">Total Pcs</th><th class="num">Stock Source</th><th class="num">Net Sales</th><th>Status</th><th></th></tr></thead>
        <tbody>
          ${invoices.length === 0 ? '<tr><td colspan="8" class="text-center text-muted">No customer invoices linked yet.</td></tr>' : invoices.map(i => {
            const iItems = itemsByInv[i.id] || [];
            const spUsed = iItems.reduce((s, x) => s + Number(x.from_salesperson_stock || 0), 0);
            const whUsed = iItems.reduce((s, x) => s + Number(x.from_warehouse_stock || 0), 0);
            const srcLabel = spUsed > 0 && whUsed === 0 ? `SP Held (${formatNumber(spUsed)})` : (spUsed > 0 ? `${formatNumber(spUsed)} SP + ${formatNumber(whUsed)} WH` : `Warehouse (${formatNumber(whUsed || i.total_quantity)})`);
            return `
              <tr>
                <td><code>${escapeHtml(i.invoice_no)}</code></td>
                <td><small>${escapeHtml(formatDateTime(i.invoice_date))}</small></td>
                <td><strong>${escapeHtml(i.customer_name_snapshot)}</strong></td>
                <td class="num"><strong>${formatNumber(i.total_quantity || 0)}</strong></td>
                <td class="num"><small>${escapeHtml(srcLabel)}</small></td>
                <td class="num"><strong>${formatCurrency(i.final_payable_amount)}</strong></td>
                <td><span class="badge ${i.status === 'FINALIZED' ? 'badge-success' : 'badge-danger'}">${i.status}</span></td>
                <td><button type="button" class="btn btn-sm btn-outline" onclick="viewInvoiceModal('${i.id}')">Open</button></td>
              </tr>
            `;
          }).join('')}
        </tbody>
      </table>
    </div>

    <h4 style="margin-bottom:8px;">Current Held Salesperson Stock (${formatNumber(totHeldPcs)} pcs)</h4>
    <div class="table-responsive">
      <table class="data-table">
        <thead><tr><th>Product ID</th><th>Product Name</th><th class="num">Boxes + Loose</th><th class="num">Held Pieces</th></tr></thead>
        <tbody>
          ${heldRows.length === 0 ? '<tr><td colspan="4" class="text-center text-muted">No unbilled salesperson stock currently in hand.</td></tr>' : heldRows.map(r => {
            const p = getProductById(r.product_id);
            const pack = computePackingBreakdown(r.available_quantity, p ? p.units_per_box : null);
            return `
              <tr>
                <td><code>${escapeHtml(p ? p.product_code : '-')}</code></td>
                <td><strong>${escapeHtml(p ? p.name : '-')}</strong></td>
                <td class="num">${escapeHtml(formatPackingShort(pack.fullBoxes, pack.loosePieces, pack.unitsPerBox))}</td>
                <td class="num"><strong>${formatNumber(r.available_quantity)}</strong></td>
              </tr>
            `;
          }).join('')}
        </tbody>
      </table>
    </div>
  `;

  openModal(`Salesperson Sales & Stock — ${sp.name} (${sp.salesperson_code})`, html, true);
}

async function openSalespersonModal(spId = null) {
  const sp = spId ? APP_STATE.salespeople.find(s => s.id === spId) : null;
  const code = sp ? sp.salesperson_code : getNextSequentialCode(APP_STATE.salespeople, 'salesperson_code', 'SP', 1);

  const html = `
    <form id="sp-modal-form">
      <div class="form-row">
        <div class="form-group">
          <label for="sp-code">Salesperson ID *</label>
          <input type="text" id="sp-code" value="${escapeHtml(code)}" ${sp ? 'readonly' : 'required'} />
        </div>
        <div class="form-group flex-2">
          <label for="sp-name">Name *</label>
          <input type="text" id="sp-name" value="${escapeHtml(sp ? sp.name : '')}" required />
        </div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label for="sp-contact">Contact Number</label>
          <input type="text" id="sp-contact" value="${escapeHtml(sp ? sp.contact_number : '')}" />
        </div>
        <div class="form-group">
          <label for="sp-status">Status</label>
          <select id="sp-status">
            <option value="ACTIVE" ${!sp || sp.status === 'ACTIVE' ? 'selected' : ''}>ACTIVE</option>
            <option value="INACTIVE" ${sp && sp.status === 'INACTIVE' ? 'selected' : ''}>INACTIVE</option>
          </select>
        </div>
      </div>
      <div class="form-actions">
        <button type="button" class="btn btn-ghost" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn btn-primary">${sp ? 'Save Changes' : 'Create Salesperson'}</button>
      </div>
    </form>
  `;
  openModal(sp ? `Edit Salesperson — ${sp.salesperson_code}` : 'Add Salesperson', html);
  document.getElementById('sp-modal-form').addEventListener('submit', e => saveSalesperson(e, spId));
}

async function saveSalesperson(e, spId) {
  e.preventDefault();
  const payload = {
    salesperson_code: document.getElementById('sp-code').value.trim(),
    name: document.getElementById('sp-name').value.trim(),
    contact_number: document.getElementById('sp-contact').value.trim(),
    status: document.getElementById('sp-status').value
  };
  try {
    if (spId) {
      const { error } = await APP_STATE.supabase.from('salespeople').update(payload).eq('id', spId);
      if (error) throw error;
      showToast('Salesperson updated.', 'success');
    } else {
      const { error } = await APP_STATE.supabase.from('salespeople').insert(payload);
      if (error) throw error;
      showToast('Salesperson added.', 'success');
    }
    closeModal();
    await loadAllData();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function toggleSalespersonStatus(spId) {
  const sp = APP_STATE.salespeople.find(s => s.id === spId);
  if (!sp) return;
  const nextStatus = sp.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
  try {
    const { error } = await APP_STATE.supabase.from('salespeople').update({ status: nextStatus }).eq('id', spId);
    if (error) throw error;
    showToast(`Salesperson set to ${nextStatus}.`, 'success');
    await loadAllData();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function deleteSalesperson(spId) {
  const sp = APP_STATE.salespeople.find(s => s.id === spId);
  if (!sp) return;
  const dispCount = APP_STATE.salespersonDispatches.filter(d => d.salesperson_id === spId).length;
  const msg = dispCount > 0
    ? `Delete salesperson "${sp.name}" (${sp.salesperson_code})?\n\nTheir ${dispCount} past dispatch note(s) will keep their saved name snapshot.`
    : `Permanently delete salesperson "${sp.name}" (${sp.salesperson_code})?`;

  if (!window.confirm(msg)) return;
  try {
    const { error } = await APP_STATE.supabase.from('salespeople').delete().eq('id', spId);
    if (error) throw error;
    showToast(`Salesperson "${sp.name}" deleted.`, 'success');
    await loadAllData();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function populateSpDispatchSelectors(preserveInputs = false) {
  const spSelect = document.getElementById('spd-salesperson-select');
  if (spSelect) {
    const prev = spSelect.value;
    const active = APP_STATE.salespeople.filter(s => s.status === 'ACTIVE');
    spSelect.innerHTML = '<option value="">-- Select Salesperson --</option>' + active.map(s =>
      `<option value="${s.id}">${escapeHtml(s.name)} (${escapeHtml(s.salesperson_code)})</option>`
    ).join('');
    if ([...spSelect.options].some(o => o.value === prev)) spSelect.value = prev;
  }
  populateSpDispatchProducts(preserveInputs);
}

function populateSpDispatchProducts(preserveInputs = false) {
  const prevId = document.getElementById('spd-product-select')?.value || '';
  populateComboProductSelect('spd');
  const nextId = document.getElementById('spd-product-select')?.value || '';
  updateSpDispatchAvailableDisplay(preserveInputs && prevId !== '' && prevId === nextId);
}

function updateSpDispatchAvailableDisplay(preserveValues = false) {
  const pid = document.getElementById('spd-product-select')?.value;
  const prod = getProductById(pid);
  const stockEl = document.getElementById('spd-available-stock');
  const availQty = prod ? getSpDispatchAvailableQty(prod.id) : 0;
  if (stockEl) stockEl.textContent = prod ? formatNumber(availQty) : '0';
  const retailEl = document.getElementById('spd-retail-price');
  if (retailEl) retailEl.textContent = prod && prod.retail_price !== null ? formatCurrency(prod.retail_price) : '-';
  const costEl = document.getElementById('spd-dispatch-cost');
  if (costEl) {
    costEl.textContent = prod && prod.salesperson_cost !== null && prod.salesperson_cost !== undefined
      ? formatCurrency(prod.salesperson_cost)
      : 'Not Set';
  }
  updatePackingUiForProduct('spd', 'spd-product-select', preserveValues);
}

function addSpDispatchItem() {
  const pid = document.getElementById('spd-product-select').value;
  const prod = getProductById(pid);

  if (!prod) {
    showToast('Select a valid product.', 'error');
    return;
  }

  const u = Number(prod.units_per_box) > 0 ? Number(prod.units_per_box) : 0;
  const boxesEntered = Math.max(0, parseInt(document.getElementById('spd-boxes-input')?.value, 10) || 0);
  const looseEntered = Math.max(0, parseInt(document.getElementById('spd-loose-input')?.value, 10) || 0);
  const totalEntered = Math.max(0, parseInt(document.getElementById('spd-qty-input')?.value, 10) || 0);

  if (boxesEntered > 0 && u <= 0) {
    showToast(`Please set Units per Box for "${prod.name}" before entering Full Boxes.`, 'error');
    return;
  }

  const qty = totalEntered > 0 ? totalEntered : (u > 0 ? boxesEntered * u + looseEntered : looseEntered);
  if (!qty || qty <= 0) {
    showToast('Enter Full Boxes, Loose Pieces, or Total Pieces greater than 0.', 'error');
    return;
  }

  const editIdx = APP_STATE.editingCartLine.spd;
  const isReplacingLine = editIdx !== null && APP_STATE.spDispatchCart[editIdx];
  const existingIdx = APP_STATE.spDispatchCart.findIndex((i, idx) => i.product_id === pid && idx !== editIdx);
  const nextQty = (isReplacingLine && APP_STATE.spDispatchCart[editIdx].product_id === pid)
    ? qty
    : ((existingIdx >= 0 ? APP_STATE.spDispatchCart[existingIdx].quantity : 0) + qty);

  const avail = getSpDispatchAvailableQty(prod.id);
  if (nextQty > avail) {
    showToast(`Insufficient stock for ${prod.name}. Available: ${avail} pcs.`, 'error');
    return;
  }

  const pack = computePackingBreakdown(nextQty, prod.units_per_box);
  const nextObj = {
    product_id: prod.id,
    product_code: prod.product_code,
    name: prod.name,
    retail_price: prod.retail_price,
    dispatch_cost: prod.salesperson_cost !== null && prod.salesperson_cost !== undefined ? round2(Number(prod.salesperson_cost)) : null,
    units_per_box: pack.unitsPerBox,
    full_boxes: pack.fullBoxes,
    loose_pieces: pack.loosePieces,
    available: avail,
    quantity: pack.totalPieces
  };

  if (isReplacingLine) {
    if (existingIdx >= 0) {
      APP_STATE.spDispatchCart[existingIdx] = nextObj;
      APP_STATE.spDispatchCart.splice(editIdx, 1);
    } else {
      APP_STATE.spDispatchCart[editIdx] = nextObj;
    }
    resetCartLineEditState('spd');
  } else if (existingIdx >= 0) {
    APP_STATE.spDispatchCart[existingIdx] = nextObj;
  } else {
    APP_STATE.spDispatchCart.push(nextObj);
  }

  updatePackingUiForProduct('spd', 'spd-product-select');
  renderSpDispatchCart();
}

function updateSpCartItemQty(index, newVal) {
  const item = APP_STATE.spDispatchCart[index];
  if (!item) return;
  const prod = getProductById(item.product_id);
  let qty = parseInt(newVal, 10);
  if (!qty || qty <= 0) {
    resetCartLineEditState('spd');
    APP_STATE.spDispatchCart.splice(index, 1);
  } else {
    const avail = getSpDispatchAvailableQty(item.product_id);
    if (prod && qty > avail) {
      showToast(`Max available stock for ${prod.name} is ${avail} pcs.`, 'warning');
      qty = avail;
    }
    const u = prod ? prod.units_per_box : item.units_per_box;
    const pack = computePackingBreakdown(qty, u);
    item.quantity = pack.totalPieces;
    item.units_per_box = pack.unitsPerBox;
    item.full_boxes = pack.fullBoxes;
    item.loose_pieces = pack.loosePieces;
  }
  renderSpDispatchCart();
}

function removeSpDispatchItem(index) {
  resetCartLineEditState('spd');
  APP_STATE.spDispatchCart.splice(index, 1);
  renderSpDispatchCart();
}

function renderSpDispatchCart() {
  const tbody = document.getElementById('spd-cart-tbody');
  const setTxt = (id, val) => { const e = document.getElementById(id); if (e) e.textContent = val; };

  if (APP_STATE.spDispatchCart.length === 0) {
    tbody.innerHTML = '<tr><td colspan="11" class="text-center text-muted">No products added yet.</td></tr>';
    setTxt('spd-total-lines', '0');
    setTxt('spd-total-boxes', '0');
    setTxt('spd-total-qty', '0');
    setTxt('spd-total-amount', formatCurrency(0));
    return;
  }

  let totalQty = 0;
  let totalBoxes = 0;
  let totalAmount = 0;
  tbody.innerHTML = APP_STATE.spDispatchCart.map((item, idx) => {
    const prod = getProductById(item.product_id);
    const avail = prod ? getSpDispatchAvailableQty(prod.id) : item.available;
    const retail = prod ? prod.retail_price : item.retail_price;
    const spCost = (prod && prod.salesperson_cost !== undefined) ? prod.salesperson_cost : item.dispatch_cost;
    const pack = computePackingBreakdown(item.quantity, prod ? prod.units_per_box : item.units_per_box);
    const lineAmt = (spCost !== null && spCost !== undefined) ? round2(Number(spCost) * pack.totalPieces) : 0;
    totalQty += pack.totalPieces;
    totalBoxes += pack.fullBoxes;
    totalAmount = round2(totalAmount + lineAmt);
    return `
      <tr>
        <td><span class="text-muted">${idx + 1}.</span> <strong>${escapeHtml(item.name)}</strong><br><small class="text-muted">${escapeHtml(item.product_code)}</small></td>
        <td class="num">${retail !== null && retail !== undefined ? formatCurrency(retail) : '-'}</td>
        <td class="num">${(spCost !== null && spCost !== undefined) ? formatCurrency(spCost) : '<span class="text-muted">Not Set</span>'}</td>
        <td class="num">${pack.unitsPerBox ? formatNumber(pack.unitsPerBox) : '-'}</td>
        <td class="num"><strong>${formatNumber(pack.fullBoxes)}</strong></td>
        <td class="num">${formatNumber(pack.loosePieces)}</td>
        <td class="num"><input type="number" min="1" value="${pack.totalPieces}" style="width:74px;text-align:right;padding:4px 6px;" onchange="updateSpCartItemQty(${idx}, this.value)" /></td>
        <td class="num"><strong>${(spCost !== null && spCost !== undefined) ? formatCurrency(lineAmt) : '-'}</strong></td>
        <td class="num">${formatNumber(avail)}</td>
        <td class="num">${formatNumber(avail - pack.totalPieces)}</td>
        <td class="table-actions">
          <button type="button" class="btn btn-sm btn-outline" title="Edit Qty / Boxes" onclick="loadCartLineForEdit('spd', ${idx})">Edit</button>
          <button type="button" class="btn btn-sm btn-ghost" title="Move Up" ${idx === 0 ? 'disabled' : ''} onclick="moveCartLineItem('spd', ${idx}, -1)">&uarr;</button>
          <button type="button" class="btn btn-sm btn-ghost" title="Move Down" ${idx === APP_STATE.spDispatchCart.length - 1 ? 'disabled' : ''} onclick="moveCartLineItem('spd', ${idx}, 1)">&darr;</button>
          <button type="button" class="btn btn-sm btn-ghost text-danger" onclick="removeSpDispatchItem(${idx})">&times;</button>
        </td>
      </tr>
    `;
  }).join('');

  setTxt('spd-total-lines', formatNumber(APP_STATE.spDispatchCart.length));
  setTxt('spd-total-boxes', formatNumber(totalBoxes));
  setTxt('spd-total-qty', formatNumber(totalQty));
  setTxt('spd-total-amount', formatCurrency(totalAmount));
}

function updateSpDispatchEditModeUi() {
  const isEditing = Boolean(APP_STATE.editingSpDispatchId);
  document.getElementById('spd-edit-banner')?.classList.toggle('hidden', !isEditing);
  const noEl = document.getElementById('spd-edit-disp-no');
  if (noEl) noEl.textContent = APP_STATE.editingSpDispatchNo || '';
  const titleEl = document.getElementById('spd-form-title');
  if (titleEl) titleEl.textContent = isEditing ? `Edit Salesperson Dispatch (${APP_STATE.editingSpDispatchNo})` : 'Issue Goods to Salesperson';
  const confirmBtn = document.getElementById('spd-confirm-btn');
  if (confirmBtn && !confirmBtn.disabled) {
    confirmBtn.textContent = isEditing ? `Save Edited Dispatch (${APP_STATE.editingSpDispatchNo})` : 'Confirm & Issue Stock OUT';
  }
}

function cancelEditSalespersonDispatch() {
  APP_STATE.editingSpDispatchId = null;
  APP_STATE.editingSpDispatchNo = '';
  APP_STATE.editingSpDispatchOriginalItems = [];
  APP_STATE.editingSpDispatchOriginalSpId = null;
  APP_STATE.spDispatchCart = [];
  resetCartLineEditState('spd');
  const notesEl = document.getElementById('spd-notes');
  if (notesEl) notesEl.value = '';
  updateSpDispatchEditModeUi();
  updateSpDispatchAvailableDisplay(false);
  applyUiPermissions();
  renderSpDispatchCart();
}

function openPickSpDispatchToEditModal() {
  if (!isOwnerUser() && !hasPerm('salesperson-dispatch', 'edit')) {
    showToast('Permission denied: Salesperson Dispatch Edit permission required.', 'error');
    return;
  }
  const activeManual = APP_STATE.salespersonDispatches.filter(d => d.status === 'ACTIVE' && d.dispatch_source !== 'CUSTOMER_INVOICE');
  const rowsHtml = activeManual.slice(0, 60).map(d => `
    <tr>
      <td><code>${escapeHtml(d.dispatch_no)}</code></td>
      <td><small>${escapeHtml(formatDateTime(d.dispatch_date))}</small></td>
      <td><strong>${escapeHtml(d.salesperson_name_snapshot)}</strong></td>
      <td class="num"><strong>${formatNumber(d.total_quantity)} pcs</strong></td>
      <td class="num">${formatCurrency(d.total_dispatch_amount || 0)}</td>
      <td><button type="button" class="btn btn-sm btn-primary" onclick="editSalespersonDispatch('${d.id}')">Edit</button></td>
    </tr>
  `).join('') || '<tr><td colspan="6" class="text-center text-muted">No active manual salesperson dispatches available to edit.</td></tr>';

  openModal('Select Salesperson Dispatch to Edit', `
    <div class="alert alert-info text-sm">
      <div>Note: Dispatches automatically generated from Customer Billing can be edited using the <strong>Edit Invoice</strong> button directly.</div>
    </div>
    <div class="form-group">
      <input type="search" id="pick-spd-edit-search" placeholder="Search dispatch ref or salesperson name..." />
    </div>
    <div class="table-responsive" style="max-height:50vh;">
      <table class="data-table">
        <thead><tr><th>Dispatch Ref</th><th>Date/Time</th><th>Salesperson</th><th class="num">Qty</th><th class="num">Amount</th><th></th></tr></thead>
        <tbody id="pick-spd-edit-tbody">${rowsHtml}</tbody>
      </table>
    </div>
  `, true);

  document.getElementById('pick-spd-edit-search')?.addEventListener('input', e => {
    const q = e.target.value.trim().toLowerCase();
    const filtered = activeManual.filter(d =>
      !q || d.dispatch_no.toLowerCase().includes(q) || d.salesperson_name_snapshot.toLowerCase().includes(q)
    ).slice(0, 60);
    const tb = document.getElementById('pick-spd-edit-tbody');
    if (tb) {
      tb.innerHTML = filtered.map(d => `
        <tr>
          <td><code>${escapeHtml(d.dispatch_no)}</code></td>
          <td><small>${escapeHtml(formatDateTime(d.dispatch_date))}</small></td>
          <td><strong>${escapeHtml(d.salesperson_name_snapshot)}</strong></td>
          <td class="num"><strong>${formatNumber(d.total_quantity)} pcs</strong></td>
          <td class="num">${formatCurrency(d.total_dispatch_amount || 0)}</td>
          <td><button type="button" class="btn btn-sm btn-primary" onclick="editSalespersonDispatch('${d.id}')">Edit</button></td>
        </tr>
      `).join('') || '<tr><td colspan="6" class="text-center text-muted">No matching dispatches.</td></tr>';
    }
  });
}

async function editSalespersonDispatch(dispatchId) {
  if (!isOwnerUser() && !hasPerm('salesperson-dispatch', 'edit')) {
    showToast('Permission denied: Salesperson Dispatch Edit permission required.', 'error');
    return;
  }
  const hasActiveReturn = APP_STATE.returns.some(r => r.salesperson_dispatch_id === dispatchId && r.status !== 'CANCELLED');
  if (hasActiveReturn) {
    showToast('Cannot edit this dispatch because an active salesperson return is linked to it.', 'warning');
    return;
  }

  try {
    const { header, items } = await fetchDispatchWithItems('salesperson', dispatchId);
    if (header.dispatch_source === 'CUSTOMER_INVOICE' || header.source_invoice_id) {
      if (header.source_invoice_id && (isOwnerUser() || hasPerm('billing', 'edit') || hasPerm('invoices', 'edit'))) {
        await editCustomerInvoice(header.source_invoice_id);
      } else {
        showToast(`Dispatch ${header.dispatch_no} is linked to Customer Invoice ${header.source_invoice_no || ''}. Edit that Customer Invoice instead.`, 'warning');
      }
      return;
    }
    if (header.status !== 'ACTIVE') {
      showToast(`Only ACTIVE salesperson dispatches can be edited (status is ${header.status}).`, 'warning');
      return;
    }

    closeModal();
    resetCartLineEditState('spd');
    APP_STATE.editingSpDispatchId = header.id;
    APP_STATE.editingSpDispatchNo = header.dispatch_no;
    APP_STATE.editingSpDispatchOriginalItems = items;
    APP_STATE.editingSpDispatchOriginalSpId = header.salesperson_id || null;

    APP_STATE.spDispatchCart = items.map(it => {
      const prod = getProductById(it.product_id);
      const u = Number(it.units_per_box_snapshot || (prod ? prod.units_per_box : 0)) || 0;
      const qty = Number(it.quantity || 0);
      const pack = computePackingBreakdown(qty, u);
      const spCost = prod && prod.salesperson_cost !== undefined && prod.salesperson_cost !== null
        ? round2(Number(prod.salesperson_cost))
        : (it.dispatch_cost_snapshot !== null && it.dispatch_cost_snapshot !== undefined ? round2(Number(it.dispatch_cost_snapshot)) : null);
      return {
        product_id: it.product_id,
        product_code: it.product_code_snapshot || prod?.product_code || '',
        name: it.product_name_snapshot || prod?.name || 'Product',
        retail_price: it.retail_price_snapshot ?? (prod ? prod.retail_price : null),
        dispatch_cost: spCost,
        units_per_box: pack.unitsPerBox,
        full_boxes: pack.fullBoxes,
        loose_pieces: pack.loosePieces,
        available: getSpDispatchAvailableQty(it.product_id),
        quantity: pack.totalPieces
      };
    });

    const spSel = document.getElementById('spd-salesperson-select');
    if (spSel && header.salesperson_id) spSel.value = header.salesperson_id;
    const notesEl = document.getElementById('spd-notes');
    if (notesEl) notesEl.value = header.notes || '';

    updateSpDispatchEditModeUi();
    updateSpDispatchAvailableDisplay(false);
    applyUiPermissions();
    navigateTo('salesperson-dispatch');
    renderSpDispatchCart();
    document.getElementById('spd-edit-banner')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    showToast(`Loaded Dispatch ${header.dispatch_no} into Salesperson Dispatch for editing.`, 'info');
  } catch (err) {
    showToast(err.message || 'Unable to load dispatch for editing.', 'error');
  }
}

async function confirmSalespersonDispatch() {
  const spId = document.getElementById('spd-salesperson-select').value;
  if (!spId) {
    showToast('Please select a salesperson.', 'error');
    return;
  }
  if (APP_STATE.spDispatchCart.length === 0) {
    showToast('Add at least one product to issue.', 'error');
    return;
  }

  const btn = document.getElementById('spd-confirm-btn');
  const isEditing = Boolean(APP_STATE.editingSpDispatchId);
  const editDispatchId = APP_STATE.editingSpDispatchId;
  setButtonBusy(btn, true, isEditing ? 'Saving Changes...' : 'Generating Note...');
  try {
    const payload = APP_STATE.spDispatchCart.map((i, idx) => {
      const prod = getProductById(i.product_id);
      const pack = computePackingBreakdown(i.quantity, prod ? prod.units_per_box : i.units_per_box);
      return {
        product_id: i.product_id,
        full_boxes: pack.fullBoxes,
        loose_pieces: pack.loosePieces,
        quantity: pack.totalPieces,
        line_no: idx + 1
      };
    });
    const notes = document.getElementById('spd-notes').value.trim();

    const rpcName = isEditing ? 'rpc_update_salesperson_dispatch' : 'rpc_create_salesperson_dispatch';
    const rpcParams = isEditing
      ? { p_dispatch_id: editDispatchId, p_salesperson_id: spId, p_items: payload, p_notes: notes }
      : { p_salesperson_id: spId, p_items: payload, p_notes: notes, p_idempotency_key: generateIdempotencyKey() };

    const { data, error } = await APP_STATE.supabase.rpc(rpcName, rpcParams);
    if (error) throw error;
    saveDocItemOrder(data.dispatch_id, payload.map(i => i.product_id));

    cancelEditSalespersonDispatch();
    await loadAllData();

    showToast(`Salesperson Dispatch Note ${data.dispatch_no} ${isEditing ? 'updated' : 'created'} (${formatNumber(data.total_full_boxes || 0)} Full Boxes, ${formatNumber(data.total_quantity)} Pieces)!`, 'success');
    const prefMode = APP_STATE.printPrefs.spd || 'a4';
    await viewDispatchNoteModal('salesperson', data.dispatch_id, prefMode);
    if (!isEditing && prefMode === 'thermal_a4') {
      await printThermalA4DispatchNote(data.dispatch_id);
    } else if (!isEditing && prefMode === 'thermal') {
      await printThermalDispatchNote(data.dispatch_id);
    }
  } catch (err) {
    showToast(err.message || (isEditing ? 'Salesperson dispatch update failed.' : 'Salesperson dispatch failed.'), 'error');
  } finally {
    setButtonBusy(btn, false);
    updateSpDispatchEditModeUi();
  }
}

function renderSpDispatchHistory() {
  const search = (document.getElementById('spd-history-search')?.value || '').trim().toLowerCase();
  const spFilter = document.getElementById('spd-history-sp-filter')?.value || 'all';

  const spScoped = APP_STATE.salespersonDispatches.filter(d =>
    spFilter === 'all' || d.salesperson_id === spFilter
  );
  const activeScoped = spScoped.filter(d => d.status !== 'CANCELLED');
  const manualActive = activeScoped.filter(d => d.dispatch_source !== 'CUSTOMER_INVOICE');
  const autoActive = activeScoped.filter(d => d.dispatch_source === 'CUSTOMER_INVOICE');
  const manualAmt = round2(manualActive.reduce((s, d) => s + Number(d.total_dispatch_amount || 0), 0));
  const autoAmt = round2(autoActive.reduce((s, d) => s + Number(d.total_dispatch_amount || 0), 0));
  const manualQty = manualActive.reduce((s, d) => s + Number(d.total_quantity || 0), 0);
  const autoQty = autoActive.reduce((s, d) => s + Number(d.total_quantity || 0), 0);
  const totalAmt = round2(manualAmt + autoAmt);
  const totalQty = manualQty + autoQty;

  const summaryEl = document.getElementById('spd-account-summary');
  if (summaryEl) {
    const spObj = spFilter !== 'all' ? APP_STATE.salespeople.find(s => s.id === spFilter) : null;
    const scopeLabel = spObj ? spObj.name : 'All Salespeople';
    summaryEl.innerHTML = `
      <div class="box-stat-card">
        <span>Active Notes (${escapeHtml(scopeLabel)})</span>
        <strong>${formatNumber(activeScoped.length)}</strong>
      </div>
      <div class="box-stat-card">
        <span>Manual Van Dispatches</span>
        <strong>${formatCurrency(manualAmt)}</strong>
        <small class="text-muted">${formatNumber(manualActive.length)} notes &bull; ${formatNumber(manualQty)} pcs</small>
      </div>
      <div class="box-stat-card">
        <span>Auto from Customer Billing</span>
        <strong>${formatCurrency(autoAmt)}</strong>
        <small class="text-muted">${formatNumber(autoActive.length)} notes &bull; ${formatNumber(autoQty)} pcs</small>
      </div>
      <div class="box-stat-card box-stat-primary">
        <span>Purchased Account Total (Cost &times; Pcs)</span>
        <strong>${formatCurrency(totalAmt)}</strong>
        <small>${formatNumber(totalQty)} pcs active</small>
      </div>
    `;
  }

  const list = spScoped.filter(d =>
    !search ||
    d.dispatch_no.toLowerCase().includes(search) ||
    d.salesperson_name_snapshot.toLowerCase().includes(search) ||
    (d.source_invoice_no || '').toLowerCase().includes(search)
  );
  const tbody = document.getElementById('spd-history-tbody');
  if (list.length === 0) {
    tbody.innerHTML = '<tr><td colspan="6" class="text-center text-muted">No salesperson dispatches recorded yet.</td></tr>';
    return;
  }
  tbody.innerHTML = list.map(d => {
    const isAuto = d.dispatch_source === 'CUSTOMER_INVOICE';
    const isCancelled = d.status === 'CANCELLED';
    const badgesHtml = [
      isAuto ? `<span class="badge badge-info">Auto from ${escapeHtml(d.source_invoice_no || 'Invoice')}</span>` : '',
      isCancelled ? '<span class="badge badge-danger">CANCELLED</span>' : ''
    ].filter(Boolean).join(' ');
    const canEditSpd = isOwnerUser() || hasPerm('salesperson-dispatch', 'edit');
    const canEditInv = isOwnerUser() || hasPerm('billing', 'edit') || hasPerm('invoices', 'edit');
    const actionTail = isAuto
      ? `<button type="button" class="btn btn-sm btn-outline" onclick="openLinkedInvoiceFromDispatch('${d.source_invoice_id || ''}')">View Invoice</button>${(!isCancelled && canEditInv && d.source_invoice_id) ? ` <button type="button" class="btn btn-sm btn-outline" onclick="editCustomerInvoice('${d.source_invoice_id}')">Edit Invoice</button>` : ''}`
      : `${(!isCancelled && canEditSpd) ? `<button type="button" class="btn btn-sm btn-outline" onclick="editSalespersonDispatch('${d.id}')">Edit</button> ` : ''}<button type="button" class="btn btn-sm btn-outline-danger" onclick="deleteSalespersonDispatch('${d.id}')">Delete</button>`;

    return `
      <tr${isCancelled ? ' style="opacity:0.68;"' : ''}>
        <td>
          <code>${escapeHtml(d.dispatch_no)}</code>
          ${badgesHtml ? `<div class="mt-half">${badgesHtml}</div>` : ''}
        </td>
        <td><small>${escapeHtml(formatDateTime(d.dispatch_date))}</small></td>
        <td><strong>${escapeHtml(d.salesperson_name_snapshot)}</strong></td>
        <td class="num"><strong>${formatNumber(d.total_quantity)}</strong></td>
        <td class="num"><strong>${formatCurrency(d.total_dispatch_amount || 0)}</strong>${isCancelled ? '<br><small class="text-danger">Cancelled</small>' : ''}</td>
        <td class="table-actions">
          <button type="button" class="btn btn-sm btn-outline" onclick="viewDispatchNoteModal('salesperson', '${d.id}')">View</button>
          <button type="button" class="btn btn-sm btn-outline" onclick="APP_STATE.printPrefs.spd === 'thermal' ? printThermalDispatchNote('${d.id}') : printThermalA4DispatchNote('${d.id}')">Thermal</button>
          <button type="button" class="btn btn-sm btn-primary" onclick="downloadDispatchPdf('salesperson', '${d.id}')">A4 PDF</button>
          ${actionTail}
        </td>
      </tr>
    `;
  }).join('');
}

async function openLinkedInvoiceFromDispatch(invoiceId) {
  if (!invoiceId) {
    showToast('Linked Customer Invoice reference not found.', 'warning');
    return;
  }
  await viewInvoiceModal(invoiceId);
}

async function deleteSalespersonDispatch(dispatchId) {
  const disp = APP_STATE.salespersonDispatches.find(d => d.id === dispatchId);
  if (!disp) return;
  if (disp.dispatch_source === 'CUSTOMER_INVOICE' || disp.source_invoice_id) {
    showToast(`Dispatch ${disp.dispatch_no} was auto-created from Customer Invoice ${disp.source_invoice_no || ''}. Cancel or delete that Customer Invoice instead.`, 'warning');
    return;
  }
  if (!window.confirm(`Delete Salesperson Dispatch ${disp.dispatch_no} (${disp.total_quantity} units)?\n\nAll issued stock quantities will be restored back to inventory.`)) {
    return;
  }

  try {
    const { error } = await APP_STATE.supabase.rpc('rpc_delete_salesperson_dispatch', { p_dispatch_id: dispatchId });
    if (error) throw error;
    if (APP_STATE.editingSpDispatchId === dispatchId) cancelEditSalespersonDispatch();
    closeModal();
    showToast(`Salesperson Dispatch ${disp.dispatch_no} deleted & stock restored.`, 'success');
    await loadAllData();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function fetchDispatchWithItems(kind, dispatchId) {
  const headTable = kind === 'factory' ? 'factory_dispatches' : 'salesperson_dispatches';
  const itemTable = kind === 'factory' ? 'factory_dispatch_items' : 'dispatch_items';
  const { data: header, error: hErr } = await APP_STATE.supabase.from(headTable).select('*').eq('id', dispatchId).single();
  if (hErr) throw hErr;
  const { data: items, error: iErr } = await APP_STATE.supabase.from(itemTable).select('*').eq('dispatch_id', dispatchId);
  if (iErr) throw iErr;
  return { header, items: sortFetchedLineItems(dispatchId, items || []) };
}

function getDispatchItemDisplayData(it) {
  const prod = getProductById(it.product_id);
  const retailVal = it.retail_price_snapshot ?? (prod ? prod.retail_price : null);
  const retailStr = retailVal !== null && retailVal !== undefined ? formatCurrency(retailVal) : '-';
  const costVal = it.dispatch_cost_snapshot !== undefined && it.dispatch_cost_snapshot !== null
    ? Number(it.dispatch_cost_snapshot)
    : (prod && prod.salesperson_cost !== null && prod.salesperson_cost !== undefined ? Number(prod.salesperson_cost) : null);
  const qty = Number(it.quantity || 0);
  const lineTotal = it.line_total !== undefined && it.line_total !== null && Number(it.line_total) > 0
    ? Number(it.line_total)
    : (costVal !== null ? round2(costVal * qty) : 0);
  const uBox = it.units_per_box_snapshot ?? (prod ? prod.units_per_box : null);
  const pack = it.units_per_box_snapshot
    ? { fullBoxes: Number(it.full_boxes || 0), loosePieces: Number(it.loose_pieces || 0), unitsPerBox: Number(it.units_per_box_snapshot) }
    : computePackingBreakdown(qty, uBox);
  return { retailVal, retailStr, costVal, lineTotal, pack, qty };
}

function getDispatchHeaderTotalAmount(header, items) {
  if (header.total_dispatch_amount !== undefined && header.total_dispatch_amount !== null && Number(header.total_dispatch_amount) > 0) {
    return Number(header.total_dispatch_amount);
  }
  return round2(items.reduce((sum, it) => sum + getDispatchItemDisplayData(it).lineTotal, 0));
}

function buildDispatchSingleSheetHtml(kind, header, items, { includeCost = false, copyBanner = '' } = {}) {
  const co = APP_STATE.company;
  const logoHtml = co.logo_data_url ? `<img src="${co.logo_data_url}" alt="Logo" class="inv-logo" />` : '';
  const isFactory = kind === 'factory';
  let totBoxes = 0;
  let totAmount = 0;
  const rowsHtml = items.map((it, idx) => {
    const d = getDispatchItemDisplayData(it);
    totBoxes += d.pack.fullBoxes;
    totAmount = round2(totAmount + d.lineTotal);
    const costStr = d.costVal !== null ? formatCurrency(d.costVal) : '-';
    const amtStr = d.costVal !== null ? formatCurrency(d.lineTotal) : '-';
    return `
      <tr>
        <td>${idx + 1}</td>
        <td><code>${escapeHtml(it.product_code_snapshot)}</code></td>
        <td><strong>${escapeHtml(it.product_name_snapshot)}</strong></td>
        ${isFactory || !includeCost ? `<td>${escapeHtml(it.category_name_snapshot)}</td>` : ''}
        <td class="num">${escapeHtml(d.retailStr)}</td>
        ${!isFactory && includeCost ? `<td class="num">${escapeHtml(costStr)}</td>` : ''}
        ${!isFactory ? `<td class="num">${d.pack.unitsPerBox ? formatNumber(d.pack.unitsPerBox) : '-'}</td><td class="num"><strong>${formatNumber(d.pack.fullBoxes)}</strong></td><td class="num">${formatNumber(d.pack.loosePieces)}</td>` : ''}
        <td class="num"><strong>${formatNumber(d.qty)}</strong></td>
        ${!isFactory && includeCost ? `<td class="num"><strong>${escapeHtml(amtStr)}</strong></td>` : ''}
      </tr>
    `;
  }).join('');

  const dispFullBoxes = header.total_full_boxes ?? totBoxes;
  const dispAmount = getDispatchHeaderTotalAmount(header, items) || totAmount;

  return `
    <div class="invoice-preview-box${!isFactory ? ' dispatch-a4-copy' : ''}">
      ${copyBanner ? `<div class="dispatch-copy-banner">${escapeHtml(copyBanner)}</div>` : ''}
      <div class="inv-header">
        <div class="inv-company-block">
          ${logoHtml}
          <div>
            <h1 class="inv-company-name">${escapeHtml(co.company_name)}</h1>
            <div class="inv-company-meta">${escapeHtml(co.address)}</div>
            <div class="inv-company-meta">Tel: ${escapeHtml(co.phone_numbers)}</div>
          </div>
        </div>
        <div class="inv-doc-title">
          <h2>${isFactory ? 'FACTORY DISPATCH NOTE (STOCK IN)' : 'SALESPERSON DISPATCH NOTE (STOCK OUT)'}</h2>
          <div><strong>${escapeHtml(header.dispatch_no)}</strong></div>
          <div class="text-sm text-muted">${escapeHtml(formatDateTime(header.dispatch_date))}</div>
          ${!isFactory && header.dispatch_source === 'CUSTOMER_INVOICE' ? `<div class="mt-half"><span class="badge badge-info">Auto from ${escapeHtml(header.source_invoice_no || 'Invoice')}</span></div>` : ''}
          ${!isFactory && header.status === 'CANCELLED' ? '<div class="mt-half"><span class="badge badge-danger">CANCELLED</span></div>' : ''}
        </div>
      </div>

      <div class="inv-meta-grid">
        <div class="inv-meta-card">
          ${isFactory
            ? `<strong>Receiving Warehouse:</strong> ${escapeHtml(header.destination || 'Main Warehouse')}<br><strong>Vehicle No:</strong> ${escapeHtml(header.vehicle_no || '-')}`
            : `<strong>Salesperson:</strong> <span class="doc-party-name">${escapeHtml(header.salesperson_name_snapshot)}</span> (${escapeHtml(header.salesperson_code_snapshot)})<br>${header.customer_name_snapshot ? `<strong>Customer:</strong> <span class="doc-party-name">${escapeHtml(header.customer_name_snapshot)}</span> (${escapeHtml(header.customer_code_snapshot || '')})<br>` : ''}<strong>Contact:</strong> ${escapeHtml(header.salesperson_contact_snapshot || '-')}`
          }
        </div>
        <div class="inv-meta-card">
          ${isFactory
            ? `<strong>Product Lines:</strong> ${items.length} &nbsp;|&nbsp; <strong>Total Quantity IN (+):</strong> ${formatNumber(header.total_quantity)} pcs`
            : `<strong>Product Lines:</strong> ${items.length} &nbsp;|&nbsp; <strong>Total Full Boxes:</strong> ${formatNumber(dispFullBoxes)} &nbsp;|&nbsp; <strong>Total Pcs OUT (-):</strong> ${formatNumber(header.total_quantity)}${includeCost ? ` &nbsp;|&nbsp; <strong>Total Amount:</strong> ${escapeHtml(formatCurrency(dispAmount))}` : ''}`
          }<br>
          <strong>Notes:</strong> ${escapeHtml(header.notes || '-')}
        </div>
      </div>

      <table class="data-table">
        <thead>
          <tr>
            <th>#</th>
            <th>Code</th>
            <th>Product Name</th>
            ${isFactory || !includeCost ? '<th>Category</th>' : ''}
            <th class="num">Retail</th>
            ${!isFactory && includeCost ? '<th class="num">Cost / Pc</th>' : ''}
            ${!isFactory ? '<th class="num">Pcs/Box</th><th class="num">Boxes</th><th class="num">Loose</th>' : ''}
            <th class="num">Total Pcs</th>
            ${!isFactory && includeCost ? '<th class="num">Line Amt</th>' : ''}
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
        <tfoot>
          <tr>
            <th colspan="${isFactory ? 5 : (includeCost ? 6 : 6)}" class="num">${isFactory ? 'TOTAL QUANTITY' : 'TOTAL FULL BOXES &amp; PIECES'}</th>
            ${!isFactory ? `<th class="num">${formatNumber(dispFullBoxes)} Boxes</th><th class="num">-</th>` : ''}
            <th class="num">${formatNumber(header.total_quantity)} Pcs</th>
            ${!isFactory && includeCost ? `<th class="num">${escapeHtml(formatCurrency(dispAmount))}</th>` : ''}
          </tr>
        </tfoot>
      </table>

      ${!isFactory ? `
        <div class="doc-load-banner">
          <span>VEHICLE LOAD SUMMARY</span>
          <span>Lines: ${items.length}</span>
          <span>Total Full Boxes: ${formatNumber(dispFullBoxes)}</span>
          <span>Total Pieces: ${formatNumber(header.total_quantity)}</span>
          ${includeCost ? `<span>Total Dispatch Amount: ${escapeHtml(formatCurrency(dispAmount))}</span>` : ''}
        </div>
      ` : ''}

      <div class="inv-signatures">
        <div class="sig-line">${isFactory ? 'Received By' : 'Salesperson Signature'}</div>
        <div class="sig-line">Authorized Signature — ${escapeHtml(co.company_name)}</div>
      </div>
      <div class="doc-footer-note">${escapeHtml(co.company_name)} &bull; ${escapeHtml(co.address)} &bull; Tel: ${escapeHtml(co.phone_numbers)}</div>
    </div>
  `;
}

function buildDispatchHtml(kind, header, items) {
  if (kind === 'factory') {
    return buildDispatchSingleSheetHtml(kind, header, items, { includeCost: false });
  }
  return (
    buildDispatchSingleSheetHtml('salesperson', header, items, {
      includeCost: false,
      copyBanner: 'OFFICE / WAREHOUSE COPY (WITHOUT COST)'
    }) +
    buildDispatchSingleSheetHtml('salesperson', header, items, {
      includeCost: true,
      copyBanner: 'SALESPERSON COPY (WITH DISPATCH COST)'
    })
  );
}

function buildThermalSpDispatchCopyHtml(header, items, copyLabel, includeCost = false) {
  const co = APP_STATE.company;
  let totBoxes = 0;
  let totAmount = 0;
  const rowsHtml = items.map((it, idx) => {
    const d = getDispatchItemDisplayData(it);
    totBoxes += d.pack.fullBoxes;
    totAmount = round2(totAmount + d.lineTotal);
    const costText = d.costVal !== null ? formatCurrency(d.costVal) : '-';
    const amtText = d.costVal !== null ? formatThermalMoney(d.lineTotal) : '-';
    if (includeCost) {
      return `
        <tr class="thermal-item-title">
          <td colspan="4">${idx + 1}. ${escapeHtml(it.product_name_snapshot)}</td>
        </tr>
        <tr class="thermal-item-sub">
          <td><span class="thermal-pack-meta">${escapeHtml(it.product_code_snapshot)} &bull; ${formatNumber(d.pack.fullBoxes)}B+${formatNumber(d.pack.loosePieces)} (${d.pack.unitsPerBox ? formatNumber(d.pack.unitsPerBox) + '/B' : 'No box'})</span></td>
          <td class="num">${formatNumber(d.qty)}</td>
          <td class="num">${d.costVal !== null ? formatThermalMoney(d.costVal) : '-'}</td>
          <td class="num"><strong>${escapeHtml(amtText)}</strong></td>
        </tr>
      `;
    }
    return `
      <tr class="thermal-item-title">
        <td colspan="3">${idx + 1}. ${escapeHtml(it.product_name_snapshot)}</td>
      </tr>
      <tr class="thermal-item-sub">
        <td><span class="thermal-pack-meta">${escapeHtml(it.product_code_snapshot)} &bull; Retail: ${escapeHtml(d.retailStr)} &bull; ${d.pack.unitsPerBox ? formatNumber(d.pack.unitsPerBox) + '/B' : 'No box'}</span></td>
        <td class="num"><strong>${formatNumber(d.pack.fullBoxes)}B + ${formatNumber(d.pack.loosePieces)}</strong></td>
        <td class="num"><strong>${formatNumber(d.qty)}</strong></td>
      </tr>
    `;
  }).join('');

  const dispFullBoxes = header.total_full_boxes ?? totBoxes;
  const dispAmount = getDispatchHeaderTotalAmount(header, items) || totAmount;

  return `
    <div class="thermal-receipt-copy">
      ${buildThermalReceiptHeaderHtml('DISPATCH SLIP', copyLabel)}
      <div class="thermal-meta">
        <div class="thermal-meta-row"><span class="thermal-meta-lbl">Dispatch Ref</span><span class="thermal-meta-val">${escapeHtml(header.dispatch_no)}</span></div>
        <div class="thermal-meta-row"><span class="thermal-meta-lbl">Date / Time</span><span class="thermal-meta-val">${escapeHtml(formatDateTime(header.dispatch_date))}</span></div>
        <div class="thermal-meta-row"><span class="thermal-meta-lbl">Salesperson</span><span class="thermal-meta-val thermal-party-val">${escapeHtml(header.salesperson_name_snapshot)} (${escapeHtml(header.salesperson_code_snapshot)})</span></div>
        ${header.customer_name_snapshot ? `<div class="thermal-meta-row"><span class="thermal-meta-lbl">Customer</span><span class="thermal-meta-val thermal-party-val">${escapeHtml(header.customer_name_snapshot)} (${escapeHtml(header.customer_code_snapshot || '')})</span></div>` : ''}
        ${header.salesperson_contact_snapshot ? `<div class="thermal-meta-row"><span class="thermal-meta-lbl">Contact</span><span class="thermal-meta-val">${escapeHtml(header.salesperson_contact_snapshot)}</span></div>` : ''}
        ${header.notes ? `<div class="thermal-meta-row"><span class="thermal-meta-lbl">Notes</span><span class="thermal-meta-val">${escapeHtml(header.notes)}</span></div>` : ''}
      </div>
      <table class="thermal-table">
        <thead>
          ${includeCost ? `
            <tr>
              <th>Item &amp; Pack</th>
              <th class="num">Pcs</th>
              <th class="num">Cost</th>
              <th class="num">Amount</th>
            </tr>
          ` : `
            <tr>
              <th>Item &amp; Retail</th>
              <th class="num">Box + L</th>
              <th class="num">Pcs</th>
            </tr>
          `}
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
      <div class="thermal-count-bar">
        <span>VEHICLE LOAD SUMMARY</span>
        <span>Lines: ${items.length}</span>
      </div>
      <div class="thermal-totals">
        <div class="thermal-tot-row"><span><strong>Total Full Boxes</strong></span><strong>${formatNumber(dispFullBoxes)} Boxes</strong></div>
        <div class="thermal-tot-row"><span><strong>Total Pieces Issued (OUT)</strong></span><strong>${formatNumber(header.total_quantity)} Pcs</strong></div>
      </div>
      ${includeCost ? `
        <div class="thermal-net-box">
          <span>TOTAL AMOUNT</span>
          <span>${formatCurrency(dispAmount)}</span>
        </div>
      ` : `
        <div class="thermal-net-box">
          <span>TOTAL FULL BOXES</span>
          <span>${formatNumber(dispFullBoxes)} Boxes</span>
        </div>
      `}
      <div class="thermal-signatures">
        <div class="thermal-sig-line">Salesperson Signature</div>
        <div class="thermal-sig-line">Authorized Signature</div>
      </div>
      <div class="thermal-footer">
        <strong>${escapeHtml(co.company_name)}</strong>
        <div>${includeCost ? 'Salesperson Dispatch Bill (Cost x Pieces)' : 'Warehouse Stock Out Copy (No Cost)'}</div>
        <div class="thermal-ref-code">* ${escapeHtml(header.dispatch_no)} *</div>
      </div>
    </div>
  `;
}

function buildThermalSpDispatchTwoCopiesHtml(header, items) {
  return `
    <div class="thermal-preview-wrap">
      ${buildThermalSpDispatchCopyHtml(header, items, 'OFFICE / WAREHOUSE COPY', false)}
      <div class="thermal-cut-line">CUT HERE &mdash; SALESPERSON COPY (WITH COST) BELOW</div>
      ${buildThermalSpDispatchCopyHtml(header, items, 'SALESPERSON COPY', true)}
    </div>
  `;
}

function buildThermalSpDispatchA4TwoUpHtml(header, items) {
  return `
    <div class="thermal-a4-wrap">
      ${buildThermalSpDispatchCopyHtml(header, items, 'OFFICE / WAREHOUSE COPY', false)}
      <div class="thermal-a4-vcut">CUT HERE</div>
      ${buildThermalSpDispatchCopyHtml(header, items, 'SALESPERSON COPY', true)}
    </div>
  `;
}

async function viewDispatchNoteModal(kind, dispatchId, preferredMode = null) {
  try {
    const { header, items } = await fetchDispatchWithItems(kind, dispatchId);
    const isSp = kind === 'salesperson';
    const mode = isSp && (preferredMode === 'thermal' || preferredMode === 'thermal_a4' || preferredMode === 'a4')
      ? preferredMode
      : (isSp ? (APP_STATE.printPrefs.spd || 'a4') : 'a4');
    window.__modalDocCache = { kind, id: dispatchId, doc: header, items };

    const html = `
      <div class="toolbar" style="margin-bottom:12px;gap:8px;flex-wrap:wrap;">
        <div class="toolbar-actions" style="flex-wrap:wrap;">
          ${isSp ? `<button type="button" class="btn btn-primary btn-sm" onclick="printThermalA4DispatchNote('${dispatchId}')">Print Thermal on A4 (2-Up)</button>` : ''}
          ${isSp ? `<button type="button" class="btn btn-outline btn-sm" onclick="downloadThermalA4DispatchPdf('${dispatchId}')">Thermal A4 PDF (2-Up)</button>` : ''}
          ${isSp ? `<button type="button" class="btn btn-outline btn-sm" onclick="printThermalDispatchNote('${dispatchId}')">Print 80mm Roll</button>` : ''}
          ${isSp ? `<button type="button" class="btn btn-outline btn-sm" onclick="downloadThermalDispatchPdf('${dispatchId}')">80mm Roll PDF</button>` : ''}
          <button type="button" class="btn ${isSp ? 'btn-outline' : 'btn-primary'} btn-sm" onclick="printDispatchNote('${kind}', '${dispatchId}')">Print Full A4</button>
          <button type="button" class="btn btn-outline btn-sm" onclick="downloadDispatchPdf('${kind}', '${dispatchId}')">Full A4 PDF</button>
          ${isSp && header.dispatch_source === 'CUSTOMER_INVOICE'
            ? `<button type="button" class="btn btn-outline btn-sm" onclick="openLinkedInvoiceFromDispatch('${header.source_invoice_id || ''}')">View Invoice (${escapeHtml(header.source_invoice_no || 'Linked')})</button>${(header.status === 'ACTIVE' && (isOwnerUser() || hasPerm('billing', 'edit') || hasPerm('invoices', 'edit')) && header.source_invoice_id) ? `<button type="button" class="btn btn-warning btn-sm" onclick="editCustomerInvoice('${header.source_invoice_id}')">Edit Invoice</button>` : ''}`
            : `${(isSp && header.status === 'ACTIVE' && (isOwnerUser() || hasPerm('salesperson-dispatch', 'edit'))) ? `<button type="button" class="btn btn-warning btn-sm" onclick="editSalespersonDispatch('${dispatchId}')">Edit Dispatch</button>` : ''}<button type="button" class="btn btn-outline-danger btn-sm" onclick="${kind === 'factory' ? `deleteFactoryDispatch('${dispatchId}')` : `deleteSalespersonDispatch('${dispatchId}')`}">Delete</button>`}
        </div>
        ${isSp ? `
          <div class="print-mode-switch print-mode-switch-3" style="min-width:280px;">
            <button type="button" id="modal-tab-a4" class="print-mode-btn${mode === 'a4' ? ' active' : ''}" onclick="switchModalPrintPreview('salesperson', '${dispatchId}', 'a4')">Full A4</button>
            <button type="button" id="modal-tab-thermal-a4" class="print-mode-btn${mode === 'thermal_a4' ? ' active' : ''}" onclick="switchModalPrintPreview('salesperson', '${dispatchId}', 'thermal_a4')">Thermal A4 (2-Up)</button>
            <button type="button" id="modal-tab-thermal" class="print-mode-btn${mode === 'thermal' ? ' active' : ''}" onclick="switchModalPrintPreview('salesperson', '${dispatchId}', 'thermal')">80mm Roll</button>
          </div>` : ''}
      </div>
      <div id="modal-doc-preview">
        ${isSp && mode === 'thermal_a4'
          ? buildThermalSpDispatchA4TwoUpHtml(header, items)
          : (isSp && mode === 'thermal' ? buildThermalSpDispatchTwoCopiesHtml(header, items) : buildDispatchHtml(kind, header, items))}
      </div>
    `;
    openModal(`Dispatch Note ${header.dispatch_no}`, html, true);
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function printDispatchNote(kind, dispatchId) {
  const { header, items } = await fetchDispatchWithItems(kind, dispatchId);
  triggerWindowPrint(buildDispatchHtml(kind, header, items), 'a4');
}

async function printThermalA4DispatchNote(dispatchId) {
  try {
    const { header, items } = await fetchDispatchWithItems('salesperson', dispatchId);
    triggerWindowPrint(buildThermalSpDispatchA4TwoUpHtml(header, items), 'thermal_a4');
  } catch (err) {
    showToast(err.message || 'Unable to print thermal A4 dispatch note.', 'error');
  }
}

async function printThermalDispatchNote(dispatchId) {
  try {
    const { header, items } = await fetchDispatchWithItems('salesperson', dispatchId);
    triggerWindowPrint(buildThermalSpDispatchTwoCopiesHtml(header, items), 'thermal');
  } catch (err) {
    showToast(err.message || 'Unable to print thermal dispatch note.', 'error');
  }
}

function drawThermalSpDispatchCopyPdf(doc, header, items, copyLabel, offsetX = 0, includeCost = false) {
  const co = APP_STATE.company;
  const w = 80;
  const mx = offsetX + 4;
  const rightX = offsetX + w - 4;
  const centerX = offsetX + w / 2;
  const maxW = w - 8;
  let y = drawThermalPdfHeader(doc, 'DISPATCH SLIP', copyLabel, offsetX);

  doc.setFontSize(7.2);
  const drawMeta = (lbl, val, valSize = 7.2, isBold = true) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.text(lbl, mx, y);
    doc.setFont('helvetica', isBold ? 'bold' : 'normal');
    doc.setFontSize(valSize);
    const lines = doc.splitTextToSize(String(val || '-'), 50);
    doc.text(lines, rightX, y, { align: 'right' });
    doc.setFontSize(7.2);
    y += lines.length * (valSize > 8 ? 3.7 : 3.1) + 0.6;
  };
  drawMeta('Dispatch Ref:', `${header.dispatch_no}${header.status === 'CANCELLED' ? ' [CANCELLED]' : ''}`);
  if (header.dispatch_source === 'CUSTOMER_INVOICE' && header.source_invoice_no) {
    drawMeta('Linked Invoice:', header.source_invoice_no);
  }
  drawMeta('Date / Time:', formatDateTime(header.dispatch_date));
  drawMeta('Salesperson:', `${header.salesperson_name_snapshot} (${header.salesperson_code_snapshot})`, 9.0, false);
  if (header.customer_name_snapshot) drawMeta('Customer:', `${header.customer_name_snapshot} (${header.customer_code_snapshot || ''})`, 8.8, false);
  if (header.salesperson_contact_snapshot) drawMeta('Contact:', header.salesperson_contact_snapshot);
  if (header.notes) drawMeta('Notes:', header.notes);

  doc.setLineDashPattern([], 0);
  doc.setLineWidth(0.35);
  doc.line(mx, y, rightX, y);
  y += 3.3;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.0);
  if (includeCost) {
    doc.text('ITEM & PACK', mx, y);
    doc.text('PCS', offsetX + 45, y, { align: 'right' });
    doc.text('COST', offsetX + 59, y, { align: 'right' });
    doc.text('AMOUNT', rightX, y, { align: 'right' });
  } else {
    doc.text('ITEM & RETAIL', mx, y);
    doc.text('BOX + L', offsetX + 59, y, { align: 'right' });
    doc.text('PCS', rightX, y, { align: 'right' });
  }
  y += 1.6;
  doc.line(mx, y, rightX, y);
  y += 3.3;

  let totBoxes = 0;
  let totAmount = 0;
  items.forEach((it, idx) => {
    const d = getDispatchItemDisplayData(it);
    totBoxes += d.pack.fullBoxes;
    totAmount = round2(totAmount + d.lineTotal);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.4);
    const titleLines = doc.splitTextToSize(`${idx + 1}. ${it.product_name_snapshot}`, maxW);
    doc.text(titleLines, mx, y);
    y += titleLines.length * 3.1;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.6);
    if (includeCost) {
      const packInfo = `${d.pack.fullBoxes}B+${d.pack.loosePieces} (${d.pack.unitsPerBox ? d.pack.unitsPerBox + '/B' : 'No box'})`;
      doc.text(`${it.product_code_snapshot} | ${packInfo}`, mx, y);
      doc.setFontSize(7.2);
      doc.setFont('helvetica', 'bold');
      doc.text(formatNumber(d.qty), offsetX + 45, y, { align: 'right' });
      doc.setFont('helvetica', 'normal');
      doc.text(d.costVal !== null ? formatThermalMoney(d.costVal) : '-', offsetX + 59, y, { align: 'right' });
      doc.setFont('helvetica', 'bold');
      doc.text(d.costVal !== null ? formatThermalMoney(d.lineTotal) : '-', rightX, y, { align: 'right' });
    } else {
      doc.text(`${it.product_code_snapshot} | Retail: ${d.retailStr} | ${d.pack.unitsPerBox ? d.pack.unitsPerBox + '/B' : 'No box'}`, mx, y);
      doc.setFontSize(7.2);
      doc.setFont('helvetica', 'bold');
      doc.text(`${d.pack.fullBoxes}B + ${d.pack.loosePieces}`, offsetX + 59, y, { align: 'right' });
      doc.text(formatNumber(d.qty), rightX, y, { align: 'right' });
    }
    y += 2.2;
    doc.setLineDashPattern([0.5, 0.8], 0);
    doc.setLineWidth(0.15);
    doc.line(mx, y, rightX, y);
    y += 3.2;
  });

  const dispFullBoxes = header.total_full_boxes ?? totBoxes;
  const dispAmount = getDispatchHeaderTotalAmount(header, items) || totAmount;
  doc.setLineDashPattern([], 0);
  doc.setLineWidth(0.35);
  doc.line(mx, y - 1.5, rightX, y - 1.5);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.0);
  doc.text('VEHICLE LOAD SUMMARY', mx, y + 1.4);
  doc.text(`LINES: ${items.length}`, rightX, y + 1.4, { align: 'right' });
  y += 3.8;

  doc.setFontSize(7.5);
  doc.text('Total Full Boxes', mx, y);
  doc.text(`${formatNumber(dispFullBoxes)} Boxes`, rightX, y, { align: 'right' });
  y += 3.6;
  doc.text('Total Pieces Issued (OUT)', mx, y);
  doc.text(`${formatNumber(header.total_quantity)} Pcs`, rightX, y, { align: 'right' });
  y += 4.2;

  doc.setFillColor(243, 244, 246);
  doc.setDrawColor(0);
  doc.setLineWidth(0.45);
  doc.rect(mx, y - 0.8, maxW, 6.4, 'FD');
  doc.setFontSize(9.0);
  if (includeCost) {
    doc.text('TOTAL AMOUNT', mx + 2, y + 3.4);
    doc.text(formatCurrency(dispAmount), rightX - 2, y + 3.4, { align: 'right' });
  } else {
    doc.text('TOTAL FULL BOXES', mx + 2, y + 3.4);
    doc.text(`${formatNumber(dispFullBoxes)} Boxes`, rightX - 2, y + 3.4, { align: 'right' });
  }
  y += 7.5;

  y += 5;
  doc.setLineWidth(0.25);
  doc.line(mx, y, offsetX + 36, y);
  doc.line(offsetX + w - 36, y, rightX, y);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.7);
  doc.text('Salesperson Signature', offsetX + 20, y + 3, { align: 'center' });
  doc.text('Authorized Signature', offsetX + w - 20, y + 3, { align: 'center' });
  y += 5.5;
  doc.setLineDashPattern([1, 1], 0);
  doc.line(mx, y, rightX, y);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.text(co.company_name || 'ATASO BOOK INDUSTRIES', centerX, y + 3.6, { align: 'center' });
  doc.setFont('courier', 'bold');
  doc.setFontSize(7.5);
  doc.text(`* ${header.dispatch_no} *`, centerX, y + 7.4, { align: 'center' });
  return y + 10;
}

async function downloadThermalA4DispatchPdf(dispatchId) {
  try {
    const { header, items } = await fetchDispatchWithItems('salesperson', dispatchId);
    const estH = Math.max(158, 110 + items.length * 11.4 + (header.notes ? 12 : 0));
    const doc = createAtasoJsPdf({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    if (estH <= 282) {
      doc.setDrawColor(148, 163, 184);
      doc.setLineWidth(0.25);
      doc.rect(10, 5, 84, Math.min(286, estH));
      doc.rect(116, 5, 84, Math.min(286, estH));
      drawThermalSpDispatchCopyPdf(doc, header, items, 'OFFICE / WAREHOUSE COPY', 12, false);
      doc.setLineDashPattern([2, 2], 0);
      doc.setDrawColor(100, 116, 139);
      doc.line(105, 6, 105, Math.min(290, estH + 4));
      drawThermalSpDispatchCopyPdf(doc, header, items, 'SALESPERSON COPY', 118, true);
    } else {
      drawThermalSpDispatchCopyPdf(doc, header, items, 'OFFICE / WAREHOUSE COPY', 65, false);
      doc.addPage('a4', 'portrait');
      drawThermalSpDispatchCopyPdf(doc, header, items, 'SALESPERSON COPY', 65, true);
    }
    doc.save(`${header.dispatch_no}_Thermal_A4_2Copies.pdf`);
    showToast(`Thermal A4 (2-Up) PDF ${header.dispatch_no} downloaded.`, 'success');
  } catch (err) {
    showToast(err.message || 'Thermal A4 dispatch PDF failed.', 'error');
  }
}

async function downloadThermalDispatchPdf(dispatchId) {
  try {
    const { header, items } = await fetchDispatchWithItems('salesperson', dispatchId);
    const estH = Math.max(158, 110 + items.length * 11.4 + (header.notes ? 12 : 0));
    const doc = createAtasoJsPdf({ orientation: 'portrait', unit: 'mm', format: [80, estH] });
    drawThermalSpDispatchCopyPdf(doc, header, items, 'OFFICE / WAREHOUSE COPY', 0, false);
    doc.addPage([80, estH], 'portrait');
    drawThermalSpDispatchCopyPdf(doc, header, items, 'SALESPERSON COPY', 0, true);
    doc.save(`${header.dispatch_no}_Thermal_80mm_2Copies.pdf`);
    showToast(`80mm Thermal PDF ${header.dispatch_no} downloaded.`, 'success');
  } catch (err) {
    showToast(err.message || 'Thermal dispatch PDF failed.', 'error');
  }
}

function renderSalespersonA4CopyToPdf(doc, header, items, { includeCost = false, copyLabel = '' } = {}) {
  const { marginX, pageW, navy, nextY } = createExecutivePdfHeader(doc, {
    docTitle: 'SALESPERSON DISPATCH NOTE (STOCK OUT)',
    docNo: header.dispatch_no,
    dateStr: formatDateTime(header.dispatch_date),
    badgeText: copyLabel
  });

  const dispFullBoxes = header.total_full_boxes ?? items.reduce((s, it) => s + getDispatchItemDisplayData(it).pack.fullBoxes, 0);
  const dispAmount = getDispatchHeaderTotalAmount(header, items);

  const hasSpCust = Boolean(header.customer_name_snapshot);
  const spCardH = hasSpCust ? 19.0 : 14.5;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.25);
  doc.roundedRect(marginX, nextY, pageW - marginX * 2, spCardH, 1.2, 1.2, 'FD');
  let spY = nextY + 5.0;
  doc.setTextColor(...navy);
  doc.setFontSize(9.0);
  doc.setFont('helvetica', 'bold');
  doc.text('SALESPERSON:', marginX + 3, spY);
  doc.setTextColor(22, 32, 51);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);
  doc.text(`${header.salesperson_name_snapshot} (${header.salesperson_code_snapshot})`, marginX + 29, spY);
  spY += 4.8;
  if (hasSpCust) {
    doc.setTextColor(...navy);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.6);
    doc.text('CUSTOMER:', marginX + 3, spY);
    doc.setTextColor(22, 32, 51);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10.0);
    doc.text(`${header.customer_name_snapshot} (${header.customer_code_snapshot || ''})`, marginX + 25, spY);
    spY += 4.6;
  }
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  const metaTail = includeCost ? `   |   Total Dispatch Amount: ${formatCurrency(dispAmount)}` : '';
  const sourceTail = header.dispatch_source === 'CUSTOMER_INVOICE' && header.source_invoice_no ? `   |   Auto from ${header.source_invoice_no}` : '';
  const cancelTail = header.status === 'CANCELLED' ? '   |   STATUS: CANCELLED' : '';
  doc.text(`Contact: ${header.salesperson_contact_snapshot || '-'}   |   Lines: ${items.length}   |   Total OUT (-): ${formatNumber(header.total_quantity)} pcs${metaTail}${sourceTail}${cancelTail}${header.notes ? `   |   Notes: ${header.notes}` : ''}`, marginX + 3, spY);

  const tableStartY = nextY + spCardH + 2.8;
  const rows = items.map((it, idx) => {
    const d = getDispatchItemDisplayData(it);
    if (includeCost) {
      return [
        idx + 1,
        it.product_code_snapshot,
        it.product_name_snapshot,
        d.retailStr,
        d.costVal !== null ? formatCurrency(d.costVal) : '-',
        d.pack.unitsPerBox ? formatNumber(d.pack.unitsPerBox) : '-',
        formatNumber(d.pack.fullBoxes),
        formatNumber(d.pack.loosePieces),
        formatNumber(d.qty),
        d.costVal !== null ? formatCurrency(d.lineTotal) : '-'
      ];
    }
    return [
      idx + 1,
      it.product_code_snapshot,
      it.product_name_snapshot,
      d.retailStr,
      d.pack.unitsPerBox ? formatNumber(d.pack.unitsPerBox) : '-',
      formatNumber(d.pack.fullBoxes),
      formatNumber(d.pack.loosePieces),
      formatNumber(d.qty)
    ];
  });

  if (includeCost) {
    doc.autoTable({
      startY: tableStartY,
      head: [['#', 'Code', 'Product Name', 'Retail', 'Cost/Pc', 'Pcs/Box', 'Boxes', 'Loose', 'Total Pcs', 'Amount']],
      body: rows,
      foot: [['', '', `TOTAL LINES: ${items.length}`, '', 'TOTAL', '', formatNumber(dispFullBoxes), '-', formatNumber(header.total_quantity), formatCurrency(dispAmount)]],
      showFoot: 'lastPage',
      theme: 'grid',
      headStyles: { fillColor: [241, 245, 249], textColor: navy, lineColor: [148, 163, 184], lineWidth: 0.25, fontStyle: 'bold', fontSize: 7.2, cellPadding: { top: 1.4, right: 1.1, bottom: 1.4, left: 1.1 } },
      bodyStyles: { fontSize: 7.2, textColor: [22, 32, 51], lineColor: [203, 213, 225], lineWidth: 0.2, cellPadding: { top: 1.1, right: 1.1, bottom: 1.1, left: 1.1 } },
      alternateRowStyles: { fillColor: [250, 251, 253] },
      footStyles: { fillColor: [248, 250, 252], textColor: navy, lineColor: [148, 163, 184], lineWidth: 0.25, fontStyle: 'bold', fontSize: 7.2, cellPadding: { top: 1.3, right: 1.1, bottom: 1.3, left: 1.1 } },
      columnStyles: {
        0: { cellWidth: 7, halign: 'center' },
        1: { cellWidth: 16 },
        2: { cellWidth: 53 },
        3: { cellWidth: 18, halign: 'right' },
        4: { cellWidth: 18, halign: 'right' },
        5: { cellWidth: 13, halign: 'right' },
        6: { cellWidth: 12, halign: 'right', fontStyle: 'bold' },
        7: { cellWidth: 12, halign: 'right' },
        8: { cellWidth: 16, halign: 'right', fontStyle: 'bold' },
        9: { cellWidth: 25, halign: 'right', fontStyle: 'bold' }
      },
      didParseCell: createA4ItemFontHook([2, 3, 4, 5, 6, 7, 8, 9], 8.6),
      margin: { left: marginX, right: marginX, bottom: 15 }
    });
  } else {
    doc.autoTable({
      startY: tableStartY,
      head: [['#', 'Code', 'Product Name', 'Retail', 'Pcs/Box', 'Boxes', 'Loose', 'Total Pcs']],
      body: rows,
      foot: [['', '', `TOTAL LINES: ${items.length}`, '', 'TOTAL', formatNumber(dispFullBoxes), '-', formatNumber(header.total_quantity)]],
      showFoot: 'lastPage',
      theme: 'grid',
      headStyles: { fillColor: [241, 245, 249], textColor: navy, lineColor: [148, 163, 184], lineWidth: 0.25, fontStyle: 'bold', fontSize: 7.6, cellPadding: { top: 1.5, right: 1.5, bottom: 1.5, left: 1.5 } },
      bodyStyles: { fontSize: 7.6, textColor: [22, 32, 51], lineColor: [203, 213, 225], lineWidth: 0.2, cellPadding: { top: 1.2, right: 1.5, bottom: 1.2, left: 1.5 } },
      alternateRowStyles: { fillColor: [250, 251, 253] },
      footStyles: { fillColor: [248, 250, 252], textColor: navy, lineColor: [148, 163, 184], lineWidth: 0.25, fontStyle: 'bold', fontSize: 7.6, cellPadding: { top: 1.4, right: 1.5, bottom: 1.4, left: 1.5 } },
      columnStyles: {
        0: { cellWidth: 8, halign: 'center' },
        1: { cellWidth: 18 },
        2: { cellWidth: 78 },
        3: { cellWidth: 22, halign: 'right' },
        4: { cellWidth: 16, halign: 'right' },
        5: { cellWidth: 14, halign: 'right', fontStyle: 'bold' },
        6: { cellWidth: 14, halign: 'right' },
        7: { cellWidth: 20, halign: 'right', fontStyle: 'bold' }
      },
      didParseCell: createA4ItemFontHook([2, 3, 4, 5, 6, 7], 8.8),
      margin: { left: marginX, right: marginX, bottom: 15 }
    });
  }

  let boxY = doc.lastAutoTable.finalY + 4;
  if (boxY > 256) {
    doc.addPage();
    boxY = 18;
  }
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.35);
  doc.roundedRect(marginX, boxY, pageW - marginX * 2, includeCost ? 14 : 8.5, 1.2, 1.2, 'FD');
  doc.setTextColor(...navy);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text(
    `VEHICLE LOAD SUMMARY:   Product Lines: ${items.length}   |   Total Full Boxes: ${formatNumber(dispFullBoxes)}   |   Total Pieces: ${formatNumber(header.total_quantity)}`,
    pageW / 2, boxY + 5.5, { align: 'center' }
  );
  if (includeCost) {
    doc.setFontSize(9.5);
    doc.text(`TOTAL DISPATCH AMOUNT (COST x PIECES, NO DISCOUNTS): ${formatCurrency(dispAmount)}`, pageW / 2, boxY + 11.2, { align: 'center' });
  }
  const sigStartY = boxY + (includeCost ? 14.5 : 9);
  const pageH = doc.internal.pageSize.getHeight();
  let sigY = sigStartY + 14;
  if (sigY > pageH - 22) {
    doc.addPage();
    sigY = 24;
  }
  doc.setDrawColor(100, 116, 139);
  doc.setLineWidth(0.3);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(51, 65, 85);
  doc.line(16, sigY, 78, sigY);
  doc.text('Salesperson Signature', 47, sigY + 4.2, { align: 'center' });
  doc.line(pageW - 78, sigY, pageW - 16, sigY);
  doc.text(`Authorized Signature (${APP_STATE.company.company_name})`, pageW - 47, sigY + 4.2, { align: 'center' });
}

async function downloadDispatchPdf(kind, dispatchId) {
  try {
    const { header, items } = await fetchDispatchWithItems(kind, dispatchId);
    const doc = createAtasoJsPdf({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const isFactory = kind === 'factory';

    if (isFactory) {
      const { marginX, pageW, navy, nextY } = createExecutivePdfHeader(doc, {
        docTitle: 'FACTORY DISPATCH NOTE (STOCK IN)',
        docNo: header.dispatch_no,
        dateStr: formatDateTime(header.dispatch_date)
      });

      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(203, 213, 225);
      doc.setLineWidth(0.25);
      doc.roundedRect(marginX, nextY, pageW - marginX * 2, 12.5, 1.2, 1.2, 'FD');
      doc.setTextColor(22, 32, 51);
      doc.setFontSize(8.2);
      doc.setFont('helvetica', 'bold');
      doc.text(`Receiving Warehouse: ${header.destination || 'Main Warehouse'}`, marginX + 3, nextY + 4.5);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.8);
      doc.text(`Vehicle No: ${header.vehicle_no || '-'}   |   Lines: ${items.length}   |   Total Stock IN (+): ${formatNumber(header.total_quantity)} pcs   |   Notes: ${header.notes || '-'}`, marginX + 3, nextY + 9.2);

      const rows = items.map((it, idx) => {
        const d = getDispatchItemDisplayData(it);
        return [idx + 1, it.product_code_snapshot, it.product_name_snapshot, it.category_name_snapshot, d.retailStr, formatNumber(d.qty)];
      });
      doc.autoTable({
        startY: nextY + 15,
        head: [['#', 'Code', 'Product Name', 'Category', 'Retail Price', 'Qty IN']],
        body: rows,
        foot: [['', '', `TOTAL LINES: ${items.length}`, '', 'TOTAL QUANTITY', formatNumber(header.total_quantity)]],
        theme: 'grid',
        headStyles: { fillColor: [241, 245, 249], textColor: navy, lineColor: [148, 163, 184], lineWidth: 0.25, fontStyle: 'bold', fontSize: 7.8, cellPadding: { top: 1.5, right: 1.5, bottom: 1.5, left: 1.5 } },
        bodyStyles: { fontSize: 7.8, textColor: [22, 32, 51], lineColor: [203, 213, 225], lineWidth: 0.2, cellPadding: { top: 1.2, right: 1.5, bottom: 1.2, left: 1.5 } },
        alternateRowStyles: { fillColor: [250, 251, 253] },
        footStyles: { fillColor: [248, 250, 252], textColor: navy, lineColor: [148, 163, 184], lineWidth: 0.25, fontStyle: 'bold', fontSize: 7.8, cellPadding: { top: 1.4, right: 1.5, bottom: 1.4, left: 1.5 } },
        columnStyles: {
          0: { cellWidth: 10, halign: 'center' },
          1: { cellWidth: 22 },
          2: { cellWidth: 80 },
          3: { cellWidth: 28 },
          4: { cellWidth: 26, halign: 'right' },
          5: { cellWidth: 24, halign: 'right', fontStyle: 'bold' }
        },
        didParseCell: createA4ItemFontHook([2, 4, 5], 8.8),
        margin: { left: marginX, right: marginX, bottom: 15 }
      });
      drawPdfSignaturesAndFooters(doc, { leftLabel: 'Received By', rightLabel: 'Authorized Signature', startAfterY: doc.lastAutoTable.finalY });
    } else {
      // Copy 1: Office / Warehouse Copy (WITHOUT dispatch cost)
      renderSalespersonA4CopyToPdf(doc, header, items, { includeCost: false, copyLabel: 'OFFICE COPY (NO COST)' });
      // Copy 2: Salesperson Copy (WITH dispatch cost & total amount)
      doc.addPage('a4', 'portrait');
      renderSalespersonA4CopyToPdf(doc, header, items, { includeCost: true, copyLabel: 'SALESPERSON COPY' });
      const co = APP_STATE.company;
      const pageW = doc.internal.pageSize.getWidth();
      const pageH = doc.internal.pageSize.getHeight();
      const totalPages = doc.internal.getNumberOfPages();
      for (let p = 1; p <= totalPages; p++) {
        doc.setPage(p);
        doc.setDrawColor(226, 232, 240);
        doc.setLineWidth(0.25);
        doc.line(10, pageH - 11, pageW - 10, pageH - 11);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.2);
        doc.setTextColor(100, 116, 139);
        doc.text(`${co.company_name} — ${co.address} | Tel: ${co.phone_numbers}`, 10, pageH - 7);
        doc.text(`Page ${p} of ${totalPages}`, pageW - 10, pageH - 7, { align: 'right' });
      }
    }

    doc.save(`${header.dispatch_no}.pdf`);
  } catch (err) {
    showToast(err.message || 'Failed to generate dispatch PDF.', 'error');
  }
}

// ----------------------------------------------------------------------------
// 15B. RETURNS MANAGEMENT SYSTEM (SALESPERSON & CUSTOMER RETURNS + SETTLEMENTS)
// ----------------------------------------------------------------------------
function ensureReturnsSchemaReady() {
  if (!APP_STATE.returnsSchemaReady) {
    showToast('Returns tables are not yet created in Supabase. Run the updated database.sql in Supabase SQL Editor.', 'warning');
    return false;
  }
  return true;
}

function renderSalespersonInvoiceHistory() {
  const tbody = document.getElementById('sp-inv-history-tbody');
  if (!tbody) return;

  const search = (document.getElementById('sp-inv-search')?.value || '').trim().toLowerCase();
  const spFilter = document.getElementById('sp-inv-sp-filter')?.value || 'all';
  const custFilter = document.getElementById('sp-inv-cust-filter')?.value || 'all';
  const sourceFilter = document.getElementById('sp-inv-source-filter')?.value || 'all';
  const statusFilter = document.getElementById('sp-inv-status-filter')?.value || 'all';
  const fromDate = document.getElementById('sp-inv-date-from')?.value || '';
  const toDate = document.getElementById('sp-inv-date-to')?.value || '';

  const itemsByDisp = {};
  for (const di of APP_STATE.dispatchItems) {
    if (!itemsByDisp[di.dispatch_id]) itemsByDisp[di.dispatch_id] = [];
    itemsByDisp[di.dispatch_id].push(di);
  }
  const invById = Object.fromEntries(APP_STATE.invoices.map(i => [i.id, i]));

  const list = APP_STATE.salespersonDispatches.filter(d => {
    const inv = d.source_invoice_id ? invById[d.source_invoice_id] : null;
    const custId = d.customer_id || (inv ? inv.customer_id : null);
    const custName = d.customer_name_snapshot || (inv ? inv.customer_name_snapshot : '');
    const src = d.dispatch_source === 'CUSTOMER_INVOICE' ? 'CUSTOMER_INVOICE' : 'MANUAL';
    const st = d.status === 'CANCELLED' ? 'CANCELLED' : 'ACTIVE';
    const dStr = getColomboDateString(d.dispatch_date);
    const dItems = itemsByDisp[d.id] || [];
    const prodSearchBlob = dItems.map(x => `${x.product_name_snapshot} ${x.product_code_snapshot}`).join(' ').toLowerCase();

    if (spFilter !== 'all' && d.salesperson_id !== spFilter) return false;
    if (custFilter !== 'all' && custId !== custFilter) return false;
    if (sourceFilter !== 'all' && src !== sourceFilter) return false;
    if (statusFilter !== 'all' && st !== statusFilter) return false;
    if (fromDate && dStr < fromDate) return false;
    if (toDate && dStr > toDate) return false;
    if (search) {
      const hit =
        d.dispatch_no.toLowerCase().includes(search) ||
        (d.source_invoice_no || '').toLowerCase().includes(search) ||
        (d.salesperson_name_snapshot || '').toLowerCase().includes(search) ||
        custName.toLowerCase().includes(search) ||
        prodSearchBlob.includes(search);
      if (!hit) return false;
    }
    return true;
  });

  const activeList = list.filter(d => d.status !== 'CANCELLED');
  const autoActive = activeList.filter(d => d.dispatch_source === 'CUSTOMER_INVOICE');
  const manualActive = activeList.filter(d => d.dispatch_source !== 'CUSTOMER_INVOICE');
  const totBoxes = activeList.reduce((s, d) => s + Number(d.total_full_boxes || 0), 0);
  const totLoose = activeList.reduce((s, d) => s + Number(d.total_loose_pieces || 0), 0);
  const totPcs = activeList.reduce((s, d) => s + Number(d.total_quantity || 0), 0);

  const summaryEl = document.getElementById('sp-inv-summary');
  if (summaryEl) {
    summaryEl.innerHTML = `
      <div class="box-stat-card"><span>Salesperson Invoices (Filtered)</span><strong>${formatNumber(activeList.length)} Active</strong><small class="text-muted">${formatNumber(list.length - activeList.length)} cancelled</small></div>
      <div class="box-stat-card"><span>Auto from Customer Billing</span><strong>${formatNumber(autoActive.length)}</strong><small class="text-muted">Linked INV &harr; SD</small></div>
      <div class="box-stat-card"><span>Manual Van Dispatches</span><strong>${formatNumber(manualActive.length)}</strong><small class="text-muted">Direct warehouse OUT</small></div>
      <div class="box-stat-card box-stat-primary"><span>Total Boxes / Loose / Pcs</span><strong>${formatNumber(totPcs)} pcs</strong><small>${formatNumber(totBoxes)} Boxes + ${formatNumber(totLoose)} Loose</small></div>
    `;
  }

  if (list.length === 0) {
    tbody.innerHTML = '<tr><td colspan="11" class="text-center text-muted">No salesperson invoices match the selected filters.</td></tr>';
    return;
  }

  tbody.innerHTML = list.map(d => {
    const isAuto = d.dispatch_source === 'CUSTOMER_INVOICE';
    const isCancelled = d.status === 'CANCELLED';
    const inv = d.source_invoice_id ? invById[d.source_invoice_id] : null;
    const custName = d.customer_name_snapshot || (inv ? inv.customer_name_snapshot : '-');
    const custCode = d.customer_code_snapshot || (inv ? inv.customer_code_snapshot : '');
    const dItems = itemsByDisp[d.id] || [];
    const prodText = dItems.length > 0
      ? `<button type="button" class="btn btn-sm btn-outline" onclick="viewDispatchNoteModal('salesperson', '${d.id}')" title="${escapeHtml(dItems.map(it => `${it.product_name_snapshot} (${formatNumber(it.quantity)})`).join(', '))}">${formatNumber(dItems.length)} Item${dItems.length === 1 ? '' : 's'} (View)</button>`
      : '<span class="text-muted">-</span>';

    return `
      <tr${isCancelled ? ' style="opacity:0.68;"' : ''}>
        <td>
          <code>${escapeHtml(d.dispatch_no)}</code>
          <div class="mt-half"><span class="badge ${isAuto ? 'badge-info' : 'badge-muted'}">${isAuto ? 'Auto from Customer Invoice' : 'Manual Dispatch'}</span></div>
        </td>
        <td>
          ${isAuto && d.source_invoice_no
            ? `<button type="button" class="btn btn-sm btn-outline" onclick="openLinkedInvoiceFromDispatch('${d.source_invoice_id || ''}')">${escapeHtml(d.source_invoice_no)}</button>`
            : '<span class="text-muted">-</span>'}
        </td>
        <td><small>${escapeHtml(formatDateTime(d.dispatch_date))}</small></td>
        <td><strong>${escapeHtml(d.salesperson_name_snapshot)}</strong><br><small class="text-muted">${escapeHtml(d.salesperson_code_snapshot)}</small></td>
        <td><strong>${escapeHtml(custName)}</strong>${custCode ? `<br><small class="text-muted">${escapeHtml(custCode)}</small>` : ''}</td>
        <td><small>${prodText}</small></td>
        <td class="num"><strong>${formatNumber(d.total_full_boxes || 0)}</strong></td>
        <td class="num">${formatNumber(d.total_loose_pieces || 0)}</td>
        <td class="num"><strong>${formatNumber(d.total_quantity || 0)}</strong></td>
        <td><span class="badge ${isCancelled ? 'badge-danger' : 'badge-success'}">${isCancelled ? 'CANCELLED' : 'ACTIVE'}</span></td>
        <td class="table-actions">
          <button type="button" class="btn btn-sm btn-outline" onclick="viewDispatchNoteModal('salesperson', '${d.id}')">View</button>
          ${(!isCancelled && !isAuto && (isOwnerUser() || hasPerm('salesperson-dispatch', 'edit'))) ? `<button type="button" class="btn btn-sm btn-outline" onclick="editSalespersonDispatch('${d.id}')">Edit</button>` : ''}
          ${(!isCancelled && isAuto && d.source_invoice_id && (isOwnerUser() || hasPerm('billing', 'edit') || hasPerm('invoices', 'edit'))) ? `<button type="button" class="btn btn-sm btn-outline" onclick="editCustomerInvoice('${d.source_invoice_id}')">Edit Invoice</button>` : ''}
          <button type="button" class="btn btn-sm btn-outline" onclick="APP_STATE.printPrefs.spd === 'thermal' ? printThermalDispatchNote('${d.id}') : printThermalA4DispatchNote('${d.id}')">Print</button>
          <button type="button" class="btn btn-sm btn-primary" onclick="downloadDispatchPdf('salesperson', '${d.id}')">PDF</button>
          ${!isAuto ? `<button type="button" class="btn btn-sm btn-outline-danger" onclick="deleteSalespersonDispatch('${d.id}')">Delete</button>` : ''}
        </td>
      </tr>
    `;
  }).join('');
}

function populateSalespersonReturnSelectors() {
  const spSel = document.getElementById('sr-salesperson-select');
  if (!spSel) return;
  const prevSp = spSel.value;
  spSel.innerHTML = '<option value="">-- Select Salesperson --</option>' + APP_STATE.salespeople.map(s =>
    `<option value="${s.id}">${escapeHtml(s.name)} (${escapeHtml(s.salesperson_code)})${s.status !== 'ACTIVE' ? ' [Inactive]' : ''}</option>`
  ).join('');
  if ([...spSel.options].some(o => o.value === prevSp)) {
    spSel.value = prevSp;
  }
  populateSalespersonReturnDispatches();
}

function updateSrDirectPickerVisibility() {
  const spId = document.getElementById('sr-salesperson-select')?.value || '';
  const dispVal = document.getElementById('sr-dispatch-select')?.value || '';
  const picker = document.getElementById('sr-direct-picker');
  if (!picker) return;
  const showDirect = Boolean(spId) && (dispVal === '__DIRECT__' || dispVal === '');
  picker.classList.toggle('hidden', !showDirect);
}

function populateSalespersonReturnDispatches() {
  const spId = document.getElementById('sr-salesperson-select')?.value || '';
  const dispSel = document.getElementById('sr-dispatch-select');
  if (!dispSel) return;
  const prevDisp = dispSel.value;

  if (!spId) {
    dispSel.innerHTML = '<option value="">-- Select a salesperson first --</option>';
    APP_STATE.srEntryItems = [];
    updateSrDirectPickerVisibility();
    renderReturnEntryTable('SALESPERSON');
    return;
  }

  const dispatches = APP_STATE.salespersonDispatches.filter(d =>
    d.salesperson_id === spId &&
    d.status !== 'CANCELLED' &&
    d.dispatch_source !== 'CUSTOMER_INVOICE'
  );

  dispSel.innerHTML =
    '<option value="__DIRECT__">-- Direct / Item-wise Return (No Dispatch Required — Old / Mixed Stock) --</option>' +
    dispatches.map(d =>
      `<option value="${d.id}">${escapeHtml(d.dispatch_no)} — ${escapeHtml(formatDateTime(d.dispatch_date))} (Qty: ${formatNumber(d.total_quantity)})</option>`
    ).join('');

  if (prevDisp && [...dispSel.options].some(o => o.value === prevDisp)) {
    dispSel.value = prevDisp;
  } else {
    dispSel.value = '__DIRECT__';
  }
  updateSrDirectPickerVisibility();
}

function populateCustomerReturnSelectors() {
  const custSel = document.getElementById('cr-customer-select');
  if (!custSel) return;
  const prevCust = custSel.value;
  custSel.innerHTML = '<option value="">-- Select Customer --</option>' + APP_STATE.customers.map(c =>
    `<option value="${c.id}">${escapeHtml(c.name)} (${escapeHtml(c.customer_code)})${!c.is_active ? ' [Inactive]' : ''}</option>`
  ).join('');
  if ([...custSel.options].some(o => o.value === prevCust)) {
    custSel.value = prevCust;
  }
  populateCustomerReturnInvoices();
}

function populateCustomerReturnInvoices() {
  const custId = document.getElementById('cr-customer-select')?.value || '';
  const invSel = document.getElementById('cr-invoice-select');
  if (!invSel) return;
  const prevInv = invSel.value;

  if (!custId) {
    invSel.innerHTML = '<option value="">-- Select a customer first --</option>';
    APP_STATE.crEntryItems = [];
    renderReturnEntryTable('CUSTOMER');
    return;
  }

  const invoices = APP_STATE.invoices.filter(i => i.customer_id === custId && i.status === 'FINALIZED');
  if (invoices.length === 0) {
    invSel.innerHTML = '<option value="">No finalized invoices found for this customer</option>';
    APP_STATE.crEntryItems = [];
    renderReturnEntryTable('CUSTOMER');
    return;
  }

  invSel.innerHTML = '<option value="">-- Select Original Invoice --</option>' + invoices.map(i =>
    `<option value="${i.id}">${escapeHtml(i.invoice_no)} — ${escapeHtml(formatDateTime(i.invoice_date))} (${formatCurrency(i.final_payable_amount)})</option>`
  ).join('');
  if ([...invSel.options].some(o => o.value === prevInv)) {
    invSel.value = prevInv;
  }
}

async function loadReturnSourceItems(kind, presetDraftItems = null) {
  const isSp = kind === 'SALESPERSON';
  const sourceId = document.getElementById(isSp ? 'sr-dispatch-select' : 'cr-invoice-select')?.value || '';
  const stateKey = isSp ? 'srEntryItems' : 'crEntryItems';

  if (isSp) {
    updateSrDirectPickerVisibility();
  }

  if (isSp && sourceId === '__DIRECT__') {
    if (Array.isArray(presetDraftItems)) {
      APP_STATE.srEntryItems = presetDraftItems.map(ri => {
        const prod = getProductById(ri.product_id);
        return {
          is_direct: true,
          product_id: ri.product_id,
          product_code: ri.product_code_snapshot || prod?.product_code || '',
          product_name: ri.product_name_snapshot || prod?.name || 'Product',
          category_name: ri.category_name_snapshot || getCategoryName(prod?.category_id) || '-',
          retail_price: Number(prod?.retail_price || 0),
          unit_net_price: 0,
          original_qty: 0,
          accepted_returned_qty: 0,
          previously_returned_qty: 0,
          remaining_returnable_qty: 9999999,
          good_qty: Number(ri.good_qty || 0),
          damaged_qty: Number(ri.damaged_qty || 0),
          defective_qty: Number(ri.defective_qty || 0),
          pending_qty: Number(ri.pending_qty || 0)
        };
      });
    } else if (!APP_STATE.srEntryItems.every(x => x.is_direct)) {
      APP_STATE.srEntryItems = [];
    }
    renderReturnEntryTable('SALESPERSON');
    return;
  }

  if (!sourceId) {
    APP_STATE[stateKey] = [];
    renderReturnEntryTable(kind);
    return;
  }

  if (!ensureReturnsSchemaReady()) return;

  try {
    const rpcName = isSp ? 'rpc_get_dispatch_returnable_items' : 'rpc_get_invoice_returnable_items';
    const params = isSp ? { p_dispatch_id: sourceId } : { p_invoice_id: sourceId };
    const { data, error } = await APP_STATE.supabase.rpc(rpcName, params);
    if (error) throw error;

    const draftMap = presetDraftItems
      ? Object.fromEntries(presetDraftItems.map(d => [d.product_id, d]))
      : null;

    APP_STATE[stateKey] = (data || []).map(row => {
      const d = draftMap ? draftMap[row.product_id] : null;
      // When editing an existing DRAFT, its own quantities are already counted inside previously_returned_qty
      const draftPrevInSource = d ? Number(d.returned_qty || 0) : 0;
      const effectivePrev = Math.max(0, Number(row.previously_returned_qty || 0) - draftPrevInSource);
      const effectiveRemaining = Math.max(0, Number(row.original_qty || 0) - effectivePrev);
      return {
        product_id: row.product_id,
        product_code: row.product_code,
        product_name: row.product_name,
        category_name: row.category_name,
        retail_price: Number(row.retail_price || 0),
        unit_net_price: Number(row.unit_net_price || 0),
        original_qty: Number(row.original_qty || 0),
        accepted_returned_qty: Number(row.accepted_returned_qty || 0),
        previously_returned_qty: effectivePrev,
        remaining_returnable_qty: effectiveRemaining,
        good_qty: d ? Number(d.good_qty || 0) : 0,
        damaged_qty: d ? Number(d.damaged_qty || 0) : 0,
        defective_qty: d ? Number(d.defective_qty || 0) : 0,
        pending_qty: d ? Number(d.pending_qty || 0) : 0
      };
    });
    renderReturnEntryTable(kind);
  } catch (err) {
    showToast(err.message || 'Unable to load original returnable quantities.', 'error');
  }
}

function addDirectSalespersonReturnItem() {
  const spId = document.getElementById('sr-salesperson-select')?.value || '';
  if (!spId) {
    showToast('Select a salesperson first.', 'warning');
    return;
  }
  const prodId = document.getElementById('sr-product-select')?.value || '';
  const prod = getProductById(prodId);
  if (!prod) {
    showToast('Select a product to add to the salesperson return.', 'warning');
    return;
  }

  const good = Math.max(0, parseInt(document.getElementById('sr-add-good-input')?.value, 10) || 0);
  const dmg = Math.max(0, parseInt(document.getElementById('sr-add-dmg-input')?.value, 10) || 0);
  const def = Math.max(0, parseInt(document.getElementById('sr-add-def-input')?.value, 10) || 0);
  const pend = Math.max(0, parseInt(document.getElementById('sr-add-pend-input')?.value, 10) || 0);

  if ((good + dmg + def + pend) <= 0) {
    showToast('Enter at least 1 unit under Good, Damaged, Defective, or Pending Insp.', 'warning');
    return;
  }

  if (!APP_STATE.srEntryItems.every(x => x.is_direct)) {
    APP_STATE.srEntryItems = [];
  }

  const existing = APP_STATE.srEntryItems.find(x => x.product_id === prod.id);
  if (existing) {
    existing.good_qty += good;
    existing.damaged_qty += dmg;
    existing.defective_qty += def;
    existing.pending_qty += pend;
  } else {
    APP_STATE.srEntryItems.push({
      is_direct: true,
      product_id: prod.id,
      product_code: prod.product_code,
      product_name: prod.name,
      category_name: getCategoryName(prod.category_id),
      retail_price: Number(prod.retail_price || 0),
      unit_net_price: 0,
      original_qty: 0,
      accepted_returned_qty: 0,
      previously_returned_qty: 0,
      remaining_returnable_qty: 9999999,
      good_qty: good,
      damaged_qty: dmg,
      defective_qty: def,
      pending_qty: pend
    });
  }

  ['sr-add-good-input', 'sr-add-dmg-input', 'sr-add-def-input', 'sr-add-pend-input'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '0';
  });
  const srSearch = document.getElementById('sr-product-search');
  const srSel = document.getElementById('sr-product-select');
  if (srSel) srSel.value = '';
  if (srSearch) srSearch.value = '';

  renderReturnEntryTable('SALESPERSON');
}

function removeDirectSrItem(idx) {
  if (!Array.isArray(APP_STATE.srEntryItems)) return;
  APP_STATE.srEntryItems.splice(idx, 1);
  renderReturnEntryTable('SALESPERSON');
}

function renderReturnEntryTable(kind) {
  const isSp = kind === 'SALESPERSON';
  const items = APP_STATE[isSp ? 'srEntryItems' : 'crEntryItems'] || [];
  const tbody = document.getElementById(isSp ? 'sr-items-tbody' : 'cr-items-tbody');
  const colSpan = isSp ? 9 : 10;

  if (!tbody) return;
  if (items.length === 0) {
    const spSelected = Boolean(document.getElementById('sr-salesperson-select')?.value);
    const dispVal = document.getElementById('sr-dispatch-select')?.value || '';
    const emptyMsg = isSp
      ? (spSelected && dispVal === '__DIRECT__'
          ? 'No products added yet. Use the item selector above to add products returned by this salesperson.'
          : 'Select a salesperson above (Direct Item-wise Return is ready by default, or pick an ERP dispatch reference).')
      : 'Select a customer and finalized invoice above.';
    tbody.innerHTML = `<tr><td colspan="${colSpan}" class="text-center text-muted">${emptyMsg}</td></tr>`;
    updateReturnEntryTotals(kind);
    return;
  }

  tbody.innerHTML = items.map((it, idx) => {
    const retTotal = Number(it.good_qty || 0) + Number(it.damaged_qty || 0) + Number(it.defective_qty || 0) + Number(it.pending_qty || 0);
    const isDirect = Boolean(isSp && it.is_direct);
    const exceeds = !isDirect && retTotal > Number(it.remaining_returnable_qty || 0);
    const disabled = (!isDirect && Number(it.remaining_returnable_qty || 0) <= 0) ? 'disabled' : '';
    const maxAttr = isDirect ? '' : `max="${it.remaining_returnable_qty}"`;
    const prod = isSp ? getProductById(it.product_id) : null;
    const spRetailBadge = isSp && prod
      ? ` — ${prod.retail_price !== null ? formatCurrency(prod.retail_price) : '-'}`
      : '';
    return `
      <tr>
        <td>
          <strong>${escapeHtml(it.product_name)}</strong>
          ${isDirect ? `<button type="button" class="btn btn-xs btn-ghost text-danger" style="margin-left:6px;padding:1px 6px;" title="Remove item" onclick="removeDirectSrItem(${idx})">&times;</button>` : ''}
          <br>
          <small class="text-muted">${escapeHtml(it.product_code)} (${escapeHtml(it.category_name || '-')})${escapeHtml(spRetailBadge)}</small>
        </td>
        ${isSp ? '' : `<td class="num"><small>${formatCurrency(it.unit_net_price)}</small></td>`}
        <td class="num">${isDirect ? '<span class="text-muted">-</span>' : formatNumber(it.original_qty)}</td>
        <td class="num">${isDirect ? '<span class="text-muted">-</span>' : formatNumber(it.previously_returned_qty)}</td>
        <td class="num">${isDirect ? '<span class="badge badge-info">Item-wise</span>' : `<strong>${formatNumber(it.remaining_returnable_qty)}</strong>`}</td>
        <td class="num"><input type="number" min="0" ${maxAttr} step="1" value="${it.good_qty}" ${disabled} oninput="onReturnConditionInput('${kind}', ${idx}, 'good_qty', this)" /></td>
        <td class="num"><input type="number" min="0" ${maxAttr} step="1" value="${it.damaged_qty}" ${disabled} oninput="onReturnConditionInput('${kind}', ${idx}, 'damaged_qty', this)" /></td>
        <td class="num"><input type="number" min="0" ${maxAttr} step="1" value="${it.defective_qty}" ${disabled} oninput="onReturnConditionInput('${kind}', ${idx}, 'defective_qty', this)" /></td>
        <td class="num"><input type="number" min="0" ${maxAttr} step="1" value="${it.pending_qty}" ${disabled} oninput="onReturnConditionInput('${kind}', ${idx}, 'pending_qty', this)" /></td>
        <td class="num"><strong id="${isSp ? 'sr' : 'cr'}-row-tot-${idx}" class="${exceeds ? 'text-danger' : 'text-navy'}">${formatNumber(retTotal)}</strong></td>
      </tr>
    `;
  }).join('');

  updateReturnEntryTotals(kind);
}

function onReturnConditionInput(kind, idx, field, inputEl) {
  const isSp = kind === 'SALESPERSON';
  const items = APP_STATE[isSp ? 'srEntryItems' : 'crEntryItems'];
  const it = items && items[idx];
  if (!it) return;

  let val = Math.max(0, parseInt(inputEl.value, 10) || 0);
  if (!(isSp && it.is_direct)) {
    const otherSum =
      (field === 'good_qty' ? 0 : it.good_qty) +
      (field === 'damaged_qty' ? 0 : it.damaged_qty) +
      (field === 'defective_qty' ? 0 : it.defective_qty) +
      (field === 'pending_qty' ? 0 : it.pending_qty);

    const maxAllowedForField = Math.max(0, Number(it.remaining_returnable_qty) - otherSum);
    if (val > maxAllowedForField) {
      val = maxAllowedForField;
      inputEl.value = val;
      showToast(`Cannot return more than remaining returnable quantity (${it.remaining_returnable_qty}) for ${it.product_name}.`, 'warning');
    }
  }
  it[field] = val;

  const rowTotal = it.good_qty + it.damaged_qty + it.defective_qty + it.pending_qty;
  const rowTotalEl = document.getElementById(`${isSp ? 'sr' : 'cr'}-row-tot-${idx}`);
  if (rowTotalEl) rowTotalEl.textContent = formatNumber(rowTotal);

  updateReturnEntryTotals(kind);
}

function updateReturnEntryTotals(kind) {
  const isSp = kind === 'SALESPERSON';
  const prefix = isSp ? 'sr' : 'cr';
  const items = APP_STATE[isSp ? 'srEntryItems' : 'crEntryItems'] || [];

  let good = 0; let dmg = 0; let def = 0; let pend = 0; let val = 0;
  for (const it of items) {
    const g = Number(it.good_qty || 0);
    const d = Number(it.damaged_qty || 0);
    const df = Number(it.defective_qty || 0);
    const p = Number(it.pending_qty || 0);
    good += g; dmg += d; def += df; pend += p;
    if (!isSp) {
      val += Number(it.unit_net_price || 0) * (g + d + df);
    }
  }
  const ret = good + dmg + def + pend;

  const setText = (id, txt) => {
    const el = document.getElementById(id);
    if (el) el.textContent = txt;
  };
  setText(`${prefix}-tot-ret`, formatNumber(ret));
  setText(`${prefix}-tot-good`, formatNumber(good));
  setText(`${prefix}-tot-dmg`, formatNumber(dmg));
  setText(`${prefix}-tot-def`, formatNumber(def));
  setText(`${prefix}-tot-pend`, formatNumber(pend));
  if (!isSp) {
    setText('cr-tot-val', formatCurrency(round2(val)));
  }
}

function resetReturnEntryForm(kind) {
  const isSp = kind === 'SALESPERSON';
  const prefix = isSp ? 'sr' : 'cr';
  APP_STATE.editingReturnId[kind] = null;
  document.getElementById(`${prefix}-form-title`).textContent = isSp ? 'New Salesperson Return' : 'New Customer Return';
  document.getElementById(`${prefix}-reason-input`).value = '';
  document.getElementById(`${prefix}-notes-input`).value = '';
  const sourceSel = document.getElementById(isSp ? 'sr-dispatch-select' : 'cr-invoice-select');
  if (sourceSel) {
    if (isSp && [...sourceSel.options].some(o => o.value === '__DIRECT__')) {
      sourceSel.value = '__DIRECT__';
    } else {
      sourceSel.value = '';
    }
  }
  APP_STATE[isSp ? 'srEntryItems' : 'crEntryItems'] = [];
  if (isSp) {
    ['sr-add-good-input', 'sr-add-dmg-input', 'sr-add-def-input', 'sr-add-pend-input'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = '0';
    });
    updateSrDirectPickerVisibility();
  }
  renderReturnEntryTable(kind);
}

async function saveReturnEntry(kind, mode) {
  if (!ensureReturnsSchemaReady()) return;
  const isSp = kind === 'SALESPERSON';
  const prefix = isSp ? 'sr' : 'cr';
  const spId = isSp ? (document.getElementById('sr-salesperson-select')?.value || '') : '';
  const sourceId = document.getElementById(isSp ? 'sr-dispatch-select' : 'cr-invoice-select').value;
  const isDirectSp = isSp && (sourceId === '__DIRECT__' || !sourceId);
  const reason = document.getElementById(`${prefix}-reason-input`).value.trim();
  const notes = document.getElementById(`${prefix}-notes-input`).value.trim();

  if (isSp && !spId) {
    showToast('Select a salesperson first.', 'error');
    return;
  }
  if (!isSp && !sourceId) {
    showToast('Select an original customer invoice first.', 'error');
    return;
  }

  // If user typed quantities in the Direct picker without clicking "+ Add Product" yet, include it automatically
  if (isDirectSp) {
    const pendingProdId = document.getElementById('sr-product-select')?.value || '';
    const pg = Math.max(0, parseInt(document.getElementById('sr-add-good-input')?.value, 10) || 0);
    const pd = Math.max(0, parseInt(document.getElementById('sr-add-dmg-input')?.value, 10) || 0);
    const pdf = Math.max(0, parseInt(document.getElementById('sr-add-def-input')?.value, 10) || 0);
    const pp = Math.max(0, parseInt(document.getElementById('sr-add-pend-input')?.value, 10) || 0);
    if (pendingProdId && (pg + pd + pdf + pp) > 0) {
      addDirectSalespersonReturnItem();
    }
  }

  const items = APP_STATE[isSp ? 'srEntryItems' : 'crEntryItems'] || [];
  if (!reason && mode !== 'DRAFT') {
    showToast('Enter a return reason before submitting or approving.', 'error');
    return;
  }

  const payloadItems = items
    .map(it => ({
      product_id: it.product_id,
      good_qty: Number(it.good_qty || 0),
      damaged_qty: Number(it.damaged_qty || 0),
      defective_qty: Number(it.defective_qty || 0),
      pending_qty: Number(it.pending_qty || 0),
      rejected_qty: 0
    }))
    .filter(x => (x.good_qty + x.damaged_qty + x.defective_qty + x.pending_qty) > 0)
    .map((x, idx) => ({ ...x, line_no: idx + 1 }));

  if (payloadItems.length === 0) {
    showToast('Enter return quantities under Good, Damaged, Defective, or Pending Inspection for at least one product.', 'error');
    return;
  }

  const btnId = mode === 'DRAFT' ? `${prefix}-save-draft-btn` : (mode === 'PENDING_INSPECTION' ? `${prefix}-submit-pending-btn` : `${prefix}-approve-now-btn`);
  const btn = document.getElementById(btnId);
  setButtonBusy(btn, true, 'Saving...');

  try {
    const { data, error } = await APP_STATE.supabase.rpc('rpc_save_return', {
      p_return_type: kind,
      p_source_id: isDirectSp ? null : sourceId,
      p_mode: mode,
      p_reason: reason,
      p_notes: notes,
      p_items: payloadItems,
      p_return_id: APP_STATE.editingReturnId[kind] || null,
      p_actor_name: APP_STATE.profile.full_name || 'Owner',
      p_idempotency_key: generateIdempotencyKey(),
      p_salesperson_id: isSp ? spId : null
    });
    if (error) throw error;
    saveDocItemOrder(data.return_id, payloadItems.map(i => i.product_id));

    resetReturnEntryForm(kind);
    await loadAllData();

    const stockMsg = Number(data.approved_stock_added_qty || 0) > 0
      ? ` Warehouse stock increased by +${formatNumber(data.approved_stock_added_qty)} good units.`
      : ' No warehouse stock changed yet (awaiting approval).';
    showToast(`Return ${data.return_no} saved (${getReturnStatusMeta(data.status).label}).${stockMsg}`, 'success');
    await viewReturnModal(data.return_id);
  } catch (err) {
    const rawMsg = String(err?.message || '');
    if (/chk_returns_source|return_items_original_qty_check|p_salesperson_id|Could not find the function public\.rpc_save_return/i.test(rawMsg)) {
      showToast('Database update needed: Run the updated Salesperson Return SQL (database.sql lines 705-753 & 3450-3886) in Supabase SQL Editor, then try again.', 'error');
    } else {
      showToast(rawMsg || 'Failed to save return.', 'error');
    }
  } finally {
    setButtonBusy(btn, false);
  }
}

async function editDraftReturn(returnId) {
  const ret = APP_STATE.returns.find(r => r.id === returnId);
  if (!ret || ret.status !== 'DRAFT') {
    showToast('Only Draft returns can be edited.', 'warning');
    return;
  }
  const kind = ret.return_type;
  const isSp = kind === 'SALESPERSON';
  const prefix = isSp ? 'sr' : 'cr';
  navigateTo(isSp ? 'salesperson-returns' : 'customer-returns');

  APP_STATE.editingReturnId[kind] = ret.id;
  document.getElementById(`${prefix}-form-title`).textContent = `Editing Draft Return ${ret.return_no}`;
  document.getElementById(`${prefix}-reason-input`).value = ret.reason || '';
  document.getElementById(`${prefix}-notes-input`).value = ret.notes || '';

  if (isSp) {
    document.getElementById('sr-salesperson-select').value = ret.salesperson_id || '';
    populateSalespersonReturnDispatches();
    document.getElementById('sr-dispatch-select').value = ret.salesperson_dispatch_id || '__DIRECT__';
  } else {
    document.getElementById('cr-customer-select').value = ret.customer_id || '';
    populateCustomerReturnInvoices();
    document.getElementById('cr-invoice-select').value = ret.customer_invoice_id || '';
  }

  const draftItems = APP_STATE.returnItems.filter(ri => ri.return_id === ret.id);
  await loadReturnSourceItems(kind, draftItems);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function filterReturnsForHistory(kind) {
  const isSp = kind === 'SALESPERSON';
  const prefix = isSp ? 'sr' : 'cr';
  const search = (document.getElementById(`${prefix}-history-search`)?.value || '').trim().toLowerCase();
  const entityFilter = document.getElementById(isSp ? 'sr-sp-filter' : 'cr-cust-filter')?.value || 'all';
  const prodFilter = document.getElementById(`${prefix}-product-filter`)?.value || 'all';
  const statusFilter = document.getElementById(`${prefix}-status-filter`)?.value || 'all';
  const dateFrom = document.getElementById(`${prefix}-date-from`)?.value || '';
  const dateTo = document.getElementById(`${prefix}-date-to`)?.value || '';

  return APP_STATE.returns.filter(r => {
    if (r.return_type !== kind) return false;
    const d = getColomboDateString(r.return_date);
    if (dateFrom && d < dateFrom) return false;
    if (dateTo && d > dateTo) return false;
    if (statusFilter !== 'all' && r.status !== statusFilter) return false;
    if (isSp && entityFilter !== 'all' && r.salesperson_id !== entityFilter) return false;
    if (!isSp && entityFilter !== 'all' && r.customer_id !== entityFilter) return false;
    if (prodFilter !== 'all') {
      const hasProd = APP_STATE.returnItems.some(ri => ri.return_id === r.id && ri.product_id === prodFilter);
      if (!hasProd) return false;
    }
    if (search) {
      const text = [
        r.return_no, r.dispatch_no_snapshot, r.invoice_no_snapshot,
        r.salesperson_name_snapshot, r.customer_name_snapshot, r.reason
      ].join(' ').toLowerCase();
      const itemText = APP_STATE.returnItems
        .filter(ri => ri.return_id === r.id)
        .map(ri => `${ri.product_name_snapshot} ${ri.product_code_snapshot}`)
        .join(' ')
        .toLowerCase();
      if (!text.includes(search) && !itemText.includes(search)) return false;
    }
    return true;
  });
}

function renderSalespersonReturnsView() {
  populateSalespersonReturnSelectors();
  renderReturnEntryTable('SALESPERSON');
  renderSalespersonReturnHistory();
}

function renderSalespersonReturnHistory() {
  const tbody = document.getElementById('sr-history-tbody');
  if (!tbody) return;
  if (!APP_STATE.returnsSchemaReady) {
    tbody.innerHTML = '<tr><td colspan="12" class="text-center text-muted">Run the updated database.sql in Supabase SQL Editor to enable Returns Management.</td></tr>';
    return;
  }

  const list = filterReturnsForHistory('SALESPERSON');
  if (list.length === 0) {
    tbody.innerHTML = '<tr><td colspan="12" class="text-center text-muted">No salesperson returns match the filters.</td></tr>';
    return;
  }

  tbody.innerHTML = list.map(r => {
    const st = getReturnStatusMeta(r.status);
    const canInspect = r.status === 'DRAFT' || r.status === 'PENDING_INSPECTION' || r.status === 'PARTIALLY_APPROVED';
    const canCancel = r.status !== 'CANCELLED';
    return `
      <tr>
        <td><code>${escapeHtml(r.return_no)}</code></td>
        <td><small>${escapeHtml(formatDateTime(r.return_date))}</small></td>
        <td><strong>${escapeHtml(r.salesperson_name_snapshot || '-')}</strong></td>
        <td><code>${escapeHtml(r.dispatch_no_snapshot || '-')}</code></td>
        <td class="num"><strong>${formatNumber(r.total_returned_qty)}</strong></td>
        <td class="num text-success"><strong>${formatNumber(r.approved_stock_added_qty)}</strong></td>
        <td class="num text-danger">${formatNumber(r.total_damaged_qty)}</td>
        <td class="num text-warning">${formatNumber(r.total_defective_qty)}</td>
        <td class="num">${formatNumber(r.total_pending_qty)}</td>
        <td><small>${escapeHtml(r.reason || '-')}</small></td>
        <td><span class="badge ${st.badge}">${st.label}</span></td>
        <td class="table-actions">
          <button type="button" class="btn btn-sm btn-outline" onclick="viewReturnModal('${r.id}')">View / PDF</button>
          ${canInspect ? `<button type="button" class="btn btn-sm btn-primary" onclick="openReturnInspectionModal('${r.id}')">Inspect</button>` : ''}
          ${r.status === 'DRAFT' ? `<button type="button" class="btn btn-sm btn-ghost" onclick="editDraftReturn('${r.id}')">Edit</button>` : ''}
          ${canCancel ? `<button type="button" class="btn btn-sm btn-outline-danger" onclick="openReturnCancelModal('${r.id}')">Cancel</button>` : ''}
        </td>
      </tr>
    `;
  }).join('');
}

function renderCustomerReturnsView() {
  populateCustomerReturnSelectors();
  renderReturnEntryTable('CUSTOMER');
  renderCustomerReturnHistory();
}

function renderCustomerReturnHistory() {
  const tbody = document.getElementById('cr-history-tbody');
  if (!tbody) return;
  if (!APP_STATE.returnsSchemaReady) {
    tbody.innerHTML = '<tr><td colspan="9" class="text-center text-muted">Run the updated database.sql in Supabase SQL Editor to enable Returns Management.</td></tr>';
    return;
  }

  const list = filterReturnsForHistory('CUSTOMER');
  if (list.length === 0) {
    tbody.innerHTML = '<tr><td colspan="9" class="text-center text-muted">No customer returns match the filters.</td></tr>';
    return;
  }

  tbody.innerHTML = list.map(r => {
    const st = getReturnStatusMeta(r.status);
    const settled = APP_STATE.returnSettlements
      .filter(s => s.return_id === r.id)
      .reduce((acc, s) => acc + Number(s.amount || 0), 0);
    const canInspect = r.status === 'DRAFT' || r.status === 'PENDING_INSPECTION' || r.status === 'PARTIALLY_APPROVED';
    const canSettle = r.status === 'APPROVED' || r.status === 'PARTIALLY_APPROVED';
    const canCancel = r.status !== 'CANCELLED';

    return `
      <tr>
        <td><code>${escapeHtml(r.return_no)}</code></td>
        <td><small>${escapeHtml(formatDateTime(r.return_date))}</small></td>
        <td><strong>${escapeHtml(r.customer_name_snapshot || '-')}</strong></td>
        <td><code>${escapeHtml(r.invoice_no_snapshot || '-')}</code></td>
        <td class="num">${formatNumber(r.total_returned_qty)} / <strong class="text-success">+${formatNumber(r.approved_stock_added_qty)}</strong></td>
        <td class="num"><small>Dmg:${formatNumber(r.total_damaged_qty)} | Def:${formatNumber(r.total_defective_qty)} | Pend:${formatNumber(r.total_pending_qty)}</small></td>
        <td class="num"><strong>${formatCurrency(r.eligible_return_value)}</strong><br><small class="text-muted">Settled: ${formatCurrency(settled)}</small></td>
        <td><span class="badge ${st.badge}">${st.label}</span></td>
        <td class="table-actions">
          <button type="button" class="btn btn-sm btn-outline" onclick="viewReturnModal('${r.id}')">View / PDF</button>
          ${canInspect ? `<button type="button" class="btn btn-sm btn-primary" onclick="openReturnInspectionModal('${r.id}')">Inspect</button>` : ''}
          ${canSettle ? `<button type="button" class="btn btn-sm btn-outline" onclick="openCustomerSettlementModal('${r.id}')">Credit/Refund</button>` : ''}
          ${r.status === 'DRAFT' ? `<button type="button" class="btn btn-sm btn-ghost" onclick="editDraftReturn('${r.id}')">Edit</button>` : ''}
          ${canCancel ? `<button type="button" class="btn btn-sm btn-outline-danger" onclick="openReturnCancelModal('${r.id}')">Cancel</button>` : ''}
        </td>
      </tr>
    `;
  }).join('');
}

async function openReturnInspectionModal(returnId) {
  const ret = APP_STATE.returns.find(r => r.id === returnId);
  if (!ret) return;
  if (ret.status === 'APPROVED' || ret.status === 'REJECTED' || ret.status === 'CANCELLED') {
    showToast(`Return ${ret.return_no} is already finalized (${ret.status}).`, 'warning');
    return;
  }

  const items = APP_STATE.returnItems
    .filter(ri => ri.return_id === ret.id)
    .filter(ri => (ret.status === 'DRAFT' || ret.status === 'PENDING_INSPECTION') ? ri.returned_qty > 0 : ri.pending_qty > 0);

  if (items.length === 0) {
    showToast('No pending items left to inspect on this return.', 'info');
    return;
  }

  const isPartialRes = ret.status === 'PARTIALLY_APPROVED';
  const rowsHtml = items.map((it, idx) => {
    const openQty = isPartialRes ? Number(it.pending_qty) : Number(it.returned_qty);
    // For DRAFT/PENDING_INSPECTION pre-fill planned split; for PARTIALLY_APPROVED default remaining pending to Good
    const defGood = isPartialRes ? openQty : Number(it.good_qty || 0);
    const defDmg = isPartialRes ? 0 : Number(it.damaged_qty || 0);
    const defDef = isPartialRes ? 0 : Number(it.defective_qty || 0);
    const defPend = isPartialRes ? 0 : Number(it.pending_qty || 0);
    const defRej = isPartialRes ? 0 : Number(it.rejected_qty || 0);
    return `
      <tr data-ri-id="${it.id}" data-open-qty="${openQty}">
        <td>
          <strong>${escapeHtml(it.product_name_snapshot)}</strong><br>
          <small class="text-muted">${escapeHtml(it.product_code_snapshot)}</small>
        </td>
        <td class="num"><strong>${formatNumber(openQty)}</strong></td>
        <td class="num"><input type="number" class="insp-input" data-field="good_qty" min="0" max="${openQty}" value="${defGood}" style="max-width:74px;" /></td>
        <td class="num"><input type="number" class="insp-input" data-field="damaged_qty" min="0" max="${openQty}" value="${defDmg}" style="max-width:74px;" /></td>
        <td class="num"><input type="number" class="insp-input" data-field="defective_qty" min="0" max="${openQty}" value="${defDef}" style="max-width:74px;" /></td>
        <td class="num"><input type="number" class="insp-input" data-field="pending_qty" min="0" max="${openQty}" value="${defPend}" style="max-width:74px;" /></td>
        <td class="num"><input type="number" class="insp-input" data-field="rejected_qty" min="0" max="${openQty}" value="${defRej}" style="max-width:74px;" /></td>
        <td class="num"><span id="insp-sum-${idx}" class="badge badge-success">${openQty} / ${openQty}</span></td>
      </tr>
    `;
  }).join('');

  const html = `
    <form id="return-inspect-form">
      <div class="alert alert-info text-sm">
        <div>
          <strong>${isPartialRes ? 'Resolve Pending Inspection Units' : 'Warehouse Inspection & Approval'}</strong> —
          <strong>${escapeHtml(ret.return_no)}</strong> (${ret.return_type === 'SALESPERSON' ? escapeHtml(ret.salesperson_name_snapshot) : escapeHtml(ret.customer_name_snapshot)})<br>
          Only <strong>Good / Resalable</strong> quantities increase Warehouse Available Stock. Damaged, Defective, Pending, and Rejected do not add to available stock.
        </div>
      </div>

      <div class="table-responsive">
        <table class="data-table">
          <thead>
            <tr>
              <th>Product</th>
              <th class="num">${isPartialRes ? 'Pending Open' : 'Returned Qty'}</th>
              <th class="num">Good (IN)</th>
              <th class="num">Damaged</th>
              <th class="num">Defective</th>
              <th class="num">Keep Pending</th>
              <th class="num">Reject</th>
              <th class="num">Check</th>
            </tr>
          </thead>
          <tbody id="insp-tbody">${rowsHtml}</tbody>
        </table>
      </div>

      <div class="form-group mt-1">
        <label for="insp-notes-input">Inspection Remarks / Approver Notes</label>
        <input type="text" id="insp-notes-input" placeholder="e.g. Verified packaging & shelf condition" />
      </div>

      <div class="form-actions">
        <button type="button" class="btn btn-ghost" onclick="closeModal()">Close</button>
        <button type="button" id="insp-reject-all-btn" class="btn btn-outline-danger">Reject Entire Open Qty</button>
        <button type="submit" id="insp-approve-btn" class="btn btn-primary">Confirm Inspection &amp; Update Stock</button>
      </div>
    </form>
  `;

  openModal(`Inspect Return ${ret.return_no}`, html, true);

  const updateRowBadges = () => {
    let allValid = true;
    [...document.querySelectorAll('#insp-tbody tr')].forEach((tr, idx) => {
      const openQty = Number(tr.dataset.openQty || 0);
      const sum = ['good_qty', 'damaged_qty', 'defective_qty', 'pending_qty', 'rejected_qty']
        .reduce((s, f) => s + Math.max(0, parseInt(tr.querySelector(`[data-field="${f}"]`).value, 10) || 0), 0);
      const badge = document.getElementById(`insp-sum-${idx}`);
      if (badge) {
        badge.textContent = `${sum} / ${openQty}`;
        badge.className = `badge ${sum === openQty ? 'badge-success' : 'badge-danger'}`;
      }
      if (sum !== openQty) allValid = false;
    });
    return allValid;
  };

  document.querySelectorAll('.insp-input').forEach(inp => inp.addEventListener('input', updateRowBadges));
  updateRowBadges();

  const submitInspection = async decision => {
    if (decision === 'INSPECT' && !updateRowBadges()) {
      showToast('Each row breakdown must equal the Open Quantity.', 'error');
      return;
    }
    const itemsPayload = decision === 'REJECT_ALL' ? [] : [...document.querySelectorAll('#insp-tbody tr')].map(tr => ({
      return_item_id: tr.dataset.riId,
      good_qty: Math.max(0, parseInt(tr.querySelector('[data-field="good_qty"]').value, 10) || 0),
      damaged_qty: Math.max(0, parseInt(tr.querySelector('[data-field="damaged_qty"]').value, 10) || 0),
      defective_qty: Math.max(0, parseInt(tr.querySelector('[data-field="defective_qty"]').value, 10) || 0),
      pending_qty: Math.max(0, parseInt(tr.querySelector('[data-field="pending_qty"]').value, 10) || 0),
      rejected_qty: Math.max(0, parseInt(tr.querySelector('[data-field="rejected_qty"]').value, 10) || 0)
    }));

    const btn = document.getElementById(decision === 'REJECT_ALL' ? 'insp-reject-all-btn' : 'insp-approve-btn');
    setButtonBusy(btn, true, 'Processing...');
    try {
      const { data, error } = await APP_STATE.supabase.rpc('rpc_inspect_return', {
        p_return_id: ret.id,
        p_items: itemsPayload,
        p_decision: decision,
        p_notes: document.getElementById('insp-notes-input').value.trim(),
        p_actor_name: APP_STATE.profile.full_name || 'Owner',
        p_idempotency_key: generateIdempotencyKey()
      });
      if (error) throw error;
      closeModal();
      await loadAllData();
      const addedTxt = Number(data.good_qty_added || 0) > 0
        ? ` Warehouse stock increased by +${formatNumber(data.good_qty_added)} unit(s).`
        : '';
      showToast(`Inspection saved for ${ret.return_no}: ${getReturnStatusMeta(data.status).label}.${addedTxt}`, 'success');
    } catch (err) {
      showToast(err.message || 'Inspection failed.', 'error');
    } finally {
      setButtonBusy(btn, false);
    }
  };

  document.getElementById('return-inspect-form').addEventListener('submit', e => {
    e.preventDefault();
    submitInspection('INSPECT');
  });
  document.getElementById('insp-reject-all-btn').addEventListener('click', () => {
    if (window.confirm(`Reject all remaining open quantities on return ${ret.return_no}? Zero stock will be added.`)) {
      submitInspection('REJECT_ALL');
    }
  });
}

function openReturnCancelModal(returnId) {
  const ret = APP_STATE.returns.find(r => r.id === returnId);
  if (!ret || ret.status === 'CANCELLED') return;

  const html = `
    <form id="cancel-return-form">
      <div class="alert alert-warning text-sm">
        <div>
          Cancelling <strong>${escapeHtml(ret.return_no)}</strong> will mark it CANCELLED${Number(ret.approved_stock_added_qty) > 0 ? ` and reverse <strong>${formatNumber(ret.approved_stock_added_qty)}</strong> approved good units out of Warehouse Stock` : ''}.
          <br>The return record and audit history remain preserved permanently.
        </div>
      </div>
      <div class="form-group">
        <label for="cancel-ret-reason-input">Mandatory Cancellation Reason *</label>
        <textarea id="cancel-ret-reason-input" rows="3" placeholder="e.g. Incorrect source reference or data entry error" required></textarea>
      </div>
      <div class="form-actions">
        <button type="button" class="btn btn-ghost" onclick="closeModal()">Keep Return</button>
        <button type="submit" id="cancel-ret-submit-btn" class="btn btn-danger">Confirm Cancel Return</button>
      </div>
    </form>
  `;
  openModal(`Cancel Return ${ret.return_no}`, html);

  document.getElementById('cancel-return-form').addEventListener('submit', async e => {
    e.preventDefault();
    const reason = document.getElementById('cancel-ret-reason-input').value.trim();
    if (!reason) return;
    const btn = document.getElementById('cancel-ret-submit-btn');
    setButtonBusy(btn, true, 'Cancelling...');
    try {
      const { data, error } = await APP_STATE.supabase.rpc('rpc_cancel_return', {
        p_return_id: ret.id,
        p_reason: reason,
        p_actor_name: APP_STATE.profile.full_name || 'Owner'
      });
      if (error) throw error;
      closeModal();
      await loadAllData();
      const revMsg = Number(data.reversed_stock_qty || 0) > 0
        ? ` Reversed -${formatNumber(data.reversed_stock_qty)} units from warehouse stock.`
        : '';
      showToast(`Return ${ret.return_no} cancelled.${revMsg}`, 'success');
    } catch (err) {
      showToast(err.message || 'Unable to cancel return.', 'error');
    } finally {
      setButtonBusy(btn, false);
    }
  });
}

function openCustomerSettlementModal(returnId) {
  const ret = APP_STATE.returns.find(r => r.id === returnId);
  if (!ret || ret.return_type !== 'CUSTOMER') return;
  const origInv = APP_STATE.invoices.find(i => i.id === ret.customer_invoice_id);
  const existingSettlements = APP_STATE.returnSettlements.filter(s => s.return_id === ret.id);
  const settledTotal = round2(existingSettlements.reduce((s, x) => s + Number(x.amount || 0), 0));
  const eligibleTotal = round2(ret.eligible_return_value || 0);
  const remainingEligible = Math.max(0, round2(eligibleTotal - settledTotal));

  const html = `
    <div class="alert alert-info text-sm">
      <div>
        <strong>Original Invoice ${escapeHtml(ret.invoice_no_snapshot)}</strong> stays unchanged (Net Payable: <strong>${origInv ? formatCurrency(origInv.final_payable_amount) : '-'}</strong>).<br>
        Eligible Return Value: <strong>${formatCurrency(eligibleTotal)}</strong> | Already Settled: <strong>${formatCurrency(settledTotal)}</strong> | Remaining Eligible: <strong>${formatCurrency(remainingEligible)}</strong>
      </div>
    </div>

    ${existingSettlements.length > 0 ? `
      <div class="table-responsive" style="margin-bottom:12px;">
        <table class="data-table">
          <thead><tr><th>Ref</th><th>Type</th><th>Date</th><th class="num">Amount</th><th>Notes</th></tr></thead>
          <tbody>
            ${existingSettlements.map(s => `
              <tr>
                <td><code>${escapeHtml(s.settlement_no)}</code></td>
                <td><span class="badge badge-navy">${escapeHtml(s.settlement_type.replace('_', ' '))}</span></td>
                <td><small>${escapeHtml(formatDateTime(s.issued_at))}</small></td>
                <td class="num"><strong>${formatCurrency(s.amount)}</strong></td>
                <td><small>${escapeHtml(s.exchange_reference ? `[Exch: ${s.exchange_reference}] ` : '')}${escapeHtml(s.notes || '-')}</small></td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>` : ''}

    <form id="customer-settlement-form">
      <div class="form-row">
        <div class="form-group">
          <label for="settle-type">Settlement Action *</label>
          <select id="settle-type">
            <option value="CREDIT_NOTE">Customer Credit Note (CN)</option>
            <option value="REFUND">Cash / Bank Refund to Customer (RF)</option>
            <option value="EXCHANGE">Product Exchange (EX)</option>
            <option value="NO_REFUND">Return Without Refund (NR)</option>
          </select>
        </div>
        <div class="form-group" id="settle-amt-group">
          <label for="settle-amount">Amount (Max: ${formatCurrency(remainingEligible)})</label>
          <input type="number" id="settle-amount" min="0" max="${remainingEligible}" step="0.01" value="${remainingEligible}" />
        </div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label for="settle-exch-ref">Exchange / Receipt Reference (Optional)</label>
          <input type="text" id="settle-exch-ref" placeholder="e.g. Replacement invoice/dispatch no or bank ref" />
        </div>
        <div class="form-group">
          <label for="settle-notes">Notes</label>
          <input type="text" id="settle-notes" placeholder="Reason or authorization notes" />
        </div>
      </div>
      <div class="form-actions">
        <button type="button" class="btn btn-ghost" onclick="closeModal()">Close</button>
        <button type="submit" id="settle-submit-btn" class="btn btn-primary">Record Settlement</button>
      </div>
    </form>
  `;

  openModal(`Customer Settlement — ${ret.return_no}`, html, true);

  const typeSel = document.getElementById('settle-type');
  const amtInput = document.getElementById('settle-amount');
  const syncSettlementMode = () => {
    const needsAmt = typeSel.value === 'CREDIT_NOTE' || typeSel.value === 'REFUND';
    document.getElementById('settle-amt-group').classList.toggle('hidden', !needsAmt);
    amtInput.required = needsAmt;
    if (!needsAmt) amtInput.value = '0';
    else if (Number(amtInput.value) === 0 && remainingEligible > 0) amtInput.value = String(remainingEligible);
  };
  typeSel.addEventListener('change', syncSettlementMode);
  syncSettlementMode();

  document.getElementById('customer-settlement-form').addEventListener('submit', async e => {
    e.preventDefault();
    const sType = typeSel.value;
    const amt = round2(parseFloat(amtInput.value) || 0);
    if ((sType === 'CREDIT_NOTE' || sType === 'REFUND') && amt <= 0) {
      showToast('Enter an amount greater than 0.', 'error');
      return;
    }
    if ((sType === 'CREDIT_NOTE' || sType === 'REFUND') && amt > remainingEligible) {
      showToast(`Amount cannot exceed remaining eligible return value (${formatCurrency(remainingEligible)}).`, 'error');
      return;
    }

    const btn = document.getElementById('settle-submit-btn');
    setButtonBusy(btn, true, 'Recording...');
    try {
      const { data, error } = await APP_STATE.supabase.rpc('rpc_record_customer_return_settlement', {
        p_return_id: ret.id,
        p_settlement_type: sType,
        p_amount: amt,
        p_exchange_reference: document.getElementById('settle-exch-ref').value.trim(),
        p_notes: document.getElementById('settle-notes').value.trim(),
        p_actor_name: APP_STATE.profile.full_name || 'Owner',
        p_idempotency_key: generateIdempotencyKey()
      });
      if (error) throw error;
      closeModal();
      await loadAllData();
      showToast(`Settlement ${data.settlement_no} recorded for ${ret.return_no}.`, 'success');
    } catch (err) {
      showToast(err.message || 'Failed to record settlement.', 'error');
    } finally {
      setButtonBusy(btn, false);
    }
  });
}

async function fetchReturnBundle(returnId) {
  const [retRes, itemsRes, appRes, setRes] = await Promise.all([
    APP_STATE.supabase.from('returns').select('*').eq('id', returnId).single(),
    APP_STATE.supabase.from('return_items').select('*').eq('return_id', returnId),
    APP_STATE.supabase.from('return_approvals').select('*').eq('return_id', returnId).order('acted_at', { ascending: false }),
    APP_STATE.supabase.from('customer_return_settlements').select('*').eq('return_id', returnId).order('issued_at', { ascending: false })
  ]);
  if (retRes.error) throw retRes.error;
  if (itemsRes.error) throw itemsRes.error;
  return {
    ret: retRes.data,
    items: sortFetchedLineItems(returnId, itemsRes.data || []),
    approvals: appRes.data || [],
    settlements: setRes.data || []
  };
}

function buildReturnNoteHtml(bundle) {
  const { ret, items, settlements } = bundle;
  const co = APP_STATE.company;
  const logoHtml = co.logo_data_url ? `<img src="${co.logo_data_url}" alt="Logo" class="inv-logo" />` : '';
  const isSp = ret.return_type === 'SALESPERSON';
  const st = getReturnStatusMeta(ret.status);

  return `
    <div class="invoice-preview-box">
      <div class="inv-header">
        <div class="inv-company-block">
          ${logoHtml}
          <div>
            <h1 class="inv-company-name">${escapeHtml(co.company_name)}</h1>
            <div class="inv-company-meta">${escapeHtml(co.address)}</div>
            <div class="inv-company-meta">Tel: ${escapeHtml(co.phone_numbers)}</div>
          </div>
        </div>
        <div class="inv-doc-title">
          <h2>${isSp ? 'SALESPERSON RETURN NOTE' : 'CUSTOMER RETURN NOTE'}</h2>
          <div><strong>${escapeHtml(ret.return_no)}</strong></div>
          <div class="text-sm text-muted">${escapeHtml(formatDateTime(ret.return_date))}</div>
          <div class="mt-half"><span class="badge ${st.badge}">${st.label}</span></div>
        </div>
      </div>

      <div class="inv-meta-grid">
        <div class="inv-meta-card">
          ${isSp
            ? `<strong>Salesperson:</strong> <span class="doc-party-name">${escapeHtml(ret.salesperson_name_snapshot)}</span> (${escapeHtml(ret.salesperson_code_snapshot)})<br><strong>Original Dispatch:</strong> ${escapeHtml(ret.dispatch_no_snapshot)}<br><strong>Contact:</strong> ${escapeHtml(ret.salesperson_contact_snapshot || '-')}`
            : `<strong>Customer:</strong> <span class="doc-party-name">${escapeHtml(ret.customer_name_snapshot)}</span> (${escapeHtml(ret.customer_code_snapshot)})<br><strong>Original Invoice:</strong> ${escapeHtml(ret.invoice_no_snapshot)}<br><strong>Tel:</strong> ${escapeHtml(ret.customer_telephone_snapshot || '-')}`
          }
        </div>
        <div class="inv-meta-card">
          <strong>Reason:</strong> ${escapeHtml(ret.reason || '-')}<br>
          <strong>Warehouse Approved Stock IN:</strong> +${formatNumber(ret.approved_stock_added_qty)} units<br>
          <strong>Created / Approved By:</strong> ${escapeHtml(ret.created_by_name || 'Owner')}${ret.approved_by_name ? ` / ${escapeHtml(ret.approved_by_name)} (${escapeHtml(formatDateTime(ret.approved_at))})` : ''}
        </div>
      </div>

      ${ret.status === 'CANCELLED' ? `
        <div class="alert alert-danger text-sm">
          <div><strong>Return Cancelled on ${escapeHtml(formatDateTime(ret.cancelled_at))}</strong> — Reason: ${escapeHtml(ret.cancellation_reason || '-')} (Reversed Stock OUT: -${formatNumber(ret.reversed_stock_qty)})</div>
        </div>` : ''}

      <table class="data-table">
        <thead>
          <tr>
            <th>#</th>
            <th>Product</th>
            <th class="num">Orig</th>
            <th class="num">Ret</th>
            <th class="num">Good (IN)</th>
            <th class="num">Dmg</th>
            <th class="num">Def</th>
            <th class="num">Pend</th>
            <th class="num">Rej</th>
            ${isSp ? '' : '<th class="num">Net Value</th>'}
          </tr>
        </thead>
        <tbody>
          ${items.map((it, idx) => `
            <tr>
              <td>${idx + 1}</td>
              <td><strong>${escapeHtml(it.product_name_snapshot)}</strong><br><small class="text-muted">${escapeHtml(it.product_code_snapshot)}</small></td>
              <td class="num">${Number(it.original_qty || 0) > 0 ? formatNumber(it.original_qty) : '-'}</td>
              <td class="num"><strong>${formatNumber(it.returned_qty)}</strong></td>
              <td class="num text-success"><strong>${formatNumber(it.approved_good_qty)}</strong></td>
              <td class="num text-danger">${formatNumber(it.damaged_qty)}</td>
              <td class="num text-warning">${formatNumber(it.defective_qty)}</td>
              <td class="num">${formatNumber(it.pending_qty)}</td>
              <td class="num">${formatNumber(it.rejected_qty)}</td>
              ${isSp ? '' : `<td class="num"><strong>${formatCurrency(it.eligible_line_value)}</strong></td>`}
            </tr>
          `).join('')}
        </tbody>
      </table>

      ${(!isSp && settlements.length > 0) ? `
        <div class="mt-1">
          <strong>Customer Settlements / Credit Notes (Original Invoice ${escapeHtml(ret.invoice_no_snapshot)} Unchanged):</strong>
          <table class="data-table mt-half">
            <thead><tr><th>Ref</th><th>Type</th><th>Date</th><th class="num">Amount</th><th>Notes</th></tr></thead>
            <tbody>
              ${settlements.map(s => `
                <tr>
                  <td><code>${escapeHtml(s.settlement_no)}</code></td>
                  <td>${escapeHtml(s.settlement_type)}</td>
                  <td><small>${escapeHtml(formatDateTime(s.issued_at))}</small></td>
                  <td class="num"><strong>${formatCurrency(s.amount)}</strong></td>
                  <td>${escapeHtml(s.exchange_reference ? `[${s.exchange_reference}] ` : '')}${escapeHtml(s.notes || '-')}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>` : ''}

      <div class="inv-signatures">
        <div class="sig-line">${isSp ? 'Salesperson Signature' : 'Customer Signature'}</div>
        <div class="sig-line">Warehouse / Authorized Signature — ${escapeHtml(co.company_name)}</div>
      </div>
      <div class="doc-footer-note">${escapeHtml(co.company_name)} &bull; ${escapeHtml(co.address)} &bull; Tel: ${escapeHtml(co.phone_numbers)}</div>
    </div>
  `;
}

async function viewReturnModal(returnId) {
  try {
    const bundle = await fetchReturnBundle(returnId);
    const { ret } = bundle;
    const canInspect = ret.status === 'DRAFT' || ret.status === 'PENDING_INSPECTION' || ret.status === 'PARTIALLY_APPROVED';
    const canSettle = ret.return_type === 'CUSTOMER' && (ret.status === 'APPROVED' || ret.status === 'PARTIALLY_APPROVED');
    const html = `
      <div class="toolbar" style="margin-bottom:12px;">
        <div class="toolbar-actions">
          <button type="button" class="btn btn-primary btn-sm" onclick="downloadReturnPdf('${ret.id}')">Download A4 PDF</button>
          <button type="button" class="btn btn-outline btn-sm" onclick="printReturnNote('${ret.id}')">Print Note</button>
          ${canInspect ? `<button type="button" class="btn btn-warning btn-sm" onclick="openReturnInspectionModal('${ret.id}')">Inspect / Approve</button>` : ''}
          ${canSettle ? `<button type="button" class="btn btn-outline btn-sm" onclick="openCustomerSettlementModal('${ret.id}')">Credit / Refund</button>` : ''}
          ${ret.status !== 'CANCELLED' ? `<button type="button" class="btn btn-outline-danger btn-sm" onclick="openReturnCancelModal('${ret.id}')">Cancel Return</button>` : ''}
        </div>
      </div>
      ${buildReturnNoteHtml(bundle)}
    `;
    openModal(`Return Note ${ret.return_no}`, html, true);
  } catch (err) {
    showToast(err.message || 'Unable to load return note.', 'error');
  }
}

async function printReturnNote(returnId) {
  try {
    const bundle = await fetchReturnBundle(returnId);
    triggerWindowPrint(buildReturnNoteHtml(bundle), 'a4');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function downloadReturnPdf(returnId) {
  try {
    const { ret, items, settlements } = await fetchReturnBundle(returnId);
    const doc = createAtasoJsPdf({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const isSp = ret.return_type === 'SALESPERSON';

    const { marginX, pageW, navy, nextY } = createExecutivePdfHeader(doc, {
      docTitle: isSp ? 'SALESPERSON RETURN NOTE' : 'CUSTOMER RETURN NOTE',
      docNo: `${ret.return_no} (${getReturnStatusMeta(ret.status).label})`,
      dateStr: formatDateTime(ret.return_date)
    });

    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.25);
    doc.roundedRect(marginX, nextY, pageW - marginX * 2, 18.0, 1.2, 1.2, 'FD');
    doc.setTextColor(22, 32, 51);
    const partyLbl = isSp ? 'Salesperson: ' : 'Customer: ';
    const partyVal = isSp
      ? `${ret.salesperson_name_snapshot} (${ret.salesperson_code_snapshot})   |   Ref: ${ret.dispatch_no_snapshot}`
      : `${ret.customer_name_snapshot} (${ret.customer_code_snapshot})   |   Orig Invoice: ${ret.invoice_no_snapshot}`;
    doc.setFontSize(9.0);
    doc.setFont('helvetica', 'bold');
    doc.text(partyLbl, marginX + 3, nextY + 5.2);
    const lblW = doc.getTextWidth(partyLbl);
    doc.setFontSize(10.2);
    doc.setFont('helvetica', 'normal');
    doc.text(partyVal, marginX + 3 + lblW, nextY + 5.2);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.text(`Reason: ${ret.reason || '-'}`, marginX + 3, nextY + 10.2);
    doc.text(`Approved Good (Stock IN): +${formatNumber(ret.approved_stock_added_qty)} pcs   |   Approved By: ${ret.approved_by_name || '-'}`, marginX + 3, nextY + 15.0);

    const head = isSp
      ? [['#', 'Code', 'Product', 'Orig', 'Ret', 'Good', 'Dmg', 'Def', 'Pend', 'Rej']]
      : [['#', 'Code', 'Product', 'Orig', 'Ret', 'Good', 'Dmg', 'Def', 'Pend', 'Value']];

    const body = items.map((it, idx) => isSp
      ? [idx + 1, it.product_code_snapshot, it.product_name_snapshot, Number(it.original_qty || 0) > 0 ? it.original_qty : '-', it.returned_qty, it.approved_good_qty, it.damaged_qty, it.defective_qty, it.pending_qty, it.rejected_qty]
      : [idx + 1, it.product_code_snapshot, it.product_name_snapshot, it.original_qty, it.returned_qty, it.approved_good_qty, it.damaged_qty, it.defective_qty, it.pending_qty, formatCurrency(it.eligible_line_value)]
    );

    doc.autoTable({
      startY: nextY + 20.5,
      head,
      body,
      theme: 'grid',
      headStyles: { fillColor: [241, 245, 249], textColor: navy, lineColor: [148, 163, 184], lineWidth: 0.25, fontStyle: 'bold', fontSize: 7.5, cellPadding: { top: 1.4, right: 1.4, bottom: 1.4, left: 1.4 } },
      bodyStyles: { fontSize: 7.5, textColor: [22, 32, 51], lineColor: [203, 213, 225], lineWidth: 0.2, cellPadding: { top: 1.2, right: 1.4, bottom: 1.2, left: 1.4 } },
      alternateRowStyles: { fillColor: [250, 251, 253] },
      didParseCell: createA4ItemFontHook([2, 3, 4, 5, 6, 7, 8, 9], 8.6),
      margin: { left: marginX, right: marginX, bottom: 15 }
    });

    let y = doc.lastAutoTable.finalY + 5;
    if (!isSp) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.8);
      doc.setTextColor(...navy);
      doc.text(`Eligible Return Value: ${formatCurrency(ret.eligible_return_value)}`, pageW - marginX, y, { align: 'right' });
      y += 4;
      if (settlements.length > 0) {
        doc.autoTable({
          startY: y,
          head: [['Settlement Ref', 'Type', 'Date', 'Amount', 'Notes']],
          body: settlements.map(s => [
            s.settlement_no, s.settlement_type, formatDateTime(s.issued_at), formatCurrency(s.amount),
            `${s.exchange_reference ? `[${s.exchange_reference}] ` : ''}${s.notes || '-'}`
          ]),
          theme: 'grid',
          headStyles: { fillColor: [241, 245, 249], textColor: navy, lineColor: [148, 163, 184], lineWidth: 0.25, fontStyle: 'bold', fontSize: 7.5, cellPadding: 1.4 },
          bodyStyles: { fontSize: 7.5, lineColor: [203, 213, 225], lineWidth: 0.2, cellPadding: 1.2 },
          alternateRowStyles: { fillColor: [250, 251, 253] },
          margin: { left: marginX, right: marginX, bottom: 15 }
        });
        y = doc.lastAutoTable.finalY + 4;
      }
    }

    drawPdfSignaturesAndFooters(doc, {
      leftLabel: isSp ? 'Salesperson Signature' : 'Customer Signature',
      rightLabel: 'Warehouse / Authorized',
      startAfterY: y
    });

    doc.save(`${ret.return_no}.pdf`);
  } catch (err) {
    showToast(err.message || 'Failed to generate return note PDF.', 'error');
  }
}

// ----------------------------------------------------------------------------
// 16. REPORTS ENGINE (ALL INVENTORY, DISPATCH, BILLING & RETURNS REPORTS)
// ----------------------------------------------------------------------------
function generateReport() {
  const type = document.getElementById('rep-type-select').value;
  const filters = {
    dateFrom: document.getElementById('rep-date-from').value,
    dateTo: document.getElementById('rep-date-to').value,
    catId: document.getElementById('rep-category-filter').value,
    prodId: document.getElementById('rep-product-filter').value,
    custId: document.getElementById('rep-customer-filter').value,
    spId: document.getElementById('rep-salesperson-filter').value,
    retStatus: document.getElementById('rep-return-status-filter')?.value || 'all'
  };

  const report = buildReportData(type, filters);
  APP_STATE.lastReport = report;

  document.getElementById('rep-result-title').textContent = report.title;
  document.getElementById('rep-result-meta').textContent = `${report.rows.length} record(s) — Generated ${formatDateTime(new Date().toISOString())}`;

  document.getElementById('rep-summary-strip').innerHTML = report.summary.map(s =>
    `<div class="rep-stat">${escapeHtml(s.label)}<strong>${escapeHtml(s.value)}</strong></div>`
  ).join('');

  document.getElementById('rep-thead').innerHTML = `<tr>${report.headers.map(h => `<th>${escapeHtml(h)}</th>`).join('')}</tr>`;

  const tbody = document.getElementById('rep-tbody');
  if (report.rows.length === 0) {
    tbody.innerHTML = `<tr><td colspan="${report.headers.length}" class="text-center text-muted">No records match the selected filters.</td></tr>`;
  } else {
    tbody.innerHTML = report.rows.map(row =>
      `<tr>${row.map(cell => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`
    ).join('');
  }
}

function buildReportData(type, f) {
  const filterProducts = () => APP_STATE.products.filter(p =>
    (f.catId === 'all' || p.category_id === f.catId) &&
    (f.prodId === 'all' || p.id === f.prodId)
  );
  const inDateRange = iso => {
    const d = getColomboDateString(iso);
    return (!f.dateFrom || d >= f.dateFrom) && (!f.dateTo || d <= f.dateTo);
  };

  switch (type) {
    case 'current_stock': {
      const list = filterProducts();
      const totalUnits = list.reduce((s, p) => s + Number(p.current_stock), 0);
      return {
        title: 'Current Stock Report',
        headers: ['Product ID', 'Product Name', 'Category', 'Retail Price', 'Opening', 'Available Stock', 'Min Stock', 'Status'],
        rows: list.map(p => [
          p.product_code, p.name, getCategoryName(p.category_id),
          p.retail_price !== null ? formatCurrency(p.retail_price) : '-',
          String(p.opening_stock), String(p.current_stock), String(p.minimum_stock),
          getStockStatus(p).label
        ]),
        summary: [
          { label: 'Total SKUs', value: formatNumber(list.length) },
          { label: 'Total Available Units', value: formatNumber(totalUnits) }
        ]
      };
    }

    case 'category_stock': {
      const cats = APP_STATE.categories.filter(c => f.catId === 'all' || c.id === f.catId);
      const rows = cats.map(c => {
        const prods = APP_STATE.products.filter(p => p.category_id === c.id && p.is_active);
        const units = prods.reduce((s, p) => s + Number(p.current_stock), 0);
        const low = prods.filter(p => Number(p.current_stock) > 0 && Number(p.current_stock) <= Number(p.minimum_stock)).length;
        const out = prods.filter(p => Number(p.current_stock) <= 0).length;
        return [c.name, String(prods.length), String(units), String(low), String(out)];
      });
      return {
        title: 'Category-wise Stock Report',
        headers: ['Category', 'Active Products', 'Total Available Units', 'Low-Stock SKUs', 'Out-of-Stock SKUs'],
        rows,
        summary: [
          { label: 'Categories', value: formatNumber(cats.length) },
          { label: 'Grand Total Units', value: formatNumber(rows.reduce((s, r) => s + Number(r[2]), 0)) }
        ]
      };
    }

    case 'low_stock': {
      const list = filterProducts().filter(p => p.is_active && Number(p.current_stock) > 0 && Number(p.current_stock) <= Number(p.minimum_stock));
      return {
        title: 'Low-Stock Report',
        headers: ['Product ID', 'Product Name', 'Category', 'Retail Price', 'Available Stock', 'Min Stock', 'Shortfall'],
        rows: list.map(p => [
          p.product_code, p.name, getCategoryName(p.category_id),
          p.retail_price !== null ? formatCurrency(p.retail_price) : '-',
          String(p.current_stock), String(p.minimum_stock), String(Math.max(0, p.minimum_stock - p.current_stock))
        ]),
        summary: [{ label: 'Low-Stock Items', value: formatNumber(list.length) }]
      };
    }

    case 'out_of_stock': {
      const list = filterProducts().filter(p => p.is_active && p.opening_stock_entered && Number(p.current_stock) <= 0);
      return {
        title: 'Out-of-Stock Report',
        headers: ['Product ID', 'Product Name', 'Category', 'Retail Price', 'Available Stock', 'Min Stock'],
        rows: list.map(p => [
          p.product_code, p.name, getCategoryName(p.category_id),
          p.retail_price !== null ? formatCurrency(p.retail_price) : '-',
          '0', String(p.minimum_stock)
        ]),
        summary: [{ label: 'Out-of-Stock Items', value: formatNumber(list.length) }]
      };
    }

    case 'factory_dispatch': {
      const list = APP_STATE.factoryDispatches.filter(d => inDateRange(d.dispatch_date));
      const totalUnits = list.reduce((s, d) => s + Number(d.total_quantity), 0);
      return {
        title: 'Factory Dispatch Report (Goods IN to Warehouse)',
        headers: ['Dispatch Ref', 'Date/Time', 'Receiving Warehouse', 'Vehicle No', 'Stock IN Qty (+)', 'Notes'],
        rows: list.map(d => [d.dispatch_no, formatDateTime(d.dispatch_date), d.destination || 'Main Warehouse', d.vehicle_no || '-', '+' + String(d.total_quantity), d.notes || '-']),
        summary: [
          { label: 'Factory Dispatches', value: formatNumber(list.length) },
          { label: 'Total Warehouse Stock IN (+)', value: formatNumber(totalUnits) }
        ]
      };
    }

    case 'customer_invoice': {
      const list = APP_STATE.invoices.filter(i =>
        inDateRange(i.invoice_date) &&
        (f.custId === 'all' || i.customer_id === f.custId)
      );
      const finalized = list.filter(i => i.status === 'FINALIZED');
      const totalNet = finalized.reduce((s, i) => s + Number(i.final_payable_amount), 0);
      return {
        title: 'Customer Invoice Report',
        headers: ['Invoice No', 'Date/Time', 'Customer', 'Retail Total', 'First Disc (25%)', 'Add. Disc', 'Final Payable', 'Status'],
        rows: list.map(i => [
          i.invoice_no, formatDateTime(i.invoice_date), `${i.customer_name_snapshot} (${i.customer_code_snapshot})`,
          formatCurrency(i.original_retail_total), formatCurrency(i.first_discount_amount),
          `${Number(i.additional_discount_pct)}% (${formatCurrency(i.additional_discount_amount)})`,
          formatCurrency(i.final_payable_amount), i.status
        ]),
        summary: [
          { label: 'Total Invoices', value: formatNumber(list.length) },
          { label: 'Finalized Revenue', value: formatCurrency(totalNet) }
        ]
      };
    }

    case 'cancelled_invoice': {
      const list = APP_STATE.invoices.filter(i =>
        i.status === 'CANCELLED' &&
        inDateRange(i.invoice_date) &&
        (f.custId === 'all' || i.customer_id === f.custId)
      );
      return {
        title: 'Cancelled Invoice Report',
        headers: ['Invoice No', 'Original Date', 'Customer', 'Final Payable', 'Cancelled At', 'Cancellation Reason'],
        rows: list.map(i => [
          i.invoice_no, formatDateTime(i.invoice_date), i.customer_name_snapshot,
          formatCurrency(i.final_payable_amount), formatDateTime(i.cancelled_at), i.cancellation_reason || '-'
        ]),
        summary: [{ label: 'Cancelled Invoices', value: formatNumber(list.length) }]
      };
    }

    case 'salesperson_dispatch': {
      const list = APP_STATE.salespersonDispatches.filter(d =>
        inDateRange(d.dispatch_date) &&
        (f.spId === 'all' || d.salesperson_id === f.spId)
      );
      const activeList = list.filter(d => d.status !== 'CANCELLED');
      const totalUnits = activeList.reduce((s, d) => s + Number(d.total_quantity || 0), 0);
      const totalAmount = round2(activeList.reduce((s, d) => s + Number(d.total_dispatch_amount || 0), 0));
      return {
        title: 'Salesperson Dispatch & Purchased Account Report',
        headers: ['Reference No', 'Source', 'Date/Time', 'Salesperson', 'Total Pcs', 'Dispatch Amount (Rs.)', 'Status', 'Notes'],
        rows: list.map(d => [
          d.dispatch_no,
          d.dispatch_source === 'CUSTOMER_INVOICE' ? `Auto (${d.source_invoice_no || 'Invoice'})` : 'Manual Van',
          formatDateTime(d.dispatch_date),
          `${d.salesperson_name_snapshot} (${d.salesperson_code_snapshot})`,
          String(d.total_quantity),
          formatCurrency(d.total_dispatch_amount || 0),
          d.status || 'ACTIVE',
          d.notes || '-'
        ]),
        summary: [
          { label: 'Active Dispatch Notes', value: formatNumber(activeList.length) },
          { label: 'Total Units Issued', value: formatNumber(totalUnits) },
          { label: 'Purchased Account Total (Cost x Pcs)', value: formatCurrency(totalAmount) }
        ]
      };
    }

    case 'salesperson_sales': {
      const itemsByInv = {};
      for (const ii of APP_STATE.invoiceItems) {
        if (!itemsByInv[ii.invoice_id]) itemsByInv[ii.invoice_id] = [];
        itemsByInv[ii.invoice_id].push(ii);
      }
      const list = APP_STATE.invoices.filter(i =>
        inDateRange(i.invoice_date) &&
        (f.spId === 'all' ? Boolean(i.salesperson_id) : i.salesperson_id === f.spId) &&
        (f.custId === 'all' || i.customer_id === f.custId)
      );
      const fin = list.filter(i => i.status === 'FINALIZED');
      const totGross = round2(fin.reduce((s, i) => s + Number(i.original_retail_total || 0), 0));
      const totDisc = round2(fin.reduce((s, i) => s + Number(i.first_discount_amount || 0) + Number(i.additional_discount_amount || 0), 0));
      const totNet = round2(fin.reduce((s, i) => s + Number(i.final_payable_amount || 0), 0));
      const totPcs = fin.reduce((s, i) => s + Number(i.total_quantity || 0), 0);
      const totBoxes = fin.reduce((s, i) => s + Number(i.total_full_boxes || 0), 0);

      return {
        title: 'Salesperson Sales Report (Linked Customer Invoices)',
        headers: ['Invoice No', 'Invoice Date', 'Salesperson', 'Customer', 'Products Sold', 'Boxes + Loose', 'Total Pcs', 'Gross Sales', 'Discounts', 'Net Sales', 'Status'],
        rows: list.map(i => {
          const iItems = itemsByInv[i.id] || [];
          const prodList = iItems.map(x => `${x.product_name_snapshot} (${x.quantity})`).join(', ') || '-';
          const discAmt = round2(Number(i.first_discount_amount || 0) + Number(i.additional_discount_amount || 0));
          return [
            i.invoice_no,
            formatDateTime(i.invoice_date),
            `${i.salesperson_name_snapshot || '-'} (${i.salesperson_code_snapshot || '-'})`,
            `${i.customer_name_snapshot} (${i.customer_code_snapshot})`,
            prodList,
            `${i.total_full_boxes || 0}B + ${i.total_loose_pieces || 0}`,
            String(i.total_quantity || 0),
            formatCurrency(i.original_retail_total),
            formatCurrency(discAmt),
            formatCurrency(i.final_payable_amount),
            i.status
          ];
        }),
        summary: [
          { label: 'Finalized Invoices', value: formatNumber(fin.length) },
          { label: 'Total Boxes / Pcs', value: `${formatNumber(totBoxes)}B / ${formatNumber(totPcs)} pcs` },
          { label: 'Gross Sales', value: formatCurrency(totGross) },
          { label: 'Total Discounts', value: formatCurrency(totDisc) },
          { label: 'Net Sales', value: formatCurrency(totNet) }
        ]
      };
    }

    case 'salesperson_customer_sales': {
      const grp = {};
      const relevantCustomers = APP_STATE.customers.filter(c =>
        c.assigned_salesperson_id &&
        (f.spId === 'all' || c.assigned_salesperson_id === f.spId) &&
        (f.custId === 'all' || c.id === f.custId)
      );
      for (const c of relevantCustomers) {
        const sp = getSalespersonById(c.assigned_salesperson_id);
        const key = `${c.assigned_salesperson_id}:${c.id}`;
        grp[key] = {
          spLabel: sp ? `${sp.name} (${sp.salesperson_code})` : '-',
          custLabel: `${c.name} (${c.customer_code})`,
          invoices: 0, boxes: 0, loose: 0, pcs: 0, gross: 0, disc: 0, net: 0
        };
      }
      for (const i of APP_STATE.invoices) {
        if (i.status !== 'FINALIZED' || !i.salesperson_id) continue;
        if (!inDateRange(i.invoice_date)) continue;
        if (f.spId !== 'all' && i.salesperson_id !== f.spId) continue;
        if (f.custId !== 'all' && i.customer_id !== f.custId) continue;
        const key = `${i.salesperson_id}:${i.customer_id || i.customer_code_snapshot}`;
        if (!grp[key]) {
          grp[key] = {
            spLabel: `${i.salesperson_name_snapshot || '-'} (${i.salesperson_code_snapshot || '-'})`,
            custLabel: `${i.customer_name_snapshot} (${i.customer_code_snapshot})`,
            invoices: 0, boxes: 0, loose: 0, pcs: 0, gross: 0, disc: 0, net: 0
          };
        }
        grp[key].invoices += 1;
        grp[key].boxes += Number(i.total_full_boxes || 0);
        grp[key].loose += Number(i.total_loose_pieces || 0);
        grp[key].pcs += Number(i.total_quantity || 0);
        grp[key].gross = round2(grp[key].gross + Number(i.original_retail_total || 0));
        grp[key].disc = round2(grp[key].disc + Number(i.first_discount_amount || 0) + Number(i.additional_discount_amount || 0));
        grp[key].net = round2(grp[key].net + Number(i.final_payable_amount || 0));
      }
      const list = Object.values(grp);
      return {
        title: 'Salesperson Customer-wise Sales Report',
        headers: ['Salesperson', 'Customer', 'Finalized Invoices', 'Boxes + Loose', 'Total Pcs', 'Gross Sales', 'Discounts', 'Net Sales'],
        rows: list.map(x => [
          x.spLabel, x.custLabel, String(x.invoices), `${x.boxes}B + ${x.loose}`,
          String(x.pcs), formatCurrency(x.gross), formatCurrency(x.disc), formatCurrency(x.net)
        ]),
        summary: [
          { label: 'Customers', value: formatNumber(list.length) },
          { label: 'Total Invoices', value: formatNumber(list.reduce((s, x) => s + x.invoices, 0)) },
          { label: 'Total Pieces Sold', value: formatNumber(list.reduce((s, x) => s + x.pcs, 0)) },
          { label: 'Total Net Sales', value: formatCurrency(round2(list.reduce((s, x) => s + x.net, 0))) }
        ]
      };
    }

    case 'salesperson_stock': {
      const list = APP_STATE.salespersonStock.filter(st => {
        if (Number(st.available_quantity || 0) <= 0) return false;
        if (f.spId !== 'all' && st.salesperson_id !== f.spId) return false;
        const p = getProductById(st.product_id);
        if (f.prodId !== 'all' && st.product_id !== f.prodId) return false;
        if (f.catId !== 'all' && (!p || p.category_id !== f.catId)) return false;
        return true;
      });
      const totPcs = list.reduce((s, r) => s + Number(r.available_quantity || 0), 0);
      return {
        title: 'Salesperson Held Stock Report',
        headers: ['Salesperson', 'Product ID', 'Product Name', 'Category', 'Boxes + Loose', 'Held Pieces'],
        rows: list.map(r => {
          const sp = getSalespersonById(r.salesperson_id);
          const p = getProductById(r.product_id);
          const pack = computePackingBreakdown(r.available_quantity, p ? p.units_per_box : null);
          return [
            sp ? `${sp.name} (${sp.salesperson_code})` : '-',
            p ? p.product_code : '-',
            p ? p.name : '-',
            p ? getCategoryName(p.category_id) : '-',
            formatPackingShort(pack.fullBoxes, pack.loosePieces, pack.unitsPerBox),
            String(r.available_quantity)
          ];
        }),
        summary: [
          { label: 'Held Stock Lines', value: formatNumber(list.length) },
          { label: 'Total Held Pieces', value: formatNumber(totPcs) }
        ]
      };
    }

    case 'salesperson_returns': {
      const list = APP_STATE.returns.filter(r =>
        r.return_type === 'SALESPERSON' &&
        inDateRange(r.return_date) &&
        (f.spId === 'all' || r.salesperson_id === f.spId) &&
        (f.retStatus === 'all' || r.status === f.retStatus)
      );
      const totGood = list.filter(r => r.status !== 'CANCELLED').reduce((s, r) => s + Number(r.approved_stock_added_qty || 0), 0);
      return {
        title: 'Salesperson Returns Report',
        headers: ['Return Ref', 'Date/Time', 'Salesperson', 'Orig Dispatch', 'Returned', 'Good (IN)', 'Dmg', 'Def', 'Pend', 'Rej', 'Status', 'Reason'],
        rows: list.map(r => [
          r.return_no, formatDateTime(r.return_date), `${r.salesperson_name_snapshot} (${r.salesperson_code_snapshot})`,
          r.dispatch_no_snapshot, String(r.total_returned_qty), String(r.approved_stock_added_qty),
          String(r.total_damaged_qty), String(r.total_defective_qty), String(r.total_pending_qty),
          String(r.total_rejected_qty), getReturnStatusMeta(r.status).label, r.reason || '-'
        ]),
        summary: [
          { label: 'Salesperson Returns', value: formatNumber(list.length) },
          { label: 'Total Good Stock IN (+)', value: '+' + formatNumber(totGood) }
        ]
      };
    }

    case 'customer_returns': {
      const list = APP_STATE.returns.filter(r =>
        r.return_type === 'CUSTOMER' &&
        inDateRange(r.return_date) &&
        (f.custId === 'all' || r.customer_id === f.custId) &&
        (f.retStatus === 'all' || r.status === f.retStatus)
      );
      const totGood = list.filter(r => r.status !== 'CANCELLED').reduce((s, r) => s + Number(r.approved_stock_added_qty || 0), 0);
      const totVal = list.filter(r => r.status !== 'CANCELLED').reduce((s, r) => s + Number(r.eligible_return_value || 0), 0);
      return {
        title: 'Customer Returns Report',
        headers: ['Return Ref', 'Date/Time', 'Customer', 'Orig Invoice', 'Returned', 'Good (IN)', 'Dmg', 'Def', 'Pend', 'Eligible Value', 'Status', 'Reason'],
        rows: list.map(r => [
          r.return_no, formatDateTime(r.return_date), `${r.customer_name_snapshot} (${r.customer_code_snapshot})`,
          r.invoice_no_snapshot, String(r.total_returned_qty), String(r.approved_stock_added_qty),
          String(r.total_damaged_qty), String(r.total_defective_qty), String(r.total_pending_qty),
          formatCurrency(r.eligible_return_value), getReturnStatusMeta(r.status).label, r.reason || '-'
        ]),
        summary: [
          { label: 'Customer Returns', value: formatNumber(list.length) },
          { label: 'Total Good Stock IN (+)', value: '+' + formatNumber(totGood) },
          { label: 'Eligible Return Value', value: formatCurrency(totVal) }
        ]
      };
    }

    case 'product_returns': {
      const retMap = Object.fromEntries(APP_STATE.returns.map(r => [r.id, r]));
      const byProd = {};
      for (const ri of APP_STATE.returnItems) {
        const r = retMap[ri.return_id];
        if (!r || !inDateRange(r.return_date)) continue;
        if (f.retStatus === 'all' ? (r.status === 'CANCELLED') : (r.status !== f.retStatus)) continue;
        if (f.prodId !== 'all' && ri.product_id !== f.prodId) continue;
        const prod = getProductById(ri.product_id);
        if (f.catId !== 'all' && (!prod || prod.category_id !== f.catId)) continue;
        const key = ri.product_id || ri.product_code_snapshot;
        if (!byProd[key]) {
          byProd[key] = {
            code: ri.product_code_snapshot, name: ri.product_name_snapshot, cat: ri.category_name_snapshot,
            ret: 0, good: 0, dmg: 0, def: 0, pend: 0, rej: 0, val: 0
          };
        }
        byProd[key].ret += Number(ri.returned_qty || 0);
        byProd[key].good += Number(ri.approved_good_qty || 0);
        byProd[key].dmg += Number(ri.damaged_qty || 0);
        byProd[key].def += Number(ri.defective_qty || 0);
        byProd[key].pend += Number(ri.pending_qty || 0);
        byProd[key].rej += Number(ri.rejected_qty || 0);
        byProd[key].val += Number(ri.eligible_line_value || 0);
      }
      const rowsList = Object.values(byProd);
      return {
        title: 'Product-wise Returns Report',
        headers: ['Product ID', 'Product Name', 'Category', 'Total Ret', 'Good (IN)', 'Damaged', 'Defective', 'Pending', 'Rejected', 'Return Value'],
        rows: rowsList.map(x => [
          x.code, x.name, x.cat || '-', String(x.ret), String(x.good),
          String(x.dmg), String(x.def), String(x.pend), String(x.rej), formatCurrency(x.val)
        ]),
        summary: [
          { label: 'Products Returned', value: formatNumber(rowsList.length) },
          { label: 'Total Good Stock IN (+)', value: '+' + formatNumber(rowsList.reduce((s, x) => s + x.good, 0)) }
        ]
      };
    }

    case 'damaged_defective_goods': {
      const retMap = Object.fromEntries(APP_STATE.returns.map(r => [r.id, r]));
      const items = APP_STATE.returnItems.filter(ri => {
        const r = retMap[ri.return_id];
        if (!r || r.status === 'CANCELLED' || r.status === 'REJECTED') return false;
        if (!inDateRange(r.return_date)) return false;
        if (f.prodId !== 'all' && ri.product_id !== f.prodId) return false;
        const prod = getProductById(ri.product_id);
        if (f.catId !== 'all' && (!prod || prod.category_id !== f.catId)) return false;
        return Number(ri.damaged_qty || 0) > 0 || Number(ri.defective_qty || 0) > 0;
      });
      const totDmg = items.reduce((s, x) => s + Number(x.damaged_qty || 0), 0);
      const totDef = items.reduce((s, x) => s + Number(x.defective_qty || 0), 0);
      return {
        title: 'Damaged & Defective Returned Goods Report (Excluded from Available Stock)',
        headers: ['Return Ref', 'Date', 'Type', 'Party', 'Product', 'Damaged Qty', 'Defective Qty', 'Return Status', 'Reason'],
        rows: items.map(ri => {
          const r = retMap[ri.return_id];
          return [
            r.return_no, formatDateTime(r.return_date), r.return_type,
            r.return_type === 'SALESPERSON' ? r.salesperson_name_snapshot : r.customer_name_snapshot,
            `${ri.product_name_snapshot} (${ri.product_code_snapshot})`,
            String(ri.damaged_qty), String(ri.defective_qty), getReturnStatusMeta(r.status).label, r.reason || '-'
          ];
        }),
        summary: [
          { label: 'Damaged Units', value: formatNumber(totDmg) },
          { label: 'Defective Units', value: formatNumber(totDef) }
        ]
      };
    }

    case 'pending_inspection_returns': {
      const list = APP_STATE.returns.filter(r =>
        (r.status === 'DRAFT' || r.status === 'PENDING_INSPECTION' || Number(r.total_pending_qty || 0) > 0) &&
        r.status !== 'CANCELLED' && r.status !== 'REJECTED' &&
        inDateRange(r.return_date)
      );
      const totPend = list.reduce((s, r) => s + ((r.status === 'DRAFT' || r.status === 'PENDING_INSPECTION') ? Number(r.total_returned_qty) : Number(r.total_pending_qty)), 0);
      return {
        title: 'Pending Inspection Returns Report',
        headers: ['Return Ref', 'Date/Time', 'Type', 'Party', 'Orig Ref', 'Returned Qty', 'Awaiting Inspection Qty', 'Status', 'Reason'],
        rows: list.map(r => [
          r.return_no, formatDateTime(r.return_date), r.return_type,
          r.return_type === 'SALESPERSON' ? r.salesperson_name_snapshot : r.customer_name_snapshot,
          r.return_type === 'SALESPERSON' ? r.dispatch_no_snapshot : r.invoice_no_snapshot,
          String(r.total_returned_qty),
          String((r.status === 'DRAFT' || r.status === 'PENDING_INSPECTION') ? r.total_returned_qty : r.total_pending_qty),
          getReturnStatusMeta(r.status).label, r.reason || '-'
        ]),
        summary: [
          { label: 'Returns Awaiting Decision', value: formatNumber(list.length) },
          { label: 'Units Pending Inspection', value: formatNumber(totPend) }
        ]
      };
    }

    case 'approved_returns': {
      const list = APP_STATE.returns.filter(r =>
        (r.status === 'APPROVED' || r.status === 'PARTIALLY_APPROVED') &&
        inDateRange(r.return_date)
      );
      const totGoodIn = list.reduce((s, r) => s + Number(r.approved_stock_added_qty || 0), 0);
      return {
        title: 'Approved Returns Report (Warehouse Stock IN)',
        headers: ['Return Ref', 'Type', 'Party', 'Orig Ref', 'Good Added (+)', 'Dmg', 'Def', 'Pend', 'Approved By', 'Approved At', 'Status'],
        rows: list.map(r => [
          r.return_no, r.return_type,
          r.return_type === 'SALESPERSON' ? r.salesperson_name_snapshot : r.customer_name_snapshot,
          r.return_type === 'SALESPERSON' ? r.dispatch_no_snapshot : r.invoice_no_snapshot,
          '+' + String(r.approved_stock_added_qty), String(r.total_damaged_qty),
          String(r.total_defective_qty), String(r.total_pending_qty),
          r.approved_by_name || 'Owner', formatDateTime(r.approved_at), getReturnStatusMeta(r.status).label
        ]),
        summary: [
          { label: 'Approved Returns', value: formatNumber(list.length) },
          { label: 'Warehouse Stock Added (+)', value: '+' + formatNumber(totGoodIn) }
        ]
      };
    }

    case 'return_value_report': {
      const list = APP_STATE.returns.filter(r =>
        r.return_type === 'CUSTOMER' &&
        inDateRange(r.return_date) &&
        (f.custId === 'all' || r.customer_id === f.custId) &&
        (f.retStatus === 'all' || r.status === f.retStatus)
      );
      let totElig = 0; let totSettled = 0;
      const rows = list.map(r => {
        const sets = APP_STATE.returnSettlements.filter(s => s.return_id === r.id);
        const settled = round2(sets.reduce((acc, s) => acc + Number(s.amount || 0), 0));
        const elig = round2(r.eligible_return_value || 0);
        if (r.status !== 'CANCELLED') {
          totElig += elig;
          totSettled += settled;
        }
        return [
          r.return_no, r.invoice_no_snapshot, r.customer_name_snapshot, getReturnStatusMeta(r.status).label,
          formatCurrency(elig), formatCurrency(settled), formatCurrency(Math.max(0, round2(elig - settled))),
          sets.map(s => `${s.settlement_no} (${s.settlement_type})`).join(', ') || '-'
        ];
      });
      return {
        title: 'Customer Return Value & Settlements Report',
        headers: ['Return Ref', 'Orig Invoice', 'Customer', 'Status', 'Eligible Value', 'Refund / Credit Settled', 'Balance', 'Settlement Refs'],
        rows,
        summary: [
          { label: 'Total Eligible Value', value: formatCurrency(totElig) },
          { label: 'Total Settled', value: formatCurrency(totSettled) },
          { label: 'Unsettled Balance', value: formatCurrency(Math.max(0, round2(totElig - totSettled))) }
        ]
      };
    }

    case 'datewise_returns': {
      const byDate = {};
      for (const r of APP_STATE.returns) {
        if (!inDateRange(r.return_date)) continue;
        if (f.retStatus !== 'all' && r.status !== f.retStatus) continue;
        const d = getColomboDateString(r.return_date);
        if (!byDate[d]) byDate[d] = { date: d, count: 0, spCount: 0, custCount: 0, ret: 0, good: 0, dmgDef: 0, pend: 0, val: 0 };
        byDate[d].count += 1;
        if (r.return_type === 'SALESPERSON') byDate[d].spCount += 1;
        else byDate[d].custCount += 1;
        if (r.status !== 'CANCELLED') {
          byDate[d].ret += Number(r.total_returned_qty || 0);
          byDate[d].good += Number(r.approved_stock_added_qty || 0);
          byDate[d].dmgDef += Number(r.total_damaged_qty || 0) + Number(r.total_defective_qty || 0);
          byDate[d].pend += Number(r.total_pending_qty || 0);
          byDate[d].val += Number(r.eligible_return_value || 0);
        }
      }
      const list = Object.values(byDate).sort((a, b) => b.date.localeCompare(a.date));
      return {
        title: 'Date-wise Return Summary Report',
        headers: ['Date', 'Total Returns', 'Salesperson', 'Customer', 'Returned Qty', 'Good Stock IN (+)', 'Dmg+Def', 'Pending', 'Customer Return Value'],
        rows: list.map(x => [
          x.date, String(x.count), String(x.spCount), String(x.custCount),
          String(x.ret), '+' + String(x.good), String(x.dmgDef), String(x.pend), formatCurrency(x.val)
        ]),
        summary: [
          { label: 'Days with Returns', value: formatNumber(list.length) },
          { label: 'Total Good Stock IN (+)', value: '+' + formatNumber(list.reduce((s, x) => s + x.good, 0)) }
        ]
      };
    }

    case 'salesperson_summary': {
      // De-duplicated comprehensive Salesperson Report (never counts linked Customer Invoice + Auto Dispatch twice)
      const invs = APP_STATE.invoices.filter(i =>
        inDateRange(i.invoice_date) &&
        (f.spId === 'all' ? Boolean(i.salesperson_id) : i.salesperson_id === f.spId) &&
        (f.custId === 'all' || i.customer_id === f.custId)
      );
      const finInvs = invs.filter(i => i.status === 'FINALIZED');
      const cancInvs = invs.filter(i => i.status === 'CANCELLED');
      const finInvIds = new Set(finInvs.map(i => i.id));
      const allInvIds = new Set(invs.map(i => i.id));

      const sds = APP_STATE.salespersonDispatches.filter(d =>
        inDateRange(d.dispatch_date) &&
        (f.spId === 'all' || d.salesperson_id === f.spId) &&
        (f.custId === 'all' || d.customer_id === f.custId || (d.source_invoice_id && allInvIds.has(d.source_invoice_id)))
      );
      const autoDispatches = sds.filter(d => d.dispatch_source === 'CUSTOMER_INVOICE');
      const manualActiveDispatches = sds.filter(d => d.dispatch_source !== 'CUSTOMER_INVOICE' && d.status !== 'CANCELLED' && f.custId === 'all');
      const manualDispIds = new Set(manualActiveDispatches.map(d => d.id));

      const spReturns = APP_STATE.returns.filter(r =>
        inDateRange(r.return_date) &&
        r.status !== 'CANCELLED' &&
        (
          (r.return_type === 'SALESPERSON' && (f.spId === 'all' || r.salesperson_id === f.spId) && f.custId === 'all') ||
          (r.return_type === 'CUSTOMER' && r.customer_invoice_id && allInvIds.has(r.customer_invoice_id))
        )
      );
      const totReturnedQty = spReturns.reduce((s, r) => s + Number(r.approved_stock_added_qty || 0) + Number(r.total_damaged_qty || 0) + Number(r.total_defective_qty || 0), 0);

      // Aggregate product-wise quantities once (from finalized customer invoices + standalone manual dispatches)
      const byProd = {};
      const addProdLine = (pid, code, name, boxes, loose, qty, gross, net) => {
        const key = pid || code;
        if (!byProd[key]) byProd[key] = { code, name, boxes: 0, loose: 0, qty: 0, gross: 0, net: 0 };
        byProd[key].boxes += Number(boxes || 0);
        byProd[key].loose += Number(loose || 0);
        byProd[key].qty += Number(qty || 0);
        byProd[key].gross = round2(byProd[key].gross + Number(gross || 0));
        byProd[key].net = round2(byProd[key].net + Number(net || 0));
      };

      const invMap = Object.fromEntries(finInvs.map(i => [i.id, i]));
      for (const ii of APP_STATE.invoiceItems) {
        if (!finInvIds.has(ii.invoice_id)) continue;
        if (f.prodId !== 'all' && ii.product_id !== f.prodId) continue;
        const p = getProductById(ii.product_id);
        if (f.catId !== 'all' && (!p || p.category_id !== f.catId)) continue;
        const inv = invMap[ii.invoice_id];
        const ratio = (inv && Number(inv.original_retail_total) > 0)
          ? Number(inv.final_payable_amount) / Number(inv.original_retail_total)
          : 1;
        addProdLine(ii.product_id, ii.product_code_snapshot, ii.product_name_snapshot, ii.full_boxes, ii.loose_pieces, ii.quantity, ii.line_total, round2(Number(ii.line_total || 0) * ratio));
      }
      for (const di of APP_STATE.dispatchItems) {
        if (!manualDispIds.has(di.dispatch_id)) continue;
        if (f.prodId !== 'all' && di.product_id !== f.prodId) continue;
        const p = getProductById(di.product_id);
        if (f.catId !== 'all' && (!p || p.category_id !== f.catId)) continue;
        addProdLine(di.product_id, di.product_code_snapshot, di.product_name_snapshot, di.full_boxes, di.loose_pieces, di.quantity, 0, 0);
      }

      const prodRows = Object.values(byProd);
      const totGross = round2(finInvs.reduce((s, i) => s + Number(i.original_retail_total || 0), 0));
      const totDisc = round2(finInvs.reduce((s, i) => s + Number(i.first_discount_amount || 0) + Number(i.additional_discount_amount || 0), 0));
      const totNet = round2(finInvs.reduce((s, i) => s + Number(i.final_payable_amount || 0), 0));
      const totBoxes = prodRows.reduce((s, x) => s + x.boxes, 0);
      const totLoose = prodRows.reduce((s, x) => s + x.loose, 0);
      const totPcs = prodRows.reduce((s, x) => s + x.qty, 0);

      return {
        title: 'Salesperson Summary & Product Breakdown Report (De-duplicated)',
        headers: ['Product ID', 'Product Name', 'Full Boxes', 'Loose Pieces', 'Total Pieces Sold', 'Gross Sales (Rs.)', 'Net Sales (Rs.)'],
        rows: prodRows.map(x => [
          x.code, x.name, String(x.boxes), String(x.loose), String(x.qty),
          formatCurrency(x.gross), formatCurrency(x.net)
        ]),
        summary: [
          { label: 'Customer Invoices (Finalized / Canc.)', value: `${formatNumber(finInvs.length)} / ${formatNumber(cancInvs.length)}` },
          { label: 'Salesperson Dispatches (Auto / Manual)', value: `${formatNumber(autoDispatches.length)} / ${formatNumber(manualActiveDispatches.length)}` },
          { label: 'De-duplicated Boxes / Loose / Pcs', value: `${formatNumber(totBoxes)}B + ${formatNumber(totLoose)}L (${formatNumber(totPcs)} pcs)` },
          { label: 'Gross / Discounts / Net Sales', value: `${formatCurrency(totGross)} / -${formatCurrency(totDisc)} / ${formatCurrency(totNet)}` },
          { label: 'Accepted Returned Qty', value: `${formatNumber(totReturnedQty)} pcs` }
        ]
      };
    }

    case 'stock_movement':
    default: {
      const list = APP_STATE.stockMovements.filter(m => {
        const prod = getProductById(m.product_id);
        const matchProd = f.prodId === 'all' || m.product_id === f.prodId;
        const matchCat = f.catId === 'all' || (prod && prod.category_id === f.catId);
        return inDateRange(m.created_at) && matchProd && matchCat;
      });
      const totalIn = list.filter(m => Number(m.quantity_change) > 0).reduce((s, m) => s + Number(m.quantity_change), 0);
      const totalOut = list.filter(m => Number(m.quantity_change) < 0).reduce((s, m) => s + Math.abs(Number(m.quantity_change)), 0);
      return {
        title: 'Date-wise Warehouse Stock Movement Report (IN / OUT)',
        headers: ['Date/Time', 'Product ID', 'Product Name', 'Movement Type', 'IN (+)', 'OUT (-)', 'Before', 'After', 'Reference', 'Notes'],
        rows: list.map(m => {
          const prod = getProductById(m.product_id);
          const chg = Number(m.quantity_change || 0);
          return [
            formatDateTime(m.created_at),
            prod ? prod.product_code : '-',
            prod ? prod.name : '-',
            formatMovementLabel(m.movement_type),
            chg > 0 ? '+' + chg : '-',
            chg < 0 ? '-' + Math.abs(chg) : '-',
            String(m.stock_before),
            String(m.stock_after),
            m.reference_no || '-',
            m.notes || '-'
          ];
        }),
        summary: [
          { label: 'Movement Entries', value: formatNumber(list.length) },
          { label: 'Total Stock IN (+)', value: '+' + formatNumber(totalIn) },
          { label: 'Total Stock OUT (-)', value: '-' + formatNumber(totalOut) }
        ]
      };
    }
  }
}

function exportReportPdf() {
  if (!APP_STATE.lastReport) generateReport();
  const rep = APP_STATE.lastReport;
  const doc = createAtasoJsPdf({ orientation: rep.headers.length > 6 ? 'landscape' : 'portrait', unit: 'mm', format: 'a4' });

  const { marginX, pageW, navy, nextY } = createExecutivePdfHeader(doc, {
    docTitle: rep.title.toUpperCase(),
    docNo: `${rep.rows.length} Record(s)`,
    dateStr: formatDateTime(new Date().toISOString())
  });

  doc.autoTable({
    startY: nextY + 1,
    head: [rep.headers],
    body: rep.rows,
    theme: 'grid',
    headStyles: { fillColor: [241, 245, 249], textColor: navy, lineColor: [148, 163, 184], lineWidth: 0.25, fontStyle: 'bold', fontSize: 7.5, cellPadding: { top: 1.4, right: 1.4, bottom: 1.4, left: 1.4 } },
    bodyStyles: { fontSize: 7.2, textColor: [22, 32, 51], lineColor: [203, 213, 225], lineWidth: 0.2, cellPadding: { top: 1.1, right: 1.4, bottom: 1.1, left: 1.4 } },
    alternateRowStyles: { fillColor: [250, 251, 253] },
    didParseCell: data => {
      if (data.section === 'body') {
        const hdr = String(rep.headers[data.column.index] || '');
        const txt = String(data.cell.raw ?? '').trim();
        const isNumLike = /^[-+]?(?:Rs\.\s*)?[\d,]+(?:\.\d+)?%?$/.test(txt);
        if (/product|item|name/i.test(hdr) || isNumLike) {
          data.cell.styles.fontSize = 8.5;
        }
      }
    },
    margin: { left: marginX, right: marginX, bottom: 14 }
  });

  const co = APP_STATE.company;
  const pageH = doc.internal.pageSize.getHeight();
  const totalPages = doc.internal.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.25);
    doc.line(marginX, pageH - 11, pageW - marginX, pageH - 11);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(100, 116, 139);
    doc.text(`${co.company_name} — ${rep.title}`, marginX, pageH - 7);
    doc.text(`Page ${p} of ${totalPages}`, pageW - marginX, pageH - 7, { align: 'right' });
  }

  const safeName = rep.title.replace(/[^a-z0-9]+/gi, '_');
  doc.save(`ATASO_${safeName}.pdf`);
}

function exportReportExcel() {
  if (!APP_STATE.lastReport) generateReport();
  const rep = APP_STATE.lastReport;
  const aoa = [rep.headers, ...rep.rows];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Report');
  const safeName = rep.title.replace(/[^a-z0-9]+/gi, '_');
  XLSX.writeFile(wb, `ATASO_${safeName}.xlsx`);
}

// ----------------------------------------------------------------------------
// 17. SETTINGS & SNAPSHOT DOWNLOAD
// ----------------------------------------------------------------------------
function renderSettings() {
  const co = APP_STATE.company;

  document.getElementById('set-company-name').value = co.company_name || '';
  document.getElementById('set-company-address').value = co.address || '';
  document.getElementById('set-company-phones').value = co.phone_numbers || '';
  document.getElementById('set-first-discount').value = co.default_first_discount_pct ?? 25;
  const logoPreview = document.getElementById('set-logo-preview');
  if (co.logo_data_url) {
    logoPreview.src = co.logo_data_url;
    logoPreview.classList.remove('hidden');
  } else {
    logoPreview.removeAttribute('src');
    logoPreview.classList.add('hidden');
  }
  const prof = APP_STATE.profile || {};
  const roleBadge = document.getElementById('settings-role-badge');
  if (roleBadge) roleBadge.textContent = prof.role_label || (isOwnerUser() ? 'OWNER / SUPER ADMIN' : 'Authorized User');
  const sumEl = document.getElementById('settings-account-summary');
  if (sumEl) {
    sumEl.textContent = `Signed in as ${prof.full_name || 'User'} (${prof.username || '-'}) — ${prof.role_label || prof.role_type}.`;
  }
  document.getElementById('settings-open-um-btn')?.classList.toggle('hidden', !isOwnerUser());
  const canEditSettings = hasPerm('settings', 'edit');
  document.getElementById('save-settings-btn').disabled = !canEditSettings;
}

// ----------------------------------------------------------------------------
// 17B. ROLE-BASED PERMISSIONS, SUPABASE AUTH & USER MANAGEMENT MODULE
// ----------------------------------------------------------------------------
const ERP_MODULES = [
  { key: 'dashboard', label: 'Dashboard' },
  { key: 'stock', label: 'Stock Inventory' },
  { key: 'categories', label: 'Categories' },
  { key: 'products', label: 'Products' },
  { key: 'factory-dispatch', label: 'Factory Dispatch' },
  { key: 'customers', label: 'Customers' },
  { key: 'billing', label: 'Customer Billing' },
  { key: 'invoices', label: 'Invoice History' },
  { key: 'salespeople', label: 'Salespeople' },
  { key: 'salesperson-dispatch', label: 'Salesperson Dispatch' },
  { key: 'salesperson-invoices', label: 'Salesperson Invoice History' },
  { key: 'salesperson-returns', label: 'Salesperson Returns' },
  { key: 'customer-returns', label: 'Customer Returns' },
  { key: 'reports', label: 'Reports' },
  { key: 'settings', label: 'Settings' }
];
const SESSION_STORAGE_ID_KEY = 'ATASO_ACTIVE_AUTH_SESSION_ID';

function isOwnerUser() {
  const p = APP_STATE.profile;
  return Boolean(p && p.is_active && !p.is_removed && (p.role_type === 'OWNER' || p.role === 'admin'));
}

function hasPerm(moduleKey, action = 'view') {
  if (!APP_STATE.profile || !APP_STATE.profile.id || !APP_STATE.profile.is_active || APP_STATE.profile.is_removed) {
    return false;
  }
  if (isOwnerUser()) return true;
  if (moduleKey === 'user-management') return false;
  const p = APP_STATE.userPermissions?.[moduleKey];
  if (!p) return false;
  if (action === 'view') return Boolean(p.can_view);
  if (!p.can_view) return false;
  if (action === 'create') return Boolean(p.can_create);
  if (action === 'edit') return Boolean(p.can_edit);
  if (action === 'delete') return Boolean(p.can_delete);
  if (action === 'export') return Boolean(p.can_export);
  return false;
}

function getFirstPermittedView() {
  for (const m of ERP_MODULES) {
    if (hasPerm(m.key, 'view')) return m.key;
  }
  return 'access-denied';
}

function setElVisible(id, visible) {
  const el = document.getElementById(id);
  if (el) el.classList.toggle('hidden', !visible);
}

function applyUiPermissions() {
  const prof = APP_STATE.profile || {};
  const owner = isOwnerUser();

  const nameEl = document.getElementById('current-user-name');
  const roleEl = document.getElementById('current-user-role');
  const avatarEl = document.getElementById('user-avatar');
  if (nameEl) nameEl.textContent = prof.full_name || prof.username || 'User';
  if (roleEl) roleEl.textContent = prof.role_label || (owner ? 'OWNER / SUPER ADMIN' : 'Limited User');
  if (avatarEl) avatarEl.textContent = String(prof.full_name || prof.username || 'U').trim().charAt(0).toUpperCase();

  document.querySelectorAll('.nav-item[data-view]').forEach(btn => {
    const v = btn.dataset.view;
    const ok = (v === 'user-management' || v === 'notifications')
      ? owner
      : hasPerm(v, 'view');
    btn.classList.toggle('hidden', !ok);
  });

  const primaryBottom = ['dashboard', 'stock', 'billing', 'factory-dispatch'];
  document.querySelectorAll('.mb-nav-btn[data-view]').forEach(btn => {
    btn.classList.toggle('hidden', !hasPerm(btn.dataset.view, 'view'));
  });
  const hasSecondaryView = owner || ERP_MODULES.some(m => !primaryBottom.includes(m.key) && hasPerm(m.key, 'view'));
  setElVisible('mobile-more-btn', hasSecondaryView);

  setElVisible('topbar-new-invoice-btn', hasPerm('billing', 'create'));
  setElVisible('nav-notifications-btn', owner);
  setElVisible('notif-bell-wrap', owner);
  setElVisible('nav-user-management-btn', owner);
  setElVisible('notif-run-low-stock-btn', owner);
  document.querySelectorAll('#notif-category-filter option[data-owner-only="1"]').forEach(opt => {
    opt.hidden = !owner;
    opt.disabled = !owner;
  });
  setElVisible('settings-open-um-btn', owner);
  setElVisible('export-backup-btn', owner || hasPerm('settings', 'export'));

  // Dashboard quick actions
  const dashNavPerms = {
    'factory-dispatch': hasPerm('factory-dispatch', 'create'),
    'billing': hasPerm('billing', 'create'),
    'salesperson-dispatch': hasPerm('salesperson-dispatch', 'create'),
    'salesperson-returns': hasPerm('salesperson-returns', 'create'),
    'customer-returns': hasPerm('customer-returns', 'create'),
    'stock': hasPerm('stock', 'view'),
    'reports': hasPerm('reports', 'view')
  };
  document.querySelectorAll('#view-dashboard [data-quick-nav]').forEach(btn => {
    const target = btn.dataset.quickNav;
    if (Object.prototype.hasOwnProperty.call(dashNavPerms, target)) {
      btn.classList.toggle('hidden', !dashNavPerms[target]);
    }
  });
  setElVisible('dash-add-product-btn', hasPerm('products', 'create'));
  setElVisible('dash-add-category-btn', hasPerm('categories', 'create'));

  // Module action buttons (UI convenience; PostgreSQL RLS & RPCs enforce security server-side)
  setElVisible('stock-download-pdf-btn', hasPerm('stock', 'export') || hasPerm('stock', 'view'));
  setElVisible('stock-print-btn', hasPerm('stock', 'view'));
  setElVisible('open-manual-opening-btn', hasPerm('stock', 'create') || hasPerm('stock', 'edit'));
  setElVisible('open-excel-import-btn', hasPerm('stock', 'create'));
  setElVisible('open-stock-adjust-btn', hasPerm('stock', 'edit'));

  setElVisible('add-category-btn', hasPerm('categories', 'create'));
  setElVisible('add-product-btn', hasPerm('products', 'create'));
  setElVisible('open-duplicate-review-btn', hasPerm('products', 'edit'));

  setElVisible('fd-add-item-btn', hasPerm('factory-dispatch', 'create'));
  setElVisible('fd-confirm-btn', hasPerm('factory-dispatch', 'create'));

  setElVisible('add-customer-btn', hasPerm('customers', 'create'));
  const canSaveBill = APP_STATE.editingInvoiceId
    ? (hasPerm('billing', 'edit') || hasPerm('invoices', 'edit'))
    : hasPerm('billing', 'create');
  setElVisible('bill-add-item-btn', canSaveBill);
  setElVisible('bill-confirm-btn', canSaveBill);
  setElVisible('bill-edit-existing-btn', hasPerm('billing', 'edit') || hasPerm('invoices', 'edit'));
  setElVisible('bill-quick-box-btn', hasPerm('products', 'edit'));

  setElVisible('add-salesperson-btn', hasPerm('salespeople', 'create'));
  const canSaveSpd = APP_STATE.editingSpDispatchId
    ? hasPerm('salesperson-dispatch', 'edit')
    : hasPerm('salesperson-dispatch', 'create');
  setElVisible('spd-add-item-btn', canSaveSpd);
  setElVisible('spd-confirm-btn', canSaveSpd);
  setElVisible('spd-edit-existing-btn', hasPerm('salesperson-dispatch', 'edit'));
  setElVisible('spd-quick-box-btn', hasPerm('products', 'edit'));

  setElVisible('sr-save-draft-btn', hasPerm('salesperson-returns', 'create'));
  setElVisible('sr-submit-pending-btn', hasPerm('salesperson-returns', 'create'));
  setElVisible('sr-approve-now-btn', hasPerm('salesperson-returns', 'create') && hasPerm('salesperson-returns', 'edit'));
  setElVisible('cr-save-draft-btn', hasPerm('customer-returns', 'create'));
  setElVisible('cr-submit-pending-btn', hasPerm('customer-returns', 'create'));
  setElVisible('cr-approve-now-btn', hasPerm('customer-returns', 'create') && hasPerm('customer-returns', 'edit'));

  setElVisible('rep-export-pdf-btn', hasPerm('reports', 'export'));
  setElVisible('rep-export-excel-btn', hasPerm('reports', 'export'));
  setElVisible('save-settings-btn', hasPerm('settings', 'edit'));
  setElVisible('set-reset-logo-btn', hasPerm('settings', 'edit'));
  const logoInput = document.getElementById('set-logo-upload');
  if (logoInput) logoInput.disabled = !hasPerm('settings', 'edit');
}

function enforceRenderedTablePermissions(viewName) {
  const section = document.getElementById(`view-${viewName}`);
  if (!section || isOwnerUser()) return;

  const checkHandlerAllowed = (onclickAttr) => {
    const s = String(onclickAttr || '');
    if (/openManualOpeningStockModal/.test(s)) return hasPerm('stock', 'create') || hasPerm('stock', 'edit');
    if (/openStockAdjustmentModal/.test(s)) return hasPerm('stock', 'edit');
    if (/openCategoryModal/.test(s)) return hasPerm('categories', 'edit');
    if (/deleteCategory/.test(s)) return hasPerm('categories', 'delete');
    if (/openProductModal|toggleProductStatus/.test(s)) return hasPerm('products', 'edit');
    if (/deleteProduct/.test(s)) return hasPerm('products', 'delete');
    if (/openCustomerModal|toggleCustomerStatus/.test(s)) return hasPerm('customers', 'edit');
    if (/deleteCustomer/.test(s)) return hasPerm('customers', 'delete');
    if (/openSalespersonModal|toggleSalespersonStatus/.test(s)) return hasPerm('salespeople', 'edit');
    if (/deleteSalesperson/.test(s)) return hasPerm('salespeople', 'delete');
    if (/editCustomerInvoice/.test(s)) return hasPerm('billing', 'edit') || hasPerm('invoices', 'edit');
    if (/openCancelInvoiceModal/.test(s)) return hasPerm('invoices', 'edit') || hasPerm('invoices', 'delete');
    if (/deleteCustomerInvoice/.test(s)) return hasPerm('invoices', 'delete');
    if (/deleteDispatch\('factory'/.test(s) || /deleteFactoryDispatch/.test(s)) return hasPerm('factory-dispatch', 'delete');
    if (/editSalespersonDispatch/.test(s)) return hasPerm('salesperson-dispatch', 'edit');
    if (/deleteDispatch\('salesperson'/.test(s) || /deleteSalespersonDispatch/.test(s)) return hasPerm('salesperson-dispatch', 'delete');
    if (/loadCartLineForEdit\('bill'/.test(s)) return APP_STATE.editingInvoiceId ? (hasPerm('billing', 'edit') || hasPerm('invoices', 'edit')) : hasPerm('billing', 'create');
    if (/loadCartLineForEdit\('spd'/.test(s)) return APP_STATE.editingSpDispatchId ? hasPerm('salesperson-dispatch', 'edit') : hasPerm('salesperson-dispatch', 'create');
    if (/openReturnInspectModal/.test(s)) return viewName === 'salesperson-returns' ? hasPerm('salesperson-returns', 'edit') : hasPerm('customer-returns', 'edit');
    if (/openCustomerSettlementModal/.test(s)) return hasPerm('customer-returns', 'edit');
    if (/cancelReturnEntry/.test(s)) return viewName === 'salesperson-returns' ? hasPerm('salesperson-returns', 'delete') : hasPerm('customer-returns', 'delete');
    return true;
  };

  section.querySelectorAll('table button[onclick]').forEach(btn => {
    const allowed = checkHandlerAllowed(btn.getAttribute('onclick'));
    btn.classList.toggle('hidden', !allowed);
  });
}

function computeShortDeviceFingerprint(parts) {
  const raw = JSON.stringify(parts);
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= (ch + i);
    h2 = Math.imul(h2, 0x01000193);
  }
  return 'DEV-' + (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

async function detectErpDeviceInfo() {
  const nav = typeof navigator !== 'undefined' ? navigator : {};
  const ua = String(nav.userAgent || '');
  const platform = String(nav.platform || '');
  const touchPoints = Number(nav.maxTouchPoints || 0);

  let deviceType = 'Unknown Device';
  let deviceModel = '';
  let osDisplay = 'Unknown OS';
  let browserDisplay = 'Unknown Browser';

  let uaDataModel = '';
  let uaDataPlatform = '';
  let uaDataPlatformVer = '';
  try {
    if (nav.userAgentData && typeof nav.userAgentData.getHighEntropyValues === 'function') {
      const hints = await nav.userAgentData.getHighEntropyValues(['model', 'platform', 'platformVersion']);
      uaDataModel = String(hints?.model || '').trim();
      uaDataPlatform = String(hints?.platform || '').trim();
      uaDataPlatformVer = String(hints?.platformVersion || '').trim();
    } else if (nav.userAgentData?.platform) {
      uaDataPlatform = String(nav.userAgentData.platform || '').trim();
    }
  } catch (_) {}

  const isIPadOsDesktopUa = /Macintosh/i.test(ua) && touchPoints > 1;
  if (/iPhone/i.test(ua)) {
    deviceType = 'iPhone';
    deviceModel = 'iPhone (exact model hidden by iOS browser)';
    const m = ua.match(/OS (\d+[_\d]*)/i);
    osDisplay = m ? `iOS ${m[1].replace(/_/g, '.')}` : 'iOS';
  } else if (/iPad/i.test(ua) || isIPadOsDesktopUa) {
    deviceType = 'iPad';
    deviceModel = 'iPad (exact model hidden by iPadOS browser)';
    const m = ua.match(/OS (\d+[_\d]*)/i);
    osDisplay = m ? `iPadOS ${m[1].replace(/_/g, '.')}` : 'iPadOS';
  } else if (/Android/i.test(ua) || /Android/i.test(uaDataPlatform)) {
    const isTablet = !/Mobile/i.test(ua);
    deviceType = isTablet ? 'Android Tablet' : 'Android Phone';
    deviceModel = uaDataModel || `${deviceType} (model not exposed by browser)`;
    const m = ua.match(/Android\s+([0-9.]+)/i);
    osDisplay = m ? `Android ${m[1]}` : (uaDataPlatformVer ? `Android ${uaDataPlatformVer}` : 'Android');
  } else if (/Windows/i.test(ua) || /Windows/i.test(uaDataPlatform)) {
    deviceType = 'Windows PC';
    deviceModel = 'Windows PC';
    if (/Windows NT 10\.0/i.test(ua)) {
      const majorVer = parseInt(uaDataPlatformVer.split('.')[0] || '0', 10);
      osDisplay = majorVer >= 13 ? 'Windows 11' : 'Windows 10/11';
    } else if (/Windows NT 6\.3/i.test(ua)) osDisplay = 'Windows 8.1';
    else if (/Windows NT 6\.1/i.test(ua)) osDisplay = 'Windows 7';
    else osDisplay = 'Windows';
  } else if (/Macintosh|Mac OS X/i.test(ua) || /macOS/i.test(uaDataPlatform)) {
    deviceType = 'Mac';
    deviceModel = 'Mac';
    const m = ua.match(/Mac OS X (\d+[_\d]*)/i);
    osDisplay = m ? `macOS ${m[1].replace(/_/g, '.')}` : 'macOS';
  } else if (/CrOS/i.test(ua)) {
    deviceType = 'Chromebook';
    deviceModel = 'Chromebook';
    osDisplay = 'ChromeOS';
  } else if (/Linux/i.test(ua) || /Linux/i.test(platform)) {
    deviceType = 'Linux PC';
    deviceModel = 'Linux PC';
    osDisplay = 'Linux';
  }

  let bm;
  if ((bm = ua.match(/EdgiOS\/([\d.]+)/i)) || (bm = ua.match(/EdgA\/([\d.]+)/i)) || (bm = ua.match(/Edg\/([\d.]+)/i))) {
    browserDisplay = `Microsoft Edge ${bm[1].split('.')[0]}`;
  } else if ((bm = ua.match(/CriOS\/([\d.]+)/i))) {
    browserDisplay = `Chrome Mobile (iOS) ${bm[1].split('.')[0]}`;
  } else if ((bm = ua.match(/FxiOS\/([\d.]+)/i))) {
    browserDisplay = `Firefox (iOS) ${bm[1].split('.')[0]}`;
  } else if ((bm = ua.match(/OPR\/([\d.]+)/i)) || (bm = ua.match(/Opera\/([\d.]+)/i))) {
    browserDisplay = `Opera ${bm[1].split('.')[0]}`;
  } else if ((bm = ua.match(/SamsungBrowser\/([\d.]+)/i))) {
    browserDisplay = `Samsung Internet ${bm[1].split('.')[0]}`;
  } else if ((bm = ua.match(/Chrome\/([\d.]+)/i)) && !/Edg/i.test(ua)) {
    browserDisplay = `Google Chrome ${bm[1].split('.')[0]}`;
  } else if ((bm = ua.match(/Firefox\/([\d.]+)/i))) {
    browserDisplay = `Mozilla Firefox ${bm[1].split('.')[0]}`;
  } else if (/Safari/i.test(ua) && (bm = ua.match(/Version\/([\d.]+)/i))) {
    browserDisplay = `Safari ${bm[1]}`;
  } else if (/AppleWebKit/i.test(ua) && (/iPhone|iPad/i.test(ua) || isIPadOsDesktopUa)) {
    browserDisplay = 'Safari (iOS WebKit)';
  }

  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  const scr = typeof screen !== 'undefined' ? `${screen.width}x${screen.height}` : '';
  const fingerprint = computeShortDeviceFingerprint({
    deviceType,
    osFamily: osDisplay.split(' ')[0],
    browserFamily: browserDisplay.split(' ')[0],
    platform,
    scr,
    tz
  });
  const info = { fingerprint, deviceType, deviceModel, osDisplay, browserDisplay };
  APP_STATE.currentDeviceInfo = info;
  return info;
}

function setLoginError(msg) {
  const errEl = document.getElementById('login-error-banner');
  if (!errEl) return;
  if (msg) {
    errEl.textContent = msg;
    errEl.classList.remove('hidden');
  } else {
    errEl.textContent = '';
    errEl.classList.add('hidden');
  }
}

async function refreshMyAccessContextSafe() {
  const sb = APP_STATE.supabase;
  if (!sb) return { blocked: false };
  const { data, error } = await sb.rpc('rpc_get_my_access_context');
  if (error) throw error;

  if (data?.blocked) {
    return { blocked: true, reason: data.reason || 'Your account has been deactivated or removed.' };
  }

  const prof = data?.profile || {};
  APP_STATE.profile = prof;
  const map = {};
  (data?.permissions || []).forEach(p => {
    map[p.module_key] = p;
  });
  APP_STATE.userPermissions = map;
  return { blocked: false };
}

async function loadUserManagementAndSecurityDataSafe() {
  const sb = APP_STATE.supabase;
  if (!sb || !isOwnerUser()) return;
  try {
    await sb.rpc('rpc_expire_stale_erp_sessions');
    const [uRes, pRes, rRes, dRes, sRes, aRes] = await Promise.all([
      sb.from('user_profiles').select('*').order('is_original_owner', { ascending: false }).order('created_at', { ascending: true }),
      sb.from('user_module_permissions').select('*'),
      sb.from('custom_role_templates').select('*').order('role_name'),
      sb.from('known_erp_devices').select('*').order('last_seen_at', { ascending: false }).limit(200),
      sb.from('erp_device_sessions').select('*').order('started_at', { ascending: false }).limit(300),
      sb.from('security_login_activity').select('*').order('event_at', { ascending: false }).limit(500)
    ]);
    if (!uRes.error) APP_STATE.allUsers = uRes.data || [];
    if (!pRes.error) APP_STATE.allUserPermissions = pRes.data || [];
    if (!rRes.error) APP_STATE.customRoles = rRes.data || [];
    if (!dRes.error) APP_STATE.securityDevices = dRes.data || [];
    if (!sRes.error) APP_STATE.securitySessions = sRes.data || [];
    if (!aRes.error) APP_STATE.securityActivity = aRes.data || [];
  } catch (err) {
    console.warn('[User Management Load]', err.message);
  }
}

async function showLoginScreen(message = '', isError = false) {
  if (APP_STATE.sessionHeartbeatTimer) {
    clearInterval(APP_STATE.sessionHeartbeatTimer);
    APP_STATE.sessionHeartbeatTimer = null;
  }
  await teardownRealtimeSubscriptions();
  document.getElementById('app-shell')?.classList.add('hidden');
  document.getElementById('force-password-overlay')?.classList.add('hidden');
  document.getElementById('auth-login-screen')?.classList.remove('hidden');

  if (message) {
    if (isError) setLoginError(message);
    else {
      const infoEl = document.getElementById('login-info-banner');
      if (infoEl) {
        infoEl.textContent = message;
        infoEl.classList.remove('hidden');
      }
    }
  }

  try {
    const { data } = await APP_STATE.supabase.rpc('rpc_bootstrap_status');
    document.getElementById('first-owner-setup-panel')?.classList.toggle('hidden', Boolean(data?.has_owner));
  } catch (_) {}
}

async function registerAuthenticatedDeviceSession(forceNew = false) {
  const sb = APP_STATE.supabase;
  if (!sb) return;
  const dev = APP_STATE.currentDeviceInfo || await detectErpDeviceInfo();
  let existingId = null;
  if (!forceNew) {
    try { existingId = sessionStorage.getItem(SESSION_STORAGE_ID_KEY) || null; } catch (_) {}
  }

  const { data, error } = await sb.rpc('rpc_record_auth_login', {
    p_device_fingerprint: dev.fingerprint,
    p_device_type: dev.deviceType,
    p_device_model: dev.deviceModel,
    p_os_display: dev.osDisplay,
    p_browser_display: dev.browserDisplay,
    p_existing_session_id: existingId
  });
  if (error) {
    console.warn('[Login Activity]', error.message);
    return;
  }
  if (data?.status === 'REVOKED') {
    await forceSignOutWithMessage(data.revoke_reason || 'Your session was revoked by Owner / Super Admin.');
    return;
  }
  APP_STATE.currentSessionId = data?.session_id || null;
  APP_STATE.currentSessionCode = data?.session_code || '';
  APP_STATE.currentSessionStatus = data?.status || 'ACTIVE';
  try {
    if (APP_STATE.currentSessionId) {
      sessionStorage.setItem(SESSION_STORAGE_ID_KEY, APP_STATE.currentSessionId);
    }
  } catch (_) {}

  if (data?.is_new_device) {
    showToast(`New Device Login Detected: ${dev.deviceType} (${dev.browserDisplay})`, 'warning');
  }

  if (APP_STATE.sessionHeartbeatTimer) clearInterval(APP_STATE.sessionHeartbeatTimer);
  APP_STATE.sessionHeartbeatTimer = setInterval(runSessionHeartbeatCheck, 60000);
}

async function runSessionHeartbeatCheck() {
  if (!APP_STATE.supabase || !APP_STATE.profile?.id) return;
  if (document.visibilityState === 'hidden') return;
  if (!APP_STATE.currentSessionId) return;
  try {
    const { data, error } = await APP_STATE.supabase.rpc('rpc_heartbeat_erp_session', {
      p_session_id: APP_STATE.currentSessionId
    });
    if (error) return;
    if (data?.status === 'REVOKED') {
      await forceSignOutWithMessage(data.revoke_reason || 'Your session was revoked by Owner / Super Admin.');
    } else if (data?.status === 'INACTIVE_USER') {
      await forceSignOutWithMessage('Your account has been deactivated or removed by Owner / Super Admin.');
    } else if (data?.status === 'EXPIRED' || data?.status === 'ENDED' || data?.status === 'NOT_FOUND') {
      try { sessionStorage.removeItem(SESSION_STORAGE_ID_KEY); } catch (_) {}
      APP_STATE.currentSessionId = null;
      await registerAuthenticatedDeviceSession(true);
    }
  } catch (_) {}
}

async function forceSignOutWithMessage(reason) {
  stopLowStockScheduler();
  try { sessionStorage.removeItem(SESSION_STORAGE_ID_KEY); } catch (_) {}
  APP_STATE.currentSessionId = null;
  APP_STATE.currentSessionCode = '';
  APP_STATE.profile = { id: null, role: 'staff', role_type: 'LIMITED_ACCESS', is_active: false };
  APP_STATE.userPermissions = {};
  APP_STATE.notifications = [];
  APP_STATE.notificationReadIds = new Set();
  APP_STATE._notifBaselineReady = false;
  APP_STATE._seenNotifIds = new Set();
  toggleQuickNotificationPopover(false);
  try { await APP_STATE.supabase.auth.signOut(); } catch (_) {}
  await showLoginScreen(reason || 'Session ended.', true);
}

async function handleErpLogout() {
  stopLowStockScheduler();
  if (!APP_STATE.supabase) return;
  try {
    await APP_STATE.supabase.rpc('rpc_record_auth_logout', {
      p_session_id: APP_STATE.currentSessionId || null
    });
  } catch (_) {}
  try { sessionStorage.removeItem(SESSION_STORAGE_ID_KEY); } catch (_) {}
  APP_STATE.currentSessionId = null;
  APP_STATE.currentSessionCode = '';
  APP_STATE.profile = { id: null, role: 'staff', role_type: 'LIMITED_ACCESS', is_active: false };
  APP_STATE.userPermissions = {};
  APP_STATE.notifications = [];
  APP_STATE.notificationReadIds = new Set();
  APP_STATE._notifBaselineReady = false;
  APP_STATE._seenNotifIds = new Set();
  toggleQuickNotificationPopover(false);
  try { await APP_STATE.supabase.auth.signOut(); } catch (_) {}
  await showLoginScreen('Signed out safely.', false);
}

async function completeAuthenticatedStartup() {
  const ctx = await refreshMyAccessContextSafe();
  if (ctx.blocked) {
    await forceSignOutWithMessage(ctx.reason);
    return;
  }

  document.getElementById('auth-login-screen')?.classList.add('hidden');
  document.getElementById('app-shell')?.classList.remove('hidden');
  setLoginError('');

  await registerAuthenticatedDeviceSession(false);
  applyUiPermissions();

  if (APP_STATE.profile?.must_change_password) {
    document.getElementById('force-password-overlay')?.classList.remove('hidden');
  } else {
    document.getElementById('force-password-overlay')?.classList.add('hidden');
  }

  await loadAllData();
  await setupRealtimeSubscriptions();
  await initWebPushSupport();
  startLowStockScheduler();

  const startView = (APP_STATE.currentView && (
    (APP_STATE.currentView === 'user-management' || APP_STATE.currentView === 'notifications')
      ? isOwnerUser()
      : hasPerm(APP_STATE.currentView, 'view')
  ))
    ? APP_STATE.currentView
    : getFirstPermittedView();
  navigateTo(startView);
}

async function handleAuthLoginSubmit(e) {
  e.preventDefault();
  if (APP_STATE.isAuthBusy) return;
  const identifier = document.getElementById('login-identifier').value.trim();
  const password = document.getElementById('login-password').value;
  const btn = document.getElementById('login-submit-btn');
  setLoginError('');
  document.getElementById('login-info-banner')?.classList.add('hidden');

  if (!identifier || !password) {
    setLoginError('Enter your username (or email) and PIN/password.');
    return;
  }

  APP_STATE.isAuthBusy = true;
  setButtonBusy(btn, true, 'Signing In...');
  try {
    const dev = APP_STATE.currentDeviceInfo || await detectErpDeviceInfo();
    const { data: resEmail, error: resErr } = await APP_STATE.supabase.rpc('rpc_resolve_login_email', {
      p_identifier: identifier
    });
    if (resErr) throw resErr;

    if (resEmail?.blocked) {
      await APP_STATE.supabase.rpc('rpc_log_failed_login_attempt', {
        p_identifier: identifier,
        p_device_fingerprint: dev.fingerprint,
        p_device_type: dev.deviceType,
        p_device_model: dev.deviceModel,
        p_os_display: dev.osDisplay,
        p_browser_display: dev.browserDisplay,
        p_error_reason: resEmail.reason || 'Account deactivated or removed'
      });
      setLoginError(resEmail.reason || 'Account is deactivated or removed.');
      return;
    }

    const emailToTry = resEmail?.email || (identifier.includes('@') ? identifier : `${identifier.toLowerCase()}@users.ataso.local`);
    const { data, error } = await APP_STATE.supabase.auth.signInWithPassword({
      email: emailToTry,
      password
    });

    if (error || !data?.session) {
      await APP_STATE.supabase.rpc('rpc_log_failed_login_attempt', {
        p_identifier: identifier,
        p_device_fingerprint: dev.fingerprint,
        p_device_type: dev.deviceType,
        p_device_model: dev.deviceModel,
        p_os_display: dev.osDisplay,
        p_browser_display: dev.browserDisplay,
        p_error_reason: error?.message || 'Invalid credentials'
      });
      setLoginError(error?.message || 'Invalid username/email or PIN/password.');
      return;
    }

    document.getElementById('login-password').value = '';
    await completeAuthenticatedStartup();
  } catch (err) {
    setLoginError(err.message || 'Sign-in failed.');
  } finally {
    APP_STATE.isAuthBusy = false;
    setButtonBusy(btn, false, 'Sign In to ERP');
  }
}

async function handleFirstOwnerSetup(e) {
  e.preventDefault();
  const fullName = document.getElementById('setup-owner-name').value.trim();
  const username = document.getElementById('setup-owner-username').value.trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
  const customEmail = document.getElementById('setup-owner-email').value.trim();
  const password = document.getElementById('setup-owner-password').value;
  const btn = document.getElementById('setup-owner-btn');
  setLoginError('');

  if (!fullName || !username || password.length < 6) {
    setLoginError('Full Name, Username, and PIN/Password (min 6 characters) are required.');
    return;
  }

  const email = customEmail || `${username}@users.ataso.local`;
  setButtonBusy(btn, true, 'Creating Owner...');
  try {
    const { data: statusCheck } = await APP_STATE.supabase.rpc('rpc_bootstrap_status');
    if (statusCheck?.has_owner) {
      setLoginError('An Owner / Super Admin already exists. Sign in above.');
      document.getElementById('first-owner-setup-panel')?.classList.add('hidden');
      return;
    }

    const { data, error } = await APP_STATE.supabase.auth.signUp({
      email,
      password,
      options: { data: { full_name: fullName, username } }
    });
    if (error) throw error;

    if (data?.session) {
      await completeAuthenticatedStartup();
    } else {
      showLoginScreen(`Owner account (${email}) created. Confirm user in Supabase Dashboard -> Authentication -> Users if email confirmation is enabled, then sign in above.`, false);
    }
  } catch (err) {
    setLoginError(err.message || 'Owner bootstrap failed. You can also create your Owner account in Supabase Dashboard -> Authentication -> Users.');
  } finally {
    setButtonBusy(btn, false, 'Create Original Owner / Super Admin');
  }
}

async function handleUpdateOwnPassword(newPassword, confirmPassword, requireClearFlag = false) {
  if (!newPassword || newPassword.length < 6) {
    throw new Error('New PIN / Password must be at least 6 characters.');
  }
  if (newPassword !== confirmPassword) {
    throw new Error('Passwords do not match.');
  }
  const { error } = await APP_STATE.supabase.auth.updateUser({ password: newPassword });
  if (error) throw error;
  await APP_STATE.supabase.rpc('rpc_clear_must_change_password');
  if (requireClearFlag) {
    APP_STATE.profile.must_change_password = false;
    document.getElementById('force-password-overlay')?.classList.add('hidden');
  }
}

function openOwnChangePasswordModal() {
  openModal('Change My PIN / Password', `
    <form id="own-pw-modal-form">
      <div class="form-group">
        <label for="own-new-pw">New PIN / Password (min 6 characters) *</label>
        <input type="password" id="own-new-pw" required minlength="6" autocomplete="new-password" />
      </div>
      <div class="form-group">
        <label for="own-confirm-pw">Confirm New PIN / Password *</label>
        <input type="password" id="own-confirm-pw" required minlength="6" autocomplete="new-password" />
      </div>
      <div class="form-actions">
        <button type="button" class="btn btn-outline" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn btn-primary">Update PIN / Password</button>
      </div>
    </form>
  `);
  document.getElementById('own-pw-modal-form').addEventListener('submit', async e => {
    e.preventDefault();
    try {
      await handleUpdateOwnPassword(
        document.getElementById('own-new-pw').value,
        document.getElementById('own-confirm-pw').value,
        false
      );
      closeModal();
      showToast('Your PIN / Password has been updated.', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

async function callAdminEdgeFunction(payload) {
  const sb = APP_STATE.supabase;
  const cfg = window.ATASO_SUPABASE_CONFIG || {};
  const { data: sessData } = await sb.auth.getSession();
  const token = sessData?.session?.access_token;
  if (!token) throw new Error('Authentication session expired. Please sign in again.');

  const url = `${cfg.SUPABASE_URL.trim().replace(/\/$/, '')}/functions/v1/admin-user-management`;
  const resp = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'apikey': cfg.SUPABASE_PUBLISHABLE_KEY.trim(),
      'Authorization': `Bearer ${token}`
    },
    body: JSON.stringify(payload)
  });

  let parsed = null;
  try { parsed = await resp.json(); } catch (_) {}
  if (!resp.ok || parsed?.ok !== true) {
    throw new Error(parsed?.error || `Admin Edge Function "admin-user-management" did not return a valid admin result (HTTP ${resp.status}). Ensure the full index.ts code is pasted and deployed in Supabase Edge Functions.`);
  }
  return parsed;
}

function buildModulePermissionMatrixHtml(permMap = {}, isViewOnly = false) {
  return `
    <div class="table-responsive">
      <table class="data-table um-perm-matrix">
        <thead>
          <tr>
            <th>Module</th>
            <th class="text-center">View</th>
            <th class="text-center">Create</th>
            <th class="text-center">Edit</th>
            <th class="text-center">Delete</th>
            <th class="text-center">Export</th>
          </tr>
        </thead>
        <tbody>
          ${ERP_MODULES.map(m => {
            const p = permMap[m.key] || {};
            const disWrite = isViewOnly ? 'disabled' : '';
            return `
              <tr>
                <td><strong>${escapeHtml(m.label)}</strong></td>
                <td class="chk-cell"><input type="checkbox" data-perm-mod="${m.key}" data-perm-act="view" ${p.view || p.can_view ? 'checked' : ''} /></td>
                <td class="chk-cell"><input type="checkbox" data-perm-mod="${m.key}" data-perm-act="create" ${(!isViewOnly && (p.create || p.can_create)) ? 'checked' : ''} ${disWrite} /></td>
                <td class="chk-cell"><input type="checkbox" data-perm-mod="${m.key}" data-perm-act="edit" ${(!isViewOnly && (p.edit || p.can_edit)) ? 'checked' : ''} ${disWrite} /></td>
                <td class="chk-cell"><input type="checkbox" data-perm-mod="${m.key}" data-perm-act="delete" ${(!isViewOnly && (p.delete || p.can_delete)) ? 'checked' : ''} ${disWrite} /></td>
                <td class="chk-cell"><input type="checkbox" data-perm-mod="${m.key}" data-perm-act="export" ${p.export || p.can_export ? 'checked' : ''} /></td>
              </tr>
            `;
          }).join('')}
        </tbody>
      </table>
    </div>
  `;
}

function readPermissionMatrixFromContainer(container) {
  const out = {};
  ERP_MODULES.forEach(m => {
    out[m.key] = { view: false, create: false, edit: false, delete: false, export: false };
  });
  container.querySelectorAll('input[data-perm-mod]').forEach(chk => {
    const mod = chk.dataset.permMod;
    const act = chk.dataset.permAct;
    if (out[mod]) out[mod][act] = chk.checked;
  });
  return out;
}

function applyPermissionMatrixToContainer(container, permObj, roleType = 'CUSTOM_ROLE') {
  const isViewOnly = roleType === 'VIEW_ONLY';
  container.querySelectorAll('input[data-perm-mod]').forEach(chk => {
    const mod = chk.dataset.permMod;
    const act = chk.dataset.permAct;
    const src = permObj?.[mod] || {};
    const val = Boolean(src[act] || src['can_' + act]);
    if (isViewOnly && ['create', 'edit', 'delete'].includes(act)) {
      chk.checked = false;
      chk.disabled = true;
    } else {
      chk.disabled = false;
      chk.checked = val;
    }
  });
}

function switchUmTab(tabName) {
  APP_STATE.activeUmTab = tabName;
  document.querySelectorAll('.um-tab-btn').forEach(b => b.classList.toggle('active', b.dataset.umTab === tabName));
  document.querySelectorAll('.um-panel').forEach(p => p.classList.add('hidden'));
  document.getElementById(`um-panel-${tabName}`)?.classList.remove('hidden');
  renderUserManagementView();
}

function openAddUserModal() {
  if (!isOwnerUser()) return;
  const tplOptions = APP_STATE.customRoles.map(r => `<option value="${r.id}">${escapeHtml(r.role_name)} (${escapeHtml(r.role_type)})</option>`).join('');

  openModal('Add New ERP User', `
    <form id="um-add-user-form">
      <div class="alert alert-info text-sm">
        <div>Users sign in with their <strong>Username</strong> + <strong>PIN / Password</strong> (minimum 6 characters required by Supabase Auth). Passwords are never stored or displayed in readable form.</div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label for="um-new-fullname">Full Name *</label>
          <input type="text" id="um-new-fullname" required placeholder="e.g. Father / Kamal" />
        </div>
        <div class="form-group">
          <label for="um-new-username">Username *</label>
          <input type="text" id="um-new-username" required placeholder="e.g. father, stock1" />
        </div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label for="um-new-email">Email (optional)</label>
          <input type="email" id="um-new-email" placeholder="Auto: username@users.ataso.local" />
        </div>
        <div class="form-group">
          <label for="um-new-password">Temporary PIN / Password (min 6 chars) *</label>
          <input type="password" id="um-new-password" required minlength="6" autocomplete="new-password" placeholder="e.g. 200926" />
        </div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label for="um-new-role-type">Role Tier *</label>
          <select id="um-new-role-type">
            <option value="CUSTOM_ROLE">Custom Role</option>
            <option value="VIEW_ONLY">View-Only User (No Write Access)</option>
            <option value="LIMITED_ACCESS">Limited Access User</option>
          </select>
        </div>
        <div class="form-group">
          <label for="um-new-role-label">Role Label *</label>
          <input type="text" id="um-new-role-label" required value="Custom Role" placeholder="e.g. Father — Management View" />
        </div>
        <div class="form-group">
          <label for="um-new-template">Apply Role Template</label>
          <select id="um-new-template">
            <option value="">-- Choose Optional Template --</option>
            ${tplOptions}
          </select>
        </div>
      </div>
      <label class="checkbox-inline mt-1">
        <input type="checkbox" id="um-new-must-change" checked />
        Require user to change PIN / Password on first login
      </label>

      <div class="divider"></div>
      <div class="card-header">
        <h4>Module Permissions</h4>
        <div class="toolbar-actions" style="width:auto;">
          <button type="button" class="btn btn-sm btn-outline" id="um-preset-view-btn">All View Only</button>
          <button type="button" class="btn btn-sm btn-outline" id="um-preset-clear-btn">Clear All</button>
        </div>
      </div>
      <div id="um-add-perm-wrap">${buildModulePermissionMatrixHtml({}, false)}</div>

      <div class="form-actions">
        <button type="button" class="btn btn-outline" onclick="closeModal()">Cancel</button>
        <button type="submit" id="um-create-submit-btn" class="btn btn-primary">Create User Account</button>
      </div>
    </form>
  `, true);

  const roleTypeSel = document.getElementById('um-new-role-type');
  const wrap = document.getElementById('um-add-perm-wrap');
  roleTypeSel.addEventListener('change', () => {
    applyPermissionMatrixToContainer(wrap, readPermissionMatrixFromContainer(wrap), roleTypeSel.value);
  });
  document.getElementById('um-new-template').addEventListener('change', e => {
    const tpl = APP_STATE.customRoles.find(r => r.id === e.target.value);
    if (!tpl) return;
    roleTypeSel.value = tpl.role_type;
    document.getElementById('um-new-role-label').value = tpl.role_name;
    applyPermissionMatrixToContainer(wrap, tpl.permissions || {}, tpl.role_type);
  });
  document.getElementById('um-preset-view-btn').addEventListener('click', () => {
    const allView = Object.fromEntries(ERP_MODULES.map(m => [m.key, { view: true }]));
    applyPermissionMatrixToContainer(wrap, allView, roleTypeSel.value);
  });
  document.getElementById('um-preset-clear-btn').addEventListener('click', () => {
    applyPermissionMatrixToContainer(wrap, {}, roleTypeSel.value);
  });

  document.getElementById('um-add-user-form').addEventListener('submit', async e => {
    e.preventDefault();
    const btn = document.getElementById('um-create-submit-btn');
    const rawUserInput = document.getElementById('um-new-username').value.trim().toLowerCase();
    const rawEmailInput = document.getElementById('um-new-email').value.trim().toLowerCase();
    const permsObj = readPermissionMatrixFromContainer(wrap);
    const hasAnyView = Object.values(permsObj).some(p => p && p.view);
    if (!hasAnyView && !window.confirm('No modules are checked under Module Permissions. Create user with no module access?')) {
      return;
    }

    let finalUsername = rawUserInput;
    let finalEmail = rawEmailInput;
    if (rawUserInput.includes('@')) {
      if (!finalEmail) finalEmail = rawUserInput;
      finalUsername = rawUserInput.split('@')[0];
    }
    finalUsername = finalUsername.replace(/[^a-z0-9._-]/g, '');

    setButtonBusy(btn, true, 'Creating...');
    try {
      const payload = {
        action: 'create_user',
        full_name: document.getElementById('um-new-fullname').value.trim(),
        username: finalUsername,
        email: finalEmail,
        password: document.getElementById('um-new-password').value,
        role_type: roleTypeSel.value,
        role_label: document.getElementById('um-new-role-label').value.trim(),
        must_change_password: document.getElementById('um-new-must-change').checked,
        permissions: permsObj
      };
      const createdRes = await callAdminEdgeFunction(payload);
      closeModal();
      const uname = createdRes?.user?.username || finalUsername;
      showToast(`User "${uname}" (${createdRes?.email || ''}) created securely.`, 'success');
      await loadUserManagementAndSecurityDataSafe();
      renderUserManagementView();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setButtonBusy(btn, false, 'Create User Account');
    }
  });
}

function openViewUserProfileModal(userId) {
  const u = APP_STATE.allUsers.find(x => x.id === userId);
  if (!u) return;
  const uPerms = APP_STATE.allUserPermissions.filter(p => p.user_id === userId);
  const permSummary = (u.is_original_owner || u.role_type === 'OWNER')
    ? '<span class="badge badge-navy">Full Unconditional Super Admin Access (Protected)</span>'
    : (uPerms.filter(p => p.can_view).map(p => {
        const acts = ['view', p.can_create ? 'create' : '', p.can_edit ? 'edit' : '', p.can_delete ? 'delete' : '', p.can_export ? 'export' : ''].filter(Boolean).join(', ');
        return `<tr><td><strong>${escapeHtml(VIEW_META[p.module_key]?.title || p.module_key)}</strong></td><td>${escapeHtml(acts)}</td></tr>`;
      }).join('') || '<tr><td colspan="2" class="text-muted">No modules permitted.</td></tr>');

  openModal(`User Profile — ${u.full_name}`, `
    <div class="sec-last-access-grid">
      <div class="sec-info-tile"><span>Full Name</span><strong>${escapeHtml(u.full_name)}</strong></div>
      <div class="sec-info-tile"><span>Username</span><strong>${escapeHtml(u.username || '-')}</strong></div>
      <div class="sec-info-tile"><span>Auth Email</span><strong>${escapeHtml(u.email)}</strong></div>
      <div class="sec-info-tile"><span>Role Tier</span><strong>${escapeHtml(u.role_type)}</strong></div>
      <div class="sec-info-tile"><span>Role Label</span><strong>${escapeHtml(u.role_label)}</strong></div>
      <div class="sec-info-tile"><span>Status</span><strong>${u.is_removed ? 'Removed' : (u.is_active ? 'Active' : 'Deactivated')}</strong></div>
    </div>
    ${(u.is_original_owner || u.role_type === 'OWNER')
      ? `<div class="mt-1">${permSummary}</div>`
      : `<div class="table-responsive mt-1"><table class="data-table"><thead><tr><th>Module</th><th>Allowed Actions</th></tr></thead><tbody>${permSummary}</tbody></table></div>`}
    <div class="form-actions"><button type="button" class="btn btn-primary" onclick="closeModal()">Close</button></div>
  `, true);
}

function openEditUserPermissionsModal(userId) {
  if (!isOwnerUser()) return;
  const u = APP_STATE.allUsers.find(x => x.id === userId);
  if (!u) return;
  if (u.is_original_owner || u.role_type === 'OWNER') {
    showToast('Original Owner / Super Admin cannot be edited or demoted.', 'warning');
    return;
  }

  const permMap = {};
  APP_STATE.allUserPermissions.filter(p => p.user_id === userId).forEach(p => { permMap[p.module_key] = p; });
  const tplOptions = APP_STATE.customRoles.map(r => `<option value="${r.id}">${escapeHtml(r.role_name)} (${escapeHtml(r.role_type)})</option>`).join('');

  openModal(`Edit User & Permissions — ${u.full_name}`, `
    <form id="um-edit-user-form">
      <div class="form-row">
        <div class="form-group">
          <label for="um-edit-fullname">Full Name *</label>
          <input type="text" id="um-edit-fullname" required value="${escapeHtml(u.full_name)}" />
        </div>
        <div class="form-group">
          <label for="um-edit-username">Username *</label>
          <input type="text" id="um-edit-username" required value="${escapeHtml(u.username || '')}" />
        </div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label for="um-edit-role-type">Role Tier *</label>
          <select id="um-edit-role-type">
            <option value="CUSTOM_ROLE" ${u.role_type === 'CUSTOM_ROLE' ? 'selected' : ''}>Custom Role</option>
            <option value="VIEW_ONLY" ${u.role_type === 'VIEW_ONLY' ? 'selected' : ''}>View-Only User (No Write Access)</option>
            <option value="LIMITED_ACCESS" ${u.role_type === 'LIMITED_ACCESS' ? 'selected' : ''}>Limited Access User</option>
          </select>
        </div>
        <div class="form-group">
          <label for="um-edit-role-label">Role Label *</label>
          <input type="text" id="um-edit-role-label" required value="${escapeHtml(u.role_label)}" />
        </div>
        <div class="form-group">
          <label for="um-edit-template">Apply Role Template</label>
          <select id="um-edit-template">
            <option value="">-- Apply Template --</option>
            ${tplOptions}
          </select>
        </div>
      </div>
      <div class="divider"></div>
      <div id="um-edit-perm-wrap">${buildModulePermissionMatrixHtml(permMap, u.role_type === 'VIEW_ONLY')}</div>
      <div class="form-actions">
        <button type="button" class="btn btn-outline" onclick="closeModal()">Cancel</button>
        <button type="submit" id="um-save-perms-btn" class="btn btn-primary">Save User Permissions</button>
      </div>
    </form>
  `, true);

  const roleTypeSel = document.getElementById('um-edit-role-type');
  const wrap = document.getElementById('um-edit-perm-wrap');
  roleTypeSel.addEventListener('change', () => {
    applyPermissionMatrixToContainer(wrap, readPermissionMatrixFromContainer(wrap), roleTypeSel.value);
  });
  document.getElementById('um-edit-template').addEventListener('change', e => {
    const tpl = APP_STATE.customRoles.find(r => r.id === e.target.value);
    if (!tpl) return;
    roleTypeSel.value = tpl.role_type;
    document.getElementById('um-edit-role-label').value = tpl.role_name;
    applyPermissionMatrixToContainer(wrap, tpl.permissions || {}, tpl.role_type);
  });

  document.getElementById('um-edit-user-form').addEventListener('submit', async e => {
    e.preventDefault();
    const btn = document.getElementById('um-save-perms-btn');
    setButtonBusy(btn, true, 'Saving...');
    try {
      const { error } = await APP_STATE.supabase.rpc('rpc_admin_save_user_permissions', {
        p_target_user_id: userId,
        p_full_name: document.getElementById('um-edit-fullname').value.trim(),
        p_username: document.getElementById('um-edit-username').value.trim(),
        p_role_type: roleTypeSel.value,
        p_role_label: document.getElementById('um-edit-role-label').value.trim(),
        p_permissions: readPermissionMatrixFromContainer(wrap)
      });
      if (error) throw error;
      closeModal();
      showToast('User permissions saved and enforced immediately.', 'success');
      await loadUserManagementAndSecurityDataSafe();
      renderUserManagementView();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setButtonBusy(btn, false, 'Save User Permissions');
    }
  });
}

function openResetUserPasswordModal(userId) {
  if (!isOwnerUser()) return;
  const u = APP_STATE.allUsers.find(x => x.id === userId);
  if (!u) return;
  openModal(`Set Temporary PIN / Password — ${u.full_name}`, `
    <form id="um-reset-pw-form">
      <div class="form-group">
        <label for="um-reset-new-pw">New Temporary PIN / Password (min 6 chars) *</label>
        <input type="password" id="um-reset-new-pw" required minlength="6" autocomplete="new-password" />
      </div>
      <label class="checkbox-inline">
        <input type="checkbox" id="um-reset-must-change" checked />
        Require user to change PIN / Password on next login
      </label>
      <div class="form-actions">
        <button type="button" class="btn btn-outline" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn btn-primary">Update PIN / Password</button>
      </div>
    </form>
  `);
  document.getElementById('um-reset-pw-form').addEventListener('submit', async e => {
    e.preventDefault();
    try {
      await callAdminEdgeFunction({
        action: 'reset_password',
        target_user_id: userId,
        new_password: document.getElementById('um-reset-new-pw').value,
        must_change_password: document.getElementById('um-reset-must-change').checked
      });
      closeModal();
      showToast(`Temporary PIN / Password updated for ${u.full_name}.`, 'success');
      await loadUserManagementAndSecurityDataSafe();
      renderUserManagementView();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

async function toggleUserActiveStatus(userId, activate) {
  if (!isOwnerUser()) return;
  const u = APP_STATE.allUsers.find(x => x.id === userId);
  if (!u) return;
  if (u.is_original_owner || u.role_type === 'OWNER') {
    showToast('Original Owner / Super Admin cannot be deactivated.', 'warning');
    return;
  }
  const verb = activate ? 'Reactivate' : 'Deactivate';
  if (!window.confirm(`${verb} user "${u.full_name}" (${u.username})?`)) return;
  try {
    try {
      await callAdminEdgeFunction({ action: 'set_user_active', target_user_id: userId, is_active: activate });
    } catch (_) {
      const { error } = await APP_STATE.supabase.rpc('rpc_admin_set_user_active', {
        p_target_user_id: userId,
        p_is_active: activate,
        p_reason: `${verb}d via User Management`
      });
      if (error) throw error;
    }
    showToast(`User ${u.full_name} ${activate ? 'reactivated' : 'deactivated'}.`, 'success');
    await loadUserManagementAndSecurityDataSafe();
    renderUserManagementView();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function revokeAllUserSessions(userId) {
  if (!isOwnerUser()) return;
  const u = APP_STATE.allUsers.find(x => x.id === userId);
  if (!u) return;
  if (!window.confirm(`Revoke all active sessions for "${u.full_name}" (${u.username})?`)) return;
  try {
    try {
      await callAdminEdgeFunction({ action: 'revoke_sessions', target_user_id: userId, reason: 'Revoked by Owner from User Management' });
    } catch (_) {
      const sessions = APP_STATE.securitySessions.filter(s => s.user_account_id === userId && s.status === 'ACTIVE');
      for (const s of sessions) {
        await APP_STATE.supabase.rpc('rpc_revoke_erp_session', { p_session_id: s.id, p_reason: 'Revoked by Owner' });
      }
    }
    showToast(`Active sessions revoked for ${u.full_name}.`, 'success');
    await loadUserManagementAndSecurityDataSafe();
    renderUserManagementView();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function confirmRemoveUser(userId) {
  if (!isOwnerUser()) return;
  const u = APP_STATE.allUsers.find(x => x.id === userId);
  if (!u) return;
  if (u.is_original_owner || u.role_type === 'OWNER') {
    showToast('Original Owner / Super Admin cannot be removed.', 'warning');
    return;
  }
  if (!window.confirm(`Remove ERP access for "${u.full_name}" (${u.username})?\n\nTheir login & permissions will be removed, while all historical invoices, dispatches, and audit records remain preserved.`)) {
    return;
  }
  try {
    try {
      await callAdminEdgeFunction({ action: 'remove_user', target_user_id: userId, reason: 'Removed by Owner' });
    } catch (_) {
      const { error } = await APP_STATE.supabase.rpc('rpc_admin_remove_user', {
        p_target_user_id: userId,
        p_reason: 'Removed by Owner'
      });
      if (error) throw error;
    }
    showToast(`Removed ERP access for ${u.full_name} (historical records preserved).`, 'success');
    await loadUserManagementAndSecurityDataSafe();
    renderUserManagementView();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function openCustomRoleModal(roleId = null) {
  if (!isOwnerUser()) return;
  const role = roleId ? APP_STATE.customRoles.find(r => r.id === roleId) : null;
  openModal(role ? `Edit Role Template — ${role.role_name}` : 'Create Custom Role Template', `
    <form id="um-role-tpl-form">
      <div class="form-row">
        <div class="form-group flex-2">
          <label for="um-tpl-name">Role Name *</label>
          <input type="text" id="um-tpl-name" required value="${escapeHtml(role?.role_name || '')}" placeholder="e.g. Father — Management View" />
        </div>
        <div class="form-group">
          <label for="um-tpl-type">Role Type *</label>
          <select id="um-tpl-type">
            <option value="CUSTOM_ROLE" ${(!role || role.role_type === 'CUSTOM_ROLE') ? 'selected' : ''}>Custom Role</option>
            <option value="VIEW_ONLY" ${role?.role_type === 'VIEW_ONLY' ? 'selected' : ''}>View-Only</option>
            <option value="LIMITED_ACCESS" ${role?.role_type === 'LIMITED_ACCESS' ? 'selected' : ''}>Limited Access</option>
          </select>
        </div>
      </div>
      <div class="form-group">
        <label for="um-tpl-desc">Description</label>
        <input type="text" id="um-tpl-desc" value="${escapeHtml(role?.description || '')}" placeholder="What this role can access" />
      </div>
      <div id="um-tpl-perm-wrap">${buildModulePermissionMatrixHtml(role?.permissions || {}, role?.role_type === 'VIEW_ONLY')}</div>
      <div class="form-actions">
        <button type="button" class="btn btn-outline" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn btn-primary">Save Role Template</button>
      </div>
    </form>
  `, true);

  const typeSel = document.getElementById('um-tpl-type');
  const wrap = document.getElementById('um-tpl-perm-wrap');
  typeSel.addEventListener('change', () => {
    applyPermissionMatrixToContainer(wrap, readPermissionMatrixFromContainer(wrap), typeSel.value);
  });

  document.getElementById('um-role-tpl-form').addEventListener('submit', async e => {
    e.preventDefault();
    try {
      const { error } = await APP_STATE.supabase.rpc('rpc_admin_save_custom_role', {
        p_id: roleId,
        p_role_name: document.getElementById('um-tpl-name').value.trim(),
        p_role_type: typeSel.value,
        p_description: document.getElementById('um-tpl-desc').value.trim(),
        p_permissions: readPermissionMatrixFromContainer(wrap)
      });
      if (error) throw error;
      closeModal();
      showToast('Custom role template saved.', 'success');
      await loadUserManagementAndSecurityDataSafe();
      renderUserManagementView();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

async function deleteCustomRoleTemplate(roleId) {
  if (!isOwnerUser()) return;
  if (!window.confirm('Delete this custom role template? Users already assigned to it will keep their saved permissions.')) return;
  try {
    const { error } = await APP_STATE.supabase.rpc('rpc_admin_delete_custom_role', { p_id: roleId });
    if (error) throw error;
    showToast('Custom role template deleted.', 'success');
    await loadUserManagementAndSecurityDataSafe();
    renderUserManagementView();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function revokeDeviceSessionById(sessionId, sessionCode) {
  if (!isOwnerUser()) return;
  const reason = window.prompt(`Revoke session ${sessionCode}?\nEnter reason:`, 'Session revoked by Owner');
  if (reason === null) return;
  try {
    const { error } = await APP_STATE.supabase.rpc('rpc_revoke_erp_session', {
      p_session_id: sessionId,
      p_reason: reason.trim() || 'Session revoked by Owner'
    });
    if (error) throw error;
    showToast(`Session ${sessionCode} revoked.`, 'success');
    await loadUserManagementAndSecurityDataSafe();
    renderUserManagementView();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function getSecurityBadgeMeta(statusOrType) {
  switch (statusOrType) {
    case 'ACTIVE':
    case 'SUCCESS':
    case 'LOGIN_SUCCESS':
      return { label: statusOrType === 'LOGIN_SUCCESS' ? 'Login Success' : (statusOrType === 'ACTIVE' ? 'Active' : 'Success'), badge: 'badge-success' };
    case 'NEW_DEVICE':
    case 'NEW_DEVICE_ALERT':
      return { label: 'New Device Alert', badge: 'badge-warning' };
    case 'EXPIRED':
    case 'SESSION_EXPIRED':
      return { label: 'Session Expired', badge: 'badge-muted' };
    case 'ENDED':
    case 'LOGGED_OUT':
    case 'LOGOUT':
      return { label: 'Logged Out', badge: 'badge-info' };
    case 'REVOKED':
    case 'SESSION_REVOKED':
      return { label: 'Revoked', badge: 'badge-danger' };
    case 'FAILED':
    case 'LOGIN_FAILED':
      return { label: 'Failed Login', badge: 'badge-danger' };
    default:
      return { label: String(statusOrType || '-').replace(/_/g, ' '), badge: 'badge-muted' };
  }
}

function renderUserManagementView() {
  if (!isOwnerUser()) return;

  const totalUsers = APP_STATE.allUsers.filter(u => !u.is_removed);
  const activeCount = totalUsers.filter(u => u.is_active).length;
  const deactCount = totalUsers.filter(u => !u.is_active).length;
  const activeSessCount = APP_STATE.securitySessions.filter(s => s.status === 'ACTIVE').length;

  const setTxt = (id, v) => { const n = document.getElementById(id); if (n) n.textContent = v; };
  setTxt('um-kpi-total', formatNumber(totalUsers.length));
  setTxt('um-kpi-active', formatNumber(activeCount));
  setTxt('um-kpi-deactivated', formatNumber(deactCount));
  setTxt('um-kpi-sessions', formatNumber(activeSessCount));

  // Users Table
  const uTbody = document.getElementById('um-users-tbody');
  if (uTbody) {
    const q = (document.getElementById('um-user-search')?.value || '').trim().toLowerCase();
    const stFilter = document.getElementById('um-user-status-filter')?.value || 'all';
    const users = APP_STATE.allUsers.filter(u => {
      if (stFilter === 'active' && (!u.is_active || u.is_removed)) return false;
      if (stFilter === 'deactivated' && (u.is_active || u.is_removed)) return false;
      if (stFilter === 'removed' && !u.is_removed) return false;
      if (stFilter === 'all' && u.is_removed) return false;
      if (!q) return true;
      return `${u.full_name} ${u.username} ${u.email} ${u.role_label} ${u.role_type}`.toLowerCase().includes(q);
    });

    if (users.length === 0) {
      uTbody.innerHTML = '<tr><td colspan="5" class="text-center text-muted">No users match this filter.</td></tr>';
    } else {
      uTbody.innerHTML = users.map(u => {
        const isOwner = Boolean(u.is_original_owner || u.role_type === 'OWNER');
        const permCount = APP_STATE.allUserPermissions.filter(p => p.user_id === u.id && p.can_view).length;
        const stBadge = u.is_removed
          ? '<span class="badge badge-muted">Removed</span>'
          : (u.is_active ? '<span class="badge badge-success">Active</span>' : '<span class="badge badge-danger">Deactivated</span>');
        return `
          <tr>
            <td>
              <strong>${escapeHtml(u.full_name)}</strong>
              <div class="text-xs text-muted">Username: ${escapeHtml(u.username || '-')} &bull; ${escapeHtml(u.email)}</div>
            </td>
            <td>
              <span class="badge ${isOwner ? 'badge-navy' : 'badge-info'}">${escapeHtml(u.role_type)}</span>
              <div class="text-xs text-muted">${escapeHtml(u.role_label)}</div>
            </td>
            <td>${isOwner ? '<strong>All 15 Modules + User Management (Full Control)</strong>' : `${permCount} / ${ERP_MODULES.length} modules permitted`}</td>
            <td>${stBadge}${u.must_change_password ? '<div><span class="badge badge-warning">Temp PIN</span></div>' : ''}</td>
            <td>
              <div class="table-actions" style="flex-wrap:wrap;">
                <button type="button" class="btn btn-sm btn-outline" onclick="openViewUserProfileModal('${u.id}')">Profile</button>
                ${isOwner ? '<span class="badge badge-navy">Protected Owner</span>' : `
                  ${!u.is_removed ? `
                    <button type="button" class="btn btn-sm btn-outline" onclick="openEditUserPermissionsModal('${u.id}')">Edit / Perms</button>
                    <button type="button" class="btn btn-sm btn-outline" onclick="openResetUserPasswordModal('${u.id}')">Temp PIN</button>
                    <button type="button" class="btn btn-sm ${u.is_active ? 'btn-warning' : 'btn-success'}" onclick="toggleUserActiveStatus('${u.id}', ${!u.is_active})">${u.is_active ? 'Deactivate' : 'Reactivate'}</button>
                    <button type="button" class="btn btn-sm btn-outline-danger" onclick="revokeAllUserSessions('${u.id}')">Revoke Sessions</button>
                    <button type="button" class="btn btn-sm btn-danger" onclick="confirmRemoveUser('${u.id}')">Remove</button>
                  ` : ''}
                `}
              </div>
            </td>
          </tr>
        `;
      }).join('');
    }
  }

  // Custom Roles Table
  const rTbody = document.getElementById('um-roles-tbody');
  if (rTbody) {
    if (APP_STATE.customRoles.length === 0) {
      rTbody.innerHTML = '<tr><td colspan="5" class="text-center text-muted">No custom role templates saved yet.</td></tr>';
    } else {
      rTbody.innerHTML = APP_STATE.customRoles.map(r => {
        const mods = Object.entries(r.permissions || {}).filter(([, p]) => p && p.view).map(([k]) => VIEW_META[k]?.title || k);
        return `
          <tr>
            <td><strong>${escapeHtml(r.role_name)}</strong></td>
            <td><span class="badge badge-info">${escapeHtml(r.role_type)}</span></td>
            <td>${escapeHtml(r.description || '-')}</td>
            <td class="text-sm">${mods.length ? escapeHtml(mods.join(', ')) : '-'}</td>
            <td>
              <div class="table-actions">
                <button type="button" class="btn btn-sm btn-outline" onclick="openCustomRoleModal('${r.id}')">Edit</button>
                <button type="button" class="btn btn-sm btn-danger" onclick="deleteCustomRoleTemplate('${r.id}')">Delete</button>
              </div>
            </td>
          </tr>
        `;
      }).join('');
    }
  }

  // Populate User Filter in Security History
  const secUserSel = document.getElementById('sec-user-filter');
  if (secUserSel) {
    const prev = secUserSel.value || 'all';
    secUserSel.innerHTML = '<option value="all">All Users</option>' + APP_STATE.allUsers.map(u =>
      `<option value="${u.id}">${escapeHtml(u.full_name)} (${escapeHtml(u.username || '-')})</option>`
    ).join('');
    if ([...secUserSel.options].some(o => o.value === prev)) secUserSel.value = prev;
  }

  // Last Access & Security Activity
  const badgeEl = document.getElementById('sec-current-session-badge');
  const myMeta = getSecurityBadgeMeta(APP_STATE.currentSessionStatus);
  if (badgeEl) {
    badgeEl.textContent = APP_STATE.currentSessionCode ? `${myMeta.label} (${APP_STATE.currentSessionCode})` : myMeta.label;
    badgeEl.className = `badge ${myMeta.badge}`;
  }

  const logins = APP_STATE.securityActivity.filter(e => e.event_type === 'LOGIN_SUCCESS');
  const latest = logins[0] || APP_STATE.securityActivity[0] || null;
  const prevLogin = logins[1] || null;
  const latestSess = APP_STATE.securitySessions.find(s => s.id === latest?.session_id) || APP_STATE.securitySessions[0] || null;

  if (latest) {
    setTxt('sec-last-user', `${latest.user_name || '-'} (${latest.username_snapshot || '-'})`);
    setTxt('sec-last-account', latest.user_account_id ? `ID: ${latest.user_account_id}` : '-');
    setTxt('sec-last-datetime', formatDateTime(latest.event_at));
    setTxt('sec-last-device', latest.device_type || 'Unknown Device');
    setTxt('sec-last-model', latest.device_model || 'Model not exposed by browser');
    setTxt('sec-last-browser', latest.browser_display || '-');
    setTxt('sec-last-os', latest.os_display || '-');
    const stMeta = getSecurityBadgeMeta(latestSess ? latestSess.status : latest.login_status);
    setTxt('sec-last-status', stMeta.label);
    setTxt('sec-last-session-code', latest.session_code_snapshot || '-');
  }
  if (prevLogin) {
    setTxt('sec-prev-access', `${formatDateTime(prevLogin.event_at)} — ${prevLogin.user_name}`);
    setTxt('sec-prev-device', `${prevLogin.device_type} • ${prevLogin.browser_display}`);
  } else {
    setTxt('sec-prev-access', 'No previous login recorded');
    setTxt('sec-prev-device', '-');
  }

  const alertEl = document.getElementById('sec-new-device-alert');
  const latestNewDev = APP_STATE.securityActivity.find(e => e.event_type === 'NEW_DEVICE_ALERT');
  if (alertEl && latestNewDev && (Date.now() - new Date(latestNewDev.event_at).getTime()) < 24 * 60 * 60 * 1000) {
    alertEl.innerHTML = `<div><strong>New Device Alert (${escapeHtml(formatDateTime(latestNewDev.event_at))}):</strong> ${escapeHtml(latestNewDev.user_name)} signed in from ${escapeHtml(latestNewDev.device_type)} (${escapeHtml(latestNewDev.os_display)} / ${escapeHtml(latestNewDev.browser_display)}).</div>`;
    alertEl.classList.remove('hidden');
  } else {
    alertEl?.classList.add('hidden');
  }

  const sessTbody = document.getElementById('sec-sessions-tbody');
  if (sessTbody) {
    const list = APP_STATE.securitySessions.slice(0, 40);
    sessTbody.innerHTML = list.length === 0
      ? '<tr><td colspan="8" class="text-center text-muted">No sessions recorded yet.</td></tr>'
      : list.map(s => {
          const m = getSecurityBadgeMeta(s.status);
          const mine = s.id === APP_STATE.currentSessionId;
          return `
            <tr>
              <td><code>${escapeHtml(s.session_code)}</code>${mine ? '<div><span class="badge badge-info">This Device</span></div>' : ''}</td>
              <td><strong>${escapeHtml(s.user_name)}</strong><div class="text-xs text-muted">${escapeHtml(s.username_snapshot || '-')}</div></td>
              <td><strong>${escapeHtml(s.device_type)}</strong><div class="text-xs text-muted">${escapeHtml(s.device_model || '-')}</div></td>
              <td>${escapeHtml(s.os_display)}<div class="text-xs text-muted">${escapeHtml(s.browser_display)}</div></td>
              <td>${formatDateTime(s.started_at)}</td>
              <td>${formatDateTime(s.last_seen_at)}</td>
              <td><span class="badge ${m.badge}">${m.label}</span></td>
              <td>${s.status === 'ACTIVE' ? `<button type="button" class="btn btn-sm btn-outline-danger" onclick="revokeDeviceSessionById('${s.id}', '${escapeHtml(s.session_code)}')">Revoke</button>` : `<span class="text-xs text-muted">${s.ended_at ? formatDateTime(s.ended_at) : '-'}</span>`}</td>
            </tr>
          `;
        }).join('');
  }

  const actTbody = document.getElementById('sec-activity-tbody');
  if (actTbody) {
    const q = (document.getElementById('sec-history-search')?.value || '').trim().toLowerCase();
    const uFilter = document.getElementById('sec-user-filter')?.value || 'all';
    const eFilter = document.getElementById('sec-event-filter')?.value || 'all';
    const dFrom = document.getElementById('sec-date-from')?.value || '';
    const dTo = document.getElementById('sec-date-to')?.value || '';

    const filtered = APP_STATE.securityActivity.filter(ev => {
      const evDate = ev.event_date || getColomboDateString(ev.event_at);
      if (dFrom && evDate < dFrom) return false;
      if (dTo && evDate > dTo) return false;
      if (uFilter !== 'all' && ev.user_account_id !== uFilter && ev.target_user_id !== uFilter) return false;
      if (eFilter !== 'all' && ev.event_type !== eFilter) return false;
      if (!q) return true;
      return `${ev.event_code} ${ev.user_name} ${ev.username_snapshot} ${ev.device_type} ${ev.os_display} ${ev.browser_display} ${ev.session_code_snapshot} ${ev.details}`.toLowerCase().includes(q);
    });

    actTbody.innerHTML = filtered.length === 0
      ? '<tr><td colspan="9" class="text-center text-muted">No security activity matches the selected filters.</td></tr>'
      : filtered.slice(0, 200).map(ev => {
          const em = getSecurityBadgeMeta(ev.event_type);
          const sm = getSecurityBadgeMeta(ev.login_status);
          return `
            <tr>
              <td><code>${escapeHtml(ev.event_code)}</code></td>
              <td>${formatDateTime(ev.event_at)}</td>
              <td><span class="badge ${em.badge}">${em.label}</span></td>
              <td><span class="badge ${sm.badge}">${sm.label}</span></td>
              <td><strong>${escapeHtml(ev.user_name || '-')}</strong><div class="text-xs text-muted">${escapeHtml(ev.username_snapshot || '-')}</div></td>
              <td><strong>${escapeHtml(ev.device_type || '-')}</strong><div class="text-xs text-muted">${escapeHtml(ev.device_model || '-')}</div></td>
              <td>${escapeHtml(ev.os_display || '-')}<div class="text-xs text-muted">${escapeHtml(ev.browser_display || '-')}</div></td>
              <td><code>${escapeHtml(ev.session_code_snapshot || '-')}</code></td>
              <td>${escapeHtml(ev.details || '-')}</td>
            </tr>
          `;
        }).join('');
  }
}

function handleLogoUpload(e) {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = evt => {
    const img = new Image();
    img.onload = () => {
      const maxW = 480;
      const scale = Math.min(1, maxW / img.width);
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/png');
      APP_STATE.pendingLogoDataUrl = dataUrl;
      const previewEl = document.getElementById('set-logo-preview');
      previewEl.src = dataUrl;
      previewEl.classList.remove('hidden');
    };
    img.src = evt.target.result;
  };
  reader.readAsDataURL(file);
}

function resetCompanyLogo() {
  APP_STATE.pendingLogoDataUrl = null;
  document.getElementById('set-logo-upload').value = '';
  const previewEl = document.getElementById('set-logo-preview');
  previewEl.removeAttribute('src');
  previewEl.classList.add('hidden');
}

async function saveCompanySettings(e) {
  e.preventDefault();
  const payload = {
    company_name: document.getElementById('set-company-name').value.trim(),
    address: document.getElementById('set-company-address').value.trim(),
    phone_numbers: document.getElementById('set-company-phones').value.trim(),
    default_first_discount_pct: round2(parseFloat(document.getElementById('set-first-discount').value) || 25),
    updated_by: null,
    updated_at: new Date().toISOString()
  };
  if (APP_STATE.pendingLogoDataUrl !== undefined) {
    payload.logo_data_url = APP_STATE.pendingLogoDataUrl;
  }

  try {
    const { error } = await APP_STATE.supabase.from('company_settings').update(payload).eq('id', 1);
    if (error) throw error;
    APP_STATE.pendingLogoDataUrl = undefined;
    showToast('Company settings saved to Supabase.', 'success');
    await loadAllData();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function exportFullBackup() {
  const snapshot = {
    exported_at: new Date().toISOString(),
    company_settings: APP_STATE.company,
    categories: APP_STATE.categories,
    products: APP_STATE.products,
    customers: APP_STATE.customers,
    salespeople: APP_STATE.salespeople,
    salesperson_product_stock: APP_STATE.salespersonStock,
    customer_invoices: APP_STATE.invoices,
    invoice_items: APP_STATE.invoiceItems,
    factory_dispatches: APP_STATE.factoryDispatches,
    salesperson_dispatches: APP_STATE.salespersonDispatches,
    dispatch_items: APP_STATE.dispatchItems,
    returns: APP_STATE.returns,
    return_items: APP_STATE.returnItems,
    return_approvals: APP_STATE.returnApprovals,
    customer_return_settlements: APP_STATE.returnSettlements,
    stock_movements: APP_STATE.stockMovements
  };
  const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `ATASO_Supabase_Snapshot_${getColomboDateString()}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showToast('Database snapshot JSON downloaded.', 'success');
}

// ----------------------------------------------------------------------------
// 18. EVENT BINDINGS & APPLICATION BOOTSTRAP
// ----------------------------------------------------------------------------
// ============================================================================
// 14. MAIN ERP NOTIFICATION SYSTEM, PERMANENT LOG, 2-HR LOW-STOCK & WEB PUSH
//     Main ATASO ERP operational, inventory, billing, dispatch, returns & security modules ONLY
// ============================================================================
const NOTIFICATION_CATEGORY_META = {
  DASHBOARD: { label: 'Dashboard', badge: 'badge-info', defaultModule: 'dashboard' },
  FACTORY_DISPATCH: { label: 'Factory Dispatch', badge: 'badge-success', defaultModule: 'factory-dispatch' },
  WAREHOUSE_STOCK: { label: 'Warehouse Stock', badge: 'badge-info', defaultModule: 'stock' },
  LOW_STOCK: { label: 'Low-Stock Alert', badge: 'badge-warning', defaultModule: 'stock' },
  STOCK_ADJUSTMENT: { label: 'Stock Adjustment', badge: 'badge-info', defaultModule: 'stock' },
  SALESPERSON_DISPATCH: { label: 'Salesperson Dispatch', badge: 'badge-info', defaultModule: 'salesperson-dispatch' },
  CUSTOMER_BILLING: { label: 'Customer Billing', badge: 'badge-success', defaultModule: 'invoices' },
  CUSTOMER_RETURN: { label: 'Customer Return', badge: 'badge-warning', defaultModule: 'customer-returns' },
  SALESPERSON_RETURN: { label: 'Salesperson Return', badge: 'badge-warning', defaultModule: 'salesperson-returns' },
  INVOICE_CANCELLATION: { label: 'Invoice Cancellation', badge: 'badge-danger', defaultModule: 'invoices' },
  STOCK_REVERSAL: { label: 'Stock Reversal', badge: 'badge-warning', defaultModule: 'invoices' },
  USER_LOGIN_LOGOUT: { label: 'Login / Logout (Owner)', badge: 'badge-neutral', defaultModule: 'user-management' },
  USER_MANAGEMENT: { label: 'User Management (Owner)', badge: 'badge-info', defaultModule: 'user-management' },
  SECURITY_ALERT: { label: 'Security Alert (Owner)', badge: 'badge-danger', defaultModule: 'user-management' },
  SYSTEM_ERROR: { label: 'System Error (Owner)', badge: 'badge-danger', defaultModule: 'dashboard' }
};

function isNotificationVisibleToCurrentUser(n) {
  if (!n || !isOwnerUser()) return false;
  return Boolean(NOTIFICATION_CATEGORY_META[n.category]);
}

function getVisibleNotifications() {
  return (APP_STATE.notifications || []).filter(isNotificationVisibleToCurrentUser);
}

function isNotificationRead(notifId) {
  return APP_STATE.notificationReadIds instanceof Set && APP_STATE.notificationReadIds.has(notifId);
}

function getUnreadNotificationsCount() {
  return getVisibleNotifications().filter(n => !isNotificationRead(n.id)).length;
}

async function loadNotificationsDataSafe() {
  if (!APP_STATE.supabase || !APP_STATE.profile?.id) return;
  if (!isOwnerUser()) {
    APP_STATE.notifications = [];
    APP_STATE.notificationReadIds = new Set();
    APP_STATE.pushSubscriptions = [];
    APP_STATE.notificationState = null;
    return;
  }
  try {
    const [notifsRes, readsRes, subsRes, stateRes] = await Promise.all([
      APP_STATE.supabase
        .from('erp_notifications')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(400),
      APP_STATE.supabase
        .from('erp_notification_reads')
        .select('notification_id')
        .eq('user_id', APP_STATE.profile.id)
        .limit(1000),
      APP_STATE.supabase
        .from('erp_push_subscriptions')
        .select('*')
        .eq('is_active', true)
        .order('updated_at', { ascending: false }),
      APP_STATE.supabase
        .from('erp_notification_state')
        .select('*')
        .eq('id', 1)
        .maybeSingle()
    ]);

    if (notifsRes.error) {
      const msg = String(notifsRes.error.message || '').toLowerCase();
      if (msg.includes('does not exist') || notifsRes.error.code === '42P01' || notifsRes.error.code === 'PGRST205') {
        APP_STATE.notificationsSchemaReady = false;
        APP_STATE.notifications = [];
        APP_STATE.notificationReadIds = new Set();
        APP_STATE.pushSubscriptions = [];
        APP_STATE.notificationState = null;
        return;
      }
      throw notifsRes.error;
    }

    const prevReady = Boolean(APP_STATE._notifBaselineReady);
    if (!(APP_STATE._seenNotifIds instanceof Set)) APP_STATE._seenNotifIds = new Set();

    APP_STATE.notificationsSchemaReady = true;
    APP_STATE.notifications = notifsRes.data || [];
    APP_STATE.notificationReadIds = new Set((readsRes?.data || []).map(r => r.notification_id));
    APP_STATE.pushSubscriptions = subsRes?.data || [];
    APP_STATE.notificationState = stateRes?.data || null;

    if (!prevReady) {
      APP_STATE.notifications.forEach(n => APP_STATE._seenNotifIds.add(n.id));
      APP_STATE._notifBaselineReady = true;
    } else {
      // Catch notifications that arrived while mobile WebSocket slept/reconnected
      const tenMinsAgo = Date.now() - 10 * 60 * 1000;
      const unseenRecent = APP_STATE.notifications.filter(n =>
        n?.id &&
        !APP_STATE._seenNotifIds.has(n.id) &&
        !APP_STATE.notificationReadIds.has(n.id) &&
        new Date(n.created_at).getTime() >= tenMinsAgo
      );
      APP_STATE.notifications.forEach(n => APP_STATE._seenNotifIds.add(n.id));
      if (unseenRecent.length > 0) {
        handleRealtimeNotificationInsert(unseenRecent[0]);
      }
    }
  } catch (err) {
    console.warn('[Notifications] Load skipped:', err?.message || err);
  }
}

function updateNotificationBadges() {
  const unread = getUnreadNotificationsCount();
  const label = unread > 99 ? '99+' : String(unread);
  ['notif-unread-badge', 'nav-notif-badge'].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = label;
    el.classList.toggle('hidden', unread <= 0);
  });
}

function toggleQuickNotificationPopover(forceOpen) {
  const pop = document.getElementById('notif-quick-popover');
  if (!pop) return;
  const shouldOpen = typeof forceOpen === 'boolean' ? forceOpen : pop.classList.contains('hidden');
  pop.classList.toggle('hidden', !shouldOpen);
  if (shouldOpen) {
    renderQuickNotificationPopover();
  }
}

function renderQuickNotificationPopover() {
  const listEl = document.getElementById('notif-quick-list');
  const sumEl = document.getElementById('notif-popover-summary');
  if (!listEl) return;

  if (!APP_STATE.notificationsSchemaReady) {
    if (sumEl) sumEl.textContent = 'SQL setup needed';
    listEl.innerHTML = `
      <div class="alert alert-warning text-sm" style="margin:6px;">
        <div>Run the updated <strong>database.sql</strong> (Section 15) in Supabase SQL Editor to activate Notification Centre tables &amp; triggers.</div>
      </div>`;
    return;
  }

  const visible = getVisibleNotifications();
  const unread = visible.filter(n => !isNotificationRead(n.id)).length;
  if (sumEl) sumEl.textContent = `${unread} unread of ${visible.length} visible alerts`;

  if (!visible.length) {
    listEl.innerHTML = '<div class="empty-state" style="padding:20px;">No notifications recorded yet.</div>';
    return;
  }

  listEl.innerHTML = visible.slice(0, 12).map(n => {
    const read = isNotificationRead(n.id);
    const meta = NOTIFICATION_CATEGORY_META[n.category] || { label: n.category, badge: 'badge-info' };
    return `
      <div class="notif-item-card sev-${escapeHtml(n.severity || 'INFO')} ${read ? '' : 'is-unread'}" data-open-notif="${escapeHtml(n.id)}">
        <div class="notif-item-top">
          <span class="badge ${escapeHtml(meta.badge)}">${escapeHtml(meta.label)}</span>
          <span class="text-sm text-muted">${escapeHtml(formatDateTime(n.created_at))}</span>
        </div>
        <div class="notif-item-title">
          ${read ? '' : '<span class="notif-unread-dot" aria-label="Unread"></span>'}${escapeHtml(n.title)}
        </div>
        <div class="notif-item-msg">${escapeHtml(n.message)}</div>
        <div class="notif-item-meta">
          <span>Actor: ${escapeHtml(n.actor_name || 'System')}</span>
          ${n.reference_code ? `<span>Ref: ${escapeHtml(n.reference_code)}</span>` : ''}
        </div>
      </div>`;
  }).join('');

  listEl.querySelectorAll('[data-open-notif]').forEach(card => {
    card.addEventListener('click', () => {
      toggleQuickNotificationPopover(false);
      openNotificationTarget(card.dataset.openNotif);
    });
  });
}

function getNotificationSeverityBadgeClass(severity) {
  switch (String(severity || 'INFO').toUpperCase()) {
    case 'CRITICAL': return 'badge-danger';
    case 'WARNING': return 'badge-warning';
    case 'SUCCESS': return 'badge-success';
    default: return 'badge-info';
  }
}

function renderNotificationsView() {
  const tbody = document.getElementById('notifications-tbody');
  if (!tbody) return;

  const visible = getVisibleNotifications();
  const unreadCount = visible.filter(n => !isNotificationRead(n.id)).length;
  const lowStockCount = visible.filter(n => n.category === 'LOW_STOCK').length;
  const ownerAlertsCount = visible.filter(n => n.target_scope === 'OWNER_ONLY').length;

  const setText = (id, v) => {
    const el = document.getElementById(id);
    if (el) el.textContent = v;
  };
  setText('notif-kpi-unread', formatNumber(unreadCount));
  setText('notif-kpi-total', formatNumber(visible.length));
  setText('notif-kpi-low-stock', formatNumber(lowStockCount));
  setText('notif-kpi-owner', isOwnerUser() ? formatNumber(ownerAlertsCount) : 'Owner Only');

  const schedMetaEl = document.getElementById('notif-low-stock-schedule-meta');
  if (schedMetaEl) {
    const st = APP_STATE.notificationState;
    if (!APP_STATE.notificationsSchemaReady) {
      schedMetaEl.textContent = 'Database Migration Pending: Run updated database.sql (Section 15) in Supabase SQL Editor.';
    } else if (st?.last_low_stock_check_at) {
      schedMetaEl.textContent = `2-Hour Low-Stock Monitor: Last check ${formatDateTime(st.last_low_stock_check_at)} — ${st.last_low_stock_count} low stock (${st.last_out_of_stock_count} out of stock)`;
    } else {
      schedMetaEl.textContent = '2-Hour Low-Stock Monitor: Automatic schedule active (Owner session / Supabase pg_cron every 2 hours).';
    }
  }

  refreshPushBannerUi();

  if (!APP_STATE.notificationsSchemaReady) {
    tbody.innerHTML = `
      <tr>
        <td colspan="7">
          <div class="alert alert-warning" style="margin:8px 0;">
            <div>
              <strong>SQL Migration Required:</strong> Please run the updated <strong>database.sql</strong> (Section 15 — Main ERP Notification System) in your Supabase SQL Editor, then click Sync.
            </div>
          </div>
        </td>
      </tr>`;
    return;
  }

  const q = (document.getElementById('notif-search-input')?.value || '').trim().toLowerCase();
  const cat = document.getElementById('notif-category-filter')?.value || 'ALL';
  const sev = document.getElementById('notif-severity-filter')?.value || 'ALL';
  const readFilter = document.getElementById('notif-read-filter')?.value || 'ALL';
  const dFrom = document.getElementById('notif-date-from')?.value || '';
  const dTo = document.getElementById('notif-date-to')?.value || '';

  const filtered = visible.filter(n => {
    const read = isNotificationRead(n.id);
    if (cat !== 'ALL' && n.category !== cat) return false;
    if (sev !== 'ALL' && n.severity !== sev) return false;
    if (readFilter === 'UNREAD' && read) return false;
    if (readFilter === 'READ' && !read) return false;
    const dStr = getColomboDateString(n.created_at);
    if (dFrom && dStr < dFrom) return false;
    if (dTo && dStr > dTo) return false;
    if (q) {
      const hay = `${n.notification_code} ${n.title} ${n.message} ${n.reference_code} ${n.actor_name} ${n.category}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (!filtered.length) {
    tbody.innerHTML = '<tr><td colspan="7" class="empty-state">No notifications match the selected filters.</td></tr>';
    return;
  }

  tbody.innerHTML = filtered.map(n => {
    const read = isNotificationRead(n.id);
    const meta = NOTIFICATION_CATEGORY_META[n.category] || { label: n.category, badge: 'badge-info' };
    const sevClass = getNotificationSeverityBadgeClass(n.severity);
    return `
      <tr class="${read ? '' : 'notif-row-unread'}">
        <td data-label="Status">
          ${read
            ? '<span class="badge badge-neutral">Read</span>'
            : '<span class="badge badge-danger"><span class="notif-unread-dot" style="background:#fff;margin-right:4px;"></span>Unread</span>'}
          <div style="margin-top:4px;"><span class="badge ${escapeHtml(sevClass)}">${escapeHtml(n.severity || 'INFO')}</span></div>
        </td>
        <td data-label="Date & Time">
          <div>${escapeHtml(formatDateTime(n.created_at))}</div>
          <small class="text-muted">${escapeHtml(n.notification_code || '')}</small>
        </td>
        <td data-label="Category">
          <span class="badge ${escapeHtml(meta.badge)}">${escapeHtml(meta.label)}</span>
          ${n.target_scope === 'OWNER_ONLY' ? '<div style="margin-top:4px;"><span class="badge badge-neutral">Owner Only</span></div>' : ''}
        </td>
        <td data-label="Title & Details">
          <strong style="color:var(--navy);">${escapeHtml(n.title)}</strong>
          <div class="text-sm text-muted" style="margin-top:2px;">${escapeHtml(n.message)}</div>
        </td>
        <td data-label="Reference">${escapeHtml(n.reference_code || '-')}</td>
        <td data-label="Actor">${escapeHtml(n.actor_name || 'System')}</td>
        <td data-label="Actions">
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button type="button" class="btn btn-primary btn-xs" data-notif-open="${escapeHtml(n.id)}">Open</button>
            ${read ? '' : `<button type="button" class="btn btn-outline btn-xs" data-notif-read="${escapeHtml(n.id)}">Mark Read</button>`}
          </div>
        </td>
      </tr>`;
  }).join('');

  tbody.querySelectorAll('[data-notif-open]').forEach(btn => {
    btn.addEventListener('click', () => openNotificationTarget(btn.dataset.notifOpen));
  });
  tbody.querySelectorAll('[data-notif-read]').forEach(btn => {
    btn.addEventListener('click', () => markNotificationRead(btn.dataset.notifRead, false));
  });
}

async function markNotificationRead(notificationId = null, markAll = false) {
  if (!APP_STATE.supabase || !APP_STATE.notificationsSchemaReady) return;
  try {
    if (markAll) {
      getVisibleNotifications().forEach(n => APP_STATE.notificationReadIds.add(n.id));
    } else if (notificationId) {
      APP_STATE.notificationReadIds.add(notificationId);
    }
    updateNotificationBadges();
    if (APP_STATE.currentView === 'notifications') renderNotificationsView();
    if (!document.getElementById('notif-quick-popover')?.classList.contains('hidden')) {
      renderQuickNotificationPopover();
    }

    const { error } = await APP_STATE.supabase.rpc('rpc_mark_notification_read', {
      p_notification_id: markAll ? null : notificationId,
      p_mark_all: Boolean(markAll)
    });
    if (error) throw error;
    if (markAll) showToast('All visible notifications marked as read.', 'success');
  } catch (err) {
    console.warn('[Notifications] Mark read failed:', err?.message || err);
  }
}

async function openNotificationTarget(notifId) {
  const n = (APP_STATE.notifications || []).find(x => x.id === notifId);
  if (!n) return;
  if (!isNotificationRead(n.id)) {
    markNotificationRead(n.id, false);
  }

  const targetView = n.module_key && VIEW_META[n.module_key]
    ? n.module_key
    : (NOTIFICATION_CATEGORY_META[n.category]?.defaultModule || 'dashboard');

  if (n.reference_type === 'CUSTOMER_INVOICE' && n.reference_id && APP_STATE.invoices.some(i => i.id === n.reference_id)) {
    navigateTo(hasPerm('invoices', 'view') ? 'invoices' : targetView);
    if (hasPerm('invoices', 'view') && typeof viewInvoiceModal === 'function') {
      setTimeout(() => viewInvoiceModal(n.reference_id), 60);
    }
    return;
  }
  if (n.reference_type === 'SALESPERSON_DISPATCH' && n.reference_id && APP_STATE.salespersonDispatches.some(d => d.id === n.reference_id)) {
    const viewName = hasPerm('salesperson-invoices', 'view') ? 'salesperson-invoices' : targetView;
    navigateTo(viewName);
    if (hasPerm(viewName, 'view') && typeof viewDispatchNoteModal === 'function') {
      setTimeout(() => viewDispatchNoteModal('salesperson', n.reference_id), 60);
    }
    return;
  }
  if (n.reference_type === 'FACTORY_DISPATCH' && n.reference_id && APP_STATE.factoryDispatches.some(d => d.id === n.reference_id)) {
    navigateTo('factory-dispatch');
    if (hasPerm('factory-dispatch', 'view') && typeof viewDispatchNoteModal === 'function') {
      setTimeout(() => viewDispatchNoteModal('factory', n.reference_id), 60);
    }
    return;
  }
  if ((n.reference_type === 'CUSTOMER_RETURN' || n.reference_type === 'SALESPERSON_RETURN') && n.reference_id && APP_STATE.returns.some(r => r.id === n.reference_id)) {
    const rView = n.reference_type === 'SALESPERSON_RETURN' ? 'salesperson-returns' : 'customer-returns';
    navigateTo(rView);
    if (hasPerm(rView, 'view') && typeof viewReturnModal === 'function') {
      setTimeout(() => viewReturnModal(n.reference_id), 60);
    }
    return;
  }

  navigateTo(targetView);
}

let _erpAudioCtx = null;

function isNotificationRingtoneEnabled() {
  try {
    return localStorage.getItem('ATASO_NOTIF_RINGTONE') !== '0';
  } catch (_) {
    return true;
  }
}

function unlockNotificationAudio() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!_erpAudioCtx) {
      _erpAudioCtx = new AudioCtx();
    }
    if (_erpAudioCtx.state === 'suspended') {
      _erpAudioCtx.resume().catch(() => {});
    }
    return _erpAudioCtx;
  } catch (_) {
    return null;
  }
}

function playErpNotificationRingtone(severity = 'INFO', forcePlay = false) {
  if (!forcePlay && !isNotificationRingtoneEnabled()) return false;
  try {
    const ctx = unlockNotificationAudio();
    if (!ctx) return false;
    const isUrgent = severity === 'CRITICAL' || severity === 'WARNING';
    // Distinct musical ERP ringtone chimes synthesized cleanly without external MP3 dependencies
    const pattern = isUrgent
      ? [
          { freq: 880, start: 0.0, dur: 0.14 },
          { freq: 1174.66, start: 0.16, dur: 0.16 },
          { freq: 880, start: 0.38, dur: 0.14 },
          { freq: 1174.66, start: 0.54, dur: 0.24 }
        ]
      : [
          { freq: 659.25, start: 0.0, dur: 0.12 },
          { freq: 880, start: 0.14, dur: 0.14 },
          { freq: 1046.5, start: 0.3, dur: 0.24 }
        ];

    const now = ctx.currentTime + 0.02;
    pattern.forEach(note => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = isUrgent ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(note.freq, now + note.start);
      gain.gain.setValueAtTime(0.001, now + note.start);
      gain.gain.exponentialRampToValueAtTime(isUrgent ? 0.28 : 0.22, now + note.start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + note.start + note.dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + note.start);
      osc.stop(now + note.start + note.dur + 0.02);
    });

    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(isUrgent ? [250, 120, 250, 120, 350] : [180, 90, 180]);
    }
    return true;
  } catch (_) {
    return false;
  }
}

function toggleNotificationRingtone() {
  const next = !isNotificationRingtoneEnabled();
  try {
    localStorage.setItem('ATASO_NOTIF_RINGTONE', next ? '1' : '0');
  } catch (_) {}
  if (next) {
    playErpNotificationRingtone('INFO', true);
  }
  refreshPushBannerUi();
  showToast(next ? 'Notification Ringtone turned ON.' : 'Notification Ringtone muted.', 'info');
}

function handleRealtimeNotificationInsert(row) {
  if (!row || !row.id) return;
  if (!isOwnerUser() || !isNotificationVisibleToCurrentUser(row)) return;
  if (APP_STATE._seenNotifIds instanceof Set) {
    APP_STATE._seenNotifIds.add(row.id);
  }
  if (APP_STATE.lastPushedNotifIds.has(row.id)) return;
  APP_STATE.lastPushedNotifIds.add(row.id);
  if (APP_STATE.lastPushedNotifIds.size > 300) {
    APP_STATE.lastPushedNotifIds.clear();
    APP_STATE.lastPushedNotifIds.add(row.id);
  }

  const toastKind = row.severity === 'CRITICAL'
    ? 'error'
    : (row.severity === 'WARNING' ? 'warning' : (row.severity === 'SUCCESS' ? 'success' : 'info'));
  showToast(`${row.title}`, toastKind);
  playErpNotificationRingtone(row.severity || 'INFO', false);

  // Foreground / OS Notification API if Owner granted Notification permission on this device
  if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
    const opts = {
      body: row.message || '',
      tag: `ataso-notif-${row.id}`,
      silent: false,
      renotify: true,
      data: { notification_id: row.id, module_key: row.module_key || 'dashboard' }
    };
    if (APP_STATE.pushRegistration?.showNotification) {
      APP_STATE.pushRegistration.showNotification(row.title || 'ATASO ERP Alert', opts).catch(() => {});
    } else if (document.visibilityState !== 'visible') {
      try { new Notification(row.title || 'ATASO ERP Alert', opts); } catch (_) {}
    }
  }

  // Ensure background push reaches all other Owner devices (PC + mobile) even if webhook is delayed
  if (!row.push_dispatched) {
    scheduleEdgePushFlush();
  }
}

async function callPushEdgeFunction(payload) {
  const sb = APP_STATE.supabase;
  const cfg = window.ATASO_SUPABASE_CONFIG || {};
  if (!sb || !cfg.SUPABASE_URL || !cfg.SUPABASE_PUBLISHABLE_KEY) {
    throw new Error('Missing Supabase configuration.');
  }

  const getFreshToken = async (forceRefresh = false) => {
    if (forceRefresh) {
      const { data: refData } = await sb.auth.refreshSession();
      if (refData?.session?.access_token) return refData.session.access_token;
    }
    const { data: sessData } = await sb.auth.getSession();
    const sess = sessData?.session;
    const expMs = Number(sess?.expires_at || 0) * 1000;
    if (!sess?.access_token || (expMs && expMs < Date.now() + 60000)) {
      const { data: refData } = await sb.auth.refreshSession();
      if (refData?.session?.access_token) return refData.session.access_token;
    }
    return sess?.access_token || '';
  };

  let token = await getFreshToken(false);
  if (!token) throw new Error('Authentication session expired. Please Sign Out and Sign In again.');

  const url = `${cfg.SUPABASE_URL.trim().replace(/\/$/, '')}/functions/v1/push-notifications`;
  const doPost = async authToken => {
    const resp = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'apikey': cfg.SUPABASE_PUBLISHABLE_KEY.trim(),
        'Authorization': `Bearer ${authToken}`
      },
      body: JSON.stringify(payload || {})
    });
    let parsed = null;
    let rawText = '';
    try {
      rawText = await resp.text();
      parsed = rawText ? JSON.parse(rawText) : null;
    } catch (_) {}
    return { resp, parsed, rawText };
  };

  let { resp, parsed, rawText } = await doPost(token);
  if (resp.status === 401) {
    // Auto-refresh stale/expired cached JWT once and retry
    const refreshed = await getFreshToken(true);
    if (refreshed && refreshed !== token) {
      token = refreshed;
      ({ resp, parsed, rawText } = await doPost(token));
    }
  }

  if (!resp.ok) {
    const serverMsg = parsed?.error || parsed?.message || rawText?.slice(0, 180) || '';
    if (resp.status === 404) {
      throw new Error('Edge Function "push-notifications" is not deployed yet in Supabase Edge Functions.');
    }
    if (resp.status === 401) {
      if (/invalid or expired session|jwt|expired/i.test(serverMsg)) {
        throw new Error(`Session expired (${serverMsg}). Click Sign Out and Sign In again, then tap Enable Device Push.`);
      }
      throw new Error(`Push Edge Function authorization failed (HTTP 401). Turn OFF "Verify JWT" in Supabase -> push-notifications settings, then re-test. ${serverMsg}`);
    }
    throw new Error(serverMsg || `Push Edge Function error (HTTP ${resp.status}).`);
  }
  return parsed || {};
}

let edgePushFlushTimer = null;
function scheduleEdgePushFlush() {
  if (edgePushFlushTimer || !APP_STATE.supabase) return;
  edgePushFlushTimer = setTimeout(async () => {
    edgePushFlushTimer = null;
    try {
      await callPushEdgeFunction({ action: 'dispatch_pending' });
    } catch (_) {
      // Fail silently in background flush so UI stays smooth.
    }
  }, 1500);
}

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function isIosNonStandalone() {
  const ua = navigator.userAgent || '';
  const isIos = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (!isIos) return false;
  const standalone = window.matchMedia?.('(display-mode: standalone)')?.matches || window.navigator.standalone === true;
  return !standalone;
}

async function syncExistingBrowserPushSubscription() {
  if (!APP_STATE.supabase || !isOwnerUser()) return;
  try {
    const reg = APP_STATE.pushRegistration || await navigator.serviceWorker?.getRegistration();
    const sub = reg?.pushManager ? await reg.pushManager.getSubscription() : null;
    if (!sub) return;
    const subJson = sub.toJSON();
    const dev = APP_STATE.currentDeviceInfo || await detectErpDeviceInfo();
    const deviceLabel = [dev.device_type, dev.os_display, dev.browser_display].filter(Boolean).join(' • ');
    await APP_STATE.supabase.rpc('rpc_upsert_push_subscription', {
      p_endpoint: subJson.endpoint,
      p_p256dh: subJson.keys?.p256dh || '',
      p_auth: subJson.keys?.auth || '',
      p_device_label: deviceLabel || 'Owner Device',
      p_user_agent: navigator.userAgent || ''
    });
  } catch (_) {}
}

async function initWebPushSupport() {
  if (!isOwnerUser()) return;
  if (!('serviceWorker' in navigator)) {
    refreshPushBannerUi();
    return;
  }
  try {
    const reg = await navigator.serviceWorker.register('./sw.js');
    APP_STATE.pushRegistration = reg;

    if (!APP_STATE._swMessageBound) {
      APP_STATE._swMessageBound = true;
      navigator.serviceWorker.addEventListener('message', event => {
        const d = event?.data;
        if (d?.type === 'ATASO_NOTIFICATION_CLICK') {
          if (d.notification_id) {
            openNotificationTarget(d.notification_id);
          } else if (d.module_key && VIEW_META[d.module_key]) {
            navigateTo(d.module_key);
          } else {
            navigateTo('notifications');
          }
        } else if (d?.type === 'ATASO_PUSH_RECEIVED') {
          playErpNotificationRingtone(d.severity || 'INFO', false);
        }
      });
    }
    await syncExistingBrowserPushSubscription();
    await loadNotificationsDataSafe();
    if (!APP_STATE.pushVapidPublicKey) {
      try {
        const vData = await callPushEdgeFunction({ action: 'get_vapid_public_key' });
        APP_STATE.pushVapidPublicKey = vData?.vapid_public_key || vData?.publicKey || '';
      } catch (_) {}
    }
  } catch (err) {
    console.warn('[Push] Service Worker registration skipped:', err?.message || err);
  }
  await refreshPushBannerUi();
}

async function refreshPushBannerUi() {
  const badgeEl = document.getElementById('notif-push-status-badge');
  const descEl = document.getElementById('notif-push-status-desc');
  const enableBtn = document.getElementById('notif-enable-push-btn');
  const disableBtn = document.getElementById('notif-disable-push-btn');
  const soundBadge = document.getElementById('notif-sound-badge');
  const soundToggleBtn = document.getElementById('notif-sound-toggle-btn');
  const devicesEl = document.getElementById('notif-devices-list');
  if (!badgeEl || !descEl) return;

  const soundOn = isNotificationRingtoneEnabled();
  if (soundBadge) {
    soundBadge.textContent = soundOn ? 'Ringtone: ON' : 'Ringtone: OFF';
    soundBadge.className = `badge ${soundOn ? 'badge-success' : 'badge-neutral'}`;
  }
  if (soundToggleBtn) {
    soundToggleBtn.textContent = soundOn ? 'Ringtone: ON' : 'Ringtone: OFF';
  }

  const activeSubs = APP_STATE.pushSubscriptions || [];
  if (devicesEl) {
    if (!isOwnerUser()) {
      devicesEl.innerHTML = '';
    } else if (activeSubs.length === 0) {
      devicesEl.innerHTML = 'Registered Super Admin Devices: <strong>None yet</strong> (enable on your iPhone, Android, or PC).';
    } else {
      devicesEl.innerHTML = `Registered Super Admin Devices (${activeSubs.length}): ` +
        activeSubs.map(s => `
          <span class="badge ${s.last_error ? 'badge-warning' : 'badge-neutral'}" style="margin:2px 4px 2px 0;" title="${escapeHtml(s.last_error || 'Active')}">
            ${escapeHtml(s.device_label || 'Owner Device')}
            <button type="button" data-remove-push-endpoint="${escapeHtml(s.endpoint)}" style="background:none;border:none;color:inherit;margin-left:4px;cursor:pointer;font-weight:800;" title="Remove device">&times;</button>
          </span>`).join('');
      devicesEl.querySelectorAll('[data-remove-push-endpoint]').forEach(btn => {
        btn.addEventListener('click', async () => {
          const ep = btn.dataset.removePushEndpoint;
          try {
            await APP_STATE.supabase.rpc('rpc_deactivate_push_subscription', { p_endpoint: ep });
            await loadNotificationsDataSafe();
            await refreshPushBannerUi();
            showToast('Device push registration removed.', 'info');
          } catch (err) {
            showToast(err.message || 'Failed removing device.', 'error');
          }
        });
      });
    }
  }

  if (isIosNonStandalone()) {
    badgeEl.textContent = 'iOS Home Screen Required';
    badgeEl.className = 'badge badge-warning';
    descEl.textContent = 'On iPhone/iPad Safari, tap Share -> "Add to Home Screen", then open the installed ATASO ERP app to enable Web Push alerts.';
    if (enableBtn) enableBtn.classList.add('hidden');
    if (disableBtn) disableBtn.classList.add('hidden');
    return;
  }

  if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) {
    badgeEl.textContent = 'In-App Alerts Only';
    badgeEl.className = 'badge badge-neutral';
    descEl.textContent = 'This browser does not support Web Push API; real-time in-app alerts remain active.';
    if (enableBtn) enableBtn.classList.add('hidden');
    if (disableBtn) disableBtn.classList.add('hidden');
    return;
  }

  if (Notification.permission === 'denied') {
    badgeEl.textContent = 'Browser Permission Blocked';
    badgeEl.className = 'badge badge-danger';
    descEl.textContent = 'Notifications are blocked in your browser settings for this site. Allow notifications in browser site settings, then click Sync.';
    if (enableBtn) enableBtn.classList.add('hidden');
    if (disableBtn) disableBtn.classList.add('hidden');
    return;
  }

  let hasSub = false;
  try {
    const reg = APP_STATE.pushRegistration || await navigator.serviceWorker.getRegistration();
    if (reg?.pushManager) {
      const sub = await reg.pushManager.getSubscription();
      hasSub = Boolean(sub);
    }
  } catch (_) {}

  const subCount = (APP_STATE.pushSubscriptions || []).length;
  const subErr = (APP_STATE.pushSubscriptions || []).find(s => s.last_error)?.last_error || '';
  const recentUnpushedCount = (APP_STATE.notifications || []).filter(n =>
    !n.push_dispatched && (Date.now() - new Date(n.created_at).getTime()) < 24 * 60 * 60 * 1000
  ).length;

  if (hasSub) {
    badgeEl.textContent = subCount > 0 ? `Device Push Active (${subCount} device${subCount === 1 ? '' : 's'})` : 'Device Push Active';
    badgeEl.className = 'badge badge-success';
    if (subErr) {
      descEl.textContent = `Warning on push delivery: ${subErr}. Tap Send Test Alert after fixing or re-enabling.`;
    } else if (recentUnpushedCount > 0) {
      descEl.textContent = `Device push active, but ${recentUnpushedCount} recent alert(s) show Webhook not dispatched yet—check Supabase -> Integrations -> Webhooks (ataso_erp_push_webhook on public.erp_notifications INSERT).`;
    } else {
      descEl.textContent = 'This device is subscribed for real-time Main ERP mobile/PC background push notifications (even when locked) & 2-hour low-stock alerts.';
    }
    if (enableBtn) enableBtn.classList.add('hidden');
    if (disableBtn) disableBtn.classList.remove('hidden');
  } else {
    badgeEl.textContent = 'Not Enabled on Device';
    badgeEl.className = 'badge badge-info';
    descEl.textContent = 'Click "Enable Device Push" to receive real-time alerts even when the browser is minimized (requires deployed push-notifications Edge Function & VAPID keys).';
    if (enableBtn) enableBtn.classList.remove('hidden');
    if (disableBtn) disableBtn.classList.add('hidden');
  }
}

async function enableDeviceWebPush() {
  if (!APP_STATE.supabase) return;
  if (isIosNonStandalone()) {
    showToast('On iPhone/iPad, tap Share -> Add to Home Screen first.', 'warning');
    return;
  }
  if (!('Notification' in window) || !('PushManager' in window) || !('serviceWorker' in navigator)) {
    showToast('Web Push is not supported in this browser.', 'warning');
    return;
  }

  const btn = document.getElementById('notif-enable-push-btn');
  setButtonBusy(btn, true, 'Enabling...');
  try {
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') {
      showToast('Notification permission was not granted.', 'warning');
      await refreshPushBannerUi();
      return;
    }

    const reg = APP_STATE.pushRegistration || await navigator.serviceWorker.register('./sw.js');
    APP_STATE.pushRegistration = reg;
    await navigator.serviceWorker.ready;

    let vapidKey = APP_STATE.pushVapidPublicKey;
    if (!vapidKey) {
      const vData = await callPushEdgeFunction({ action: 'get_vapid_public_key' });
      const resolvedKey = vData?.vapid_public_key || vData?.publicKey || '';
      if (!resolvedKey || vData?.configured === false) {
        const missing = [];
        if (vData?.hasPublicKey === false || !resolvedKey) missing.push('VAPID_PUBLIC_KEY');
        if (vData?.hasPrivateKey === false) missing.push('VAPID_PRIVATE_KEY');
        if (missing.length > 0) {
          throw new Error(`Missing in Supabase Edge Functions -> Secrets: ${missing.join(' & ')}. Save them under Edge Functions -> Secrets, then click Deploy on push-notifications.`);
        }
        throw new Error(vData?.error || 'Could not load VAPID_PUBLIC_KEY from Supabase push-notifications Edge Function.');
      }
      vapidKey = resolvedKey;
      APP_STATE.pushVapidPublicKey = vapidKey;
    }

    const expectedAppKey = urlBase64ToUint8Array(vapidKey);
    let sub = await reg.pushManager.getSubscription();
    if (sub?.options?.applicationServerKey) {
      const existingBytes = new Uint8Array(sub.options.applicationServerKey);
      const mismatch = existingBytes.length !== expectedAppKey.length || existingBytes.some((b, idx) => b !== expectedAppKey[idx]);
      if (mismatch) {
        await sub.unsubscribe().catch(() => {});
        sub = null;
      }
    }
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: expectedAppKey
      });
    }

    const subJson = sub.toJSON();
    const dev = APP_STATE.currentDeviceInfo || await detectErpDeviceInfo();
    const deviceLabel = [dev.device_type, dev.os_display, dev.browser_display].filter(Boolean).join(' • ');

    const { error: saveErr } = await APP_STATE.supabase.rpc('rpc_upsert_push_subscription', {
      p_endpoint: subJson.endpoint,
      p_p256dh: subJson.keys?.p256dh || '',
      p_auth: subJson.keys?.auth || '',
      p_device_label: deviceLabel || 'ERP Device',
      p_user_agent: navigator.userAgent || ''
    });
    if (saveErr) throw saveErr;

    await loadNotificationsDataSafe();
    await refreshPushBannerUi();
    showToast('Device push notifications enabled successfully!', 'success');
  } catch (err) {
    showToast(err.message || 'Could not enable Web Push.', 'error');
    await refreshPushBannerUi();
  } finally {
    setButtonBusy(btn, false, 'Enable Device Push');
  }
}

async function disableDeviceWebPush() {
  const btn = document.getElementById('notif-disable-push-btn');
  setButtonBusy(btn, true, 'Disabling...');
  try {
    const reg = APP_STATE.pushRegistration || await navigator.serviceWorker?.getRegistration();
    const sub = reg?.pushManager ? await reg.pushManager.getSubscription() : null;
    if (sub) {
      const endpoint = sub.endpoint;
      await sub.unsubscribe();
      if (APP_STATE.supabase && APP_STATE.notificationsSchemaReady) {
        await APP_STATE.supabase.rpc('rpc_deactivate_push_subscription', { p_endpoint: endpoint });
      }
    }
    await loadNotificationsDataSafe();
    await refreshPushBannerUi();
    showToast('Push notifications disabled for this device.', 'info');
  } catch (err) {
    showToast(err.message || 'Failed to disable push.', 'error');
  } finally {
    setButtonBusy(btn, false, 'Disable Device Push');
  }
}

async function sendTestPushAlert(delaySeconds = 0) {
  const sec = Number(delaySeconds || 0) > 0 ? Math.min(10, Number(delaySeconds)) : 0;
  const btn = document.getElementById(sec > 0 ? 'notif-test-lock-push-btn' : 'notif-test-push-btn');
  setButtonBusy(btn, true, sec > 0 ? `Lock iPhone Now (${sec}s)...` : 'Sending...');
  try {
    if (sec > 0) {
      showToast(`Lock your screen now! Server push will fire in ${sec} seconds...`, 'info');
    }
    let serverDelivered = 0;
    if (APP_STATE.supabase) {
      const data = await callPushEdgeFunction({ action: 'test_push', delay_seconds: sec });
      if (data?.ok && Number(data.sent || 0) > 0) {
        serverDelivered = Number(data.sent);
        showToast(`Background Web Push delivered to ${serverDelivered} subscribed Owner device(s)!${data.failed ? ` (${data.failed} failed)` : ''}`, 'success');
        await loadNotificationsDataSafe();
        await refreshPushBannerUi();
        return;
      }
      if (data?.error) throw new Error(data.error);
    }

    if (sec === 0 && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      const opts = {
        body: 'In-app test notification from ATASO BOOK INDUSTRIES ERP (Main ERP modules only).',
        tag: 'ataso-test-alert'
      };
      if (APP_STATE.pushRegistration?.showNotification) {
        await APP_STATE.pushRegistration.showNotification('ATASO ERP — Notification Test', opts);
      } else {
        new Notification('ATASO ERP — Notification Test', opts);
      }
    }
    showToast(`Local test shown, but 0 background push subscriptions delivered (${serverDelivered}). Check Enable Device Push first.`, 'warning');
  } catch (err) {
    await loadNotificationsDataSafe();
    await refreshPushBannerUi();
    showToast(err.message || 'Could not send background push.', 'error');
  } finally {
    setButtonBusy(btn, false, sec > 0 ? 'Lock Screen Test (5s)' : 'Send Test Alert');
  }
}

async function runLowStockCheckNow(silentIfSkipped = false) {
  if (!APP_STATE.supabase || !APP_STATE.notificationsSchemaReady || !isOwnerUser()) return;
  const btn = document.getElementById('notif-run-low-stock-btn');
  if (!silentIfSkipped && btn) setButtonBusy(btn, true, 'Scanning Stock...');
  try {
    const { data, error } = await APP_STATE.supabase.rpc('rpc_run_low_stock_alert_check', {
      p_force: !silentIfSkipped
    });
    if (error) throw error;
    if (!data?.skipped && data?.notification_id) {
      scheduleEdgePushFlush();
    }
    if (!silentIfSkipped) {
      await loadNotificationsDataSafe();
      updateNotificationBadges();
      if (APP_STATE.currentView === 'notifications') renderNotificationsView();
      showToast(
        data?.low_stock_count > 0
          ? `Low-Stock Check complete: ${data.low_stock_count} low (${data.out_of_stock_count} out of stock).`
          : 'All active products are above minimum stock.',
        data?.low_stock_count > 0 ? 'warning' : 'success'
      );
    }
  } catch (err) {
    if (!silentIfSkipped) showToast(err.message || 'Low-stock scan failed.', 'error');
  } finally {
    if (!silentIfSkipped && btn) setButtonBusy(btn, false, 'Run Low-Stock Check Now');
  }
}

function startLowStockScheduler() {
  stopLowStockScheduler();
  if (!isOwnerUser()) return;
  // Delay initial due check slightly after startup, then check every 10 mins if 2-hr window elapsed
  setTimeout(() => runLowStockCheckNow(true), 6000);
  APP_STATE.lowStockSchedulerTimer = setInterval(() => {
    if (isOwnerUser() && navigator.onLine) {
      runLowStockCheckNow(true);
    }
  }, 10 * 60 * 1000);
}

function stopLowStockScheduler() {
  if (APP_STATE.lowStockSchedulerTimer) {
    clearInterval(APP_STATE.lowStockSchedulerTimer);
    APP_STATE.lowStockSchedulerTimer = null;
  }
}

let _lastClientErrLogAt = 0;
async function reportSystemErrorNotification(title, message, details = {}) {
  if (!APP_STATE.supabase || !APP_STATE.profile?.id || !APP_STATE.notificationsSchemaReady) return;
  const now = Date.now();
  if (now - _lastClientErrLogAt < 15000) return;
  _lastClientErrLogAt = now;
  try {
    await APP_STATE.supabase.rpc('rpc_log_client_system_error', {
      p_title: String(title || 'ERP Runtime Error').slice(0, 200),
      p_message: String(message || 'Unexpected error in ERP client').slice(0, 900),
      p_module_key: APP_STATE.currentView || 'dashboard',
      p_details: details || {}
    });
  } catch (_) {}
}

function installGlobalErrorNotificationHooks() {
  if (window._atasoErrorNotifHooksInstalled) return;
  window._atasoErrorNotifHooksInstalled = true;

  window.addEventListener('error', event => {
    const msg = String(event?.message || '');
    if (!msg || msg.includes('ResizeObserver') || msg.includes('Script error')) return;
    reportSystemErrorNotification(`Client Script Error (${APP_STATE.currentView})`, msg, {
      filename: event?.filename || '',
      lineno: event?.lineno || 0
    });
  });

  window.addEventListener('unhandledrejection', event => {
    const raw = event?.reason?.message || String(event?.reason || '');
    if (!raw || raw.includes('AbortError') || !navigator.onLine) return;
    reportSystemErrorNotification(`Unhandled ERP Promise Error (${APP_STATE.currentView})`, raw, {});
  });
}

function bindAllEvents() {
  document.querySelectorAll('.nav-item[data-view], .mb-nav-btn[data-view], [data-quick-nav]').forEach(el => {
    el.addEventListener('click', () => navigateTo(el.dataset.view || el.dataset.quickNav));
  });
  document.getElementById('open-sidebar-btn').addEventListener('click', () => toggleSidebar(true));
  document.getElementById('close-sidebar-btn').addEventListener('click', () => toggleSidebar(false));
  document.getElementById('sidebar-backdrop').addEventListener('click', () => toggleSidebar(false));
  document.getElementById('mobile-more-btn').addEventListener('click', () => toggleSidebar(true));
  document.getElementById('refresh-data-btn').addEventListener('click', async () => {
    try {
      await loadAllData();
      showToast('Synchronized with Supabase.', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('modal-close-btn').addEventListener('click', closeModal);
  document.getElementById('modal-overlay').addEventListener('click', e => {
    if (e.target.id === 'modal-overlay') closeModal();
  });

  document.getElementById('dash-add-product-btn').addEventListener('click', () => openProductModal(null));
  document.getElementById('dash-add-category-btn').addEventListener('click', () => openCategoryModal(null));

  document.getElementById('stock-search').addEventListener('input', renderStockInventory);
  document.getElementById('stock-category-filter').addEventListener('change', renderStockInventory);
  document.getElementById('stock-alert-filter').addEventListener('change', renderStockInventory);
  document.getElementById('filter-needs-opening-btn')?.addEventListener('click', () => {
    document.getElementById('stock-alert-filter').value = 'needs_opening';
    renderStockInventory();
  });
  document.getElementById('stock-download-pdf-btn').addEventListener('click', downloadCurrentStockPdf);
  document.getElementById('stock-print-btn').addEventListener('click', printCurrentStock);
  document.getElementById('open-manual-opening-btn').addEventListener('click', () => openManualOpeningStockModal(null));
  document.getElementById('open-excel-import-btn').addEventListener('click', openExcelImportModal);
  document.getElementById('open-stock-adjust-btn').addEventListener('click', () => openStockAdjustmentModal(null));

  document.getElementById('category-search').addEventListener('input', renderCategories);
  document.getElementById('add-category-btn').addEventListener('click', () => openCategoryModal(null));

  document.getElementById('product-search').addEventListener('input', renderProducts);
  document.getElementById('product-category-filter').addEventListener('change', renderProducts);
  document.getElementById('product-status-filter').addEventListener('change', renderProducts);
  document.getElementById('add-product-btn').addEventListener('click', () => openProductModal(null));
  document.getElementById('open-duplicate-review-btn').addEventListener('click', openDuplicateReviewModal);
  document.getElementById('filter-missing-price-btn').addEventListener('click', () => {
    document.getElementById('product-status-filter').value = 'missing_price';
    renderProducts();
  });

  document.getElementById('fd-category-select').addEventListener('change', () => {
    PRODUCT_COMBOS.fd.isFiltering = false;
    populateFactoryDispatchProducts();
  });
  bindSearchableProductCombo('fd');
  document.getElementById('fd-product-select').addEventListener('change', () => {
    const p = getProductById(document.getElementById('fd-product-select').value);
    const inp = document.getElementById('fd-product-search');
    if (inp) inp.value = p ? formatProductDropdownLabel(p) : '';
    updateFactoryDispatchAvailableDisplay();
  });
  document.getElementById('fd-add-item-btn').addEventListener('click', addFactoryDispatchItem);
  document.getElementById('fd-confirm-btn').addEventListener('click', confirmFactoryDispatch);
  document.getElementById('fd-history-search').addEventListener('input', renderFactoryDispatchHistory);

  document.getElementById('customer-search').addEventListener('input', renderCustomers);
  document.getElementById('customer-status-filter').addEventListener('change', renderCustomers);
  document.getElementById('customer-sp-filter').addEventListener('change', renderCustomers);
  document.getElementById('add-customer-btn').addEventListener('click', () => openCustomerModal(null));

  document.getElementById('bill-customer-select').addEventListener('change', updateBillingCustomerInfo);
  document.getElementById('bill-first-disc-input').addEventListener('input', e => {
    e.target.dataset.userEdited = '1';
    renderBillingCart();
  });
  document.getElementById('bill-add-disc-input').addEventListener('input', renderBillingCart);
  document.getElementById('bill-category-select').addEventListener('change', () => {
    PRODUCT_COMBOS.bill.isFiltering = false;
    populateBillingProducts();
  });
  bindSearchableProductCombo('bill');
  document.getElementById('bill-product-select').addEventListener('change', () => {
    const p = getProductById(document.getElementById('bill-product-select').value);
    const inp = document.getElementById('bill-product-search');
    if (inp) inp.value = p ? formatProductDropdownLabel(p) : '';
    updateBillingProductMeta();
  });
  document.getElementById('bill-boxes-input').addEventListener('input', () => syncBoxLooseControls('bill', 'bill-product-select', 'boxes'));
  document.getElementById('bill-loose-input').addEventListener('input', () => syncBoxLooseControls('bill', 'bill-product-select', 'loose'));
  document.getElementById('bill-qty-input').addEventListener('input', () => syncBoxLooseControls('bill', 'bill-product-select', 'total'));
  document.getElementById('bill-quick-box-btn').addEventListener('click', () => quickSaveUnitsPerBox('bill', 'bill-product-select'));
  document.getElementById('bill-add-item-btn').addEventListener('click', addBillingItem);
  document.getElementById('bill-confirm-btn').addEventListener('click', confirmCustomerInvoice);
  document.getElementById('bill-clear-btn').addEventListener('click', clearBillingCart);

  document.getElementById('inv-search').addEventListener('input', renderInvoiceHistory);
  document.getElementById('inv-status-filter').addEventListener('change', renderInvoiceHistory);
  document.getElementById('inv-date-from').addEventListener('change', renderInvoiceHistory);
  document.getElementById('inv-date-to').addEventListener('change', renderInvoiceHistory);

  document.getElementById('sp-search').addEventListener('input', renderSalespeople);
  document.getElementById('sp-status-filter').addEventListener('change', renderSalespeople);
  document.getElementById('add-salesperson-btn').addEventListener('click', () => openSalespersonModal(null));

  document.getElementById('spd-category-select').addEventListener('change', () => {
    PRODUCT_COMBOS.spd.isFiltering = false;
    populateSpDispatchProducts();
  });
  bindSearchableProductCombo('spd');
  document.getElementById('spd-product-select').addEventListener('change', () => {
    const p = getProductById(document.getElementById('spd-product-select').value);
    const inp = document.getElementById('spd-product-search');
    if (inp) inp.value = p ? formatProductDropdownLabel(p) : '';
    updateSpDispatchAvailableDisplay();
  });
  document.getElementById('spd-boxes-input').addEventListener('input', () => syncBoxLooseControls('spd', 'spd-product-select', 'boxes'));
  document.getElementById('spd-loose-input').addEventListener('input', () => syncBoxLooseControls('spd', 'spd-product-select', 'loose'));
  document.getElementById('spd-qty-input').addEventListener('input', () => syncBoxLooseControls('spd', 'spd-product-select', 'total'));
  document.getElementById('spd-quick-box-btn').addEventListener('click', () => quickSaveUnitsPerBox('spd', 'spd-product-select'));
  document.getElementById('spd-add-item-btn').addEventListener('click', addSpDispatchItem);
  document.getElementById('spd-confirm-btn').addEventListener('click', confirmSalespersonDispatch);
  document.getElementById('spd-history-sp-filter').addEventListener('change', renderSpDispatchHistory);
  document.getElementById('spd-history-search').addEventListener('input', renderSpDispatchHistory);

  ['sp-inv-search', 'sp-inv-sp-filter', 'sp-inv-cust-filter', 'sp-inv-source-filter', 'sp-inv-status-filter', 'sp-inv-date-from', 'sp-inv-date-to'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.addEventListener(el.type === 'search' ? 'input' : 'change', renderSalespersonInvoiceHistory);
  });

  document.getElementById('sr-salesperson-select').addEventListener('change', () => {
    populateSalespersonReturnDispatches();
    loadReturnSourceItems('SALESPERSON');
  });
  document.getElementById('sr-dispatch-select').addEventListener('change', () => loadReturnSourceItems('SALESPERSON'));
  document.getElementById('sr-category-select')?.addEventListener('change', () => {
    PRODUCT_COMBOS.sr.isFiltering = false;
    populateSrDirectProducts();
  });
  bindSearchableProductCombo('sr');
  document.getElementById('sr-product-select')?.addEventListener('change', () => {
    const p = getProductById(document.getElementById('sr-product-select').value);
    const inp = document.getElementById('sr-product-search');
    if (inp) inp.value = p ? formatProductDropdownLabel(p) : '';
  });
  document.getElementById('sr-add-direct-item-btn')?.addEventListener('click', addDirectSalespersonReturnItem);
  document.getElementById('sr-reset-form-btn').addEventListener('click', () => resetReturnEntryForm('SALESPERSON'));
  document.getElementById('sr-save-draft-btn').addEventListener('click', () => saveReturnEntry('SALESPERSON', 'DRAFT'));
  document.getElementById('sr-submit-pending-btn').addEventListener('click', () => saveReturnEntry('SALESPERSON', 'PENDING_INSPECTION'));
  document.getElementById('sr-approve-now-btn').addEventListener('click', () => saveReturnEntry('SALESPERSON', 'APPROVE_NOW'));
  ['sr-history-search', 'sr-sp-filter', 'sr-product-filter', 'sr-status-filter', 'sr-date-from', 'sr-date-to'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.addEventListener(el.type === 'search' ? 'input' : 'change', renderSalespersonReturnHistory);
  });

  document.getElementById('cr-customer-select').addEventListener('change', () => {
    populateCustomerReturnInvoices();
    loadReturnSourceItems('CUSTOMER');
  });
  document.getElementById('cr-invoice-select').addEventListener('change', () => loadReturnSourceItems('CUSTOMER'));
  document.getElementById('cr-reset-form-btn').addEventListener('click', () => resetReturnEntryForm('CUSTOMER'));
  document.getElementById('cr-save-draft-btn').addEventListener('click', () => saveReturnEntry('CUSTOMER', 'DRAFT'));
  document.getElementById('cr-submit-pending-btn').addEventListener('click', () => saveReturnEntry('CUSTOMER', 'PENDING_INSPECTION'));
  document.getElementById('cr-approve-now-btn').addEventListener('click', () => saveReturnEntry('CUSTOMER', 'APPROVE_NOW'));
  ['cr-history-search', 'cr-cust-filter', 'cr-product-filter', 'cr-status-filter', 'cr-date-from', 'cr-date-to'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.addEventListener(el.type === 'search' ? 'input' : 'change', renderCustomerReturnHistory);
  });

  document.getElementById('rep-type-select').addEventListener('change', generateReport);
  document.getElementById('rep-return-status-filter')?.addEventListener('change', generateReport);
  document.getElementById('rep-generate-btn').addEventListener('click', generateReport);
  document.getElementById('rep-export-pdf-btn').addEventListener('click', exportReportPdf);
  document.getElementById('rep-export-excel-btn').addEventListener('click', exportReportExcel);

  document.getElementById('set-logo-upload').addEventListener('change', handleLogoUpload);
  document.getElementById('set-reset-logo-btn').addEventListener('click', resetCompanyLogo);
  document.getElementById('company-settings-form').addEventListener('submit', saveCompanySettings);
  document.getElementById('export-backup-btn').addEventListener('click', exportFullBackup);

  // Auth, Password, User Management & Security Activity bindings
  document.getElementById('auth-login-form')?.addEventListener('submit', handleAuthLoginSubmit);
  document.getElementById('first-owner-setup-form')?.addEventListener('submit', handleFirstOwnerSetup);
  document.getElementById('logout-btn')?.addEventListener('click', handleErpLogout);
  document.getElementById('topbar-logout-btn')?.addEventListener('click', handleErpLogout);
  document.getElementById('open-change-password-btn')?.addEventListener('click', openOwnChangePasswordModal);
  document.getElementById('force-pw-logout-btn')?.addEventListener('click', handleErpLogout);
  document.getElementById('force-password-form')?.addEventListener('submit', async e => {
    e.preventDefault();
    try {
      await handleUpdateOwnPassword(
        document.getElementById('force-new-pw').value,
        document.getElementById('force-confirm-pw').value,
        true
      );
      showToast('PIN / Password updated. Welcome to ATASO ERP.', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
  document.getElementById('access-denied-home-btn')?.addEventListener('click', () => navigateTo(getFirstPermittedView()));
  document.querySelectorAll('.um-tab-btn').forEach(btn => {
    btn.addEventListener('click', () => switchUmTab(btn.dataset.umTab));
  });
  document.getElementById('um-add-user-btn')?.addEventListener('click', openAddUserModal);
  document.getElementById('um-add-role-btn')?.addEventListener('click', () => openCustomRoleModal(null));
  document.getElementById('um-user-search')?.addEventListener('input', renderUserManagementView);
  document.getElementById('um-user-status-filter')?.addEventListener('change', renderUserManagementView);
  document.getElementById('sec-refresh-btn')?.addEventListener('click', async () => {
    await loadUserManagementAndSecurityDataSafe();
    renderUserManagementView();
  });
  ['sec-history-search', 'sec-user-filter', 'sec-event-filter', 'sec-date-from', 'sec-date-to'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.addEventListener(el.type === 'search' ? 'input' : 'change', renderUserManagementView);
  });

  document.getElementById('notif-bell-btn')?.addEventListener('click', e => {
    e.stopPropagation();
    toggleQuickNotificationPopover();
  });
  document.getElementById('notif-popover-close-btn')?.addEventListener('click', () => toggleQuickNotificationPopover(false));
  document.getElementById('notif-popover-mark-all-btn')?.addEventListener('click', () => markNotificationRead(null, true));
  document.getElementById('notif-popover-open-all-btn')?.addEventListener('click', () => {
    toggleQuickNotificationPopover(false);
    navigateTo('notifications');
  });
  document.getElementById('notif-mark-all-read-btn')?.addEventListener('click', () => markNotificationRead(null, true));
  document.getElementById('notif-enable-push-btn')?.addEventListener('click', enableDeviceWebPush);
  document.getElementById('notif-disable-push-btn')?.addEventListener('click', disableDeviceWebPush);
  document.getElementById('notif-sound-toggle-btn')?.addEventListener('click', toggleNotificationRingtone);
  document.getElementById('notif-test-sound-btn')?.addEventListener('click', () => {
    unlockNotificationAudio();
    playErpNotificationRingtone('CRITICAL', true);
    showToast('Ringtone sound tested.', 'info');
  });
  document.getElementById('notif-test-push-btn')?.addEventListener('click', () => sendTestPushAlert(0));
  document.getElementById('notif-test-lock-push-btn')?.addEventListener('click', () => sendTestPushAlert(5));
  document.getElementById('notif-run-low-stock-btn')?.addEventListener('click', () => runLowStockCheckNow(false));

  // Unlock Web Audio API cleanly on first user tap/click on mobile Safari & desktop browsers
  document.addEventListener('pointerdown', unlockNotificationAudio, { once: true, passive: true });

  ['notif-search-input', 'notif-category-filter', 'notif-severity-filter', 'notif-read-filter', 'notif-date-from', 'notif-date-to'].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener(id === 'notif-search-input' ? 'input' : 'change', renderNotificationsView);
  });
  document.getElementById('notif-clear-filters-btn')?.addEventListener('click', () => {
    ['notif-search-input', 'notif-date-from', 'notif-date-to'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });
    ['notif-category-filter', 'notif-severity-filter', 'notif-read-filter'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = 'ALL';
    });
    renderNotificationsView();
  });

  document.addEventListener('click', e => {
    if (!e.target.closest('.searchable-select')) {
      Object.keys(PRODUCT_COMBOS).forEach(prefix => closeSearchableDropdown(prefix, true));
    }
    if (!e.target.closest('#notif-quick-popover') && !e.target.closest('#notif-bell-btn')) {
      toggleQuickNotificationPopover(false);
    }
  });

  document.querySelectorAll('[data-theme-pick]').forEach(btn => {
    btn.addEventListener('click', () => applyColorTheme(btn.dataset.themePick, true));
  });

  document.querySelectorAll('.print-mode-btn[data-print-target]').forEach(btn => {
    btn.addEventListener('click', () => setPrintModePreference(btn.dataset.printTarget, btn.dataset.printMode, true));
  });

  window.addEventListener('afterprint', () => {
    const sheet = document.getElementById('print-sheet');
    sheet?.classList.remove('thermal-mode');
    sheet?.classList.remove('thermal-a4-mode');
    const dynStyle = document.getElementById('dynamic-print-page-style');
    if (dynStyle) dynStyle.textContent = '';
  });

  window.addEventListener('online', handleConnectivityOrVisibilityResume);
  window.addEventListener('offline', () => updateRealtimeBadge('Offline', 'badge-danger'));
  document.addEventListener('visibilitychange', handleConnectivityOrVisibilityResume);
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', () => syncMobileComboViewportHeight());
    window.visualViewport.addEventListener('scroll', () => syncMobileComboViewportHeight());
  }
}

async function bootstrap() {
  // Clean up any legacy localStorage database keys
  try {
    localStorage.removeItem('ATASO_BOOK_INDUSTRIES_DB_V1');
    localStorage.removeItem('ATASO_BOOK_INDUSTRIES_SESSION_V1');
    localStorage.removeItem('ATASO_SUPABASE_CONNECTION');
  } catch (_) {}

  try {
    const savedTheme = localStorage.getItem('ATASO_UI_THEME') || 'ataso';
    applyColorTheme(savedTheme, false);
  } catch (_) {}

  try {
    setPrintModePreference('bill', localStorage.getItem('ATASO_PRINT_PREF_bill') || 'a4', false);
    setPrintModePreference('spd', localStorage.getItem('ATASO_PRINT_PREF_spd') || 'a4', false);
  } catch (_) {}

  bindAllEvents();
  installGlobalErrorNotificationHooks();

  if (!initSupabaseClient()) return;
  await detectErpDeviceInfo();

  APP_STATE.supabase.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_OUT') {
      if (APP_STATE.profile?.id) {
        APP_STATE.profile.id = null;
        showLoginScreen('Session signed out.', false);
      }
    }
  });

  try {
    const { data: sessionRes } = await APP_STATE.supabase.auth.getSession();
    if (sessionRes?.session) {
      await completeAuthenticatedStartup();
    } else {
      await showLoginScreen('', false);
    }
  } catch (err) {
    await showLoginScreen(err.message || 'Please run database.sql in Supabase SQL Editor and sign in.', true);
  }
}

document.addEventListener('DOMContentLoaded', bootstrap);