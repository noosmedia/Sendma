// Sendma – Bausteine der Oberfläche: Symbole, Hilfsfunktionen, Menüs, Dialoge, Hinweise
const P = {
  inbox: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
  mail: '<rect x="2" y="4" width="20" height="16" rx="3"/><path d="m22 7-10 6L2 7"/>',
  mailOpen: '<path d="M21.2 8.4c.5.38.8.97.8 1.6v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V10a2 2 0 0 1 .8-1.6l8-6a2 2 0 0 1 2.4 0l8 6Z"/><path d="m22 10-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 10"/>',
  send: '<path d="M14.54 21.69a.5.5 0 0 0 .94-.03l6.5-19a.5.5 0 0 0-.64-.64l-19 6.5a.5.5 0 0 0-.03.94l7.93 3.18a2 2 0 0 1 1.11 1.11z"/><path d="m21.85 2.15-10.94 10.94"/>',
  pen: '<path d="M12 20h9"/><path d="M16.38 3.62a2.12 2.12 0 1 1 3 3L7.37 18.64a2 2 0 0 1-.85.5l-2.87.84a.5.5 0 0 1-.62-.62l.84-2.87a2 2 0 0 1 .5-.85z"/>',
  star: '<path d="M11.5 2.3a.6.6 0 0 1 1 0l2.8 5.7 6.3.9a.6.6 0 0 1 .3 1l-4.5 4.4 1 6.3a.6.6 0 0 1-.8.6L12 18.3l-5.6 2.9a.6.6 0 0 1-.8-.6l1-6.3-4.5-4.4a.6.6 0 0 1 .3-1l6.3-.9z"/>',
  flag: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><path d="M4 22v-7"/>',
  flagFill: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" fill="currentColor"/><path d="M4 22v-7"/>',
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  paperclip: '<path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/>',
  trash: '<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M10 11v6M14 11v6"/>',
  archive: '<rect x="2" y="3" width="20" height="5" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8"/><path d="M10 12h4"/>',
  folder: '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
  folderPlus: '<path d="M12 10v6M9 13h6"/><path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
  spam: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="M12 8v4M12 16h.01"/>',
  reply: '<path d="M9 17 4 12l5-5"/><path d="M20 18v-2a4 4 0 0 0-4-4H4"/>',
  replyAll: '<path d="m7 17-5-5 5-5"/><path d="m12 17-5-5 5-5"/><path d="M22 18v-2a4 4 0 0 0-4-4H7"/>',
  forward: '<path d="m15 17 5-5-5-5"/><path d="M4 18v-2a4 4 0 0 1 4-4h12"/>',
  more: '<circle cx="12" cy="5" r="1.4" fill="currentColor"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><circle cx="12" cy="19" r="1.4" fill="currentColor"/>',
  search: '<circle cx="11" cy="11" r="7.5"/><path d="m21 21-4.3-4.3"/>',
  settings: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  refresh: '<path d="M21 12a9 9 0 0 1-15 6.7L3 16"/><path d="M3 12a9 9 0 0 1 15-6.7L21 8"/><path d="M21 3v5h-5M3 21v-5h5"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
  expand: '<path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/>',
  shrink: '<path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7"/>',
  chevLeft: '<path d="m15 18-6-6 6-6"/>', chevRight: '<path d="m9 18 6-6-6-6"/>', chevDown: '<path d="m6 9 6 6 6-6"/>', chevUp: '<path d="m18 15-6-6-6 6"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>', check: '<path d="M20 6 9 17l-5-5"/>', checkSquare: '<rect x="3" y="3" width="18" height="18" rx="4"/><path d="m8 12 3 3 5-6"/>', plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>',
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5"/>',
  columns: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18"/>',
  rows: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 10h18"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  layers: '<path d="M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z"/><path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65"/><path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65"/>',
  bold: '<path d="M6 12h9a4 4 0 0 1 0 8H7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h7a4 4 0 0 1 0 8"/>',
  italic: '<path d="M19 4h-9M14 20H5M15 4 9 20"/>', underline: '<path d="M6 4v6a6 6 0 0 0 12 0V4M4 20h16"/>', strike: '<path d="M16 4H9a3 3 0 0 0-2.83 4M14 12a4 4 0 0 1 0 8H6M4 12h16"/>',
  listUl: '<path d="M3 12h.01M3 18h.01M3 6h.01M8 12h13M8 18h13M8 6h13"/>', listOl: '<path d="M10 12h11M10 18h11M10 6h11M4 10h2M4 6h1v4M6 18H4c0-1 2-2 2-3s-1-1.5-2-1"/>',
  quote: '<path d="M16 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2zM5 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2.5"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/>',
  eraser: '<path d="m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21M22 21H7M5 11l9 9"/>',
  smile: '<circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
  external: '<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  eyeOff: '<path d="M10.6 5.1A10.6 10.6 0 0 1 12 5c6.5 0 10 7 10 7a17.6 17.6 0 0 1-2.6 3.6M6.5 6.5A17.2 17.2 0 0 0 2 12s3.5 7 10 7a9.9 9.9 0 0 0 5.5-1.5"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2M3 3l18 18"/>',
  grip: '<path d="M9 5h.01M9 12h.01M9 19h.01M15 5h.01M15 12h.01M15 19h.01" stroke-width="2.6"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  printer: '<path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><path d="M6 9V3a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v6"/><rect x="6" y="14" width="12" height="8" rx="1"/>',
  code: '<path d="m16 18 6-6-6-6M8 6l-6 6 6 6"/>',
  help: '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3M12 17h.01"/>',
  bell: '<path d="M10.27 21a2 2 0 0 0 3.46 0M3.26 15.33A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.67C19.41 13.96 18 12.5 18 8A6 6 0 0 0 6 8c0 4.5-1.41 5.96-2.74 7.33"/>',
  sparkles: '<path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z"/>',
  filter: '<path d="M22 3H2l8 9.46V19l4 2v-8.54z"/>',
  outbox: '<path d="M12 13V2M8 6l4-4 4 4"/><path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.45 12 2 18v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2l-3.45-6"/>',
  draft: '<path d="M12.5 22H18a2 2 0 0 0 2-2V7l-5-5H6a2 2 0 0 0-2 2v9.5"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M13.38 15.62a1.88 1.88 0 1 1 2.65 2.65l-5.04 5.04-3.54.88.88-3.54z"/>',
  max: '<path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/>',
  min: '<path d="M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3m0 18v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3"/>',
  dash: '<path d="M5 12h14"/>',
  palette: '<circle cx="13.5" cy="6.5" r=".5" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".5" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".5" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".5" fill="currentColor"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.93 0 1.65-.75 1.65-1.69 0-.44-.18-.84-.44-1.13-.29-.29-.44-.65-.44-1.13a1.64 1.64 0 0 1 1.67-1.67h2c3.05 0 5.56-2.5 5.56-5.55C21.96 6.01 17.46 2 12 2z"/>',
  keyboard: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M6 8h.01M10 8h.01M14 8h.01M18 8h.01M8 12h.01M12 12h.01M16 12h.01M7 16h10"/>',
  zap: '<path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z"/>',
  calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
  lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  file: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/>',
  template: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 21V9"/>',
  signature: '<path d="m21 17-2.16-1.73a2 2 0 0 0-2.55.03L15 16.5l-1.43-1.43a2 2 0 0 0-2.83 0L3 22"/><path d="M3 3c3 4 4 9 0 13"/><path d="M14 3a2 2 0 1 1 0 4"/>',
  alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4M12 17h.01"/>',
  receipt: '<path d="M22 13V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v12c0 1.1.9 2 2 2h8"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7M16 19l2 2 4-4"/>',
  wand: '<path d="m21.64 3.64-1.28-1.28a1.21 1.21 0 0 0-1.72 0L2.36 18.64a1.21 1.21 0 0 0 0 1.72l1.28 1.28a1.2 1.2 0 0 0 1.72 0L21.64 5.36a1.2 1.2 0 0 0 0-1.72M14 7l3 3M5 6v4M19 14v4M10 2v2M7 8H3M21 16h-4M11 3H9"/>',
  hash: '<path d="M4 9h16M4 15h16M10 3 8 21M16 3l-2 18"/>',
  globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
  heart: '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>',
  scissors: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4 8.12 15.88M14.47 14.48 20 20M8.12 8.12 12 12"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  clipboard: '<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/>',
  move: '<path d="M2 9V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H20a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-1"/><path d="M2 13h10m-3-3 3 3-3 3"/>',
  puzzle: '<path d="M10 3h4v2a2 2 0 1 0 4 0V3h2a1 1 0 0 1 1 1v5h-2a2 2 0 1 0 0 4h2v7a1 1 0 0 1-1 1h-6v-2a2 2 0 1 0-4 0v2H4a1 1 0 0 1-1-1v-7h2a2 2 0 1 0 0-4H3V4a1 1 0 0 1 1-1h6Z"/>',
};
// Plugins können eigene Symbole ergänzen (vorhandene werden nicht überschrieben)
export function registerIcon(name, svg) { if (!P[name]) P[name] = svg; }

export function icon(name, cls = '') {
  return `<i data-icon="${name}" class="${cls}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${P[name] || P.mail}</svg></i>`;
}
export function hydrateIcons(root = document) {
  root.querySelectorAll('i[data-icon]:not(:has(svg))').forEach((el) => {
    el.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${P[el.dataset.icon] || P.mail}</svg>`;
  });
}

// ---------- Text & Zahlen ----------
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export function h(html) { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; }
export function fmtSize(b) { if (!b) return '0 B'; const u = ['B', 'KB', 'MB', 'GB']; let i = 0; while (b >= 1024 && i < 3) { b /= 1024; i++; } return `${b.toFixed(b < 10 && i ? 1 : 0).replace('.', ',')} ${u[i]}`; }
export const fmtNum = (n) => Number(n || 0).toLocaleString('de-DE');

const DAY = 86400000;
export function fmtDate(ts, long = false) {
  if (!ts) return '';
  const d = new Date(ts); const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const time = d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  if (long) return d.toLocaleString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  if (ts >= today) return time;
  if (ts >= today - DAY) return 'Gestern';
  if (ts >= today - 6 * DAY) return d.toLocaleDateString('de-DE', { weekday: 'short' }) + ' ' + time;
  if (d.getFullYear() === now.getFullYear()) return d.toLocaleDateString('de-DE', { day: 'numeric', month: 'short' });
  return d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
}
export function dayGroup(ts) {
  const now = new Date(); const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (ts >= today) return 'Heute';
  if (ts >= today - DAY) return 'Gestern';
  const wd = (now.getDay() + 6) % 7;
  if (ts >= today - wd * DAY) return 'Diese Woche';
  if (ts >= today - (wd + 7) * DAY) return 'Letzte Woche';
  const d = new Date(ts);
  if (d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth()) return 'Diesen Monat';
  return d.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });
}
export function hue(str) { let x = 0; for (const c of String(str || '?')) x = (x * 31 + c.charCodeAt(0)) >>> 0; return x % 360; }
export function initials(name, addr) {
  // nur Buchstaben und Ziffern (Emojis, Zeichen wie | oder Klammern werden übersprungen)
  const words = (src) => String(src || '').split(/[\s.@_|,;:/-]+/).map((w) => (w.match(/[\p{L}\p{N}]/u) || [])[0]).filter(Boolean);
  let parts = words(name);
  if (!parts.length) parts = words(addr);
  if (!parts.length) return '?';
  return (parts[0] + (name && parts.length > 1 ? parts[parts.length - 1] : '')).toUpperCase();
}
export function avatar(name, addr, cls = '') { return `<span class="avatar ${cls}" style="--h:${hue(addr || name)}">${esc(initials(name, addr))}</span>`; }
export function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

// ---------- Server ----------
export async function api(path, opts = {}) {
  const o = { method: opts.method || (opts.body !== undefined ? 'POST' : 'GET'), headers: {} };
  if (opts.body !== undefined) { o.headers['Content-Type'] = 'application/json'; o.body = JSON.stringify(opts.body); }
  const r = await fetch(`/api${path}`, o);
  const ct = r.headers.get('content-type') || '';
  const data = ct.includes('json') ? await r.json() : await r.text();
  if (!r.ok) throw new Error((data && data.error) || `Fehler ${r.status}`);
  return data;
}

// ---------- Hinweise (Toasts) ----------
export function toast(msg, { type = 'info', sub = '', icon: ic, ms = 4200, action, actionLabel, onClose } = {}) {
  const el = h(`<div class="toast ${type}"><span class="ti">${icon(ic || (type === 'ok' ? 'check' : type === 'err' ? 'alert' : 'info'))}</span>
    <div class="tt"><div>${esc(msg)}</div>${sub ? `<small>${esc(sub)}</small>` : ''}</div>
    ${action ? `<button class="btn sm primary" data-act>${esc(actionLabel || 'OK')}</button>` : ''}
    <button class="icon-btn sm" data-x>${icon('x')}</button>${ms ? `<i class="prog" style="animation-duration:${ms}ms"></i>` : ''}</div>`);
  const root = $('#toasts');
  root.appendChild(el);
  let closed = false;
  const close = () => { if (closed) return; closed = true; el.classList.add('out'); setTimeout(() => el.remove(), 300); onClose?.(); };
  el.querySelector('[data-x]').onclick = close;
  if (action) el.querySelector('[data-act]').onclick = () => { action(); close(); };
  if (ms) setTimeout(close, ms);
  while (root.children.length > 4) root.firstElementChild.remove();
  return { el, close, set(text, s) { el.querySelector('.tt div').textContent = text; if (s !== undefined) { const sm = el.querySelector('.tt small'); if (sm) sm.textContent = s; } } };
}
export const errToast = (e) => toast(e?.message || String(e), { type: 'err', ms: 7000 });

// ---------- Menüs ----------
let openMenuEl = null;
export function closeMenu() { if (openMenuEl) { openMenuEl.remove(); openMenuEl = null; } }
export function menu(items, at) {
  closeMenu();
  const el = h('<div class="menu" role="menu"></div>');
  const build = (list, target) => {
    for (const it of list) {
      if (!it) continue;
      if (it === '-') { target.appendChild(h('<hr>')); continue; }
      if (it.title) { target.appendChild(h(`<h6>${esc(it.title)}</h6>`)); continue; }
      const row = h(`<div class="mi-row ${it.danger ? 'danger' : ''}" role="menuitem" tabindex="-1">${it.icon ? icon(it.icon) : ''}<span>${esc(it.label)}</span>${it.hint ? `<small>${esc(it.hint)}</small>` : it.sub ? `<small>${icon('chevRight', 'icon-sm')}</small>` : ''}</div>`);
      // Ein zweiter Klick auf den Auslöser darf keine darunter geöffnete Aktion auslösen.
      row.addEventListener('click', (e) => {
        if (e.detail > 1) e.stopImmediatePropagation();
      });
      if (it.sub) row.onclick = (e) => { e.stopPropagation(); const r = row.getBoundingClientRect(); menu(typeof it.sub === 'function' ? it.sub() : it.sub, { x: r.right + 4, y: r.top }); };
      else row.onclick = (e) => { e.stopPropagation(); closeMenu(); it.action?.(); };
      target.appendChild(row);
    }
  };
  build(items, el);
  document.body.appendChild(el);
  let x, y;
  if (at instanceof Element) { const r = at.getBoundingClientRect(); x = r.left; y = r.bottom + 6; }
  else { x = at.x; y = at.y; }
  const mw = el.offsetWidth, mh = el.offsetHeight;
  if (x + mw > innerWidth - 8) x = Math.max(8, (at instanceof Element ? at.getBoundingClientRect().right : x) - mw);
  if (y + mh > innerHeight - 8) y = Math.max(8, innerHeight - mh - 8);
  el.style.left = `${x}px`; el.style.top = `${y}px`;
  openMenuEl = el;
  return el;
}
document.addEventListener('mousedown', (e) => { if (openMenuEl && !openMenuEl.contains(e.target)) closeMenu(); });
document.addEventListener('keydown', (e) => {
  if (!openMenuEl) return;
  const rows = $$('.mi-row', openMenuEl);
  const index = rows.indexOf(document.activeElement);
  if (e.key === 'Escape') closeMenu();
  else if (e.key === 'Tab') { closeMenu(); return; }
  else if (rows.length && ['ArrowDown', 'ArrowUp'].includes(e.key)) {
    const next = e.key === 'ArrowDown' ? index + 1 : (index <= 0 ? rows.length - 1 : index - 1);
    rows[next % rows.length].focus();
  } else if (index >= 0 && ['Enter', ' '].includes(e.key)) rows[index].click();
  else return;
  e.preventDefault();
  e.stopPropagation();
}, true);
addEventListener('blur', closeMenu);

// ---------- Dialoge ----------
export function modal(html, { wide = false, onClose } = {}) {
  const back = h(`<div class="modal-back"><div class="modal ${wide ? 'wide' : ''}" role="dialog">${html}</div></div>`);
  document.body.appendChild(back);
  hydrateIcons(back);
  const close = () => { back.remove(); document.removeEventListener('keydown', onKey, true); onClose?.(); };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  document.addEventListener('keydown', onKey, true);
  back.addEventListener('mousedown', (e) => { if (e.target === back) close(); });
  back.querySelectorAll('[data-close]').forEach((b) => (b.onclick = close));
  const first = back.querySelector('input, textarea, select');
  setTimeout(() => first?.focus(), 50);
  return { el: back.firstElementChild, close };
}
export function confirmBox(title, text, { ok = 'OK', danger = false } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const m = modal(`<h2>${esc(title)}</h2><p class="sub">${esc(text)}</p><div class="actions"><button class="btn" data-close>Abbrechen</button><button class="btn ${danger ? 'danger' : 'primary'}" data-ok>${esc(ok)}</button></div>`,
      { onClose: () => { if (!done) resolve(false); } });
    m.el.querySelector('[data-ok]').onclick = () => { done = true; resolve(true); m.close(); };
    setTimeout(() => m.el.querySelector('[data-ok]').focus(), 60);
  });
}
export function promptBox(title, { label = '', value = '', ok = 'OK', placeholder = '' } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const m = modal(`<h2>${esc(title)}</h2><div class="form" style="margin-top:14px"><label class="field">${esc(label)}<input class="input" value="${esc(value)}" placeholder="${esc(placeholder)}"></label></div>
      <div class="actions"><button class="btn" data-close>Abbrechen</button><button class="btn primary" data-ok>${esc(ok)}</button></div>`, { onClose: () => { if (!done) resolve(null); } });
    const inp = m.el.querySelector('input');
    const go = () => { done = true; resolve(inp.value.trim()); m.close(); };
    m.el.querySelector('[data-ok]').onclick = go;
    inp.onkeydown = (e) => { if (e.key === 'Enter') go(); };
    setTimeout(() => inp.select(), 60);
  });
}

// ---------- Tooltips ----------
const tip = () => $('#tooltip');
let tipFor = null;
// Hinweis ausblenden, wenn das Element darunter verschwunden ist (z. B. Knopf nach Klick entfernt)
setInterval(() => { if (tipFor && !tipFor.isConnected) { tipFor = null; tip()?.classList.remove('show'); } }, 300);
let tipTimer;
document.addEventListener('mouseover', (e) => {
  const t = e.target.closest('[data-tip], [data-tip-side]');
  if (!t) return;
  const side = t.hasAttribute('data-tip-side');
  if (side && !document.documentElement.classList.contains('side-collapsed')) return;
  const text = t.getAttribute('data-tip') || t.getAttribute('data-tip-side');
  if (!text) return;
  clearTimeout(tipTimer);
  tipTimer = setTimeout(() => {
    if (!t.isConnected) return;
    tipFor = t;
    const el = tip(); el.textContent = text; el.classList.add('show');
    const r = t.getBoundingClientRect(); const w = el.offsetWidth, hh = el.offsetHeight;
    let x, y;
    if (side) { x = r.right + 10; y = r.top + r.height / 2 - hh / 2; }
    else { x = r.left + r.width / 2 - w / 2; y = r.bottom + 8; if (y + hh > innerHeight - 6) y = r.top - hh - 8; }
    el.style.left = `${Math.max(6, Math.min(x, innerWidth - w - 6))}px`; el.style.top = `${Math.max(6, y)}px`;
  }, 380);
});
document.addEventListener('mouseout', (e) => { if (e.target.closest('[data-tip], [data-tip-side]')) { clearTimeout(tipTimer); tip()?.classList.remove('show'); } });
document.addEventListener('mousedown', () => { clearTimeout(tipTimer); tip()?.classList.remove('show'); });

// ---------- Zähler-Animation ----------
export function countUp(el, to, ms = 1100) {
  const start = performance.now();
  const step = (t) => {
    if (!el.isConnected) return;
    const p = Math.min(1, Math.max(0, (t - start) / ms)); const e = 1 - Math.pow(1 - p, 4);
    el.textContent = fmtNum(Math.round(to * e));
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// ---------- kleiner Hinweiston (ohne Datei) ----------
let actx;
export function chime() {
  try {
    actx = actx || new AudioContext();
    const t = actx.currentTime;
    [[880, 0], [1318.5, 0.11]].forEach(([f, d]) => {
      const o = actx.createOscillator(); const g = actx.createGain();
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0, t + d); g.gain.linearRampToValueAtTime(0.12, t + d + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.5);
      o.connect(g).connect(actx.destination); o.start(t + d); o.stop(t + d + 0.55);
    });
  } catch {}
}
