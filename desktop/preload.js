"use strict";
// The only things the page may ask of the app. Runs in an isolated, sandboxed context.
const { contextBridge, ipcRenderer } = require("electron");

const listen = (channel) => (callback) => ipcRenderer.on(channel, (_event, data) => callback(data));

contextBridge.exposeInMainWorld("desktop", {
  getState: () => ipcRenderer.invoke("state:get"),
  onTick: listen("tick"), // cursor position, ~60 times a second
  onWorld: listen("world"), // windows / menus / selection box to bump into
  onMode: listen("mode"),
  onToggleLock: listen("lock:toggle"),
  sendRegions: (regions) => ipcRenderer.send("regions", regions),
  saveColor: (hex) => ipcRenderer.send("color:save", hex),
  showMenu: () => ipcRenderer.send("menu:show"),
});
