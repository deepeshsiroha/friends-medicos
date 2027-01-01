<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import { 
    billingHistory, previewModalVisible, previewModalData, showToast, currentSettings, stockRows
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

  let unsubCustomerSearch: (() => void) | undefined;
  let unsubBillDetails: (() => void) | undefined;
  let unsubBillYears: (() => void) | undefined;

  onMount(() => {
    // Initial fetch for billing list
    unsubCustomerSearch = ipcRenderer.on('customers-search-data', handleCustomerSearchData);
    unsubBillDetails = ipcRenderer.on('bill-details-data', handleBillDetailsData);
    unsubBillYears = ipcRenderer.on('bill-years-data', (_event: any, years: string[]) => {
      if (Array.isArray(years) && years.length > 0) availableYears = years;
    });
    ipcRenderer.send('get-bills');
    ipcRenderer.send('get-bill-years');
    window.addEventListener('auto-print-invoice-saved', handleAutoPrintOnSave);
    window.addEventListener('bill-saved-clear-form', handleBillSavedClearForm);
  });

  onDestroy(() => {
    if (unsubCustomerSearch) unsubCustomerSearch();
    if (unsubBillDetails) unsubBillDetails();
    if (unsubBillYears) unsubBillYears();
    window.removeEventListener('auto-print-invoice-saved', handleAutoPrintOnSave);
    window.removeEventListener('bill-saved-clear-form', handleBillSavedClearForm);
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

    doc.setFont("helvetica", "bold"); doc.setFontSize(16);
    doc.text($currentSettings.pharmacy_name ?? "Friends Medicos", 105, 12, { align: "center" });
    doc.setFontSize(9); doc.setFont("helvetica", "normal");
    doc.text($currentSettings.pharmacy_address ?? "Main Bazar, Narnaul, 123001 (Haryana)", 105, 17, { align: "center" });
    doc.setFont("helvetica", "bold"); doc.text(`Contact: ${$currentSettings.pharmacy_contact ?? '+91 9999999999'}`, 105, 22, { align: "center" });
    
    let sub = [];
    if ($currentSettings.pharmacy_license) sub.push(`DL: ${$currentSettings.pharmacy_license}`);
    if ($currentSettings.pharmacy_gstin) sub.push(`GSTIN: ${$currentSettings.pharmacy_gstin}`);
    if (sub.length > 0) {
      doc.setFont("helvetica", "normal"); doc.text(sub.join(' | '), 105, 26, { align: "center" });
    }

    // Draw Watermark
    try {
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
          const wmBase64 = canvas.toDataURL('image/png');
          const wmSize = 140;
          doc.addImage(wmBase64, 'PNG', (210 - wmSize)/2, (148 - wmSize)/2 + 5, wmSize, wmSize);
        }
      }
    } catch (err) {
      console.warn('Failed to add watermark to PDF', err);
    }

    doc.setFont("helvetica", "bold"); doc.setFontSize(12);
    doc.text("INVOICE RECEIPT", 105, 34, { align: "center" });

    doc.setFontSize(9); doc.setFont("helvetica", "normal");
    doc.rect(15, 38, 180, 18);
    doc.text(`Patient Name: ${bill.patient_name}`, 18, 44);
    doc.text(`Mobile Number: ${bill.patient_mobile}`, 18, 51);
    doc.text(`Invoice No: INV-${bill.id}`, 192, 44, { align: "right" });
    doc.text(`Date: ${formattedDate}`, 192, 51, { align: "right" });

    let y = 69;
    doc.setFont("helvetica", "bold");
    doc.line(15, 57, 195, 57);
    doc.text("S.No.", 18, 62);
    doc.text("Item Description", 35, 62);
    doc.text("Qty", 125, 62, { align: "center" });
    doc.text("Unit Price (Rs.)", 155, 62, { align: "right" });
    doc.text("Total (Rs.)", 192, 62, { align: "right" });
    doc.line(15, 64, 195, 64);

    doc.setFont("helvetica", "normal");
    const items = bill.items || [];
    items.forEach((item: any, index: number) => {
      if (y > 130) {
        doc.addPage();
        y = 15;
        doc.setFont("helvetica", "bold");
        doc.line(15, y, 195, y);
        doc.text("S.No.", 18, y + 5);
        doc.text("Item Description", 35, y + 5);
        doc.text("Qty", 125, y + 5, { align: "center" });
        doc.text("Unit Price (Rs.)", 155, y + 5, { align: "right" });
        doc.text("Total (Rs.)", 192, y + 5, { align: "right" });
        doc.line(15, y + 7, 195, y + 7);
        y += 12;
        doc.setFont("helvetica", "normal");
      }

      const descriptionLines = doc.splitTextToSize(item.item_name || '', 75);
      
      doc.text((index + 1).toString(), 18, y);
      doc.text(descriptionLines[0] || '', 35, y);
      doc.text(item.qty.toString(), 125, y, { align: "center" });
      doc.text(parseFloat(item.unit_price).toFixed(2), 155, y, { align: "right" });
      doc.text(parseFloat(item.total).toFixed(2), 192, y, { align: "right" });
      
      for (let i = 1; i < descriptionLines.length; i++) {
        y += 5;
        if (y > 135) {
          doc.addPage();
          y = 15;
          doc.setFont("helvetica", "normal");
        }
        doc.text(descriptionLines[i], 35, y);
      }
      
      y += 8;
    });

    if (y > 115) {
      doc.addPage();
      y = 15;
    }

    doc.line(15, y - 2, 195, y - 2);

    y += 4;
    doc.text("Subtotal:", 145, y, { align: "right" });
    doc.text(`Rs. ${parseFloat(bill.subtotal).toFixed(2)}`, 192, y, { align: "right" });

    y += 5;
    doc.text("Discount:", 145, y, { align: "right" });
    doc.text(`Rs. ${parseFloat(bill.discount).toFixed(2)}`, 192, y, { align: "right" });

    y += 6;
    doc.setFont("helvetica", "bold"); doc.setFontSize(10);
    doc.text("Grand Total:", 145, y, { align: "right" });
    doc.text(`Rs. ${parseFloat(bill.total).toFixed(2)}`, 192, y, { align: "right" });

    doc.setFont("helvetica", "normal"); doc.setFontSize(8);
    y += 5;
    const cgst = parseFloat(bill.cgst_total || 0).toFixed(2);
    const sgst = parseFloat(bill.sgst_total || 0).toFixed(2);
    doc.text(`(GST Inclusive - CGST: ${cgst} | SGST: ${sgst})`, 192, y, { align: "right" });
    doc.text(`Payment Mode: ${bill.payment_method} (${bill.payment_status})`, 15, y);

    y += 12;
    doc.setFontSize(9);
    doc.text(`Thank you for visiting ${$currentSettings.pharmacy_name ?? "Friends Medicos"}!`, 15, y);
    doc.text("Authorized Signature", 195, y, { align: "right" });
    doc.line(160, y - 4, 195, y - 4);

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
    <div class="billing-top-bar" style="margin-bottom: 15px; display: flex; gap: 10px;">
        <button class="btn-sub-tab {currentSubTab === 'pos' ? 'active' : ''}" on:click={() => currentSubTab = 'pos'}>Point of Sale</button>
        <button class="btn-sub-tab {currentSubTab === 'history' ? 'active' : ''}" on:click={() => { currentSubTab = 'history'; ipcRenderer.send('get-bill-years'); fetchFilteredBills(); }}>Billing History</button>
    </div>

    {#if currentSubTab === 'pos'}
    {#if editBillId !== null}
      <div id="bill-edit-banner" style="margin-bottom: 12px; padding: 10px 14px; border-radius: 8px; background: rgba(245, 158, 11, 0.15); border: 1px solid var(--edit-mode); display: flex; justify-content: space-between; align-items: center; gap: 10px;">
        <span style="font-size: 13px; font-weight: 600; color: var(--text);">
          Editing Invoice <strong>INV-{editBillId}</strong> — saving will update stock and customer totals automatically.
        </span>
        <button type="button" class="btn-secondary" on:click={clearForm} style="padding: 5px 12px; font-size: 12px;">Cancel Edit</button>
      </div>
    {/if}
    <div class="split-viewport" style="display: flex; gap: 20px; height: calc(100% - {editBillId !== null ? '100px' : '50px'});">

        <!-- Left Side: Stock Browser Grid -->
        <div style="flex: 1.2; display: flex; flex-direction: column; gap: 15px; overflow: hidden; position: relative; z-index: 10;">
            <div class="card" style="padding: 15px; display: flex; flex-direction: column; height: 100%; gap: 10px; background: var(--bg); border: none;">
                <input type="text" placeholder="🔍 Search stock by name, batch, category..." bind:value={stockBrowseQuery} style="padding: 10px 14px; font-size: 14px; border-radius: 8px; border: 1px solid var(--border); background: var(--card-bg); color: var(--text); width: 100%;">
                
                <div style="flex: 1; overflow-y: auto; display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 12px; align-content: start; padding-right: 5px; padding-top: 5px;">
                    {#each filteredBrowseStock as row}
                        <!-- svelte-ignore a11y-click-events-have-key-events -->
                        <!-- svelte-ignore a11y-no-static-element-interactions -->
                        <div class="stock-card" on:click={() => addInventoryItem(row)} style="border: 1px solid var(--card-border); border-radius: 8px; padding: 12px; cursor: pointer; background: var(--card-bg); transition: transform 0.1s, border-color 0.1s; display: flex; flex-direction: column; justify-content: space-between;">
                            <div>
                                <div style="font-weight: 600; margin-bottom: 4px; font-size: 14px; line-height: 1.3;">{row.item_name}</div>
                                <div style="font-size: 12px; color: var(--text-muted); margin-bottom: 12px;">{row.category || 'Tablet'} • {row.batch_no || 'N/A'}</div>
                            </div>
                            <div style="display: flex; justify-content: space-between; align-items: flex-end;">
                                <div style="color: var(--primary); font-weight: bold; font-size: 15px;">₹{parseFloat(row.selling_price || row.unit_price || 0).toFixed(2)}</div>
                                <div style="font-size: 11px; font-weight: 600; padding: 3px 6px; border-radius: 4px; background: rgba(var(--primary-rgb), 0.1);">Stock: {row.remaining_qty}</div>
                            </div>
                        </div>
                    {/each}
                    {#if filteredBrowseStock.length === 0}
                        <div style="grid-column: 1 / -1; padding: 30px; text-align: center; color: var(--text-muted);">
                            No available stock matching your search.
                        </div>
                    {/if}
                </div>
            </div>
        </div>

        <!-- Right Side: Cart & Patient -->
        <div style="flex: 1; display: flex; flex-direction: column; gap: 15px; overflow-y: auto; padding-right: 4px;">

                <div style="display: flex; gap: 12px;" use:clickOutside={() => showMobileSuggest = false}>
                    <div class="form-group" style="flex: 1; position: relative;">
                        <label for="bill-mobile">Patient Mobile</label>
                        <input type="text" id="bill-mobile" placeholder="+91..." autocomplete="off" value={billMobile} on:input={onMobileChange} on:focus={() => { if (billMobile === '') billMobile = '+91'; showMobileSuggest = true; }} on:blur={() => { if (billMobile === '+' || billMobile === '+9' || billMobile === '+91') billMobile = ''; }}>
                        
                        {#if showMobileSuggest && mobileSuggestions.length > 0}
                          <div id="bill-mobile-suggest" class="suggestions-dropdown" style="display: block; top: 100%; z-index: 2000; min-width: 280px;">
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
                    <div class="form-group" style="flex: 1.2;">
                        <label for="bill-name">Patient Name</label>
                        <input type="text" id="bill-name" placeholder="Patient Name" bind:value={billName}>
                    </div>
                </div>

            <div class="card" style="padding: 20px; flex: 1; display: flex; flex-direction: column; gap: 12px; position: relative; z-index: 5;">
                <div style="display: flex; justify-content: space-between; align-items: center;">
                    <span class="section-label" style="margin-top: 0; margin-bottom: 0;">Basket</span>
                </div>

                <div style="flex: 1; overflow-y: auto; max-height: 250px; border: 1px solid var(--border); border-radius: 6px; background: rgba(0,0,0,0.01);">
                    <table style="width: 100%; border-collapse: collapse; font-size: 13px;">
                        <thead>
                            <tr style="background: rgba(0,0,0,0.02); text-align: left; font-size: 13px; color: var(--text-muted);">
                                <th style="padding: 8px 10px;">Item Description</th>
                                <th style="padding: 8px 10px; text-align: center; width: 60px;">Qty</th>
                                <th style="padding: 8px 10px; text-align: right; width: 80px;">Buy (₹)</th>
                                <th style="padding: 8px 10px; text-align: right; width: 90px;">Sell (₹)</th>
                                <th style="padding: 8px 10px; text-align: right; width: 100px;">Total</th>
                                <th style="padding: 8px 10px; text-align: center; width: 50px;">Remove</th>
                            </tr>
                        </thead>
                        <tbody id="bill-items-table-body">
                          {#each billItems as item, index}
                            <tr style="border-bottom: 1px solid var(--border); height: 40px;">
                              <td style="padding: 5px 10px;">{item.item_name}</td>
                              <td style="padding: 5px 10px; text-align: center;">
                                <input type="number" value={item.qty} min="1" max={item.inventory_id ? item.max_qty : undefined} on:input={(e) => updateItemQty(index, parseInt(e.currentTarget.value) || 1, e.currentTarget)}
                                  style="width: 50px; text-align: center; border: 1px solid var(--border); border-radius: 4px; padding: 2px; background: var(--bg); color: var(--text);" />
                              </td>
                              <td style="padding: 5px 10px; text-align: right; color: var(--text-muted); font-size: 12px; vertical-align: middle;">
                                ₹{parseFloat(item.buying_price || 0).toFixed(2)}
                              </td>
                              <td style="padding: 5px 10px; text-align: right;">
                                <input type="number" value={item.unit_price} min="0" step="any" on:input={(e) => updateItemPrice(index, e.currentTarget.value)}
                                  style="width: 70px; text-align: right; border: 1px solid var(--border); border-radius: 4px; padding: 2px; background: var(--bg); color: var(--text);" />
                              </td>
                              <td style="padding: 5px 10px; text-align: right; font-weight: 500;">₹{item.total.toFixed(2)}</td>
                              <td style="padding: 5px 10px; text-align: center;">
                                <!-- svelte-ignore a11y-click-events-have-key-events -->
                                <!-- svelte-ignore a11y-no-static-element-interactions -->
                                <span class="delete-row-btn" on:click={() => removeBillItem(index)} style="cursor: pointer; color: var(--warn); font-weight: bold;">✕</span>
                              </td>
                            </tr>
                          {/each}
                          {#if billItems.length === 0}
                            <tr>
                              <td colspan="6" style="padding: 20px; text-align: center; color: var(--text-muted);">
                                No items added. Search stock or add a custom item.
                              </td>
                            </tr>
                          {/if}
                        </tbody>
                    </table>
                </div>

                <!-- Add Custom Item Row -->
                <div style="display: flex; gap: 8px; align-items: flex-end; border-top: 1px dashed var(--border); padding-top: 12px;">
                    <div class="form-group" style="flex: 2; margin-bottom: 0;">
                        <label for="bill-custom-desc" style="font-size: 11px;">Custom Description</label>
                        <input type="text" id="bill-custom-desc" placeholder="e.g. Delivery Charge / Misc Item"
                            style="padding: 6px 10px; font-size: 12px;" bind:value={customDesc}>
                    </div>
                    <div class="form-group" style="flex: 0.5; margin-bottom: 0;">
                        <label for="bill-custom-qty" style="font-size: 11px;">Qty</label>
                        <input type="number" id="bill-custom-qty" min="1"
                            style="padding: 6px 10px; font-size: 12px; text-align: center;" bind:value={customQty}>
                    </div>
                    <div class="form-group" style="flex: 0.8; margin-bottom: 0;">
                        <label for="bill-custom-price" style="font-size: 11px;">Price (₹)</label>
                        <input type="number" id="bill-custom-price" placeholder="Price" min="0"
                            style="padding: 6px 10px; font-size: 12px; text-align: right;" bind:value={customPrice}>
                    </div>
                    <button class="btn-primary" on:click={addCustomBillItem}
                        style="padding: 8px 12px; margin: 0; font-size: 12px; border-radius: 6px; height: 32px;">Add</button>
                </div>
            </div>

            <div class="card" style="padding: 20px; display: flex; flex-direction: column; gap: 12px;">
                <div style="display: flex; gap: 15px;">
                    <div style="flex: 1.2; display: flex; flex-direction: column; gap: 10px;">
                        <div style="display: flex; gap: 10px;">
                            <div class="form-group" style="flex: 1; margin-bottom: 0;">
                                <label for="bill-payment-method">Method</label>
                                <select id="bill-payment-method" bind:value={billPaymentMethod}
                                    style="padding: 8px; border: 1px solid var(--border); border-radius: 6px; background: var(--card-bg); color: var(--text);">
                                    <option value="Cash">Cash</option>
                                    <option value="UPI">UPI</option>
                                    <option value="Card">Card</option>
                                </select>
                            </div>
                            <div class="form-group" style="flex: 1; margin-bottom: 0;">
                                <label for="bill-payment-status">Status</label>
                                <select id="bill-payment-status" bind:value={billPaymentStatus}
                                    style="padding: 8px; border: 1px solid var(--border); border-radius: 6px; background: var(--card-bg); color: var(--text);">
                                    <option value="Paid">Paid</option>
                                    <option value="Unpaid">Unpaid</option>
                                </select>
                            </div>
                        </div>
                        <div class="form-group" style="margin-bottom: 0;">
                            <label for="bill-remarks">Remarks / Notes</label>
                            <input type="text" id="bill-remarks" bind:value={billRemarks}
                                placeholder="Optional notes (e.g. discount applied)"
                                style="padding: 6px 10px; font-size: 12px;">
                        </div>
                    </div>

                    <!-- Bill Summary Card -->
                    <div
                        style="flex: 0.8; background: rgba(0,0,0,0.02); padding: 12px; border-radius: 8px; border: 1px solid var(--border); display: flex; flex-direction: column; gap: 8px; justify-content: center;">
                        <div
                            style="display: flex; justify-content: space-between; font-size: 12px; color: var(--text-muted);">
                            <span>Subtotal:</span>
                            <span id="bill-sum-subtotal">₹{billSubtotal.toFixed(2)}</span>
                        </div>
                        <div
                            style="display: flex; justify-content: space-between; font-size: 12px; color: var(--text-muted); align-items: center;">
                            <span>Discount:</span>
                            <div style="display: flex; gap: 4px; align-items: center;">
                                <input type="number" id="bill-discount-pct" min="0" max="100" placeholder="%" bind:value={discountPercent} on:input={onDiscountPercentChange}
                                    style="width: 45px; padding: 2px 4px; font-size: 12px; text-align: right; border: 1px solid var(--border); border-radius: 4px; background: var(--bg); color: var(--text);">
                                <span>%</span>
                                <span>= ₹</span>
                                <input type="number" id="bill-discount" min="0" bind:value={billDiscount} on:input={onDiscountAmountChange}
                                    style="width: 60px; padding: 2px 4px; font-size: 12px; text-align: right; border: 1px solid var(--border); border-radius: 4px; background: var(--bg); color: var(--text);">
                            </div>
                        </div>
                        <div
                            style="display: flex; justify-content: space-between; font-weight: bold; font-size: 14px; border-top: 1px solid var(--border); padding-top: 6px; color: var(--primary);">
                            <span>Total:</span>
                            <span id="bill-sum-total">₹{billTotal.toFixed(2)}</span>
                        </div>
                        <div style="font-size: 10px; color: var(--text-muted); text-align: right; margin-top: 4px; font-style: italic;">
                            (Est. Cost: ₹{billTotalCost.toFixed(2)})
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
    <div class="card" style="flex: 1; display: flex; flex-direction: column; padding: 20px; gap: 15px; height: calc(100% - 50px);">
        <header
            style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; border-bottom: 1px solid var(--border); padding-bottom: 10px;">
            <div style="display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap;">
                <h2 style="margin: 0; font-size: 18px; font-family: 'Outfit', sans-serif;">Billing History</h2>
                <span id="billing-history-summary" style="font-size: 12px; color: var(--text-muted);">
                    {$billingHistory.length} bill{$billingHistory.length === 1 ? '' : 's'} • Total: <strong>₹{historyFilteredTotal.toFixed(2)}</strong>
                </span>
            </div>
            <div style="display: flex; gap: 8px; align-items: center; flex-wrap: wrap;">
                <div class="bill-status-toggle" role="group" aria-label="Filter bills by payment status">
                    <button type="button" class:active={statusFilter === 'All'} on:click={() => setStatusFilter('All')}>All</button>
                    <button type="button" class:active={statusFilter === 'Paid'} on:click={() => setStatusFilter('Paid')}>Paid</button>
                    <button type="button" class:active={statusFilter === 'Unpaid'} on:click={() => setStatusFilter('Unpaid')}>Unpaid</button>
                </div>
                <select id="bill-month-select" bind:value={historyMonth} on:change={fetchFilteredBills}
                    style="width: auto; min-width: 118px; padding: 5px 8px; font-size: 12px; border-radius: 6px; margin: 0;">
                    <option value="All">All Months</option>
                    {#each MONTHS as m}
                        <option value={m.value}>{m.label}</option>
                    {/each}
                </select>
                <select id="bill-year-select" bind:value={historyYear} on:change={fetchFilteredBills}
                    style="width: auto; min-width: 82px; padding: 5px 8px; font-size: 12px; border-radius: 6px; margin: 0;">
                    <option value="All">All Years</option>
                    {#each availableYears as yr}
                        <option value={yr}>{yr}</option>
                    {/each}
                </select>
                {#if historyYear !== currentYear || historyMonth !== currentMonth}
                    <button type="button" class="btn-secondary" on:click={setHistoryThisMonth} style="padding: 5px 10px; font-size: 12px;">This Month</button>
                {/if}
                {#if isHistoryPeriodFiltered}
                    <button type="button" class="btn-secondary" on:click={resetHistoryPeriod} style="padding: 5px 10px; font-size: 12px;">All Time</button>
                {/if}
                <input type="text" id="bill-search-input" on:input={searchInvoices} bind:value={billSearchQuery}
                    placeholder="Search patient name or mobile..."
                    style="width: 200px; padding: 6px 10px; font-size: 12px; border-radius: 6px; margin: 0;">
                <button class="btn-primary" on:click={exportToExcel} style="background: var(--primary); padding: 6px 12px; font-size: 12px;">Export Excel</button>
            </div>
        </header>

        <div style="flex: 1; overflow-y: auto;">
            <table style="width: 100%; border-collapse: collapse; font-size: 13px;">
                <thead>
                    <tr style="border-bottom: 2px solid var(--border); background: var(--bg); text-align: left; height: 35px;">
                        <th style="padding: 5px 8px; width: 60px;">Inv No</th>
                        <th style="padding: 5px 8px; width: 85px;">Date</th>
                        <th style="padding: 5px 8px;">Patient</th>
                        <th style="padding: 5px 8px; width: 140px;">Remarks</th>
                        <th style="padding: 5px 8px; text-align: right; width: 75px;">Amount</th>
                        <th style="padding: 5px 8px; text-align: center; width: 88px;">Method</th>
                        <th style="padding: 5px 8px; text-align: center; width: 75px;">Status</th>
                        <th style="padding: 5px 8px; text-align: right; width: 175px;">Actions</th>
                    </tr>
                </thead>
                <tbody id="billing-history-table-body">
                    {#each $billingHistory as row}
                    <tr style="border-bottom: 1px solid var(--border); height: 45px;">
                        <td style="padding: 5px 8px;">INV-{row.id}</td>
                        <td style="padding: 5px 8px;">{formatDateIST(row.bill_date)}</td>
                        <td style="padding: 5px 8px;">
                            <strong>{row.patient_name}</strong><br><small>{row.patient_mobile}</small>
                        </td>
                        <td style="padding: 5px 8px; max-width: 140px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;" title={row.remarks || ''}>
                            {row.remarks || '--'}
                        </td>
                        <td style="padding: 5px 8px; text-align: right; font-weight: 500;">₹{row.total.toFixed(2)}</td>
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
                            <span on:click={() => togglePaymentStatus(row)} style="cursor: pointer; font-weight: bold; padding: 2px 6px; border-radius: 4px; font-size: 11px;
                            background: {row.payment_status === 'Paid' ? 'rgba(76, 175, 80, 0.1)' : 'rgba(244, 67, 54, 0.1)'};
                            color: {row.payment_status === 'Paid' ? '#4caf50' : '#f44336'};">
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
                        <td colspan="8" style="text-align: center; color: var(--text-muted); padding: 30px;">
                        {#if statusFilter === 'Paid'}
                          No paid invoices found{selectedPeriodLabel ? ` for ${selectedPeriodLabel}` : ''}.
                        {:else if statusFilter === 'Unpaid'}
                          No unpaid invoices found{selectedPeriodLabel ? ` for ${selectedPeriodLabel}` : ''}.
                        {:else}
                          No invoices generated{selectedPeriodLabel ? ` for ${selectedPeriodLabel}` : ''}.
                        {/if}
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
  .bill-status-toggle {
    display: inline-flex;
    border: 1px solid var(--border);
    border-radius: 6px;
    overflow: hidden;
    background: var(--bg);
    height: 30px;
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
    color: white;
  }
  .payment-method-select {
    width: auto;
    min-width: 72px;
    padding: 3px 6px;
    font-size: 11px;
    font-weight: 600;
    border-radius: 5px;
    border: 1px solid var(--border);
    background: var(--surface-bg);
    color: var(--text);
    cursor: pointer;
  }
  .payment-method-select:hover {
    border-color: var(--primary);
  }
</style>
