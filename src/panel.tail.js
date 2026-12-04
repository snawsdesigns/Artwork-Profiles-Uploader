
  document.body.style.cssText = 'margin:0;background:#09080b';
  // Fonts shipped inside the extension (SIL Open Font License, see fonts/). The console version falls back to system fonts.
  for (const [family, file, weight] of [['APU Title', 'BricolageGrotesque-Bold', '700'], ['APU Body', 'InstrumentSans-Regular', '400'], ['APU Body', 'InstrumentSans-Bold', '700'], ['APU Mono', 'GeistMono-Regular', '400']]) {
    const face = new FontFace(family, 'url(fonts/' + file + '.ttf)', { weight });
    document.fonts.add(face); face.load().catch(() => {});
  }
  document.adoptedStyleSheets = [panelSheet()];
  // The frame has a fixed size (a size that followed the content would tell the Steam page how many files are chosen),
  // so the log stretches to fill whatever room is left.
  const panel = buildPanel('min-height:100vh;', () => window.parent.postMessage({ to: 'artwork-profiles-uploader/frame', op: 'close' }, STEAM));
  panel.classList.add('fill');
  document.body.append(panel);
  // A file dropped beside the drop box must not make the browser open it in place of the panel.
  for (const type of ['dragover', 'drop']) document.addEventListener(type, event => event.preventDefault());
})();
