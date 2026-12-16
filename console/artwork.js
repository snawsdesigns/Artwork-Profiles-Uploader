// artwork.js: the variant WITHOUT an extension, for long artwork.
// Open https://steamcommunity.com/sharedfiles/edititem/767/3/ , choose the file and give it a name,
// then paste this into the DevTools console (F12), tick the box and press Save.
// Like the extension, it sets the size fields to 1000 by 1 and, for a GIF or PNG, puts in a copy whose last byte is 21.
(async () => {
  const width = document.querySelector('#image_width, [name=image_width]'), height = document.querySelector('#image_height, [name=image_height]');
  if (!width || !height) return 'The size fields were not found on this page.';
  const apply = () => { width.removeAttribute('id'); height.removeAttribute('id'); width.value = '1000'; height.value = '1'; };
  for (const type of ['click', 'keydown', 'change']) document.addEventListener(type, apply, true);
  apply();
  let scope = width.form;
  for (let node = width.parentElement; !scope && node; node = node.parentElement) if (node.querySelector('input[type=file]')) scope = node;
  const field = scope && scope.querySelector('input[type=file]'), file = field && field.files[0];
  if (!file) return 'Long artwork mode is on. Choose the file, then paste this again to change its last byte (GIF or PNG), or just press Save.';
  if (!/\.(gif|png)$/i.test(file.name)) return 'Long artwork mode is on. Now press Save.';
  const data = new Uint8Array(await file.arrayBuffer());
  if (data[data.length - 1] !== (/\.png$/i.test(file.name) ? 0x82 : 0x3b)) return 'Long artwork mode is on (the file does not end as expected, so it was left as it is). Now press Save.';
  data[data.length - 1] = 0x21;
  const box = new DataTransfer(); box.items.add(new File([data], file.name, { type: file.type, lastModified: file.lastModified }));
  field.files = box.files;
  field.dispatchEvent(new Event('input', { bubbles: true })); field.dispatchEvent(new Event('change', { bubbles: true }));
  apply();
  return 'Long artwork mode is on and the last byte of the file was changed to 21. Now press Save.';
})();
