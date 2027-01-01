<script lang="ts">
  import { lowStockItems, nearExpiryItems, activeTab } from '../store';

  // Format date helper
  function formatDate(dateString: string) {
    if (!dateString) return '--';
    const d = new Date(dateString);
    return d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric' });
  }
</script>

<div id="alerts-tab" class="tab-content {$activeTab === 'alerts' ? 'active' : ''}">
  <div class="header-container">
    <div>
      <h2>Actionable Alerts & Warnings</h2>
      <p class="subtitle">Manage stock batches that require immediate attention.</p>
    </div>
  </div>

  <div style="display: grid; grid-template-columns: 1fr; gap: 18px;">
    
    <!-- Low Stock Items Table -->
    <div class="card" style="padding: 18px;">
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px;">
        <h3 style="margin: 0; font-size: 15px; display: flex; align-items: center; gap: 8px;">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--warn)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
          Low Stock Items
          <span class="badge-warning num">{$lowStockItems.length}</span>
        </h3>
      </div>
      {#if $lowStockItems.length === 0}
        <div class="empty-state-box">
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="var(--success)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
          <div class="empty-state-title">All stock levels are healthy</div>
          <div class="empty-state-hint">No items are currently below your low stock threshold.</div>
        </div>
      {:else}
        <div class="table-wrap" style="max-height: 320px;">
          <table>
            <thead>
              <tr>
                <th>Item Name</th>
                <th>Category</th>
                <th>Supplier</th>
                <th style="text-align: right; width: 140px;">Remaining Qty</th>
              </tr>
            </thead>
            <tbody>
              {#each $lowStockItems as item}
                <tr>
                  <td><strong>{item.item_name}</strong></td>
                  <td style="color: var(--text-muted);">{item.category || '--'}</td>
                  <td style="color: var(--text-muted);">{item.pharmacy_name || '--'}</td>
                  <td style="text-align: right;"><span class="badge-alert num" style="min-width: 30px; justify-content: center;">{item.remaining_qty}</span></td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      {/if}
    </div>

    <!-- Near Expiry Items Table -->
    <div class="card" style="padding: 18px;">
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px;">
        <h3 style="margin: 0; font-size: 15px; display: flex; align-items: center; gap: 8px;">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--danger)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
          Near Expiry / Expired Items
          <span class="badge-alert num">{$nearExpiryItems.length}</span>
        </h3>
      </div>
      {#if $nearExpiryItems.length === 0}
        <div class="empty-state-box">
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="var(--success)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
          <div class="empty-state-title">No expiry alerts</div>
          <div class="empty-state-hint">No stock batches are expired or approaching expiry.</div>
        </div>
      {:else}
        <div class="table-wrap" style="max-height: 320px;">
          <table>
            <thead>
              <tr>
                <th>Item Name</th>
                <th>Batch No.</th>
                <th>Expiry Date</th>
                <th style="text-align: right; width: 140px;">Remaining Qty</th>
              </tr>
            </thead>
            <tbody>
              {#each $nearExpiryItems as item}
                <tr>
                  <td><strong>{item.item_name}</strong></td>
                  <td style="color: var(--text-muted); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px;">{item.batch_no || '--'}</td>
                  <td>
                    <span class={new Date(item.expiry_date) < new Date() ? 'badge-alert num' : 'badge-warning num'}>
                      {formatDate(item.expiry_date)}
                    </span>
                  </td>
                  <td class="num" style="text-align: right; font-weight: 600;">{item.remaining_qty}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      {/if}
    </div>
  </div>
</div>
