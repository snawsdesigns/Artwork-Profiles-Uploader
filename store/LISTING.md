# Chrome Web Store listing: texts to paste

Each section below matches one field of the Chrome Web Store developer dashboard.

## Store listing tab

**Name** (taken from the manifest): Artwork Profiles Uploader

**Summary** (taken from the manifest, 132 characters at most):
Publishes images for Steam profile showcases: Workshop, Screenshot, Guide, Video and long Artwork

**Description:**

```
Publish long GIF, PNG and JPG art to your Steam profile showcases in a few clicks, straight from your browser.

★ What it does
• Upload up to 5 images at once (GIF, PNG or JPG, up to 5 MB each)
• Choose the showcase: Workshop, Screenshot, Guide or Video (screenshots are set to the long size automatically; Steam shows its own Play button over Video items)
• Choose who sees it: Public, Friends only or Hidden
• Optional title and description. Leave the title empty for an invisible one
• Files are uploaded in name order (1.gif, 2.gif, 3.gif), so split artwork lines up
• GIFs and PNGs are sent as long images automatically; the file on your disk is not changed
• A clickable link to every published item appears in the log
• Cancel a running batch at any time; clear messages explain any Steam error
• If a batch stops, fix or remove the file and continue where it stopped

★ Long Artwork showcase
The "Artwork Showcase Upload" button opens Steam's own artwork upload page. The extension turns on long artwork mode there by itself: choose the file, give it a name (or press "Use invisible title") and press Save as usual.

★ How to use
1. Log in to Steam in Chrome.
2. Click the extension icon. Steam Chat opens with the uploader panel.
3. Drop your images, pick the showcase and visibility.
4. Press Upload. Nothing is uploaded until you do.

★ About Chrome's permission prompt
On your first upload, Chrome asks to allow access to Google Cloud, Amazon and Microsoft Azure storage. That is where Steam keeps uploaded files: Steam gives the extension one storage address per file, and the image goes straight there. Chrome can only name these services as whole domains, so the prompt sounds broader than it is. The extension sends only the image you chose, only to Steam's own storage addresses, and reads nothing else.

★ Privacy and open source
• No servers of its own, no analytics, no tracking, nothing stored
• Your files, title and description go only to Steam, through your own logged-in session
• It does not read your cookies or passwords, and it does not keep or send your messages
• The code is open source: https://github.com/snawsdesigns/Artwork-Profiles-Uploader

Support: https://discord.gg/ArtworkProfiles
Steam and Discord profile design: https://www.snawsdesigns.com

Use it on your own account and within Steam's rules. Not affiliated with Valve. Steam is a trademark of Valve Corporation.
```

**Category:** Tools

**Language:** English

**Store icon:** `store/icon-128.png`

**Screenshots:** `store/screenshot-1280x800.png`, then `store/screenshot-2-1280x800.png`

**Small promo tile:** `store/small-promo-440x280.png`

**Marquee promo tile** (optional): `store/marquee-1400x560.png`

**Homepage URL** (optional): https://www.snawsdesigns.com

**Support URL** (optional): https://discord.gg/ArtworkProfiles

## Privacy tab

**Single purpose description:**

```
Uploads images that the user chooses to the user's own Steam profile showcases (Workshop, Screenshot, Guide, Video and Artwork).
```

**Host permission justification:**

```
Content scripts run only on Steam Chat (steamcommunity.com/chat/) and on Steam's artwork upload page (steamcommunity.com/sharedfiles/edititem/767/3). On Steam Chat they show the uploader panel and send the upload requests through the Steam connection the page already has. On the artwork page they set the hidden image size fields of Steam's own form and change the last byte of the GIF or PNG the user chooses there; Steam's own form then sends it when the user presses Save.

The optional host permissions for *.storage.googleapis.com, *.amazonaws.com and *.blob.core.windows.net are requested only when the user first presses Upload, not at install. They are needed to send the chosen image to the Steam Cloud storage address that Steam returns for each file. Steam picks one of these storage providers per upload, so all three are needed. The extension checks that the address has the form of a Steam Cloud storage name (steamcloud-...) and refuses any other address.
```

**Are you using remote code?** No, I am not using remote code.

**Data usage: what user data do you collect?** Tick only **Website content**: the images, title and description the user chooses to publish go to Steam. Leave the other boxes empty: the extension has no server of its own and keeps nothing; the Steam ID and session number it puts in its requests go only to Steam, the service that issued them, over Steam's own connection, and it never reads passwords, cookies or personal details. If a reviewer asks for more, add Personally identifiable information and Authentication information and submit again.

**Certify the three statements** (all are true for this extension):
- I do not sell or transfer user data to third parties, outside of the approved use cases.
- I do not use or transfer user data for purposes that are unrelated to my item's single purpose.
- I do not use or transfer user data to determine creditworthiness or for lending purposes.

**Privacy policy URL:** https://github.com/snawsdesigns/Artwork-Profiles-Uploader/blob/main/store/PRIVACY.md
