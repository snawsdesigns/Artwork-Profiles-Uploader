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
  function steam(op, args) {
    return new Promise((resolve, reject) => {
      const id = crypto.randomUUID();
      const stop = () => { clearTimeout(timer); removeEventListener('message', onAnswer); };
      const onAnswer = event => {
        const answer = event.data;
        if (event.source !== window.parent || event.origin !== STEAM || !answer || answer.from !== 'artwork-profiles-uploader/steam' || answer.id !== id) return;
        stop();
        if (answer.ok === true && answer.result !== null && typeof answer.result === 'object') resolve(answer.result);
        else reject(Object.assign(new Error(String(answer.error || 'unreadable answer from the page')), { notSent: answer.notSent === true }));
      };
      const timer = setTimeout(() => { stop(); reject(new Error('the Steam page did not answer in 60 seconds')); }, 60000);
      addEventListener('message', onAnswer);
      window.parent.postMessage({ to: 'artwork-profiles-uploader/steam', id, op, args }, STEAM);
    });
  }

  // Allowed destinations: names of the shape Steam uses for its storage (Google, Amazon, Azure).
  // Valve publishes no list of regions, so the shape of the name is checked rather than an exact list.
  // Limit: anyone can register a name of this shape (see the note at the top of this file).
  const STORAGE_HOSTS = [
    /^steamcloud-[a-z0-9-]+\.storage\.googleapis\.com$/,
    /^steamcloud-[a-z0-9-]+\.s3(\.dualstack)?\.[a-z]{2}(-[a-z]+)+-[0-9]\.amazonaws\.com$/,
    /^steamcloud[a-z0-9]+\.blob\.core\.windows\.net$/,
  ];
  const HEADER_ALLOWED = /^(content-type|content-disposition|cache-control|x-goog-[a-z0-9-]+|x-amz-[a-z0-9-]+|x-ms-[a-z0-9-]+)$/i;
  // Headers that could copy other data, change who may read the file, or redirect: always refused.
  const HEADER_METADATA = /^x-(goog|amz|ms)-meta-/i; // free-form labels on the stored file: harmless whatever their name
  const HEADER_FORBIDDEN = /(^|-)(acl|grant[a-z-]*|public-access)($|-)|copy|rename|source|redirect|tagging|tags|storage-class|access-tier|object-lock|legal-hold|immutability|encryption|security-token|user-project/i;
  const AZURE_HOST = /\.blob\.core\.windows\.net$/; // Azure signs uploads with an Authorization header instead of the address

  // Returns a reason to refuse the upload, or null when it may go out.
  function reasonToRefuse(target, headers, data) {
    if (target.protocol !== 'https:' || target.port || target.username || target.password || !STORAGE_HOSTS.some(shape => shape.test(target.hostname))) return 'destination refused: ' + target.hostname;
    if (!(data instanceof Uint8Array) || data.length === 0 || data.length > 5 * 1024 * 1024) return 'file refused';
    if (!Array.isArray(headers) || headers.length > 20) return 'headers refused';
    for (const pair of headers) {
      if (!Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== 'string' || typeof pair[1] !== 'string') return 'headers refused';
      const allowed = HEADER_ALLOWED.test(pair[0]) || (/^authorization$/i.test(pair[0]) && AZURE_HOST.test(target.hostname));
      if (!allowed || (!HEADER_METADATA.test(pair[0]) && HEADER_FORBIDDEN.test(pair[0])) || pair[1].length > 2000) return 'header refused: ' + pair[0].slice(0, 60);
    }
    return null;
  }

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

  async function put(url, headers, data) {
    const target = new URL(url), refusal = reasonToRefuse(target, headers, data);
    if (refusal) throw new Error(refusal);
    let response;
    try { response = await fetch(target.href, { method: 'PUT', headers, body: data, credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(300000) }); }
    catch (error) { throw new Error('upload failed: ' + (error && error.message)); }
    if (!response.ok) {
      // Show the start of the storage server's own explanation; the log cleans the text before printing it.
      const reason = (await firstBytes(response, 4096)).replace(/\s+/g, ' ').trim().slice(0, 200);
      throw new Error('storage answered HTTP ' + response.status + (reason ? ': ' + reason : ''));
    }
  }
