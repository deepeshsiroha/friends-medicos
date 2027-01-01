<script lang="ts">
  import { activeTab, sidebarCollapsed, currentSettings, lowStockItems, nearExpiryItems } from '../store';

  const TAB_TITLES: Record<string, string> = {
    billing: 'Sales POS & Billing',
    inventory: 'Stock Inventory',
    analytics: 'Analytics Dashboard',
    suppliers: 'Suppliers Ledger',
    customers: 'Customers CRM',
    expenses: 'Daily Expenses',
    alerts: 'Alerts & Warnings',
    settings: 'App Settings'
  };

  $: totalAlerts = $lowStockItems.length + $nearExpiryItems.length;
  $: currentLabel = TAB_TITLES[$activeTab] || 'Pharmacy Suite';

  function toggleSidebar() {
    sidebarCollapsed.update(v => {
      const next = !v;
      localStorage.setItem('sidebarCollapsed', String(next));
      return next;
    });
  }
</script>

<div class="top-app-bar">
  <div class="top-bar-left">
    <button
      type="button"
      class="drawer-toggle-btn"
      id="drawer-toggle"
      aria-label={$sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
      title={$sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
      on:click={toggleSidebar}
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <rect x="3" y="3" width="18" height="18" rx="2" />
        <line x1="9" y1="3" x2="9" y2="21" />
      </svg>
    </button>
    <div style="display: flex; align-items: baseline; gap: 10px; min-width: 0;">
      <h1 id="app-title-header" style="margin: 0; font-size: 16px; color: var(--primary); font-weight: 700; white-space: nowrap;">
        {$currentSettings.pharmacy_name ?? 'Friends Medicos'}
      </h1>
      <span style="color: var(--border-strong); font-size: 14px;">/</span>
      <span style="font-size: 14px; font-weight: 600; color: var(--text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
        {currentLabel}
      </span>
    </div>
  </div>

  <div class="top-bar-right">
    {#if totalAlerts > 0 && $activeTab !== 'alerts'}
      <button type="button" class="top-bar-alert-pill" on:click={() => activeTab.set('alerts')}>
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
          <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
          <line x1="12" y1="9" x2="12" y2="13" />
          <line x1="12" y1="17" x2="12.01" y2="17" />
        </svg>
        {totalAlerts} alert{totalAlerts === 1 ? '' : 's'}
      </button>
    {/if}
    {#if $currentSettings.pharmacy_license}
      <span class="top-bar-pharmacy-pill">DL: {$currentSettings.pharmacy_license}</span>
    {/if}
  </div>
</div>
