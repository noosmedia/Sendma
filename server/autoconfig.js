// Server-Einstellungen zu einer E-Mail-Adresse finden.
// Reihenfolge: Autoconfig des Anbieters → Mozilla-Anbieterdatenbank (ISPDB) → über den MX-Eintrag → bekannte Anbieter → Raten.
// An externe Stellen geht dabei nur der Domainname, nie die Adresse oder das Passwort.
import dns from 'node:dns/promises';

const KNOWN = {
  'gmail.com': { imap: ['imap.gmail.com', 993, true], smtp: ['smtp.gmail.com', 465, true], note: 'Bei Google ist ein App-Passwort nötig (Google-Konto → Sicherheit → App-Passwörter). Gesendete Mails legt Google selbst ab.' },
  'googlemail.com': 'gmail.com',
  'gmx.de': { imap: ['imap.gmx.net', 993, true], smtp: ['mail.gmx.net', 465, true], note: 'Bei GMX muss „POP3/IMAP Abruf“ in den Einstellungen des Postfachs eingeschaltet sein.' },
  'gmx.net': 'gmx.de', 'gmx.at': 'gmx.de', 'gmx.ch': 'gmx.de',
  'web.de': { imap: ['imap.web.de', 993, true], smtp: ['smtp.web.de', 587, false], note: 'Bei WEB.DE muss „POP3/IMAP Abruf“ in den Einstellungen des Postfachs eingeschaltet sein.' },
  't-online.de': { imap: ['secureimap.t-online.de', 993, true], smtp: ['securesmtp.t-online.de', 465, true], note: 'Bei T-Online wird das eigene E-Mail-Passwort aus dem Kundencenter verwendet.' },
  'icloud.com': { imap: ['imap.mail.me.com', 993, true], smtp: ['smtp.mail.me.com', 587, false], note: 'Bei iCloud ist ein app-spezifisches Passwort nötig (appleid.apple.com).' },
  'me.com': 'icloud.com', 'mac.com': 'icloud.com',
  'outlook.com': { imap: ['outlook.office365.com', 993, true], smtp: ['smtp.office365.com', 587, false], note: 'Microsoft lässt die Anmeldung mit Passwort für Outlook.com/Hotmail in vielen Fällen nicht mehr zu (nur noch OAuth). Sendma unterstützt OAuth nicht – die Anmeldung kann daher scheitern.' },
  'hotmail.com': 'outlook.com', 'hotmail.de': 'outlook.com', 'live.com': 'outlook.com', 'live.de': 'outlook.com', 'msn.com': 'outlook.com',
};

function known(domain) {
  let k = KNOWN[domain];
  if (typeof k === 'string') k = KNOWN[k];
  return k || null;
}

async function fetchText(url, ms = 6000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctl.signal, headers: { 'User-Agent': 'Sendma-Mailprogramm' } });
    if (!r.ok) return null;
    return await r.text();
  } catch { return null; }
  finally { clearTimeout(t); }
}

function parseXml(xml, email) {
  if (!xml || !/clientConfig/i.test(xml)) return null;
  const [local, domain] = email.split('@');
  const pick = (re) => {
    const blocks = [...xml.matchAll(re)].map((m) => m[0]);
    for (const b of blocks) {
      const g = (tag) => (b.match(new RegExp(`<${tag}>([^<]*)</${tag}>`, 'i')) || [])[1]?.trim();
      const host = g('hostname'); const port = Number(g('port')); const sock = (g('socketType') || '').toUpperCase();
      if (!host || !port) continue;
      if (sock === 'PLAIN') continue; // unverschlüsselt nur als allerletzten Ausweg – hier nicht anbieten
      const user = (g('username') || '%EMAILADDRESS%').replace('%EMAILADDRESS%', email).replace('%EMAILLOCALPART%', local).replace('%EMAILDOMAIN%', domain);
      return [host.replace('%EMAILDOMAIN%', domain), port, sock === 'SSL', user];
    }
    return null;
  };
  const imap = pick(/<incomingServer[^>]*type="imap"[^>]*>[\s\S]*?<\/incomingServer>/gi);
  const smtp = pick(/<outgoingServer[^>]*type="smtp"[^>]*>[\s\S]*?<\/outgoingServer>/gi);
  if (!imap || !smtp) return null;
  return { imap, smtp };
}

function result(src, cfg, email, note) {
  return {
    source: src,
    imap_host: cfg.imap[0], imap_port: cfg.imap[1], imap_secure: cfg.imap[2] ? 1 : 0,
    smtp_host: cfg.smtp[0], smtp_port: cfg.smtp[1], smtp_secure: cfg.smtp[2] ? 1 : 0,
    username: cfg.imap[3] || email,
    note: note || cfg.note || '',
  };
}

export async function detect(email) {
  email = String(email || '').trim().toLowerCase();
  const domain = email.split('@')[1];
  if (!domain || !email.includes('@')) throw new Error('Bitte eine vollständige E-Mail-Adresse eingeben.');
  const k = known(domain);

  // 1. Autoconfig des Anbieters
  for (const url of [`https://autoconfig.${domain}/mail/config-v1.1.xml?emailaddress=${encodeURIComponent(email)}`,
    `https://${domain}/.well-known/autoconfig/mail/config-v1.1.xml`]) {
    const c = parseXml(await fetchText(url, 4000), email);
    if (c) return result('Anbieter (Autoconfig)', c, email, k?.note);
  }
  // 2. Mozilla ISPDB
  let c = parseXml(await fetchText(`https://autoconfig.thunderbird.net/v1.1/${domain}`), email);
  if (c) return result('Anbieter-Datenbank (Thunderbird)', c, email, k?.note);
  // 3. bekannte Anbieter
  if (k) return result('bekannter Anbieter', k, email);
  // 4. MX-Eintrag → Anbieter dahinter (z. B. eigene Domain bei Google, IONOS, Strato …)
  try {
    const mx = (await dns.resolveMx(domain)).sort((a, b) => a.priority - b.priority)[0]?.exchange;
    if (mx) {
      const parts = mx.toLowerCase().split('.');
      for (let i = Math.max(0, parts.length - 3); i <= parts.length - 2; i++) {
        const base = parts.slice(i).join('.');
        if (/google(mail)?\.com$/.test(base)) return result('MX-Eintrag (Google)', KNOWN['gmail.com'], email);
        const cc = parseXml(await fetchText(`https://autoconfig.thunderbird.net/v1.1/${base}`), email);
        if (cc) return result(`MX-Eintrag (${base})`, cc, email);
      }
    }
  } catch {}
  // 5. Raten
  return {
    source: 'geraten – bitte prüfen',
    imap_host: `imap.${domain}`, imap_port: 993, imap_secure: 1,
    smtp_host: `smtp.${domain}`, smtp_port: 465, smtp_secure: 1,
    username: email,
    note: 'Für diese Domain wurden keine Einstellungen gefunden. Die Werte sind geraten – bitte mit den Angaben deines Anbieters vergleichen.',
  };
}
