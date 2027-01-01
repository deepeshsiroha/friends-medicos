<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import { 
    billingHistory, previewModalVisible, previewModalData, showToast, currentSettings, stockRows, formatINR
  } from '../store';
  import { jsPDF } from 'jspdf';

  let billMobile = '';
  let billName = '';
  let billPaymentMethod = 'Cash';
  let billPaymentStatus = 'Paid';
  let billRemarks = '';

  let billCgstTotal = 0;
  let billSgstTotal = 0;
  let billDiscount = 0;
  let discountPercent = 0;
  let discountMode = 'percent';
  let billSubtotal = 0;
  let billTotal = 0;
  let billTotalCost = 0; // For user reference only

  let currentSubTab = 'pos'; // 'pos' or 'history'
  let editBillId: number | null = null;

  let billItems: any[] = [];
  
  // Custom item inputs
  let customDesc = '';
  let customQty = 1;
  let customPrice = '';

  const MONTHS = [
    { value: '01', label: 'January' },
    { value: '02', label: 'February' },
    { value: '03', label: 'March' },
    { value: '04', label: 'April' },
    { value: '05', label: 'May' },
    { value: '06', label: 'June' },
    { value: '07', label: 'July' },
    { value: '08', label: 'August' },
    { value: '09', label: 'September' },
    { value: '10', label: 'October' },
    { value: '11', label: 'November' },
    { value: '12', label: 'December' }
  ];

  const todayIST = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const currentYear = todayIST.substring(0, 4);
  const currentMonth = todayIST.substring(5, 7);

  let billSearchQuery = '';
  let statusFilter: 'All' | 'Paid' | 'Unpaid' = 'All';
  let historyYear = 'All';
  let historyMonth = 'All';
  let availableYears: string[] = [currentYear];
  let debounceTimeout: any;

  $: historyFilteredTotal = $billingHistory.reduce((sum, r) => sum + (parseFloat(r.total) || 0), 0);
  $: isHistoryPeriodFiltered = historyYear !== 'All' || historyMonth !== 'All';
  $: selectedPeriodLabel = (() => {
    const mObj = MONTHS.find(m => m.value === historyMonth);
    if (historyYear !== 'All' && mObj) return `${mObj.label} ${historyYear}`;
    if (historyYear !== 'All') return historyYear;
    if (mObj) return mObj.label;
    return '';
  })();

  let mobileSuggestions: any[] = [];
  let showMobileSuggest = false;

  const mobileRegex = /^\+91\d{10}$/;
  let inventorySearchQuery = '';
  let inventorySuggestions: any[] = [];
  let showInventorySuggest = false;

  let showStockBrowseModal = false;
  let stockBrowseQuery = '';
  const POS_PAGE_SIZE = 60;
  let posRenderLimit = POS_PAGE_SIZE;
  let lastBrowseQuery = '';
  $: if (stockBrowseQuery !== lastBrowseQuery) {
    lastBrowseQuery = stockBrowseQuery;
    posRenderLimit = POS_PAGE_SIZE;
  }
  $: filteredBrowseStock = $stockRows.filter(row => {
    if (row.remaining_qty <= 0) return false;
    if (stockBrowseQuery) {
      const q = stockBrowseQuery.toLowerCase();
      return (row.item_name || '').toLowerCase().includes(q) ||
             (row.batch_no || '').toLowerCase().includes(q) ||
             (row.category || '').toLowerCase().includes(q);
    }
    return true;
  });
  $: visibleBrowseStock = filteredBrowseStock.slice(0, posRenderLimit);
  $: remainingBrowseStockCount = Math.max(0, filteredBrowseStock.length - visibleBrowseStock.length);
  $: stockExpiryStatusById = (() => {
    const map: Record<number, '' | 'expired' | 'expiring'> = {};
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayMs = today.getTime();
    const thresholdDays = parseInt($currentSettings.expiry_days_threshold ?? '90', 10) || 90;
    const cutoffMs = todayMs + thresholdDays * 86400000;
    for (const row of $stockRows) {
      if (!row.expiry_date) continue;
      const expiryMs = Date.parse(row.expiry_date);
      if (isNaN(expiryMs)) continue;
      if (expiryMs < todayMs) map[row.id] = 'expired';
      else if (expiryMs <= cutoffMs) map[row.id] = 'expiring';
    }
    return map;
  })();
  let cachedWatermarkDataUrl: string | null = null;

  function onInventorySearchChange(e: Event) {
    const val = (e.target as HTMLInputElement).value.toLowerCase();
    inventorySearchQuery = val;
    if (val.length >= 2) {
      inventorySuggestions = $stockRows.filter(r => 
        r.remaining_qty > 0 && 
        ((r.item_name || '').toLowerCase().includes(val) || (r.batch_no || '').toLowerCase().includes(val))
      ).slice(0, 15);
      showInventorySuggest = true;
    } else {
      showInventorySuggest = false;
    }
  }

  function addInventoryItem(row: any) {
    const existingIdx = billItems.findIndex(item => item.inventory_id === row.id);
    if (existingIdx !== -1) {
      const nextQty = billItems[existingIdx].qty + 1;
      const availableQty = billItems[existingIdx].max_qty ?? row.remaining_qty;
      if (nextQty > availableQty) {
        showToast(`Only ${availableQty} units of ${row.item_name} available in stock.`);
        return;
      }
      billItems[existingIdx].qty = nextQty;
      billItems[existingIdx].max_qty = availableQty;
      billItems = [...billItems];
      calculateTotals();
      inventorySearchQuery = '';
      showInventorySuggest = false;
      showToast(`Updated ${row.item_name} qty to ${nextQty}`);
      return;
    }

    billItems = [
      ...billItems,
      {
        inventory_id: row.id,
        item_name: row.item_name,
        qty: 1,
        buying_price: row.unit_price || 0,
        unit_price: row.selling_price || row.unit_price || 0,
        gst_rate: row.gst_rate ?? 12.0,
        total: row.selling_price || row.unit_price || 0,
        cgst_amount: 0,
        sgst_amount: 0,
        max_qty: row.remaining_qty
      }
    ];
    calculateTotals();
    inventorySearchQuery = '';
    showInventorySuggest = false;
    showToast(`Added ${row.item_name} to bill`);
  }

  const handleCustomerSearchData = (event: any, rows: any) => {
    if (showMobileSuggest && document.activeElement === document.getElementById('bill-mobile')) {
      mobileSuggestions = rows || [];
    }
  };

  const handleAutoPrintOnSave = (e: any) => {
    const billId = e.detail;
    ipcRenderer.send('get-bill-details', billId);
  };

  const handleBillSavedClearForm = () => {
    clearForm();
  };

  const handleBillDetailsData = (event: any, res: any) => {
    if (res.success && res.bill) {
      const billWithItems = { ...res.bill, items: res.items || [] };
      printInvoiceDirect(billWithItems);
    }
  };

  $: cartQtyByStockId = billItems.reduce((map: Record<number, number>, item: any) => {
    if (item.inventory_id) {
      map[item.inventory_id] = (map[item.inventory_id] || 0) + (item.qty || 0);
    }
    return map;
  }, {});

  function handlePosKeydown(e: KeyboardEvent) {
    if (currentSubTab !== 'pos') return;
    if (e.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes((document.activeElement?.tagName || ''))) {
      e.preventDefault();
      document.getElementById('stock-browse-input')?.focus();
    }
  }

  let unsubCustomerSearch: (() => void) | undefined;
  let unsubBillDetails: (() => void) | undefined;
  let unsubBillYears: (() => void) | undefined;

  onMount(() => {
    // Initial bills are fetched by App.svelte (on launch) and Sidebar.svelte (on tab switch)
    unsubCustomerSearch = ipcRenderer.on('customers-search-data', handleCustomerSearchData);
    unsubBillDetails = ipcRenderer.on('bill-details-data', handleBillDetailsData);
    unsubBillYears = ipcRenderer.on('bill-years-data', (_event: any, years: string[]) => {
      if (Array.isArray(years) && years.length > 0) availableYears = years;
    });
    ipcRenderer.send('get-bill-years');
    window.addEventListener('auto-print-invoice-saved', handleAutoPrintOnSave);
    window.addEventListener('bill-saved-clear-form', handleBillSavedClearForm);
    window.addEventListener('keydown', handlePosKeydown);
  });

  onDestroy(() => {
    if (unsubCustomerSearch) unsubCustomerSearch();
    if (unsubBillDetails) unsubBillDetails();
    if (unsubBillYears) unsubBillYears();
    window.removeEventListener('auto-print-invoice-saved', handleAutoPrintOnSave);
    window.removeEventListener('bill-saved-clear-form', handleBillSavedClearForm);
    window.removeEventListener('keydown', handlePosKeydown);
  });
  function calculateTotals() {
    let rawCgstTotal = 0;
    let rawSgstTotal = 0;
    billTotalCost = 0;
    billSubtotal = billItems.reduce((sum, item) => {
      item.total = item.qty * (parseFloat(item.unit_price) || 0);
      billTotalCost += item.qty * (parseFloat(item.buying_price) || 0);

      const gstRate = item.gst_rate ?? 12.0;
      const taxAmount = item.total - (item.total / (1 + (gstRate / 100)));
      item.cgst_amount = taxAmount / 2;
      item.sgst_amount = taxAmount / 2;

      rawCgstTotal += item.cgst_amount;
      rawSgstTotal += item.sgst_amount;

      return sum + item.total;
    }, 0);

    if (discountMode === 'percent') {
      const clampedPct = Math.min(100, Math.max(0, parseFloat(discountPercent as any) || 0));
      discountPercent = clampedPct;
      billDiscount = parseFloat(((billSubtotal * clampedPct) / 100).toFixed(2)) || 0;
    } else {
      const numericDiscount = parseFloat(billDiscount as any) || 0;
      billDiscount = Math.min(billSubtotal, Math.max(0, numericDiscount));
      if (billSubtotal > 0) {
        discountPercent = parseFloat(((billDiscount / billSubtotal) * 100).toFixed(2)) || 0;
      } else {
        discountPercent = 0;
      }
    }

    billTotal = Math.max(0, billSubtotal - (billDiscount || 0));

    // Scale GST down proportionally when a bill-level discount is applied
    const discountFactor = billSubtotal > 0 ? Math.max(0, billTotal / billSubtotal) : 1;
    billItems.forEach((item) => {
      item.cgst_amount = item.cgst_amount * discountFactor;
      item.sgst_amount = item.sgst_amount * discountFactor;
    });
    billCgstTotal = rawCgstTotal * discountFactor;
    billSgstTotal = rawSgstTotal * discountFactor;
  }

  function onDiscountPercentChange() {
    discountMode = 'percent';
    if (discountPercent < 0) discountPercent = 0;
    if (discountPercent > 100) discountPercent = 100;
    billDiscount = parseFloat(((billSubtotal * discountPercent) / 100).toFixed(2)) || 0;
    calculateTotals();
  }

  function onDiscountAmountChange() {
    discountMode = 'amount';
    const numericDiscount = parseFloat(billDiscount as any) || 0;
    if (numericDiscount < 0) {
      billDiscount = 0;
    } else if (numericDiscount > billSubtotal) {
      billDiscount = parseFloat(billSubtotal.toFixed(2));
    }
    if (billSubtotal > 0) {
      discountPercent = parseFloat(((billDiscount / billSubtotal) * 100).toFixed(2)) || 0;
    } else {
      discountPercent = 0;
    }
    calculateTotals();
  }

  function addCustomBillItem() {
    if (!customDesc) {
      alert("Please enter a custom description!");
      return;
    }
    const priceFloat = parseFloat(customPrice);
    if (isNaN(priceFloat) || priceFloat < 0) {
      alert("Please enter a valid price!");
      return;
    }

    billItems = [
      ...billItems,
      {
        item_name: customDesc.trim(),
        qty: customQty,
        buying_price: priceFloat,
        unit_price: priceFloat,
        gst_rate: 12.0, // Default for custom items, could make adjustable
        total: customQty * priceFloat,
        cgst_amount: 0,
        sgst_amount: 0,
        max_qty: 9999
      }
    ];

    customDesc = '';
    customQty = 1;
    customPrice = '';
    calculateTotals();
  }

  function removeBillItem(index: number) {
    billItems = billItems.filter((_, idx) => idx !== index);
    calculateTotals();
  }

  function updateItemQty(index: number, qty: number, inputEl?: HTMLInputElement) {
    if (qty < 1) {
      qty = 1;
    }
    const item = billItems[index];
    if (item.inventory_id && item.max_qty && qty > item.max_qty) {
      qty = item.max_qty;
      showToast(`Only ${item.max_qty} units of ${item.item_name} available in stock.`);
    }
    if (inputEl) inputEl.value = String(qty);
    billItems[index].qty = qty;
    billItems = [...billItems];
    calculateTotals();
  }

  function updateItemPrice(index: number, priceStr: string) {
    const price = parseFloat(priceStr) || 0;
    billItems[index].unit_price = price;
    billItems = [...billItems];
    calculateTotals();
  }



  function handleMobileInput(val: string) {
    if (val === '') return '';
    let cleaned = val.replace(/[^\d+]/g, '');
    if (cleaned === '+' || cleaned === '+9' || cleaned === '+91') return cleaned;

    // Strip repeated "+91" prefixes (e.g., pasting "+91..." into an auto-prefixed field)
    while (cleaned.startsWith('+91')) {
      cleaned = cleaned.substring(3);
    }
    let digits = cleaned.replace(/[^\d]/g, '');
    while (digits.startsWith('91') && digits.length > 10) {
      digits = digits.substring(2);
    }

    digits = digits.substring(0, 10);
    return '+91' + digits;
  }

  function onMobileChange(e: Event) {
    const input = e.target as HTMLInputElement;
    billMobile = handleMobileInput(input.value);
    input.value = billMobile; // Force DOM update for truncated values

    if (billMobile.length >= 4) {
      showMobileSuggest = true;
      ipcRenderer.send('search-customers', billMobile);
    } else {
      showMobileSuggest = false;
    }
  }

  function fillBillPatient(row: any) {
    billMobile = row.mobile || '';
    billName = row.name || '';
    showMobileSuggest = false;
  }

  function submitGenerateBill() {
    if (billMobile && !mobileRegex.test(billMobile)) {
      alert("Mobile Number must start with +91 followed by exactly 10 digits");
      return;
    }
    // Patient name is not mandatory
    if (billItems.length === 0) {
      alert("Add at least one item to the invoice!");
      return;
    }

    const bill = {
      patient_mobile: billMobile,
      patient_name: billName,
      subtotal: billSubtotal,
      discount: billDiscount,
      total: billTotal,
      cgst_total: billCgstTotal,
      sgst_total: billSgstTotal,
      payment_method: billPaymentMethod,
      payment_status: billPaymentStatus,
      remarks: billRemarks
    };

    ipcRenderer.send('save-bill', { bill, items: billItems, editBillId });
  }

  function clearForm() {
    editBillId = null;
    billMobile = '';
    billName = '';
    billPaymentMethod = 'Cash';
    billPaymentStatus = 'Paid';
    billRemarks = '';
    billDiscount = 0;
    discountPercent = 0;
    discountMode = 'percent';
    billSubtotal = 0;
    billTotal = 0;
    billTotalCost = 0;
    billItems = [];
    showMobileSuggest = false;
  }

  function fetchFilteredBills() {
    const term = billSearchQuery.trim();
    const year = historyYear === 'All' ? '' : historyYear;
    const month = historyMonth === 'All' ? '' : historyMonth;
    if (term) {
      ipcRenderer.send('search-bills', { term, statusFilter, year, month });
    } else {
      ipcRenderer.send('get-bills', { statusFilter, year, month });
    }
  }

  function setStatusFilter(next: 'All' | 'Paid' | 'Unpaid') {
    statusFilter = next;
    fetchFilteredBills();
  }

  function setHistoryThisMonth() {
    historyYear = currentYear;
    historyMonth = currentMonth;
    fetchFilteredBills();
  }

  function resetHistoryPeriod() {
    historyYear = 'All';
    historyMonth = 'All';
    fetchFilteredBills();
  }

  function searchInvoices() {
    clearTimeout(debounceTimeout);
    debounceTimeout = setTimeout(() => {
      fetchFilteredBills();
    }, 300);
  }

  function editInvoice(row: any) {
    editBillId = row.id;
    billMobile = row.patient_mobile || '';
    billName = row.patient_name || '';
    billPaymentMethod = row.payment_method === 'UPI / GPay' || row.payment_method === 'Online'
      ? 'UPI'
      : (row.payment_method || 'Cash');
    billPaymentStatus = row.payment_status || 'Paid';
    billRemarks = row.remarks || '';
    billDiscount = parseFloat(row.discount) || 0;
    discountMode = 'amount';

    billItems = (row.items || []).map((item: any) => {
      const matchedStock = item.inventory_id
        ? $stockRows.find((s: any) => s.id === item.inventory_id)
        : null;
      const qty = parseInt(item.qty, 10) || 1;
      const maxQty = matchedStock
        ? (matchedStock.remaining_qty + qty)
        : (item.inventory_id ? qty : 9999);
      return {
        inventory_id: item.inventory_id || null,
        item_name: item.item_name,
        qty,
        buying_price: item.buying_price ?? matchedStock?.unit_price ?? item.unit_price ?? 0,
        unit_price: parseFloat(item.unit_price) || 0,
        gst_rate: matchedStock?.gst_rate ?? 12.0,
        total: parseFloat(item.total) || 0,
        cgst_amount: parseFloat(item.cgst_amount) || 0,
        sgst_amount: parseFloat(item.sgst_amount) || 0,
        max_qty: maxQty
      };
    });

    calculateTotals();
    currentSubTab = 'pos';
    showToast(`Editing invoice INV-${row.id}`);
  }

  function changePaymentMethod(row: any, nextMethod: string) {
    const normalizedCurrent = row.payment_method === 'UPI / GPay' || row.payment_method === 'Online'
      ? 'UPI'
      : row.payment_method;
    if (nextMethod === normalizedCurrent) return;
    ipcRenderer.send('update-bill-method', {
      billId: row.id,
      paymentMethod: nextMethod,
      term: billSearchQuery.trim(),
      statusFilter,
      year: historyYear === 'All' ? '' : historyYear,
      month: historyMonth === 'All' ? '' : historyMonth
    });
    showToast(`INV-${row.id} payment method changed to ${nextMethod}`);
  }

  function togglePaymentStatus(row: any) {
    const nextStatus = row.payment_status === 'Paid' ? 'Unpaid' : 'Paid';
    if (confirm(`Do you want to change payment status of INV-${row.id} to ${nextStatus}?`)) {
      ipcRenderer.send('toggle-bill-status', {
        billId: row.id,
        status: nextStatus,
        term: billSearchQuery.trim(),
        statusFilter,
        year: historyYear === 'All' ? '' : historyYear,
        month: historyMonth === 'All' ? '' : historyMonth
      });
    }
  }

  function deleteInvoice(row: any) {
    if (confirm(`Are you sure you want to delete invoice INV-${row.id}?`)) {
      ipcRenderer.send('delete-bill', {
        billId: row.id,
        term: billSearchQuery.trim(),
        statusFilter,
        year: historyYear === 'All' ? '' : historyYear,
        month: historyMonth === 'All' ? '' : historyMonth
      });
      ipcRenderer.send('get-bill-years');
      showToast("Invoice deleted successfully!");
    }
  }

  function formatDateIST(dateVal: string | Date, includeTime = false) {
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

    return includeTime ? `${dStr} - ${tStr}` : dStr;
  }

  function compileInvoicePDF(bill: any) {
    const doc = new jsPDF({ orientation: "landscape", format: "a5" });
    const formattedDate = formatDateIST(bill.bill_date || new Date(), true);

    doc.setFont("helvetica", "bold"); doc.setFontSize(15);
    doc.text($currentSettings.pharmacy_name ?? "Friends Medicos", 105, 10, { align: "center" });
    doc.setFontSize(8.5); doc.setFont("helvetica", "normal");
    doc.text($currentSettings.pharmacy_address ?? "Main Bazar, Narnaul, 123001 (Haryana)", 105, 14.5, { align: "center" });
    doc.setFont("helvetica", "bold"); doc.text(`Contact: ${$currentSettings.pharmacy_contact ?? '+91 9999999999'}`, 105, 18.5, { align: "center" });
    
    let sub = [];
    if ($currentSettings.pharmacy_license) sub.push(`DL: ${$currentSettings.pharmacy_license}`);
    if ($currentSettings.pharmacy_gstin) sub.push(`GSTIN: ${$currentSettings.pharmacy_gstin}`);
    if (sub.length > 0) {
      doc.setFont("helvetica", "normal"); doc.setFontSize(8);
      doc.text(sub.join(' | '), 105, 22.5, { align: "center" });
    }

    // Draw Watermark (cache processed PNG data URL once per session to avoid per-bill pixel loop)
    try {
      if (!cachedWatermarkDataUrl) {
        const watermarkImg = document.getElementById('pdf-watermark') as HTMLImageElement;
        if (watermarkImg && watermarkImg.complete && watermarkImg.naturalWidth !== 0) {
          const canvas = document.createElement('canvas');
          canvas.width = watermarkImg.naturalWidth;
          canvas.height = watermarkImg.naturalHeight;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(watermarkImg, 0, 0);
            const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const data = imgData.data;
            for (let i = 0; i < data.length; i += 4) {
              const r = data[i];
              const g = data[i+1];
              const b = data[i+2];
              if (r > 240 && g > 240 && b > 240) {
                data[i+3] = 0;
              } else {
                data[i+3] = Math.round(data[i+3] * 0.10);
              }
            }
            ctx.putImageData(imgData, 0, 0);
            cachedWatermarkDataUrl = canvas.toDataURL('image/png');
          }
        }
      }
      if (cachedWatermarkDataUrl) {
        const wmSize = 110;
        doc.addImage(cachedWatermarkDataUrl, 'PNG', (210 - wmSize)/2, (148 - wmSize)/2 + 6, wmSize, wmSize);
      }
    } catch (err) {
      console.warn('Failed to add watermark to PDF', err);
    }

    const drawTableHeader = (topY: number) => {
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.5);
      doc.line(15, topY, 195, topY);
      doc.text("S.No.", 18, topY + 4.5);
      doc.text("Item Description", 35, topY + 4.5);
      doc.text("Qty", 125, topY + 4.5, { align: "center" });
      doc.text("Unit Price (Rs.)", 155, topY + 4.5, { align: "right" });
      doc.text("Total (Rs.)", 192, topY + 4.5, { align: "right" });
      doc.line(15, topY + 6.5, 195, topY + 6.5);
      doc.setFont("helvetica", "normal");
      return topY + 11.5;
    };

    doc.setFont("helvetica", "bold"); doc.setFontSize(10.5);
    doc.text("INVOICE RECEIPT", 105, 29, { align: "center" });

    doc.setFontSize(8.5); doc.setFont("helvetica", "normal");
    doc.rect(15, 32, 180, 14);
    doc.text(`Patient Name: ${bill.patient_name || ''}`, 18, 37.5);
    doc.text(`Mobile Number: ${bill.patient_mobile || ''}`, 18, 42.5);
    doc.text(`Invoice No: INV-${bill.id}`, 192, 37.5, { align: "right" });
    doc.text(`Date: ${formattedDate}`, 192, 42.5, { align: "right" });

    let y = drawTableHeader(49);

    const items = bill.items || [];
    const ROW_STEP = 5.5;
    const LINE_WRAP_STEP = 4;
    const MAX_ITEM_Y = 136;

    items.forEach((item: any, index: number) => {
      if (y > MAX_ITEM_Y) {
        doc.addPage();
        y = drawTableHeader(14);
      }

      const descriptionLines = doc.splitTextToSize(item.item_name || '', 82);
      
      doc.text((index + 1).toString(), 18, y);
      doc.text(descriptionLines[0] || '', 35, y);
      doc.text(String(item.qty ?? ''), 125, y, { align: "center" });
      doc.text(parseFloat(item.unit_price).toFixed(2), 155, y, { align: "right" });
      doc.text(parseFloat(item.total).toFixed(2), 192, y, { align: "right" });
      
      for (let i = 1; i < descriptionLines.length; i++) {
        y += LINE_WRAP_STEP;
        if (y > MAX_ITEM_Y) {
          doc.addPage();
          y = drawTableHeader(14);
        }
        doc.text(descriptionLines[i], 35, y);
      }
      
      y += ROW_STEP;
    });

    // Footer block needs ~23mm below the divider line; A5 landscape height is 148mm
    if (y > 119) {
      doc.addPage();
      y = 18;
    }

    doc.line(15, y - 1.5, 195, y - 1.5);

    doc.setFontSize(8.5); doc.setFont("helvetica", "normal");
    y += 3.5;
    doc.text("Subtotal:", 145, y, { align: "right" });
    doc.text(`Rs. ${parseFloat(bill.subtotal).toFixed(2)}`, 192, y, { align: "right" });

    y += 4.5;
    doc.text("Discount:", 145, y, { align: "right" });
    doc.text(`Rs. ${parseFloat(bill.discount).toFixed(2)}`, 192, y, { align: "right" });

    y += 5.5;
    doc.setFont("helvetica", "bold"); doc.setFontSize(9.5);
    doc.text("Grand Total:", 145, y, { align: "right" });
    doc.text(`Rs. ${parseFloat(bill.total).toFixed(2)}`, 192, y, { align: "right" });

    doc.setFont("helvetica", "normal"); doc.setFontSize(7.5);
    y += 4.5;
    const cgst = parseFloat(bill.cgst_total || 0).toFixed(2);
    const sgst = parseFloat(bill.sgst_total || 0).toFixed(2);
    doc.text(`(GST Inclusive - CGST: ${cgst} | SGST: ${sgst})`, 192, y, { align: "right" });
    doc.text(`Payment Mode: ${bill.payment_method} (${bill.payment_status})`, 15, y);

    y += 8;
    doc.setFontSize(8.5);
    doc.text(`Thank you for visiting ${$currentSettings.pharmacy_name ?? "Friends Medicos"}!`, 15, y);
    doc.text("Authorized Signature", 195, y, { align: "right" });
    doc.line(160, y - 3.5, 195, y - 3.5);

    const totalPages = doc.getNumberOfPages();
    if (totalPages > 1) {
      doc.setFontSize(7);
      doc.setFont("helvetica", "normal");
      for (let p = 1; p <= totalPages; p++) {
        doc.setPage(p);
        doc.text(`Page ${p} of ${totalPages}`, 105, 144.5, { align: "center" });
      }
    }

    return doc;
  }

  function viewInvoice(bill: any) {
    const doc = compileInvoicePDF(bill);
    previewModalData.set(bill);
    previewModalVisible.set(true);
    setTimeout(() => {
      const modal = document.getElementById('preview-modal');
      const iframe = document.getElementById('preview-iframe') as HTMLIFrameElement;
      if (modal) {
        const title = modal.querySelector('h3');
        if (title) title.innerText = `Invoice Preview — INV-${bill.id} | ${bill.patient_name}`;
      }
      if (iframe) {
        iframe.src = doc.output('bloburl');
      }
    }, 50);
  }

  function printInvoiceDirect(bill: any) {
    const doc = compileInvoicePDF(bill);
    const pdfData = doc.output('arraybuffer');
    const dateObj = bill.bill_date ? new Date(bill.bill_date) : new Date();
    const dd = String(dateObj.getDate()).padStart(2, '0');
    const mm = String(dateObj.getMonth() + 1).padStart(2, '0');
    const yyyy = dateObj.getFullYear();
    const dateStr = `${dd}-${mm}-${yyyy}`;
    const rawPatientName = String(bill.patient_name || 'Walk-in').trim() || 'Walk-in';
    const patientCleanName = rawPatientName.replace(/[<>:"/\\|?*\x00-\x1F]+/g, '_').replace(/\s+/g, '_');
    const fileName = `Receipt_INV-${bill.id}_${patientCleanName}_${dateStr}.pdf`;

    ipcRenderer.send('save-pdf', {
      fileName: fileName,
      pdfData: pdfData,
      subFolder: 'Bills'
    });
  }

  function clickOutside(node: HTMLElement, callback: () => void) {
    const handleOutsideClick = (e: MouseEvent) => {
      if (node && !node.contains(e.target as Node)) {
        callback();
      }
    };
    document.addEventListener('click', handleOutsideClick);
    return {
      destroy() {
        document.removeEventListener('click', handleOutsideClick);
      }
    };
  }
  async function exportToExcel() {
    const res = await ipcRenderer.invoke('export-excel', 'sales');
    if (res.success) {
      showToast('Export saved successfully!');
    } else if (!res.cancelled) {
      alert('Export failed: ' + res.error);
    }
  }
</script>

<div id="billing-tab" class="tab-content active">
    <div class="billing-top-bar">
        <button type="button" class="btn-sub-tab {currentSubTab === 'pos' ? 'active' : ''}" on:click={() => currentSubTab = 'pos'}>Point of Sale</button>
        <button type="button" class="btn-sub-tab {currentSubTab === 'history' ? 'active' : ''}" on:click={() => { currentSubTab = 'history'; ipcRenderer.send('get-bill-years'); fetchFilteredBills(); }}>Billing History</button>
    </div>

    {#if currentSubTab === 'pos'}
    {#if editBillId !== null}
      <div id="bill-edit-banner" style="margin-bottom: 12px; padding: 10px 14px; border-radius: var(--radius-md); background: var(--warn-soft); border: 1px solid rgba(245, 158, 11, 0.35); display: flex; justify-content: space-between; align-items: center; gap: 10px;">
        <span style="font-size: 13px; font-weight: 600; color: var(--text);">
          Editing Invoice <strong>INV-{editBillId}</strong> — saving updates stock and customer totals automatically.
        </span>
        <button type="button" class="btn-secondary" on:click={clearForm} style="padding: 5px 12px; font-size: 12px;">Cancel Edit</button>
      </div>
    {/if}
    <div class="split-viewport" style="display: flex; gap: 16px; height: calc(100% - {editBillId !== null ? '106px' : '54px'});">

        <!-- Left Side: Stock Browser Grid -->
        <div style="flex: 0.95; display: flex; flex-direction: column; gap: 12px; overflow: hidden; min-width: 0;">
            <div class="card" style="padding: 14px; display: flex; flex-direction: column; height: 100%; gap: 12px;">
                <input id="stock-browse-input" type="text" placeholder="Search stock by name, batch, or category... (press /)" bind:value={stockBrowseQuery} style="padding: 9px 13px; font-size: 13px; border-radius: var(--radius-sm); width: 100%;">
                
                <div style="flex: 1; overflow-y: auto; display: grid; grid-template-columns: repeat(auto-fill, minmax(175px, 1fr)); gap: 10px; align-content: start; padding: 2px;">
                    {#each visibleBrowseStock as row (row.id)}
                        <!-- svelte-ignore a11y-click-events-have-key-events -->
                        <!-- svelte-ignore a11y-no-static-element-interactions -->
                        <div class="stock-card" class:in-cart={cartQtyByStockId[row.id] > 0} on:click={() => addInventoryItem(row)}>
                            <div>
                                <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 6px;">
                                  <div class="stock-card-title">{row.item_name}</div>
                                  {#if cartQtyByStockId[row.id] > 0}
                                    <span class="in-cart-badge num">{cartQtyByStockId[row.id]}×</span>
                                  {/if}
                                </div>
                                <div class="stock-card-meta" style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
                                  <span>{row.category || 'Tablet'} • {row.batch_no || 'N/A'}</span>
                                  {#if stockExpiryStatusById[row.id] === 'expired'}
                                    <span class="expiry-dot expired" title="Expired ({row.expiry_date})">EXP</span>
                                  {:else if stockExpiryStatusById[row.id] === 'expiring'}
                                    <span class="expiry-dot expiring" title="Expiring soon ({row.expiry_date})">SOON</span>
                                  {/if}
                                </div>
                            </div>
                            <div class="stock-card-footer">
                                <div class="stock-card-price num">{formatINR(row.selling_price || row.unit_price || 0)}</div>
                                <div class="stock-pill {row.remaining_qty < parseInt($currentSettings.low_stock_threshold ?? '10', 10) ? 'low' : ''}">
                                    {row.remaining_qty} left
                                </div>
                            </div>
                        </div>
                    {/each}
                    {#if remainingBrowseStockCount > 0}
                        <div style="grid-column: 1 / -1; display: flex; justify-content: center; padding: 8px 0;">
                          <button type="button" class="btn-secondary" style="font-size: 12px;" on:click={() => posRenderLimit += POS_PAGE_SIZE}>
                            Show {Math.min(POS_PAGE_SIZE, remainingBrowseStockCount)} more ({remainingBrowseStockCount} remaining)
                          </button>
                        </div>
                    {/if}
                    {#if filteredBrowseStock.length === 0}
                        <div class="empty-state-box" style="grid-column: 1 / -1;">
                            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
                            <div class="empty-state-title">No matching medicines</div>
                            <div class="empty-state-hint">Try another medicine name, batch number, or category.</div>
                        </div>
                    {/if}
                </div>
            </div>
        </div>

        <!-- Right Side: Cart & Patient -->
        <div style="flex: 1.2; min-width: 470px; display: flex; flex-direction: column; gap: 12px; overflow-y: auto; padding-right: 2px;">

                <div class="card" style="padding: 14px 16px;">
                  <div style="display: flex; gap: 12px;" use:clickOutside={() => showMobileSuggest = false}>
                    <div class="form-group" style="flex: 1; margin-bottom: 0; position: relative;">
                        <label for="bill-mobile">Patient Mobile</label>
                        <input type="text" id="bill-mobile" placeholder="+91..." autocomplete="off" value={billMobile} on:input={onMobileChange} on:focus={() => { if (billMobile === '') billMobile = '+91'; showMobileSuggest = true; }} on:blur={() => { if (billMobile === '+' || billMobile === '+9' || billMobile === '+91') billMobile = ''; }}>
                        
                        {#if showMobileSuggest && mobileSuggestions.length > 0}
                          <div id="bill-mobile-suggest" class="suggestions-dropdown" style="display: block; top: 100%; z-index: 2000; min-width: 260px;">
                            {#each mobileSuggestions as row}
                              <!-- svelte-ignore a11y-click-events-have-key-events -->
                              <!-- svelte-ignore a11y-no-static-element-interactions -->
                              <div class="suggestion-item" on:click={() => fillBillPatient(row)}>
                                <strong>{row.mobile}</strong><span>{row.name}</span>
                              </div>
                            {/each}
                          </div>
                        {/if}
                    </div>
                    <div class="form-group" style="flex: 1.2; margin-bottom: 0;">
                        <label for="bill-name">Patient Name</label>
                        <input type="text" id="bill-name" placeholder="Patient Name" bind:value={billName}>
                    </div>
                  </div>
                </div>

            <div class="card" style="padding: 14px 16px; flex: 1; display: flex; flex-direction: column; gap: 10px; min-height: 220px;">
                <div style="display: flex; justify-content: space-between; align-items: center;">
                    <span class="section-label" style="margin: 0;">Basket ({billItems.length})</span>
                    {#if billItems.length > 0 && editBillId === null}
                      <button type="button" class="btn-clear" on:click={clearForm} style="padding: 4px 10px; font-size: 11px;">Clear</button>
                    {/if}
                </div>

                <div class="table-wrap" style="flex: 1; max-height: 260px;">
                    <table style="font-size: 12px; table-layout: fixed;">
                        <thead>
                            <tr>
                                <th style="padding: 8px 8px;">Item</th>
                                <th style="padding: 8px 4px; text-align: center; width: 88px;">Qty</th>
                                <th style="padding: 8px 6px; text-align: right; width: 74px;">Buy</th>
                                <th style="padding: 8px 6px; text-align: right; width: 68px;">Sell</th>
                                <th style="padding: 8px 8px; text-align: right; width: 88px;">Total</th>
                                <th style="padding: 8px 4px; text-align: center; width: 30px;"></th>
                            </tr>
                        </thead>
                        <tbody id="bill-items-table-body">
                          {#each billItems as item, index}
                            <tr>
                              <td style="padding: 7px 8px; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;" title={item.item_name}>{item.item_name}</td>
                              <td style="padding: 7px 4px; text-align: center;">
                                <div class="qty-stepper">
                                  <button type="button" on:click={() => updateItemQty(index, item.qty - 1)} aria-label="Decrease quantity">−</button>
                                  <input type="number" value={item.qty} min="1" max={item.inventory_id ? item.max_qty : undefined} on:input={(e) => updateItemQty(index, parseInt(e.currentTarget.value) || 1, e.currentTarget)} />
                                  <button type="button" on:click={() => updateItemQty(index, item.qty + 1)} aria-label="Increase quantity">+</button>
                                </div>
                              </td>
                              <td style="padding: 7px 6px; text-align: right; color: var(--text-muted); font-size: 11px;">
                                {formatINR(item.buying_price || 0)}
                              </td>
                              <td style="padding: 7px 6px; text-align: right;">
                                <input type="number" value={item.unit_price} min="0" step="any" on:input={(e) => updateItemPrice(index, e.currentTarget.value)}
                                  style="width: 60px; text-align: right; padding: 4px 5px; font-size: 12px;" />
                              </td>
                              <td style="padding: 7px 8px; text-align: right; font-weight: 600;">{formatINR(item.total)}</td>
                              <td style="padding: 7px 4px; text-align: center;">
                                <!-- svelte-ignore a11y-click-events-have-key-events -->
                                <!-- svelte-ignore a11y-no-static-element-interactions -->
                                <span class="delete-row-btn" on:click={() => removeBillItem(index)}>✕</span>
                              </td>
                            </tr>
                          {/each}
                          {#if billItems.length === 0}
                            <tr>
                              <td colspan="6" style="padding: 0; border: none;">
                                <div class="empty-state-box" style="padding: 16px 14px; gap: 4px;">
                                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><line x1="3" y1="6" x2="21" y2="6"/><path d="M16 10a4 4 0 0 1-8 0"/></svg>
                                  <div class="empty-state-title">Basket is empty</div>
                                  <div class="empty-state-hint">Click any medicine card on the left or add a custom item below.</div>
                                </div>
                              </td>
                            </tr>
                          {/if}
                        </tbody>
                    </table>
                </div>

                <!-- Add Custom Item Row -->
                <div style="display: flex; gap: 8px; align-items: flex-end; border-top: 1px dashed var(--border); padding-top: 10px;">
                    <div class="form-group" style="flex: 2; margin-bottom: 0;">
                        <label for="bill-custom-desc" style="font-size: 11px;">Custom Description</label>
                        <input type="text" id="bill-custom-desc" placeholder="e.g. Delivery Charge / Misc Item"
                            style="padding: 6px 10px; font-size: 12px; height: 34px;" bind:value={customDesc}>
                    </div>
                    <div class="form-group" style="flex: 0.55; margin-bottom: 0;">
                        <label for="bill-custom-qty" style="font-size: 11px;">Qty</label>
                        <input type="number" id="bill-custom-qty" min="1"
                            style="padding: 6px 8px; font-size: 12px; text-align: center; height: 34px;" bind:value={customQty}>
                    </div>
                    <div class="form-group" style="flex: 0.8; margin-bottom: 0;">
                        <label for="bill-custom-price" style="font-size: 11px;">Price (Rs.)</label>
                        <input type="number" id="bill-custom-price" placeholder="0.00" min="0"
                            style="padding: 6px 8px; font-size: 12px; text-align: right; height: 34px;" bind:value={customPrice}>
                    </div>
                    <button type="button" class="btn-secondary" on:click={addCustomBillItem}
                        style="padding: 0 14px; font-size: 12px; height: 34px;">+ Add</button>
                </div>
            </div>

            <div class="card" style="padding: 16px; display: flex; flex-direction: column; gap: 12px;">
                <div style="display: grid; grid-template-columns: 1fr 1.05fr; gap: 14px; align-items: stretch;">
                    <div style="display: flex; flex-direction: column; gap: 10px;">
                        <div style="display: flex; gap: 10px;">
                            <div class="form-group" style="flex: 1; margin-bottom: 0;">
                                <label for="bill-payment-method">Method</label>
                                <select id="bill-payment-method" bind:value={billPaymentMethod}>
                                    <option value="Cash">Cash</option>
                                    <option value="UPI">UPI</option>
                                    <option value="Card">Card</option>
                                </select>
                            </div>
                            <div class="form-group" style="flex: 1; margin-bottom: 0;">
                                <label for="bill-payment-status">Status</label>
                                <select id="bill-payment-status" bind:value={billPaymentStatus}>
                                    <option value="Paid">Paid</option>
                                    <option value="Unpaid">Unpaid</option>
                                </select>
                            </div>
                        </div>
                        <div class="form-group" style="margin-bottom: 0;">
                            <label for="bill-remarks">Remarks / Notes</label>
                            <input type="text" id="bill-remarks" bind:value={billRemarks}
                                placeholder="Optional note...">
                        </div>
                    </div>

                    <!-- Bill Summary Card -->
                    <div class="bill-summary-box num">
                        <div style="display: flex; justify-content: space-between; font-size: 12px; color: var(--text-muted);">
                            <span>Subtotal</span>
                            <span id="bill-sum-subtotal" style="font-weight: 600; color: var(--text);">{formatINR(billSubtotal)}</span>
                        </div>
                        <div style="display: flex; justify-content: space-between; align-items: center; gap: 6px; font-size: 12px; color: var(--text-muted); white-space: nowrap;">
                            <span>Discount</span>
                            <div style="display: inline-flex; align-items: center; gap: 4px;">
                                <input type="number" id="bill-discount-pct" min="0" max="100" placeholder="%" bind:value={discountPercent} on:input={onDiscountPercentChange}
                                    style="width: 48px; padding: 3px 5px; font-size: 12px; text-align: right;">
                                <span>%</span>
                                <span style="margin: 0 2px; color: var(--border-strong);">|</span>
                                <span>Rs.</span>
                                <input type="number" id="bill-discount" min="0" bind:value={billDiscount} on:input={onDiscountAmountChange}
                                    style="width: 60px; padding: 3px 5px; font-size: 12px; text-align: right;">
                            </div>
                        </div>
                        <div style="display: flex; justify-content: space-between; align-items: baseline; font-weight: 800; font-size: 16px; border-top: 1px solid var(--border); padding-top: 8px; color: var(--primary);">
                            <span>Total</span>
                            <span id="bill-sum-total">{formatINR(billTotal)}</span>
                        </div>
                        <div style="display: flex; justify-content: space-between; font-size: 10px; color: var(--text-muted);">
                            <span>Est. Buying Cost (Ref.)</span>
                            <span>{formatINR(billTotalCost)}</span>
                        </div>
                    </div>
                </div>

                <button class="btn-primary" on:click={submitGenerateBill}
                    style="width: 100%; margin-top: 5px; font-size: 14px; padding: 10px 0; border-radius: 8px;">
                    {editBillId !== null ? `Update Bill INV-${editBillId} & Print Receipt` : 'Generate Bill & Print Receipt'}
                </button>
            </div>
        </div>

    </div>

    {:else}
    <!-- Billing History -->
    <div class="card" style="display: flex; flex-direction: column; padding: 18px; gap: 14px; height: calc(100% - 54px);">
        <div style="display: flex; flex-direction: column; gap: 12px; border-bottom: 1px solid var(--border); padding-bottom: 12px;">
            <div style="display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap;">
                <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap;">
                    <h2 style="margin: 0; font-size: 17px;">Billing History</h2>
                    <span id="billing-history-summary" class="history-summary-pill num">
                        {$billingHistory.length} bill{$billingHistory.length === 1 ? '' : 's'} • Total: <strong>{formatINR(historyFilteredTotal)}</strong>
                    </span>
                </div>
                <button type="button" class="btn-primary" on:click={exportToExcel} style="padding: 7px 14px; font-size: 12px;">
                    Export Excel
                </button>
            </div>
            <div style="display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap;">
                <div style="display: flex; gap: 8px; align-items: center; flex-wrap: wrap;">
                    <div class="bill-status-toggle" role="group" aria-label="Filter bills by payment status">
                        <button type="button" class:active={statusFilter === 'All'} on:click={() => setStatusFilter('All')}>All</button>
                        <button type="button" class:active={statusFilter === 'Paid'} on:click={() => setStatusFilter('Paid')}>Paid</button>
                        <button type="button" class:active={statusFilter === 'Unpaid'} on:click={() => setStatusFilter('Unpaid')}>Unpaid</button>
                    </div>
                    <select id="bill-month-select" bind:value={historyMonth} on:change={fetchFilteredBills}
                        style="width: auto; min-width: 122px; padding: 5px 9px; font-size: 12px; height: 34px;">
                        <option value="All">All Months</option>
                        {#each MONTHS as m}
                            <option value={m.value}>{m.label}</option>
                        {/each}
                    </select>
                    <select id="bill-year-select" bind:value={historyYear} on:change={fetchFilteredBills}
                        style="width: auto; min-width: 88px; padding: 5px 9px; font-size: 12px; height: 34px;">
                        <option value="All">All Years</option>
                        {#each availableYears as yr}
                            <option value={yr}>{yr}</option>
                        {/each}
                    </select>
                    {#if historyYear !== currentYear || historyMonth !== currentMonth}
                        <button type="button" class="btn-secondary" on:click={setHistoryThisMonth} style="padding: 0 11px; font-size: 12px; height: 34px;">This Month</button>
                    {/if}
                    {#if isHistoryPeriodFiltered}
                        <button type="button" class="btn-secondary" on:click={resetHistoryPeriod} style="padding: 0 11px; font-size: 12px; height: 34px;">All Time</button>
                    {/if}
                </div>
                <input type="text" id="bill-search-input" on:input={searchInvoices} bind:value={billSearchQuery}
                    placeholder="Search patient name or mobile..."
                    style="width: 240px; padding: 6px 11px; font-size: 12px; height: 34px;">
            </div>
        </div>

        <div class="table-wrap" style="flex: 1;">
            <table style="font-size: 13px;">
                <thead>
                    <tr>
                        <th style="width: 72px;">Inv No</th>
                        <th style="width: 96px;">Date</th>
                        <th>Patient</th>
                        <th style="width: 150px;">Remarks</th>
                        <th style="text-align: right; width: 110px;">Amount</th>
                        <th style="text-align: center; width: 96px;">Method</th>
                        <th style="text-align: center; width: 84px;">Status</th>
                        <th style="text-align: right; width: 175px;">Actions</th>
                    </tr>
                </thead>
                <tbody id="billing-history-table-body">
                    {#each $billingHistory as row}
                    <tr style="border-bottom: 1px solid var(--border); height: 45px;">
                        <td style="padding: 5px 8px;"><span class="inv-id-pill">INV-{row.id}</span></td>
                        <td style="padding: 5px 8px;">{formatDateIST(row.bill_date)}</td>
                        <td style="padding: 5px 8px;">
                            <strong>{row.patient_name}</strong><br><small>{row.patient_mobile}</small>
                        </td>
                        <td style="padding: 5px 8px; max-width: 140px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;" title={row.remarks || ''}>
                            {row.remarks || '--'}
                        </td>
                        <td style="padding: 5px 8px; text-align: right; font-weight: 600;">{formatINR(row.total)}</td>
                        <td style="padding: 5px 8px; text-align: center;">
                            <select
                                class="payment-method-select"
                                aria-label="Payment method for INV-{row.id}"
                                value={row.payment_method === 'UPI / GPay' || row.payment_method === 'Online' ? 'UPI' : row.payment_method}
                                on:change={(e) => changePaymentMethod(row, e.currentTarget.value)}
                            >
                                <option value="Cash">Cash</option>
                                <option value="UPI">UPI</option>
                                <option value="Card">Card</option>
                            </select>
                        </td>
                        <td style="padding: 5px 8px; text-align: center;">
                            <!-- svelte-ignore a11y-click-events-have-key-events -->
                            <!-- svelte-ignore a11y-no-static-element-interactions -->
                            <span class="status-pill {row.payment_status === 'Paid' ? 'paid' : 'unpaid'}" on:click={() => togglePaymentStatus(row)}>
                            {row.payment_status}
                            </span>
                        </td>
                        <td style="padding: 5px 8px; text-align: right;">
                            <div style="display: flex; gap: 8px; justify-content: flex-end; align-items: center; font-size: 12px;">
                            <!-- svelte-ignore a11y-click-events-have-key-events -->
                            <!-- svelte-ignore a11y-no-static-element-interactions -->
                            <span class="action-link" on:click={() => editInvoice(row)}>Edit</span>
                            <!-- svelte-ignore a11y-click-events-have-key-events -->
                            <!-- svelte-ignore a11y-no-static-element-interactions -->
                            <span class="action-link" on:click={() => viewInvoice(row)}>View</span>
                            <!-- svelte-ignore a11y-click-events-have-key-events -->
                            <!-- svelte-ignore a11y-no-static-element-interactions -->
                            <span class="action-link" on:click={() => printInvoiceDirect(row)}>Print</span>
                            <!-- svelte-ignore a11y-click-events-have-key-events -->
                            <!-- svelte-ignore a11y-no-static-element-interactions -->
                            <span class="delete-row-btn" on:click={() => deleteInvoice(row)}>✕</span>
                            </div>
                        </td>
                    </tr>
                    {/each}
                    {#if $billingHistory.length === 0}
                    <tr>
                        <td colspan="8" style="padding: 0; border: none;">
                          <div class="empty-state-box">
                            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>
                            <div class="empty-state-title">
                              {#if statusFilter === 'Paid'}
                                No paid invoices found{selectedPeriodLabel ? ` for ${selectedPeriodLabel}` : ''}.
                              {:else if statusFilter === 'Unpaid'}
                                No unpaid invoices found{selectedPeriodLabel ? ` for ${selectedPeriodLabel}` : ''}.
                              {:else}
                                No invoices generated{selectedPeriodLabel ? ` for ${selectedPeriodLabel}` : ''}.
                              {/if}
                            </div>
                            <div class="empty-state-hint">
                              {selectedPeriodLabel ? `No matching records for ${selectedPeriodLabel}. Try switching period or status filter.` : 'Create a bill from the Point of Sale tab to see it here.'}
                            </div>
                          </div>
                        </td>
                    </tr>
                    {/if}
                </tbody>
            </table>
        </div>
    </div>
    {/if}
</div>

<style>
  .stock-card {
    border: 1px solid var(--card-border);
    border-radius: var(--radius-md);
    padding: 12px;
    min-height: 94px;
    cursor: pointer;
    background: var(--surface-bg);
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 10px;
    transition: border-color 0.12s ease;
  }
  .stock-card:hover {
    border-color: var(--primary);
  }
  .stock-card:active {
    background: var(--primary-soft);
  }
  .stock-card.in-cart {
    border-color: var(--primary);
    background: var(--primary-soft);
  }
  .in-cart-badge {
    font-size: 10px;
    font-weight: 800;
    padding: 2px 6px;
    border-radius: 999px;
    background: var(--primary);
    color: #ffffff;
    flex-shrink: 0;
  }
  .bill-summary-box {
    background: var(--surface-bg);
    padding: 12px 14px;
    border-radius: var(--radius-md);
    border: 1px solid var(--border);
    display: flex;
    flex-direction: column;
    gap: 8px;
    justify-content: center;
  }
  .inv-id-pill {
    display: inline-block;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 11px;
    font-weight: 600;
    padding: 2px 6px;
    border-radius: 5px;
    background: var(--surface-bg);
    border: 1px solid var(--border);
    color: var(--text);
  }
  .status-pill {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 58px;
    cursor: pointer;
    font-weight: 700;
    padding: 3px 9px;
    border-radius: 999px;
    font-size: 11px;
    transition: opacity 0.15s ease;
  }
  .status-pill:hover {
    opacity: 0.85;
  }
  .status-pill.paid {
    background: var(--success-soft);
    color: var(--success);
  }
  .status-pill.unpaid {
    background: var(--danger-soft);
    color: var(--danger);
  }
  .stock-card-title {
    font-weight: 600;
    font-size: 13px;
    line-height: 1.35;
    color: var(--text);
    margin-bottom: 3px;
  }
  .stock-card-meta {
    font-size: 11px;
    color: var(--text-muted);
  }
  .stock-card-footer {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 6px;
  }
  .stock-card-price {
    color: var(--primary);
    font-weight: 700;
    font-size: 14px;
  }
  .stock-pill {
    font-size: 10px;
    font-weight: 700;
    padding: 3px 7px;
    border-radius: 999px;
    background: var(--success-soft);
    color: var(--success);
    font-variant-numeric: tabular-nums;
  }
  .stock-pill.low {
    background: var(--danger-soft);
    color: var(--danger);
  }
  .qty-stepper {
    display: inline-flex;
    align-items: center;
    border: 1px solid var(--border-strong);
    border-radius: 6px;
    overflow: hidden;
    background: var(--card-bg);
  }
  .qty-stepper button {
    width: 22px;
    height: 24px;
    border: none;
    background: var(--surface-bg);
    color: var(--text);
    font-size: 13px;
    font-weight: 700;
    cursor: pointer;
    padding: 0;
    line-height: 1;
  }
  .qty-stepper button:hover {
    background: var(--primary-soft);
    color: var(--primary);
  }
  .qty-stepper input {
    width: 36px;
    height: 24px;
    border: none;
    border-left: 1px solid var(--border);
    border-right: 1px solid var(--border);
    border-radius: 0;
    text-align: center;
    padding: 0 2px;
    font-size: 12px;
    font-weight: 600;
    background: var(--card-bg);
  }
  .qty-stepper input:focus {
    box-shadow: none;
  }
  .history-summary-pill {
    font-size: 12px;
    color: var(--text-muted);
    background: var(--surface-bg);
    border: 1px solid var(--border);
    border-radius: 999px;
    padding: 3px 10px;
  }
  .history-summary-pill strong {
    color: var(--text);
  }
  .bill-status-toggle {
    display: inline-flex;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    overflow: hidden;
    background: var(--surface-bg);
    height: 34px;
  }
  .expiry-dot {
    font-size: 9px;
    font-weight: 800;
    letter-spacing: 0.04em;
    padding: 1px 5px;
    border-radius: 4px;
  }
  .expiry-dot.expired {
    background: var(--danger-soft);
    color: var(--danger);
  }
  .expiry-dot.expiring {
    background: var(--warn-soft);
    color: var(--warn);
  }
  .bill-status-toggle button {
    background: transparent;
    border: none;
    border-right: 1px solid var(--border);
    padding: 0 12px;
    font-size: 12px;
    font-weight: 600;
    color: var(--text-muted);
    cursor: pointer;
    transition: background 0.15s ease, color 0.15s ease;
  }
  .bill-status-toggle button:last-child {
    border-right: none;
  }
  .bill-status-toggle button:hover:not(.active) {
    background: var(--table-hover-bg);
    color: var(--text);
  }
  .bill-status-toggle button.active {
    background: var(--primary);
    color: #ffffff;
  }
  .payment-method-select {
    width: auto;
    min-width: 74px;
    padding: 3px 7px;
    font-size: 11px;
    font-weight: 600;
    border-radius: 999px;
    border: 1px solid var(--border-strong);
    background: var(--surface-bg);
    color: var(--text);
    cursor: pointer;
  }
  .payment-method-select:hover {
    border-color: var(--primary);
  }
</style>
