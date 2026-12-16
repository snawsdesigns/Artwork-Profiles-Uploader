// frame.js: runs on https://steamcommunity.com/chat/?swu in the extension's isolated world.
// It shows the uploader panel (an extension page) in a frame, and carries messages between that frame and
// page.js. It handles no files. Only the extension's own frame is listened to, checked by window and origin.
(() => {
  'use strict';
  if (window !== top || !new URLSearchParams(location.search).has('swu')) return; // the normal chat is left alone
  // The panel is loaded from a per-session address (use_dynamic_url, so other pages cannot probe whether the extension
  // is installed), but it runs under the extension's own origin, so that is what its messages are checked against.
  const PANEL_URL = chrome.runtime.getURL('panel.html'), PANEL_ORIGIN = 'chrome-extension://' + chrome.runtime.id;

  // A frame already here comes from another installed copy of this extension. It is replaced, and the panel is told,
  // so it can ask you to keep one copy: with two, each file would be published twice.
  const another = document.getElementById('artwork-profiles-uploader');
  another?.remove();
  const frame = Object.assign(document.createElement('iframe'), { id: 'artwork-profiles-uploader', title: 'Artwork Profiles Uploader', src: PANEL_URL + (another ? '#another-copy' : '') });
  frame.style.cssText = 'position:fixed;top:16px;right:16px;z-index:2147483647;width:420px;height:min(760px,calc(100vh - 32px));border:2px solid rgba(102,192,244,.7);border-radius:8px;background:#17212e;box-shadow:0 0 16px rgba(102,192,244,.35),0 0 56px rgba(40,140,230,.25),0 12px 32px rgba(5,10,16,.6);color-scheme:normal';
  document.body.append(frame);
  // If another copy replaces this frame with its own, this copy's page.js stops answering, so that copy's panel is served once.
  new MutationObserver((records, observer) => {
    if (frame.isConnected) return;
    observer.disconnect();
    window.postMessage({ to: 'artwork-profiles-uploader/page', op: 'stop' }, location.origin);
  }).observe(document.body, { childList: true });

  // The toolbar button asks whether this tab still shows the panel (bg.js), to bring it forward instead of opening another tab.
  chrome.runtime.onMessage.addListener((message, sender, reply) => {
    if (sender.id === chrome.runtime.id && !sender.tab && message === 'artwork-profiles-uploader/is-open') reply(frame.isConnected);
  });

  addEventListener('message', event => {
    const message = event.data;
    if (!event.isTrusted || !message || typeof message !== 'object') return; // real messages only, not events made up by the page
    if (event.source === frame.contentWindow && event.origin === PANEL_ORIGIN) {
      // from the panel: a request for Steam goes on to page.js; "close" removes the frame
      if (message.to === 'artwork-profiles-uploader/steam') window.postMessage({ to: message.to, id: message.id, op: message.op, args: message.args }, location.origin);
      else if (message.to === 'artwork-profiles-uploader/frame' && message.op === 'close') frame.remove();
    } else if (event.source === window && message.from === 'artwork-profiles-uploader/steam' && frame.contentWindow) {
      // from page.js: the answer goes back to the panel, and only to the extension's own origin
      frame.contentWindow.postMessage({ from: message.from, id: message.id, ok: message.ok, result: message.result, error: message.error, notSent: message.notSent === true }, PANEL_ORIGIN);
    }
  });
})();
