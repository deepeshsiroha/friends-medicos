<script lang="ts">
  import { onMount } from 'svelte';
  import {
    stockRows,
    issueRows,
    editStockModalData,
    showToast,
    currentSettings,
    INVENTORY_CATEGORIES,
    getTodayIST,
    formatDisplayDate,
    formatINR
  } from '../store';

  let currentSubTab = 'ledger'; // 'ledger' or 'history'

  // Form values
  let invItem = '';
  let invCategory = 'Tablet';
  let invBatch = '';
  let invPharmacy = '';
  let invReceivedDate = '';
  let invQty = '';
  let invPrice = '';
  let invSellingPrice = '';
  let invMrp = '';
  let invExpiry = '';
  let invRemarks = '';

  let stockFilterQuery = '';
  let issueFilterQuery = '';
  let issueStockFilter: 'all' | 'stock' | 'non-stock' = 'all';

  let filterCategory = 'All';
  let filterMaxStock = '';
  let filterExpiryDate = '';

  function resetFilters() {
    filterCategory = 'All';
    filterMaxStock = '';
    filterExpiryDate = '';
  }

  onMount(() => {
    resetReceivedDate();
  });

  function resetReceivedDate() {
    invReceivedDate = getTodayIST();
  }

  function submitNewStock() {
    if (!invItem || !invQty) {
      alert("Complete Item name and Quantity values!");
      return;
    }
    const qtyInt = parseInt(invQty, 10);
    if (isNaN(qtyInt) || qtyInt <= 0) {
      alert("Please enter a valid quantity!");
      return;
    }
    const priceVal = parseFloat(invPrice);
    if (invPrice && (isNaN(priceVal) || priceVal < 0)) {
      alert("Please enter a valid buying price!");
      return;
    }
    const sellVal = parseFloat(invSellingPrice);
    if (invSellingPrice && (isNaN(sellVal) || sellVal < 0)) {
      alert("Please enter a valid selling price!");
      return;
    }
    const mrpVal = parseFloat(invMrp);

    const receivedDateISO = invReceivedDate || getTodayIST();

    ipcRenderer.send('add-stock', {
      item_name: invItem.trim(),
      category: invCategory,
      batch_no: invBatch.trim(),
      pharmacy_name: invPharmacy.trim(),
      received_date: receivedDateISO,
      received_qty: qtyInt,
      unit_price: priceVal || 0.0,
      selling_price: sellVal || 0.0,
      mrp: mrpVal || 0.0,
      expiry_date: invExpiry,
      remarks: invRemarks.trim()
    });

    invItem = '';
    invCategory = 'Tablet';
    invBatch = '';
    invPharmacy = '';
    invQty = '';
    invPrice = '';
    invSellingPrice = '';
    invMrp = '';
    invExpiry = '';
    invRemarks = '';
    resetReceivedDate();
    showToast("New Batch Registered Successfully.");
  }

  function verifyRowDeletion(row: any) {
    const confirmation = confirm(`Are you sure you want to delete the stock entry for "${row.item_name}"? \n\nThis action cannot be undone.`);
    if (confirmation) {
      ipcRenderer.send('delete-stock', row.id);
      showToast("Stock entry deleted successfully.");
    }
  }

  function openEditStockModal(row: any) {
    editStockModalData.set(row);
  }

  function formatDateIST(date: Date) {
    return date.toLocaleDateString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric'
    });
  }

  function formatDateTimeIST(dateVal: string | Date, isIssueDate = false) {
    if (!dateVal) return '--';
    const date = new Date(dateVal);
    
    const dStr = date.toLocaleDateString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric'
    });

    const tStr = date.toLocaleTimeString('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    });

    return isIssueDate ? `${dStr} - ${tStr}` : dStr;
  }

  $: parsedLowStock = parseInt($currentSettings.low_stock_threshold ?? '10', 10);
  $: lowStockLimit = isNaN(parsedLowStock) ? 10 : parsedLowStock;
  $: parsedExpiryDays = parseInt($currentSettings.expiry_days_threshold ?? '90', 10);
  $: expiryWarningDays = isNaN(parsedExpiryDays) ? 90 : parsedExpiryDays;

  const INVENTORY_PAGE_SIZE = 100;
  let inventoryRenderLimit = INVENTORY_PAGE_SIZE;
  let lastStockFilterKey = '';
  $: currentStockFilterKey = `${stockFilterQuery}|${filterCategory}|${filterMaxStock}|${filterExpiryDate}`;
  $: if (currentStockFilterKey !== lastStockFilterKey) {
    lastStockFilterKey = currentStockFilterKey;
    inventoryRenderLimit = INVENTORY_PAGE_SIZE;
  }

  $: stockExpiryClassById = (() => {
    const map: Record<number, '' | 'badge-alert' | 'badge-warning'> = {};
    const nowMs = Date.now();
    for (const row of $stockRows) {
      if (!row.expiry_date) continue;
      const expiryMs = Date.parse(row.expiry_date);
      if (isNaN(expiryMs)) continue;
      const diffDays = Math.ceil((expiryMs - nowMs) / 86400000);
      if (diffDays <= 0) map[row.id] = 'badge-alert';
      else if (diffDays <= expiryWarningDays) map[row.id] = 'badge-warning';
    }
    return map;
  })();

  // Reactive filters
  $: filteredStockRows = $stockRows.filter(row => {
    // 1. Text filter search query
    if (stockFilterQuery) {
      const q = stockFilterQuery.toLowerCase();
      const matchesText = (row.item_name || '').toLowerCase().includes(q) ||
                          (row.batch_no || '').toLowerCase().includes(q) ||
                          (row.pharmacy_name || '').toLowerCase().includes(q) ||
                          (row.remarks || '').toLowerCase().includes(q);
      if (!matchesText) return false;
    }

    // 2. Category filter
    if (filterCategory !== 'All') {
      const rowCategory = row.category || 'Tablet';
      if (rowCategory !== filterCategory) return false;
    }

    // 3. Max stock threshold filter
    if (filterMaxStock !== '' && filterMaxStock !== null) {
      const maxVal = parseInt(filterMaxStock as string, 10);
      if (!isNaN(maxVal)) {
        if (maxVal < 0) return false;
        if (row.remaining_qty > maxVal) return false;
      }
    }

    // 4. Expiry date filter (on or before selected date)
    if (filterExpiryDate) {
      if (!row.expiry_date) return false;
      if (row.expiry_date > filterExpiryDate) return false;
    }

    return true;
  });
  $: visibleStockRows = filteredStockRows.slice(0, inventoryRenderLimit);
  $: remainingStockRowsCount = Math.max(0, filteredStockRows.length - visibleStockRows.length);

  $: filteredIssueRows = $issueRows.filter(row => {
    // 1. Search Query Filter
    if (issueFilterQuery) {
      const q = issueFilterQuery.toLowerCase();
      const matchesSearch = (row.item_name || '').toLowerCase().includes(q) ||
                            (row.issued_to_name || '').toLowerCase().includes(q) ||
                            (row.issued_to_mobile || '').toLowerCase().includes(q);
      if (!matchesSearch) return false;
    }

    // 2. Stock Source Filter
    if (issueStockFilter === 'stock') {
      if (!row.inventory_id) return false;
    } else if (issueStockFilter === 'non-stock') {
      if (row.inventory_id) return false;
    }

    return true;
  });
  async function exportToExcel() {
    const res = await ipcRenderer.invoke('export-excel', 'inventory');
    if (res.success) {
      showToast('Export saved successfully!');
    } else if (!res.cancelled) {
      alert('Export failed: ' + res.error);
    }
  }
</script>

<div id="inventory-tab" class="tab-content active">
    <div class="inventory-top-bar">
        <button class="btn-sub-tab" class:active={currentSubTab === 'ledger'} on:click={() => currentSubTab = 'ledger'}>Stock Inventory Ledger</button>
        <button class="btn-sub-tab" class:active={currentSubTab === 'history'} on:click={() => currentSubTab = 'history'}>Issue History Logs</button>
    </div>

    {#if currentSubTab === 'ledger'}
      <div id="ledger-view" class="inner-view-panel active">
          <div class="card" style="margin-bottom:25px;">
              <h2>Log Inward Stock Received</h2>
              <div class="input-grid" style="grid-template-columns: 2fr 1fr 1fr 1.5fr; margin-bottom: 12px;">
                  <div class="form-group"><label for="inv-item">Item Name</label><input type="text" id="inv-item" bind:value={invItem}></div>
                  <div class="form-group">
                      <label for="inv-category">Category</label>
                      <select id="inv-category" bind:value={invCategory}>
                          {#each INVENTORY_CATEGORIES as cat}
                              <option value={cat}>{cat}</option>
                          {/each}
                      </select>
                  </div>
                  <div class="form-group"><label for="inv-batch">Batch No.</label><input type="text" id="inv-batch" bind:value={invBatch}></div>
                  <div class="form-group"><label for="inv-pharmacy">Distributor / Supplier</label><input type="text" id="inv-pharmacy" bind:value={invPharmacy} placeholder="Supplier Name"></div>
              </div>
              <div class="input-grid"
                  style="grid-template-columns: 1.25fr 0.75fr 0.85fr 0.85fr 0.75fr 1.25fr; align-items: flex-end; margin-bottom: 12px;">
                  <div class="form-group"><label for="inv-received-date">Received Date</label><input type="date" id="inv-received-date" bind:value={invReceivedDate}></div>
                  <div class="form-group"><label for="inv-qty">Received Qty</label><input type="number" id="inv-qty" min="1" bind:value={invQty}></div>
                  <div class="form-group"><label for="inv-price">Buying Price</label><input type="number" id="inv-price" min="0" step="any" placeholder="Buying" bind:value={invPrice}></div>
                  <div class="form-group"><label for="inv-selling">Selling Price</label><input type="number" id="inv-selling" min="0" step="any" placeholder="Selling" bind:value={invSellingPrice}></div>
                  <div class="form-group"><label for="inv-mrp">MRP</label><input type="number" id="inv-mrp" min="0" step="any" placeholder="MRP" bind:value={invMrp}></div>
                  <div class="form-group"><label for="inv-expiry">Expiry Date</label><input type="date" id="inv-expiry" bind:value={invExpiry}></div>
              </div>
              <div style="display: flex; gap: 12px; align-items: flex-end;">
                  <div class="form-group" style="flex: 1; margin-bottom: 0;"><label for="inv-remarks">Remarks</label><input type="text" id="inv-remarks" bind:value={invRemarks} placeholder="Optional notes (e.g. Fast moving, distributor invoice ref)"></div>
                  <button class="btn-add" on:click={submitNewStock} style="height: 38px; padding: 0 24px; white-space: nowrap; flex: 0 0 auto;">+ Register Stock</button>
              </div>
          </div>

          <div class="card" style="padding: 18px;">
          <div class="table-header-controls" style="display:flex; flex-direction:column; gap:12px; margin-bottom: 14px;">
              <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; width: 100%;">
                  <h2 style="margin:0;">Current Stock Ledger</h2>
                  <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap;">
                    <input type="text" id="stock-table-search" class="inline-search" bind:value={stockFilterQuery}
                        placeholder="Filter stock by name, batch, supplier..." style="width:270px; margin:0; height:34px;">
                    <button type="button" class="btn-primary" on:click={exportToExcel} style="padding: 0 14px; font-size: 12px; height: 34px;">
                      Export Excel
                    </button>
                  </div>
              </div>
              
              <!-- Advanced Filter Toolbar -->
              <div style="display:flex; flex-wrap:wrap; gap:16px; align-items:center; justify-content:space-between; width:100%; background:var(--surface-bg); border:1px solid var(--border); padding:10px 14px; border-radius:var(--radius-md); font-size:12.5px; color:var(--text);">
                  <div style="display:flex; align-items:center; gap:8px;">
                      <span style="font-weight:600; color:var(--text-muted); white-space:nowrap;">Category</span>
                      <select bind:value={filterCategory} style="padding:5px 10px; font-size:12px; height:32px; min-height:32px; width:auto; min-width:130px;">
                          <option value="All">All Categories</option>
                          {#each INVENTORY_CATEGORIES as cat}
                              <option value={cat}>{cat}</option>
                          {/each}
                      </select>
                  </div>
                  
                  <div style="display:flex; align-items:center; gap:8px;">
                      <span style="font-weight:600; color:var(--text-muted); white-space:nowrap;">Stock Less Than</span>
                      <input type="number" min="0" placeholder="Max qty..." bind:value={filterMaxStock} on:input={() => { if (filterMaxStock !== null && filterMaxStock !== '' && filterMaxStock < 0) filterMaxStock = 0; }} style="padding:5px 10px; font-size:12px; height:32px; min-height:32px; width:110px;" />
                  </div>
                  
                  <div style="display:flex; align-items:center; gap:8px; margin-left:auto;">
                      <span style="font-weight:600; color:var(--text-muted); white-space:nowrap;">Expiring On/Before</span>
                      <input type="date" bind:value={filterExpiryDate} style="padding:5px 10px; font-size:12px; height:32px; min-height:32px; width:160px;" />
                      {#if filterExpiryDate || filterMaxStock || filterCategory !== 'All'}
                          <button class="btn-clear" on:click={resetFilters} style="padding:5px 12px; font-size:12px; border-radius:var(--radius-sm); margin:0; height:32px;">Reset</button>
                      {/if}
                  </div>
              </div>
          </div>
          <div class="table-wrap">
          <table class="inventory-compact-table">
              <thead>
                  <tr>
                      <th>#</th>
                      <th>Item</th>
                      <th>Category</th>
                      <th>Batch</th>
                      <th>Supplier</th>
                      <th>Rec'd</th>
                      <th style="text-align:right;">In</th>
                      <th style="text-align:right;">Buy</th>
                      <th style="text-align:right;">Sell</th>
                      <th>Expiry</th>
                      <th style="text-align:right;">Out</th>
                      <th style="text-align:right;">Left</th>
                      <th>Remarks</th>
                      <th>Action</th>
                  </tr>
              </thead>
              <tbody id="inventory-table">
                {#each visibleStockRows as row, idx (row.id)}
                  <tr>
                      <td class="num">{idx + 1}</td>
                      <td><strong>{row.item_name}</strong></td>
                      <td>{row.category || 'Tablet'}</td>
                      <td class="num" style="white-space:nowrap;">{row.batch_no || '--'}</td>
                      <td>{row.pharmacy_name || '--'}</td>
                      <td class="num" style="white-space:nowrap;">{formatDisplayDate(row.received_date)}</td>
                      <td class="num" style="text-align:right;">{row.received_qty}</td>
                      <td class="num" style="text-align:right; white-space:nowrap;">{formatINR(row.unit_price)}</td>
                      <td class="num" style="text-align:right; white-space:nowrap;">{formatINR(row.selling_price)}</td>
                      <td style="white-space:nowrap;">
                        {#if row.expiry_date}
                          {#if stockExpiryClassById[row.id]}
                            <span class="{stockExpiryClassById[row.id]} num">{row.expiry_date}</span>
                          {:else}
                            <span class="num">{row.expiry_date}</span>
                          {/if}
                        {:else}
                          --
                        {/if}
                      </td>
                      <td class="num" style="text-align:right;">{row.issued_qty}</td>
                      <td class="num" style="text-align:right; font-weight:bold; color:{row.remaining_qty < lowStockLimit ? 'var(--warn)' : 'inherit'}">{row.remaining_qty}</td>
                      <td><small>{row.remarks || ''}</small></td>
                      <td style="white-space:nowrap;">
                          <!-- svelte-ignore a11y-click-events-have-key-events -->
                          <!-- svelte-ignore a11y-no-static-element-interactions -->
                          <span class="action-link" style="font-size:12px; margin-right:6px;" on:click={() => openEditStockModal(row)}>✏ Edit</span>
                          <!-- svelte-ignore a11y-click-events-have-key-events -->
                          <!-- svelte-ignore a11y-no-static-element-interactions -->
                          <span class="delete-row-btn" on:click={() => verifyRowDeletion(row)} style="font-size:14px;">✕</span>
                      </td>
                  </tr>
                {/each}
                {#if remainingStockRowsCount > 0}
                  <tr>
                    <td colspan="14" style="text-align: center; padding: 10px;">
                      <button type="button" class="btn-secondary" style="font-size: 12px;" on:click={() => inventoryRenderLimit += INVENTORY_PAGE_SIZE}>
                        Show {Math.min(INVENTORY_PAGE_SIZE, remainingStockRowsCount)} more ({remainingStockRowsCount} remaining)
                      </button>
                    </td>
                  </tr>
                {/if}
                {#if filteredStockRows.length === 0}
                  <tr>
                    <td colspan="14" style="padding: 0; border: none;">
                      <div class="empty-state-box">
                        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>
                        <div class="empty-state-title">No stock batches found</div>
                        <div class="empty-state-hint">Try clearing your filters or log inward stock above.</div>
                      </div>
                    </td>
                  </tr>
                {/if}
              </tbody>
          </table>
          </div>
          </div>
      </div>
    {:else}
      <div id="history-view" class="inner-view-panel active">
          <div class="card" style="padding: 18px;">
          <div class="table-header-controls" style="display: flex; justify-content: space-between; align-items: center; gap: 15px; flex-wrap: wrap; margin-bottom: 16px;">
              <h2 style="margin: 0;">Medicine Issue History (Audit Trail)</h2>
              <div style="display: flex; gap: 12px; align-items: center; flex-wrap: wrap;">
                  <!-- Filter Buttons -->
                  <div style="display: inline-flex; border: 1px solid var(--border-strong); border-radius: var(--radius-sm); overflow: hidden; background: var(--surface-bg); height: 34px; align-items: center;">
                      <button class="filter-btn-stock" class:active={issueStockFilter === 'all'} on:click={() => issueStockFilter = 'all'} style="height: 100%;">
                          All Issues
                      </button>
                      <button class="filter-btn-stock" style="border-left: 1px solid var(--border); border-right: 1px solid var(--border); height: 100%;" class:active={issueStockFilter === 'stock'} on:click={() => issueStockFilter = 'stock'}>
                          Issued from Stock
                      </button>
                      <button class="filter-btn-stock" class:active={issueStockFilter === 'non-stock'} on:click={() => issueStockFilter = 'non-stock'} style="height: 100%;">
                          Non-Stock Items
                      </button>
                  </div>

                  <input type="text" id="issues-table-search" class="inline-search" bind:value={issueFilterQuery}
                      placeholder="Search medicine, patient, or mobile..." style="margin: 0; width: 265px; height: 34px;">
              </div>
          </div>
          <div class="table-wrap">
          <table>
              <thead>
                  <tr>
                      <th>Issue Date & Time</th>
                      <th>Item Name</th>
                      <th>Patient Name</th>
                      <th>Mobile Number</th>
                      <th>Issued Qty</th>
                      <th>Returned Qty</th>
                  </tr>
              </thead>
              <tbody id="issues-table">
                {#each filteredIssueRows as row}
                  <tr>
                      <td>{formatDateTimeIST(row.issue_date, true)}</td>
                      <td><strong>{row.item_name}</strong></td>
                      <td>{row.issued_to_name}</td>
                      <td>{row.issued_to_mobile}</td>
                      <td style="font-weight:bold; color:var(--primary);">{row.issued_qty}</td>
                      <td>
                        {#if row.returned_qty > 0}
                          <span style="font-weight:bold; color:var(--warn);">{row.returned_qty}</span><br>
                          <small style="color:var(--text-muted);">{formatDateTimeIST(row.return_date)}</small>
                        {:else}
                          <span style="color:var(--border);">--</span>
                        {/if}
                      </td>
                  </tr>
                {/each}
                {#if filteredIssueRows.length === 0}
                  <tr>
                    <td colspan="6" style="padding: 0; border: none;">
                      <div class="empty-state-box">
                        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
                        <div class="empty-state-title">No issue records found</div>
                        <div class="empty-state-hint">Dispensed medicines from invoices appear here automatically.</div>
                      </div>
                    </td>
                  </tr>
                {/if}
              </tbody>
          </table>
          </div>
          </div>
      </div>
    {/if}
</div>

<style>
  .filter-btn-stock {
    background: transparent;
    border: none;
    color: var(--text-muted);
    padding: 0 12px;
    font-size: 11px;
    font-family: 'Outfit', sans-serif;
    font-weight: 500;
    cursor: pointer;
    transition: all 0.2s ease;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }
  .filter-btn-stock:hover {
    background: var(--bg);
    color: var(--text);
  }
  .filter-btn-stock.active {
    background: var(--primary);
    color: white;
  }
  .inventory-compact-table th,
  .inventory-compact-table td {
    padding: 9px 7px;
    font-size: 12px;
  }
  .inventory-compact-table th {
    font-size: 10px;
    white-space: nowrap;
  }
</style>
