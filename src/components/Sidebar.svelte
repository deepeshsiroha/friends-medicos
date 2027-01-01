<script lang="ts">
  import { onMount } from 'svelte';
  import { activeTab, sidebarCollapsed, lowStockItems, nearExpiryItems } from '../store';

  let darkTheme = false;
  $: alertCount = $lowStockItems.length + $nearExpiryItems.length;

  onMount(() => {
    const savedTheme = localStorage.getItem('theme') || 'light';
    darkTheme = savedTheme === 'dark';
    document.body.classList.toggle('dark-theme', darkTheme);

    const savedCollapsed = localStorage.getItem('sidebarCollapsed') === 'true';
    sidebarCollapsed.set(savedCollapsed);
  });

  function toggleTheme(event: Event) {
    const target = event.target as HTMLInputElement;
    darkTheme = target.checked;
    document.body.classList.toggle('dark-theme', darkTheme);
    localStorage.setItem('theme', darkTheme ? 'dark' : 'light');
  }

  function openTab(tabName: string) {
    activeTab.set(tabName);

    if (tabName === 'billing') {
      ipcRenderer.send('get-bills');
      ipcRenderer.send('get-inventory');
    }
    if (tabName === 'inventory') ipcRenderer.send('get-inventory');
    // AnalyticsTab fetches its active year/month on mount to avoid running all analytics queries twice
    if (tabName === 'customers') ipcRenderer.send('get-customers');
    if (tabName === 'suppliers') ipcRenderer.send('get-suppliers');
    if (tabName === 'expenses') ipcRenderer.send('get-expenses');
  }
</script>

<aside class="sidebar" class:collapsed={$sidebarCollapsed} id="sidebar-drawer">
  <div class="sidebar-header">
    <div class="sidebar-logo">
      <div class="brand-mark" aria-hidden="true">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">
          <path d="M22 12h-4l-3 9L9 3l-3 9H2" />
        </svg>
      </div>
      <div class="sidebar-logo-text">Friends <span>Medicos</span></div>
    </div>
  </div>

  <nav class="sidebar-menu" aria-label="Main navigation">
    <div class="sidebar-section-title">Operations</div>
    <button type="button" class="sidebar-btn" class:active={$activeTab === 'billing'} on:click={() => openTab('billing')} title="Sales POS / Billing">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <rect x="4" y="2" width="16" height="20" rx="2" />
        <line x1="8" y1="6" x2="16" y2="6" />
        <line x1="8" y1="10" x2="16" y2="10" />
        <line x1="8" y1="14" x2="16" y2="14" />
        <line x1="8" y1="18" x2="12" y2="18" />
      </svg>
      <span class="sidebar-btn-label">Sales POS / Billing</span>
    </button>

    <button type="button" class="sidebar-btn" class:active={$activeTab === 'inventory'} on:click={() => openTab('inventory')} title="Stock Inventory">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
        <polyline points="3.27 6.96 12 12.01 20.73 6.96" />
        <line x1="12" y1="22.08" x2="12" y2="12" />
      </svg>
      <span class="sidebar-btn-label">Stock Inventory</span>
    </button>

    <button type="button" class="sidebar-btn" class:active={$activeTab === 'alerts'} on:click={() => openTab('alerts')} title="Alerts & Warnings">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
        <line x1="12" y1="9" x2="12" y2="13" />
        <line x1="12" y1="17" x2="12.01" y2="17" />
      </svg>
      <span class="sidebar-btn-label">Alerts & Warnings</span>
      {#if alertCount > 0}
        <span class="sidebar-badge">{alertCount}</span>
      {/if}
    </button>

    <div class="sidebar-section-title">Business</div>
    <button type="button" class="sidebar-btn" id="analytics-sidebar-btn" class:active={$activeTab === 'analytics'} on:click={() => openTab('analytics')} title="Analytics Dashboard">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <line x1="18" y1="20" x2="18" y2="10" />
        <line x1="12" y1="20" x2="12" y2="4" />
        <line x1="6" y1="20" x2="6" y2="14" />
      </svg>
      <span class="sidebar-btn-label">Analytics Dashboard</span>
    </button>

    <button type="button" class="sidebar-btn" class:active={$activeTab === 'suppliers'} on:click={() => openTab('suppliers')} title="Suppliers Ledger">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
        <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
      </svg>
      <span class="sidebar-btn-label">Suppliers Ledger</span>
    </button>

    <button type="button" class="sidebar-btn" class:active={$activeTab === 'customers'} on:click={() => openTab('customers')} title="Customers CRM">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
        <path d="M16 3.13a4 4 0 0 1 0 7.75" />
      </svg>
      <span class="sidebar-btn-label">Customers CRM</span>
    </button>

    <button type="button" class="sidebar-btn" class:active={$activeTab === 'expenses'} on:click={() => openTab('expenses')} title="Daily Expenses">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <line x1="12" y1="1" x2="12" y2="23" />
        <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
      </svg>
      <span class="sidebar-btn-label">Daily Expenses</span>
    </button>

    <div class="sidebar-section-title">System</div>
    <button type="button" class="sidebar-btn" class:active={$activeTab === 'settings'} on:click={() => openTab('settings')} title="App Settings">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <circle cx="12" cy="12" r="3" />
        <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
      </svg>
      <span class="sidebar-btn-label">App Settings</span>
    </button>
  </nav>

  <div class="sidebar-footer">
    <div class="theme-toggle-container">
      <span class="theme-toggle-label">Dark Theme</span>
      <label class="theme-toggle-switch" title="Toggle Dark Theme">
        <input type="checkbox" id="theme-toggle-chk" checked={darkTheme} on:change={toggleTheme}>
        <span class="theme-slider"></span>
      </label>
    </div>
  </div>
</aside>
