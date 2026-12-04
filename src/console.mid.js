
  const steam = (op, args) => steamOps[op](args);

  // Names Steam's storage is known to use (Google, Amazon, Azure). No command is produced for anything else.
  const STORAGE_HOSTS = [
    /^steamcloud-[a-z0-9-]+\.storage\.googleapis\.com$/,
    /^steamcloud-[a-z0-9-]+\.s3(\.dualstack)?\.[a-z]{2}(-[a-z]+)+-[0-9]\.amazonaws\.com$/,
    /^steamcloud[a-z0-9]+\.blob\.core\.windows\.net$/,
  ];
  const HEADER_ALLOWED = /^(content-type|content-disposition|cache-control|x-goog-[a-z0-9-]+|x-amz-[a-z0-9-]+|x-ms-[a-z0-9-]+)$/i;
  const HEADER_METADATA = /^x-(goog|amz|ms)-meta-/i; // free-form labels on the stored file: harmless whatever their name
  const HEADER_FORBIDDEN = /(^|-)(acl|grant[a-z-]*|public-access)($|-)|copy|rename|source|redirect|tagging|storage-class|object-lock|encryption|security-token|user-project/i;
  const AZURE_HOST = /\.blob\.core\.windows\.net$/; // Azure signs uploads with an Authorization header instead of the address
  // Only plain characters may reach the command line, so nothing in it can end the quotes or add an argument.
  // The backslash is refused because Windows PowerShell 5 mishandles one at the end of a quoted argument.
  const plainText = text => text.length <= 2000 && /^[\x20-\x7e]*$/.test(text) && !/['"`$;|<>\\^\[\]{}]/.test(text);
  const plainValue = text => plainText(text) && !/[&%]/.test(text); // header values: stricter than the address, which needs & and %

  // Step 2 by hand: save the exact bytes to Downloads and show the command that sends them.
  function put(url, headers, data, name, slot) {
    return new Promise((resolve, reject) => {
      if (!STORAGE_HOSTS.some(shape => shape.test(new URL(url).hostname))) return reject(new Error('destination refused: ' + new URL(url).hostname));
      if (!plainText(url) || headers.some(([n, v]) => !(HEADER_ALLOWED.test(n) || (/^authorization$/i.test(n) && AZURE_HOST.test(new URL(url).hostname))) || (!HEADER_METADATA.test(n) && HEADER_FORBIDDEN.test(n)) || !plainValue(v))) return reject(new Error('the upload address or headers contain unexpected characters'));
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([data])); link.download = name; link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60000);
      const command = ["curl.exe --globoff -sS -o NUL -w '%{http_code}'", '-T "$HOME\\Downloads\\' + name + '"', ...headers.map(([n, v]) => "-H '" + n + ': ' + v + "'"), "'" + url + "'"].join(' ');
      const box = Object.assign(document.createElement('textarea'), { readOnly: true, rows: 6, value: command, className: 'command' });
      box.style.cssText = 'width:100%;box-sizing:border-box;margin:6px 0;user-select:text';
      const button = label => Object.assign(document.createElement('button'), { type: 'button', textContent: label });
      const copy = button('Copy'), done = button('It printed 200 or 201'), cancel = button('Cancel');
      copy.className = 'quiet'; done.className = 'quiet confirm'; cancel.className = 'quiet';
      const settle = (fn, value) => { slot.replaceChildren(); fn(value); };
      copy.addEventListener('click', () => { box.select(); navigator.clipboard.writeText(command).catch(() => {}); });
      done.addEventListener('click', event => { if (event.isTrusted) settle(resolve); });
      cancel.addEventListener('click', event => { if (event.isTrusted) settle(reject, new Error('cancelled')); });
      slot.replaceChildren('Run this in PowerShell (not in cmd); it must print 200 or 201:', box, copy, ' ', done, ' ', cancel);
    });
  }
