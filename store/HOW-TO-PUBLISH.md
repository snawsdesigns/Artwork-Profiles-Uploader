# How to publish Artwork Profiles Uploader on the Chrome Web Store

All texts for the form fields are in `store/LISTING.md`; the pictures are in `store/`. The steps below go in order.

## What you need

- A Google account with 2-Step Verification turned on.
- 5 US dollars: a one-time fee for the developer account.
- The package `artwork-profiles-uploader-8.7-chrome-web-store.zip`. It holds only the extension folder, with no tests or sources, as the store requires.
- A public link to the privacy policy (step 2).

## Step 1. Developer account

1. Open https://chrome.google.com/webstore/devconsole and sign in with Google.
2. Accept the agreement and pay the 5 dollar fee.
3. Fill in the profile: the publisher name everyone will see (for example "snaws designs") and a contact email, which you have to verify.
4. The store asks whether you are a **trader** or a **non-trader**. If the extension is free and you sell nothing through it, choose **non-trader**. If you count the link to your design-order site as selling, choose trader: the store then shows your address and phone number to everyone. It is your call; when in doubt, non-trader.

## Step 2. A public privacy policy link

The store needs a link that anyone can open. The text is ready in `store/PRIVACY.md`. Options:

- **Your own site (easiest).** Make a page on snawsdesigns.com, for example `/privacy-artwork-uploader`, and paste the text of `PRIVACY.md` into it.
- **GitHub.** Make the repository public (Settings → General → Danger Zone → Change visibility). The link is then `https://github.com/snawsdesigns/Artwork-Profiles-Uploader/blob/main/store/PRIVACY.md`. While the repository is private, nobody else can open it.
- **Google Docs.** Paste the text into a document and share it as "Anyone with the link".

## Step 3. Upload the package

1. In the developer dashboard, click **New item**.
2. Choose `artwork-profiles-uploader-8.7-chrome-web-store.zip`.
3. The store reads the name, summary and icon from the package.

## Step 4. Store listing tab

Copy from `store/LISTING.md`, section "Store listing tab":

- **Description**: the long description.
- **Category**: Tools.
- **Language**: English.
- **Store icon**: `store/icon-128.png`.
- **Screenshots**: `store/screenshot-1280x800.png`.
- **Small promo tile**: `store/small-promo-440x280.png`.
- **Marquee promo tile**: `store/marquee-1400x560.png` (optional).
- **Homepage URL** and **Support URL**: your site and the Discord invite (optional).

## Step 5. Privacy tab

From `store/LISTING.md`, section "Privacy tab":

- **Single purpose**: paste the text.
- **Host permission justification**: paste the text (it explains why the extension needs the Google, Amazon and Azure storage hosts).
- **Remote code**: "No, I am not using remote code".
- **Data usage**: tick **Website content** only.
- Tick all three certifications at the bottom.
- **Privacy policy URL**: the link from step 2.

## Step 6. Distribution tab

- **Payments**: Free.
- **Visibility**: start with **Unlisted**. It cannot be found by search but works for anyone with the link, so you can share it on Discord, let a few people try it, and switch to **Public** later.
- **Regions**: all regions.

## Step 7. Submit for review

1. Click **Submit for review**.
2. Review usually takes from a few days to a couple of weeks. This extension asks for access to three cloud storage providers, so it may take longer than usual.
3. The result arrives by email. Once approved, the extension is published automatically (or with a button, if you turned automatic publishing off).

## If it is rejected

The email gives the reason. The usual ones:

- **Permissions not explained well enough**: expand the text from step 5 and submit again.
- **The privacy policy does not open**: check the link from step 2 in an incognito window.
- **The extension uses Steam in an unofficial way.** This is the main risk. Google may decide it breaks a third-party service's rules, or Valve may complain. It cannot be fixed without changing how uploads work.

## Publishing an update

1. Make the changes and raise the version number in `extension/manifest.json`. The store refuses a package with the same or a lower number.
2. Zip the contents of the `extension` folder. `manifest.json` must be at the top of the zip, not inside a subfolder.
3. In the dashboard: your item → **Package** → **Upload new package** → **Submit for review**.
