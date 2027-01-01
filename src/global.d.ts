interface Window {
  ipcRenderer: {
    send(channel: string, ...args: any[]): void;
    invoke(channel: string, ...args: any[]): Promise<any>;
    on(channel: string, listener: (event: any, ...args: any[]) => void): () => void;
  };
}

declare const ipcRenderer: Window['ipcRenderer'];
declare module '*.css';
