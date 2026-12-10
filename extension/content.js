// AI Usage Analytics – claude.ai
// Liest nur, was auf der Seite ohnehin angezeigt wird, und zählt Zeichen. Es werden keine Texte gespeichert
// oder verschickt und keine Anfragen an claude.ai gestellt. Gezählt wird nur, was in diesem Tab live entsteht.
(() => {
  const USER = '[data-testid="user-message"]';
  const ASSISTANT = '[data-is-streaming]';
  const MODEL = '[data-testid="model-selector-dropdown"]';
  const streamed = new Set(); // Antworten, die wir entstehen sahen
  const sent = new Map(); // Schlüssel -> gemeldete Zeichen

  const conversation = () => (location.pathname.match(/\/chat\/([A-Za-z0-9-]{8,64})/) || [])[1] || null;
  const textLen = (el) => (el.innerText || el.textContent || '').length;

  function scan() {
    const conv = conversation();
    if (!conv) return;
    const nodes = [...document.querySelectorAll(`${USER}, ${ASSISTANT}`)];
    // verschachtelte Treffer vermeiden, Reihenfolge wie auf der Seite
    const list = nodes.filter((n) => !nodes.some((o) => o !== n && o.contains(n)));
    const model = (document.querySelector(MODEL)?.innerText || '').trim().slice(0, 60) || null;
    let history = 0, prompt = 0, index = 0;
    const turns = [];
    for (const n of list) {
      if (n.matches(USER)) { prompt += textLen(n); continue; }
      const key = `${conv}#${index}`;
      const reply = textLen(n);
      const streaming = n.getAttribute('data-is-streaming') === 'true';
      if (streaming) streamed.add(key);
      else if (streamed.has(key) && sent.get(key) !== reply && reply > 0) {
        sent.set(key, reply);
        turns.push({ conversation: conv, index, ts: Date.now(), model, historyChars: history, promptChars: prompt, replyChars: reply });
      }
      history += prompt + reply;
      prompt = 0;
      index++;
    }
    if (turns.length) chrome.runtime.sendMessage({ type: 'turns', turns }).catch(() => {});
  }

  let timer = null;
  new MutationObserver(() => {
    if (timer) return;
    timer = setTimeout(() => { timer = null; scan(); }, 1500);
  }).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-is-streaming'] });
})();
