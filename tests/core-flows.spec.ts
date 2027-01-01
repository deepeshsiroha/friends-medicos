import fs from 'fs';
import os from 'os';
import path from 'path';
import { _electron as electron, ElectronApplication, Page } from 'playwright';
import { test, expect } from '@playwright/test';

test.describe('Core E2E Workflows', () => {
  let electronApp: ElectronApplication;
  let page: Page;
  let tempRoot: string;
  let tempUserData: string;
  let tempDocs: string;
  const testItemBatch = `BATCH-${Math.floor(Math.random() * 10000)}`;

  async function navigateToTab(tabText: string, waitForSelector: string) {
    await page.locator('button.sidebar-btn', { hasText: tabText }).click();
    await page.waitForSelector(waitForSelector, { state: 'visible', timeout: 15000 });
  }

  test.beforeAll(async () => {
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'friendsmedicos-e2e-'));
    tempUserData = path.join(tempRoot, 'userData');
    tempDocs = path.join(tempRoot, 'documents');
    fs.mkdirSync(tempUserData, { recursive: true });
    fs.mkdirSync(tempDocs, { recursive: true });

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

  test('Step 1: Add inventory stock item with ISO received date', async () => {
    test.setTimeout(30000);
    await navigateToTab('Stock Inventory', '#inv-item');

    await page.fill('#inv-item', 'Playwright Paracetamol');
    await page.selectOption('#inv-category', 'Syringe');
    await page.fill('#inv-batch', testItemBatch);
    await page.fill('#inv-qty', '100');
    await page.fill('#inv-price', '10');
    await page.fill('#inv-selling', '100');
    await page.fill('#inv-mrp', '120');

    await page.locator('button.btn-add').click();
    await expect(page.locator('#inv-item')).toHaveValue('', { timeout: 10000 });

    const row = page.locator('#inventory-table tr', { hasText: testItemBatch });
    await expect(row).toBeVisible();
    await expect(row).toContainText('Syringe');
  });

  test('Step 2: Edit stock preserves non-legacy category and received date', async () => {
    test.setTimeout(30000);
    const row = page.locator('#inventory-table tr', { hasText: testItemBatch });
    await row.locator('.action-link', { hasText: 'Edit' }).click();

    await expect(page.locator('#edit-stock-modal')).toBeVisible();
    await expect(page.locator('#edit-stock-category')).toHaveValue('Syringe');
    await expect(page.locator('#edit-stock-received-date')).not.toHaveValue('');

    await page.locator('#edit-stock-modal button.btn-primary', { hasText: 'Save Changes' }).click();
    await expect(page.locator('#edit-stock-modal')).toBeHidden();
  });

  test('Step 3: Generate Cash bill, verify cart clears and stock deducts', async () => {
    test.setTimeout(60000);
    await navigateToTab('Sales POS', '#bill-mobile');

    await page.fill('#bill-mobile', '+919999988888');
    await page.fill('#bill-name', 'Playwright Test Patient');

    await page.fill('input[placeholder*="Search stock by name"]', testItemBatch);
    const card = page.locator('.stock-card', { hasText: testItemBatch });
    await expect(card).toBeVisible({ timeout: 5000 });
    await card.click();

    await expect(page.locator('#bill-items-table-body')).toContainText('Playwright Paracetamol');
    await expect(page.locator('#bill-sum-subtotal')).toHaveText('Rs. 100.00');

    // Clicking the same batch increments qty instead of duplicating rows
    await card.click();
    await expect(page.locator('#bill-items-table-body tr')).toHaveCount(1);
    await expect(page.locator('#bill-sum-subtotal')).toHaveText('Rs. 200.00');

    await page.locator('button', { hasText: 'Generate Bill' }).click();
    await expect(page.locator('#bill-mobile')).toHaveValue('', { timeout: 15000 });
  });

  test('Step 4: Generate Card bill and verify Analytics separates Card from UPI', async () => {
    test.setTimeout(60000);
    await page.fill('#bill-mobile', '+919999977777');
    await page.fill('#bill-name', 'Card Test Patient');

    await page.fill('input[placeholder*="Search stock by name"]', testItemBatch);
    await page.locator('.stock-card', { hasText: testItemBatch }).click();
    await page.selectOption('#bill-payment-method', 'Card');
    await page.locator('button', { hasText: 'Generate Bill' }).click();
    await expect(page.locator('#bill-mobile')).toHaveValue('', { timeout: 15000 });

    await navigateToTab('Analytics Dashboard', '#analytics-tab');
    await expect(page.locator('#analytics-tab')).toContainText('Cash: Rs. 200.00');
    await expect(page.locator('#analytics-tab')).toContainText('UPI: Rs. 0.00');
    await expect(page.locator('#analytics-tab')).toContainText('Card: Rs. 100.00');
    // Profit = 300 revenue - (3 * 10 COGS) = 270.00
    await expect(page.locator('#analytics-tab')).toContainText('Rs. 270.00');
  });

  test('Step 5: Verify stock deduction and customer CRM', async () => {
    test.setTimeout(30000);
    await navigateToTab('Stock Inventory', '#stock-table-search');
    await page.fill('#stock-table-search', testItemBatch);
    const row = page.locator('#inventory-table tr', { hasText: testItemBatch });
    await expect(row).toContainText('97');

    await navigateToTab('Customers CRM', 'input[placeholder*="Search Name or Mobile"]');
    await page.fill('input[placeholder*="Search Name or Mobile"]', '9999988888');
    const customerRow = page.locator('tr', { hasText: 'Playwright Test Patient' });
    await expect(customerRow).toBeVisible();
    await expect(customerRow).toContainText('Rs. 200.00');
  });

  test('Step 6: Suppliers ledger add/pay bill stays in sync with table', async () => {
    test.setTimeout(30000);
    await navigateToTab('Suppliers Ledger', 'button:has-text("+ Add Supplier")');

    await page.locator('button', { hasText: '+ Add Supplier' }).click();
    const modal = page.locator('.modal-card', { hasText: 'Add Supplier' });
    await modal.locator('input').nth(0).fill('Acme Pharma');
    await modal.locator('input').nth(1).fill('9876543210');
    await modal.locator('button', { hasText: 'Save' }).click();

    const supRow = page.locator('#suppliers-tab tr', { hasText: 'Acme Pharma' });
    await expect(supRow).toBeVisible({ timeout: 10000 });
    await supRow.locator('button', { hasText: 'View Ledger' }).click();

    await page.locator('button', { hasText: '+ Add Bill' }).click();
    const billModal = page.locator('.modal-card', { hasText: 'Add Bill for Acme Pharma' });
    await billModal.locator('input[type="number"]').nth(0).fill('500');
    await billModal.locator('input[type="number"]').nth(1).fill('100');
    await billModal.locator('button', { hasText: 'Save Bill' }).click();

    const ledgerModal = page.locator('.modal-card', { hasText: 'Total Outstanding' });
    await expect(ledgerModal).toContainText('Rs. 400.00');
    await expect(ledgerModal).toContainText('You owe supplier');

    await ledgerModal.locator('button', { hasText: 'Pay' }).click();
    const payModal = page.locator('.modal-card', { hasText: 'Pay Bill' });
    await payModal.locator('input[type="number"]').fill('150');
    await payModal.locator('button', { hasText: 'Submit Payment' }).click();

    await expect(ledgerModal).toContainText('Rs. 250.00');
    await ledgerModal.locator('button', { hasText: 'Close Ledger' }).click();
    await expect(supRow).toContainText('Rs. 250.00');
  });

  test('Step 7: Daily Expenses shows Export Excel and saves expense', async () => {
    test.setTimeout(30000);
    await navigateToTab('Daily Expenses', 'input[type="date"]');
    await expect(page.locator('button', { hasText: 'Export Excel' })).toBeVisible();

    await page.fill('input[placeholder*="e.g. 50"]', '123');
    await page.fill('input[placeholder*="e.g. Morning tea"]', 'Playwright Test Expense');
    await page.locator('button', { hasText: 'Save Expense' }).click();

    const row = page.locator('tr', { hasText: 'Playwright Test Expense' });
    await expect(row).toBeVisible({ timeout: 10000 });
    await expect(page.locator('body')).toContainText('Rs. 123.00');

    // Verify monthly profit reflects revenue (300) - COGS (30) - expense (123) = 147.00
    await navigateToTab('Analytics Dashboard', '#monthly-profit-section');
    await expect(page.locator('#analytics-tab .kpi-grid').first()).toContainText("THIS MONTH'S PROFIT");
    await expect(page.locator('#monthly-profit-table-body')).toContainText('Rs. 300.00');
    await expect(page.locator('#monthly-profit-table-body')).toContainText('Rs. 30.00');
    await expect(page.locator('#monthly-profit-table-body')).toContainText('Rs. 123.00');
    await expect(page.locator('#monthly-profit-table-body')).toContainText('Rs. 147.00');

    // Verify Year/Month selector updates Monthly Summary
    const selectedSection = page.locator('#selected-month-section');
    await expect(selectedSection).toContainText('Rs. 300.00');
    await expect(selectedSection).toContainText('Rs. 147.00');
    await expect(selectedSection).toContainText('Cash: Rs. 200.00');
    await expect(selectedSection).toContainText('Card: Rs. 100.00');

    // Switch to a month with no sales/expenses and confirm values reset to Rs. 0.00
    const currentMonth = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }).substring(5, 7);
    const otherMonth = currentMonth === '01' ? '02' : '01';
    await page.selectOption('#analytics-month-select', otherMonth);
    await expect(selectedSection).toContainText('Rs. 0.00');
    await expect(selectedSection).not.toContainText('Rs. 147.00');

    // Quick-reset back to current month
    await selectedSection.getByRole('button', { name: 'This Month' }).click();
    await expect(selectedSection).toContainText('Rs. 147.00');
  });

  test('Step 8: Settings locks pharmacy/legal fields and keeps thresholds editable', async () => {
    test.setTimeout(30000);
    await navigateToTab('App Settings', '#set-pharmacy-name');
    await expect(page.locator('#set-pharmacy-name')).toBeDisabled();
    await expect(page.locator('#set-pharmacy-license')).toBeDisabled();
    await expect(page.locator('#set-low-stock')).toBeEnabled();
    await expect(page.locator('#set-expiry-days')).toBeEnabled();
  });

  test('Step 9: Billing History toggle filters Paid and Unpaid bills', async () => {
    test.setTimeout(30000);
    await navigateToTab('Sales POS', '#bill-mobile');

    // Create one Unpaid bill so both Paid and Unpaid exist
    await page.fill('#bill-mobile', '+919999966666');
    await page.fill('#bill-name', 'Unpaid Test Patient');
    await page.fill('input[placeholder*="Search stock by name"]', testItemBatch);
    await page.locator('.stock-card', { hasText: testItemBatch }).click();
    await page.selectOption('#bill-payment-status', 'Unpaid');
    await page.locator('button', { hasText: 'Generate Bill' }).click();
    await expect(page.locator('#bill-mobile')).toHaveValue('', { timeout: 15000 });

    await page.locator('.btn-sub-tab', { hasText: 'Billing History' }).click();
    const tbody = page.locator('#billing-history-table-body');
    const toggle = page.locator('.bill-status-toggle');

    // All shows both Paid and Unpaid
    await expect(tbody).toContainText('Playwright Test Patient');
    await expect(tbody).toContainText('Unpaid Test Patient');

    // Unpaid shows only Unpaid
    await toggle.getByRole('button', { name: 'Unpaid', exact: true }).click();
    await expect(tbody).toContainText('Unpaid Test Patient');
    await expect(tbody).not.toContainText('Playwright Test Patient');

    // Paid shows only Paid
    await toggle.getByRole('button', { name: 'Paid', exact: true }).click();
    await expect(tbody).toContainText('Playwright Test Patient');
    await expect(tbody).not.toContainText('Unpaid Test Patient');

    // Toggling Unpaid bill to Paid while in Unpaid view removes it from Unpaid list
    await toggle.getByRole('button', { name: 'Unpaid', exact: true }).click();
    const unpaidRow = tbody.locator('tr', { hasText: 'Unpaid Test Patient' });
    await expect(unpaidRow).toBeVisible();
    page.once('dialog', d => d.accept());
    await unpaidRow.locator('span', { hasText: 'Unpaid' }).click();
    await expect(tbody).toContainText('No unpaid invoices found.');

    // Filter Billing History by Month & Year
    await toggle.getByRole('button', { name: 'All', exact: true }).click();
    await expect(page.locator('#billing-history-summary')).toContainText('3 bills');
    const currentMonth = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }).substring(5, 7);
    const otherMonth = currentMonth === '01' ? '02' : '01';
    await page.selectOption('#bill-month-select', otherMonth);
    await expect(tbody).toContainText('No invoices generated for');
    await expect(page.locator('#billing-history-summary')).toContainText('0 bills');
    await page.getByRole('button', { name: 'This Month' }).click();
    await expect(tbody).toContainText('Playwright Test Patient');
    await expect(page.locator('#billing-history-summary')).toContainText('Rs. 400.00');
  });

  test('Step 10: Switch payment method and edit bill from Billing History', async () => {
    test.setTimeout(30000);
    const tbody = page.locator('#billing-history-table-body');
    const unpaidRow = tbody.locator('tr', { hasText: 'Unpaid Test Patient' });

    // Switch payment method directly in Billing History row
    const methodSelect = unpaidRow.locator('select.payment-method-select');
    await expect(methodSelect).toHaveValue('Cash');
    await methodSelect.selectOption('UPI');
    await expect(methodSelect).toHaveValue('UPI');

    // Edit bill, change qty from 1 -> 2 and remarks, save update
    await unpaidRow.locator('.action-link', { hasText: 'Edit' }).click();
    await expect(page.locator('#bill-edit-banner')).toBeVisible();
    await expect(page.locator('#bill-payment-method')).toHaveValue('UPI');
    await page.locator('#bill-items-table-body input[type="number"]').first().fill('2');
    await page.fill('#bill-remarks', 'Updated via Edit');
    await page.locator('button', { hasText: 'Update Bill' }).click();
    await expect(page.locator('#bill-edit-banner')).toBeHidden({ timeout: 15000 });

    // Verify updated amount (Rs. 200.00) and remarks in Billing History, plus stock updated (96 -> 95)
    await page.locator('.btn-sub-tab', { hasText: 'Billing History' }).click();
    await expect(unpaidRow).toContainText('Rs. 200.00');
    await expect(unpaidRow).toContainText('Updated via Edit');
    await expect(unpaidRow.locator('select.payment-method-select')).toHaveValue('UPI');

    await navigateToTab('Stock Inventory', '#stock-table-search');
    await page.fill('#stock-table-search', testItemBatch);
    await expect(page.locator('#inventory-table tr', { hasText: testItemBatch })).toContainText('95');

    // Verify Analytics reflects Rs. 100->Rs. 200 UPI bill update (Cash: Rs. 200, UPI: Rs. 200, Card: Rs. 100)
    await navigateToTab('Analytics Dashboard', '#selected-month-section');
    await expect(page.locator('#selected-month-section')).toContainText('UPI: Rs. 200.00');
    await expect(page.locator('#selected-month-section')).toContainText('Cash: Rs. 200.00');
    await expect(page.locator('#selected-month-section')).toContainText('Card: Rs. 100.00');

    // Verify all 5 Revenue Trends range buttons work
    const trends = page.locator('#revenue-trends-section');
    const trendBody = page.locator('#revenue-trends-table-body');
    for (const label of ['7 Days', '1 Month', '3 Months', '6 Months', '12 Months']) {
      await trends.getByRole('button', { name: label, exact: true }).click();
      await expect(trendBody).toContainText('Rs. 500.00');
    }
  });
});
