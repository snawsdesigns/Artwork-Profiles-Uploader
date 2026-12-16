// panel.js: the uploader panel. It is a page of the extension itself (panel.html), shown inside the Steam Chat
// page in a frame. Being a different origin, the Steam page and its scripts cannot read or script it.
// The file is read here and sent to Steam's storage from here; the Steam page never receives it.
// What this does NOT guarantee: Steam's answers travel through the page. A hostile script already running in
// the Steam page can forge the upload address (to a name shaped like steamcloud-...), the visibility and the
// answers shown in the log, or cover this panel with a look-alike. Use a browser profile without other extensions.
(() => {
  'use strict';
  const STEAM = 'https://steamcommunity.com';
  if (window.parent === window || location.ancestorOrigins.length !== 1 || location.ancestorOrigins[0] !== STEAM) {
    document.body.textContent = 'Open the uploader with the extension button in the toolbar.';
    return;
  }

  // Asks the Steam page (page.js, through frame.js) to talk to Steam. The answer comes from the page,
  // so every field is checked by the caller.
  // Cancel (signal) stops the waiting only: a request that already left may still be carried out by Steam.
  function steam(op, args, signal) {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) return reject(cancelledError(false));
      const id = crypto.randomUUID();
      const onCancel = () => { stop(); reject(cancelledError(true)); };
      const stop = () => { clearTimeout(timer); removeEventListener('message', onAnswer); signal?.removeEventListener('abort', onCancel); };
      const onAnswer = event => {
        const answer = event.data;
        if (event.source !== window.parent || event.origin !== STEAM || !answer || answer.from !== 'artwork-profiles-uploader/steam' || answer.id !== id) return;
        stop();
        if (answer.ok === true && answer.result !== null && typeof answer.result === 'object') resolve(answer.result);
        else reject(Object.assign(new Error(String(answer.error || 'unreadable answer from the page')), { notSent: answer.notSent === true }));
      };
      const timer = setTimeout(() => { stop(); reject(new Error('the Steam page did not answer in 60 seconds')); }, 60000);
      addEventListener('message', onAnswer); signal?.addEventListener('abort', onCancel);
      window.parent.postMessage({ to: 'artwork-profiles-uploader/steam', id, op, args }, STEAM);
    });
  }

  // Allowed destinations and headers: see storage.js.
  // Returns a reason to refuse the upload, or null when it may go out.
  function reasonToRefuse(target, headers, data) {
    if (target.protocol !== 'https:' || target.port || target.username || target.password || !storageAllowed(target.hostname)) return 'destination refused: ' + target.hostname;
    if (!(data instanceof Uint8Array) || data.length === 0 || data.length > 5 * 1024 * 1024) return 'file refused';
    if (!Array.isArray(headers) || headers.length > 20) return 'headers refused';
    for (const pair of headers) {
      if (!Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== 'string' || typeof pair[1] !== 'string') return 'headers refused';
      if (!headerAllowed(target.hostname, pair[0]) || pair[1].length > 2000) return 'header refused: ' + pair[0].slice(0, 60);
    }
    return null;
  }

  const RETRY_STATUSES = [408, 429, 500, 502, 503, 504]; // answers from the storage server that are worth another try

  // Sends the file to Steam's storage. No cookies, no redirects (a redirect would dodge the address check), and a time limit.
  // Reads at most `limit` bytes of an answer and gives up after 5 seconds, so a hostile server cannot stall the queue or fill memory.
  async function firstBytes(response, limit) {
    if (!response.body) return '';
    const reader = response.body.getReader(), parts = [];
    const stop = setTimeout(() => reader.cancel().catch(() => {}), 5000);
    try {
      for (let size = 0; size < limit;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); size += value.length; }
    } catch { /* an unreadable answer is treated as no explanation */ }
    clearTimeout(stop); reader.cancel().catch(() => {});
    return new TextDecoder().decode(await new Blob(parts).slice(0, limit).arrayBuffer());
  }

  // name and slot are used by the console variant's put() only.
  async function put(url, headers, data, name, slot, signal) {
    const target = new URL(url), refusal = reasonToRefuse(target, headers, data);
    if (refusal) throw new Error(refusal);
    if (signal?.aborted) throw cancelledError(false);
    // One signal for both the time limit and Cancel (AbortSignal.any needs Chrome 116; the manifest allows 111).
    const stop = new AbortController(), onCancel = () => stop.abort();
    const timer = setTimeout(() => stop.abort(new DOMException('signal timed out', 'TimeoutError')), 300000);
    signal?.addEventListener('abort', onCancel);
    let response;
    try { response = await fetch(target.href, { method: 'PUT', headers, body: data, credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', signal: stop.signal }); }
    catch (error) {
      if (signal?.aborted) throw cancelledError(true);
      // No answer at all (connection dropped or refused): retry marks it as worth another try. Not after the 5-minute limit.
      throw Object.assign(new Error('upload failed: ' + (error && error.message) + ' (' + target.hostname + ')'), { retry: error?.name !== 'TimeoutError' });
    }
    finally { clearTimeout(timer); signal?.removeEventListener('abort', onCancel); }
    if (!response.ok) {
      // Show the start of the storage server's own explanation; the log cleans the text before printing it.
      const reason = (await firstBytes(response, 4096)).replace(/\s+/g, ' ').trim().slice(0, 200);
      // A busy or briefly failing server (Amazon's SlowDown, Azure's ServerBusy, a gateway error) usually works a moment later.
      // A refusal (403 and the like) would only be refused again, so it is not retried.
      throw Object.assign(new Error('storage answered HTTP ' + response.status + (reason ? ': ' + reason : '') + ' (' + target.hostname + ')'), { retry: RETRY_STATUSES.includes(response.status) });
    }
  }
