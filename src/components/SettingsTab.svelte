<script lang="ts">
  import { currentSettings, showToast } from '../store';

  let pharmacyName = '';
  let pharmacyAddress = '';
  let pharmacyContact = '';
  let pharmacyGstin = '';
  let pharmacyLicense = '';
  let autoDeleteExpired = false;
  let lowStockThreshold = '10';
  let expiryDaysThreshold = '90';

  $: {
    pharmacyName = $currentSettings.pharmacy_name || '';
    pharmacyAddress = $currentSettings.pharmacy_address || '';
    pharmacyContact = $currentSettings.pharmacy_contact || '';
    pharmacyGstin = $currentSettings.pharmacy_gstin || '';
    pharmacyLicense = $currentSettings.pharmacy_license || '';
    autoDeleteExpired = $currentSettings.auto_delete_expired === 'true';
    lowStockThreshold = $currentSettings.low_stock_threshold || '10';
    expiryDaysThreshold = $currentSettings.expiry_days_threshold || '90';
  }

  function submitSettings() {
    const parsedLowStock = Math.max(0, parseInt(String(lowStockThreshold), 10) || 0);
    const parsedExpiryDays = Math.max(0, parseInt(String(expiryDaysThreshold), 10) || 0);

    // Only persist editable inventory & alert settings; never overwrite read-only pharmacy/legal fields
    const config = {
      auto_delete_expired: autoDeleteExpired ? 'true' : 'false',
      low_stock_threshold: String(parsedLowStock),
      expiry_days_threshold: String(parsedExpiryDays)
    };

    ipcRenderer.send('save-settings', config);
    showToast("Settings saved successfully.");
  }
</script>

<div id="settings-tab" class="tab-content active">
    <div class="card" style="max-width: 640px; margin: 8px auto 24px; padding: 26px;">
        <header style="display: flex; justify-content: space-between; align-items: center; gap: 12px;">
            <div>
              <h2 style="margin: 0; font-size: 18px;">App Configuration</h2>
              <p class="subtitle">Pharmacy & legal details are locked. Only inventory and alert thresholds can be edited.</p>
            </div>
        </header>
        <span class="section-label" style="display: inline-flex; align-items: center; gap: 6px;">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
          Pharmacy Information (Read-Only)
        </span>
        <div class="form-group">
            <label for="set-pharmacy-name">Pharmacy Name</label>
            <input type="text" id="set-pharmacy-name" placeholder="e.g. Friends Medicos" bind:value={pharmacyName} disabled>
        </div>
        <div class="form-group">
            <label for="set-pharmacy-address">Pharmacy Address</label>
            <input type="text" id="set-pharmacy-address" placeholder="e.g. Main Bazar, Narnaul, 123001 (Haryana)" bind:value={pharmacyAddress} disabled>
        </div>
        <div class="form-group">
            <label for="set-pharmacy-contact">Contact Number</label>
            <input type="text" id="set-pharmacy-contact" placeholder="e.g. +91 9999999999" bind:value={pharmacyContact} disabled>
        </div>

        <div style="border-top: 1px solid var(--border); margin: 14px 0 6px;"></div>
        <span class="section-label" style="display: inline-flex; align-items: center; gap: 6px;">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
          Legal Information (Read-Only)
        </span>
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px;">
          <div class="form-group">
              <label for="set-pharmacy-license">Drug License No (DL)</label>
              <input type="text" id="set-pharmacy-license" placeholder="e.g. DL-12345-A" bind:value={pharmacyLicense} disabled>
          </div>
          <div class="form-group">
              <label for="set-pharmacy-gstin">GSTIN Number</label>
              <input type="text" id="set-pharmacy-gstin" placeholder="e.g. 06AAAAA0000A1Z5" bind:value={pharmacyGstin} disabled>
          </div>
        </div>

        <div style="border-top: 1px solid var(--border); margin: 14px 0 6px;"></div>
        <span class="section-label">Inventory & Alerts Settings</span>
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px;">
          <div class="form-group">
              <label for="set-low-stock">Low Stock Warning (Qty)</label>
              <input type="number" id="set-low-stock" min="0" placeholder="10" bind:value={lowStockThreshold}>
              <div style="font-size: 11px; color: var(--text-muted); margin-top: 4px;">Batches below this count trigger alerts.</div>
          </div>
          <div class="form-group">
              <label for="set-expiry-days">Near Expiry Warning (Days)</label>
              <input type="number" id="set-expiry-days" min="0" placeholder="90" bind:value={expiryDaysThreshold}>
              <div style="font-size: 11px; color: var(--text-muted); margin-top: 4px;">Flag batches expiring within this window.</div>
          </div>
        </div>
        <div class="form-group" style="display: flex; align-items: center; gap: 10px; padding: 11px 12px; border-radius: var(--radius-sm); background: var(--surface-bg); border: 1px solid var(--border); margin-top: 6px; margin-bottom: 18px;">
            <input type="checkbox" id="set-auto-delete-expired" bind:checked={autoDeleteExpired} style="width: 16px; height: 16px; cursor: pointer; margin: 0;">
            <label for="set-auto-delete-expired" style="cursor: pointer; margin: 0; font-weight: 500; font-size: 13px; color: var(--text);">
                Auto-delete stock batches expired for more than 3 months
            </label>
        </div>

        <button class="btn-primary" on:click={submitSettings} style="width: 100%; padding: 11px 16px;">
          Save Configuration Settings
        </button>
    </div>
</div>
