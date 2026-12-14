# The Andromeda Shorts studio

How the studio web app (`src/server.js`, `src/studio.js`, `public/`) works: the workflow, the
approval gate, the records it keeps, every API route, and what is still to build. Part of
[Andromeda Shorts](README.md).

## Workflow

```
Idea → Research → Script → Render → QA → Awaiting review → Approved → Scheduled → Publishing → Published
```

| Step | Built? | Where |
|---|---|---|
| Idea | Yes | Ideas & Topics: added by you, or suggested by Claude (`suggestTopics` in `writer.js`) |
| Research | Yes, for topics Claude writes (Channel Settings → research). The job is *researching* while Claude searches the web; only pages the search returned are kept, facts must cite them, and the topic becomes *researched*. If it fails the script is still written, with a warning | `researchTopic` in `writer.js` ([`CHARACTERS.md`](CHARACTERS.md)) |
| Script | Yes | `writeStoryboard` (Claude) |
| Render | Yes | `makeVideo` (voice, frames, ffmpeg) |
| QA | Yes | `qualityCheck` in `studio.js` (ffprobe for the video and sound; speakers, voices, character continuity, dramatization labels and sources from `castReport` in `cast.js`) |
| Awaiting review | Yes | every finished render lands here; nothing is published automatically |
| Approved | Yes | only by an explicit Approve, recorded with the reviewer, time and exact version |
| Scheduled | Yes | slots can be reserved for any video; only approved ones are publishable |
| Publishing, Published | **No**: no platform is connected. Publishing an approved slot answers 501 "not connected"; nothing is posted and nothing is recorded as published | — |

## The approval gate

- A version is the SHA-256 of the video, the thumbnail, the storyboard and the publishing details
  (title, description, tags, hashtags, destinations), shortened to 16 hex characters
  (`contentVersion`).
- **Approve** records `{ version, hashes, reviewer, at }`. The page sends the version it showed;
  if the video changed in between, the approval is refused (409).
- An approval only counts while the current version matches it. An edit to the details, a new
  destination, a changed file or a **Regenerate** returns the video to review, and the activity
  log says the approval was withdrawn.
- Approve is refused while any automated check fails, and needs the reviewer to tick that they
  looked at any warnings.
- Reject and Request changes need a reason.
- `Studio.canPublish(folder)` is the single gate. `Studio.publish(slot)` checks it every time,
  and a slot that was already published for that exact version is returned as it is, never
  posted twice (the key is the slot id and the version). **A publishing worker must go through
  `publish()`.**
- The reviewer is the name from the password login (`SHORTS_PASSWORD`, when the studio is
  shared on the network) or, on the device itself, the reviewer name in Channel Settings.

## Records

Kept in `data/studio.json` (`SHORTS_DATA`), written atomically. Finished videos stay in
`output/<folder>/` as before (`video.mp4`, `thumbnail.png`, `storyboard.json`, `upload.json`,
`upload.txt`); edits to the publishing details are written to `upload.json` and `upload.txt`.

- `channel`: name, handle (`@HistoryWithJake` by default; whether it is free on each platform is
  checked by hand), niche, host (a character id, `jake`), research on/off, voice (for stories
  without a host), style notes, target duration, daily times, destinations, reviewer, AI-content label.
- `jobs[]` also keep the `research` dossier they collected, so a retry doesn't search again.
- `topics[]`: id, title, rationale, notes, priority 1–5, source (manual / suggested), research
  (`not researched`), status (idea, queued, made, deferred, rejected), duplicate override
  reason, history.
- `jobs[]`: id, kind (video / write), topic, status, detail, progress, attempts, error,
  storyboard, folder, check counts, created/started/finished. Jobs that were running when the
  server stopped become *failed* (retryable).
- `reviews{folder}`: status, approval, history of every decision and edit.
- `slots[]`: id, folder, destination, time, status.
- `published[]`: empty until a platform is connected.
- `activity[]`: the last 300 events.

## API

All JSON. Errors are `{ error, ... }` with a 4xx/5xx status.

| Route | What it does |
|---|---|
| `GET /api/status` | Version, ffmpeg and Claude readiness, voices, example scripts, channel, platforms |
| `GET /api/overview` | Counts, the pipeline by stage, videos waiting for review (with checks), upcoming slots, activity, health |
| `GET`, `PUT /api/channel` | The channel settings |
| `GET /api/topics`, `POST /api/topics` | List, add (409 with `duplicates` unless `overrideReason`) |
| `GET /api/topics/check?title=` | Near duplicates among topics and the last 120 days of videos |
| `POST /api/topics/discover` | Claude suggests topics (503 without a key); duplicates are skipped |
| `PATCH /api/topics/:id` | `priority`, `notes`, or `action`: defer, reject (needs `reason`), restore |
| `POST /api/topics/:id/queue` | Makes a job from the topic (`writeOnly` for the script only) |
| `DELETE /api/topics/:id` | Removes it |
| `GET /api/jobs`, `POST /api/jobs` | List; start from `topic`, `example` or `storyboard` (as before) |
| `GET /api/jobs/:id` | One job, with its storyboard |
| `POST /api/jobs/:id/cancel` | Queued: cancelled at once. Rendering: stopped. Scripting: stops when Claude finishes |
| `POST /api/jobs/:id/retry` | Failed or cancelled jobs only; reuses a finished script |
| `DELETE /api/jobs/:id` | Removes a finished job from the list |
| `GET /api/videos` | Finished videos with their review state and version |
| `GET /api/videos/:folder/review` | The review package: details, storyboard, checks, state, history, slots |
| `POST /api/videos/:folder/review` | `{ action: approve / request_changes / reject / defer, reason, version, acknowledgeWarnings }` |
| `PATCH /api/videos/:folder` | Edit title, description, tags, hashtags, destinations (withdraws an approval) |
| `POST /api/videos/:folder/regenerate` | A new job from this script, an edited `storyboard`, or `rewrite: true` (Claude); `refreshCast: true` uses the latest character versions |
| `DELETE /api/videos/:folder` | Deletes the video and its unpublished slots |
| `GET /api/characters?q=&type=&archived=1` | The character library (summaries, with how many videos each is in) |
| `GET /api/characters/options` | Types, emotions, shots, every look option, base figures and voices |
| `POST /api/characters` | Create (409 if the id exists, 400 on a bad look or voice) |
| `GET /api/characters/:id` | One character with its versions and the videos it appears in |
| `PUT /api/characters/:id` | Save a new version (`note` goes in the history; no change, no version) |
| `POST /api/characters/:id/duplicate`, `/archive`, `/restore` | `duplicate` takes `name` |
| `GET /api/characters/:id/preview.png?mood=&pose=&version=&size=` | The character drawn as a PNG |
| `POST /api/characters/preview` | `{ appearance, mood, pose }` drawn as a PNG (the editor's live preview) |
| `GET /api/characters/:id/voice?emotion=&text=` | A sample line in the character's voice (needs the internet) |
| `POST /api/characters/:id/references` | `{ data: data:image/...;base64, caption, note }` adds a reference image (new version) |
| `GET /api/characters/:id/ref/:file` | A reference image |
| `GET /api/schedule`, `POST /api/schedule` | Slots with their state; add one per destination, at `at` or the next free daily time |
| `DELETE /api/schedule/:id` | Removes a slot |
| `POST /api/schedule/:id/publish` | The gate: 409 unless approved; 501 while no platform is connected |
| `GET /api/published` | Publish records (empty) and a note |
| `GET /api/analytics` | `{ available: false, metrics: [] }` and a note |
| `GET /files/:folder/:file` | The files, with range requests (`?download` to save) |

## Still to build, and the contracts for it

**Publishing adapters** (`youtube`, `tiktok`). Official APIs only: the YouTube Data API
(`videos.insert`, OAuth scope `youtube.upload`, one sign-in per channel) and the TikTok Content
Posting API (an approved developer app; unaudited apps can only post privately). Proposed:

- `GET /api/platforms`: `{ youtube: { connected, account, scopes, expires } }`; never the token.
- `POST /api/platforms/:id/connect` and the OAuth callback: tokens kept in a server-side file
  outside `public/` and `output/`, never sent to the browser or written to logs.
- An adapter is `{ upload(video, metadata, { idempotencyKey }) → { externalId, url } }`, called
  only from `Studio.publish()`, with the AI-content label set when the channel asks for it.
  On success `publish()` records `{ key, slot, folder, version, destination, externalId, url, at, status }`
  in `published[]`; a retry with the same key returns that record instead of posting again.
- A worker that, every minute, publishes due slots through `publish()` and marks failures for retry.

**Analytics**: `GET /api/analytics` →
`{ available, updated, metrics: [{ folder, destination, views, likes, comments, shares, retention, source, updated }] }`,
with `null` (shown as *unavailable*) for anything a platform doesn't provide, and no
comparisons until there is enough data.

**Automatic production**: a daily timer that queues the top topics up to the channel's slots.

**More channels**: the records have one `channel`; more would make it a list with a channel id on
topics, jobs and slots.

## Android app

The Android app (`android/`) makes videos on GitHub Actions, not through this server. Its
**Review** tab works the same way on the phone: downloaded videos are *awaiting review*, show
their checks, and must be approved (or rejected with a reason) before Post to TikTok, Post to
YouTube or Share unlock. The approval is for the SHA-256 of that exact download and is checked
again before each post.
