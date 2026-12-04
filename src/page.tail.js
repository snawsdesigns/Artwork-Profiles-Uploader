
  // Requests arrive from panel.js as window messages and are answered the same way.
  addEventListener('message', async event => {
    const message = event.data;
    if (event.source !== window || !message || message.to !== 'artwork-profiles-uploader/steam' || !Object.hasOwn(steamOps, message.op)) return;
    let answer;
    try { answer = { ok: true, result: await steamOps[message.op](message.args || {}) }; }
    catch (error) { answer = { ok: false, error: String(error && error.message) }; }
    window.postMessage({ from: 'artwork-profiles-uploader/steam', id: message.id, ...answer }, location.origin);
  });
})();
