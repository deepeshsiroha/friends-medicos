<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import { expensesList, showToast, getTodayIST, formatINR } from '../store';

  let expenseDate = getTodayIST();
  let category = 'Tea/Coffee';
  let amount = '';
  let description = '';
  let paymentMethod = 'Cash';
  let unsubSave: (() => void) | undefined;
  let unsubDelete: (() => void) | undefined;

  const categories = [
    'Tea/Coffee',
    'Food/Snacks',
    'Electricity',
    'Water',
    'Salary/Wages',
    'Maintenance',
    'Stationery',
    'Miscellaneous'
  ];

  const handleExpenseSaveStatus = (_event: any, res: any) => {
    if (res?.success) {
      amount = '';
      description = '';
      category = 'Tea/Coffee';
      paymentMethod = 'Cash';
      showToast("Expense saved successfully!");
      window.ipcRenderer.send('get-expenses');
    } else {
      alert("Error saving expense: " + (res?.error || 'Unknown error'));
    }
  };

  const handleExpenseDeleteStatus = (_event: any, res: any) => {
    if (res?.success) {
      showToast("Expense deleted");
      window.ipcRenderer.send('get-expenses');
    } else {
      alert("Error deleting expense: " + (res?.error || 'Unknown error'));
    }
  };

  onMount(() => {
    unsubSave = window.ipcRenderer.on('expense-save-status', handleExpenseSaveStatus);
    unsubDelete = window.ipcRenderer.on('expense-delete-status', handleExpenseDeleteStatus);
  });

  onDestroy(() => {
    if (unsubSave) unsubSave();
    if (unsubDelete) unsubDelete();
  });

  function saveExpense() {
    if (!amount || isNaN(Number(amount)) || Number(amount) <= 0) {
      alert("Please enter a valid amount.");
      return;
    }

    const expense = {
      expense_date: expenseDate,
      category,
      amount: Number(amount),
      description,
      payment_method: paymentMethod
    };

    window.ipcRenderer.send('save-expense', expense);
  }

  function deleteExpense(id: number) {
    if (confirm("Are you sure you want to delete this expense record?")) {
      window.ipcRenderer.send('delete-expense', id);
    }
  }

  $: totalExpenses = $expensesList.reduce((sum, exp) => sum + exp.amount, 0);

  async function exportToExcel() {
    const res = await window.ipcRenderer.invoke('export-excel', 'expenses');
    if (res.success) {
      showToast('Export saved successfully!');
    } else if (!res.cancelled) {
      alert('Export failed: ' + res.error);
    }
  }
</script>

<div class="tab-content active fade-in">
  <div class="header-container">
    <div>
      <h2>Daily Expenses</h2>
      <p class="subtitle">Track your shop's daily expenditures</p>
    </div>
    <button type="button" class="btn-primary" on:click={exportToExcel}>
      Export Excel
    </button>
  </div>

  <div class="split-layout">
    <!-- Left: Add Expense Form -->
    <div class="left-panel form-panel card" style="flex: 0.34; min-width: 280px; align-self: flex-start;">
      <h3 style="margin-top:0; border-bottom: 1px solid var(--border); padding-bottom: 10px; margin-bottom: 16px; font-size: 15px;">Log New Expense</h3>
      
      <div class="form-group">
        <label for="exp-date">Date</label>
        <input id="exp-date" type="date" bind:value={expenseDate}>
      </div>

      <div class="form-group">
        <label for="exp-category">Category</label>
        <select id="exp-category" bind:value={category}>
          {#each categories as cat}
            <option value={cat}>{cat}</option>
          {/each}
        </select>
      </div>

      <div class="form-group">
        <label for="exp-amount">Amount (Rs.)</label>
        <input id="exp-amount" type="number" bind:value={amount} placeholder="e.g. 50" min="1">
      </div>

      <div class="form-group">
        <label for="exp-desc">Description (Optional)</label>
        <input id="exp-desc" type="text" bind:value={description} placeholder="e.g. Morning tea for staff">
      </div>

      <div class="form-group">
        <label for="exp-method">Payment Method</label>
        <select id="exp-method" bind:value={paymentMethod}>
          <option value="Cash">Cash</option>
          <option value="UPI">UPI</option>
          <option value="Card">Card</option>
        </select>
      </div>

      <button type="button" class="primary-btn" on:click={saveExpense} style="width: 100%; margin-top: 8px; padding: 11px;">
        Save Expense
      </button>
    </div>

    <!-- Right: Expense List -->
    <div class="right-panel list-panel card" style="flex: 0.66; min-width: 0; display: flex; flex-direction: column;">
      
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px; border-bottom: 1px solid var(--border); padding-bottom: 10px;">
        <h3 style="margin: 0; font-size: 15px;">Expense History</h3>
        <div class="num" style="background: var(--danger-soft); color: var(--danger); padding: 5px 12px; border-radius: 999px; font-size: 12px; font-weight: 700;">
          Total: {formatINR(totalExpenses)}
        </div>
      </div>

      <div class="table-wrap" style="flex: 1;">
        <table class="data-table">
          <thead>
            <tr>
              <th>Date</th>
              <th>Category</th>
              <th>Description</th>
              <th>Method</th>
              <th style="text-align: right;">Amount</th>
              <th style="text-align: center;">Actions</th>
            </tr>
          </thead>
          <tbody>
            {#if $expensesList.length === 0}
              <tr>
                <td colspan="6" style="padding: 0; border: none;">
                  <div class="empty-state-box">
                    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>
                    <div class="empty-state-title">No expenses recorded yet</div>
                    <div class="empty-state-hint">Log daily shop expenses on the left to include them in net profit calculations.</div>
                  </div>
                </td>
              </tr>
            {:else}
              {#each $expensesList as exp}
                <tr>
                  <td class="num" style="white-space: nowrap;">{exp.expense_date}</td>
                  <td style="white-space: nowrap;"><span class="expense-cat-pill">{exp.category}</span></td>
                  <td style="color: var(--text-muted);">{exp.description || '--'}</td>
                  <td style="white-space: nowrap;">{exp.payment_method}</td>
                  <td class="num" style="text-align: right; font-weight: 700; color: var(--danger); white-space: nowrap;">{formatINR(exp.amount)}</td>
                  <td style="text-align: center;">
                    <button type="button" class="icon-btn danger-btn" on:click={() => deleteExpense(exp.id)} title="Delete" aria-label="Delete expense">
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <path d="M3 6h18M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2"/>
                      </svg>
                    </button>
                  </td>
                </tr>
              {/each}
            {/if}
          </tbody>
        </table>
      </div>
    </div>
  </div>
</div>

<style>
  .split-layout {
    display: flex;
    gap: 18px;
    height: calc(100vh - 156px);
  }
  .expense-cat-pill {
    display: inline-flex;
    padding: 3px 8px;
    border-radius: 999px;
    font-size: 11px;
    font-weight: 600;
    background: var(--surface-bg);
    color: var(--text);
    border: 1px solid var(--border);
  }
</style>
