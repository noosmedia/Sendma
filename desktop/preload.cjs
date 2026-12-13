// Sendma – Brücke zwischen Oberfläche und Windows-Fenster.
// Die Oberfläche spricht wie unter Linux mit window.webkit.messageHandlers.sendma (siehe bin/sendma-app.py).
'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('webkit', {
  messageHandlers: {
    sendma: { postMessage: (msg) => ipcRenderer.send('sendma', String(msg)) },
  },
});
