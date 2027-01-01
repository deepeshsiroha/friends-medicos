const { app, BrowserWindow, ipcMain, shell, Menu, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');

// Allow tests to isolate database and exported documents in temp directories
if (process.env.FRIENDSMEDICOS_TEST_USER_DATA) {
  app.setPath('userData', process.env.FRIENDSMEDICOS_TEST_USER_DATA);
}
if (process.env.FRIENDSMEDICOS_TEST_DOCS) {
  app.setPath('documents', process.env.FRIENDSMEDICOS_TEST_DOCS);
}

function getISTDateTimeString() {
  const utcDate = new Date();
  const istDate = new Date(utcDate.getTime() + (5.5 * 60 * 60 * 1000));
  const isoStr = istDate.toISOString();
  return isoStr.substring(0, 10) + ' ' + isoStr.substring(11, 19);
}

const MAX_VERSION_BACKUPS = 3;
const MAX_DAILY_BACKUPS = 7;

function pruneBackups(backupsDir, prefix, maxKeep) {
  const files = fs
    .readdirSync(backupsDir)
    .filter((file) => file.startsWith(prefix) && file.endsWith('.db'))
    .map((file) => {
      const fullPath = path.join(backupsDir, file);
      return { fullPath, mtimeMs: fs.statSync(fullPath).mtimeMs };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs);

  for (const stale of files.slice(maxKeep)) {
    fs.unlinkSync(stale.fullPath);
    for (const sidecar of ['-wal', '-shm']) {
      const staleSidecar = stale.fullPath + sidecar;
      if (fs.existsSync(staleSidecar)) {
        fs.unlinkSync(staleSidecar);
      }
    }
  }
}

function backupDatabaseBeforeMigration(userDataDir, targetDbPath) {
  try {
    if (!fs.existsSync(targetDbPath) || fs.statSync(targetDbPath).size === 0) {
      return;
    }

    const backupsDir = path.join(userDataDir, 'backups');
    if (!fs.existsSync(backupsDir)) {
      fs.mkdirSync(backupsDir, { recursive: true });
    }

    const safeVersion = String(app.getVersion() || '0.0.0').replace(/[^a-zA-Z0-9._-]/g, '_');
    const versionPrefix = `friendsmedicos_data_v${safeVersion}_`;
    const existingFiles = fs.readdirSync(backupsDir);
    const hasVersionBackup = existingFiles.some(
      (file) => file.startsWith(versionPrefix) && file.endsWith('.db')
    );

    if (!hasVersionBackup) {
      const dateStr = getISTDateTimeString().substring(0, 10);
      const backupBase = path.join(backupsDir, `${versionPrefix}${dateStr}.db`);
      fs.copyFileSync(targetDbPath, backupBase);
      for (const sidecar of ['-wal', '-shm']) {
        const srcSidecar = targetDbPath + sidecar;
        if (fs.existsSync(srcSidecar)) {
          fs.copyFileSync(srcSidecar, backupBase + sidecar);
        }
      }
      console.log('Created pre-migration database backup:', backupBase);
    }

    pruneBackups(backupsDir, 'friendsmedicos_data_v', MAX_VERSION_BACKUPS);
  } catch (err) {
    console.error('Pre-migration database backup failed:', err);
  }
}

function createDailyBackup(userDataDir, database) {
  try {
    const backupsDir = path.join(userDataDir, 'backups');
    if (!fs.existsSync(backupsDir)) {
      fs.mkdirSync(backupsDir, { recursive: true });
    }
    const dateStr = getISTDateTimeString().substring(0, 10);
    const dailyPath = path.join(backupsDir, `friendsmedicos_data_daily_${dateStr}.db`);
    if (fs.existsSync(dailyPath)) {
      return;
    }
    database.backup(dailyPath)
      .then(() => {
        console.log('Created daily database backup:', dailyPath);
        pruneBackups(backupsDir, 'friendsmedicos_data_daily_', MAX_DAILY_BACKUPS);
      })
      .catch((err) => {
        console.error('Daily database backup failed:', err);
      });
  } catch (err) {
    console.error('Daily database backup failed:', err);
  }
}

// Initialize the SQLite database connection in the user data directory
const userDataDir = app.getPath('userData');
const dbPath = path.join(userDataDir, 'friendsmedicos_data.db');
backupDatabaseBeforeMigration(userDataDir, dbPath);
const db = new Database(dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
createDailyBackup(userDataDir, db);

let mainWindow;

// --- 1. DATABASE SCHEMA SETUP ---
db.exec(`
  CREATE TABLE IF NOT EXISTS customers (
    mobile TEXT PRIMARY KEY,
    name TEXT,
    total_visits INTEGER DEFAULT 1,
    total_spent REAL DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    last_visit DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS inventory (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    item_name TEXT NOT NULL,
    category TEXT DEFAULT 'Tablet',
    batch_no TEXT,
    pharmacy_name TEXT,
    received_date TEXT,
    received_qty INTEGER,
    expiry_date TEXT,
    issued_qty INTEGER DEFAULT 0,
    remaining_qty INTEGER,
    unit_price REAL NOT NULL,
    selling_price REAL DEFAULT 0.0,
    mrp REAL,
    supplier_id INTEGER,
    gst_rate REAL DEFAULT 12.0,
    remarks TEXT
  );

  CREATE TABLE IF NOT EXISTS suppliers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    contact TEXT,
    gstin TEXT,
    balance REAL DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS expenses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    expense_date TEXT NOT NULL,
    category TEXT NOT NULL,
    amount REAL NOT NULL,
    description TEXT,
    payment_method TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS supplier_bills (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    supplier_id INTEGER NOT NULL,
    bill_date TEXT NOT NULL,
    bill_amount REAL NOT NULL,
    amount_paid REAL DEFAULT 0,
    status TEXT DEFAULT 'Pending',
    remarks TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(supplier_id) REFERENCES suppliers(id)
  );

  CREATE TABLE IF NOT EXISTS supplier_transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    supplier_id INTEGER NOT NULL,
    transaction_date TEXT NOT NULL,
    type TEXT NOT NULL,
    amount REAL NOT NULL,
    remarks TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(supplier_id) REFERENCES suppliers(id)
  );

  CREATE TABLE IF NOT EXISTS inventory_issues (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    inventory_id INTEGER,
    bill_id INTEGER,
    consultation_id INTEGER,
    item_name TEXT,
    issued_to_mobile TEXT,
    issued_to_name TEXT,
    issued_qty INTEGER,
    returned_qty INTEGER DEFAULT 0,
    return_date TEXT,
    issue_date DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT
  );

  CREATE TABLE IF NOT EXISTS bills (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    consultation_id INTEGER,
    patient_mobile TEXT NOT NULL,
    patient_name TEXT NOT NULL,
    subtotal REAL NOT NULL,
    discount REAL DEFAULT 0,
    total REAL NOT NULL,
    cgst_total REAL DEFAULT 0,
    sgst_total REAL DEFAULT 0,
    payment_method TEXT,
    payment_status TEXT,
    remarks TEXT,
    bill_date TEXT
  );

  CREATE TABLE IF NOT EXISTS bill_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    bill_id INTEGER NOT NULL,
    item_name TEXT NOT NULL,
    qty INTEGER NOT NULL,
    unit_price REAL NOT NULL,
    buying_price REAL,
    total REAL NOT NULL,
    cgst_amount REAL DEFAULT 0,
    sgst_amount REAL DEFAULT 0,
    inventory_id INTEGER,
    FOREIGN KEY(bill_id) REFERENCES bills(id) ON DELETE CASCADE
  );

  -- Performance Indexes
  CREATE INDEX IF NOT EXISTS idx_inventory_item_name ON inventory(item_name);
  CREATE INDEX IF NOT EXISTS idx_bills_patient_mobile ON bills(patient_mobile);
  CREATE INDEX IF NOT EXISTS idx_bills_patient_name ON bills(patient_name);
  CREATE INDEX IF NOT EXISTS idx_bills_bill_date ON bills(bill_date);
  CREATE INDEX IF NOT EXISTS idx_bills_payment_status ON bills(payment_status);
  CREATE INDEX IF NOT EXISTS idx_bill_items_bill_id ON bill_items(bill_id);
  CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(expense_date);
  CREATE INDEX IF NOT EXISTS idx_supplier_bills_supplier_id ON supplier_bills(supplier_id);
  CREATE INDEX IF NOT EXISTS idx_inventory_issues_issue_date ON inventory_issues(issue_date);
`);

try {
  db.exec('ALTER TABLE inventory ADD COLUMN batch_no TEXT;');
} catch (e) {
  // column already exists, safe to ignore
}

try {
  db.exec('ALTER TABLE inventory ADD COLUMN pharmacy_name TEXT;');
} catch (e) {
  // column already exists, safe to ignore
}

try {
  db.exec('ALTER TABLE inventory_issues ADD COLUMN consultation_id INTEGER;');
} catch (e) {
  // column already exists, safe to ignore
}

try {
  db.exec('ALTER TABLE inventory_issues ADD COLUMN returned_qty INTEGER DEFAULT 0;');
} catch (e) {
  // column already exists, safe to ignore
}

try {
  db.exec('ALTER TABLE inventory_issues ADD COLUMN return_date TEXT;');
} catch (e) {
  // column already exists, safe to ignore
}

try {
  db.exec('ALTER TABLE inventory ADD COLUMN unit_price REAL DEFAULT 0.0;');
} catch (e) {
  // column already exists, safe to ignore
}

try {
  db.exec('ALTER TABLE inventory ADD COLUMN category TEXT DEFAULT "Tablet";');
} catch (e) {
  // column already exists, safe to ignore
}

try {
  db.exec('ALTER TABLE bill_items ADD COLUMN inventory_id INTEGER;');
} catch (e) {
  // column already exists, safe to ignore
}

// Additional startup schema migrations (moved out of createWindow)
const startupMigrations = [
  'ALTER TABLE inventory ADD COLUMN gst_rate REAL DEFAULT 12.0;',
  'ALTER TABLE inventory ADD COLUMN supplier_id INTEGER;',
  'ALTER TABLE inventory ADD COLUMN mrp REAL;',
  'ALTER TABLE inventory ADD COLUMN selling_price REAL DEFAULT 0.0;',
  'ALTER TABLE bills ADD COLUMN cgst_total REAL DEFAULT 0;',
  'ALTER TABLE bills ADD COLUMN sgst_total REAL DEFAULT 0;',
  'ALTER TABLE bill_items ADD COLUMN cgst_amount REAL DEFAULT 0;',
  'ALTER TABLE bill_items ADD COLUMN sgst_amount REAL DEFAULT 0;',
  'ALTER TABLE bill_items ADD COLUMN buying_price REAL;',
  'ALTER TABLE inventory_issues ADD COLUMN bill_id INTEGER;',
];
for (const sql of startupMigrations) {
  try {
    db.exec(sql);
  } catch (e) {
    // column already exists, safe to ignore
  }
}

db.exec('CREATE INDEX IF NOT EXISTS idx_inventory_issues_bill_id ON inventory_issues(bill_id);');

// One-time backfill of buying_price snapshot for existing stock-linked bill items (skip full update if already complete)
try {
  const needsBuyingPriceBackfill = db.prepare(`
    SELECT 1 FROM bill_items
    WHERE buying_price IS NULL AND inventory_id IS NOT NULL
    LIMIT 1
  `).get();
  if (needsBuyingPriceBackfill) {
    db.exec(`
      UPDATE bill_items
      SET buying_price = (SELECT unit_price FROM inventory WHERE inventory.id = bill_items.inventory_id)
      WHERE buying_price IS NULL
        AND inventory_id IS NOT NULL
        AND EXISTS (SELECT 1 FROM inventory WHERE inventory.id = bill_items.inventory_id);
    `);
  }
} catch (e) {
  console.error('Failed to backfill bill_items.buying_price:', e);
}

// Seed default settings if empty
try {
  const configCount = db.prepare('SELECT COUNT(*) as count FROM settings').get().count;
  if (configCount === 0) {
    const insert = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)');
    insert.run('pharmacy_name', 'Friends Medicos');
    insert.run('pharmacy_address', 'Main Bazar, Narnaul, 123001 (Haryana)');
    insert.run('pharmacy_contact', '+91 9999999999');
    insert.run('pharmacy_gstin', '06AAAAA0000A1Z5');
    insert.run('pharmacy_license', 'DL-12345-A');
  }
} catch (e) {
  console.error("Failed to seed settings:", e);
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1300,
    height: 900,
    title: "Friends Medicos Pharmacy Management",
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js')
    }
  });

  mainWindow.webContents.on('console-message', (event, level, message, line, sourceId) => {
    console.log(`[FRONTEND CONSOLE] ${message} (line ${line})`);
  });

  const isDev = process.env.NODE_ENV === 'development';
  if (isDev) {
    mainWindow.webContents.openDevTools();
    mainWindow.loadURL('http://localhost:5173').catch(err => {
      console.warn("Vite server not running, falling back to local build...");
      if (!mainWindow.isDestroyed()) {
        mainWindow.loadFile(path.join(__dirname, 'dist-frontend', 'index.html'));
      }
    });
  } else {
    mainWindow.loadFile(path.join(__dirname, 'dist-frontend', 'index.html'));
  }
}

function setupApplicationMenu() {
  const template = [
    {
      label: 'File',
      submenu: [
        {
          label: 'Open Bills Folder',
          click() {
            const folderPath = path.join(app.getPath('documents'), 'FriendsMedicos', 'Bills');
            if (!fs.existsSync(folderPath)) {
              fs.mkdirSync(folderPath, { recursive: true });
            }
            shell.openPath(folderPath).catch(err => console.error(err));
          }
        },
        { type: 'separator' },
        { role: 'quit' }
      ]
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { type: 'separator' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { role: 'resetZoom' },
        { type: 'separator' },
        { role: 'togglefullscreen' }
      ]
    },
    {
      label: 'Help',
      submenu: [
        {
          label: 'About Friends Medicos',
          click(menuItem, browserWindow) {
            dialog.showMessageBox(browserWindow, {
              type: 'info',
              title: 'About Friends Medicos',
              message: 'Friends Medicos Pharmacy Management',
              detail: 'Version: 1.2.0\nAuthor: Deepesh Siroha\n\nA modern pharmacy management suite.',
              buttons: ['OK']
            });
          }
        }
      ]
    }
  ];

  if (process.platform === 'darwin') {
    template.unshift({
      label: app.name,
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' }
      ]
    });
  }

  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
}

app.disableHardwareAcceleration();
app.whenReady().then(() => {
  createWindow();
  setupApplicationMenu();
});

// --- 2. CORE WORKFLOW EVENTS ---

ipcMain.on('save-bill', (event, { bill, items, editBillId }) => {
  const insertBill = db.prepare(`
    INSERT INTO bills (consultation_id, patient_mobile, patient_name, subtotal, discount, total, cgst_total, sgst_total, payment_method, payment_status, remarks, bill_date) 
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const updateBill = db.prepare(`
    UPDATE bills SET 
      patient_mobile = ?, patient_name = ?, subtotal = ?, discount = ?, total = ?, 
      cgst_total = ?, sgst_total = ?,
      payment_method = ?, payment_status = ?, remarks = ?
    WHERE id = ?
  `);

  const insertItem = db.prepare(`
    INSERT INTO bill_items (bill_id, item_name, qty, unit_price, buying_price, total, cgst_amount, sgst_amount, inventory_id) 
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const deleteItems = db.prepare(`DELETE FROM bill_items WHERE bill_id = ?`);
  const getInventoryRow = db.prepare(`SELECT id, item_name, unit_price, remaining_qty FROM inventory WHERE id = ?`);
  const updateInventory = db.prepare(`UPDATE inventory SET issued_qty = issued_qty + ?, remaining_qty = remaining_qty - ? WHERE id = ?`);
  const logIssue = db.prepare(`INSERT INTO inventory_issues (inventory_id, bill_id, item_name, issued_to_mobile, issued_to_name, issued_qty, issue_date) VALUES (?, ?, ?, ?, ?, ?, ?)`);

  const deleteIssuesByBillId = db.prepare(`DELETE FROM inventory_issues WHERE bill_id = ?`);
  const deleteLegacyIssue = db.prepare(`
    DELETE FROM inventory_issues
    WHERE rowid IN (
      SELECT rowid FROM inventory_issues
      WHERE bill_id IS NULL AND inventory_id = ? AND issued_qty = ? AND issued_to_mobile = ? AND issued_to_name = ?
      LIMIT 1
    )
  `);

  const updateCustomer = db.prepare(`
    INSERT INTO customers (mobile, name, total_visits, total_spent, last_visit)
    VALUES (?, ?, 1, ?, ?)
    ON CONFLICT(mobile) DO UPDATE SET 
      name = excluded.name, 
      total_visits = total_visits + 1, 
      total_spent = total_spent + excluded.total_spent,
      last_visit = excluded.last_visit
  `);

  const decrementCustomerVisit = db.prepare(`
    UPDATE customers
    SET total_visits = MAX(0, total_visits - 1),
        total_spent = MAX(0, total_spent - ?)
    WHERE mobile = ?
  `);

  const adjustCustomerSpend = db.prepare(`
    UPDATE customers
    SET name = ?,
        total_spent = MAX(0, total_spent - ? + ?),
        last_visit = ?
    WHERE mobile = ?
  `);

  const executeTransaction = db.transaction(() => {
    let billId = editBillId;
    const nowStr = getISTDateTimeString();

    if (editBillId) {
      const oldBill = db.prepare('SELECT * FROM bills WHERE id = ?').get(editBillId);
      // Restore inventory from previous items before updating
      const oldItems = db.prepare('SELECT * FROM bill_items WHERE bill_id = ?').all(editBillId);
      for (const old of oldItems) {
        if (old.inventory_id) {
          db.prepare(`UPDATE inventory SET issued_qty = MAX(0, issued_qty - ?), remaining_qty = remaining_qty + ? WHERE id = ?`).run(old.qty, old.qty, old.inventory_id);
        }
      }
      const deletedCount = deleteIssuesByBillId.run(editBillId).changes;
      if (deletedCount === 0 && oldBill) {
        for (const old of oldItems) {
          if (old.inventory_id) {
            deleteLegacyIssue.run(old.inventory_id, old.qty, oldBill.patient_mobile, oldBill.patient_name);
          }
        }
      }

      updateBill.run(
        bill.patient_mobile, bill.patient_name, bill.subtotal, bill.discount || 0,
        bill.total, bill.cgst_total || 0, bill.sgst_total || 0, bill.payment_method, bill.payment_status, bill.remarks || '', editBillId
      );
      deleteItems.run(editBillId);

      if (oldBill) {
        if (oldBill.patient_mobile === bill.patient_mobile && bill.patient_mobile) {
          adjustCustomerSpend.run(bill.patient_name, oldBill.total || 0, bill.total || 0, nowStr, bill.patient_mobile);
        } else {
          if (oldBill.patient_mobile) {
            decrementCustomerVisit.run(oldBill.total || 0, oldBill.patient_mobile);
          }
          if (bill.patient_mobile) {
            updateCustomer.run(bill.patient_mobile, bill.patient_name, bill.total, nowStr);
          }
        }
      }
    } else {
      const info = insertBill.run(
        bill.consultation_id || null,
        bill.patient_mobile,
        bill.patient_name,
        bill.subtotal,
        bill.discount || 0,
        bill.total,
        bill.cgst_total || 0,
        bill.sgst_total || 0,
        bill.payment_method,
        bill.payment_status,
        bill.remarks || '',
        nowStr
      );
      billId = info.lastInsertRowid;

      if (bill.patient_mobile) {
        updateCustomer.run(bill.patient_mobile, bill.patient_name, bill.total, nowStr);
      }
    }

    const issueDate = getISTDateTimeString();
    for (const item of items) {
      let buyingPrice = parseFloat(item.buying_price) || 0;
      if (item.inventory_id) {
        const invRow = getInventoryRow.get(item.inventory_id);
        if (!invRow) {
          throw new Error(`Stock batch not found for "${item.item_name}". Please refresh inventory.`);
        }
        if (invRow.remaining_qty < item.qty) {
          throw new Error(`Insufficient stock for "${invRow.item_name}". Available: ${invRow.remaining_qty}, requested: ${item.qty}.`);
        }
        buyingPrice = invRow.unit_price || 0;
      }
      insertItem.run(billId, item.item_name, item.qty, item.unit_price, buyingPrice, item.total, item.cgst_amount || 0, item.sgst_amount || 0, item.inventory_id || null);
      if (item.inventory_id) {
        updateInventory.run(item.qty, item.qty, item.inventory_id);
        logIssue.run(item.inventory_id, billId, item.item_name, bill.patient_mobile, bill.patient_name, item.qty, issueDate);
      }
    }
    return billId;
  });

  try {
    const billId = executeTransaction();
    event.reply('bill-save-status', { success: true, id: billId, updated: Boolean(editBillId) });
  } catch (err) {
    console.error("Failed to save bill:", err);
    event.reply('bill-save-status', { success: false, error: err.message });
  }
});

function fetchBills({ term = '', statusFilter = 'All', year = '', month = '' } = {}) {
  const cleanTerm = String(term || '').trim();
  const safeStatus = statusFilter === 'Paid' || statusFilter === 'Unpaid' ? statusFilter : 'All';
  const safeYear = /^\d{4}$/.test(String(year || '')) ? String(year) : '';
  const paddedMonth = month != null && month !== '' && month !== 'All' ? String(month).padStart(2, '0') : '';
  const safeMonth = /^(0[1-9]|1[0-2])$/.test(paddedMonth) ? paddedMonth : '';

  const conditions = [];
  const params = [];

  if (cleanTerm) {
    conditions.push('(patient_name LIKE ? OR patient_mobile LIKE ?)');
    params.push(`%${cleanTerm}%`, `%${cleanTerm}%`);
  }
  if (safeStatus !== 'All') {
    conditions.push('payment_status = ?');
    params.push(safeStatus);
  }
  if (safeYear && safeMonth) {
    conditions.push("strftime('%Y-%m', bill_date) = ?");
    params.push(`${safeYear}-${safeMonth}`);
  } else if (safeYear) {
    conditions.push("strftime('%Y', bill_date) = ?");
    params.push(safeYear);
  } else if (safeMonth) {
    conditions.push("strftime('%m', bill_date) = ?");
    params.push(safeMonth);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  // Never truncate Unpaid bills or explicit month/year views
  const hasPeriodFilter = Boolean(safeYear || safeMonth);
  const limitClause = safeStatus === 'Unpaid' || hasPeriodFilter ? '' : 'LIMIT 100';
  const bills = db.prepare(`SELECT * FROM bills ${whereClause} ORDER BY bill_date DESC ${limitClause}`).all(...params);
  if (bills.length === 0) return bills;

  // Batch-load bill_items in chunks of 500 to avoid N+1 SQL overhead while staying under SQLite's bind-parameter limit
  const itemsByBillId = new Map();
  const CHUNK_SIZE = 500;
  for (let i = 0; i < bills.length; i += CHUNK_SIZE) {
    const chunkIds = bills.slice(i, i + CHUNK_SIZE).map((b) => b.id);
    const placeholders = chunkIds.map(() => '?').join(',');
    const rows = db.prepare(`SELECT * FROM bill_items WHERE bill_id IN (${placeholders})`).all(...chunkIds);
    for (const row of rows) {
      let arr = itemsByBillId.get(row.bill_id);
      if (!arr) {
        arr = [];
        itemsByBillId.set(row.bill_id, arr);
      }
      arr.push(row);
    }
  }
  for (const bill of bills) {
    bill.items = itemsByBillId.get(bill.id) || [];
  }
  return bills;
}

ipcMain.on('get-bill-years', (event) => {
  try {
    const currentYear = getISTDateTimeString().substring(0, 4);
    const rows = db.prepare("SELECT DISTINCT strftime('%Y', bill_date) as year FROM bills WHERE bill_date IS NOT NULL ORDER BY year DESC").all();
    const yearSet = new Set([currentYear]);
    for (const r of rows) {
      if (r.year && /^\d{4}$/.test(r.year)) yearSet.add(r.year);
    }
    event.reply('bill-years-data', Array.from(yearSet).sort((a, b) => b.localeCompare(a)));
  } catch (err) {
    console.error("Failed to fetch bill years:", err);
    event.reply('bill-years-data', [getISTDateTimeString().substring(0, 4)]);
  }
});

ipcMain.on('get-bills', (event, payload) => {
  try {
    const statusFilter = typeof payload === 'string' ? payload : (payload && payload.statusFilter) || 'All';
    const year = payload && typeof payload === 'object' ? payload.year : '';
    const month = payload && typeof payload === 'object' ? payload.month : '';
    event.reply('bills-data', fetchBills({ statusFilter, year, month }));
  } catch (err) {
    console.error("Failed to fetch bills:", err);
    event.reply('bills-data', []);
  }
});

ipcMain.on('get-bill-details', (event, id) => {
  try {
    const bill = db.prepare('SELECT * FROM bills WHERE id = ?').get(id);
    if (!bill) {
      event.reply('bill-details-data', { success: false, error: 'Bill not found' });
      return;
    }
    const items = db.prepare('SELECT * FROM bill_items WHERE bill_id = ?').all(id);
    event.reply('bill-details-data', { success: true, bill: bill, items: items });
  } catch (err) {
    console.error("Failed to fetch bill details:", err);
    event.reply('bill-details-data', { success: false, error: err.message });
  }
});

ipcMain.on('search-bills', (event, payload) => {
  try {
    const term = typeof payload === 'string' ? payload : (payload && payload.term) || '';
    const statusFilter = payload && typeof payload === 'object' ? payload.statusFilter : 'All';
    const year = payload && typeof payload === 'object' ? payload.year : '';
    const month = payload && typeof payload === 'object' ? payload.month : '';
    event.reply('bills-data', fetchBills({ term, statusFilter, year, month }));
  } catch (err) {
    console.error("Failed to search bills:", err);
    event.reply('bills-data', []);
  }
});

ipcMain.on('delete-bill', (event, payload) => {
  const billId = payload && typeof payload === 'object' ? payload.billId : payload;
  const term = payload && typeof payload === 'object' ? payload.term : '';
  const statusFilter = payload && typeof payload === 'object' ? payload.statusFilter : 'All';
  const year = payload && typeof payload === 'object' ? payload.year : '';
  const month = payload && typeof payload === 'object' ? payload.month : '';
  const executeTransaction = db.transaction(() => {
    const bill = db.prepare('SELECT * FROM bills WHERE id = ?').get(billId);
    const oldItems = db.prepare('SELECT * FROM bill_items WHERE bill_id = ?').all(billId);
    for (const old of oldItems) {
      if (old.inventory_id) {
        db.prepare(`UPDATE inventory SET issued_qty = MAX(0, issued_qty - ?), remaining_qty = remaining_qty + ? WHERE id = ?`).run(old.qty, old.qty, old.inventory_id);
      }
    }
    const deletedIssues = db.prepare('DELETE FROM inventory_issues WHERE bill_id = ?').run(billId).changes;
    if (deletedIssues === 0 && bill) {
      const deleteLegacyIssue = db.prepare(`
        DELETE FROM inventory_issues
        WHERE rowid IN (
          SELECT rowid FROM inventory_issues
          WHERE bill_id IS NULL AND inventory_id = ? AND issued_qty = ? AND issued_to_mobile = ? AND issued_to_name = ?
          LIMIT 1
        )
      `);
      for (const old of oldItems) {
        if (old.inventory_id) {
          deleteLegacyIssue.run(old.inventory_id, old.qty, bill.patient_mobile, bill.patient_name);
        }
      }
    }
    if (bill && bill.patient_mobile) {
      db.prepare('UPDATE customers SET total_visits = MAX(0, total_visits - 1), total_spent = MAX(0, total_spent - ?) WHERE mobile = ?')
        .run(bill.total || 0, bill.patient_mobile);
    }
    db.prepare('DELETE FROM bill_items WHERE bill_id = ?').run(billId);
    db.prepare('DELETE FROM bills WHERE id = ?').run(billId);
  });
  try {
    executeTransaction();
    event.reply('bills-data', fetchBills({ term, statusFilter, year, month }));
  } catch (err) {
    console.error("Failed to delete bill:", err);
  }
});

ipcMain.on('toggle-bill-status', (event, { billId, status, term = '', statusFilter = 'All', year = '', month = '' }) => {
  try {
    db.prepare('UPDATE bills SET payment_status = ? WHERE id = ?').run(status, billId);
    event.reply('bills-data', fetchBills({ term, statusFilter, year, month }));
  } catch (err) {
    console.error("Failed to toggle bill status:", err);
  }
});

const ALLOWED_PAYMENT_METHODS = new Set(['Cash', 'UPI', 'Card']);

ipcMain.on('update-bill-method', (event, { billId, paymentMethod, term = '', statusFilter = 'All', year = '', month = '' }) => {
  try {
    if (!ALLOWED_PAYMENT_METHODS.has(paymentMethod)) {
      console.warn('Rejected invalid payment method:', paymentMethod);
      return;
    }
    db.prepare('UPDATE bills SET payment_method = ? WHERE id = ?').run(paymentMethod, billId);
    event.reply('bills-data', fetchBills({ term, statusFilter, year, month }));
  } catch (err) {
    console.error("Failed to update bill payment method:", err);
  }
});



function cleanupExpiredStock() {
  try {
    const autoDeleteSetting = db.prepare("SELECT value FROM settings WHERE key = 'auto_delete_expired'").get();
    if (autoDeleteSetting && autoDeleteSetting.value === 'true') {
      const threeMonthsAgo = new Date();
      threeMonthsAgo.setMonth(threeMonthsAgo.getMonth() - 3);
      const yyyy = threeMonthsAgo.getFullYear();
      const mm = String(threeMonthsAgo.getMonth() + 1).padStart(2, '0');
      const dd = String(threeMonthsAgo.getDate()).padStart(2, '0');
      const limitDate = `${yyyy}-${mm}-${dd}`;
      
      // Only match strict ISO YYYY-MM-DD expiry dates so malformed/legacy text can never delete valid stock
      db.prepare("DELETE FROM inventory WHERE expiry_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND expiry_date < ?").run(limitDate);
    }
  } catch (err) {
    console.error("Failed to auto-delete expired inventory:", err);
  }
}

// --- 3. INVENTORY MANAGEMENT CHANNELS ---
ipcMain.on('add-stock', (event, stock) => {
  const stmt = db.prepare(`
    INSERT INTO inventory (item_name, category, batch_no, pharmacy_name, received_date, received_qty, expiry_date, remaining_qty, remarks, unit_price, mrp, selling_price, supplier_id, gst_rate) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  stmt.run(stock.item_name, stock.category || 'Tablet', stock.batch_no, stock.pharmacy_name, stock.received_date, stock.received_qty, stock.expiry_date, stock.received_qty, stock.remarks, stock.unit_price || 0.0, stock.mrp || 0.0, stock.selling_price || 0.0, stock.supplier_id || null, stock.gst_rate || 12.0);

  cleanupExpiredStock();

  const rows = db.prepare('SELECT * FROM inventory ORDER BY id DESC').all();
  const issueLogs = db.prepare('SELECT * FROM inventory_issues ORDER BY issue_date DESC LIMIT 100').all();
  event.reply('inventory-data', rows, issueLogs);
});

ipcMain.on('update-stock', (event, stock) => {
  // remaining_qty = received_qty - issued_qty (recalculate to keep consistent)
  const existing = db.prepare('SELECT issued_qty FROM inventory WHERE id = ?').get(stock.id);
  const issuedQty = existing ? (existing.issued_qty || 0) : 0;
  const remainingQty = stock.received_qty - issuedQty;

  db.prepare(`
    UPDATE inventory SET
      item_name = ?, category = ?, batch_no = ?, pharmacy_name = ?,
      received_date = ?, received_qty = ?, expiry_date = ?,
      remarks = ?, remaining_qty = ?, unit_price = ?, mrp = ?, selling_price = ?, supplier_id = ?, gst_rate = ?
    WHERE id = ?
  `).run(
    stock.item_name, stock.category || 'Tablet', stock.batch_no, stock.pharmacy_name,
    stock.received_date, stock.received_qty, stock.expiry_date,
    stock.remarks, remainingQty, stock.unit_price || 0.0, stock.mrp || 0.0, stock.selling_price || 0.0, stock.supplier_id || null, stock.gst_rate || 12.0,
    stock.id
  );

  cleanupExpiredStock();

  const rows = db.prepare('SELECT * FROM inventory ORDER BY id DESC').all();
  const issueLogs = db.prepare('SELECT * FROM inventory_issues ORDER BY issue_date DESC LIMIT 100').all();
  event.reply('inventory-data', rows, issueLogs);
});

ipcMain.on('get-inventory', (event) => {
  cleanupExpiredStock();
  const rows = db.prepare('SELECT * FROM inventory ORDER BY id DESC').all();
  const issueLogs = db.prepare('SELECT * FROM inventory_issues ORDER BY issue_date DESC LIMIT 100').all();
  event.reply('inventory-data', rows, issueLogs);
});

ipcMain.on('delete-stock', (event, id) => {
  // Preserve inventory_issues rows to keep historical dispensing audit trails intact
  db.prepare('DELETE FROM inventory WHERE id = ?').run(id);

  const rows = db.prepare('SELECT * FROM inventory ORDER BY id DESC').all();
  const issueLogs = db.prepare('SELECT * FROM inventory_issues ORDER BY issue_date DESC LIMIT 100').all();
  event.reply('inventory-data', rows, issueLogs);
});

// --- 4.5. SETTINGS CHANNELS ---
ipcMain.on('get-settings', (event) => {
  const rows = db.prepare('SELECT * FROM settings').all();
  event.reply('settings-data', rows);
});

const ALLOWED_EDITABLE_SETTINGS = new Set([
  'auto_delete_expired',
  'low_stock_threshold',
  'expiry_days_threshold'
]);

ipcMain.on('save-settings', (event, config) => {
  const stmt = db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)');
  const executeTransaction = db.transaction(() => {
    for (const [key, val] of Object.entries(config || {})) {
      // Never allow settings updates to overwrite read-only pharmacy/legal identity fields
      if (ALLOWED_EDITABLE_SETTINGS.has(key)) {
        stmt.run(key, String(val));
      }
    }
  });
  try {
    executeTransaction();
    
    // Perform cleanup right after setting is saved
    cleanupExpiredStock();

    const rows = db.prepare('SELECT * FROM settings').all();
    event.reply('settings-data', rows);
  } catch (err) {
    console.error("Failed to save settings:", err);
  }
});


// --- 5. STABLE PRINTER CONTROLLER ENGINE ---
function getDocumentFolder(folder) {
  const folderPath = path.join(app.getPath('documents'), 'FriendsMedicos', folder);
  if (!fs.existsSync(folderPath)) {
    fs.mkdirSync(folderPath, { recursive: true });
  }
  return folderPath;
}

const ALLOWED_PDF_SUBFOLDERS = new Set(['Bills']);

ipcMain.on('save-pdf', (event, { fileName, pdfData, subFolder }) => {
  const safeSubFolder = ALLOWED_PDF_SUBFOLDERS.has(subFolder) ? subFolder : 'Bills';
  const folderPath = path.resolve(getDocumentFolder(safeSubFolder));

  const baseName = path.basename(String(fileName || ''));
  const sanitizedName = baseName.replace(/[<>:"/\\|?*\x00-\x1F]+/g, '_').trim();
  if (!sanitizedName || sanitizedName === '.' || sanitizedName === '..' || !sanitizedName.toLowerCase().endsWith('.pdf')) {
    console.error("Rejected invalid PDF filename:", fileName);
    return;
  }

  const filePath = path.resolve(folderPath, sanitizedName);
  if (!filePath.startsWith(folderPath + path.sep)) {
    console.error("Rejected PDF path outside document folder:", filePath);
    return;
  }

  // 1. Save PDF file background asset directly to disk for backup storage tracking
  fs.writeFile(filePath, Buffer.from(pdfData), (err) => {
    if (err) {
      console.error("Failed to write PDF backup to storage:", err);
      return;
    }
    console.log("PDF written to disk storage successfully:", filePath);

    // 2. Open the PDF file directly with the system's default PDF viewer (e.g. Edge, Chrome, or Adobe Reader)
    // Skip spawning external viewers during automated tests
    if (process.env.NODE_ENV !== 'test') {
      shell.openPath(filePath).catch((err) => {
        console.error("Failed to open PDF file:", err);
      });
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  try {
    db.pragma('wal_checkpoint(TRUNCATE)');
    db.close();
  } catch (err) {
    console.error('Failed to flush and close database cleanly:', err);
  }
});

// --- ANALYTICS ---

ipcMain.on('get-analytics-data', (event, filterPayload) => {
  try {
    const todayStr = getISTDateTimeString().substring(0, 10);
    const thisMonthStr = todayStr.substring(0, 7);
    const currentYear = todayStr.substring(0, 4);
    const currentMonth = todayStr.substring(5, 7);

    const requestedYear = filterPayload && /^\d{4}$/.test(String(filterPayload.year || ''))
      ? String(filterPayload.year)
      : currentYear;
    const requestedMonthRaw = filterPayload && filterPayload.month != null
      ? String(filterPayload.month).padStart(2, '0')
      : currentMonth;
    const requestedMonth = /^(0[1-9]|1[0-2])$/.test(requestedMonthRaw) ? requestedMonthRaw : currentMonth;
    const selectedMonthStr = `${requestedYear}-${requestedMonth}`;

    // 1. Today's Revenue
    const todayRevenueRow = db.prepare(`
      SELECT SUM(total) as total 
      FROM bills 
      WHERE date(bill_date) = date(?) AND payment_status = 'Paid'
    `).get(todayStr);
    const todayRevenue = todayRevenueRow ? (todayRevenueRow.total || 0) : 0;

    const todayPaymentRows = db.prepare(`
      SELECT payment_method, SUM(total) as total 
      FROM bills 
      WHERE date(bill_date) = date(?) AND payment_status = 'Paid'
      GROUP BY payment_method
    `).all(todayStr);
    
    let todayCash = 0;
    let todayUpi = 0;
    let todayCard = 0;
    todayPaymentRows.forEach(row => {
      if (row.payment_method === 'Cash') todayCash += row.total || 0;
      else if (row.payment_method === 'UPI / GPay' || row.payment_method === 'UPI' || row.payment_method === 'Online') todayUpi += row.total || 0;
      else if (row.payment_method === 'Card') todayCard += row.total || 0;
    });

    // 2. Outstanding Dues (Unpaid Bills)
    const unpaidRow = db.prepare(`
      SELECT COUNT(*) as count, SUM(total) as total 
      FROM bills 
      WHERE payment_status = 'Unpaid'
    `).get();
    const unpaidCount = unpaidRow ? (unpaidRow.count || 0) : 0;
    const unpaidTotal = unpaidRow ? (unpaidRow.total || 0) : 0;

    // 3. This Month's Collections
    const monthlyTotalRow = db.prepare(`
      SELECT SUM(total) as total 
      FROM bills 
      WHERE strftime('%Y-%m', bill_date) = ? AND payment_status = 'Paid'
    `).get(thisMonthStr);
    const thisMonthRevenue = monthlyTotalRow ? (monthlyTotalRow.total || 0) : 0;

    // 4. All-Time Collections
    const allTimeTotalRow = db.prepare(`
      SELECT SUM(total) as total 
      FROM bills 
      WHERE payment_status = 'Paid'
    `).get();
    const allTimeRevenue = allTimeTotalRow ? (allTimeTotalRow.total || 0) : 0;

    // 5. Unique Patients Count
    const uniquePatientsRow = db.prepare(`
      SELECT COUNT(DISTINCT patient_mobile) as count FROM bills WHERE patient_mobile != ''
    `).get();
    const uniquePatients = uniquePatientsRow ? (uniquePatientsRow.count || 0) : 0;

    // 6. Average Bill Value
    const paidBillsRow = db.prepare(`
      SELECT COUNT(*) as count, SUM(total) as total FROM bills WHERE payment_status = 'Paid'
    `).get();
    const paidBillsCount = paidBillsRow ? (paidBillsRow.count || 0) : 0;
    const paidBillsTotal = paidBillsRow ? (paidBillsRow.total || 0) : 0;
    const avgBillValue = paidBillsCount > 0 ? (paidBillsTotal / paidBillsCount) : 0;

    // 7. Weekly Revenue Trend (Last 7 days of paid bills)
    const weeklyRevenue = db.prepare(`
      SELECT date(bill_date) as day, COUNT(*) as count, SUM(total) as total 
      FROM bills 
      WHERE payment_status = 'Paid' AND date(bill_date) >= date(?, '-6 days')
      GROUP BY day 
      ORDER BY day ASC
    `).all(todayStr);

    // 8. Revenue Trends (7 days, 1 month daily, 3 / 6 / 12 months monthly)
    const lastMonthRevenue = db.prepare(`
      SELECT date(bill_date) as day, COUNT(*) as count, SUM(total) as total
      FROM bills
      WHERE payment_status = 'Paid' AND date(bill_date) >= date(?, '-29 days')
      GROUP BY day
      ORDER BY day ASC
    `).all(todayStr);

    const quarterlyRevenue = db.prepare(`
      SELECT strftime('%Y-%m', bill_date) as month, COUNT(*) as count, SUM(total) as total
      FROM bills
      WHERE payment_status = 'Paid' AND strftime('%Y-%m', bill_date) >= strftime('%Y-%m', date(?, '-2 months'))
      GROUP BY month
      ORDER BY month ASC
    `).all(todayStr);

    const monthlyRevenue = db.prepare(`
      SELECT strftime('%Y-%m', bill_date) as month, COUNT(*) as count, SUM(total) as total
      FROM bills
      WHERE payment_status = 'Paid' AND strftime('%Y-%m', bill_date) >= strftime('%Y-%m', date(?, '-5 months'))
      GROUP BY month
      ORDER BY month ASC
    `).all(todayStr);

    const yearlyRevenue = db.prepare(`
      SELECT strftime('%Y-%m', bill_date) as month, COUNT(*) as count, SUM(total) as total
      FROM bills
      WHERE payment_status = 'Paid' AND strftime('%Y-%m', bill_date) >= strftime('%Y-%m', date(?, '-11 months'))
      GROUP BY month
      ORDER BY month ASC
    `).all(todayStr);

    // 9. Top 5 Dispensed Medicines (High-moving stock)
    const topMedicines = db.prepare(`
      SELECT item_name, SUM(issued_qty) as total_issued 
      FROM inventory_issues 
      GROUP BY item_name 
      ORDER BY total_issued DESC 
      LIMIT 5
    `).all();

    // 10. Top Stock Items with detail
    const topStock = db.prepare(`
      SELECT item_name, category, batch_no, expiry_date, received_qty, remaining_qty 
      FROM inventory 
      WHERE remaining_qty > 0 
      ORDER BY remaining_qty DESC 
      LIMIT 8
    `).all();

    // 11. Patient Demographics (New vs Returning)
    const newPatientsRow = db.prepare(`
      SELECT COUNT(*) as count FROM (
        SELECT patient_mobile FROM bills WHERE patient_mobile != '' GROUP BY patient_mobile HAVING COUNT(id) = 1
      )
    `).get();
    const newPatients = newPatientsRow ? (newPatientsRow.count || 0) : 0;

    const returningPatientsRow = db.prepare(`
      SELECT COUNT(*) as count FROM (
        SELECT patient_mobile FROM bills WHERE patient_mobile != '' GROUP BY patient_mobile HAVING COUNT(id) > 1
      )
    `).get();
    const returningPatients = returningPatientsRow ? (returningPatientsRow.count || 0) : 0;

    // Total Patient Visits
    const totalVisitsRow = db.prepare(`
      SELECT COUNT(*) as count FROM bills
    `).get();
    const totalVisits = totalVisitsRow ? (totalVisitsRow.count || 0) : 0;

    // 12. Profit Calculations
    // Today's COGS (uses snapshotted buying_price, falls back to inventory.unit_price)
    const todayCogsRow = db.prepare(`
      SELECT SUM(bi.qty * COALESCE(bi.buying_price, i.unit_price, 0)) as cogs
      FROM bill_items bi
      JOIN bills b ON bi.bill_id = b.id
      LEFT JOIN inventory i ON bi.inventory_id = i.id
      WHERE date(b.bill_date) = date(?) AND b.payment_status = 'Paid'
    `).get(todayStr);
    const todayCogs = todayCogsRow ? (todayCogsRow.cogs || 0) : 0;

    // Today's Expenses
    const todayExpRow = db.prepare(`
      SELECT SUM(amount) as total
      FROM expenses
      WHERE expense_date = ?
    `).get(todayStr);
    const todayExpenses = todayExpRow ? (todayExpRow.total || 0) : 0;

    const todayProfit = todayRevenue - todayCogs - todayExpenses;

    // All-time COGS (uses snapshotted buying_price, falls back to inventory.unit_price)
    const allTimeCogsRow = db.prepare(`
      SELECT SUM(bi.qty * COALESCE(bi.buying_price, i.unit_price, 0)) as cogs
      FROM bill_items bi
      JOIN bills b ON bi.bill_id = b.id
      LEFT JOIN inventory i ON bi.inventory_id = i.id
      WHERE b.payment_status = 'Paid'
    `).get();
    const allTimeCogs = allTimeCogsRow ? (allTimeCogsRow.cogs || 0) : 0;

    // All-time Expenses
    const allTimeExpRow = db.prepare(`
      SELECT SUM(amount) as total
      FROM expenses
    `).get();
    const allTimeExpenses = allTimeExpRow ? (allTimeExpRow.total || 0) : 0;

    const allTimeProfit = allTimeRevenue - allTimeCogs - allTimeExpenses;

    // 13. Monthly Profit Breakdown (all months with paid bills or expenses)
    const monthlyRevAll = db.prepare(`
      SELECT strftime('%Y-%m', bill_date) as month, COUNT(*) as count, SUM(total) as revenue
      FROM bills
      WHERE payment_status = 'Paid' AND bill_date IS NOT NULL
      GROUP BY month
    `).all();

    const monthlyCogsAll = db.prepare(`
      SELECT strftime('%Y-%m', b.bill_date) as month, SUM(bi.qty * COALESCE(bi.buying_price, i.unit_price, 0)) as cogs
      FROM bill_items bi
      JOIN bills b ON bi.bill_id = b.id
      LEFT JOIN inventory i ON bi.inventory_id = i.id
      WHERE b.payment_status = 'Paid' AND b.bill_date IS NOT NULL
      GROUP BY month
    `).all();

    const monthlyExpAll = db.prepare(`
      SELECT strftime('%Y-%m', expense_date) as month, SUM(amount) as expenses
      FROM expenses
      WHERE expense_date IS NOT NULL
      GROUP BY month
    `).all();

    const monthMap = new Map();
    const ensureMonth = (m) => {
      if (!monthMap.has(m)) {
        monthMap.set(m, { month: m, count: 0, revenue: 0, cogs: 0, expenses: 0, profit: 0 });
      }
      return monthMap.get(m);
    };

    for (const r of monthlyRevAll) {
      if (!r.month) continue;
      const entry = ensureMonth(r.month);
      entry.count = r.count || 0;
      entry.revenue = r.revenue || 0;
    }
    for (const r of monthlyCogsAll) {
      if (!r.month) continue;
      ensureMonth(r.month).cogs = r.cogs || 0;
    }
    for (const r of monthlyExpAll) {
      if (!r.month) continue;
      ensureMonth(r.month).expenses = r.expenses || 0;
    }

    const monthlyProfit = Array.from(monthMap.values())
      .map((entry) => ({
        ...entry,
        profit: entry.revenue - entry.cogs - entry.expenses
      }))
      .sort((a, b) => a.month.localeCompare(b.month));

    const thisMonthProfitEntry = monthMap.get(thisMonthStr);
    const thisMonthProfit = thisMonthProfitEntry
      ? thisMonthProfitEntry.revenue - thisMonthProfitEntry.cogs - thisMonthProfitEntry.expenses
      : 0;

    // 14. Available Years & Selected Month Snapshot
    const yearSet = new Set([currentYear, requestedYear]);
    for (const m of monthMap.keys()) {
      const y = m.substring(0, 4);
      if (/^\d{4}$/.test(y)) yearSet.add(y);
    }
    const availableYears = Array.from(yearSet).sort((a, b) => b.localeCompare(a));

    const selRevRow = db.prepare(`
      SELECT COUNT(*) as count, SUM(total) as total
      FROM bills
      WHERE strftime('%Y-%m', bill_date) = ? AND payment_status = 'Paid'
    `).get(selectedMonthStr);
    const selRevenue = selRevRow ? (selRevRow.total || 0) : 0;
    const selBillsCount = selRevRow ? (selRevRow.count || 0) : 0;
    const selAvgBillValue = selBillsCount > 0 ? selRevenue / selBillsCount : 0;

    const selPaymentRows = db.prepare(`
      SELECT payment_method, SUM(total) as total
      FROM bills
      WHERE strftime('%Y-%m', bill_date) = ? AND payment_status = 'Paid'
      GROUP BY payment_method
    `).all(selectedMonthStr);
    let selCash = 0;
    let selUpi = 0;
    let selCard = 0;
    selPaymentRows.forEach(row => {
      if (row.payment_method === 'Cash') selCash += row.total || 0;
      else if (row.payment_method === 'UPI / GPay' || row.payment_method === 'UPI' || row.payment_method === 'Online') selUpi += row.total || 0;
      else if (row.payment_method === 'Card') selCard += row.total || 0;
    });

    const selUnpaidRow = db.prepare(`
      SELECT COUNT(*) as count, SUM(total) as total
      FROM bills
      WHERE strftime('%Y-%m', bill_date) = ? AND payment_status = 'Unpaid'
    `).get(selectedMonthStr);
    const selUnpaidCount = selUnpaidRow ? (selUnpaidRow.count || 0) : 0;
    const selUnpaidTotal = selUnpaidRow ? (selUnpaidRow.total || 0) : 0;

    const selUniquePatientsRow = db.prepare(`
      SELECT COUNT(DISTINCT patient_mobile) as count
      FROM bills
      WHERE strftime('%Y-%m', bill_date) = ? AND patient_mobile != ''
    `).get(selectedMonthStr);
    const selUniquePatients = selUniquePatientsRow ? (selUniquePatientsRow.count || 0) : 0;

    const selProfitEntry = monthMap.get(selectedMonthStr);
    const selCogs = selProfitEntry ? selProfitEntry.cogs : 0;
    const selExpenses = selProfitEntry ? selProfitEntry.expenses : 0;
    const selProfit = selRevenue - selCogs - selExpenses;

    const selTopMedicines = db.prepare(`
      SELECT bi.item_name, SUM(bi.qty) as total_qty
      FROM bill_items bi
      JOIN bills b ON bi.bill_id = b.id
      WHERE strftime('%Y-%m', b.bill_date) = ? AND b.payment_status = 'Paid'
      GROUP BY bi.item_name
      ORDER BY total_qty DESC
      LIMIT 5
    `).all(selectedMonthStr);

    const payload = {
      todayProfit,
      thisMonthProfit,
      allTimeProfit,
      todayRevenue,
      todayCash,
      todayUpi,
      todayCard,
      unpaidCount,
      unpaidTotal,
      thisMonthRevenue,
      allTimeRevenue,
      uniquePatients,
      avgBillValue,
      weeklyRevenue,
      monthlyRevenue,
      revenueTrends: {
        '7d': weeklyRevenue,
        '1m': lastMonthRevenue,
        '3m': quarterlyRevenue,
        '6m': monthlyRevenue,
        '12m': yearlyRevenue
      },
      monthlyProfit,
      selectedMonth: selectedMonthStr,
      availableYears,
      selectedMonthStats: {
        month: selectedMonthStr,
        revenue: selRevenue,
        cash: selCash,
        upi: selUpi,
        card: selCard,
        billsCount: selBillsCount,
        avgBillValue: selAvgBillValue,
        unpaidCount: selUnpaidCount,
        unpaidTotal: selUnpaidTotal,
        uniquePatients: selUniquePatients,
        cogs: selCogs,
        expenses: selExpenses,
        profit: selProfit,
        topMedicines: selTopMedicines
      },
      topMedicines,
      topStock,
      patientStats: {
        newPatients,
        returningPatients,
        totalVisits
      }
    };

    event.reply('analytics-data-response', { success: true, data: payload });
  } catch (err) {
    console.error('get-analytics-data error:', err);
    event.reply('analytics-data-response', { success: false, error: err.message });
  }
});

// --- CUSTOMERS CRM CHANNELS ---
ipcMain.on('get-customers', (event) => {
  try {
    const rows = db.prepare('SELECT * FROM customers ORDER BY last_visit DESC').all();
    event.reply('customers-data', { success: true, rows });
  } catch(e) {
    console.error('get-customers error:', e);
    event.reply('customers-data', { success: false, rows: [], error: e.message });
  }
});

ipcMain.on('search-customers', (event, term) => {
  try {
    const rows = db.prepare('SELECT * FROM customers WHERE name LIKE ? OR mobile LIKE ? ORDER BY last_visit DESC LIMIT 20').all(`%${term}%`, `%${term}%`);
    event.reply('customers-search-data', rows);
  } catch(e) {
    event.reply('customers-search-data', []);
  }
});

// --- SUPPLIER LEDGER CHANNELS ---
ipcMain.on('get-suppliers', (event) => {
  try {
    const rows = db.prepare(`SELECT 
      s.*, 
      COALESCE((SELECT SUM(bill_amount) FROM supplier_bills WHERE supplier_id = s.id), 0) as total_bill_amount,
      COALESCE((SELECT SUM(amount_paid) FROM supplier_bills WHERE supplier_id = s.id), 0) as total_amount_paid
    FROM suppliers s 
    ORDER BY s.name ASC`).all();
    event.reply('suppliers-data', { success: true, rows });
  } catch(e) {
    event.reply('suppliers-data', { success: false, rows: [], error: e.message });
  }
});

ipcMain.on('save-supplier', (event, supplier) => {
  try {
    if (supplier.id) {
      db.prepare('UPDATE suppliers SET name=?, contact=?, gstin=? WHERE id=?')
        .run(supplier.name, supplier.contact, supplier.gstin, supplier.id);
    } else {
      db.prepare('INSERT INTO suppliers (name, contact, gstin, balance) VALUES (?, ?, ?, 0)')
        .run(supplier.name, supplier.contact, supplier.gstin);
    }
    event.reply('supplier-saved', { success: true });
  } catch(e) {
    event.reply('supplier-saved', { success: false, error: e.message });
  }
});

ipcMain.on('add-supplier-payment', (event, supplierId, amount) => {
  try {
    db.transaction(() => {
      db.prepare('UPDATE suppliers SET balance = balance + ? WHERE id = ?').run(amount, supplierId);
      db.prepare('INSERT INTO supplier_transactions (supplier_id, transaction_date, type, amount, remarks) VALUES (?, ?, ?, ?, ?)')
        .run(supplierId, getISTDateTimeString().substring(0, 10), 'Payment', amount, 'Open Payment');
    })();
    event.reply('supplier-payment-added', { success: true });
  } catch(e) {
    event.reply('supplier-payment-added', { success: false, error: e.message });
  }
});

// --- SUPPLIER BILLS CHANNELS ---
ipcMain.on('delete-supplier-bill', (event, id) => {
  try {
    db.transaction(() => {
      const bill = db.prepare('SELECT * FROM supplier_bills WHERE id = ?').get(id);
      if (bill) {
        const unpaidAmount = bill.bill_amount - bill.amount_paid;
        // Reverse the balance impact: we owed them (so we subtracted), now we add it back.
        db.prepare('UPDATE suppliers SET balance = balance + ? WHERE id = ?').run(unpaidAmount, bill.supplier_id);
        db.prepare('DELETE FROM supplier_bills WHERE id = ?').run(id);
      }
    })();
    event.reply('supplier-bill-deleted', { success: true });
  } catch(e) {
    event.reply('supplier-bill-deleted', { success: false, error: e.message });
  }
});

ipcMain.on('delete-supplier', (event, id) => {
  try {
    db.transaction(() => {
      try { db.prepare('DELETE FROM supplier_transactions WHERE supplier_id=?').run(id); } catch(e) {}
      db.prepare('DELETE FROM supplier_bills WHERE supplier_id=?').run(id);
      db.prepare('DELETE FROM suppliers WHERE id=?').run(id);
    })();
    event.reply('supplier-deleted', { success: true });
  } catch(e) {
    event.reply('supplier-deleted', { success: false, error: e.message });
  }
});

ipcMain.on('get-supplier-bills', (event, supplierId) => {
  try {
    const rows = db.prepare('SELECT * FROM supplier_bills WHERE supplier_id = ? ORDER BY bill_date DESC, id DESC').all(supplierId);
    event.reply('supplier-bills-data', { success: true, rows });
  } catch (e) {
    event.reply('supplier-bills-data', { success: false, rows: [], error: e.message });
  }
});

ipcMain.on('save-supplier-bill', (event, bill) => {
  try {
    const status = bill.amount_paid >= bill.bill_amount ? 'Paid' : (bill.amount_paid > 0 ? 'Partial' : 'Pending');
    db.transaction(() => {
      db.prepare('INSERT INTO supplier_bills (supplier_id, bill_date, bill_amount, amount_paid, status, remarks) VALUES (?, ?, ?, ?, ?, ?)')
        .run(bill.supplier_id, bill.bill_date, bill.bill_amount, bill.amount_paid, status, bill.remarks);
      
      const unpaidAmount = bill.bill_amount - bill.amount_paid;
      // Adding a bill decreases the balance (negative balance = we owe them)
      db.prepare('UPDATE suppliers SET balance = balance - ? WHERE id = ?').run(unpaidAmount, bill.supplier_id);
    })();
    event.reply('supplier-bill-saved', { success: true });
  } catch(e) {
    event.reply('supplier-bill-saved', { success: false, error: e.message });
  }
});

ipcMain.on('pay-supplier-bill', (event, data) => {
  try {
    db.transaction(() => {
      db.prepare('UPDATE supplier_bills SET amount_paid = amount_paid + ?, status = CASE WHEN amount_paid + ? >= bill_amount THEN \'Paid\' ELSE \'Partial\' END WHERE id = ?')
        .run(data.amount, data.amount, data.billId);
      
      const bill = db.prepare('SELECT supplier_id FROM supplier_bills WHERE id = ?').get(data.billId);
      if (bill) {
        // Payment increases balance
        db.prepare('UPDATE suppliers SET balance = balance + ? WHERE id = ?').run(data.amount, bill.supplier_id);
      }
    })();
    event.reply('supplier-bill-paid', { success: true });
  } catch(e) {
    event.reply('supplier-bill-paid', { success: false, error: e.message });
  }
});

// --- EXPENSES CHANNELS ---
ipcMain.on('get-expenses', (event) => {
  try {
    const rows = db.prepare('SELECT * FROM expenses ORDER BY expense_date DESC, id DESC').all();
    event.reply('expenses-data', { success: true, rows });
  } catch (e) {
    event.reply('expenses-data', { success: false, rows: [], error: e.message });
  }
});

ipcMain.on('save-expense', (event, expense) => {
  try {
    if (expense.id) {
      db.prepare('UPDATE expenses SET expense_date=?, category=?, amount=?, description=?, payment_method=? WHERE id=?')
        .run(expense.expense_date, expense.category, expense.amount, expense.description, expense.payment_method, expense.id);
    } else {
      db.prepare('INSERT INTO expenses (expense_date, category, amount, description, payment_method) VALUES (?, ?, ?, ?, ?)')
        .run(expense.expense_date, expense.category, expense.amount, expense.description, expense.payment_method);
    }
    event.reply('expense-save-status', { success: true });
  } catch (e) {
    event.reply('expense-save-status', { success: false, error: e.message });
  }
});

ipcMain.on('delete-expense', (event, id) => {
  try {
    db.prepare('DELETE FROM expenses WHERE id=?').run(id);
    event.reply('expense-delete-status', { success: true });
  } catch (e) {
    event.reply('expense-delete-status', { success: false, error: e.message });
  }
});

// --- EXPORT TO EXCEL CHANNELS ---
let xlsxModule = null;
function getXlsx() {
  if (!xlsxModule) {
    xlsxModule = require('xlsx');
  }
  return xlsxModule;
}

function sanitizeSpreadsheetCell(value) {
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(value)) {
    return `'${value}`;
  }
  return value;
}

ipcMain.handle('export-excel', async (event, moduleName) => {
  try {
    let data = [];
    let headers = [];
    let defaultFilename = `${moduleName}_export_${getISTDateTimeString().substring(0, 10)}.xlsx`;

    if (moduleName === 'inventory') {
      const rows = db.prepare('SELECT * FROM inventory ORDER BY item_name ASC').all();
      headers = ['Item Name', 'Category', 'Batch No', 'Remaining Qty', 'Buying Price', 'Selling Price', 'GST Rate', 'Expiry Date'];
      data = rows.map(r => [
        r.item_name, r.category, r.batch_no, r.remaining_qty, r.unit_price, r.selling_price, r.gst_rate, r.expiry_date
      ]);
    } else if (moduleName === 'sales') {
      const rows = db.prepare('SELECT * FROM bills ORDER BY bill_date DESC').all();
      headers = ['Date', 'Invoice No', 'Customer Name', 'Mobile', 'Subtotal', 'Discount', 'Total', 'Payment Mode'];
      data = rows.map(r => [
        r.bill_date, r.id, r.patient_name, r.patient_mobile, r.subtotal, r.discount, r.total, r.payment_method
      ]);
    } else if (moduleName === 'expenses') {
      const rows = db.prepare('SELECT * FROM expenses ORDER BY expense_date DESC').all();
      headers = ['Date', 'Category', 'Amount', 'Description', 'Payment Method'];
      data = rows.map(r => [
        r.expense_date, r.category, r.amount, r.description, r.payment_method
      ]);
    } else if (moduleName === 'suppliers') {
      const rows = db.prepare(`SELECT 
        s.*, 
        COALESCE((SELECT SUM(bill_amount) FROM supplier_bills WHERE supplier_id = s.id), 0) as total_bill_amount,
        COALESCE((SELECT SUM(amount_paid) FROM supplier_bills WHERE supplier_id = s.id), 0) as total_amount_paid
      FROM suppliers s ORDER BY s.name ASC`).all();
      headers = ['Supplier Name', 'Contact', 'GSTIN', 'Total Billed', 'Total Paid', 'Balance Owed'];
      data = rows.map(r => [
        r.name, r.contact, r.gstin, r.total_bill_amount, r.total_amount_paid, Math.max(0, r.total_bill_amount - r.total_amount_paid)
      ]);
    } else {
      throw new Error("Unknown module for export");
    }

    const { filePath } = await dialog.showSaveDialog(mainWindow, {
      title: 'Save Excel Export',
      defaultPath: path.join(app.getPath('documents'), defaultFilename),
      filters: [{ name: 'Excel Files', extensions: ['xlsx'] }]
    });

    if (filePath) {
      const xlsx = getXlsx();
      const safeData = data.map(row => row.map(sanitizeSpreadsheetCell));
      const worksheet = xlsx.utils.aoa_to_sheet([headers, ...safeData]);
      const workbook = xlsx.utils.book_new();
      xlsx.utils.book_append_sheet(workbook, worksheet, "Export");
      xlsx.writeFile(workbook, filePath);
      
      return { success: true, filePath };
    } else {
      return { success: false, cancelled: true };
    }
  } catch (error) {
    return { success: false, error: error.message };
  }
});
