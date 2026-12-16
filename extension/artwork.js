// artwork.js: runs on Steam's own "upload artwork" page only. It does what the well-known console snippet
// from the Steam guides does: the hidden width and height fields are sent as 1000 and 1, which makes Steam
// show the artwork in the showcase at full height. A chosen GIF or PNG is also swapped for a copy whose last
// byte is 21 (instead of 3B or 82) (the file on disk is not changed). A button can make the title invisible, as in the
// panel. The file goes through Steam's own form and Save button; this script sends nothing itself.
(() => {
  'use strict';
  if (window !== window.top) return;
  const width = document.querySelector('#image_width, [name=image_width]');
  const height = document.querySelector('#image_height, [name=image_height]');
  const TEXT = 'Long artwork mode is on (width 1000, height 1). Choose the file, give it a name, tick the box and press Save as usual.';
  const note = document.createElement('div');
  note.style.cssText = 'position:fixed;top:16px;right:16px;z-index:2147483647;width:300px;padding:12px 14px;background:#17212e;color:#dde5ee;border:1px solid #34485f;border-radius:8px;box-shadow:0 12px 32px rgba(5,10,16,.6);font:13px/1.45 "Segoe UI",system-ui,sans-serif';
  if (!width || !height) {
    note.textContent = 'Artwork Profiles Uploader: the size fields were not found on this page, so long artwork mode is off. Steam may have changed the page.';
    document.body.append(note);
    return;
  }
  // The fields are kept by reference and lose their ids, so Steam's own script can no longer write the real size into them.
  const apply = () => { width.removeAttribute('id'); height.removeAttribute('id'); width.value = '1000'; height.value = '1'; };
  // Run before every click and key press, so the values are in place when Save is pressed.
  for (const type of ['click', 'keydown', 'change']) document.addEventListener(type, apply, true);
  apply();
  // "Long image": when a GIF or PNG is chosen, put a copy ending in byte 21 into the same field.
  // Only the file field that belongs with the size fields is touched: the one in their form, or else the nearest one around them.
  let scope = width.form;
  for (let node = width.parentElement; !scope && node; node = node.parentElement) if (node.querySelector('input[type=file]')) scope = node;
  const swapped = new WeakSet();
  // Reading a large file takes a moment. Until the copy is in place, a click (Save) or a form submit (Enter) is held
  // back and done again afterwards, so the unchanged file is never sent by pressing Save too early.
  let pending = null;
  const holdUntilSwapped = event => {
    if (!pending) return;
    event.preventDefault(); event.stopImmediatePropagation();
    const target = event.target, form = event.type === 'submit' ? event.target : null, submitter = event.submitter;
    pending.then(() => { if (form) form.requestSubmit(submitter && submitter.form === form ? submitter : undefined); else if (target.isConnected) target.click(); });
  };
  // Not held: a file field (choosing again) and this extension's own note (a replayed click would not count as a real
  // one, so the invisible-title button would ignore it).
  document.addEventListener('click', event => {
    if (event.target instanceof HTMLInputElement && event.target.type === 'file') return;
    if (event.target instanceof Node && note.contains(event.target)) return;
    holdUntilSwapped(event);
  }, true);
  document.addEventListener('submit', holdUntilSwapped, true);
  document.addEventListener('change', event => {
    const field = event.target;
    if (!(field instanceof HTMLInputElement) || field.type !== 'file' || field.files.length !== 1) return;
    if (!scope || !scope.contains(field)) return; // only the artwork form's own file field
    const file = field.files[0];
    if (swapped.has(file) || !/\.(gif|png)$/i.test(file.name) || file.size === 0 || file.size > 20 * 1024 * 1024) return;
    const swap = (async () => {
      const data = new Uint8Array(await file.arrayBuffer());
      // A GIF normally ends with byte 3B, a PNG with 82.
      const usualEnd = /\.png$/i.test(file.name) ? 0x82 : 0x3b;
      if (data[data.length - 1] !== usualEnd || field.files[0] !== file) return;
      data[data.length - 1] = 0x21;
      const copy = new File([data], file.name, { type: file.type, lastModified: file.lastModified });
      const box = new DataTransfer(); box.items.add(copy);
      swapped.add(copy); field.files = box.files;
      // Setting the files fires no event of its own: Steam's script is told, so it works with the copy and not the original.
      field.dispatchEvent(new Event('input', { bubbles: true })); field.dispatchEvent(new Event('change', { bubbles: true }));
      apply();
      message.textContent = TEXT + ' The last byte of ' + file.name.replace(/[^\x20-\x7e]/g, '?').slice(0, 60) + ' was changed to 21.';
    })().catch(() => {});
    const held = swap.finally(() => { if (pending === held) pending = null; }); // a newer choice keeps its own hold
    pending = held;
  }, true);
  const message = document.createElement('div');
  message.textContent = TEXT;
  note.append(message);
  // Invisible title, as in the panel: one blank character (U+3164) in Steam's own title box. Only on a button press,
  // so a title someone typed is never replaced unasked. Shown only when the page has the title box.
  const titleField = (width.form || document).querySelector('input#title, input[name=title]');
  if (titleField) {
    const button = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Use invisible title' });
    button.style.cssText = 'margin-top:10px;padding:6px 10px;background:none;color:#dde5ee;border:1px solid #34485f;border-radius:4px;font:inherit;cursor:pointer';
    const status = document.createElement('div');
    status.style.cssText = 'margin-top:6px;color:#93a6ba;font-size:12px';
    button.addEventListener('click', event => {
      if (!event.isTrusted) return;
      titleField.value = 'ㅤ';
      // Steam's script is told, as if it had been typed (a character counter or a check on the title, say).
      titleField.dispatchEvent(new Event('input', { bubbles: true })); titleField.dispatchEvent(new Event('change', { bubbles: true }));
      status.textContent = 'The title is now an invisible character. Type over it for a visible title.';
    });
    note.append(button, status);
  }
  document.body.append(note);
})();
