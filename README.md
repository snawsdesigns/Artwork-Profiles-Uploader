# Artwork Profiles Uploader

A small Chrome extension (and a no-extension console variant) that publishes GIF, PNG and JPG art to Steam profile showcases: Workshop, Screenshot, Guide, Video and long Artwork.

> **Unofficial.** Not affiliated with or endorsed by Valve. It speaks Steam's internal client protocol from a browser page. Valve can block this route or act against accounts that use it. Use at your own risk.

## How it works

Steam Chat in the browser already holds a logged-in connection to Steam. For each file the extension:

1. asks Steam Cloud for an upload address (`Cloud.BeginHTTPUpload`, described in Valve's own Web API documentation);
2. sends the file to that address with an HTTP PUT;
3. confirms the upload (`Cloud.CommitHTTPUpload`);
4. asks Steam to publish it: as a Workshop item under app 480 (**Workshop showcase**), as a screenshot under app 767 (**Screenshot showcase**), as a guide under app 480 (**Guide showcase**), or as a video under app 480 (**Video showcase**; Steam draws its own Play button over these).

Two things are done to every upload: the last byte of a GIF (`3B`) or PNG (`82`) is changed to `21` (the "long image" trick; the file on disk is not touched), and the title is made of invisible characters.

| File | Role |
|---|---|
| `extension/bg.js` | The toolbar button: opens Steam Chat with the uploader, or brings an uploader tab that is already open forward (reloading it if its panel was closed). |
| `extension/frame.js` | Puts the panel into the Steam page as a frame and passes messages between the panel and `page.js`. |
| `extension/panel.html`, `panel.js` | The panel. It is a page of the extension itself, so scripts in the Steam page cannot read or click it. It reads the files, checks the upload address and headers, and does the PUT. |
| `extension/page.js` | Runs in the Steam page. Encodes and sends the four Steam requests; never sees file contents. Refuses requests the uploader itself would never make. |
| `extension/artwork.js` | Runs only on Steam's own artwork upload page. Sets the hidden size fields to 1000 × 1 (the long artwork trick from the Steam guides), and has a button for an invisible title. The file is sent by Steam's own form; this script sends nothing. |
| `console/artwork.js` | The same trick as a snippet to paste into DevTools, without the extension: the 1000 by 1 size and the last byte of a GIF or PNG. |
| `console/console.js` | Variant without an extension: paste into DevTools; step 2 is done by hand with `curl.exe` in **PowerShell**. |
| `store/` | Everything for the Chrome Web Store: pictures (128×128 store icon, 1280×800 screenshot, 440×280 small promo tile, 1400×560 marquee, 662×662 icon source), the listing texts (`LISTING.md`), the privacy policy (`PRIVACY.md`) and publishing steps (`HOW-TO-PUBLISH.md`). Not part of the extension. |
| `src/`, `build.cjs` | The source. `page.js`, `panel.js` and `console.js` are built from the shared parts in `src/` by `node build.cjs` (no dependencies), so the Steam protocol code and the panel exist once. Edit `src/`, never the built files. |

## Artwork showcase

Artwork does not go through the route above. The link at the bottom of the panel opens Steam's own artwork upload page (`sharedfiles/edititem/767/3/`). There the extension switches on long artwork mode by itself and swaps a chosen GIF or PNG for a copy ending in byte `21`; you choose the file, name it, tick the box and press Save as usual. One file at a time.

## Install (Chrome)

1. Download this repository and keep the `extension` folder somewhere permanent.
2. Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, choose the `extension` folder.
3. Log in to Steam in the same browser, click the extension button, wait for the friends list.
4. Pick files (`1.gif`, `2.gif`, … to keep the order), choose visibility, click **Upload**.

At most 5 files per batch; click the box or drop the files onto it. Leave **Title** empty for an invisible title (part N gets N invisible characters, which keeps the parts apart); a title of your own is given to every file in the batch. **Description** is optional. The links to published items in the log are clickable.

Try **Hidden** with one small file first. If you see `FAILED`, do not click Upload again blindly: read the message. A connection to Steam's storage that drops is retried on its own (up to 6 tries); nothing is published until the file has arrived.

**Keep one copy installed.** To update a folder you loaded unpacked, replace the files in that same folder and press the reload arrow in `chrome://extensions`; do not load a second folder. If you install the Chrome Web Store version, remove the unpacked one. When the panel finds a second copy, it says so and keeps **Upload** off, because with two copies each file would be published twice.

**Use a separate Chrome profile with no other extensions** (see Security).

## Security

What the extension does not do: read cookies, passwords or chat messages; contact anything other than Steam (through the page's own connection) and Steam Cloud storage; send anything without a real click on **Upload**.

Where files can go: only to hosts shaped like Steam's storage names —
`steamcloud-<region>.storage.googleapis.com`, `steamcloud-<region>.s3[.dualstack].<aws-region>.amazonaws.com`, `steamcloud<region>.blob.core.windows.net` — over HTTPS, without cookies, without following redirects, with an allow-list of request headers. Chrome enforces a second limit on its own: the panel's content security policy lets it connect only to those three storage domains.

Known limits (not fixed):

- **Anyone can register a storage name of that shape.** Steam itself will not return one, but a hostile script already running in the Steam page (another extension, or a hole in Steam's site) can forge Steam's answer and make the image you picked go to its own bucket. It cannot make the extension send any other data.
- Such a script can also change the visibility or destination of the item, fake the answers shown in the log, cover the panel with a look-alike, or send its own well-formed upload requests through `page.js`. It already controls your Steam session in that situation; the extension does not make that possible, but it does not prevent it either.
- **The console variant has no protection at all** against other scripts on the page: they could change the command it shows. Run the command in PowerShell only (not cmd), and check that it starts with `curl.exe` and contains a single `https://steamcloud…` address.
- Only Google storage has been seen working end to end on real Steam (Amsterdam). Steam has also returned Amazon (Dublin) and Azure (Frankfurt) addresses; uploads to those are unconfirmed. For Azure the extension passes on the `Authorization` header Steam supplies, and only to Azure hosts.
- The storage server sees the extension's ID in the `Origin` header of the upload.
- A stopped batch is remembered only while the uploader tab stays open. After a reload, choosing the same files starts again at part 1, so remove the parts that are already on Steam first.
- The Chrome host permissions are broader than the code's own checks (`*.storage.googleapis.com`, `*.amazonaws.com`, `*.blob.core.windows.net`), because Chrome match patterns cannot express the name shape. They are optional: Chrome asks for them on the first **Upload**, not at install. If you decline, nothing is sent; press Upload again to be asked again.

Found a problem? Please open an issue.

## Privacy

The extension has no servers of its own, collects nothing and stores nothing. Full policy: [store/PRIVACY.md](store/PRIVACY.md).

## Tests

`node tests/offline-test.cjs` runs the extension and the console variant in a real Chromium against a fake Steam page and a fake storage server on 127.0.0.1 (the fake Steam connection is a real WebSocket to that server). It needs Node, Playwright with Chromium, and `openssl`. It does not cover the real Steam servers.

## Where the protocol comes from

The message layouts, field numbers and message codes used here are public: they are taken from the protocol definitions collected in [SteamDatabase/Protobufs](https://github.com/SteamDatabase/Protobufs) (released into the public domain) and from Valve's documentation of `ICloudService`. The code in this repository was written against those definitions.

## Credits

- **snaws** — created the safe upload method
- **Mastermind** — help with the code, bug hunting
- **Sim** — help with the code
- **n1t** — found the idea for the new upload method

## Acknowledgements

That this route works at all for Workshop Showcase images became known to us through the **SteamShowcase Helper** browser extension and an earlier private uploader built after it. No code from either is included here.

## License

MIT — see `LICENSE`.
