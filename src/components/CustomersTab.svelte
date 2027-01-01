<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import { activeTab, formatINR } from '../store';

  let customers: any[] = [];
  let searchQuery = '';
  let unsubscribes: (() => void)[] = [];

  const handleCustomersData = (event, res) => {
    if (res.success) {
      customers = res.rows || [];
    }
  };

  let unsubCustomers: (() => void);

  onMount(() => {
    unsubCustomers = ipcRenderer.on('customers-data', handleCustomersData);
    ipcRenderer.send('get-customers');
  });

  onDestroy(() => {
    if (unsubCustomers) unsubCustomers();
  });

  $: filteredCustomers = customers.filter(c => {
    if (!searchQuery) return true;
    const term = searchQuery.toLowerCase();
    return (c.name || '').toLowerCase().includes(term) || (c.mobile || '').toLowerCase().includes(term);
  });

  function formatDate(dateStr: string) {
    if (!dateStr) return '--';
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric' });
  }
</script>

<div id="customers-tab" class="tab-content {$activeTab === 'customers' ? 'active' : ''}">
  <div class="header-container">
    <div>
      <h2>Customer CRM Database</h2>
      <p class="subtitle">Track your patient retention and total sales per customer.</p>
    </div>
    <div style="display: flex; gap: 10px; align-items: center;">
      <input type="text" placeholder="Search Name or Mobile..." bind:value={searchQuery} style="margin: 0; width: 260px;">
    </div>
  </div>

  <div class="card" style="padding: 16px;">
    {#if filteredCustomers.length === 0}
      <div class="empty-state-box">
        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
        <div class="empty-state-title">No customers found</div>
        <div class="empty-state-hint">Generated invoices automatically build your customer CRM here.</div>
      </div>
    {:else}
      <div class="table-wrap" style="max-height: calc(100vh - 205px);">
        <table>
          <thead>
            <tr>
              <th>Mobile Number</th>
              <th>Customer Name</th>
              <th style="text-align: center;">Total Visits (Bills)</th>
              <th style="text-align: right;">Total Lifetime Spend</th>
              <th>First Visit</th>
              <th>Last Visit</th>
            </tr>
          </thead>
          <tbody>
            {#each filteredCustomers as cust}
              <tr>
                <td class="num" style="font-weight: 500; white-space: nowrap;">{cust.mobile}</td>
                <td>
                  <div style="display: inline-flex; align-items: center; gap: 9px;">
                    <span class="customer-avatar">{(cust.name || '?').trim().charAt(0).toUpperCase()}</span>
                    <span style="font-weight: 600; color: var(--text);">{cust.name || '--'}</span>
                  </div>
                </td>
                <td class="num" style="text-align: center;">{cust.total_visits}</td>
                <td class="num" style="text-align: right; font-weight: 700;">{formatINR(cust.total_spent)}</td>
                <td class="num" style="color: var(--text-muted);">{formatDate(cust.created_at)}</td>
                <td class="num" style="color: var(--text-muted);">{formatDate(cust.last_visit)}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {/if}
  </div>
</div>

<style>
  .customer-avatar {
    width: 24px;
    height: 24px;
    border-radius: 50%;
    background: var(--primary-soft);
    color: var(--primary);
    font-size: 11px;
    font-weight: 700;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }
</style>
