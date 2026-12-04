// artwork.js: the variant WITHOUT an extension, for long artwork.
// Open https://steamcommunity.com/sharedfiles/edititem/767/3/ , choose the file and give it a name,
// then paste this into the DevTools console (F12), tick the box and press Save.
(() => {
  const width = document.querySelector('#image_width, [name=image_width]'), height = document.querySelector('#image_height, [name=image_height]');
  if (!width || !height) return 'The size fields were not found on this page.';
  width.removeAttribute('id'); height.removeAttribute('id'); width.value = '1000'; height.value = '1';
  return 'Long artwork mode is on. Now press Save.';
})();
