# SpotiVinyl

A personal Spotify player that looks and behaves like a physical turntable. Pick a song, watch its artwork spin on the vinyl, drag the record to seek, and watch the tonearm move with playback.

**Current version: v0.3** — plain HTML, CSS and JavaScript. No Node.js runtime, npm install, backend, or build process required.

## Features

- Frosted, metallic turntable with an integrated playback display
- Spotify authentication using Authorization Code with PKCE
- Search for tracks and play them through the Spotify Web Playback SDK
- Rotating vinyl with circular album artwork and playback-synchronized progress
- Play/pause and animated rewind/restart buttons
- Drag or scroll directly on the vinyl to skip through a track
- Moving tonearm that swings onto the vinyl when playing and parks when paused

## Quick start

### 1. Requirements

- Python 3 installed on your computer
- A modern browser (Chrome, Edge, Firefox, or another browser supporting the Spotify Web Playback SDK)
- A Spotify Premium account
- Internet access to Spotify

### 2. Download SpotiVinyl

Clone the repository using Git:

```bash
git clone https://github.com/augustinesubin/SpotiVinyl.git
cd SpotiVinyl
```

Alternatively, on GitHub choose **Code → Download ZIP**, extract the archive, and open a terminal inside the extracted folder.

### 3. Create your own Spotify application

SpotiVinyl intentionally uses a bring-your-own-Client-ID setup. Each person connects through their own Spotify Developer app rather than sharing the project author's API quota.

1. Open the [Spotify Developer Dashboard](https://developer.spotify.com/dashboard) and sign in with your Spotify account.
2. Select **Create app**.
3. Enter a name (e.g. `SpotiVinyl`) and description (e.g. `Personal vinyl-style music player`).
4. If the dashboard asks which APIs to use, select **Web API** and **Web Playback SDK**.
5. In the app's settings, under Redirect URIs, add this **exact** address, including the final slash:

   ```text
   http://127.0.0.1:8000/
   ```

   Do not use `localhost`; Spotify requires an IP-literal loopback address for HTTP redirect URIs. Save your settings.
6. Copy the application's **Client ID** from its settings.

> A Client ID is the application's public identifier. **Do not enter or share your Client Secret.** SpotiVinyl doesn't need it.

The app uses Spotify's Personal access tier. The Spotify app owner needs Premium; the owner's account and users explicitly allowed in the dashboard's User Management section can use that app. Browser playback also requires a Premium listener account. Refer to [Spotify's access-tier documentation](https://developer.spotify.com/personal/documentation/web-api/concepts/access-tiers) for current limits.

### 4. Start the local server

**Windows:** double-click `start-windows.bat`. Alternatively, open PowerShell inside the project directory and run:

```powershell
py -m http.server 8000 --bind 127.0.0.1
```

**Linux / macOS:** open a terminal inside the project directory and run:

```bash
bash start-linux.sh
```

Or run the server directly:

```bash
python3 -m http.server 8000 --bind 127.0.0.1
```

The Python command serves the files on port 8000. The `--bind 127.0.0.1` option restricts access to your own computer. Keep the terminal open while listening; press Ctrl+C when you're done.

Visit [http://127.0.0.1:8000/](http://127.0.0.1:8000/) in your browser. Don't open `index.html` directly using a file URL.

### 5. Connect and play music

1. Click the black display on the turntable.
2. Paste your Spotify **Client ID** and confirm the Redirect URI matches the one you registered.
3. Click **Connect Spotify**.
4. Sign in and authorize playback permissions on Spotify's official authorization page. You'll return to the turntable.
5. Search for an artist, track or album and select a song.

## Controls

| Control | Function |
| --- | --- |
| Black screen | Connect Spotify or choose a track |
| PLAY / PAUSE | Toggle playback |
| RESTART | Spin the vinyl backwards and seek to 0:00 |
| Drag vinyl clockwise | Seek forward |
| Drag vinyl counterclockwise | Seek backward |
| Mouse wheel on vinyl | Seek in 5-second increments |
| Arrow keys while vinyl is focused | Seek in 5-second increments |
| Home / End while vinyl is focused | Jump to beginning / near the end |

During normal playback, the record spins at 33⅓ RPM and the tonearm follows the progress through the grooves. Pausing or scrubbing lifts the arm back to its parked position. Restart animates the record, then seeks using Spotify's playback API; it does not reverse the audio itself.

## Troubleshooting

- **INVALID_CLIENT / invalid redirect URI:** confirm your Client ID and the exact registered URL `http://127.0.0.1:8000/`. Use the same port when launching the server.
- **Spotify returns 403:** check your Premium subscription, app's access tier, User Management allowlist, and whether the app was authorized for the requested playback scopes.
- **No sound / device unavailable:** open Spotify on a device, wait for the SpotiVinyl browser playback device to become ready, try again, and allow any browser playback permission. The app can use an existing Spotify Connect device if its in-browser device is unavailable.
- **Login works but searches fail:** check the Spotify app's current Web API permissions and rate/quota limits. Direct API access depends on Spotify's current platform availability.
- **Port already in use:** stop the previous Python server with Ctrl+C, then start it again. If you change the port, register the new exact redirect URI in your Spotify app.
- **Want to switch accounts?** Open the search screen and click Disconnect, then reconnect and choose your account at Spotify.

## How it works

SpotiVinyl is a client-side app. The Client ID is saved in your browser's local storage; OAuth state, the PKCE verifier, access token, and refresh token are held in session storage. User authentication and playback requests go directly to Spotify. No Client Secret, accounts database, or backend server is required. You can disconnect from the app to clear its session.

The UI is built from a photographic chassis, layered CSS record and album label, and individually animated tonearm. Playback metadata and positioning come from Spotify, not from a locally downloaded audio copy.

## Project files

- `index.html` — turntable markup and control console
- `style.css` — physical styling, artwork, and controls
- `app.js` — Spotify authorization, search, playback, scrubbing, and animation
- `chassis.png` — chassis artwork
- `arm-source.webp` — reference-derived moving tonearm source
- `start-windows.bat` / `start-linux.sh` — local startup scripts

## Notes

SpotiVinyl is an unofficial, non-commercial personal project, not affiliated with Spotify or any turntable manufacturer. Spotify and its content remain the property of their respective rights holders. The interface includes reference-derived turntable artwork; third-party reference imagery is not granted an open-source license by this repository. Verify the applicable image rights before reusing or redistributing it.

The interface and controls were tested with simulated playback. Actual authorization, playback and API availability depend on your Spotify account, browser and developer app.

Read more: [Spotify Developer Dashboard](https://developer.spotify.com/dashboard) · [OAuth PKCE](https://developer.spotify.com/personal/documentation/web-api/concepts/authorization-code-pkce-flow) · [Redirect URIs](https://developer.spotify.com/personal/documentation/web-api/concepts/redirect_uri) · [Web Playback SDK](https://developer.spotify.com/personal/documentation/web-playback-sdk)
