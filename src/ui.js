
  // ===== Upload queue and panel =====
  const SIZE_LIMIT = 5 * 1024 * 1024, BATCH_LIMIT = 5, BLANK = 'ㅤ'; // the title of part N is N blank characters
  const DESTINATION_NAMES = { workshop: 'a Workshop item', screenshot: 'a screenshot', guide: 'a guide' };
  // File names are shown without control characters and without characters that reverse the reading direction.
  const tidyName = name => name.replace(/[\u0000-\u001f\u007f\u061c\u180e\u200b-\u200f\u2028\u2029\u202a-\u202e\u2060-\u2069\ufeff]/g, '?').slice(0, 120);
  const printable = value => String(value).replace(/[^\x20-\x7e]/g, '?').slice(0, 200); // for text that came from the page
  const toHex = buffer => Array.from(new Uint8Array(buffer), b => b.toString(16).padStart(2, '0')).join('');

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

  async function uploadOne(file, title, description, visibility, destination, say, slot) {
    const match = /\.(gif|png|jpe?g)$/i.exec(file.name);
    if (!match) throw new Error('only GIF, PNG and JPG files are supported');
    if (file.size > SIZE_LIMIT) throw new Error('the file is larger than 5 MB');
    const kind = match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase();
    const data = new Uint8Array(await file.arrayBuffer());
    // "Long image": a GIF normally ends with byte 3B; it is sent ending with 21 instead. The file on disk is not changed.
    if (kind === 'gif' && data.length > 0 && data[data.length - 1] === 0x3b) data[data.length - 1] = 0x21;
    const sha = toHex(await crypto.subtle.digest('SHA-1', data));
    const name = 'upload_' + toHex(crypto.getRandomValues(new Uint8Array(8))) + '.' + kind;

    say('step 1 of 4: asking Steam where to put the file');
    const begin = await steam('begin', { size: data.length, sha, name });
    if (begin.eresult !== 1) throw new Error('Steam Cloud refused the file (result ' + printable(begin.eresult) + ')');
    try {
      const target = checkTarget(begin);
      say('step 2 of 4: sending the file to ' + target.url.hostname);
      await put(target.url.href, target.headers, data, name, slot);
    } catch (error) {
      await steam('commit', { sha, name, ok: false }).catch(() => {}); // tell Steam the upload was abandoned
      throw error;
    }
    say('step 3 of 4: telling Steam the file is there');
    const commit = await steam('commit', { sha, name, ok: true });
    if (commit.eresult !== 1 || commit.committed !== true) throw new Error('Steam Cloud did not keep the file (result ' + printable(commit.eresult) + ')');
    say('step 4 of 4: publishing as ' + DESTINATION_NAMES[destination]);
    // Never retried: after a timeout the item may exist anyway.
    let published;
    // Without an answer we cannot know: Steam may have published the item anyway.
    try { published = await steam('publish', { name, title, description, visibility, destination }); }
    catch (error) { throw Object.assign(new Error(error && error.message), { maybePublished: true }); }
    if (published.isPublishReply !== true || published.eresult !== 1 || typeof published.itemId !== 'string' || !/^[1-9][0-9]{4,19}$/.test(published.itemId)) throw new Error('Steam did not publish the item (result ' + printable(published.eresult) + ')');
    if (published.needsAgreement === true) say('note: Steam keeps the item hidden until you accept the Workshop agreement (open the item page)');
    return published.itemId;
  }

  // The look of the panel. Applied as a constructed style sheet, so no page rule can change or block it.
  // One system: one radius for controls, one filled button (Upload), everything else quiet.
  const PANEL_CSS = `
    .swu { --ground: #09080b; --well: #171318; --field: #241d23; --line: #362c34; --ink: #f4eef3; --soft: #a1949d; --action: #e4a6d1; --action-up: #f0c5e3; --r: 6px;
      --sans: "APU Body", "Segoe UI", system-ui, sans-serif; --mono: "APU Mono", Consolas, ui-monospace, monospace;
      box-sizing: border-box; display: flex; flex-direction: column; gap: 14px; padding: 18px; background: radial-gradient(120% 60% at 100% 0%, rgba(135,55,106,.10), transparent 60%), var(--ground); color: var(--ink); font: 13px/1.45 var(--sans); user-select: none; }
    .swu * { box-sizing: border-box; font: inherit; }
    .swu header { display: flex; align-items: baseline; justify-content: space-between; }
    .swu h1 { margin: 0; font-family: "APU Title", var(--sans); font-size: 19px; font-weight: 700; letter-spacing: -.01em; }
    .swu header .quiet { font-family: var(--mono); font-size: 11px; letter-spacing: .12em; text-transform: uppercase; }
    .swu .drop { display: block; padding: 16px 12px; text-align: center; border: 1px dashed rgba(228,166,209,.55); border-radius: var(--r); background: linear-gradient(180deg, rgba(228,166,209,.06), transparent), var(--well); cursor: pointer; transition: background .15s; }
    .swu .drop:hover, .swu .drop.over { background: var(--field); }
    .swu .drop:focus-within { outline: 2px solid var(--action); outline-offset: 2px; }
    .swu .drop strong { display: block; font-size: 14px; font-weight: 600; }
    .swu .drop span { color: var(--soft); }
    .swu .drop span, .swu .tally, .swu li small { font-family: var(--mono); font-size: 11px; letter-spacing: .03em; }
    .swu .drop input { position: absolute; width: 1px; height: 1px; opacity: 0; pointer-events: none; }
    .swu .drop.locked { opacity: .5; cursor: default; }
    .swu ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
    .swu li { display: grid; grid-template-columns: 40px 1fr auto; gap: 10px; align-items: center; padding: 6px; background: var(--well); border-radius: var(--r); }
    .swu li img, .swu li i { width: 40px; height: 40px; object-fit: cover; border-radius: 2px; background: var(--field); }
    .swu li b { display: block; font-weight: 400; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .swu li small { color: var(--soft); font-size: 12px; }
    .swu .tally { display: flex; justify-content: space-between; align-items: center; color: var(--soft); font-size: 12px; }
    .swu input[type=text], .swu textarea { width: 100%; padding: 8px 10px; background: var(--well); color: var(--ink); border: 1px solid var(--line); border-radius: var(--r); user-select: text; }
    .swu textarea { min-height: 64px; resize: vertical; }
    .swu ::placeholder { color: var(--soft); opacity: .8; }
    .swu fieldset { margin: 0; padding: 0; border: 0; min-width: 0; }
    .swu legend { padding: 0; margin-bottom: 6px; font-weight: 700; }
    .swu .choice { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; border: 1px solid var(--line); border-radius: var(--r); overflow: hidden; }
    .swu .choice label { padding: 7px 4px; text-align: center; color: var(--soft); cursor: pointer; transition: background .15s, color .15s; }
    .swu .choice label + label { border-left: 1px solid var(--line); }
    .swu .choice label:hover { color: var(--ink); }
    .swu .choice label:has(input:checked) { background: rgba(228,166,209,.10); color: var(--ink); box-shadow: inset 0 -2px 0 var(--action); }
    .swu .choice label:has(input:focus-visible) { outline: 2px solid var(--action); outline-offset: -2px; }
    .swu .choice label:has(input:disabled) { opacity: .5; cursor: default; }
    .swu .choice input { position: absolute; opacity: 0; pointer-events: none; }
    .swu button { cursor: pointer; border-radius: var(--r); transition: background .15s, color .15s, transform .08s; }
    .swu button:active:not(:disabled) { transform: translateY(1px); }
    .swu .go { padding: 10px 12px; background: #361e2f; color: #f4ebf1; border: 1px solid #633c57; font-weight: 700; font-size: 14px; }
    .swu .go:hover:not(:disabled) { background: #412539; border-color: #814e70; }
    .swu .quiet { padding: 2px 8px; background: none; color: var(--soft); border: 1px solid transparent; }
    .swu .quiet:hover:not(:disabled) { color: var(--ink); border-color: var(--line); }
    .swu :disabled { opacity: .5; cursor: default; }
    .swu :focus-visible { outline: 2px solid var(--action); outline-offset: 2px; }
    .swu progress { width: 100%; height: 4px; appearance: none; border: 0; border-radius: 2px; background: var(--field); overflow: hidden; }
    .swu progress::-webkit-progress-bar { background: var(--field); }
    .swu progress::-webkit-progress-value { background: var(--action); }
    .swu pre { margin: 0; flex: 1 1 auto; min-height: 84px; max-height: 220px; overflow: auto; padding: 10px; background: var(--well); border-radius: var(--r); color: var(--soft); white-space: pre-wrap; overflow-wrap: anywhere; font: 11.5px/1.5 var(--mono); user-select: text; cursor: text; }
    .swu pre:empty::before { content: "Progress and the links to the published items appear here."; font-family: var(--sans); }
    .swu a { color: var(--action); text-underline-offset: 3px; }
    .swu a:hover { color: var(--action-up); }
    .swu footer { display: flex; flex-direction: column; align-items: center; gap: 6px; }
    .swu footer .button { align-self: stretch; }
    .swu footer .button { display: block; margin-bottom: 6px; padding: 9px 12px; text-align: center; text-decoration: none; color: var(--ink); border: 1px solid var(--line); border-radius: var(--r); transition: border-color .15s, background .15s; }
    .swu footer .button:hover { color: var(--ink); background: var(--field); border-color: var(--action); }
    .swu > div:empty, .swu ul:empty, .swu [hidden] { display: none; }
    .swu.fill pre { max-height: none; }
    .swu pre .file { color: var(--ink); }
    .swu pre .done, .swu pre .done a { color: #e8b1d8; }
    .swu pre .failed { color: #ff8a7a; }
    @media (prefers-reduced-motion: reduce) { .swu * { transition: none !important; } }
  `;

  // Builds the panel. The caller decides where it is shown and what Close does.
  function buildPanel(frameStyle, onClose) {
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
    const destination = group('to', 'What are you uploading?', [['workshop', 'Workshop'], ['screenshot', 'Screenshot'], ['guide', 'Guide']]);
    const visibility = group('who', 'Visibility', [['0', 'Public'], ['1', 'Friends only'], ['2', 'Hidden']]);
    const start = make('button', { type: 'button', className: 'go' }, 'Upload'), close = make('button', { type: 'button', className: 'quiet' }, 'Close');
    const meter = make('progress', { max: 1, value: 0 }), slot = make('div'), journal = make('pre');
    const frame = make('section', { className: 'swu' },
      make('header', {}, make('h1', {}, 'Artwork Profiles Uploader'), close),
      drop, list, tally, title, description, destination.box, visibility.box, start, meter, slot, journal,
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
      journal.append(row); journal.scrollTop = journal.scrollHeight;
    };

    // The chosen files, in the order they will be published.
    let chosen = [], busy = false;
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
          if (unsure && file === chosen[0]) { unsure = false; published++; say('Part ' + published + ' counted as published. The next file will be part ' + (published + 1) + '.'); }
          chosen = chosen.filter(other => other !== file); showFiles();
        });
        return make('li', {}, picture, make('div', {}, make('b', {}, tidyName(file.name)), make('small', {}, sizeText(file.size))), remove);
      }));
      tally.hidden = chosen.length < 2; count.textContent = chosen.length + ' files, published in this order';
    };
    const choose = files => {
      if (busy) return;
      unsure = false;
      if (published > 0) say('New files chosen: numbering starts again at part 1.');
      published = 0;
      if (files.length > BATCH_LIMIT) { chosen = []; say('Choose no more than ' + BATCH_LIMIT + ' files at once. The selection was cleared.'); }
      else chosen = Array.from(files).sort((a, b) => byName.compare(a.name, b.name));
      showFiles();
    };
    picker.addEventListener('change', () => { choose(picker.files); picker.value = ''; });
    for (const type of ['dragenter', 'dragover']) drop.addEventListener(type, event => { event.preventDefault(); drop.classList.add('over'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('over'));
    drop.addEventListener('drop', event => { event.preventDefault(); drop.classList.remove('over'); if (event.isTrusted && event.dataTransfer) choose(event.dataTransfer.files); });
    clear.addEventListener('click', event => { if (event.isTrusted && !busy) { chosen = []; published = 0; unsure = false; showFiles(); } });

    const setBusy = state => {
      busy = state; drop.classList.toggle('locked', state);
      for (const control of [picker, clear, title, description, ...destination.inputs, ...visibility.inputs, start, close, ...list.querySelectorAll('button')]) control.disabled = state;
    };
    close.addEventListener('click', event => { if (event.isTrusted) onClose(); });
    start.addEventListener('click', async event => {
      if (!event.isTrusted || busy) return; // a real click or key press only
      const queue = chosen.slice();
      if (queue.length === 0 || queue.length > BATCH_LIMIT) return say('Choose between 1 and ' + BATCH_LIMIT + ' files.');
      const ownTitle = title.value.trim(), ownDescription = description.value.trim();
      if (new TextEncoder().encode(ownTitle).length > 128) return say('The title is too long: Steam allows 128 bytes.');
      if (new TextEncoder().encode(ownDescription).length > 8000) return say('The description is too long: Steam allows 8000 bytes.');
      let doneNow = 0;
      const chosenVisibility = Number(visibility.value()), chosenDestination = destination.value();
      const now = JSON.stringify([ownTitle, ownDescription, chosenVisibility, chosenDestination]);
      if (published > 0 && now !== settings) return say('To continue the stopped batch, keep the same title, description, type and visibility. To start over, press Remove all.');
      settings = now; unsure = false;
      setBusy(true); // nothing can be changed while the batch runs
      meter.max = queue.length; meter.value = 0;
      for (let i = 0; i < queue.length; i++) {
        say('[' + (i + 1) + '/' + queue.length + '] ' + tidyName(queue[i].name));
        try {
          // Without a title of your own, part N is named with N invisible characters.
          const itemId = await uploadOne(queue[i], ownTitle || BLANK.repeat(published + i + 1), ownDescription, chosenVisibility, chosenDestination, line => say('    ' + line), slot);
          say('    DONE: https://steamcommunity.com/sharedfiles/filedetails/?id=' + itemId);
          meter.value = i + 1; doneNow++;
        } catch (error) {
          say('    FAILED: ' + printable(error && error.message)); // stop here so the parts stay in order
          if (error && error.maybePublished) { unsure = true; say('    Stopped while publishing: Steam did not answer. Check on Steam whether this item appeared. If it did, press Remove on it; if not, press Upload again.'); }
          else say('    Stopped. This file was not published. Fix it or press Remove on it, then press Upload to go on with the rest.');
          break;
        }
      }
      setBusy(false);
      // After a full success the selection is cleared, so a second click cannot publish the same files again.
      if (doneNow === queue.length) { chosen = []; published = 0; }
      else {
        // The files that were published leave the list, so trying again cannot publish them twice; numbering goes on from there.
        chosen = queue.slice(doneNow); published += doneNow;
        if (doneNow > 0) say('    The ' + doneNow + ' published file' + (doneNow > 1 ? 's were' : ' was') + ' taken off the list. Upload continues with part ' + (published + 1) + '.');
      }
      showFiles();
    });
    return frame;
  }
  const panelSheet = () => { const sheet = new CSSStyleSheet(); sheet.replaceSync(PANEL_CSS); return sheet; };
