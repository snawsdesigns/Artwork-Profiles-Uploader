
  // ===== Upload queue and panel =====
  const SIZE_LIMIT = 5 * 1024 * 1024, BATCH_LIMIT = 5, BLANK = 'ㅤ'; // the title of part N is N blank characters
  const LOG_LIMIT = 500; // lines kept in the log
  const DESTINATION_NAMES = { workshop: 'a Workshop item', screenshot: 'a screenshot', guide: 'a guide', video: 'a video' };
  // File names are shown without control characters and without characters that reverse the reading direction.
  const tidyName = name => name.replace(/[\u0000-\u001f\u007f\u061c\u180e\u200b-\u200f\u2028\u2029\u202a-\u202e\u2060-\u2069\ufeff]/g, '?').slice(0, 120);
  const printable = value => String(value).replace(/[^\x20-\x7e]/g, '?').slice(0, 200); // for text that came from the page
  const toHex = buffer => Array.from(new Uint8Array(buffer), b => b.toString(16).padStart(2, '0')).join('');
  const VERSION = '__VERSION__'; // filled in from manifest.json by build.cjs; shown in the panel and in error lines for support

  // Steam answers with a result number (EResult). The common ones are explained; the number stays in the text for support.
  const RESULTS = {
    2: 'general failure', 3: 'no connection to Steam', 8: 'Steam did not accept the request', 10: 'Steam is busy, try again in a minute',
    15: 'access denied', 16: 'Steam timed out', 17: 'the account is banned from this', 20: 'Steam is temporarily unavailable',
    21: 'not logged on to Steam', 24: 'the account is not allowed to do this', 25: 'a Steam limit was reached',
    29: 'Steam already had this request', 40: 'blocked by Steam', 44: 'Steam is read-only for maintenance, try again later',
    54: 'Steam Cloud has no room left for this account', 84: 'too many requests in a short time, wait a while and try again',
    112: 'limited Steam account (new accounts that have not spent money on Steam cannot do this)', 116: 'Steam is making this account wait before it can post (community cooldown)',
  };
  const result = code => '(result ' + printable(code) + (Object.hasOwn(RESULTS, code) ? ': ' + RESULTS[code] : '') + ')';

  // Thrown when Cancel is pressed. sent: the request may already have reached Steam.
  const cancelledError = sent => Object.assign(new Error('cancelled'), { cancelled: true, notSent: !sent });

  // Checks the upload address Steam returned and turns it into a URL plus the headers to send.
  function checkTarget(reply) {
    const { host, path, headers } = reply;
    if (reply.https !== true || typeof host !== 'string' || typeof path !== 'string' || !/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/.test(host) || !/^\/[^/\\]/.test(path)) throw new Error('Steam returned an unusable upload address');
    if (!Array.isArray(headers) || headers.length > 20 || !headers.every(h => Array.isArray(h) && h.length === 2 && typeof h[0] === 'string' && typeof h[1] === 'string')) throw new Error('Steam returned unusable upload headers');
    const url = new URL('https://' + host + path);
    if (url.hostname !== host || url.port || url.username || url.password) throw new Error('Steam returned an unusable upload address');
    // Content-Length and Host are set by the sender itself and cannot be overridden.
    return { url, headers: headers.filter(([n]) => !/^(content-length|host)$/i.test(n)) };
  }

  // Waits, unless Cancel is pressed first.
  const pause = (ms, signal) => new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(cancelledError(false));
    const onCancel = () => { clearTimeout(timer); reject(cancelledError(false)); };
    const timer = setTimeout(() => { signal?.removeEventListener('abort', onCancel); resolve(); }, ms);
    signal?.addEventListener('abort', onCancel, { once: true });
  });

  // What a file is, by its name, and whether its first bytes agree. Used when files are chosen and again before sending.
  const kindOf = name => { const match = /\.(gif|png|jpe?g)$/i.exec(name); return match && (match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase()); };
  const SIGNATURES = { gif: [0x47, 0x49, 0x46, 0x38], png: [0x89, 0x50, 0x4e, 0x47], jpg: [0xff, 0xd8, 0xff] };
  // What the first bytes say the file really is (gif, png or jpg), or null for anything else.
  const realKind = bytes => Object.keys(SIGNATURES).find(kind => SIGNATURES[kind].every((b, i) => bytes[i] === b)) || null;
  // Returns why a file cannot be sent, or '' when it can; checks only what is known without reading the file.
  const quickRefusal = file => !kindOf(file.name) ? 'only GIF, PNG and JPG files are supported'
    : file.size === 0 ? 'the file is empty' : file.size > SIZE_LIMIT ? 'the file is larger than 5 MB' : '';
  // Pictures saved from websites often carry the wrong extension (a "picture.jpg" that is a PNG): say how to fix it.
  const notWhatItSays = (kind, actual) => actual ? 'the file is really a ' + actual.toUpperCase() + ', not a ' + kind.toUpperCase() + ': rename it to .' + actual + ' and choose it again'
    : 'the file is not really a ' + kind.toUpperCase() + ' (its contents do not match its name)';

  // Steps 1 to 3: asks Steam where to put the file, sends it there and tells Steam it arrived.
  async function storeFile(data, sha, name, say, slot, signal) {
    say('step 1 of 4: asking Steam where to put the file');
    let begin;
    // A Cancel after the request left: Steam may have opened the upload, so it is told the upload was abandoned (not waited for).
    try { begin = await steam('begin', { size: data.length, sha, name }, signal); }
    catch (error) { if (error && error.cancelled && !error.notSent) steam('commit', { sha, name, ok: false }).catch(() => {}); throw error; }
    if (begin.eresult !== 1) throw new Error('Steam Cloud refused the file ' + result(begin.eresult));
    try {
      const target = checkTarget(begin);
      say('step 2 of 4: sending the file to ' + target.url.hostname);
      await put(target.url.href, target.headers, data, name, slot, signal);
    } catch (error) {
      // Tell Steam the upload was abandoned. Not tied to Cancel, so it still goes out. It is not waited for after a Cancel,
      // nor before another try (on a bad connection that answer can take up to 45 seconds, and the next try does not need it).
      const abandon = steam('commit', { sha, name, ok: false }).catch(() => {});
      if (!(error && (error.cancelled || error.retry))) await abandon;
      throw error;
    }
    say('step 3 of 4: telling Steam the file is there');
    const commit = await steam('commit', { sha, name, ok: true }, signal);
    if (commit.eresult !== 1 || commit.committed !== true) throw new Error('Steam Cloud did not keep the file ' + result(commit.eresult));
  }

  async function uploadOne(file, title, description, visibility, destination, say, slot, signal) {
    const refusal = quickRefusal(file);
    if (refusal) throw new Error(refusal);
    const kind = kindOf(file.name);
    const data = new Uint8Array(await file.arrayBuffer());
    // Also checked when the file is chosen, but Upload can be pressed before that check has finished.
    const actual = realKind(data);
    if (actual !== kind) throw new Error(notWhatItSays(kind, actual));
    // "Long image": a GIF normally ends with byte 3B and a PNG with 82; the copy sent ends with 21 instead (as on the
    // artwork page). JPG files and files that end otherwise are sent as they are. The file on disk is not changed.
    const usualEnd = { gif: 0x3b, png: 0x82 }[kind];
    if (usualEnd && data.length > 0 && data[data.length - 1] === usualEnd) data[data.length - 1] = 0x21;
    const sha = toHex(await crypto.subtle.digest('SHA-1', data));
    // Steps 1 to 3 put the file in Steam Cloud; nothing is published before step 4, so they can safely be done again.
    // On a flaky connection the send to storage sometimes fails outright ("Failed to fetch"), or the storage server is
    // briefly busy (HTTP 5xx, 408, 429): it is then retried on its own, a few seconds later and with a fresh upload
    // address, instead of making you press Upload again.
    const SEND_TRIES = 6;
    let name;
    for (let attempt = 1; ; attempt++) {
      name = 'upload_' + toHex(crypto.getRandomValues(new Uint8Array(8))) + '.' + kind;
      try { await storeFile(data, sha, name, say, slot, signal); break; }
      catch (error) {
        if (!(error && error.retry) || attempt >= SEND_TRIES || signal?.aborted) throw error;
        say('note: sending to Steam storage did not work (' + printable(error.message) + '), trying again (' + (attempt + 1) + ' of ' + SEND_TRIES + ')');
        await pause(2000 * attempt, signal);
      }
    }
    say('step 4 of 4: publishing as ' + DESTINATION_NAMES[destination]);
    // Never retried: after a timeout the item may exist anyway.
    let published;
    // Without an answer we cannot know: Steam may have published the item anyway.
    // Only an error from before the request left (notSent) is sure to mean nothing was published.
    // A Cancel pressed before the request left counts as not sent; one pressed while waiting for the answer cannot know.
    try { published = await steam('publish', { name, title, description, visibility, destination }, signal); }
    catch (error) { throw Object.assign(new Error(error && error.message), { maybePublished: !(error && error.notSent === true), cancelled: error?.cancelled === true }); }
    if (published.isPublishReply !== true || published.eresult !== 1 || typeof published.itemId !== 'string' || !/^[1-9][0-9]{4,19}$/.test(published.itemId)) {
      // Result 1 (OK) in an answer that cannot be read, or 16 (Timeout): Steam may have made the item all the same.
      const unclear = published.eresult === 1 || published.eresult === 16;
      throw Object.assign(new Error((unclear ? 'unclear answer from Steam ' : 'Steam did not publish the item ') + result(published.eresult)), { maybePublished: unclear });
    }
    if (published.needsAgreement === true) say('note: Steam keeps the item hidden until you accept the Workshop agreement (open the item page)');
    if (destination === 'screenshot') {
      // "Long image" for screenshots: Steam is asked to record the size as 1000 by 1. The item is on Steam already,
      // so whatever happens here it counts as published (stopping would invite a second copy); a refusal is only noted.
      // Not tied to Cancel: a cancelled resize could not say whether the size was set. It takes a moment; Cancel then stops the rest.
      const why = await steam('resize', { itemId: published.itemId }).then(r => r.eresult === 1 ? '' : result(r.eresult), error => printable(error && error.message));
      if (why) say('note: item ' + published.itemId + ' was published, but Steam did not set the long screenshot size: ' + why);
    }
    return published.itemId;
  }

  // The look of the panel. Applied as a constructed style sheet, so no page rule can change or block it.
  // One system: one radius for controls, one filled button (Upload), everything else quiet.
  const PANEL_CSS = `
    .swu { --ground: #17212e; --well: #101822; --field: #223144; --line: #34485f; --ink: #dde5ee; --soft: #93a6ba; --action: #66c0f4; --action-up: #8ad1f8; --r: 4px;
      box-sizing: border-box; display: flex; flex-direction: column; gap: 14px; padding: 18px; background: var(--ground); color: var(--ink); font: 13px/1.45 "Segoe UI", system-ui, sans-serif; user-select: none; }
    .swu * { box-sizing: border-box; font: inherit; }
    .swu header { display: flex; align-items: baseline; justify-content: space-between; }
    .swu h1 { margin: 0; font-size: 17px; font-weight: 600; letter-spacing: .01em; }
    .swu .drop { display: block; padding: 16px 12px; text-align: center; border: 1px solid var(--action); border-radius: var(--r); background: var(--well); cursor: pointer; transition: background .15s; }
    .swu .drop:hover, .swu .drop.over { background: var(--field); }
    .swu .drop:focus-within { outline: 2px solid var(--action); outline-offset: 2px; }
    .swu .drop strong { display: block; font-size: 14px; font-weight: 600; }
    .swu .drop span { color: var(--soft); font-size: 12px; }
    .swu .drop input { position: absolute; width: 1px; height: 1px; opacity: 0; pointer-events: none; }
    .swu .drop.locked { opacity: .5; cursor: default; }
    .swu ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
    .swu li { display: grid; grid-template-columns: 40px 1fr auto; gap: 10px; align-items: center; padding: 6px; background: var(--well); border-radius: var(--r); }
    .swu li img, .swu li i { width: 40px; height: 40px; object-fit: cover; border-radius: 2px; background: var(--field); }
    .swu li b { display: block; font-weight: 400; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .swu li small { color: var(--soft); font-size: 12px; }
    .swu .tally { display: flex; justify-content: space-between; align-items: center; color: var(--soft); font-size: 12px; }
    .swu input[type=text], .swu textarea { width: 100%; padding: 8px 10px; background: var(--well); color: var(--ink); border: 1px solid var(--line); border-radius: var(--r); user-select: text; }
    .swu textarea { min-height: 64px; max-height: 240px; resize: vertical; }
    .swu ::placeholder { color: var(--soft); opacity: .8; }
    .swu fieldset { margin: 0; padding: 0; border: 0; min-width: 0; }
    .swu legend { padding: 0; margin-bottom: 6px; font-weight: 600; }
    .swu .choice { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; border: 1px solid var(--line); border-radius: var(--r); overflow: hidden; }
    .swu .choice label { padding: 7px 4px; text-align: center; color: var(--soft); cursor: pointer; transition: background .15s, color .15s; }
    .swu .choice label + label { border-left: 1px solid var(--line); }
    .swu .choice label:hover { color: var(--ink); }
    .swu .choice label:has(input:checked) { background: var(--field); color: var(--ink); box-shadow: inset 0 -2px 0 var(--action); }
    .swu .choice label:has(input:focus-visible) { outline: 2px solid var(--action); outline-offset: -2px; }
    .swu .choice label:has(input:disabled) { opacity: .5; cursor: default; }
    .swu .choice input { position: absolute; opacity: 0; pointer-events: none; }
    .swu button { cursor: pointer; border-radius: var(--r); transition: background .15s, color .15s, transform .08s; }
    .swu button:active:not(:disabled) { transform: translateY(1px); }
    .swu .go { padding: 10px 12px; background: var(--action); color: #0d1620; border: 0; font-weight: 600; font-size: 14px; }
    .swu .go:hover:not(:disabled) { background: var(--action-up); }
    .swu h1 .version { font-size: 12px; font-weight: 400; color: var(--soft); letter-spacing: 0; }
    .swu .actions { display: flex; gap: 8px; }
    .swu .actions .go { flex: 1; }
    .swu .cancel { padding: 10px 16px; background: none; color: var(--ink); border: 1px solid var(--line); font-size: 14px; }
    .swu .cancel:hover:not(:disabled) { border-color: #ff8a7a; }
    .swu .quiet { padding: 2px 8px; background: none; color: var(--soft); border: 1px solid transparent; }
    .swu .quiet:hover:not(:disabled) { color: var(--ink); border-color: var(--line); }
    .swu :disabled { opacity: .5; cursor: default; }
    .swu :focus-visible { outline: 2px solid var(--action); outline-offset: 2px; }
    .swu progress { width: 100%; height: 4px; appearance: none; border: 0; border-radius: 2px; background: var(--field); overflow: hidden; }
    .swu progress::-webkit-progress-bar { background: var(--field); }
    .swu progress::-webkit-progress-value { background: var(--action); }
    .swu pre { margin: 0; flex: 1 1 auto; min-height: 84px; max-height: 220px; overflow: auto; padding: 10px; background: var(--well); border-radius: var(--r); color: var(--soft); white-space: pre-wrap; overflow-wrap: anywhere; font: 12px/1.5 Consolas, ui-monospace, monospace; user-select: text; cursor: text; }
    .swu pre:empty::before { content: "Links to the published items and any errors appear here."; font-family: "Segoe UI", system-ui, sans-serif; }
    .swu a { color: var(--action); text-underline-offset: 3px; }
    .swu a:hover { color: var(--action-up); }
    .swu footer { display: flex; flex-direction: column; align-items: center; gap: 6px; }
    .swu footer .button { align-self: stretch; }
    .swu footer .button { display: block; margin-bottom: 6px; padding: 9px 12px; text-align: center; text-decoration: none; color: var(--ink); border: 1px solid var(--line); border-radius: var(--r); transition: border-color .15s, background .15s; }
    .swu footer .button:hover { color: var(--ink); background: var(--field); border-color: var(--action); }
    .swu > div:empty, .swu ul:empty, .swu [hidden] { display: none; }
    .swu.fill pre { max-height: none; }
    .swu pre .file { color: var(--ink); }
    .swu pre .done, .swu pre .done a { color: #a4d007; }
    .swu pre .failed { color: #ff8a7a; }
    @media (prefers-reduced-motion: reduce) { .swu * { transition: none !important; } }
  `;

  // Builds the panel. The caller decides where it is shown and what Close does.
  function buildPanel(frameStyle, onClose, refusal = '', askAccess = null) {
    const make = (tag, props = {}, ...children) => { const node = Object.assign(document.createElement(tag), props); node.append(...children); return node; };
    const group = (name, legend, options) => {
      const inputs = options.map(([value], i) => make('input', { type: 'radio', name, value, checked: i === 0 }));
      const box = make('fieldset', {}, make('legend', {}, legend), make('div', { className: 'choice' }, ...options.map(([, label], i) => make('label', {}, inputs[i], label))));
      return { box, inputs, value: () => inputs.find(input => input.checked).value };
    };
    const picker = make('input', { type: 'file', multiple: true, accept: '.gif,.png,.jpg,.jpeg' });
    const drop = make('label', { className: 'drop' }, picker, make('strong', {}, 'Click or drag and drop images'), make('span', {}, 'JPG, PNG or GIF, up to 5 MB each, ' + BATCH_LIMIT + ' files at most'));
    const list = make('ul'), count = make('span'), clear = make('button', { type: 'button', className: 'quiet clear' }, 'Remove all');
    const tally = make('div', { className: 'tally', hidden: true }, count, clear);
    const title = make('input', { type: 'text', maxLength: 128, placeholder: 'Title (leave empty for an invisible one)' });
    title.setAttribute('aria-label', 'Title');
    const description = make('textarea', { maxLength: 8000, rows: 3, placeholder: 'Description (optional)' });
    description.setAttribute('aria-label', 'Description');
    const destination = group('to', 'What are you uploading?', [['workshop', 'Workshop'], ['screenshot', 'Screenshot'], ['guide', 'Guide'], ['video', 'Video']]);
    const visibility = group('who', 'Visibility', [['0', 'Public'], ['1', 'Friends only'], ['2', 'Hidden']]);
    const start = make('button', { type: 'button', className: 'go' }, 'Upload'), close = make('button', { type: 'button', className: 'quiet' }, 'Close');
    const cancel = make('button', { type: 'button', className: 'cancel', hidden: true }, 'Cancel'); // shown only while a batch runs
    const meter = make('progress', { max: 1, value: 0 }), slot = make('div'), journal = make('pre');
    const frame = make('section', { className: 'swu' },
      make('header', {}, make('h1', {}, 'Artwork Profiles Uploader ', make('small', { className: 'version' }, 'v' + VERSION)), close),
      drop, list, tally, title, description, destination.box, visibility.box, make('div', { className: 'actions' }, start, cancel), meter, slot, journal,
      make('footer', {},
        make('a', { href: 'https://steamcommunity.com/sharedfiles/edititem/767/3/', target: '_blank', rel: 'noopener noreferrer', className: 'button' }, 'Artwork Showcase Upload'),
        make('a', { href: 'https://www.snawsdesigns.com', target: '_blank', rel: 'noopener noreferrer', className: 'plain' }, 'Order Best Steam and Discord Design'),
        make('a', { href: 'https://discord.gg/ArtworkProfiles', target: '_blank', rel: 'noopener noreferrer', className: 'plain' }, 'discord.gg/ArtworkProfiles')));
    frame.style.cssText = frameStyle;

    const say = line => {
      const kind = /^\s*DONE:/.test(line) ? 'done' : /^\s*FAILED:/.test(line) ? 'failed' : /^\[/.test(line) ? 'file' : '';
      const row = make('span', { className: kind });
      // The address of a published item becomes a link. It is built here from digits only, never taken from the page.
      const item = /^(\s*DONE: )(https:\/\/steamcommunity\.com\/sharedfiles\/filedetails\/\?id=[0-9]{5,20})$/.exec(line);
      if (item) row.append(item[1], make('a', { href: item[2], target: '_blank', rel: 'noopener noreferrer' }, item[2]), '\n'); else row.append(line + '\n');
      journal.append(row);
      while (journal.childElementCount > LOG_LIMIT) journal.firstElementChild.remove(); // a long session keeps only the latest lines
      journal.scrollTop = journal.scrollHeight;
    };

    // The chosen files, in the order they will be published.
    let chosen = [], busy = false, asking = false; // asking: Chrome's permission prompt is open
    let published = 0; // how many parts of the current selection are already on Steam (after a batch that stopped halfway)
    let settings = ''; // the title, description, type and visibility the stopped batch used
    let unsure = false; // the batch stopped while publishing, so the first file left may be on Steam already
    const byName = new Intl.Collator(undefined, { numeric: true }); // so that 2.gif comes before 10.gif
    const sizeText = bytes => bytes < 1024 * 1024 ? Math.max(1, Math.round(bytes / 1024)) + ' KB' : (bytes / 1024 / 1024).toFixed(1) + ' MB';
    const showFiles = () => {
      for (const picture of list.querySelectorAll('img')) URL.revokeObjectURL(picture.src);
      list.replaceChildren(...chosen.map(file => {
        const picture = make('img', { alt: '', src: URL.createObjectURL(file) });
        picture.addEventListener('error', () => { URL.revokeObjectURL(picture.src); picture.replaceWith(make('i')); }); // a page that forbids previews still gets the list
        const remove = make('button', { type: 'button', className: 'quiet remove', disabled: busy }, 'Remove');
        remove.addEventListener('click', event => {
          if (!event.isTrusted || busy) return;
          // The batch stopped while this file was being published, and you remove it: it did appear on Steam, so it keeps its part number.
          if (unsure && file === chosen[0]) { unsure = false; published++; }
          chosen = chosen.filter(other => other !== file); showFiles();
        });
        return make('li', {}, picture, make('div', {}, make('b', {}, tidyName(file.name)), make('small', {}, sizeText(file.size))), remove);
      }));
      tally.hidden = chosen.length < 2; count.textContent = chosen.length + ' files, published in this order';
    };
    // Files that cannot be sent are left out as soon as they are chosen, not halfway through a batch. The type, size and
    // emptiness are known at once; whether the contents match the name is checked just after, and such a file then
    // leaves the list (uploadOne checks it again, for an Upload pressed before this check has finished).
    let choice = 0; // which selection the contents check belongs to
    const choose = files => {
      if (busy) return;
      unsure = false;
      published = 0;
      if (files.length > BATCH_LIMIT) { chosen = []; say('Choose no more than ' + BATCH_LIMIT + ' files at once. The selection was cleared.'); showFiles(); return; }
      const fine = [];
      for (const file of Array.from(files)) {
        const refusal = quickRefusal(file);
        if (refusal) say('Skipped ' + tidyName(file.name) + ': ' + refusal + '.'); else fine.push(file);
      }
      chosen = fine.sort((a, b) => byName.compare(a.name, b.name));
      showFiles();
      const mine = ++choice;
      Promise.all(fine.map(async file => realKind(new Uint8Array(await file.slice(0, 4).arrayBuffer().catch(() => new ArrayBuffer(0)))))).then(actual => {
        const wrong = fine.filter((file, i) => actual[i] !== kindOf(file.name));
        if (mine !== choice || busy || wrong.length === 0) return; // a newer selection, or a batch already running (uploadOne will refuse them)
        for (const file of wrong) say('Skipped ' + tidyName(file.name) + ': ' + notWhatItSays(kindOf(file.name), actual[fine.indexOf(file)]) + '.');
        chosen = chosen.filter(file => !wrong.includes(file)); showFiles();
      });
    };
    picker.addEventListener('change', () => { choose(picker.files); picker.value = ''; });
    for (const type of ['dragenter', 'dragover']) drop.addEventListener(type, event => { event.preventDefault(); drop.classList.add('over'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('over'));
    drop.addEventListener('drop', event => { event.preventDefault(); drop.classList.remove('over'); if (event.isTrusted && event.dataTransfer) choose(event.dataTransfer.files); });
    clear.addEventListener('click', event => { if (event.isTrusted && !busy) { chosen = []; published = 0; unsure = false; showFiles(); } });

    let controller = null; // the running batch's Cancel
    const setBusy = state => {
      busy = state; drop.classList.toggle('locked', state);
      // Close stays off while a batch runs: closing mid-publish would leave no record of whether the item was made. Cancel first.
      for (const control of [picker, clear, title, description, ...destination.inputs, ...visibility.inputs, start, close, ...list.querySelectorAll('button')]) control.disabled = state;
      cancel.hidden = !state; cancel.disabled = false; cancel.textContent = 'Cancel';
    };
    close.addEventListener('click', event => { if (event.isTrusted) onClose(); });
    cancel.addEventListener('click', event => {
      if (!event.isTrusted || !busy || !controller) return;
      cancel.disabled = true; cancel.textContent = 'Cancelling'; controller.abort();
    });
    // Reads what the batch will use, or returns a reason it cannot start.
    const readForm = () => {
      const queue = chosen.slice();
      if (queue.length === 0 || queue.length > BATCH_LIMIT) return { problem: 'Choose between 1 and ' + BATCH_LIMIT + ' files.' };
      const ownTitle = title.value.trim(), ownDescription = description.value.trim();
      if (new TextEncoder().encode(ownTitle).length > 128) return { problem: 'The title is too long: Steam allows 128 bytes.' };
      if (new TextEncoder().encode(ownDescription).length > 8000) return { problem: 'The description is too long: Steam allows 8000 bytes.' };
      const chosenVisibility = Number(visibility.value()), chosenDestination = destination.value();
      const now = JSON.stringify([ownTitle, ownDescription, chosenVisibility, chosenDestination]);
      if ((published > 0 || unsure) && now !== settings) return { problem: 'To continue the stopped batch, keep the same title, description, type and visibility. To start over, press Remove all.' };
      return { queue, ownTitle, ownDescription, chosenVisibility, chosenDestination, now };
    };
    start.addEventListener('click', async event => {
      if (!event.isTrusted || busy || asking || refusal) return; // a real click or key press only
      let form = readForm();
      if (form.problem) return say(form.problem); // nothing to send: no need to ask for access
      if (askAccess) {
        // Access to Steam's storage is asked for only when it is needed. Chrome shows its prompt the first time;
        // once allowed, this returns at once. Nothing above awaits, so this still counts as part of the click.
        asking = true;
        let allowed = false;
        try { allowed = await askAccess(); } finally { asking = false; }
        if (!allowed) return say("Upload needs Chrome's permission to send your files to Steam's storage (Google Cloud, Amazon S3 or Microsoft Azure, whichever Steam picks). Press Upload again and choose Allow.");
        // The panel could still be used while Chrome's prompt was open: what is sent is what it shows now, not what it showed before.
        form = readForm();
        if (form.problem) return say(form.problem);
      }
      const { queue, ownTitle, ownDescription, chosenVisibility, chosenDestination, now } = form;
      let doneNow = 0;
      settings = now; unsure = false;
      controller = new AbortController();
      setBusy(true); // nothing can be changed while the batch runs
      meter.max = queue.length; meter.value = 0;
      for (let i = 0; i < queue.length; i++) {
        try {
          // Without a title of your own, part N is named with N invisible characters.
          const itemId = await uploadOne(queue[i], ownTitle || BLANK.repeat(published + i + 1), ownDescription, chosenVisibility, chosenDestination, line => { if (line.startsWith('note:')) say(line); }, slot, controller.signal);
          say('DONE: https://steamcommunity.com/sharedfiles/filedetails/?id=' + itemId);
          meter.value = i + 1; doneNow++;
          if (controller.signal.aborted && i + 1 < queue.length) { say('Cancelled. The files left were not published. Press Upload to go on with them, or Remove all to start over.'); break; }
        } catch (error) {
          const cancelled = error && error.cancelled === true;
          // stop here so the parts stay in order
          say(cancelled ? 'Cancelled while sending ' + tidyName(queue[i].name) + '.' : 'FAILED: ' + tidyName(queue[i].name) + ': ' + printable(error && error.message) + ' (v' + VERSION + ')');
          if (error && error.maybePublished) { unsure = true; say('Stopped while publishing: it is not known whether Steam made this item. Check on Steam whether it appeared. If it did, press Remove on it; if not, press Upload again.'); }
          else if (cancelled) say('This file was not published. Press Upload to go on with the rest, or Remove all to start over.');
          else say('Stopped. This file was not published. Fix it or press Remove on it, then press Upload to go on with the rest.');
          break;
        }
      }
      controller = null;
      setBusy(false);
      // After a full success the selection is cleared, so a second click cannot publish the same files again.
      if (doneNow === queue.length) { chosen = []; published = 0; }
      else {
        // The files that were published leave the list, so trying again cannot publish them twice; numbering goes on from there.
        chosen = queue.slice(doneNow); published += doneNow;
      }
      showFiles();
    });
    if (refusal) { say(refusal); start.disabled = true; } // Upload stays off
    return frame;
  }
  const panelSheet = () => { const sheet = new CSSStyleSheet(); sheet.replaceSync(PANEL_CSS); return sheet; };
