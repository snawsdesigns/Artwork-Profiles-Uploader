
  // Cancel (signal) stops the waiting only: a request that already left may still be carried out by Steam.
  const steam = (op, args, signal) => new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(cancelledError(false));
    const onCancel = () => reject(cancelledError(true));
    signal?.addEventListener('abort', onCancel);
    steamOps[op](args).then(resolve, reject).finally(() => signal?.removeEventListener('abort', onCancel));
  });

  // Names Steam's storage is known to use, and the headers it may ask for: see storage.js. No command is produced for anything else.
  // Only plain characters may reach the command line, so nothing in it can end the quotes or add an argument.
  // The backslash is refused because Windows PowerShell 5 mishandles one at the end of a quoted argument.
  const plainText = text => text.length <= 2000 && /^[\x20-\x7e]*$/.test(text) && !/['"`$;|<>\\^\[\]{}]/.test(text);
  const plainValue = text => plainText(text) && !/[&%]/.test(text); // header values: stricter than the address, which needs & and %

  // Step 2 by hand: save the exact bytes to Downloads and show the command that sends them.
  function put(url, headers, data, name, slot, signal) {
    return new Promise((resolve, reject) => {
      const hostname = new URL(url).hostname;
      if (!storageAllowed(hostname)) return reject(new Error('destination refused: ' + hostname));
      if (!plainText(url) || headers.some(([n, v]) => !headerAllowed(hostname, n) || !plainValue(v))) return reject(new Error('the upload address or headers contain unexpected characters'));
      if (signal?.aborted) return reject(cancelledError(false));
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([data])); link.download = name; link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60000);
      const command = ["curl.exe --globoff -sS -o NUL -w '%{http_code}'", '-T "$HOME\\Downloads\\' + name + '"', ...headers.map(([n, v]) => "-H '" + n + ': ' + v + "'"), "'" + url + "'"].join(' ');
      const box = Object.assign(document.createElement('textarea'), { readOnly: true, rows: 6, value: command, className: 'command' });
      box.style.cssText = 'width:100%;box-sizing:border-box;margin:6px 0;user-select:text';
      const button = label => Object.assign(document.createElement('button'), { type: 'button', textContent: label });
      const copy = button('Copy'), done = button('It printed 200 or 201'), cancel = button('Cancel');
      copy.className = 'quiet'; done.className = 'quiet confirm'; cancel.className = 'quiet';
      const onCancel = () => settle(reject, cancelledError(true)); // the batch's Cancel; Steam is then told the upload was abandoned
      const settle = (fn, value) => { signal?.removeEventListener('abort', onCancel); slot.replaceChildren(); fn(value); };
      signal?.addEventListener('abort', onCancel);
      copy.addEventListener('click', () => { box.select(); navigator.clipboard.writeText(command).catch(() => {}); });
      done.addEventListener('click', event => { if (event.isTrusted) settle(resolve); });
      // Same as the batch's Cancel: the command may already have been run, so Steam is told the upload was abandoned.
      cancel.addEventListener('click', event => { if (event.isTrusted) settle(reject, cancelledError(true)); });
      slot.replaceChildren('Run this in PowerShell (not in cmd); it must print 200 or 201:', box, copy, ' ', done, ' ', cancel);
    });
  }
