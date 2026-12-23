import React, { useState, useEffect, useId } from 'react';
import { getIpc } from '../utils/ipc';

const iconBase = {
  width: 16,
  height: 16,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.5,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
};

const TrendingUpIcon = () => (
  <svg {...iconBase} aria-hidden="true">
    <polyline points="23 6 13.5 15.5 8.5 10.5 1 18" />
    <polyline points="17 6 23 6 23 12" />
  </svg>
);

const TrendingDownIcon = () => (
  <svg {...iconBase} aria-hidden="true">
    <polyline points="23 18 13.5 8.5 8.5 13.5 1 6" />
    <polyline points="17 18 23 18 23 12" />
  </svg>
);

const DollarIcon = () => (
  <svg {...iconBase} aria-hidden="true">
    <line x1="12" y1="1" x2="12" y2="23" />
    <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
  </svg>
);

const CreditCardIcon = () => (
  <svg {...iconBase} aria-hidden="true">
    <rect x="1" y="4" width="22" height="16" rx="2" ry="2" />
    <line x1="1" y1="10" x2="23" y2="10" />
  </svg>
);

const TruckIcon = () => (
  <svg {...iconBase} aria-hidden="true">
    <rect x="1" y="3" width="15" height="13" />
    <polygon points="16 8 20 8 23 11 23 16 16 16 16 8" />
    <circle cx="5.5" cy="18.5" r="2.5" />
    <circle cx="18.5" cy="18.5" r="2.5" />
  </svg>
);

const RefreshIcon = () => (
  <svg {...iconBase} aria-hidden="true">
    <polyline points="23 4 23 10 17 10" />
    <polyline points="1 20 1 14 7 14" />
    <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
  </svg>
);

const DownloadIcon = () => (
  <svg {...iconBase} aria-hidden="true">
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
    <polyline points="7 10 12 15 17 10" />
    <line x1="12" y1="15" x2="12" y2="3" />
  </svg>
);

const BoxIcon = () => (
  <svg {...iconBase} aria-hidden="true">
    <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
    <polyline points="3.27 6.96 12 12.01 20.73 6.96" />
    <line x1="12" y1="22.08" x2="12" y2="12" />
  </svg>
);

const AlertIcon = () => (
  <svg {...iconBase} aria-hidden="true">
    <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
    <line x1="12" y1="9" x2="12" y2="13" />
    <line x1="12" y1="17" x2="12.01" y2="17" />
  </svg>
);

const UsersIcon = () => (
  <svg {...iconBase} aria-hidden="true">
    <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
    <circle cx="9" cy="7" r="4" />
    <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
    <path d="M16 3.13a4 4 0 0 1 0 7.75" />
  </svg>
);

const WrenchIcon = () => (
  <svg {...iconBase} aria-hidden="true">
    <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
  </svg>
);

const sansFamily = { fontFamily: 'var(--font-sans)' };

const typeScale = {
  pageTitle: {
    ...sansFamily,
    fontSize: '1.125rem',
    fontWeight: 600,
    lineHeight: 1.3,
  },
  body: {
    ...sansFamily,
    fontSize: '0.875rem',
    fontWeight: 400,
    lineHeight: 1.45,
  },
  helper: {
    ...sansFamily,
    fontSize: '0.8125rem',
    fontWeight: 400,
    lineHeight: 1.4,
  },
  control: {
    ...sansFamily,
    fontSize: '0.8125rem',
    fontWeight: 500,
    lineHeight: 1.3,
  },
  badge: {
    ...sansFamily,
    fontSize: '0.75rem',
    fontWeight: 600,
    lineHeight: 1.2,
  },
};

const fmtMoney = (n) => `Rs. ${Number(n || 0).toLocaleString()}`;
const fmtPct = (cur, prev) => {
  if (!prev) return null;
  const d = ((cur - prev) / prev) * 100;
  return `${d >= 0 ? 'â–²' : 'â–¼'} ${Math.abs(d).toFixed(1)}%`;
};

const toLocalDay = (raw) => {
  if (!raw) return '';
  const d = new Date(raw);
  if (!Number.isNaN(d.getTime())) {
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }
  return String(raw).slice(0, 10);
};

function KpiCard({ label, icon: Icon, accent, value, footer, delta }) {
  const deltaColor =
    delta == null
      ? 'var(--ink-fg-3)'
      : delta.startsWith('â–²')
        ? 'var(--ink-success)'
        : 'var(--ink-danger)';

  return (
    <div
      style={{
        ...sansFamily,
        position: 'relative',
        textAlign: 'left',
        background: 'var(--ink-0)',
        border: '1px solid var(--ink-3)',
        borderRadius: '12px',
        padding: '20px',
        display: 'flex',
        flexDirection: 'column',
        gap: '12px',
        overflow: 'hidden',
      }}
    >
      <span
        aria-hidden="true"
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          height: '3px',
          background: accent,
        }}
      />
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
        }}
      >
        <span
          style={{
            ...typeScale.badge,
            color: 'var(--ink-fg-2)',
            textTransform: 'uppercase',
            letterSpacing: '0.03em',
          }}
        >
          {label}
        </span>
        <span
          style={{
            color: accent,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: '28px',
            height: '28px',
            background: 'var(--ink-1)',
            borderRadius: '8px',
            border: '1px solid var(--ink-3)',
          }}
        >
          <Icon />
        </span>
      </div>
      <div
        className="monospace tabular"
        style={{
          ...sansFamily,
          fontSize: '1.75rem',
          fontWeight: 600,
          color: 'var(--ink-fg)',
          fontVariantNumeric: 'tabular-nums',
          lineHeight: 1.15,
        }}
      >
        {value}
      </div>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '8px',
          marginTop: 'auto',
        }}
      >
        <span style={{ ...typeScale.helper, color: 'var(--ink-fg-3)' }}>
          {footer}
        </span>
        {delta && (
          <span
            style={{
              ...typeScale.badge,
              color: deltaColor,
              fontVariantNumeric: 'tabular-nums',
              whiteSpace: 'nowrap',
            }}
          >
            {delta}
          </span>
        )}
      </div>
    </div>
  );
}

export default function Reports({ currentUser }) {
  const [scope, setScope] = useState('today');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  const [sectionFilter, setSectionFilter] = useState('all');

  const isAdmin = currentUser?.role?.toUpperCase() === 'ADMIN';
  const startDateId = useId();
  const endDateId = useId();

  const rangeFor = (s) => {
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const iso = (d) =>
      `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    if (s === 'today') return { startDate: iso(now), endDate: iso(now) };
    if (s === 'week') {
      const d = new Date(now);
      d.setDate(d.getDate() - 6);
      return { startDate: iso(d), endDate: iso(now) };
    }
    if (s === 'month') {
      const d = new Date(now);
      d.setDate(d.getDate() - 29);
      return { startDate: iso(d), endDate: iso(now) };
    }
    return { startDate: customStart, endDate: customEnd };
  };

  const fallbackSummary = async (ipc, startDate, endDate) => {
    const [ledger, rrList, items, suppliers] = await Promise.all([
      ipc
        .invoke('get-financial-ledger', { startDate, endDate })
        .catch(() => ({})),
      ipc.invoke('get-refunds-repairs').catch(() => []),
      ipc.invoke('get-items').catch(() => []),
      ipc.invoke('get-suppliers', true).catch(() => []),
    ]);

    const inRange = (row) => {
      const day = toLocalDay(row?.date || row?.created_at);
      if (!day) return true;
      if (startDate && day < startDate) return false;
      if (endDate && day > endDate) return false;
      return true;
    };

    const sales = (ledger?.sales || []).filter(inRange);
    const expenses = (ledger?.expenses || []).filter(inRange);
    const purchases = (ledger?.purchases || []).filter(inRange);
    const rr = (Array.isArray(rrList) ? rrList : []).filter(inRange);
    const consignment = (ledger?.consignment || []).filter(inRange);

    const salesTotal = sales.reduce(
      (s, r) => s + Number(r.total_line ?? r.total_amount ?? 0),
      0,
    );
    const cashSales = sales
      .filter((r) => String(r.payment_type || '').toUpperCase() === 'CASH')
      .reduce((s, r) => s + Number(r.total_line ?? r.total_amount ?? 0), 0);
    const creditSales = sales
      .filter((r) => String(r.payment_type || '').toUpperCase() === 'CREDIT')
      .reduce((s, r) => s + Number(r.total_line ?? r.total_amount ?? 0), 0);
    const codSales = sales
      .filter((r) => String(r.payment_type || '').toUpperCase() === 'COD')
      .reduce((s, r) => s + Number(r.total_line ?? r.total_amount ?? 0), 0);

    const refundsTotal = rr
      .filter((r) => String(r.type || '').toUpperCase() === 'REFUND')
      .reduce((s, r) => s + Number(r.amount_refunded || 0), 0);
    const repairsTotal = rr
      .filter((r) => String(r.type || '').toUpperCase() === 'REPAIR')
      .reduce((s, r) => s + Number(r.amount_refunded || 0), 0);
    const repairsPending = rr.filter(
      (r) =>
        String(r.type || '').toUpperCase() === 'REPAIR' &&
        String(r.status || '').toUpperCase() === 'PENDING',
    ).length;

    const totalCommission = consignment
      .filter((c) => c.type === 'SALE')
      .reduce((sum, c) => sum + Number(c.our_commission || 0), 0);

    const expensesTotal = expenses.reduce(
      (s, r) => s + Number(r.amount || 0),
      0,
    );
    const purchasesTotal = purchases.reduce(
      (s, r) => s + Number((r.qty_received || 0) * (r.unit_cost || 0)),
      0,
    );

    const activeItems = (Array.isArray(items) ? items : []).filter(
      (i) => i.is_active !== 0,
    );
    const stockValue = activeItems.reduce(
      (s, i) => s + Number((i.stock_qty || 0) * (i.avg_cost || 0)),
      0,
    );
    const lowStock = activeItems.filter(
      (i) => Number(i.stock_qty) > 0 && Number(i.stock_qty) <= 5,
    ).length;
    const outOfStock = activeItems.filter(
      (i) => Number(i.stock_qty) <= 0,
    ).length;
    const payables = (Array.isArray(suppliers) ? suppliers : []).reduce(
      (s, sup) => s + (Number(sup.balance) > 0 ? Number(sup.balance) : 0),
      0,
    );

    return {
      sales: {
        total: salesTotal,
        count: sales.length,
        operators: new Set(sales.map((s) => s.username).filter(Boolean)).size,
        cash: cashSales,
        credit: creditSales,
        cod: codSales,
        prevTotal: 0,
      },
      cashIn: cashSales,
      netCash: cashSales + totalCommission - refundsTotal - expensesTotal,
      commission: totalCommission,
      refunds: refundsTotal,
      repairs: repairsTotal,
      repairsPending,
      expenses: { total: expensesTotal, prevTotal: 0 },
      purchases: purchasesTotal,
      stock: {
        lowStock,
        outOfStock,
        value: stockValue,
        totalSkus: activeItems.length,
      },
      payables,
      receivables: 0,
      topItem: null,
    };
  };

  const load = async () => {
    setLoading(true);
    setError('');
    const ipc = getIpc();
    if (!ipc) {
      setError('Reports require the desktop app.');
      setLoading(false);
      return;
    }
    const { startDate, endDate } = rangeFor(scope);
    if (scope === 'custom' && (!startDate || !endDate)) {
      setError('Pick both a start and end date.');
      setLoading(false);
      return;
    }

    try {
      const res = await ipc.invoke('get-reports-summary', {
        startDate,
        endDate,
      });
      if (res?.success) {
        setData(res);
        setLoading(false);
        return;
      }
    } catch {
      // Fallback below
    }

    try {
      const fb = await fallbackSummary(ipc, startDate, endDate);
      setData(fb);
    } catch (err) {
      setError(err?.message || 'Failed to load report data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope, customStart, customEnd]);

  const handleExportPDF = async () => {
    const ipc = getIpc();
    if (!ipc) return;

    setExporting(true);
    try {
      const { startDate, endDate } = rangeFor(scope);
      const displayScope =
        scope === 'custom' ? `${startDate} to ${endDate}` : scopeLabel;

      const showRevenue = sectionFilter === 'all' || sectionFilter === 'revenue';
      const showOutflows = sectionFilter === 'all' || sectionFilter === 'outflows';
      const showInventory = sectionFilter === 'all' || sectionFilter === 'inventory';

      const html = `
        <!DOCTYPE html>
        <html>
          <head>
            <meta charset="utf-8" />
            <title>Business Snapshot - ${displayScope}</title>
            <style>
              @page { size: A4 portrait; margin: 10mm 12mm; }
              * { box-sizing: border-box; }
              body { font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; color: #0f172a; background: #fff; margin: 0; padding: 0; font-size: 11px; line-height: 1.35; }
              .doc-header { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #0f172a; padding-bottom: 8px; margin-bottom: 14px; }
              .doc-header h1 { margin: 0; font-size: 18px; font-weight: 700; letter-spacing: -0.01em; }
              .doc-header p { margin: 2px 0 0 0; font-size: 10.5px; color: #475569; }
              .meta { text-align: right; font-size: 10px; color: #475569; }
              .meta p { margin: 1px 0; }
              .section { margin-bottom: 12px; page-break-inside: avoid; }
              .sec-title { font-size: 11.5px; font-weight: 700; color: #0f172a; margin: 0 0 4px 0; padding-bottom: 2px; border-bottom: 1px solid #cbd5e1; }
              .row { display: flex; justify-content: space-between; padding: 2.5px 0 2.5px 14px; }
              .row.sub { padding-left: 26px; color: #334155; }
              .row.total { padding-left: 14px; font-weight: 700; border-top: 1px solid #94a3b8; margin-top: 3px; padding-top: 4px; }
              .row.grand { padding: 6px 0; font-size: 12.5px; font-weight: 700; border-top: 2px solid #0f172a; border-bottom: 2px solid #0f172a; margin-top: 8px; }
              .amt { font-family: 'Courier New', monospace; text-align: right; min-width: 110px; }
              .neg { color: #dc2626; }
              .pos { color: #16a34a; }
              .footer { margin-top: 14px; text-align: center; font-size: 9px; color: #64748b; border-top: 1px solid #e2e8f0; padding-top: 6px; }
            </style>
          </head>
          <body>
            <div class="doc-header">
              <div>
                <h1>Business Financial Statement</h1>
                <p>ShopMate POS — ${displayScope}</p>
              </div>
              <div class="meta">
                <p><strong>Period:</strong> ${displayScope}</p>
                <p><strong>Generated:</strong> ${new Date().toLocaleString()}</p>
                <p><strong>Operator:</strong> ${currentUser?.username || 'Manager'}</p>
              </div>
            </div>

            ${showRevenue ? `
            <div class="section">
              <div class="sec-title">Revenue &amp; Cash Inflow:</div>
              <div class="row"><span>Total Retail Sales (${d.sales.count} invoices · ${d.sales.operators} operators):</span><span class="amt">Rs. ${Number(d.sales.total).toLocaleString()}</span></div>
              <div class="row sub"><span>Cash Inflow (Cash Sales):</span><span class="amt">Rs. ${Number(d.cashIn).toLocaleString()}</span></div>
              <div class="row sub"><span>Credit Sales (Receivable):</span><span class="amt">Rs. ${Number(d.sales.credit).toLocaleString()}</span></div>
              <div class="row sub"><span>COD Sales:</span><span class="amt">Rs. ${Number(d.sales.cod).toLocaleString()}</span></div>
              <div class="row"><span>Consignment Commission Income:</span><span class="amt">Rs. ${Number(d.commission || 0).toLocaleString()}</span></div>
              <div class="row"><span>Repair Revenue:</span><span class="amt">Rs. ${Number(d.repairs || 0).toLocaleString()}</span></div>
              <div class="row total"><span>Total Gross Inflow:</span><span class="amt">Rs. ${Number((d.sales.total || 0) + (d.commission || 0) + (d.repairs || 0)).toLocaleString()}</span></div>
            </div>` : ''}

            ${showOutflows ? `
            <div class="section">
              <div class="sec-title">Outflows &amp; Liabilities:</div>
              <div class="row"><span>Operating Expenses:</span><span class="amt neg">(Rs. ${Number(d.expenses.total).toLocaleString()})</span></div>
              <div class="row"><span>Customer Refunds:</span><span class="amt neg">(Rs. ${Number(d.refunds).toLocaleString()})</span></div>
              <div class="row"><span>Stock Purchases:</span><span class="amt">Rs. ${Number(d.purchases).toLocaleString()}</span></div>
              <div class="row"><span>Supplier Payables:</span><span class="amt">Rs. ${Number(d.payables).toLocaleString()}</span></div>
              <div class="row"><span>Customer Receivables:</span><span class="amt">Rs. ${Number(d.receivables).toLocaleString()}</span></div>
            </div>` : ''}

            ${showInventory ? `
            <div class="section">
              <div class="sec-title">Inventory &amp; Stock Position:</div>
              <div class="row"><span>Total Active SKUs:</span><span class="amt">${Number(d.stock.totalSkus).toLocaleString()}</span></div>
              <div class="row"><span>Total Stock Valuation:</span><span class="amt">Rs. ${Number(d.stock.value).toLocaleString()}</span></div>
              <div class="row sub"><span>Low Stock Items:</span><span class="amt ${d.stock.lowStock > 0 ? 'neg' : ''}">${Number(d.stock.lowStock)}</span></div>
              <div class="row sub"><span>Out of Stock Items:</span><span class="amt ${d.stock.outOfStock > 0 ? 'neg' : ''}">${Number(d.stock.outOfStock)}</span></div>
            </div>` : ''}

            <div class="row grand">
              <span>Net Cash Flow (Sales + Commission âˆ’ Expenses):</span>
              <span class="amt ${d.netCash >= 0 ? 'pos' : 'neg'}">Rs. ${Number(d.netCash).toLocaleString()}</span>
            </div>

            <div class="footer">
              ShopMate POS · Automated Financial Statement · Confidential — Internal Use Only
            </div>
          </body>
        </html>
      `;

      const res = await ipc.invoke('export-ledger-pdf', html);
      if (res.success && !res.canceled) {
        // Success toast could go here if we had access to showToast
      } else if (!res.canceled) {
        alert('PDF Export failed: ' + res.error);
      }
    } catch (err) {
      console.error(err);
      alert('Failed to generate PDF.');
    } finally {
      setExporting(false);
    }
  };

  const d = data || {
    sales: {
      total: 0,
      count: 0,
      operators: 0,
      cash: 0,
      credit: 0,
      cod: 0,
      prevTotal: 0,
    },
    cashIn: 0,
    netCash: 0,
    commission: 0,
    refunds: 0,
    repairs: 0,
    repairsPending: 0,
    expenses: { total: 0, count: 0, prevTotal: 0 },
    purchases: 0,
    stock: { lowStock: 0, outOfStock: 0, value: 0, totalSkus: 0 },
    payables: 0,
    receivables: 0,
    topItem: null,
  };

  const scopeLabel =
    scope === 'today'
      ? 'Today'
      : scope === 'week'
        ? 'Last 7 Days'
        : 'Last 30 Days';

  return (
    <div
      style={{
        ...typeScale.body,
        display: 'flex',
        flexDirection: 'column',
        gap: '16px',
        flex: 1,
        height: 'calc(100vh - 96px)',
        overflow: 'hidden',
        color: 'var(--ink-fg)',
      }}
    >
      <div
        style={{
          background: 'var(--ink-0)',
          padding: '16px 20px',
          borderRadius: '12px',
          border: '1px solid var(--ink-3)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '12px',
        }}
      >


        <div
          style={{
            display: 'flex',
            gap: '8px',
            alignItems: 'center',
            flexWrap: 'wrap',
          }}
        >
          {[
            { id: 'today', label: 'Today' },
            { id: 'week', label: '7 days' },
            { id: 'month', label: '30 days' },
            { id: 'custom', label: 'Custom' },
          ].map((s) => (
            <button
              key={s.id}
              type="button"
              aria-pressed={scope === s.id}
              onClick={() => setScope(s.id)}
              style={{
                ...typeScale.control,
                padding: '6px 12px',
                borderRadius: '8px',
                border: '1px solid var(--ink-3)',
                background:
                  scope === s.id ? 'var(--brand-primary)' : 'var(--ink-1)',
                color: scope === s.id ? 'var(--ink-0)' : 'var(--ink-fg-2)',
                cursor: 'pointer',
              }}
            >
              {s.label}
            </button>
          ))}

          {scope === 'custom' && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                background: 'var(--ink-1)',
                padding: '4px 8px',
                borderRadius: '8px',
                border: '1px solid var(--ink-3)',
              }}
            >
              <label htmlFor={startDateId} className="sr-only">
                Start date
              </label>
              <input
                id={startDateId}
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                style={{
                  ...typeScale.control,
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--ink-fg)',
                }}
              />
              <span style={{ color: 'var(--ink-fg-3)' }}>â†’</span>
              <label htmlFor={endDateId} className="sr-only">
                End date
              </label>
              <input
                id={endDateId}
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                style={{
                  ...typeScale.control,
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--ink-fg)',
                }}
              />
            </div>
          )}

          <select
            aria-label="Filter report sections"
            value={sectionFilter}
            onChange={(e) => setSectionFilter(e.target.value)}
            style={{
              ...typeScale.control,
              padding: '6px 10px',
              borderRadius: '8px',
              border: '1px solid var(--ink-3)',
              background: 'var(--ink-1)',
              color: 'var(--ink-fg)',
              cursor: 'pointer',
            }}
          >
            <option value="all">All Sections</option>
            <option value="revenue">Revenue &amp; Cash</option>
            <option value="outflows">Outflows &amp; Liabilities</option>
            <option value="inventory">Inventory &amp; Stock</option>
          </select>

          <button
            type="button"
            onClick={load}
            disabled={loading}
            style={{
              ...typeScale.control,
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '6px 12px',
              background: 'var(--ink-1)',
              border: '1px solid var(--ink-3)',
              borderRadius: '8px',
              cursor: loading ? 'wait' : 'pointer',
              color: 'var(--ink-fg)',
              opacity: loading ? 0.6 : 1,
            }}
          >
            <RefreshIcon />
            <span>{loading ? 'Loading…' : 'Refresh'}</span>
          </button>

          <button
            type="button"
            onClick={handleExportPDF}
            disabled={exporting || loading || !data}
            style={{
              ...typeScale.control,
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '6px 12px',
              background: 'var(--brand-primary)',
              border: 'none',
              borderRadius: '8px',
              cursor: exporting || !data ? 'wait' : 'pointer',
              color: 'var(--ink-0)',
              opacity: exporting || !data ? 0.6 : 1,
            }}
          >
            <DownloadIcon />
            <span>{exporting ? 'Exporting…' : 'Export PDF'}</span>
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          style={{
            ...typeScale.helper,
            background: 'var(--ink-1)',
            color: 'var(--ink-danger)',
            padding: '10px 14px',
            borderRadius: '8px',
            border: '1px solid var(--ink-3)',
          }}
        >
          {error}
        </div>
      )}

      <div
        style={{
          flex: 1,
          overflowY: 'auto',
          padding: '8px 4px 24px',
        }}
      >
        <div
          style={{
            maxWidth: '780px',
            margin: '0 auto',
            background: '#ffffff',
            color: '#0f172a',
            borderRadius: '6px',
            border: '1px solid #cbd5e1',
            boxShadow: '0 4px 18px rgba(15, 23, 42, 0.07)',
            padding: '28px 34px',
            fontFamily: "'Inter', 'Helvetica Neue', Arial, sans-serif",
            fontSize: '0.84rem',
            lineHeight: 1.5,
          }}
        >
          {/* Document Header */}
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'flex-end',
              borderBottom: '2px solid #0f172a',
              paddingBottom: '12px',
              marginBottom: '20px',
              gap: '12px',
              flexWrap: 'wrap',
            }}
          >
            <div>
              <h3
                style={{
                  margin: 0,
                  fontSize: '1.15rem',
                  fontWeight: 700,
                  letterSpacing: '-0.01em',
                  color: '#0f172a',
                }}
              >
                Business Financial Statement
              </h3>
              <div style={{ fontSize: '0.76rem', color: '#475569', marginTop: '2px' }}>
                ShopMate POS — {scope === 'custom' && customStart && customEnd ? `${customStart} to ${customEnd}` : scopeLabel}
              </div>
            </div>
            <div style={{ textAlign: 'right', fontSize: '0.74rem', color: '#475569' }}>
              <div>
                <strong>Operator:</strong> {currentUser?.username || 'Manager'}
              </div>
              <div>
                <strong>Generated:</strong> {new Date().toLocaleDateString()}
              </div>
            </div>
          </div>

          {/* Section 1: Revenue & Cash Inflow */}
          {(sectionFilter === 'all' || sectionFilter === 'revenue') && (
            <div style={{ marginBottom: '18px' }}>
              <div style={{ fontWeight: 700, fontSize: '0.88rem', color: '#0f172a', marginBottom: '6px' }}>
                Revenue &amp; Cash Inflow:
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0 3px 16px' }}>
                <span>Total Retail Sales ({d.sales.count} invoices · {d.sales.operators} operators):</span>
                <span style={{ fontFamily: 'monospace', fontWeight: 600 }}>{fmtMoney(d.sales.total)}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0 3px 32px', color: '#334155' }}>
                <span>Cash Inflow (Cash Sales):</span>
                <span style={{ fontFamily: 'monospace' }}>{fmtMoney(d.cashIn)}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0 3px 32px', color: '#334155' }}>
                <span>Credit Sales (Receivable):</span>
                <span style={{ fontFamily: 'monospace' }}>{fmtMoney(d.sales.credit)}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0 3px 32px', color: '#334155' }}>
                <span>COD Sales:</span>
                <span style={{ fontFamily: 'monospace' }}>{fmtMoney(d.sales.cod)}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0 3px 16px' }}>
                <span>Consignment Commission Income:</span>
                <span style={{ fontFamily: 'monospace' }}>{fmtMoney(d.commission)}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0 3px 16px' }}>
                <span>Repair Revenue:</span>
                <span style={{ fontFamily: 'monospace' }}>{fmtMoney(d.repairs)}</span>
              </div>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  padding: '5px 0 3px 16px',
                  marginTop: '4px',
                  borderTop: '1px solid #cbd5e1',
                  fontWeight: 700,
                }}
              >
                <span>Total Gross Inflow:</span>
                <span style={{ fontFamily: 'monospace' }}>
                  {fmtMoney(Number(d.sales.total || 0) + Number(d.commission || 0) + Number(d.repairs || 0))}
                </span>
              </div>
            </div>
          )}

          {/* Section 2: Outflows & Liabilities */}
          {(sectionFilter === 'all' || sectionFilter === 'outflows') && (
            <div style={{ marginBottom: '18px' }}>
              <div style={{ fontWeight: 700, fontSize: '0.88rem', color: '#0f172a', marginBottom: '6px' }}>
                Outflows &amp; Liabilities:
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0 3px 16px' }}>
                <span>Operating Expenses ({d.expenses?.count || 0} entries):</span>
                <span style={{ fontFamily: 'monospace', color: '#dc2626' }}>({fmtMoney(d.expenses.total)})</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0 3px 16px' }}>
                <span>Customer Refunds:</span>
                <span style={{ fontFamily: 'monospace', color: '#dc2626' }}>({fmtMoney(d.refunds)})</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0 3px 16px' }}>
                <span>Stock Purchases:</span>
                <span style={{ fontFamily: 'monospace' }}>{fmtMoney(d.purchases)}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0 3px 16px' }}>
                <span>Supplier Payables (Outstanding to dealers):</span>
                <span style={{ fontFamily: 'monospace' }}>{fmtMoney(d.payables)}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0 3px 16px' }}>
                <span>Customer Receivables (Outstanding khata):</span>
                <span style={{ fontFamily: 'monospace' }}>{fmtMoney(d.receivables)}</span>
              </div>
            </div>
          )}

          {/* Section 3: Inventory & Stock Position */}
          {(sectionFilter === 'all' || sectionFilter === 'inventory') && (
            <div style={{ marginBottom: '18px' }}>
              <div style={{ fontWeight: 700, fontSize: '0.88rem', color: '#0f172a', marginBottom: '6px' }}>
                Inventory &amp; Stock Position:
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0 3px 16px' }}>
                <span>Total Active SKUs:</span>
                <span style={{ fontFamily: 'monospace' }}>{Number(d.stock.totalSkus).toLocaleString()}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0 3px 16px' }}>
                <span>Total Stock Valuation:</span>
                <span style={{ fontFamily: 'monospace', fontWeight: 600 }}>{fmtMoney(d.stock.value)}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0 3px 32px', color: d.stock.lowStock > 0 ? '#dc2626' : '#334155' }}>
                <span>Low Stock Items:</span>
                <span style={{ fontFamily: 'monospace' }}>{Number(d.stock.lowStock)}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0 3px 32px', color: d.stock.outOfStock > 0 ? '#dc2626' : '#334155' }}>
                <span>Out of Stock Items:</span>
                <span style={{ fontFamily: 'monospace' }}>{Number(d.stock.outOfStock)}</span>
              </div>
              {d.topItem && (
                <div style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0 3px 16px' }}>
                  <span>Top Seller ({d.topItem.item_name} · {d.topItem.sku}):</span>
                  <span style={{ fontFamily: 'monospace' }}>{Number(d.topItem.qty_sold).toLocaleString()} pcs</span>
                </div>
              )}
            </div>
          )}

          {/* Grand Total */}
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              padding: '10px 0',
              marginTop: '12px',
              borderTop: '2px solid #0f172a',
              borderBottom: '2px solid #0f172a',
              fontWeight: 700,
              fontSize: '0.95rem',
            }}
          >
            <span>Net Cash Flow (Sales + Commission − Expenses):</span>
            <span style={{ fontFamily: 'monospace', color: d.netCash >= 0 ? '#16a34a' : '#dc2626' }}>
              {fmtMoney(d.netCash)}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
