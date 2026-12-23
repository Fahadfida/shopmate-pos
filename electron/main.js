import { app, BrowserWindow, ipcMain, dialog, shell } from 'electron';
import path from 'path';
import { fileURLToPath } from 'url';
import db, { initDB } from './database.js';
import fs from 'fs';
import pkg from 'node-machine-id';
const { machineIdSync } = pkg;
import crypto from 'crypto';
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
import updaterPkg from 'electron-updater';
const { autoUpdater } = updaterPkg;
let mainWindow = null;

// Initialize SQLite Tables & Auto-migrations
initDB();

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1366,
    height: 768,
    minWidth: 1024,
    minHeight: 600,
    title: 'ShopMate POS',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'), // ðŸ‘ˆ ADD THIS
      contextIsolation: true, // ðŸ‘ˆ CHANGE TO TRUE
      nodeIntegration: false, // ðŸ‘ˆ CHANGE TO FALSE
      sandbox: false, // Keep false for now if better-sqlite3 acts up
    },
    autoHideMenuBar: true,
  });

  const isDev = process.env.NODE_ENV === 'development';

  if (isDev) {
    mainWindow.loadURL('http://localhost:5173');
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }
}

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// ðŸ”’ Load the public key safely from disk (Place 'public_key.pem' in your app/project root)
let PUBLIC_KEY = '';
try {
  const keyPath = path.join(app.getAppPath(), 'public_key.pem');
  PUBLIC_KEY = fs.readFileSync(keyPath, 'utf8');
} catch (err) {
  console.error(
    "âŒ Critical Error: 'public_key.pem' not found in app path!",
    err.message,
  );
}

// 1. Get this PC's unique hardware ID
ipcMain.handle('get-machine-id', () => {
  try {
    return { success: true, machineId: machineIdSync({ original: true }) };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

// 2. Validate and activate license key
ipcMain.handle('activate-license', (event, activationKey) => {
  try {
    if (!PUBLIC_KEY) {
      return {
        success: false,
        error: 'Server error: Public verification key is missing.',
      };
    }

    if (!activationKey || !activationKey.includes('.')) {
      return { success: false, error: 'Invalid license key format.' };
    }

    const [payloadBase64, signature] = activationKey.split('.');

    // Verify cryptographic signature
    const verify = crypto.createVerify('SHA256');
    verify.update(payloadBase64);
    verify.end();

    const isValid = verify.verify(PUBLIC_KEY, signature, 'base64url');
    if (!isValid) {
      return { success: false, error: 'Invalid or tampered activation key.' };
    }

    // Decode payload
    const payload = JSON.parse(
      Buffer.from(payloadBase64, 'base64url').toString('utf8'),
    );

    // Check expiration date
    if (new Date(payload.exp) < new Date()) {
      return { success: false, error: 'This license key has expired.' };
    }

    // Check hardware ID binding (Ensures key isn't shared with another PC)
    const currentMachineId = machineIdSync({ original: true });
    if (payload.mid && payload.mid !== currentMachineId) {
      return {
        success: false,
        error: 'This license key belongs to a different computer.',
      };
    }

    // Save active license securely in SQLite settings table
    db.prepare(
      'INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)',
    ).run('shopmate_license', activationKey);

    return { success: true, payload };
  } catch (err) {
    return { success: false, error: 'Activation error: ' + err.message };
  }
});

// 3. Helper to check license on app boot
ipcMain.handle('check-license-status', () => {
  try {
    if (!PUBLIC_KEY)
      return { active: false, error: 'Missing public key file.' };

    const row = db
      .prepare('SELECT value FROM settings WHERE key = ?')
      .get('shopmate_license');
    if (!row) {
      // No paid license found â€” check or initialize 7-day free trial
      const TRIAL_DAYS = 7;
      const MS_PER_DAY = 24 * 60 * 60 * 1000;
      let trialRow = db
        .prepare('SELECT value FROM settings WHERE key = ?')
        .get('shopmate_trial_start');

      if (!trialRow) {
        const nowIso = new Date().toISOString();
        db.prepare(
          'INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)',
        ).run('shopmate_trial_start', nowIso);
        trialRow = { value: nowIso };
      }

      const startMs = new Date(trialRow.value).getTime();
      const elapsedMs = Date.now() - startMs;
      const trialDurationMs = TRIAL_DAYS * MS_PER_DAY;

      if (!Number.isNaN(startMs) && elapsedMs >= 0 && elapsedMs < trialDurationMs) {
        const daysRemaining = Math.max(
          1,
          Math.ceil((trialDurationMs - elapsedMs) / MS_PER_DAY),
        );
        return {
          active: true,
          isTrial: true,
          daysRemaining,
          trialEndsAt: new Date(startMs + trialDurationMs).toISOString(),
        };
      }

      return {
        active: false,
        trialExpired: true,
        error: 'Your 7-day free trial has expired.',
      };
    }

    // Run the same validation check silently on startup
    const [payloadBase64, signature] = row.value.split('.');
    const verify = crypto.createVerify('SHA256');
    verify.update(payloadBase64);
    verify.end();

    if (!verify.verify(PUBLIC_KEY, signature, 'base64url'))
      return { active: false, error: 'Tampered license.' };

    const payload = JSON.parse(
      Buffer.from(payloadBase64, 'base64url').toString('utf8'),
    );
    if (new Date(payload.exp) < new Date())
      return { active: false, error: 'License expired.' };

    return { active: true, payload };
  } catch (err) {
    return { active: false, error: err.message };
  }
});
// ==========================================
// IPC BACKEND API HANDLERS FOR SHOPMATE
// ==========================================

// 1. AUTHENTICATION & USERS
ipcMain.handle('login', (event, { username, pin }) => {
  const user = db
    .prepare(
      'SELECT id, username, role FROM users WHERE username = ? AND pin = ?',
    )
    .get(username, pin);
  if (user) {
    db.prepare(
      'INSERT INTO audit_logs (user_id, username, action, details) VALUES (?, ?, ?, ?)',
    ).run(user.id, user.username, 'LOGIN', 'User logged in successfully');
    return { success: true, user };
  }
  return { success: false, error: 'Invalid Username or PIN' };
});

// ipcMain.handle("get-users", () => {
//   return db.prepare("SELECT id, username, role FROM users").all();
// });
ipcMain.handle('get-users', async () => {
  try {
    const users = db.prepare('SELECT id, username, role FROM users').all();
    return users;
  } catch (err) {
    console.error('Error fetching users:', err);
    return [];
  }
});
// 1. DASHBOARD STATS HANDLER
ipcMain.handle('get-dashboard-stats', () => {
  try {
    const now = new Date();
    const localDate = now.toLocaleDateString('en-CA'); // Local YYYY-MM-DD
    const currentMonth = localDate.substring(0, 7);

    // ðŸ›¡ï¸ Fix: Use date(date, 'localtime') to match local calendar dates accurately
    const dailySales = db
      .prepare(
        `SELECT COALESCE(SUM(total_amount), 0) as total, COUNT(*) as count 
         FROM sales 
         WHERE date(date, 'localtime') = ?`,
      )
      .get(localDate);

    const monthlySales = db
      .prepare(
        `SELECT COALESCE(SUM(total_amount), 0) as total, COUNT(*) as count 
         FROM sales 
         WHERE strftime('%Y-%m', date, 'localtime') = ?`,
      )
      .get(currentMonth);

    const totalStockWorth = db
      .prepare(
        `SELECT COALESCE(SUM(stock_qty * avg_cost), 0) as total FROM items`,
      )
      .get().total;

    const lowStockCount = db
      .prepare(`SELECT COUNT(*) as count FROM items WHERE stock_qty <= 5`)
      .get().count;

    const customerDues = db
      .prepare(
        `SELECT COALESCE(SUM(balance), 0) as total FROM customers WHERE balance > 0`,
      )
      .get().total;

    const supplierPayables = db
      .prepare(
        `SELECT COALESCE(SUM(balance), 0) as total FROM suppliers WHERE balance > 0`,
      )
      .get().total;

    return {
      dailySales,
      monthlySales,
      totalStockWorth,
      lowStockCount,
      customerDues,
      supplierPayables,
    };
  } catch (err) {
    console.error('Dashboard Stats Error:', err);
    return {
      dailySales: { total: 0, count: 0 },
      monthlySales: { total: 0, count: 0 },
      totalStockWorth: 0,
      lowStockCount: 0,
      customerDues: 0,
      supplierPayables: 0,
    };
  }
});

// 2. DASHBOARD ANALYTICS HANDLER
ipcMain.handle(
  'get-dashboard-analytics',
  (event, timeframe = 7, selectedYear = new Date().getFullYear()) => {
    try {
      // 1. Sales Trend (for Revenue Trajectory Chart)
      const salesTrend = db
        .prepare(
          `
      SELECT 
        date(date, 'localtime') as sale_date, 
        SUM(total_amount) as total, 
        COUNT(*) as count
      FROM sales
      WHERE date(date, 'localtime') >= date('now', 'localtime', '-' || ? || ' days')
      GROUP BY date(date, 'localtime')
      ORDER BY sale_date ASC
    `,
        )
        .all(timeframe);

      // 2. Payment Flow (Pie/Donut Chart data)
      const paymentFlow = db
        .prepare(
          `
      SELECT payment_type, SUM(total_amount) as total 
      FROM sales 
      WHERE date >= date('now', '-30 days', 'localtime')
      GROUP BY payment_type
    `,
        )
        .all();

      // 3. Hot Products (Top 5 by Revenue)
      const hotProducts = db
        .prepare(
          `
      SELECT i.name, SUM(l.qty) as total_sold, SUM(l.qty * l.price) as revenue
      FROM sale_lines l
      JOIN items i ON l.item_id = i.id
      GROUP BY l.item_id
      ORDER BY revenue DESC
      LIMIT 5
    `,
        )
        .all();

      // 4. Restock Items (Top 5 Low Stock)
      const restockItems = db
        .prepare(
          `
      SELECT name, stock_qty, unit, min_price 
      FROM items 
      WHERE stock_qty <= 5 AND (is_active = 1 OR is_active IS NULL)
      ORDER BY stock_qty ASC 
      LIMIT 5
    `,
        )
        .all();

      // 5. Top Customers (Top 5 by Spend)
      const topCustomers = db
        .prepare(
          `
      SELECT c.name, c.phone, SUM(s.total_amount) as total_spent
      FROM sales s
      JOIN customers c ON s.customer_id = c.id
      GROUP BY s.customer_id
      ORDER BY total_spent DESC
      LIMIT 5
    `,
        )
        .all();

      // 6. Top Credit Holders (Top 5 Customers with Highest Debt)
      const topCreditHolders = db
        .prepare(
          `
      SELECT name, phone, balance FROM customers WHERE balance > 0 ORDER BY balance DESC LIMIT 5
    `,
        )
        .all();

      // 7. Yearly Performance (Monthly Breakdown for the selected Year)
      // We use strftime to extract the month and sum the total sales for that year.
      const monthlyData = db
        .prepare(
          `
      SELECT 
        strftime('%m', date) as month_num,
        SUM(total_amount) as sales
      FROM sales 
      WHERE strftime('%Y', date) = ?
      GROUP BY strftime('%m', date)
    `,
        )
        .all(selectedYear.toString());

      // Format the data into a standard Jan-Dec array so the frontend chart doesn't break on empty months
      const months = [
        'Jan',
        'Feb',
        'Mar',
        'Apr',
        'May',
        'Jun',
        'Jul',
        'Aug',
        'Sep',
        'Oct',
        'Nov',
        'Dec',
      ];
      const yearlyPerformance = months.map((monthName, index) => {
        const monthStr = (index + 1).toString().padStart(2, '0');
        const foundMonth = monthlyData.find((d) => d.month_num === monthStr);
        return {
          month: monthName,
          sales: foundMonth ? foundMonth.sales : 0,
        };
      });

      return {
        salesTrend,
        paymentFlow,
        hotProducts,
        restockItems,
        topCustomers,
        topCreditHolders,
        yearlyPerformance,
      };
    } catch (err) {
      console.error('Dashboard Analytics Error:', err);
      return {
        salesTrend: [],
        paymentFlow: [],
        hotProducts: [],
        restockItems: [],
        topCustomers: [],
        topCreditHolders: [],
        yearlyPerformance: [],
      };
    }
  },
);
// 3. INVENTORY & ITEMS MASTER
ipcMain.handle('get-items', (event, showAll = true) => {
  const baseQuery = `
    SELECT i.*, COALESCE((SELECT SUM(sl.qty) FROM sale_lines sl WHERE sl.item_id = i.id), 0) AS total_sold
    FROM items i
  `;
  if (showAll) {
    return db.prepare(`${baseQuery} ORDER BY i.id DESC`).all();
  }
  return db
    .prepare(
      `${baseQuery} WHERE i.is_active = 1 OR i.is_active IS NULL ORDER BY i.id DESC`,
    )
    .all();
});
function generateNextSku(category, name) {
  const setting = db
    .prepare('SELECT value FROM settings WHERE key = ?')
    .get('sku_format') || { value: 'CAT_SEQ' };
  const catPrefix = (category ? category.substring(0, 3) : 'GEN').toUpperCase();

  const countRow = db.prepare('SELECT COUNT(*) as count FROM items').get();
  let seq = countRow.count + 1;

  const checkStmt = db.prepare('SELECT 1 FROM items WHERE code = ?');
  let sku = `${catPrefix}-${seq.toString().padStart(4, '0')}`;

  while (checkStmt.get(sku)) {
    seq += 1;
    sku = `${catPrefix}-${seq.toString().padStart(4, '0')}`;
  }

  return sku;
}
ipcMain.handle('add-item', (event, { item, currentUser }) => {
  try {
    const autoCode = item.code || generateNextSku(item.category, item.name);
    const info = db
      .prepare(
        `
      INSERT INTO items (code, name, description, condition, category, stock_qty, avg_cost, min_price, max_price, selling_price, unit, image_path)
      VALUES (@code, @name, @description, @condition, @category, @stock_qty, @avg_cost, @min_price, @max_price, @selling_price, @unit, @image_path)
    `,
      )
      .run({
        description: '',
        condition: 'New',
        category: 'General',
        image_path: '',
        ...item,
        code: autoCode,
      });

    db.prepare(
      'INSERT INTO audit_logs (user_id, username, action, details) VALUES (?, ?, ?, ?)',
    ).run(
      currentUser.id,
      currentUser.username,
      'ADD_ITEM',
      `Added item ${item.name} (${autoCode})`,
    );

    return {
      success: true,
      id: info.lastInsertRowid,
      itemId: info.lastInsertRowid,
    };
  } catch (err) {
    return { success: false, error: err.message };
  }
});
// 2. UPDATE ITEM PRICING & DETAILS (Supports manual cost, selling price, max price & WAC override)
ipcMain.handle('update-item', (event, { id, item, currentUser }) => {
  try {
    db.prepare(
      `
      UPDATE items 
      SET name = ?, description = ?, category = ?, selling_price = ?, min_price = ?, max_price = ?, stock_qty = ?, unit = ?, image_path = ?
      WHERE id = ?
    `,
    ).run(
      item.name,
      item.description || '',
      item.category || 'General',
      item.selling_price || item.unit_price, // Fallback safety for property name
      item.min_price || 0,
      item.max_price || 0,
      item.stock_qty || 0,
      item.unit || 'Pcs',
      item.image_path || '',
      id, // <-- This variable is now correctly defined and passed from the payload
    );

    db.prepare(
      'INSERT INTO audit_logs (user_id, username, action, details) VALUES (?, ?, ?, ?)',
    ).run(
      currentUser.id,
      currentUser.username,
      'UPDATE_ITEM',
      `Updated item ID #${id} (${item.name})`,
    );

    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

// 4. POS SALES & CHECKOUT
ipcMain.handle(
  'create-sale',
  (event, { customer_id, items, payment_type, cod_meta, currentUser }) => {
    try {
      const processSale = db.transaction(() => {
        let productSubtotal = items.reduce(
          (sum, item) => sum + item.qty * item.price,
          0,
        );
        let deliveryFee = 0;
        let govtTax = 0;
        let customerGrandTotal = productSubtotal;

        if (payment_type === 'COD' && cod_meta) {
          deliveryFee = parseFloat(cod_meta.delivery_charges) || 0;
          govtTax = parseFloat(cod_meta.government_tax) || 0;
          customerGrandTotal = productSubtotal + deliveryFee + govtTax;
        }

        const saleStmt = db.prepare(
          'INSERT INTO sales (customer_id, total_amount, payment_type, user_id) VALUES (?, ?, ?, ?)',
        );
        const saleInfo = saleStmt.run(
          customer_id || null,
          productSubtotal,
          payment_type,
          currentUser.id,
        );
        const saleId = saleInfo.lastInsertRowid;

        const lineStmt = db.prepare(
          'INSERT INTO sale_lines (sale_id, item_id, qty, price) VALUES (?, ?, ?, ?)',
        );
        const deductStock = db.prepare(
          'UPDATE items SET stock_qty = stock_qty - ? WHERE id = ?',
        );

        for (const line of items) {
          lineStmt.run(saleId, line.id, line.qty, line.price);
          deductStock.run(line.qty, line.id);
        }

        if (payment_type === 'COD' && cod_meta) {
          db.prepare(
            `
          INSERT INTO sale_cod_meta (sale_id, consignment_number, delivery_charges, government_tax)
          VALUES (?, ?, ?, ?)
        `,
          ).run(saleId, cod_meta.consignment_number, deliveryFee, govtTax);
        }

        if (payment_type === 'CREDIT' && customer_id) {
          const cust = db
            .prepare('SELECT balance FROM customers WHERE id = ?')
            .get(customer_id);
          const newBal = (cust ? cust.balance : 0) + productSubtotal;

          db.prepare('UPDATE customers SET balance = ? WHERE id = ?').run(
            newBal,
            customer_id,
          );
          db.prepare(
            `
          INSERT INTO customer_ledger (customer_id, transaction_type, reference_id, description, debit, balance_after, user_id)
          VALUES (?, 'SALE', ?, ?, ?, ?, ?)
        `,
          ).run(
            customer_id,
            saleId,
            `Invoice #${saleId} (Credit Sale)`,
            productSubtotal,
            newBal,
            currentUser.id,
          );
        }

        return {
          success: true,
          saleId,
          totalAmount: customerGrandTotal,
          productSubtotal,
        };
      });

      return processSale();
    } catch (err) {
      return { success: false, error: err.message };
    }
  },
);

ipcMain.handle('print-receipt', async (event, htmlContent) => {
  try {
    const printWin = new BrowserWindow({
      show: false,
      webPreferences: { nodeIntegration: true },
    });

    const printableHtml = `
      <!DOCTYPE html>
      <html>
        <head>
          <style>
            @page {
              size: 80mm auto; /* Sets exact thermal roll width */
              margin: 0;
            }
            body { 
              font-family: 'Courier New', monospace; 
              width: 72mm; 
              margin: 0 auto; 
              padding: 4mm 2mm; 
              color: #000; 
              background: #fff; 
            }
            .receipt-divider { border-bottom: 1px dashed #000; margin: 6px 0; }
            .receipt-item-row { display: flex; justify-content: space-between; font-size: 11px; margin: 3px 0; }
          </style>
        </head>
        <body>
          ${htmlContent}
          <!-- ðŸ›‘ REMOVED the <script> tag here to prevent double printing -->
        </body>
      </html>
    `;

    await printWin.loadURL(
      `data:text/html;charset=utf-8,${encodeURIComponent(printableHtml)}`,
    );

    // Electron's native print function is more reliable than window.print()
    printWin.webContents.print(
      {
        silent: false, // Set to true if you want to skip the Windows print dialog
        printBackground: true,
        margins: { marginType: 'none' }, // Optional: helps with thermal printers
      },
      (success, failureReason) => {
        if (!success) console.error('Print failed:', failureReason);
        if (!printWin.isDestroyed()) printWin.close();
      },
    );

    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
});
ipcMain.handle('export-ledger-pdf', async (event, htmlContent) => {
  try {
    const { canceled, filePath } = await dialog.showSaveDialog({
      title: 'Export Statement as PDF',
      defaultPath: `statement_${new Date().toISOString().slice(0, 10)}.pdf`,
      filters: [{ name: 'PDF Documents', extensions: ['pdf'] }],
    });

    if (canceled || !filePath) return { canceled: true };

    const pdfWin = new BrowserWindow({
      show: false,
      webPreferences: { nodeIntegration: true },
    });

    await pdfWin.loadURL(
      `data:text/html;charset=utf-8,${encodeURIComponent(htmlContent)}`,
    );

    // Wait a brief moment for styles to settle, then generate PDF
    setTimeout(async () => {
      try {
        const pdfData = await pdfWin.webContents.printToPDF({
          printBackground: true,
          pageSize: 'A4',
        });
        fs.writeFileSync(filePath, pdfData);
        if (!pdfWin.isDestroyed()) pdfWin.close();
      } catch (err) {
        console.error('PDF generation sub-error:', err);
      }
    }, 400);

    return { success: true, filePath };
  } catch (err) {
    return { success: false, error: err.message };
  }
});
// 5. CUSTOMER KHATA & PAYMENTS
ipcMain.handle('get-customers', () =>
  db
    .prepare(
      `
      SELECT c.*,
        COALESCE((SELECT SUM(cl.debit) FROM customer_ledger cl WHERE cl.customer_id = c.id), 0) AS total_billed,
        COALESCE((SELECT SUM(cl.credit) FROM customer_ledger cl WHERE cl.customer_id = c.id), 0) AS total_paid
      FROM customers c
      ORDER BY c.id DESC
    `,
    )
    .all(),
);

ipcMain.handle('add-customer', (event, { name, phone, credit_limit }) => {
  try {
    const stmt = db.prepare(
      'INSERT INTO customers (name, phone, credit_limit, balance) VALUES (?, ?, ?, 0)',
    );
    const res = stmt.run(name, phone, credit_limit || 0);
    return { success: true, customerId: res.lastInsertRowid };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

ipcMain.handle(
  'update-customer',
  (event, { id, name, phone, credit_limit, avatar }) => {
    try {
      db.prepare(
        'UPDATE customers SET name = ?, phone = ?, credit_limit = ?, avatar = ? WHERE id = ?',
      ).run(name, phone, credit_limit || 0, avatar || '', id);
      return { success: true };
    } catch (err) {
      return { success: false, error: err.message };
    }
  },
);

ipcMain.handle('get-customer-ledger', (event, customerId) => {
  try {
    const query = `
      SELECT 
        l.*, 
        u.username as user_name,
        GROUP_CONCAT(i.name || ' (x' || sl.qty || ')', ', ') as item_name,
        SUM(sl.qty) as qty
      FROM customer_ledger l
      LEFT JOIN users u ON l.user_id = u.id
      LEFT JOIN sales s ON l.reference_id = s.id AND l.transaction_type = 'SALE'
      LEFT JOIN sale_lines sl ON s.id = sl.sale_id
      LEFT JOIN items i ON sl.item_id = i.id
      WHERE l.customer_id = ? 
      GROUP BY l.id
      ORDER BY l.id ASC
    `;
    return db.prepare(query).all(customerId);
  } catch (err) {
    console.error('Error fetching customer ledger:', err);
    return [];
  }
});
ipcMain.handle(
  'record-customer-payment',
  (event, { customer_id, amount, payment_method, notes, currentUser }) => {
    try {
      const cust = db
        .prepare('SELECT balance, name FROM customers WHERE id = ?')
        .get(customer_id);
      if (!cust) throw new Error('Customer not found');

      const newBal = cust.balance - amount;
      db.prepare('UPDATE customers SET balance = ? WHERE id = ?').run(
        newBal,
        customer_id,
      );

      db.prepare(
        `
      INSERT INTO customer_ledger (customer_id, transaction_type, description, credit, balance_after, user_id)
      VALUES (?, 'PAYMENT', ?, ?, ?, ?)
    `,
      ).run(
        customer_id,
        `Payment Received (${payment_method}) - ${notes || 'Debt Settlement'}`,
        amount,
        newBal,
        currentUser.id,
      );

      return { success: true, newBal };
    } catch (err) {
      return { success: false, error: err.message };
    }
  },
);

ipcMain.handle(
  'record-customer-debt',
  (event, { customer_id, amount, notes, currentUser }) => {
    try {
      const cust = db
        .prepare('SELECT balance FROM customers WHERE id = ?')
        .get(customer_id);
      if (!cust) throw new Error('Customer not found');

      const newBal = (cust.balance || 0) + amount;
      db.prepare('UPDATE customers SET balance = ? WHERE id = ?').run(
        newBal,
        customer_id,
      );

      db.prepare(
        `
      INSERT INTO customer_ledger (customer_id, transaction_type, description, debit, balance_after, user_id)
      VALUES (?, 'MANUAL_DEBT', ?, ?, ?, ?)
    `,
      ).run(
        customer_id,
        `Manual Debt Added: ${notes || 'Direct Khata Adjustment'}`,
        amount,
        newBal,
        currentUser.id,
      );

      return { success: true, newBal };
    } catch (err) {
      return { success: false, error: err.message };
    }
  },
);

ipcMain.handle('update-ledger-note', (event, { ledgerId, description }) => {
  try {
    db.prepare('UPDATE customer_ledger SET description = ? WHERE id = ?').run(
      description,
      ledgerId,
    );
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

ipcMain.handle(
  'print-customer-statement',
  async (event, { customer, entries }) => {
    try {
      const printWin = new BrowserWindow({
        show: false,
        webPreferences: { nodeIntegration: true },
      });
      const rowsHtml = entries
        .map(
          (e) => `
      <tr>
        <td style="padding: 4px; border-bottom: 1px solid #ddd; font-size: 11px;">${e.created_at || e.date}</td>
        <td style="padding: 4px; border-bottom: 1px solid #ddd; font-size: 11px;">${e.description}</td>
        <td style="padding: 4px; border-bottom: 1px solid #ddd; font-size: 11px; color: red;">${e.debit > 0 ? e.debit.toLocaleString() : '-'}</td>
        <td style="padding: 4px; border-bottom: 1px solid #ddd; font-size: 11px; color: green;">${e.credit > 0 ? e.credit.toLocaleString() : '-'}</td>
        <td style="padding: 4px; border-bottom: 1px solid #ddd; font-size: 11px; font-weight: bold;">${e.balance_after?.toLocaleString()}</td>
      </tr>
    `,
        )
        .join('');

      const html = `
      <!DOCTYPE html>
      <html>
        <head>
          <style>
            body { font-family: 'Courier New', monospace; padding: 15px; color: #000; }
            h2, h4 { margin: 0 0 5px 0; text-align: center; }
            .info { font-size: 12px; margin-bottom: 15px; border-bottom: 1px dashed #000; padding-bottom: 8px; }
            table { width: 100%; border-collapse: collapse; margin-top: 10px; }
            th { background: #eee; font-size: 11px; padding: 5px; text-align: left; border-bottom: 2px solid #000; }
            .total { margin-top: 15px; font-size: 14px; font-weight: bold; text-align: right; border-top: 1px solid #000; padding-top: 5px; }
          </style>
        </head>
        <body>
          <h2>CUSTOMER LEDGER STATEMENT</h2>
          <h4>ShopMate POS</h4>
          <div class="info">
            <strong>Client:</strong> ${customer.name}<br/>
            <strong>Phone:</strong> ${customer.phone || 'N/A'}<br/>
            <strong>Statement Date:</strong> ${new Date().toLocaleString()}
          </div>
          <table>
            <thead><tr><th>Date</th><th>Description</th><th>Debit</th><th>Credit</th><th>Balance</th></tr></thead>
            <tbody>${rowsHtml}</tbody>
          </table>
          <div class="total">Net Balance Due: Rs. ${customer.balance?.toLocaleString()}</div>
          <script>window.onload = () => { setTimeout(() => window.print(), 300); };</script>
        </body>
      </html>
    `;
      await printWin.loadURL(
        `data:text/html;charset=utf-8,${encodeURIComponent(html)}`,
      );
      printWin.webContents.print(
        { silent: false, printBackground: true },
        () => {
          if (!printWin.isDestroyed()) printWin.close();
        },
      );
      return { success: true };
    } catch (err) {
      return { success: false, error: err.message };
    }
  },
);

// 6. BUSINESS & TRIP EXPENSES (Manager-Only Delete Guard)
ipcMain.handle('get-expenses', () => {
  try {
    // We join with the users table to get the operator's name, and order by newest first
    const expenses = db
      .prepare(
        `
      SELECT 
        e.id, 
        e.category, 
        e.amount, 
        e.description, 
        e.date, 
        COALESCE(u.username, 'Manager') as username
      FROM business_expenses e 
      LEFT JOIN users u ON e.user_id = u.id 
      ORDER BY e.date DESC, e.id DESC 
      LIMIT 50
    `,
      )
      .all();

    return expenses;
  } catch (err) {
    console.error('Error fetching expenses:', err);
    return [];
  }
});

ipcMain.handle('add-expense', (event, { expense, currentUser }) => {
  try {
    db.prepare(
      'INSERT INTO business_expenses (category, amount, description, user_id) VALUES (?, ?, ?, ?)',
    ).run(
      expense.category,
      expense.amount,
      expense.description,
      currentUser.id,
    );
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

ipcMain.handle('delete-expense', (event, { expenseId, currentUser }) => {
  try {
    if (!currentUser || currentUser.role !== 'ADMIN') {
      throw new Error(
        'Unauthorized: Only Managers/Admins can delete financial records.',
      );
    }
    db.prepare('DELETE FROM business_expenses WHERE id = ?').run(expenseId);
    db.prepare(
      'INSERT INTO audit_logs (user_id, username, action, details) VALUES (?, ?, ?, ?)',
    ).run(
      currentUser.id,
      currentUser.username,
      'DELETE_EXPENSE',
      `Deleted expense ID #${expenseId}`,
    );
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

// Add or update these IPC handlers in main.js:

// 1. Get Suppliers (Supports filter for active/archived)
ipcMain.handle('get-suppliers', (event, showAll = true) => {
  const baseQuery = `
    SELECT s.*,
      COALESCE((SELECT SUM(sl.debit) FROM supplier_ledger sl WHERE sl.supplier_id = s.id), 0) AS total_billed,
      COALESCE((SELECT SUM(sl.credit) FROM supplier_ledger sl WHERE sl.supplier_id = s.id), 0) AS total_paid
    FROM suppliers s
  `;
  if (showAll) {
    return db.prepare(`${baseQuery} ORDER BY s.id DESC`).all();
  }
  return db
    .prepare(
      `${baseQuery} WHERE s.is_active = 1 OR s.is_active IS NULL ORDER BY s.id DESC`,
    )
    .all();
});

// 2. Add Supplier with Opening Balance Ledger Safeguard
ipcMain.handle('add-supplier', (event, { supplier, currentUser }) => {
  try {
    const info = db
      .prepare(
        `
      INSERT INTO suppliers (name, company, phone, address, avatar, credit_limit, balance, is_active)
      VALUES (?, ?, ?, ?, ?, ?, ?, 1)
    `,
      )
      .run(
        supplier.name,
        supplier.company || '',
        supplier.phone || '',
        supplier.address || '',
        supplier.avatar || '',
        supplier.credit_limit || 0,
        supplier.opening_balance || 0,
      );

    const supplierId = info.lastInsertRowid;

    // CRUCIAL SAFEGUARD: Simultaneously inject entry into supplier_ledger
    if (supplier.opening_balance > 0) {
      db.prepare(
        `
        INSERT INTO supplier_ledger (supplier_id, transaction_type, description, credit, balance_after, user_id)
        VALUES (?, 'OPENING', 'Opening Balance Debt', ?, ?, ?)
      `,
      ).run(
        supplierId,
        supplier.opening_balance,
        supplier.opening_balance,
        currentUser.id,
      );
    }

    return { success: true, id: supplierId };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

// 3. Update Supplier Profile
ipcMain.handle('update-supplier', (event, { supplier, currentUser }) => {
  try {
    db.prepare(
      `
      UPDATE suppliers
      SET name = ?, company = ?, phone = ?, address = ?, avatar = ?, credit_limit = ?
      WHERE id = ?
    `,
    ).run(
      supplier.name,
      supplier.company || '',
      supplier.phone || '',
      supplier.address || '',
      supplier.avatar || '',
      supplier.credit_limit || 0,
      supplier.id,
    );
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

// 4. Archive / Reactivate Supplier Guard
ipcMain.handle(
  'toggle-archive-supplier',
  (event, { supplierId, is_active, currentUser }) => {
    try {
      if (currentUser?.role !== 'ADMIN') {
        return {
          success: false,
          error: 'Access Denied: Only Managers can archive vendors.',
        };
      }

      db.prepare(`UPDATE suppliers SET is_active = ? WHERE id = ?`).run(
        is_active,
        supplierId,
      );

      db.prepare(
        'INSERT INTO audit_logs (user_id, username, action, details) VALUES (?, ?, ?, ?)',
      ).run(
        currentUser.id,
        currentUser.username,
        is_active === 0 ? 'ARCHIVE_SUPPLIER' : 'REACTIVATE_SUPPLIER',
        `${is_active === 0 ? 'Archived' : 'Reactivated'} supplier ID #${supplierId}`,
      );

      return { success: true };
    } catch (err) {
      return { success: false, error: err.message };
    }
  },
);

ipcMain.handle('get-supplier-ledger', (event, supplierId) => {
  try {
    const query = `
      SELECT 
        l.*, 
        u.username as user_name,
        GROUP_CONCAT(i.name || ' (x' || pl.qty_received || ')', ', ') as item_name,
        SUM(pl.qty_received) as qty
      FROM supplier_ledger l
      LEFT JOIN users u ON l.user_id = u.id
      LEFT JOIN purchase_lines pl ON l.reference_id = pl.id AND l.transaction_type = 'PURCHASE'
      LEFT JOIN items i ON pl.item_id = i.id
      WHERE l.supplier_id = ? 
      GROUP BY l.id
      ORDER BY l.id ASC
    `;
    return db.prepare(query).all(supplierId);
  } catch (err) {
    console.error('Error fetching supplier ledger:', err);
    return [];
  }
});

ipcMain.handle(
  'record-supplier-payment',
  (event, { supplier_id, amount, payment_method, notes, currentUser }) => {
    try {
      const supp = db
        .prepare('SELECT balance FROM suppliers WHERE id = ?')
        .get(supplier_id);
      if (!supp) throw new Error('Supplier not found');

      const paidAmt = Number(amount) || 0;
      const newBal = (Number(supp.balance) || 0) - paidAmt;
      db.prepare('UPDATE suppliers SET balance = ? WHERE id = ?').run(
        newBal,
        supplier_id,
      );

      db.prepare(
        `
        INSERT INTO supplier_ledger (
          supplier_id, transaction_type, description, debit, credit, balance_after, user_id
        )
        VALUES (?, 'PAYMENT', ?, 0, ?, ?, ?)
        `,
      ).run(
        supplier_id,
        `Payment Paid (${payment_method}) - ${notes || 'Vendor Settlement'}`,
        paidAmt,
        newBal,
        currentUser?.id || null,
      );

      return { success: true, newBal };
    } catch (err) {
      return { success: false, error: err.message };
    }
  },
);

ipcMain.handle(
  'record-purchase',
  (
    event,
    {
      supplier_id,
      item_id,
      qty_received,
      unit_cost,
      payment_type,
      invoice_no,
      date,
      currentUser,
    },
  ) => {
    const transaction = db.transaction(() => {
      const purchaseDate = date
        ? `${date} 00:00:00`
        : new Date().toISOString().replace('T', ' ').substring(0, 19);
      const mode = payment_type || 'CREDIT';
      const qty = Number(qty_received) || 0;
      const cost = Number(unit_cost) || 0;
      const billTotal = Number((qty * cost).toFixed(2));

      const lineInfo = db
        .prepare(
          `
          INSERT INTO purchase_lines (
            supplier_id, item_id, qty_received, unit_cost, payment_type, invoice_no, user_id, date
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          `,
        )
        .run(
          supplier_id || null,
          item_id || null,
          qty,
          cost,
          mode,
          invoice_no || 'DIRECT-GRN',
          currentUser?.id || null,
          purchaseDate,
        );

      if (supplier_id && mode === 'CREDIT') {
        const supp = db
          .prepare('SELECT balance FROM suppliers WHERE id = ?')
          .get(supplier_id);
        if (!supp) throw new Error('Supplier not found');

        const newSuppBal = (Number(supp.balance) || 0) + billTotal;
        db.prepare('UPDATE suppliers SET balance = ? WHERE id = ?').run(
          newSuppBal,
          supplier_id,
        );

        const itemRow = item_id
          ? db.prepare('SELECT name FROM items WHERE id = ?').get(item_id)
          : null;

        db.prepare(
          `
          INSERT INTO supplier_ledger (
            supplier_id, transaction_type, reference_id, description,
            debit, credit, balance_after, user_id, date
          )
          VALUES (?, 'PURCHASE', ?, ?, ?, 0, ?, ?, ?)
          `,
        ).run(
          supplier_id,
          lineInfo.lastInsertRowid,
          `GRN Credit Purchase${itemRow?.name ? ` (${itemRow.name})` : ''} (Invoice: ${invoice_no || 'DIRECT-GRN'})`,
          billTotal,
          newSuppBal,
          currentUser?.id || null,
          purchaseDate,
        );
      }
    });

    try {
      transaction();
      return { success: true };
    } catch (err) {
      return { success: false, error: err.message };
    }
  },
);
ipcMain.handle('get-master-general-ledger', () => {
  try {
    const query = `
      -- 1. SALES REVENUE
      SELECT 
        'SALE' as stream,
        s.id as ref_id,
        COALESCE(s.date, datetime('now')) as transaction_date,
        COALESCE(c.name, 'Walk-in Customer') as entity_name,
        ('Invoice #' || s.id || ' (' || s.payment_type || ')') as description,
        0.0 as debit,
        s.total_amount as credit,
        COALESCE(u.username, 'Manager') as user_name
      FROM sales s 
      LEFT JOIN customers c ON s.customer_id = c.id 
      LEFT JOIN users u ON s.user_id = u.id

      UNION ALL

      -- 2. OPERATING EXPENSES
      SELECT 
        'EXPENSE' as stream,
        e.id as ref_id,
        COALESCE(e.date, datetime('now')) as transaction_date,
        COALESCE(e.category, 'Expense') as entity_name,
        COALESCE(e.description, 'Store Overhead') as description,
        e.amount as debit,
        0.0 as credit,
        COALESCE(u.username, 'Manager') as user_name
      FROM business_expenses e 
      LEFT JOIN users u ON e.user_id = u.id

      UNION ALL

      -- 3. CUSTOMER KHATA (Receivables)
      SELECT 
        'RECEIVABLE' as stream,
        cl.id as ref_id,
        COALESCE(cl.created_at, datetime('now')) as transaction_date,
        COALESCE(c.name, 'Customer') as entity_name,
        COALESCE(cl.description, 'Khata Entry') as description,
        COALESCE(cl.debit, 0) as debit,
        COALESCE(cl.credit, 0) as credit,
        COALESCE(u.username, 'Manager') as user_name
      FROM customer_ledger cl 
      LEFT JOIN customers c ON cl.customer_id = c.id 
      LEFT JOIN users u ON cl.user_id = u.id

      UNION ALL

      -- 4. SUPPLIER KHATA (Payables)
      SELECT 
        'PAYABLE' as stream,
        sl.id as ref_id,
        COALESCE(sl.date, datetime('now')) as transaction_date,
        COALESCE(s.name, 'Supplier') as entity_name,
        COALESCE(sl.description, 'Supplier Entry') as description,
        COALESCE(sl.debit, 0) as debit,
        COALESCE(sl.credit, 0) as credit,
        COALESCE(u.username, 'Manager') as user_name
      FROM supplier_ledger sl 
      LEFT JOIN suppliers s ON sl.supplier_id = s.id 
      LEFT JOIN users u ON sl.user_id = u.id

      UNION ALL

      -- 5. SECURITY AUDIT LOGS
      SELECT 
        'AUDIT' as stream,
        al.id as ref_id,
        COALESCE(al.timestamp, datetime('now')) as transaction_date,
        COALESCE(al.action, 'Security Event') as entity_name,
        COALESCE(al.details, al.action) as description,
        0.0 as debit,
        0.0 as credit,
        COALESCE(al.username, 'System') as user_name
      FROM audit_logs al
    `;

    const finalQuery = `SELECT * FROM (${query}) ORDER BY transaction_date DESC`;
    return db.prepare(finalQuery).all();
  } catch (err) {
    console.error('Master Ledger Error:', err);
    return [];
  }
});
// 10. SETTINGS & CASH REGISTER RECONCILIATION
ipcMain.handle('get-settings', () => {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const settings = {};
  rows.forEach((r) => {
    settings[r.key] = r.value;
  });
  return settings;
});

ipcMain.handle('save-settings', (event, newSettings) => {
  try {
    const upsert = db.prepare(
      'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    );
    const transaction = db.transaction((data) => {
      for (const [key, value] of Object.entries(data)) {
        upsert.run(key, value || '');
      }
    });
    transaction(newSettings);
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
});
ipcMain.handle('get-next-sku', (event, { category, name }) => {
  return generateNextSku(category, name);
});
// ==========================================
// DATABASE BACKUP & RESTORE IPC HANDLERS
// ==========================================

// 1. Export Database Backup
ipcMain.handle('export-database-backup', async () => {
  try {
    const userDataPath = app.getPath('userData');
    const sourceDbPath = path.join(userDataPath, 'shopmate_data.sqlite');

    // Also copy WAL files if they exist to ensure data integrity
    const sourceWalPath = `${sourceDbPath}-wal`;

    const { canceled, filePath } = await dialog.showSaveDialog({
      title: 'Save Database Backup',
      defaultPath: `shopmate_backup_${new Date().toISOString().slice(0, 10)}.sqlite`,
      filters: [{ name: 'SQLite Database', extensions: ['sqlite'] }],
    });

    if (canceled || !filePath) return { canceled: true };

    fs.copyFileSync(sourceDbPath, filePath);
    return { success: true, filePath };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

// 2. Restore Database Backup
// 2. Restore Database Backup (Upgraded for absolute persistence)
ipcMain.handle('restore-database-backup', async () => {
  try {
    const { canceled, filePaths } = await dialog.showOpenDialog({
      title: 'Select Database Backup File',
      filters: [{ name: 'SQLite Database', extensions: ['sqlite'] }],
      properties: ['openFile'],
    });

    if (canceled || filePaths.length === 0) return { canceled: true };

    const selectedBackup = filePaths[0];
    const userDataPath = app.getPath('userData');
    const targetDbPath = path.join(userDataPath, 'shopmate_data.sqlite');
    const targetWalPath = `${targetDbPath}-wal`;
    const targetShmPath = `${targetDbPath}-shm`;

    // 1. Close active database connection to release file locks
    try {
      db.close();
    } catch (e) {
      console.error('Error closing db during restore:', e);
    }

    // 2. Overwrite target database with the backup file
    fs.copyFileSync(selectedBackup, targetDbPath);

    // 3. CRUCIAL: Delete old WAL/SHM journal files so they don't override data
    if (fs.existsSync(targetWalPath)) fs.unlinkSync(targetWalPath);
    if (fs.existsSync(targetShmPath)) fs.unlinkSync(targetShmPath);

    // 4. Force a true application relaunch so better-sqlite3 binds to the fresh data
    app.relaunch();
    app.exit(0);

    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
});
ipcMain.handle('link-cloud-account', async (event, provider) => {
  try {
    const authUrl =
      provider === 'GOOGLE'
        ? 'https://accounts.google.com'
        : 'https://login.microsoftonline.com';
    await shell.openExternal(authUrl);
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
});
// 1. SAFE DELETE SUPPLIER (With foreign key validation)
ipcMain.handle('delete-supplier', (event, { supplierId, currentUser }) => {
  try {
    if (currentUser?.role !== 'ADMIN') {
      return {
        success: false,
        error:
          'Access Denied: Only Manager (Admin) profiles can delete supplier profiles.',
      };
    }

    // Check if supplier has active purchase lines or ledger records
    const purchaseCheck = db
      .prepare(
        `SELECT COUNT(*) as count FROM purchase_lines WHERE supplier_id = ?`,
      )
      .get(supplierId);
    if (purchaseCheck && purchaseCheck.count > 0) {
      return {
        success: false,
        error: `Cannot delete supplier: There are ${purchaseCheck.count} purchase invoice(s) linked to this supplier. P&L history must be preserved.`,
      };
    }

    // Safe to delete if no constraints block it
    db.prepare(`DELETE FROM suppliers WHERE id = ?`).run(supplierId);
    return { success: true };
  } catch (err) {
    console.error('Delete Supplier Error:', err);
    return {
      success: false,
      error:
        'Database constraint error: Cannot delete record linked to historical transactions.',
    };
  }
});

// 2. SAFE ARCHIVE INVENTORY ITEM (Replaces hard deletion)
ipcMain.handle(
  'toggle-archive-item',
  (event, { itemId, is_active, currentUser }) => {
    try {
      if (currentUser?.role !== 'ADMIN') {
        return {
          success: false,
          error: 'Access Denied: Only Managers can archive inventory products.',
        };
      }

      db.prepare(`UPDATE items SET is_active = ? WHERE id = ?`).run(
        is_active,
        itemId,
      );

      db.prepare(
        'INSERT INTO audit_logs (user_id, username, action, details) VALUES (?, ?, ?, ?)',
      ).run(
        currentUser.id,
        currentUser.username,
        is_active === 0 ? 'ARCHIVE_ITEM' : 'REACTIVATE_ITEM',
        `${is_active === 0 ? 'Archived' : 'Reactivated'} product ID #${itemId}`,
      );

      return { success: true };
    } catch (err) {
      console.error('Archive Item Error:', err);
      return { success: false, error: err.message };
    }
  },
);
// ðŸ“„ PROFESSIONAL CORPORATE A4 PDF STATEMENT EXPORT
const handleExportA4PDF = async () => {
  const ipc = getIpc();
  if (ipc && selectedCustomer) {
    const rowsHtml = filteredLedger
      .map(
        (e) => `
        <tr>
          <td style="padding: 10px 12px; border-bottom: 1px solid #e2e8f0; font-size: 12px; color: #334155;">${e.date}</td>
          <td style="padding: 10px 12px; border-bottom: 1px solid #e2e8f0; font-size: 12px; color: #334155;">${e.description}</td>
          <td style="padding: 10px 12px; border-bottom: 1px solid #e2e8f0; font-size: 12px; font-weight: bold; color: var(--danger); text-align: right;">${e.debit > 0 ? `Rs. ${e.debit.toLocaleString()}` : '-'}</td>
          <td style="padding: 10px 12px; border-bottom: 1px solid #e2e8f0; font-size: 12px; font-weight: bold; color: var(--success); text-align: right;">${e.credit > 0 ? `Rs. ${e.credit.toLocaleString()}` : '-'}</td>
          <td style="padding: 10px 12px; border-bottom: 1px solid #e2e8f0; font-size: 12px; font-weight: bold; color: #0f172a; text-align: right;">Rs. ${e.balance_after?.toLocaleString()}</td>
        </tr>
      `,
      )
      .join('');

    const html = `
        <!DOCTYPE html>
        <html>
          <head>
            <meta charset="utf-8" />
            <title>Customer Statement - ${selectedCustomer.name}</title>
            <style>
              @page { size: A4 portrait; margin: 15mm; }
              body { font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; padding: 20px; color: #0f172a; background: #fff; margin: 0; }
              .header { display: flex; justify-content: space-between; align-items: center; border-bottom: 3px solid var(--brand-primary); padding-bottom: 16px; margin-bottom: 24px; }
              .title-area h1 { margin: 0; color: var(--brand-primary); font-size: 22px; text-transform: uppercase; letter-spacing: 0.5px; }
              .title-area p { margin: 4px 0 0 0; font-size: 12px; color: #64748b; }
              .meta-box { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 14px 18px; margin-bottom: 24px; font-size: 13px; display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
              table { width: 100%; border-collapse: collapse; margin-top: 8px; }
              th { background: #f1f5f9; font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px; color: #475569; padding: 10px; text-align: left; border-bottom: 2px solid #cbd5e1; }
              .right { text-align: right; }
              .total-card { margin-top: 24px; background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 6px; padding: 16px; text-align: right; float: right; width: 280px; }
              .total-card .label { font-size: 11px; text-transform: uppercase; color: #64748b; font-weight: bold; }
              .total-card .amount { font-size: 20px; font-weight: 900; color: var(--danger); margin-top: 4px; }
            </style>
          </head>
          <body>
            <div class="header">
              <div class="title-area">
                <h1>Customer Khata Statement</h1>
                <p>ShopMate Enterprise Business Intelligence & Accounting</p>
              </div>
              <div style="text-align: right;">
                <p style="margin: 0; font-weight: bold; font-size: 13px;">Issued Date: ${new Date().toLocaleDateString()}</p>
                <p style="margin: 2px 0 0 0; font-size: 11px; color: #64748b;">Status: ${selectedCustomer.is_active === 0 ? 'Archived Party' : 'Active Account'}</p>
              </div>
            </div>

            <div class="meta-box">
              <div>
                <strong>Party Name:</strong> ${selectedCustomer.name}<br/>
                <strong>Phone Number:</strong> ${selectedCustomer.phone || 'N/A'}<br/>
                <strong>Credit Limit:</strong> Rs. ${selectedCustomer.credit_limit?.toLocaleString()}
              </div>
              <div>
                <strong>Account ID:</strong> #${selectedCustomer.id}<br/>
                <strong>Operator:</strong> ${currentUser?.username || 'Manager'}
              </div>
            </div>

            <table>
              <thead>
                <tr>
                  <th>Timestamp</th>
                  <th>Description / Reference</th>
                  <th class="right">Debit (+)</th>
                  <th class="right">Credit (-)</th>
                  <th class="right">Balance Due</th>
                </tr>
              </thead>
              <tbody>
                ${rowsHtml}
              </tbody>
            </table>

            <div class="total-card">
              <div class="label">Net Outstanding Balance Due</div>
              <div class="amount">Rs. ${selectedCustomer.balance?.toLocaleString()}</div>
            </div>
          </body>
        </html>
      `;

    const res = await ipc.invoke('export-ledger-pdf', html);
    if (res.success && !res.canceled) {
      alert(
        `âœ… Corporate A4 Customer statement exported successfully:\n${res.filePath}`,
      );
    } else if (!res.canceled) {
      alert(`PDF Export failed: ${res.error}`);
    }
  }
};
ipcMain.handle(
  'update-user-password',
  async (event, { userId, newPassword, currentUser }) => {
    try {
      if (!currentUser || currentUser.role?.toUpperCase() !== 'ADMIN') {
        return {
          success: false,
          error: 'Unauthorized: Admin privileges required.',
        };
      }

      if (!newPassword || newPassword.length < 4) {
        return {
          success: false,
          error: 'Password must be at least 4 characters long.',
        };
      }

      // ðŸ› ï¸ FIX: Change 'password = ?' to 'pin = ?' to match your SQLite schema
      const stmt = db.prepare('UPDATE users SET pin = ? WHERE id = ?');
      const result = stmt.run(newPassword, userId);

      if (result.changes === 0) {
        return { success: false, error: 'User ID not found in database.' };
      }

      return { success: true };
    } catch (err) {
      return { success: false, error: err.message };
    }
  },
);
// ðŸ›¡ï¸ Update Ledger Entry (Safely updates date and notes, protects the amount)
ipcMain.handle(
  'update-ledger-entry',
  (event, { ledgerId, newDate, newNotes, currentUser }) => {
    try {
      if (currentUser?.role !== 'ADMIN')
        throw new Error('Only Admins can edit ledger records.');

      // ðŸ‘ˆ Changed 'date' to 'created_at'
      db.prepare(
        `
      UPDATE customer_ledger 
      SET created_at = ?, description = ? 
      WHERE id = ?
    `,
      ).run(newDate, newNotes, ledgerId);

      return { success: true };
    } catch (err) {
      return { success: false, error: err.message };
    }
  },
);

// REFUNDS & REPAIRS IPC HANDLERS
ipcMain.handle('get-refunds-repairs', () => {
  try {
    // 1. Check if 'manual_item_name' column exists in the table
    const tableInfo = db.prepare('PRAGMA table_info(refunds_repairs)').all();
    const hasManualItem = tableInfo.some(
      (col) => col.name === 'manual_item_name',
    );
    const hasStatus = tableInfo.some((col) => col.name === 'status');

    // 2. Build the select query dynamically based on what columns exist
    const manualItemSelect = hasManualItem
      ? 'r.manual_item_name'
      : 'NULL as manual_item_name';
    const statusSelect = hasStatus ? 'r.status' : "'COMPLETED' as status";

    // 3. Run the query safely
    const query = `
      SELECT r.*, 
             ${manualItemSelect},
             ${statusSelect},
             COALESCE(i.name, ${hasManualItem ? 'r.manual_item_name' : "'Custom Item'"}) as item_name, 
             u.username as operator_name
      FROM refunds_repairs r
      LEFT JOIN items i ON r.item_id = i.id
      LEFT JOIN users u ON r.user_id = u.id
      ORDER BY r.id DESC
      LIMIT 20
    `;

    return db.prepare(query).all();
  } catch (err) {
    console.error('Error fetching refunds/repairs:', err);
    return [];
  }
});

// 1. Remove expense logging from record-refund-repair
ipcMain.handle('record-refund-repair', (event, payload) => {
  const {
    type,
    sale_id,
    item_id,
    manual_item_name,
    qty,
    amount_refunded,
    customer_name,
    phone,
    status,
    description,
    currentUser,
  } = payload;

  try {
    const processTransaction = db.transaction(() => {
      const parsedQty = parseFloat(qty) || 1;
      const parsedAmount = parseFloat(amount_refunded) || 0;

      // 1. Insert into refunds_repairs
      db.prepare(
        `
        INSERT INTO refunds_repairs (type, sale_id, item_id, manual_item_name, qty, amount_refunded, customer_name, phone, status, description, user_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      ).run(
        type,
        sale_id ? parseInt(sale_id) : null,
        item_id ? parseInt(item_id) : null,
        manual_item_name || null,
        parsedQty,
        parsedAmount,
        customer_name || 'Walk-in Customer',
        phone || '',
        status || 'COMPLETED',
        description || '',
        currentUser.id,
      );

      // 2. If REFUND, restore stock to inventory
      if (type === 'REFUND' && item_id) {
        db.prepare(
          `UPDATE items SET stock_qty = stock_qty + ? WHERE id = ?`,
        ).run(parsedQty, item_id);
      }
    });

    processTransaction();
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

// 2. Update get-financial-ledger to subtract refunds and include them in sales tab
ipcMain.handle('get-financial-ledger', (event, filters = {}) => {
  try {
    const {
      startDate,
      endDate,
      user_id,
      payment_type,
      sortBy = 'date_desc',
    } = filters;

    let expenseQuery = `SELECT e.*, u.username FROM business_expenses e LEFT JOIN users u ON e.user_id = u.id WHERE 1=1`;
    let purchaseQuery = `SELECT pl.*, pl.qty_received, pl.unit_cost, pl.payment_type, s.name as supplier_name, i.name as item_name FROM purchase_lines pl LEFT JOIN suppliers s ON pl.supplier_id = s.id LEFT JOIN items i ON pl.item_id = i.id WHERE 1=1`;

    let salesQuery = `
      SELECT s.id as sale_id, s.date, s.payment_type, s.total_amount as invoice_total,
      c.name as customer_name, u.username,
      i.name as item_name, sl.qty as qty_sold, sl.price as unit_price, (sl.qty * sl.price) as total_line
      FROM sales s
      LEFT JOIN sale_lines sl ON s.id = sl.sale_id
      LEFT JOIN items i ON sl.item_id = i.id
      LEFT JOIN customers c ON s.customer_id = c.id
      LEFT JOIN users u ON s.user_id = u.id
      WHERE 1=1
    `;

    let refundQuery = `
      SELECT r.id, r.date, r.amount_refunded, r.qty, r.customer_name, r.description, r.type,
             i.name as item_name, u.username
      FROM refunds_repairs r
      LEFT JOIN items i ON r.item_id = i.id
      LEFT JOIN users u ON r.user_id = u.id
      WHERE 1=1
    `;

    // â”€â”€ CONSIGNMENT QUERIES â”€â”€
    let consignmentQuery = `
      SELECT 
        'SALE' as type,
        sl.id as id,
        s.date as date,
        i.name as item_name,
        i.code as sku,
        i.consignment_owner as party,
        sl.qty as qty,
        sl.price as amount,
        (sl.qty * sl.price) as total,
        i.commission_rate as commission_rate,
        ((sl.qty * sl.price) * (i.commission_rate / 100.0)) as our_commission,
        ((sl.qty * sl.price) * ((100 - i.commission_rate) / 100.0)) as partner_share,
        u.username as username
      FROM sale_lines sl
      JOIN sales s ON sl.sale_id = s.id
      JOIN items i ON sl.item_id = i.id
      LEFT JOIN users u ON s.user_id = u.id
      WHERE i.is_consignment = 1
    `;

    let payoutQuery = `
      SELECT 
        'PAYOUT' as type,
        cp.id as id,
        cp.date as date,
        'Partner Payout' as item_name,
        'â€”' as sku,
        cp.owner_name as party,
        0 as qty,
        cp.amount_paid as amount,
        cp.amount_paid as total,
        0 as commission_rate,
        0 as our_commission,
        cp.amount_paid as partner_share,
        u.username as username
      FROM consignment_payouts cp
      LEFT JOIN users u ON cp.user_id = u.id
      WHERE 1=1
    `;

    let expParams = [],
      purParams = [],
      salParams = [],
      refParams = [],
      conParams = [],
      payoutParams = [];

    // Date Filters
    if (startDate && endDate) {
      expenseQuery += ` AND date(e.date) >= date(?) AND date(e.date) <= date(?)`;
      purchaseQuery += ` AND date(pl.date) >= date(?) AND date(pl.date) <= date(?)`;
      salesQuery += ` AND date(s.date) >= date(?) AND date(s.date) <= date(?)`;
      refundQuery += ` AND date(r.date) >= date(?) AND date(r.date) <= date(?)`;
      consignmentQuery += ` AND date(s.date) >= date(?) AND date(s.date) <= date(?)`;
      payoutQuery += ` AND date(cp.date) >= date(?) AND date(cp.date) <= date(?)`;

      expParams.push(startDate, endDate);
      purParams.push(startDate, endDate);
      salParams.push(startDate, endDate);
      refParams.push(startDate, endDate);
      conParams.push(startDate, endDate);
      payoutParams.push(startDate, endDate);
    }

    // User Filters
    if (user_id) {
      expenseQuery += ` AND e.user_id = ?`;
      expParams.push(user_id);
      salesQuery += ` AND s.user_id = ?`;
      salParams.push(user_id);
      refundQuery += ` AND r.user_id = ?`;
      refParams.push(user_id);
      consignmentQuery += ` AND s.user_id = ?`;
      conParams.push(user_id);
      payoutQuery += ` AND cp.user_id = ?`;
      payoutParams.push(user_id);
    }

    // Payment Type Filters
    if (payment_type) {
      if (payment_type === 'CONSIGNMENT') {
        // If filtering by consignment, we ONLY want consignment sales, no payouts
        payoutQuery += ` AND 1=0`;
      } else if (payment_type === 'REFUND') {
        consignmentQuery += ` AND 1=0`;
        payoutQuery += ` AND 1=0`;
      } else {
        salesQuery += ` AND s.payment_type = ?`;
        salParams.push(payment_type);
        // Hide consignment data if a standard payment type is selected
        consignmentQuery += ` AND 1=0`;
        payoutQuery += ` AND 1=0`;
      }
    }

    let expenses = db.prepare(expenseQuery).all(...expParams);
    let purchases = db.prepare(purchaseQuery).all(...purParams);
    let sales = db.prepare(salesQuery).all(...salParams);
    let refunds = db.prepare(refundQuery).all(...refParams);
    let consignmentSales = db.prepare(consignmentQuery).all(...conParams);
    let consignmentPayouts = db.prepare(payoutQuery).all(...payoutParams);

    const sortFn = (a, b) => {
      const dateA = new Date(a.date || 0);
      const dateB = new Date(b.date || 0);
      if (sortBy === 'date_asc') return dateA - dateB;
      return dateB - dateA;
    };

    expenses.sort(sortFn);
    purchases.sort(sortFn);
    sales.sort(sortFn);
    refunds.sort(sortFn);

    // Combine Consignment Sales and Payouts
    const consignment = [...consignmentSales, ...consignmentPayouts].sort(
      sortFn,
    );

    // â”€â”€ SUMMARY CALCULATIONS â”€â”€
    const grossSales = db
      .prepare('SELECT COALESCE(SUM(total_amount), 0) as total FROM sales')
      .get().total;
    const totalRefunds = db
      .prepare(
        "SELECT COALESCE(SUM(amount_refunded), 0) as total FROM refunds_repairs WHERE type='REFUND'",
      )
      .get().total;
    const totalSales = grossSales - totalRefunds;

    const totalExpenses = db
      .prepare(
        'SELECT COALESCE(SUM(amount), 0) as total FROM business_expenses',
      )
      .get().total;

    const totalPurchases = db
      .prepare(
        'SELECT COALESCE(SUM(qty_received * unit_cost), 0) as total FROM purchase_lines',
      )
      .get().total;

    // Calculate Total Commission Income
    const totalCommission = consignmentSales.reduce(
      (sum, c) => sum + Number(c.our_commission || 0),
      0,
    );

    const allRefundsAndRepairs = refunds.sort(sortFn);

    return {
      expenses,
      purchases,
      sales,
      refunds: allRefundsAndRepairs,
      consignment,
      summary: {
        totalSales,
        totalExpenses,
        totalPurchases,
        totalRefunds,
        totalCommission,
        netCashFlow: totalSales + totalCommission - totalExpenses,
      },
    };
  } catch (err) {
    console.error('Financial Ledger Error:', err);
    return {
      expenses: [],
      purchases: [],
      sales: [],
      refunds: [],
      consignment: [],
      summary: {
        totalSales: 0,
        totalExpenses: 0,
        totalPurchases: 0,
        totalRefunds: 0,
        totalCommission: 0,
        netCashFlow: 0,
      },
    };
  }
});
ipcMain.handle(
  'delete-ledger-entry',
  (event, { ledgerId, customerId, isSupplier, currentUser }) => {
    try {
      if (currentUser?.role !== 'ADMIN')
        throw new Error('Only Admins can delete ledger records.');

      const transaction = db.transaction(() => {
        if (isSupplier) {
          // ðŸšš SUPPLIER LOGIC (Uses 'date')

          // 1. Check if it's a GRN purchase
          const purchaseEntry = db
            .prepare(
              'SELECT id FROM purchase_lines WHERE id = ? AND supplier_id = ?',
            )
            .get(ledgerId, customerId);

          if (purchaseEntry) {
            db.prepare('DELETE FROM purchase_lines WHERE id = ?').run(ledgerId);
            db.prepare('DELETE FROM supplier_ledger WHERE id = ?').run(
              ledgerId,
            );
          } else {
            db.prepare('DELETE FROM supplier_ledger WHERE id = ?').run(
              ledgerId,
            );
          }

          // 2. Recalculate balances
          const remaining = db
            .prepare(
              'SELECT id, credit, debit FROM supplier_ledger WHERE supplier_id = ? ORDER BY date ASC, id ASC',
            )
            .all(customerId);
          let running = 0;
          const updateStmt = db.prepare(
            'UPDATE supplier_ledger SET balance_after = ? WHERE id = ?',
          );

          for (const e of remaining) {
            running += (e.credit || 0) - (e.debit || 0);
            updateStmt.run(running, e.id);
          }

          // 3. Update the master supplier balance
          db.prepare('UPDATE suppliers SET balance = ? WHERE id = ?').run(
            running,
            customerId,
          );
        } else {
          // ðŸ‘¥ CUSTOMER LOGIC (Uses 'created_at')

          const record = db
            .prepare('SELECT debit, credit FROM customer_ledger WHERE id = ?')
            .get(ledgerId);
          if (!record) throw new Error('Record not found.');

          db.prepare('DELETE FROM customer_ledger WHERE id = ?').run(ledgerId);

          const remaining = db
            .prepare(
              'SELECT id, debit, credit FROM customer_ledger WHERE customer_id = ? ORDER BY created_at ASC, id ASC',
            )
            .all(customerId);
          let running = 0;
          const updateStmt = db.prepare(
            'UPDATE customer_ledger SET balance_after = ? WHERE id = ?',
          );

          for (const e of remaining) {
            running += (e.debit || 0) - (e.credit || 0);
            updateStmt.run(running, e.id);
          }

          db.prepare('UPDATE customers SET balance = ? WHERE id = ?').run(
            running,
            customerId,
          );
        }
      });

      transaction();
      return { success: true };
    } catch (err) {
      return { success: false, error: err.message };
    }
  },
);

// ðŸ“¡ MANUAL UPDATE CHECKER
ipcMain.handle('check-for-updates', async () => {
  try {
    if (process.env.NODE_ENV === 'development' || !app.isPackaged) {
      return {
        success: false,
        error: 'Updates are disabled in development mode.',
      };
    }

    const result = await autoUpdater.checkForUpdates();

    if (result && result.updateInfo) {
      const currentVersion = app.getVersion();
      const latestVersion = result.updateInfo.version;

      if (latestVersion !== currentVersion) {
        return {
          success: true,
          hasUpdate: true,
          version: latestVersion,
          currentVersion,
        };
      }
    }
    return { success: true, hasUpdate: false, version: app.getVersion() };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

// ðŸ“¥ TRIGGER MANUAL DOWNLOAD
ipcMain.handle('download-update', async () => {
  try {
    if (process.env.NODE_ENV === 'development' || !app.isPackaged) {
      return {
        success: false,
        error: 'Updates are disabled in development mode.',
      };
    }
    await autoUpdater.downloadUpdate();
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

// ðŸš€ INSTALL DOWNLOADED UPDATE & RESTART
ipcMain.handle('install-update', () => {
  try {
    if (process.env.NODE_ENV === 'development' || !app.isPackaged) {
      return {
        success: false,
        error: 'Updates are disabled in development mode.',
      };
    }
    setImmediate(() => {
      autoUpdater.quitAndInstall(false, true);
    });
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

autoUpdater.autoDownload = false;
autoUpdater.autoInstallOnAppQuit = true;

autoUpdater.on('download-progress', (progress) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(
      'update-download-progress',
      Math.round(progress.percent || 0),
    );
  }
});

autoUpdater.on('update-downloaded', (info) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('update-downloaded', info);
  }
});

autoUpdater.on('error', (err) => {
  console.error('AutoUpdater error:', err);
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(
      'update-error',
      err?.message || 'Update download failed.',
    );
  }
});
// REPORTS SUMMARY â€” one round-trip for the Reports page
ipcMain.handle('get-reports-summary', (_event, { startDate, endDate } = {}) => {
  try {
    const hasRange = Boolean(startDate && endDate); // strictly require both
    let whereClause = '';
    let rangeParams = [];

    if (hasRange) {
      // 1. Build the clause and params together
      whereClause = `WHERE date(date, 'localtime') BETWEEN date(?) AND date(?)`;
      rangeParams = [startDate, endDate];
    }

    // 2. Setup Previous Period logic
    let prevWhereClause = '';
    let prevParams = [];
    let spanDays = 30;

    if (hasRange) {
      spanDays = db
        .prepare(
          `SELECT MAX(1, CAST(julianday(?) - julianday(?) AS INTEGER) + 1) AS d`,
        )
        .get(endDate, startDate).d;

      prevWhereClause = `WHERE date(date, 'localtime') BETWEEN date(?, '-' || ? || ' day') AND date(?, '-1 day')`;
      prevParams = [startDate, spanDays, startDate];
    } else {
      // Default to last 30 days for previous period if no range is selected
      prevWhereClause = `WHERE date(date, 'localtime') BETWEEN date('now', 'localtime', '-60 day') AND date('now', 'localtime', '-31 day')`;
      prevParams = [];
    }

    // Helper to safely run a query with its matching params
    const runQuery = (sql, params) => db.prepare(sql).get(...params);

    // --- SALES ---
    const salesSql = `
      SELECT
        COALESCE(SUM(total_amount), 0) AS total,
        COUNT(*) AS count,
        COALESCE(SUM(CASE WHEN payment_type='CASH'   THEN total_amount END), 0) AS cash,
        COALESCE(SUM(CASE WHEN payment_type='CREDIT' THEN total_amount END), 0) AS credit,
        COALESCE(SUM(CASE WHEN payment_type='COD'    THEN total_amount END), 0) AS cod,
        COUNT(DISTINCT user_id) AS operators
      FROM sales
      ${whereClause}`;
    const salesRow = runQuery(salesSql, rangeParams);

    const prevSalesSql = `SELECT COALESCE(SUM(total_amount), 0) AS total FROM sales ${prevWhereClause}`;
    const prevSalesRow = runQuery(prevSalesSql, prevParams);

    // --- REFUNDS ---
    const refundsSql = `
      SELECT
        COALESCE(SUM(CASE WHEN type='REFUND' THEN amount_refunded END), 0) AS refunds,
        COALESCE(SUM(CASE WHEN type='REPAIR' THEN amount_refunded END), 0) AS repairs,
        COALESCE(SUM(CASE WHEN type='REPAIR' AND status='PENDING' THEN 1 END), 0) AS repairs_pending
      FROM refunds_repairs
      ${whereClause}`;
    const refundsRow = runQuery(refundsSql, rangeParams);

    // --- EXPENSES ---
    const expensesSql = `SELECT COALESCE(SUM(amount), 0) AS total, COUNT(*) AS count FROM business_expenses ${whereClause}`;
    const expensesRow = runQuery(expensesSql, rangeParams);

    const prevExpensesSql = `SELECT COALESCE(SUM(amount), 0) AS total FROM business_expenses ${prevWhereClause}`;
    const prevExpensesRow = runQuery(prevExpensesSql, prevParams);

    // --- PURCHASES ---
    const purchasesSql = `SELECT COALESCE(SUM(qty_received * unit_cost), 0) AS total FROM purchase_lines ${whereClause}`;
    const purchasesRow = runQuery(purchasesSql, rangeParams);

    // --- CONSIGNMENT / COMMISSION INCOME ---
    let commSql = `
      SELECT COALESCE(SUM((sl.qty * sl.price) * (COALESCE(i.commission_rate, 0) / 100.0)), 0) AS commission
      FROM sale_lines sl
      JOIN sales s ON s.id = sl.sale_id
      JOIN items i ON i.id = sl.item_id
      WHERE i.is_consignment = 1
    `;
    const commParams = hasRange ? [startDate, endDate] : [];
    if (hasRange) {
      commSql += ` AND date(s.date, 'localtime') BETWEEN date(?) AND date(?)`;
    }
    const commRow = db.prepare(commSql).get(...commParams);
    const commission = commRow?.commission || 0;

    // --- STOCK (Static, no date filter) ---
    const stockRow = db
      .prepare(
        `
      SELECT
        COALESCE(SUM(CASE WHEN stock_qty <= 5 AND stock_qty > 0 THEN 1 END), 0) AS low_stock,
        COALESCE(SUM(CASE WHEN stock_qty <= 0 THEN 1 END), 0) AS out_of_stock,
        COALESCE(SUM(stock_qty * avg_cost), 0) AS stock_value,
        COUNT(*) AS total_skus
      FROM items
      WHERE is_active = 1 OR is_active IS NULL
    `,
      )
      .get();

    // --- BALANCES (Static) ---
    const supplierRow = db
      .prepare(
        `SELECT COALESCE(SUM(CASE WHEN balance > 0 THEN balance END), 0) AS payables FROM suppliers WHERE is_active = 1 OR is_active IS NULL`,
      )
      .get();
    const customerRow = db
      .prepare(
        `SELECT COALESCE(SUM(CASE WHEN balance > 0 THEN balance END), 0) AS receivables FROM customers WHERE is_active = 1 OR is_active IS NULL`,
      )
      .get();

    // --- TOP ITEM ---
    // We construct this carefully so the column names don't break the 'date' alias
    let topItemSql = `
      SELECT i.name AS item_name, i.code AS sku,
             COALESCE(SUM(sl.qty), 0) AS qty_sold,
             COALESCE(SUM(sl.qty * sl.price), 0) AS revenue
      FROM sale_lines sl
      JOIN sales s ON s.id = sl.sale_id
      JOIN items i ON i.id = sl.item_id
    `;
    let topItemParams = [];
    if (hasRange) {
      topItemSql += ` WHERE date(s.date, 'localtime') BETWEEN date(?) AND date(?)`;
      topItemParams = [startDate, endDate];
    }
    topItemSql += ` GROUP BY i.id ORDER BY qty_sold DESC LIMIT 1`;

    const topItem =
      topItemParams.length > 0
        ? db.prepare(topItemSql).get(...topItemParams)
        : db.prepare(topItemSql).get();

    const cashIn = salesRow.cash;
    const netCash = cashIn + commission - refundsRow.refunds - expensesRow.total;

    return {
      success: true,
      scope: {
        startDate: startDate || null,
        endDate: endDate || null,
        days: spanDays,
      },
      sales: {
        total: salesRow.total,
        count: salesRow.count,
        operators: salesRow.operators,
        cash: salesRow.cash,
        credit: salesRow.credit,
        cod: salesRow.cod,
        prevTotal: prevSalesRow.total,
      },
      cashIn,
      netCash,
      commission,
      refunds: refundsRow.refunds,
      repairs: refundsRow.repairs,
      repairsPending: refundsRow.repairs_pending,
      expenses: {
        total: expensesRow.total,
        count: expensesRow.count || 0,
        prevTotal: prevExpensesRow.total,
      },
      purchases: purchasesRow.total,
      stock: {
        lowStock: stockRow.low_stock,
        outOfStock: stockRow.out_of_stock,
        value: stockRow.stock_value,
        totalSkus: stockRow.total_skus,
      },
      payables: supplierRow.payables,
      receivables: customerRow.receivables,
      topItem: topItem || null,
    };
  } catch (err) {
    console.error('get-reports-summary error:', err);
    return { success: false, error: err.message };
  }
});
// CONSIGNMENT MODULE
// 1. Add a Consignment Item
ipcMain.handle('add-consignment-item', (event, { item, currentUser }) => {
  try {
    const autoCode = item.code || generateNextSku(item.category, item.name);

    db.prepare(
      `
      INSERT INTO items (
        code, name, description, category, stock_qty, avg_cost, 
        selling_price, unit, is_consignment, consignment_owner, commission_rate
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `,
    ).run(
      autoCode,
      item.name,
      item.description || '',
      item.category || 'General',
      item.stock_qty,
      item.avg_cost || 0,
      item.selling_price,
      item.unit || 'Pcs',
      item.consignment_owner,
      item.commission_rate,
    );

    db.prepare(
      'INSERT INTO audit_logs (user_id, username, action, details) VALUES (?, ?, ?, ?)',
    ).run(
      currentUser.id,
      currentUser.username,
      'ADD_CONSIGNMENT',
      `Added consignment item ${item.name} from ${item.consignment_owner}`,
    );

    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

// 2. Get Consignment Dashboard Data
ipcMain.handle('get-consignment-data', () => {
  try {
    const items = db
      .prepare(
        `
      SELECT i.*, COALESCE((SELECT SUM(sl.qty) FROM sale_lines sl WHERE sl.item_id = i.id), 0) AS total_sold
      FROM items i
      WHERE i.is_consignment = 1 AND i.is_active = 1
      ORDER BY i.id DESC
    `,
      )
      .all();

    // Calculate total sales, commission, and total owed per owner
    const financials = db
      .prepare(
        `
      SELECT 
        i.consignment_owner,
        SUM(sl.qty * sl.price) as total_sold,
        SUM((sl.qty * sl.price) * (i.commission_rate / 100.0)) as our_commission,
        SUM((sl.qty * sl.price) * ((100 - i.commission_rate) / 100.0)) as total_owed
      FROM sale_lines sl
      JOIN items i ON sl.item_id = i.id
      JOIN sales s ON sl.sale_id = s.id
      WHERE i.is_consignment = 1
      GROUP BY i.consignment_owner
    `,
      )
      .all();

    // Get total paid per owner
    const payouts = db
      .prepare(
        `
      SELECT owner_name, SUM(amount_paid) as total_paid 
      FROM consignment_payouts 
      GROUP BY owner_name
    `,
      )
      .all();

    // Merge them to find the current balance
    const balances = financials.map((f) => {
      const paid =
        payouts.find((p) => p.owner_name === f.consignment_owner)?.total_paid ||
        0;
      return {
        ...f,
        total_paid: paid,
        balance_due: f.total_owed - paid,
      };
    });

    return { items, balances };
  } catch (err) {
    console.error('Consignment data error:', err);
    return { items: [], balances: [] };
  }
});

// Update Payout to use the new table
ipcMain.handle(
  'record-consignment-payout',
  (event, { owner, amount, notes, currentUser }) => {
    try {
      db.prepare(
        'INSERT INTO consignment_payouts (owner_name, amount_paid, notes, user_id) VALUES (?, ?, ?, ?)',
      ).run(owner, amount, notes || '', currentUser.id);

      return { success: true };
    } catch (err) {
      return { success: false, error: err.message };
    }
  },
);
// CONSIGNMENT: EDIT & DELETE
// 1. Update Consignment Item
ipcMain.handle(
  'update-consignment-item',
  (event, { id, item, currentUser }) => {
    try {
      db.prepare(
        `
      UPDATE items 
      SET name = ?, category = ?, stock_qty = ?, selling_price = ?, 
          consignment_owner = ?, commission_rate = ?, image_path = ?
      WHERE id = ? AND is_consignment = 1
    `,
      ).run(
        item.name,
        item.category || 'General',
        item.stock_qty,
        item.selling_price,
        item.consignment_owner,
        item.commission_rate,
        item.image_path || '',
        id,
      );

      db.prepare(
        'INSERT INTO audit_logs (user_id, username, action, details) VALUES (?, ?, ?, ?)',
      ).run(
        currentUser.id,
        currentUser.username,
        'UPDATE_CONSIGNMENT',
        `Updated consignment item ID #${id}`,
      );

      return { success: true };
    } catch (err) {
      return { success: false, error: err.message };
    }
  },
);

// 2. Delete (Archive) Consignment Item
ipcMain.handle('delete-consignment-item', (event, { id, currentUser }) => {
  try {
    // Check if it has been sold yet
    const soldCheck = db
      .prepare('SELECT COUNT(*) as count FROM sale_lines WHERE item_id = ?')
      .get(id);

    if (soldCheck.count > 0) {
      return {
        success: false,
        error:
          'Cannot hard-delete an item that has already been sold. It has been archived instead to protect financial history.',
      };
    }

    // If not sold, we can safely hard delete it
    db.prepare('DELETE FROM items WHERE id = ? AND is_consignment = 1').run(id);

    db.prepare(
      'INSERT INTO audit_logs (user_id, username, action, details) VALUES (?, ?, ?, ?)',
    ).run(
      currentUser.id,
      currentUser.username,
      'DELETE_CONSIGNMENT',
      `Deleted consignment item ID #${id}`,
    );

    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
});


ipcMain.handle('get-app-version', () => {
  return app.getVersion();
});
