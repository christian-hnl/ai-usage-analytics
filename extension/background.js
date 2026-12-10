// Leitet die Zahlen an die Desktop-App weiter (nur 127.0.0.1). Schlägt das fehl, bleiben sie in der Warteschlange.
const URL_BASE = 'http://127.0.0.1:47613';

async function flush() {
  const { queue = [], code = '' } = await chrome.storage.local.get(['queue', 'code']);
  if (!queue.length || !code) return;
  try {
    const res = await fetch(`${URL_BASE}/claude-ai/turns`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-pair-code': code },
      body: JSON.stringify({ turns: queue.slice(0, 500) }),
    });
    if (!res.ok) throw new Error(String(res.status));
    const { today = 0, day = '' } = await chrome.storage.local.get(['today', 'day']);
    const d = new Date().toDateString();
    const n = (day === d ? today : 0) + Math.min(queue.length, 500);
    await chrome.storage.local.set({ queue: queue.slice(500), status: 'ok', lastSent: Date.now(), today: n, day: d });
    chrome.action.setBadgeText({ text: n ? String(n) : '' });
    chrome.action.setBadgeBackgroundColor({ color: '#0f766e' });
  } catch (err) {
    await chrome.storage.local.set({ status: String(err && err.message || err) });
    chrome.action.setBadgeText({ text: '!' });
    chrome.action.setBadgeBackgroundColor({ color: '#b45309' });
  }
}

chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.type === 'turns' && Array.isArray(msg.turns)) {
    chrome.storage.local.get(['queue']).then(({ queue = [] }) => chrome.storage.local.set({ queue: [...queue, ...msg.turns].slice(-2000) })).then(flush);
  }
  if (msg?.type === 'flush') flush();
});
