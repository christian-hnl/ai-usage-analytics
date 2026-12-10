// AI Usage Analytics – Chat-Webseiten (claude.ai, ChatGPT, Gemini)
// Liest nur, was auf der Seite ohnehin angezeigt wird, und zählt Zeichen. Es werden keine Texte gespeichert
// oder verschickt und keine Anfragen an die Seiten gestellt. Gezählt wird nur, was in diesem Tab live entsteht.
(() => {
  const host = location.hostname;
  const textLen = (el) => (el.innerText || el.textContent || '').length;
  const pick = (m) => (m ? m[1] : null);

  // Je Seite: wie Nachrichten, Gesprächs-ID und Modell gefunden werden.
  const SITES = {
    'claude.ai': {
      site: 'claude.ai',
      user: '[data-testid="user-message"]',
      assistant: '[data-is-streaming]',
      conversation: () => pick(location.pathname.match(/\/chat\/([A-Za-z0-9-]{8,64})/)),
      model: () => document.querySelector('[data-testid="model-selector-dropdown"]')?.innerText,
      // claude.ai markiert laufende Antworten selbst
      streaming: (n) => n.getAttribute('data-is-streaming') === 'true',
      watch: ['data-is-streaming'],
    },
    'chatgpt.com': {
      site: 'chatgpt',
      user: '[data-message-author-role="user"]',
      assistant: '[data-message-author-role="assistant"]',
      conversation: () => pick(location.pathname.match(/\/c\/([A-Za-z0-9-]{8,64})/)),
      model: (n) => n?.getAttribute('data-message-model-slug') || document.querySelector('[data-testid="model-switcher-dropdown-button"]')?.innerText,
      streaming: null,
      watch: [],
    },
    'gemini.google.com': {
      site: 'gemini',
      user: 'user-query',
      assistant: 'model-response',
      conversation: () => pick(location.pathname.match(/\/app\/([A-Za-z0-9-]{8,64})/)),
      model: () => document.querySelector('[data-test-id="bard-mode-menu-button"], .input-area-switch-label')?.innerText,
      streaming: null,
      watch: [],
    },
  };
  const S = SITES[host === 'chat.openai.com' ? 'chatgpt.com' : host];
  if (!S) return;

  // Alte Antworten (beim Öffnen eines Chats schon da) dürfen nicht zählen. Eine neue Antwort erkennt man daran,
  // dass sie sichtbar wächst: beim ersten Sehen kürzer als am Ende. Zusätzlich gilt nach einem Chatwechsel eine
  // kurze Ruhezeit, in der die Seite alte Nachrichten nachlädt (außer beim ersten Prompt eines neuen Chats).
  let conv;
  let openedAt = performance.now();
  let fromNewChat = false;
  const firstLen = new Map(); // Schlüssel -> Länge beim ersten Sehen
  const lastLen = new Map(); // Schlüssel -> Länge beim letzten Durchlauf
  const live = new Set(); // claude.ai: Antworten, die wir streamen sahen
  const sent = new Map(); // Schlüssel -> gemeldete Zeichen

  function scan() {
    const c = S.conversation();
    if (c !== conv) {
      fromNewChat = conv === null; // vom leeren „Neuer Chat“ in ein frisch angelegtes Gespräch
      conv = c;
      openedAt = performance.now();
    }
    if (!c) return;
    const nodes = [...document.querySelectorAll(`${S.user}, ${S.assistant}`)];
    const list = nodes.filter((n) => !nodes.some((o) => o !== n && o.contains(n)));
    const settling = !fromNewChat && performance.now() - openedAt < 3000;
    let history = 0, prompt = 0, index = 0;
    const turns = [];
    for (const n of list) {
      if (n.matches(S.user)) { prompt += textLen(n); continue; }
      const key = `${c}#${index}`;
      const reply = textLen(n);
      let done = false;
      if (S.streaming) {
        if (S.streaming(n)) live.add(key);
        else done = live.has(key);
      } else {
        if (!firstLen.has(key)) firstLen.set(key, settling ? Infinity : reply);
        done = reply > 0 && lastLen.get(key) === reply && reply > firstLen.get(key);
        lastLen.set(key, reply);
      }
      if (done && reply > 0 && sent.get(key) !== reply) {
        sent.set(key, reply);
        const model = (S.model(n) || '').trim().slice(0, 60) || null;
        turns.push({ site: S.site, conversation: c, index, ts: Date.now(), model, historyChars: history, promptChars: prompt, replyChars: reply });
      }
      history += prompt + reply;
      prompt = 0;
      index++;
    }
    if (turns.length) chrome.runtime.sendMessage({ type: 'turns', turns }).catch(() => {});
  }

  let timer = null;
  const schedule = () => {
    if (timer) return;
    timer = setTimeout(() => { timer = null; scan(); }, 1500);
  };
  new MutationObserver(schedule).observe(document.documentElement, {
    subtree: true, childList: true, characterData: true,
    ...(S.watch.length ? { attributes: true, attributeFilter: S.watch } : {}),
  });
  // Für Seiten ohne Streaming-Markierung: regelmäßig nachsehen, ob eine Antwort fertig ist.
  if (!S.streaming) setInterval(scan, 2500);
  scan();
})();
