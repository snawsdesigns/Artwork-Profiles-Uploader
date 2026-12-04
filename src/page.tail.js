
  // Requests arrive from panel.js as window messages and are answered the same way.
  // With two copies of the extension installed (the Store one and an unpacked folder, say), both run this file in the
  // same page. So each request is answered once: the first copy to see it claims its id. And a copy whose panel was
  // replaced by the other copy's (frame.js then sends "stop") answers nothing more, so nothing is published twice.
  const CLAIMED = Symbol.for('artwork-profiles-uploader/claimed');
  const claimed = window[CLAIMED] instanceof Set ? window[CLAIMED] : (window[CLAIMED] = new Set());
  let stopped = false;
  addEventListener('message', async event => {
    const message = event.data;
    if (event.source !== window || !message) return;
    if (message.to === 'artwork-profiles-uploader/page' && message.op === 'stop') { stopped = true; return; }
    if (stopped || message.to !== 'artwork-profiles-uploader/steam' || !Object.hasOwn(steamOps, message.op)) return;
    if (typeof message.id !== 'string' || claimed.has(message.id)) return;
    claimed.add(message.id);
    let answer;
    try { answer = { ok: true, result: await steamOps[message.op](message.args || {}) }; }
    catch (error) { answer = { ok: false, error: String(error && error.message), notSent: error?.notSent === true }; }
    window.postMessage({ from: 'artwork-profiles-uploader/steam', id: message.id, ...answer }, location.origin);
  });
})();
