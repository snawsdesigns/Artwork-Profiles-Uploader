
  document.body.style.cssText = 'margin:0;background:#17212e';
  // No scroll bar: when the panel is taller than the frame (a stretched description box), the wheel still scrolls it.
  document.documentElement.style.scrollbarWidth = 'none';
  document.adoptedStyleSheets = [panelSheet()];
  // frame.js marks the panel when it found another installed copy of the extension in the page.
  const twoCopies = location.hash === '#another-copy'
    ? 'Two copies of this extension are installed in this browser, so each file would be published twice. Keep one: remove the other in chrome://extensions, then reload this page.' : '';
  // The frame has a fixed size (a size that followed the content would tell the Steam page how many files are chosen),
  // so the log stretches to fill whatever room is left.
  // The storage hosts are optional permissions, asked for on the first Upload rather than at install.
  // Already allowed: Chrome answers true without showing anything. The list comes from the manifest, so it has one source
  // (build.cjs checks that the manifest's page policy and storage.js name the same hosts).
  const STORAGE_ORIGINS = chrome.runtime.getManifest().optional_host_permissions;
  const askAccess = () => chrome.permissions.request({ origins: STORAGE_ORIGINS }).catch(() => false);
  const panel = buildPanel('min-height:100vh;', () => window.parent.postMessage({ to: 'artwork-profiles-uploader/frame', op: 'close' }, STEAM), twoCopies, askAccess);
  panel.classList.add('fill');
  document.body.append(panel);
  // A file dropped beside the drop box must not make the browser open it in place of the panel.
  for (const type of ['dragover', 'drop']) document.addEventListener(type, event => event.preventDefault());
})();
