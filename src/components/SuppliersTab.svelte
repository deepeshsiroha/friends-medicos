<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import { activeTab, showToast, suppliersList, getTodayIST, formatINR } from '../store';

  let searchQuery = '';
  let unsubscribes: (() => void)[] = [];

  let showAddModal = false;
  let editId = 0;
  let supName = '';
  let supContact = '';
  let supGstin = '';

  
  let paymentSupplierId = 0;
  let paymentAmount = 0;
  

  let showAddBillModal = false;
  let billSupplierId = 0;
  let billSupplierName = '';
  let supplierBillDate = getTodayIST();
  let supplierBillAmount = 0;
  let supplierAmountPaid = 0;
  let supplierBillRemarks = '';

  let showLedgerModal = false;
  let currentLedgerItems = [];
  let currentLedgerSupplier = null;
  

  let payBillId = 0;
  let payBillAmount = 0;
  let payBillMax = 0;
  let showPayBillModal = false;

  const handleSupplierDeleted = (event, res) => {
    if (res.success) {
      showToast('Supplier deleted successfully!');
      window.ipcRenderer.send('get-suppliers'); // Refresh list
    } else {
      alert('Error: ' + res.error);
    }
  };

  function deleteSupplier(supplier) {
    if (confirm(`Are you sure you want to delete supplier "${supplier.name}"? This will delete all their transactions and bills permanently.`)) {
      window.ipcRenderer.send('delete-supplier', supplier.id);
    }
  }

  const handleSupplierSaved = (event, res) => {
    if (res.success) {
      showToast('Supplier saved successfully!');
      showAddModal = false;
            window.ipcRenderer.send('get-suppliers'); // Refresh
      if (showLedgerModal && currentLedgerSupplier) {
        window.ipcRenderer.send('get-supplier-bills', currentLedgerSupplier.id);
      }
    } else {
      alert('Error: ' + res.error);
    }
  };

  const handleSupplierPaymentAdded = (event, res) => {
    if (res.success) {
      showToast('Payment recorded successfully!');
      window.ipcRenderer.send('get-suppliers'); // Refresh
      if (showLedgerModal && currentLedgerSupplier) {
        window.ipcRenderer.send('get-supplier-bills', currentLedgerSupplier.id);
      }
    } else {
      alert('Error: ' + res.error);
    }
  };

  const handleSupplierBillSaved = (event, res) => {
    if (res.success) {
      showToast('Bill saved successfully!');
      showAddBillModal = false;
            window.ipcRenderer.send('get-suppliers'); // Refresh
      if (showLedgerModal && currentLedgerSupplier) {
        window.ipcRenderer.send('get-supplier-bills', currentLedgerSupplier.id);
      }
    } else {
      alert('Error: ' + res.error);
    }
  };

  const handleBillDeleted = (event, res) => {
    if (res.success) {
      showToast('Bill deleted successfully');
      window.ipcRenderer.send('get-suppliers');
      if (showLedgerModal && currentLedgerSupplier) {
        window.ipcRenderer.send('get-supplier-bills', currentLedgerSupplier.id);
      }
    } else {
      alert('Error deleting bill: ' + res.error);
    }
  };

  function deleteBill(id) {
    if (confirm("Are you sure you want to delete this transaction? This will reverse its effect on your balance.")) {
      window.ipcRenderer.send('delete-supplier-bill', id);
    }
  }

  const handleSupplierBillsData = (event, res) => {
    if (res.success) {
      currentLedgerItems = res.rows;
      showLedgerModal = true;
    } else {
      alert('Error fetching bills: ' + res.error);
    }
  };

  const handleSupplierBillPaid = (event, res) => {
    if (res.success) {
      showToast('Payment recorded successfully!');
      showPayBillModal = false;
      window.ipcRenderer.send('get-suppliers'); // Refresh
      if (showLedgerModal && currentLedgerSupplier) {
        window.ipcRenderer.send('get-supplier-bills', currentLedgerSupplier.id);
      }
    } else {
      alert('Error: ' + res.error);
    }
  };

  let unsubSaved: (() => void);
  let unsubPayment: (() => void);
  let unsubBillSaved: (() => void);
  let unsubLedgerData: (() => void);
  let unsubTrxDeleted: (() => void);
  let unsubSupplierDeleted: (() => void);
  let unsubBillPaid: (() => void);

  onMount(() => {
    unsubSaved = window.ipcRenderer.on('supplier-saved', handleSupplierSaved);
    unsubPayment = window.ipcRenderer.on('supplier-payment-added', handleSupplierPaymentAdded);
    unsubBillSaved = window.ipcRenderer.on('supplier-bill-saved', handleSupplierBillSaved);
    unsubLedgerData = window.ipcRenderer.on('supplier-bills-data', handleSupplierBillsData);
    unsubTrxDeleted = window.ipcRenderer.on('supplier-bill-deleted', handleBillDeleted);
    unsubSupplierDeleted = window.ipcRenderer.on('supplier-deleted', handleSupplierDeleted);
    unsubBillPaid = window.ipcRenderer.on('supplier-bill-paid', handleSupplierBillPaid);
  });

  onDestroy(() => {
    if (unsubSaved) unsubSaved();
    if (unsubPayment) unsubPayment();
    if (unsubBillSaved) unsubBillSaved();
    if (unsubLedgerData) unsubLedgerData();
    if (unsubTrxDeleted) unsubTrxDeleted();
    if (unsubSupplierDeleted) unsubSupplierDeleted();
    if (unsubBillPaid) unsubBillPaid();
  });

  $: filteredSuppliers = $suppliersList.filter(s => {
    if (!searchQuery) return true;
    const term = searchQuery.toLowerCase();
    return (s.name || '').toLowerCase().includes(term) || (s.gstin || '').toLowerCase().includes(term);
  });

  function openAddModal(supplier = null) {
    if (supplier) {
      editId = supplier.id;
      supName = supplier.name;
      supContact = supplier.contact;
      supGstin = supplier.gstin;
    } else {
      editId = 0;
      supName = '';
      supContact = '';
      supGstin = '';
    }
    showAddModal = true;
  }

  function saveSupplier() {
    if (!supName.trim()) return alert("Name is required");
    window.ipcRenderer.send('save-supplier', { id: editId, name: supName.trim(), contact: supContact.trim(), gstin: supGstin.trim() });
  }



  function savePayment() {
    if (paymentAmount <= 0) return alert("Amount must be positive");
    window.ipcRenderer.send('add-supplier-payment', paymentSupplierId, paymentAmount);
  }

  $: activeLedgerSupplier = currentLedgerSupplier
    ? ($suppliersList.find(s => s.id === currentLedgerSupplier.id) || currentLedgerSupplier)
    : null;

  $: ledgerPendingBalance = currentLedgerItems.reduce(
    (sum, item) => sum + ((parseFloat(item.bill_amount) || 0) - (parseFloat(item.amount_paid) || 0)),
    0
  );

  function openAddBillModal(supplier) {
    billSupplierId = supplier.id;
    billSupplierName = supplier.name;
    supplierBillDate = getTodayIST();
    supplierBillAmount = 0;
    supplierAmountPaid = 0;
    supplierBillRemarks = '';
    showAddBillModal = true;
  }

  function saveSupplierBill() {
    if (supplierBillAmount <= 0) return alert("Bill amount must be positive");
    if (supplierAmountPaid < 0) return alert("Amount paid cannot be negative");
    
    window.ipcRenderer.send('save-supplier-bill', {
      supplier_id: billSupplierId,
      bill_date: supplierBillDate,
      bill_amount: supplierBillAmount,
      amount_paid: supplierAmountPaid,
      remarks: supplierBillRemarks
    });
  }

  function openLedger(supplier) {
    currentLedgerSupplier = supplier;
    window.ipcRenderer.send('get-supplier-bills', supplier.id);
  }

  function openPayBillModal(bill) {
    payBillId = bill.id;
    payBillMax = bill.bill_amount - bill.amount_paid;
    payBillAmount = payBillMax;
    showPayBillModal = true;
  }

  function saveBillPayment() {
    if (payBillAmount <= 0) return alert("Invalid payment amount");
    window.ipcRenderer.send('pay-supplier-bill', { billId: payBillId, amount: payBillAmount });
  }
  function handleModalKeydown(event: KeyboardEvent) {
    if (event.key !== 'Escape') return;
    if (showPayBillModal) {
      showPayBillModal = false;
    } else if (showAddBillModal) {
      showAddBillModal = false;
    } else if (showLedgerModal) {
      showLedgerModal = false;
    } else if (showAddModal) {
      showAddModal = false;
    }
  }

  async function exportToExcel() {
    const res = await window.ipcRenderer.invoke('export-excel', 'suppliers');
    if (res.success) {
      showToast('Export saved successfully!');
    } else if (!res.cancelled) {
      alert('Export failed: ' + res.error);
    }
  }
</script>

<svelte:window on:keydown={handleModalKeydown} />

<div id="suppliers-tab" class="tab-content {$activeTab === 'suppliers' ? 'active' : ''}">
  <div class="header-container">
    <div>
      <h2>Distributor & Supplier Ledger</h2>
      <p class="subtitle">Manage distributor balances (Khata) and log payments.</p>
    </div>
    <div style="display: flex; gap: 10px; align-items: center; flex-wrap: nowrap;">
      <input type="text" placeholder="Search Supplier..." bind:value={searchQuery} style="margin: 0; width: 240px; flex: 0 0 240px;">
      <button type="button" class="btn-primary" style="white-space: nowrap;" on:click={() => openAddModal(null)}>+ Add Supplier</button>
      <button type="button" class="btn-secondary" style="white-space: nowrap;" on:click={exportToExcel}>Export Excel</button>
    </div>
  </div>

  <div class="card" style="padding: 16px;">
    {#if filteredSuppliers.length === 0}
      <div class="empty-state-box">
        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>
        <div class="empty-state-title">No suppliers found</div>
        <div class="empty-state-hint">Click "+ Add Supplier" to start tracking distributor bills and payments.</div>
      </div>
    {:else}
      <div class="table-wrap" style="max-height: calc(100vh - 210px);">
        <table>
          <thead>
            <tr>
              <th>ID</th>
              <th>Supplier Name</th>
              <th>Total Bill Amount</th>
              <th>Total Paid</th>
              <th>Balance to Pay</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {#each filteredSuppliers as sup}
              <tr>
                <td class="num">#{sup.id}</td>
                <td style="font-weight: 600; color: var(--primary);">{sup.name}</td>
                <td class="num" style="color: var(--text-muted);">{formatINR(sup.total_bill_amount)}</td>
                <td class="num" style="color: var(--text-muted);">{formatINR(sup.total_amount_paid)}</td>
                <td class="num" style="font-weight: 700; color: {(sup.total_bill_amount - sup.total_amount_paid) > 0 ? 'var(--danger)' : ((sup.total_bill_amount - sup.total_amount_paid) < 0 ? 'var(--success)' : 'var(--text)')};">
                  {formatINR(Math.abs((sup.total_bill_amount || 0) - (sup.total_amount_paid || 0)))}
                  {#if (sup.total_bill_amount - sup.total_amount_paid) < 0}
                    <span style="font-size: 10px; font-weight: normal; margin-left: 4px;">(Advance)</span>
                  {/if}
                </td>
                <td>
                  <div style="display:flex; gap:8px;">
                    <button class="btn-primary" style="padding:6px 14px; font-size:12px;" on:click={() => openLedger(sup)}>View Ledger</button>
                    <button class="btn-secondary" style="padding:6px 14px; font-size:12px;" on:click={() => openAddModal(sup)}>Edit</button>
                    <button class="btn-danger" style="padding:6px 14px; font-size:12px;" on:click={() => deleteSupplier(sup)}>Delete</button>
                  </div>
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {/if}
  </div>
</div>

{#if showAddModal}
  <div class="modal-overlay show" style="display: flex;">
    <div class="modal-card" style="background:var(--card-bg); max-width:400px;">
      <h3 style="margin-top:0;">{editId ? 'Edit' : 'Add'} Supplier</h3>
      <div class="form-group">
        <label for="sup-name-input">Name</label>
        <input id="sup-name-input" type="text" bind:value={supName}>
      </div>
      <div class="form-group">
        <label for="sup-contact-input">Contact Details</label>
        <input id="sup-contact-input" type="text" bind:value={supContact} placeholder="Phone/Email">
      </div>
      <div class="form-group">
        <label for="sup-gstin-input">GSTIN</label>
        <input id="sup-gstin-input" type="text" bind:value={supGstin}>
      </div>
      <div style="display:flex; justify-content:flex-end; gap:10px; margin-top:20px;">
        <button class="btn-secondary" on:click={() => showAddModal = false}>Cancel</button>
        <button class="btn-primary" on:click={saveSupplier}>Save</button>
      </div>
    </div>
  </div>
{/if}



{#if showAddBillModal}
  <div class="modal-overlay show" style="display: flex; z-index: 4000;">
    <div class="modal-card" style="background:var(--card-bg); max-width:400px;">
      <h3 style="margin-top:0;">Add Bill for {billSupplierName}</h3>
      <div class="form-group">
        <label for="sup-bill-date-input">Bill Date</label>
        <input id="sup-bill-date-input" type="date" bind:value={supplierBillDate}>
      </div>
      <div class="form-group">
        <label for="sup-bill-amount-input">Bill Amount (Rs.)</label>
        <input id="sup-bill-amount-input" type="number" bind:value={supplierBillAmount} min="1">
      </div>
      <div class="form-group">
        <label for="sup-bill-paid-input">Amount Paid Upfront (Rs.)</label>
        <input id="sup-bill-paid-input" type="number" bind:value={supplierAmountPaid} min="0">
      </div>
      <div class="form-group">
        <label for="sup-bill-remarks-input">Remarks / Invoice No.</label>
        <input id="sup-bill-remarks-input" type="text" bind:value={supplierBillRemarks}>
      </div>
      <div style="display:flex; justify-content:flex-end; gap:10px; margin-top:20px;">
        <button class="btn-secondary" on:click={() => showAddBillModal = false}>Cancel</button>
        <button class="btn-primary" on:click={saveSupplierBill}>Save Bill</button>
      </div>
    </div>
  </div>
{/if}

{#if showLedgerModal && activeLedgerSupplier}
  <div class="modal-overlay show" style="display: flex;">
    <div class="modal-card modal-flush" style="background:var(--card-bg); width: 880px; max-width:95vw; max-height: 90vh; display: flex; flex-direction: column;">
      
      <!-- Header Section -->
      <div style="padding: 24px 24px 20px; border-bottom: 1px solid var(--border); display: flex; justify-content: space-between; align-items: center; background: var(--bg-color); border-radius: 12px 12px 0 0;">
        <div>
          <h2 style="margin: 0; font-size: 20px; display: flex; align-items: center; gap: 10px;">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="color: var(--primary);"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line><polyline points="10 9 9 9 8 9"></polyline></svg>
            {activeLedgerSupplier.name}
          </h2>
          <div style="font-size: 13px; color: var(--text-muted); margin-top: 6px;">
            GSTIN: {activeLedgerSupplier.gstin || 'N/A'} • Contact: {activeLedgerSupplier.contact || 'N/A'}
          </div>
        </div>
        
        <div style="text-align: right; background: var(--card-bg); padding: 11px 18px; border-radius: var(--radius-md); border: 1px solid var(--border);">
          <div style="font-size: 12px; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 4px;">Total Outstanding</div>
          {#if ledgerPendingBalance > 0}
            <div class="num" style="color: var(--danger); font-size: 22px; font-weight: 700;">{formatINR(ledgerPendingBalance)}</div>
            <div style="font-size: 11px; color: var(--danger); opacity: 0.85;">You owe supplier</div>
          {:else if ledgerPendingBalance < 0}
            <div class="num" style="color: var(--success); font-size: 22px; font-weight: 700;">{formatINR(Math.abs(ledgerPendingBalance))}</div>
            <div style="font-size: 11px; color: var(--success); opacity: 0.85;">Advance paid</div>
          {:else}
            <div class="num" style="color: var(--text-muted); font-size: 22px; font-weight: 700;">{formatINR(0)}</div>
            <div style="font-size: 11px; color: var(--text-muted);">Fully Settled</div>
          {/if}
        </div>
      </div>

      <!-- Table Section -->
      <div style="padding: 24px; overflow-y: auto; flex-grow: 1;">
        {#if currentLedgerItems.length === 0}
          <div class="empty-state-box">
            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>
            <div class="empty-state-title">No bills recorded yet</div>
            <div class="empty-state-hint">Click "+ Add Bill" below to start tracking the ledger for {activeLedgerSupplier.name}.</div>
          </div>
        {:else}
          <div style="border: 1px solid var(--border); border-radius: 8px; overflow: hidden; box-shadow: 0 2px 4px rgba(0,0,0,0.02);">
            <table class="data-table" style="width: 100%; border-collapse: collapse; background: var(--card-bg);">
              <thead>
                <tr style="background: var(--bg-color);">
                  <th style="padding: 12px 16px; text-align: left; border-bottom: 1px solid var(--border); color: var(--text-muted); font-size: 12px; text-transform: uppercase; letter-spacing: 0.5px; font-weight: 600;">Date</th>
                  <th style="padding: 12px 16px; text-align: left; border-bottom: 1px solid var(--border); color: var(--text-muted); font-size: 12px; text-transform: uppercase; letter-spacing: 0.5px; font-weight: 600;">Remarks (Invoice)</th>
                  <th style="padding: 12px 16px; text-align: right; border-bottom: 1px solid var(--border); color: var(--text-muted); font-size: 12px; text-transform: uppercase; letter-spacing: 0.5px; font-weight: 600;">Total Bill</th>
                  <th style="padding: 12px 16px; text-align: right; border-bottom: 1px solid var(--border); color: var(--text-muted); font-size: 12px; text-transform: uppercase; letter-spacing: 0.5px; font-weight: 600;">Paid Upfront</th>
                  <th style="padding: 12px 16px; text-align: right; border-bottom: 1px solid var(--border); color: var(--text-muted); font-size: 12px; text-transform: uppercase; letter-spacing: 0.5px; font-weight: 600;">Balance Pending</th>
                  <th style="padding: 12px 16px; text-align: center; border-bottom: 1px solid var(--border); color: var(--text-muted); font-size: 12px; text-transform: uppercase; letter-spacing: 0.5px; font-weight: 600;">Action</th>
                </tr>
              </thead>
              <tbody>
                {#each currentLedgerItems as item}
                  <tr class="ledger-row">
                    <td class="num" style="padding: 14px 16px; border-bottom: 1px solid var(--border); font-size: 14px;">{item.bill_date}</td>
                    <td style="padding: 14px 16px; border-bottom: 1px solid var(--border); font-size: 14px; font-weight: 500;">{item.remarks || '--'}</td>
                    <td class="num" style="padding: 14px 16px; border-bottom: 1px solid var(--border); text-align: right; font-size: 14px;">{formatINR(item.bill_amount)}</td>
                    <td class="num" style="padding: 14px 16px; border-bottom: 1px solid var(--border); text-align: right; font-size: 14px;">
                      {#if item.amount_paid > 0}
                        <span style="color: var(--success); font-weight: 500;">{formatINR(item.amount_paid)}</span>
                      {:else}
                        <span style="color: var(--text-muted);">{formatINR(0)}</span>
                      {/if}
                    </td>
                    <td class="num" style="padding: 14px 16px; border-bottom: 1px solid var(--border); text-align: right; font-size: 14px;">
                      {#if (item.bill_amount - item.amount_paid) > 0}
                        <span style="color: var(--danger); font-weight: 700; background: var(--danger-soft); padding: 4px 8px; border-radius: 4px;">{formatINR(item.bill_amount - item.amount_paid)}</span>
                      {:else}
                        <span style="color: var(--success); font-weight: 600; font-size: 12px; text-transform: uppercase; letter-spacing: 0.5px;">✓ Settled</span>
                      {/if}
                    </td>
                    <td style="padding: 14px 16px; border-bottom: 1px solid var(--border); text-align: center;">
                      <div style="display: flex; gap: 6px; justify-content: center; align-items: center;">
                        {#if (item.bill_amount - item.amount_paid) > 0}
                          <button class="btn-primary" style="padding: 6px 12px; font-size: 12px; border-radius: 6px; font-weight: 600; box-shadow: 0 2px 4px rgba(59, 130, 246, 0.2);" on:click={() => openPayBillModal(item)}>Pay</button>
                        {/if}
                        <button type="button" class="icon-btn danger-btn" title="Delete Bill" aria-label="Delete supplier bill" on:click={() => deleteBill(item.id)}>
                          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                            <path d="M3 6h18M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2"/>
                          </svg>
                        </button>
                      </div>
                    </td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
        {/if}
      </div>

      <!-- Footer Section -->
      <div style="padding: 16px 24px; border-top: 1px solid var(--border); display: flex; justify-content: space-between; background: var(--bg-color); border-radius: 0 0 12px 12px;">
        <button class="btn-primary" style="padding: 8px 24px; font-weight: 500;" on:click={() => openAddBillModal(activeLedgerSupplier)}>+ Add Bill</button>
        <button class="btn-secondary" style="padding: 8px 24px; font-weight: 500;" on:click={() => showLedgerModal = false}>Close Ledger</button>
      </div>

    </div>
  </div>
{/if}

{#if showPayBillModal}
  <div class="modal-overlay show" style="display: flex; z-index: 4000;">
    <div class="modal-card" style="background:var(--card-bg); max-width:400px;">
      <h3 style="margin-top:0;">Pay Bill</h3>
      <div class="form-group">
        <label for="pay-bill-amount-input">Amount to Pay (Max {formatINR(payBillMax)})</label>
        <input id="pay-bill-amount-input" type="number" bind:value={payBillAmount} min="1" max={payBillMax}>
      </div>
      <div style="display:flex; justify-content:flex-end; gap:10px; margin-top:20px;">
        <button class="btn-secondary" on:click={() => showPayBillModal = false}>Cancel</button>
        <button class="btn-primary" on:click={saveBillPayment}>Submit Payment</button>
      </div>
    </div>
  </div>
{/if}
