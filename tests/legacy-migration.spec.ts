import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import { _electron as electron, ElectronApplication, Page } from 'playwright';
import { test, expect } from '@playwright/test';

test.describe('Legacy Client Dataset Compatibility', () => {
  let electronApp: ElectronApplication;
  let page: Page;
  let tempRoot: string;
  let tempUserData: string;
  let tempDocs: string;
  let dbPath: string;

  test.beforeAll(async () => {
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'friendsmedicos-legacy-'));
    tempUserData = path.join(tempRoot, 'userData');
    tempDocs = path.join(tempRoot, 'documents');
    fs.mkdirSync(tempUserData, { recursive: true });
    fs.mkdirSync(tempDocs, { recursive: true });
    dbPath = path.join(tempUserData, 'friendsmedicos_data.db');

    // Seed a pre-update client database using Electron's Node ABI
    const sqlitePath = path.resolve(process.cwd(), 'node_modules', 'better-sqlite3');
    const seedScript = `
      const Database = require(process.env.SQLITE_MODULE_PATH);
      const db = new Database(process.env.SEED_DB_PATH);
      const todayIST = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
      db.exec(\`
        CREATE TABLE customers (mobile TEXT PRIMARY KEY, name TEXT, total_visits INTEGER DEFAULT 1, total_spent REAL DEFAULT 0, created_at DATETIME DEFAULT CURRENT_TIMESTAMP, last_visit DATETIME DEFAULT CURRENT_TIMESTAMP);
        CREATE TABLE inventory (id INTEGER PRIMARY KEY AUTOINCREMENT, item_name TEXT NOT NULL, batch_no TEXT, pharmacy_name TEXT, received_date TEXT, received_qty INTEGER, expiry_date TEXT, issued_qty INTEGER DEFAULT 0, remaining_qty INTEGER, remarks TEXT);
        CREATE TABLE suppliers (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, contact TEXT, gstin TEXT, balance REAL DEFAULT 0, created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
        CREATE TABLE expenses (id INTEGER PRIMARY KEY AUTOINCREMENT, expense_date TEXT NOT NULL, category TEXT NOT NULL, amount REAL NOT NULL, description TEXT, payment_method TEXT, created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
        CREATE TABLE supplier_bills (id INTEGER PRIMARY KEY AUTOINCREMENT, supplier_id INTEGER NOT NULL, bill_date TEXT NOT NULL, bill_amount REAL NOT NULL, amount_paid REAL DEFAULT 0, status TEXT DEFAULT 'Pending', remarks TEXT, created_at DATETIME DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY(supplier_id) REFERENCES suppliers(id));
        CREATE TABLE inventory_issues (id INTEGER PRIMARY KEY AUTOINCREMENT, inventory_id INTEGER, item_name TEXT, issued_to_mobile TEXT, issued_to_name TEXT, issued_qty INTEGER, issue_date DATETIME DEFAULT CURRENT_TIMESTAMP);
        CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);
        CREATE TABLE bills (id INTEGER PRIMARY KEY AUTOINCREMENT, consultation_id INTEGER, patient_mobile TEXT NOT NULL, patient_name TEXT NOT NULL, subtotal REAL NOT NULL, discount REAL DEFAULT 0, total REAL NOT NULL, payment_method TEXT, payment_status TEXT, remarks TEXT, bill_date TEXT);
        CREATE TABLE bill_items (id INTEGER PRIMARY KEY AUTOINCREMENT, bill_id INTEGER NOT NULL, item_name TEXT NOT NULL, qty INTEGER NOT NULL, unit_price REAL NOT NULL, total REAL NOT NULL, inventory_id INTEGER, FOREIGN KEY(bill_id) REFERENCES bills(id) ON DELETE CASCADE);

        INSERT INTO settings VALUES ('pharmacy_name', 'Legacy Pharma Store');
        INSERT INTO settings VALUES ('pharmacy_address', 'Old Bazaar');
        INSERT INTO settings VALUES ('pharmacy_contact', '+919876543210');
        INSERT INTO settings VALUES ('pharmacy_gstin', '06TESTG0000A1Z5');
        INSERT INTO settings VALUES ('pharmacy_license', 'DL-OLD-99');

        INSERT INTO inventory (item_name, batch_no, pharmacy_name, received_date, received_qty, expiry_date, issued_qty, remaining_qty, remarks)
          VALUES ('Old Med A', 'OLD1', 'Legacy Dist', '15/08/2026', 50, '2028-08-15', 2, 48, 'legacy note');
        INSERT INTO suppliers (name, contact, gstin, balance) VALUES ('Legacy Dist', '9999999999', '06SUPP', -300);
        INSERT INTO supplier_bills (supplier_id, bill_date, bill_amount, amount_paid, status, remarks) VALUES (1, '2026-08-01', 500, 200, 'Partial', 'INV-OLD');
        INSERT INTO customers (mobile, name, total_visits, total_spent) VALUES ('+919811111111', 'Old Customer', 2, 200);
        INSERT INTO bills (consultation_id, patient_mobile, patient_name, subtotal, discount, total, payment_method, payment_status, remarks, bill_date)
          VALUES (42, '+919811111111', 'Old Customer', 100, 0, 100, 'UPI / GPay', 'Paid', 'old bill 1', '\${todayIST} 10:00:00');
        INSERT INTO bills (consultation_id, patient_mobile, patient_name, subtotal, discount, total, payment_method, payment_status, remarks, bill_date)
          VALUES (43, '+919811111111', 'Old Customer', 100, 0, 100, 'Cash', 'Paid', 'old bill 2', '\${todayIST} 11:00:00');
        INSERT INTO bill_items (bill_id, item_name, qty, unit_price, total, inventory_id) VALUES (1, 'Old Med A', 1, 100, 100, 1);
        INSERT INTO bill_items (bill_id, item_name, qty, unit_price, total, inventory_id) VALUES (2, 'Old Med A', 1, 100, 100, 1);
        INSERT INTO inventory_issues (inventory_id, item_name, issued_to_mobile, issued_to_name, issued_qty) VALUES (1, 'Old Med A', '+919811111111', 'Old Customer', 1);
        INSERT INTO inventory_issues (inventory_id, item_name, issued_to_mobile, issued_to_name, issued_qty) VALUES (1, 'Old Med A', '+919811111111', 'Old Customer', 1);
        INSERT INTO expenses (expense_date, category, amount, description, payment_method) VALUES ('\${todayIST}', 'Tea/Coffee', 25, 'Old exp', 'Cash');
      \`);
      db.close();
    `;
    const seedFile = path.join(tempRoot, 'seed.js');
    fs.writeFileSync(seedFile, seedScript);
    execFileSync(require('electron') as unknown as string, [seedFile], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', SEED_DB_PATH: dbPath, SQLITE_MODULE_PATH: sqlitePath }
    });

    electronApp = await electron.launch({
      args: ['main.js'],
      env: {
        ...process.env,
        NODE_ENV: 'test',
        FRIENDSMEDICOS_TEST_USER_DATA: tempUserData,
        FRIENDSMEDICOS_TEST_DOCS: tempDocs
      }
    });
    page = await electronApp.firstWindow();
    await page.waitForSelector('.top-app-bar', { timeout: 15000 });
  });

  test.afterAll(async () => {
    if (electronApp) {
      await electronApp.close();
    }
    if (tempRoot && fs.existsSync(tempRoot)) {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  test('Preserves existing settings and renders legacy inventory dates', async () => {
    await expect(page.locator('#app-title-header')).toHaveText('Legacy Pharma Store');

    await page.locator('#drawer-toggle').click();
    await page.locator('button.sidebar-btn', { hasText: 'App Settings' }).click();
    await expect(page.locator('#set-pharmacy-license')).toHaveValue('DL-OLD-99');
    await expect(page.locator('#set-pharmacy-license')).toBeDisabled();

    // Saving alert settings must never overwrite read-only pharmacy/legal fields
    await page.fill('#set-low-stock', '15');
    await page.locator('button', { hasText: 'Save Configuration Settings' }).click();
    await expect(page.locator('#set-pharmacy-license')).toHaveValue('DL-OLD-99');
    await expect(page.locator('#app-title-header')).toHaveText('Legacy Pharma Store');
    await expect(page.locator('#set-low-stock')).toHaveValue('15');

    await page.locator('#drawer-toggle').click();
    await page.locator('button.sidebar-btn', { hasText: 'Stock Inventory' }).click();
    const row = page.locator('#inventory-table tr', { hasText: 'Old Med A' });
    await expect(row).toContainText('15/08/2026');

    await row.locator('.action-link', { hasText: 'Edit' }).click();
    await expect(page.locator('#edit-stock-received-date')).toHaveValue('2026-08-15');
    await page.locator('#edit-stock-modal button', { hasText: 'Cancel' }).click();
  });

  test('Counts legacy UPI / GPay sales and keeps supplier ledger consistent', async () => {
    await page.locator('#drawer-toggle').click();
    await page.locator('button.sidebar-btn', { hasText: 'Analytics Dashboard' }).click();
    await expect(page.locator('#analytics-tab .kpi-grid').first()).toContainText('UPI: ₹100.00');
    await expect(page.locator('#analytics-tab .kpi-grid').first()).toContainText('Cash: ₹100.00');
    await expect(page.locator('#analytics-tab .kpi-grid').first()).toContainText('Card: ₹0.00');

    await page.locator('#drawer-toggle').click();
    await page.locator('button.sidebar-btn', { hasText: 'Suppliers Ledger' }).click();
    const supRow = page.locator('#suppliers-tab tr', { hasText: 'Legacy Dist' });
    await expect(supRow).toContainText('₹300.00');
    await supRow.locator('button', { hasText: 'View Ledger' }).click();
    const ledgerModal = page.locator('.modal-card', { hasText: 'Total Outstanding' });
    await expect(ledgerModal).toContainText('₹300.00');
    await expect(ledgerModal).toContainText('You owe supplier');
    await ledgerModal.locator('button', { hasText: 'Close Ledger' }).click();
  });

  test('Migrates schema cleanly and deleting one legacy bill keeps the other issue row', async () => {
    await page.locator('#drawer-toggle').click();
    await page.locator('button.sidebar-btn', { hasText: 'Sales POS' }).click();
    await page.locator('.btn-sub-tab', { hasText: 'Billing History' }).click();

    page.once('dialog', d => d.accept());
    const firstBillRow = page.locator('#billing-history-table-body tr', { hasText: 'INV-1' });
    await firstBillRow.locator('.delete-row-btn').click();
    await expect(firstBillRow).toBeHidden({ timeout: 10000 });

    const sqlitePath = path.resolve(process.cwd(), 'node_modules', 'better-sqlite3');
    const verifyScript = `
      const Database = require(process.env.SQLITE_MODULE_PATH);
      const db = new Database(process.env.SEED_DB_PATH, { readonly: true });
      const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r => r.name);
      const invCols = db.prepare('PRAGMA table_info(inventory)').all().map(r => r.name);
      const biCols = db.prepare('PRAGMA table_info(bill_items)').all().map(r => r.name);
      const iiCols = db.prepare('PRAGMA table_info(inventory_issues)').all().map(r => r.name);
      const issueCount = db.prepare('SELECT COUNT(*) as c FROM inventory_issues').get().c;
      console.log(JSON.stringify({
        hasSupplierTx: tables.includes('supplier_transactions'),
        hasSellingPrice: invCols.includes('selling_price'),
        hasBuyingPrice: biCols.includes('buying_price'),
        hasBillId: iiCols.includes('bill_id'),
        remainingIssues: issueCount
      }));
      db.close();
    `;
    const verifyFile = path.join(tempRoot, 'verify.js');
    fs.writeFileSync(verifyFile, verifyScript);
    const out = execFileSync(require('electron') as unknown as string, [verifyFile], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', SEED_DB_PATH: dbPath, SQLITE_MODULE_PATH: sqlitePath }
    }).toString().trim();
    const result = JSON.parse(out);

    expect(result.hasSupplierTx).toBe(true);
    expect(result.hasSellingPrice).toBe(true);
    expect(result.hasBuyingPrice).toBe(true);
    expect(result.hasBillId).toBe(true);
    expect(result.remainingIssues).toBe(1);

    // Verify automatic pre-migration backup was created with the untouched legacy schema
    const backupsDir = path.join(tempUserData, 'backups');
    expect(fs.existsSync(backupsDir)).toBe(true);
    const backupFiles = fs.readdirSync(backupsDir).filter(f => f.startsWith('friendsmedicos_data_v') && f.endsWith('.db'));
    expect(backupFiles).toHaveLength(1);
    const dailyBackups = fs.readdirSync(backupsDir).filter(f => f.startsWith('friendsmedicos_data_daily_') && f.endsWith('.db'));
    expect(dailyBackups).toHaveLength(1);
    const backupDbPath = path.join(backupsDir, backupFiles[0]);
    const checkBackupScript = `
      const Database = require(process.env.SQLITE_MODULE_PATH);
      const db = new Database(process.env.BACKUP_DB_PATH, { readonly: true });
      const invCols = db.prepare('PRAGMA table_info(inventory)').all().map(r => r.name);
      console.log(JSON.stringify({ hasSellingPrice: invCols.includes('selling_price') }));
      db.close();
    `;
    const checkBackupFile = path.join(tempRoot, 'check-backup.js');
    fs.writeFileSync(checkBackupFile, checkBackupScript);
    const backupOut = execFileSync(require('electron') as unknown as string, [checkBackupFile], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', BACKUP_DB_PATH: backupDbPath, SQLITE_MODULE_PATH: sqlitePath }
    }).toString().trim();
    expect(JSON.parse(backupOut).hasSellingPrice).toBe(false);
  });
});
