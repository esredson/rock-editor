# Rock Editor

A clean text editor for Android that formats markdown as you write.

- **Formatted lines.** Markdown signs are hidden. Put the cursor on a formatted line and tap the pencil beside it to see and edit its markdown. Leaving the line formats it again. What you type is formatted at once.
- **Icons beside the line** for everything that acts on it: edit its markdown, open a link, choose where a link goes.
- **Headings** collapse with the `-` at their right, and expand with the `+`. Rock remembers the collapsed headings of each file. Only `#` makes headings: a line of `---` under some text is a separator line.
- **Drag and drop.** Hold the sign of a list item (its bullet, number or checkbox) until it lifts, and drag it, with everything under it. Move to the right or left to change its level. Hold the `-` or `+` of a heading to drag its whole section. Numbered lists count themselves again.
- **Links** to the web, `[site](https://example.com)`, to files, `[plan](../Work/plan.md)`, and to a heading in the same file, `[budget](#budget)`. Type `[text](` and tap the link icon to choose a file or a heading.
- **Files save themselves** about 2 seconds after you stop typing. The save icon is lit while there are changes still to save. If saving isn't possible, or the file changed somewhere else, the save icon gets a red mark and nothing is overwritten.
- **Tabs** at the top.
- **The bar at the bottom:** line number and number of lines, undo, redo, search, special characters, save, and save as. Search ignores case and accents.
- **Google Drive**, inside the app: open a file, save a new one, link to one. You edit a copy on the phone, so the internet is never needed to write.
- **Menu** at the top left, with recent files, local files, Google Drive and *New file*.
- Code blocks with colors, checkboxes, emoji without colors, light and dark themes. Unsaved text is still there if Android closes the app.

The app goes online only for Google Drive, and only if you connect it. On the phone it reads and writes only the files you pick.

## Install

Android 8 or later. Every push builds an APK (Actions, latest run, *rock-editor*). When `versionName` in `app/build.gradle` changes on `main` (raise `versionCode` too, or Android refuses the update), GitHub publishes the new version on the Releases page by itself, after all checks pass.

## Connect Google Drive

Google has to know the app before it lets it in. This is done once, in a browser, with the Google account whose Drive you want to use.

1. Open [Personal mode onboarding](https://console.cloud.google.com/auth/overview/personal) in Google Cloud. Create a project, choose the application type **Android**, and enter:
   - Package name: `com.esredson.rockeditor`
   - SHA-1 fingerprint: `15:77:9B:E0:F6:B9:D3:F3:CB:4F:3C:69:8D:BE:DA:71:EB:58:29:1A`
2. Accept the terms and press Continue. Rock doesn't need the client ID that Google shows.
3. Open the [Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com), check that the same project is selected at the top, and press **Enable**.
4. In Rock, open the menu, *Open a Google Drive file*, *Connect*, and choose the same account. It can take a few minutes until Google knows the new app.

Personal mode works only for the account that made the project, and can't be changed later. To let other people in, make a normal project under [Google Auth Platform](https://console.cloud.google.com/auth/overview) instead: audience *External*, the scope `https://www.googleapis.com/auth/drive`, an Android client with the same two values, and the people added as test users. Google then asks them to connect again every 7 days while the project is in testing.

If you sign the app with your own key, use that key's SHA-1. Rock shows its own values when Google doesn't recognize it.

### How syncing works

The save icon in the bottom bar shows the state of a Google Drive file: in step (a check), waiting, syncing (turning), or failed (a red exclamation mark). Tap it to sync at any moment.

- Rock syncs about 3 seconds after you stop typing, when you open or return to the app, and when the internet comes back. It doesn't sync while it is closed.
- The copies are in the app's private folder, not in Android's cache, because Android may empty the cache and take unsynced text with it. Copies no longer in use are removed.
- If a file changed on both sides, Rock overwrites nothing and asks which version to keep.
- Only text files open. Google Docs and Sheets can be linked to, and open in their own app.

## Build

```sh
cd web && npm ci && npm run build && cd ..   # only after changing the editor
./gradlew assembleRelease                    # app/build/outputs/apk/release/
```

Or open the folder in Android Studio and press Run: the built editor is already in the repository.

## Where things are

| Path | What it is |
| --- | --- |
| `web/src` | The editor, built on [CodeMirror](https://codemirror.net) |
| `web/src/livemd.js` | Hiding markdown, and the line in markdown mode |
| `web/src/folding.js` | Headings: collapsing them and linking to them |
| `web/src/moving.js`, `web/src/dragging.js` | Drag and drop: what moves where, and the finger |
| `web/src/linetools.js` | The icons beside the line |
| `web/src/links.js` | Link paths |
| `web/src/drive.js` | Google Drive requests, copies and syncing |
| `web/src/browser.js` | The Google Drive screen |
| `web/src/characters.js` | The special characters |
| `web/fonts` | Fonts for emoji and special characters, made from [Noto](https://fonts.google.com/noto), and the scripts that make them |
| `web/test` | Tests, run in Chrome as on a phone: `npm test` |
| `app/src/main/java` | The Android side: files, Google sign-in, back button, remembered tabs |
| `app/src/main/assets/www` | The built editor. Don't edit it by hand |
| `ci` | Starts the app on an emulator and checks it |

`app/debug.keystore` is a debug key with a public password, so that updates install over each other. To sign with a private key, see [Private key](#private-key).

## Private key

Anyone can sign an app with the public key in this repository, and Android would accept it as an update of Rock. To prevent that:

1. Run `keytool -genkeypair -keystore rock.keystore -alias rock -keyalg RSA -validity 10950` and keep the file and its password safe.
2. In the repository, under Settings, Secrets and variables, Actions, add `KEYSTORE_BASE64` (the output of `base64 -w0 rock.keystore`) and `KEYSTORE_PASSWORD`.
3. Uninstall Rock once, because Android doesn't update an app to a different key. Save your files first.
