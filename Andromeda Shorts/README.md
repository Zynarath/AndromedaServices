# Andromeda Shorts

Version 1.5.0 · part of [Andromeda Services](../README.md) (a separate app: it doesn't need or touch the others)

Makes cartoon history videos for **YouTube Shorts** and **TikTok** (vertical, phone-sized) from a topic. You type
"How World War 2 started"; it gives you:

- **The video**: 1080×1920, about a minute, ready to upload
- **The artwork**: flat-colour maps with historical borders where land visibly changes hands as
  the dates tick on (the new colour sweeps across behind a glowing front line), fat invasion arrows, dashed front lines, map labels, and big-headed cartoon people
  (Hitler, Stalin, Chamberlain, Churchill, soldiers, kings...) with speech bubbles, blinking
  and talking
- **Characters who talk to each other**: a narrator, **Jake** (History With Jake: you hear him,
  you never see him), and a library of reusable characters, each with their own look, voice,
  accent and personality, kept the same in every episode. Scenes can be conversations with
  pauses, reactions and camera shots
- **The voice-over**: natural text-to-speech voices, one per character, plus pops, whooshes and thuds
- **Research**: Claude searches the web first, and every quote is cited or clearly labelled as
  dramatized (see [`CHARACTERS.md`](CHARACTERS.md))
- **Captions**: big outlined words that light up yellow as each word is spoken
- **A thumbnail**: the 1080×1920 cover for Shorts and TikTok
- **Title, description, tags and hashtags**, in `upload.txt` to copy and paste

Every animation is tied to a word of the script: an arrow starts moving when the narrator says
"invades", a country turns grey when they say "Austria".

An example made with it, the start of World War 2: the video, thumbnail and upload text are in
[`examples/ww2-start/`](examples/ww2-start/), made from [`stories/ww2-start.json`](stories/ww2-start.json).
A History With Jake episode with characters talking to each other, the Munich Agreement of 1938:
[`examples/munich-1938/`](examples/munich-1938/), from [`stories/munich-1938.json`](stories/munich-1938.json).

## How it works

1. **Research and script** (`src/writer.js`): Claude searches the web for sources, then writes a *storyboard* from your topic: the narration
   split into scenes, and for each scene the map view, which countries get which colour,
   arrows, labels, characters and what they say, plus the title, description, tags and
   thumbnail text. You can read and edit it before the video is made. This is the only step
   that needs an Anthropic API key (about 5–10 cents a script).
2. **Voice** (`src/voice.js`, `src/cast.js`): each line is read by Microsoft Edge's online voices
   (free, no key) in its speaker's voice, which also say exactly when each word is spoken.
3. **Timeline** (`src/timeline.js`): scenes, camera moves, colour changes, arrows, bubbles and
   captions are placed on those word times.
4. **Pictures** (`src/map.js`, `src/characters.js`, `src/frame.js`): everything is drawn as vector
   art and rendered with resvg. Each map is drawn once, big, and the camera pans and zooms over
   it, so a minute of video takes about 3 minutes on a PC. Land that changes hands is swept over
   by its new colour with a glowing front line while the date ticks on; arrows cast shadows and
   flow; scenes wipe into each other; a soft vignette and grain finish the picture.
5. **Video** (`src/video.js`): ffmpeg turns the frames and the sound into an MP4.

The map uses Natural Earth's modern borders, with 1939 Germany (Pomerania, Silesia, East
Prussia), 1939 Poland and the 1939 partition line drawn on top (`src/data/history-shapes.js`).
Other eras use modern borders for now; add shapes to that file for more.

## The studio (web app)

`npm start` opens a production studio at <http://localhost:8093>, laid out for a phone or a PC:

- **Overview**: what's being made, what waits for review, the next schedule slots, recent
  activity and whether the renderer, Claude and the platforms are ready.
- **Characters**: the character library: search, create, edit (every save is a new version),
  duplicate, archive; each one's reference pictures, expressions and poses, a voice preview,
  personality, relationships and the videos they appear in. See [`CHARACTERS.md`](CHARACTERS.md).
- **Ideas & Topics**: add topics or let Claude suggest some (marked *not researched*); near
  duplicates of your topics and recent videos are flagged and need a reason to keep. Queue,
  defer, reject (with a reason) or remove them.
- **Production Queue**: every job with its stage (queued, researching, scripting, rendering, quality check,
  awaiting review, failed, cancelled), progress, attempts and errors; Cancel and Retry.
- **Review & Approval**: the exact video and thumbnail, the script and sources, the editable
  title, description, hashtags, tags and destinations, the automated checks, and Approve,
  Request changes, Reject, Defer or Regenerate.
- **Schedule** (agenda and calendar), **Published**, **Analytics** and **Channel Settings**
  (one channel, History With Jake: handle, host, research, voice, style notes, target length,
  daily times, destinations).
- **New video**: the original topic → video form, the ready-made scripts, the script editor and
  a dialogue editor (speaker, emotion, pauses, camera, sources, dramatized) that keeps it in step.

**Nothing is published without your approval.** An approval is for one exact version: the hashes
of the video, thumbnail, script and publishing details. Any change afterwards (an edit, a new
destination, a remake) sends it back to review, and the server refuses to publish anything that
isn't approved. Publishing to YouTube and TikTok through their official APIs, and analytics,
aren't built yet: those screens say so instead of showing made-up numbers. How it all fits
together, every API route, and what's still to build: [`STUDIO.md`](STUDIO.md).

## The Android app

[`AndromedaShorts.apk`](AndromedaShorts.apk) is a phone app for all of it: type a topic, tap
**Make video**, watch its progress, then preview the short, save it to the gallery and post it to
TikTok or YouTube. The video itself is made on GitHub Actions (free), so the phone doesn't get
hot and you can close the app while it works.

**Install:** open the APK link above on the phone, tap the download button, open the file and
allow "install unknown apps" for your browser when Android asks. (Android 10 or newer.)

**Set up once** (the app's Settings tab has these steps and links too):

1. Make a GitHub token: <https://github.com/settings/personal-access-tokens/new>. Repository
   access: *Only select repositories* → AndromedaServices. Permissions: **Actions: Read and
   write** and **Contents: Read-only**. Paste it into Settings and tap **Save and test**. The
   token stays on the phone and is only sent to api.github.com.
2. For new topics (not the ready-made scripts), add the `ANTHROPIC_API_KEY` repository secret:
   see step 1 of Option 1 below.

**Using it:**

- **Make**: a topic (and notes, like "focus on the Navy"), a voice, or a ready-made script from
  `stories/`. The production queue under it shows each video being made, with Cancel, and **Why?** if
  one fails. Finished videos download by themselves (GitHub keeps them 14 days).
- **Review**: every downloaded short, with its review state. Tap one to watch it, look at the
  checks, and **Approve** or **Reject** it (with a reason). Posting stays locked until it is
  approved; the approval is for that exact file, so a new download needs approving again. Then:
  - **Post to TikTok**: copies the description and hashtags, then opens TikTok's post screen with
    the video. Paste the caption there and post.
  - **Post to YouTube**: copies the title and opens YouTube's upload with the video.
  - **Save to phone** (Movies/Andromeda Shorts, with the thumbnail in Pictures), **Share…**, and
    copy buttons for the title, description and tags.

Posting by itself, with no taps, needs TikTok's Content Posting API (an approved developer app)
and YouTube's Data API; that's in *Coming next*.

**Building it** (`android/`): plain Java, no Gradle. With the Android SDK
(`platforms;android-34`, `build-tools;35.0.0`) and a JDK: `cd android && ANDROID_HOME=... ./build.sh`.
The first build makes a signing key, `android/andromeda-shorts.keystore`, which is not in the
repository: an APK signed with a different key can't update the installed app, so uninstall
the old one first (your downloaded videos are deleted with it; saved ones stay in the gallery).
Add 1 to `android:versionCode` in `android/AndroidManifest.xml` for every new APK.

## Use it from your phone, without the app

### Option 1: GitHub Actions (nothing to install)

1. Once: in the repository on GitHub, **Settings → Secrets and variables → Actions → New
   repository secret**, name `ANTHROPIC_API_KEY`, with a key from
   <https://console.anthropic.com/settings/keys>. (Only needed for new topics.)
2. **Actions → Andromeda Shorts: make a video → Run workflow** (in the GitHub app, or the
   website in your phone's browser). Type a topic, or leave it empty to make the World War 2
   example.
3. After 5–10 minutes, open the finished run and download **short**: a ZIP with the video,
   thumbnail, `upload.txt` and the storyboard.

### Option 2: on the phone itself (Android, Termux)

1. Install **Termux** from F-Droid (<https://f-droid.org/packages/com.termux/>; the Play Store
   version is outdated).
2. In Termux:
   ```sh
   pkg update && pkg install nodejs ffmpeg git
   git clone https://github.com/zynarath/AndromedaServices.git
   cd "AndromedaServices/Andromeda Shorts"
   npm install
   export ANTHROPIC_API_KEY=sk-ant-...   # optional: only for new topics
   npm start
   ```
3. Open <http://localhost:8093> in the phone's browser. Videos are saved in `output/`; to get
   them into your gallery, run `termux-setup-storage` once and copy them to `~/storage/movies`.

A phone takes longer than a PC (10–20 minutes a video) and gets warm; keep it plugged in.

## Use it on a PC

### Windows: `Andromeda Shorts.exe`

1. Install **Node.js LTS** (20 or newer) from <https://nodejs.org>, if you haven't already.
2. Double-click **`Andromeda Shorts.exe`** in this folder. If Windows says it protected your PC
   (the repository was downloaded as a ZIP): *More info* → *Run anyway*.

The first time, it installs the packages (about a minute). If ffmpeg is missing, press
**Install ffmpeg** (it uses winget), or pick `ffmpeg.exe` in **Settings**. Then it starts the
studio without a console window and opens it in your browser, at <http://localhost:8093>.

- **Settings**: your Claude API key (to write scripts from any topic; without one the ready-made
  scripts still work), kept on this PC and encrypted for your Windows account; where ffmpeg is;
  the port; whether to open the browser by itself.
- **Videos folder** opens `output\`, where finished videos are. **Stop** / **Start** the studio.
- The link at the bottom puts Andromeda Shorts on the desktop and in the Start menu.
- Closing the window stops the studio. After an update (a new `package-lock.json`) it installs
  the new packages by itself on the next start.

It is built from `windows/AndromedaShorts.cs` with the C# compiler that comes with Windows:
run `windows\build.bat` (or `windows/build.sh` with Mono on Linux).
`"Andromeda Shorts.exe" --check` prints what it finds (Node.js, packages, ffmpeg, key) without a window.

### From the command line (Windows, Mac, Linux)

Install Node.js 20+ and ffmpeg (`winget install ffmpeg` on Windows), then in this folder:

```sh
npm install
npm start                          # the web app, at http://localhost:8093
node src/cli.js stories/ww2-start.json   # or straight from the command line
node src/cli.js "The fall of Rome"       # writes the script with Claude, then makes it
node src/cli.js --write "The fall of Rome"   # only writes the script
```

The web app only answers on this device. To use it from your phone over Wi-Fi, start it with
`HOST=0.0.0.0` and `SHORTS_PASSWORD=something`.

| Setting (environment variable) | What it does |
|---|---|
| `ANTHROPIC_API_KEY` | Lets Claude write scripts from a topic. |
| `SHORTS_MODEL` | The Claude model for scripts (default `claude-opus-5-5`). |
| `PORT`, `HOST`, `SHORTS_PASSWORD` | Where the web app listens, and its password. |
| `SHORTS_OUTPUT` | Where finished videos go (default `output/`). |
| `SHORTS_DATA` | Where the studio keeps topics, jobs, reviews and the schedule (default `data/studio.json`). |
| `FFMPEG` | The full path to ffmpeg, if it isn't on PATH. |
| `SHORTS_PRESET` | ffmpeg's x264 preset: `veryfast` on a slow phone, `slow` for smaller files. |

## Storyboards

A storyboard is JSON; `stories/ww2-start.json` uses every map feature and `stories/munich-1938.json`
shows dialogue between characters (`beats`, explained in [`CHARACTERS.md`](CHARACTERS.md)). A
narrated scene looks like this:

```json
{
  "date": "1 September 1939",
  "narration": "September 1st, 1939. Germany invades Poland from the west, the north, and the south.",
  "map": {
    "view": { "center": [19.5, 52], "span": 15 },
    "colors": { "Germany": "germany", "Poland": "poland" },
    "arrows": [{ "from": [13.6, 52.4], "to": [19.4, 52.1], "color": "germany", "on": "west" }],
    "labels": [{ "text": "Poland", "on": "Poland" }],
    "changes": [{ "on": "south", "colors": { "German-occupied Poland": "germany" }, "date": "6 October 1939" }]
  },
  "characters": [{ "who": "hitler", "side": "left", "mood": "angry", "pose": "point", "says": "Mine!", "sayOn": "invades" }]
}
```

- `view`: `center` is [longitude, latitude]; `span` is how many degrees of longitude fit across
  the screen (Europe ≈ 34, one country ≈ 15). `toView` drifts the camera during the scene.
- `colors` carry on into the next map scenes. Colour names are in `src/palette.js`, or use `#rrggbb`.
- Places: any country (Natural Earth name, e.g. `Czechia`, `United Kingdom`) or a region from
  `src/data/history-shapes.js` (`Germany` and `Poland` with 1939 borders, `USSR`,
  `Czechoslovakia`, `Sudetenland`, `Bohemia and Moravia`, `Yugoslavia`, `German-occupied Poland`, ...).
- `on`: the word that starts the animation (or a number of seconds into the scene).
- `changes`: land changing hands. The new colour sweeps across the land from the side it is
  taken from (the arrow of the same colour fired nearest, else the new owner; or `from`:
  [lon, lat]), with a glowing front line, in `duration` seconds (default 1.5), and the camera
  pushes in a little. With `date`, the date tag at the top flips to it, so one scene can step
  through a campaign date by date.
- A scene with `"background": "#e6d3ae"` instead of a map shows the characters on a backdrop.
- People are characters from the library (`characters/`, by id) or the built-in figures in
  `src/characters.js`. Moods: neutral, happy, excited, curious, thoughtful, serious, worried, sad,
  angry, smug, shocked. Poses: idle, point, fist, wave, shrug, cheer, hips, hold.
- Optional: `title` (big text), `date` (the tag at the top), `thumbnail: { text, scene }`,
  `narrator` (a character id, e.g. `jake`), `voice` (for stories without a narrator character),
  `rate` (`+10%`), `music` (a file you put in `assets/music/`, played quietly under the voices),
  `research` (sources and facts that lines cite).

## Coming next

The plan is to make and upload several videos a day, to several accounts, by itself:

- [x] A studio: topics, production queue, review and approval, schedule (1.2.0)
- [ ] Publish approved videos to YouTube (YouTube Data API, one sign-in per channel) and TikTok
      (Content Posting API, needs an approved developer app), only through the approval gate
- [ ] A worker that makes queued topics and publishes approved slots on time, by itself
- [x] Characters: Jake as host, a reusable character library, multi-character dialogue, web
      research with cited sources and labelled dramatization (1.3.0)
- [x] Livelier maps: land sweeps to its new owner behind a glowing front as the dates tick on,
      the Sudetenland as its own region, richer colours, flowing arrows, scene wipes (1.4.0)
- [x] A Windows app, `Andromeda Shorts.exe` (1.5.0)
- [ ] Analytics from the platforms
- [ ] More channels (designed for, not built: one history channel for now)
- [ ] More historical borders (Rome, Napoleon, World War 1, the Cold War) and more characters
- [ ] Background music and more sound effects
- [ ] Other subjects besides history

## Credits

Fonts: Luckiest Guy (Apache 2.0) and Lilita One (SIL OFL), in `assets/fonts` with their licences.
Map data: Natural Earth via world-atlas (public domain).
