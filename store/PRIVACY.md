# Privacy policy: Artwork Profiles Uploader

Last updated: 16 December 2026 (version 8.20)

Artwork Profiles Uploader is a browser extension that publishes images you choose to your own Steam profile showcases. This page explains what it does with data.

## What the extension does not do

- It has no servers of its own. Nothing is sent to the developers.
- It contains no analytics, tracking, advertising or crash reporting.
- It does not read your cookies, passwords or browsing history, and it does not keep or send your chat messages or friends list (see below for the one thing it looks at in Steam Chat).
- It does not store anything: no settings, no history, no copies of your files. When you close the panel, everything it held is gone.
- It does not sell, share or transfer any data to anyone.

## What it handles, and where it goes

Only when you choose files and press **Upload**:

| Data | Where it goes | Why |
|---|---|---|
| The image files you choose | Steam Cloud storage, at the upload address Steam gives for each file (storage run for Steam by Google Cloud, Amazon Web Services or Microsoft Azure) | To store the image on Steam |
| The title and description you type, the visibility and showcase type you pick | Steam, through the Steam Chat connection already open in your browser | To publish the item on your profile |
| Your Steam ID (your account number) and the current session number, which the Steam Chat page already holds | Steam, in the same requests | Steam requires them to accept a request from your logged-in session |
| The size and SHA-1 checksum of each file | Steam | Steam Cloud asks for them before it accepts a file |
| The number of a screenshot it has just published | Steam | To ask Steam to record the screenshot's size as 1000 by 1, so it shows at full length in the Screenshot showcase |

The upload to Steam Cloud storage is sent without cookies and without a referrer.

## What it looks at in Steam Chat

To send its requests, the extension uses the connection to Steam that the Steam Chat page in your browser already has open: it reads the page's own record of that connection (whether you are logged in, your Steam ID, the session number). While it waits for Steam's answer to one of its own requests, it looks at the header of each message arriving on that connection only to recognise its answer. When several messages arrive bundled together (sometimes compressed), it unpacks the bundle only to read the headers inside. Everything else, including any chat or friends-list updates that arrive in the meantime, is ignored at once: it is not read further, kept or sent anywhere.

On Steam's artwork upload page, the extension changes two hidden size fields of Steam's own form and the last byte of a GIF or PNG you choose there. If you press its "Use invisible title" button, it puts one blank character in the title box. The file is then sent by Steam's own form when you press Save; the extension sends nothing itself.

What Steam does with your uploads is governed by Valve's own privacy policy and Steam Subscriber Agreement.

## Toolbar button

When you press the toolbar button, the extension asks your open tabs whether one is already the uploader (only that tab can answer), so it can bring it forward instead of opening another; the addresses and contents of your other tabs are not read.

## Links

The panel contains links to Steam's artwork page, to https://www.snawsdesigns.com and to a Discord server. They open only when you click them.

## Not affiliated with Valve

Artwork Profiles Uploader is an unofficial tool. It is not made, endorsed or supported by Valve Corporation. Steam is a trademark of Valve Corporation.

## Contact

Questions about this policy: https://discord.gg/ArtworkProfiles or https://github.com/snawsdesigns
