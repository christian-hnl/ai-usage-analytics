const $ = (id) => document.getElementById(id);
async function show() {
  const { code = '', status = '', lastSent = 0, today = 0 } = await chrome.storage.local.get(['code', 'status', 'lastSent', 'today']);
  $('code').value = code;
  const el = $('status');
  if (!code) { el.textContent = 'Noch nicht gekoppelt.'; el.className = ''; return; }
  if (status === 'ok') { el.textContent = `Verbunden. Heute ${today} Antworten gezählt${lastSent ? `, zuletzt ${new Date(lastSent).toLocaleTimeString('de-DE')}` : ''}.`; el.className = 'ok'; }
  else if (status) { el.textContent = `Fehler: ${status}. Läuft die App?`; el.className = 'err'; }
}
$('save').onclick = async () => {
  const code = $('code').value.trim();
  await chrome.storage.local.set({ code });
  try {
    const res = await fetch('http://127.0.0.1:47613/claude-ai/ping', { headers: { 'x-pair-code': code } });
    await chrome.storage.local.set({ status: res.ok ? 'ok' : res.status === 401 ? 'Code stimmt nicht' : `Antwort ${res.status}` });
  } catch {
    await chrome.storage.local.set({ status: 'App nicht erreichbar' });
  }
  chrome.runtime.sendMessage({ type: 'flush' }).catch(() => {});
  show();
};
show();
