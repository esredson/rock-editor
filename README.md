# Rock Editor

A clean text editor for Android that formats markdown as you write.

- **Formatted lines.** Markdown signs are hidden. Put the cursor on a formatted line and tap the pencil beside it to see and edit its markdown. Leaving the line formats it again.
- **Links** to the web, `[site](https://example.com)`, and to files, `[plan](../Work/plan.md)`. After you type `[text](`, a bar offers your recent files and the file picker. Put the cursor on a link to open it.
- **Tabs** at the top. A `*` marks a file with unsaved changes, and the save icon lights up.
- **Menu** at the top left, with recent files, *Open a file* and *New file*.
- Code blocks with colors, checkboxes, light and dark themes. Unsaved text is still there if Android closes the app.

The app asks for no permissions and never goes online. It reads and writes only the files you pick.

## Install

Android 8 or later. Every push builds an APK (Actions, latest run, *rock-editor*). Publishing a release on GitHub adds the APK to it a few minutes later.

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
| `web/src/links.js` | Link paths |
| `web/test` | Tests, run in Chrome as on a phone: `npm test` |
| `app/src/main/java` | The Android side: files, back button, remembered tabs |
| `app/src/main/assets/www` | The built editor. Don't edit it by hand |
| `ci` | Starts the app on an emulator and checks it |

`app/debug.keystore` is a debug key with a public password, so that updates install over each other. To sign with a private key, see [Private key](#private-key).

## Private key

Anyone can sign an app with the public key in this repository, and Android would accept it as an update of Rock. To prevent that:

1. Run `keytool -genkeypair -keystore rock.keystore -alias rock -keyalg RSA -validity 10950` and keep the file and its password safe.
2. In the repository, under Settings, Secrets and variables, Actions, add `KEYSTORE_BASE64` (the output of `base64 -w0 rock.keystore`) and `KEYSTORE_PASSWORD`.
3. Uninstall Rock once, because Android doesn't update an app to a different key. Save your files first.
