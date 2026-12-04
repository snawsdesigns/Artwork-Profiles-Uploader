
  // No extension here, so the panel is drawn in the page itself, inside a closed shadow root.
  document.getElementById('artwork-profiles-uploader')?.remove();
  const host = Object.assign(document.createElement('div'), { id: 'artwork-profiles-uploader' });
  const root = host.attachShadow({ mode: 'closed' });
  root.adoptedStyleSheets = [panelSheet()];
  root.append(buildPanel('position:fixed;top:16px;right:16px;z-index:2147483647;width:400px;max-height:calc(100vh - 32px);overflow:auto;scrollbar-width:none;border-radius:8px;border:2px solid rgba(102,192,244,.7);box-shadow:0 0 16px rgba(102,192,244,.35),0 0 56px rgba(40,140,230,.25),0 12px 32px rgba(5,10,16,.6);', () => host.remove()));
  document.body.append(host);
})();
