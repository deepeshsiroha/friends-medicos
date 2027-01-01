const { contextBridge, ipcRenderer } = require('electron');

// Expose a safe, whitelisted subset of IPC renderer APIs
contextBridge.exposeInMainWorld('ipcRenderer', {
    send: (channel, ...args) => {
        const allowedSendChannels = [
            'add-stock',
            'update-stock',
            'get-inventory',
            'delete-stock',
            'save-pdf',
            'get-settings',
            'save-settings',
            'save-bill',
            'get-bills',
            'get-bill-years',
            'search-bills',
            'delete-bill',
            'toggle-bill-status',
            'update-bill-method',
            'get-bill-details',
            'get-analytics-data',
            'get-customers',
            'search-customers',
            'get-suppliers',
            'save-supplier',
            'add-supplier-payment',
            'get-supplier-bills',
            'save-supplier-bill',
            'pay-supplier-bill',
            'delete-supplier-bill',
            'delete-supplier',
            'get-expenses',
            'save-expense',
            'delete-expense'
        ];
        if (allowedSendChannels.includes(channel)) {
            ipcRenderer.send(channel, ...args);
        } else {
            console.warn(`Blocked unauthorized IPC send on channel: ${channel}`);
        }
    },
    
    invoke: (channel, ...args) => {
        const allowedInvokeChannels = [
            'export-excel'
        ];
        if (allowedInvokeChannels.includes(channel)) {
            return ipcRenderer.invoke(channel, ...args);
        } else {
            console.warn(`Blocked unauthorized IPC invoke on channel: ${channel}`);
            return Promise.reject(`Unauthorized IPC channel: ${channel}`);
        }
    },
    on: (channel, listener) => {
        const allowedReceiveChannels = [
            'inventory-data',
            'settings-data',
            'bills-data',
            'bill-years-data',
            'bill-save-status',
            'bill-details-data',
            'analytics-data-response',
            'customers-data',
            'customers-search-data',
            'suppliers-data',
            'supplier-saved',
            'supplier-payment-added',
            'supplier-bills-data',
            'supplier-bill-saved',
            'supplier-bill-paid',
            'supplier-bill-deleted',
            'supplier-deleted',
            'expenses-data',
            'expense-save-status',
            'expense-delete-status'
        ];
        if (allowedReceiveChannels.includes(channel)) {
            const subscription = (event, ...args) => listener(null, ...args);
            ipcRenderer.on(channel, subscription);
            // Return clean-up function
            return () => ipcRenderer.removeListener(channel, subscription);
        } else {
            console.warn(`Blocked unauthorized IPC listener on channel: ${channel}`);
        }
    }
});
