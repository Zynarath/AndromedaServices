# Characters, dialogue and research

How Andromeda Shorts keeps characters the same from episode to episode, how scenes become
conversations, and how it keeps fact apart from dramatization. Part of
[Andromeda Shorts](README.md); the code is `src/cast.js`, `src/characters.js`, `src/storyboard.js`,
`src/pipeline.js`, `src/timeline.js`, `src/frame.js` and `src/writer.js`.

## The character library

One JSON file per character in [`characters/`](characters/) (move it with `SHORTS_CHARACTERS`), so
the library travels with the repository and GitHub Actions uses the same characters as the PC and
the phone. Edit them in the studio (**Characters**) or by hand.

| Field | What it is |
|---|---|
| `id` | Stable id used in scripts (`jake`, `chamberlain`, `polish-soldier`). Never changes |
| `name`, `type` | `host`, `historical` (a real person), `fictional`, `narrator` or `crowd` (a background role) |
| `status` | `active` or `archived` (hidden from the writer; old videos still work) |
| `description`, `era` | Who they are |
| `appearance` | `base` (a built-in figure to start from) plus overrides: `hair`, `hairColor`, `hairHighlight`, `eyeColor`, `skin`, `outfit`, `shirt`, `trousers`, `buttons`, `strap`, `hat`, `hatColor`, `helmet`, `mustache`, flags (`suit`, `glasses`, `beard`, `crown`, `bowtie`, `round`, ...) and `defaultMood` |
| `references` | Approved reference images (`characters/<id>/...`) with a caption and a note |
| `continuity` | What must stay the same in every episode |
| `voice` | `provider` (`edge-tts`), `id` (an Edge voice), `locale`, `accent`, `rate` and `pitch` (`-6%`) |
| `pronunciation` | `[{ word, say }]`: the voice hears `say`, the captions show `word` |
| `personality`, `motivations`, `speakingStyle`, `performance` | Given to the writer so each speaker sounds like themselves |
| `relationships` | `[{ with: <id>, note }]` |
| `version`, `versions[]` | Every save is a new version with a note and the full data; unchanged saves are not |

**Jake**, the host of History With Jake, is `characters/jake.json`. In the videos Jake is the
narrator only: you hear him, you never see him. The story's narrator and any `host` character are
left out of a scene's `characters`, of reactions and of the thumbnail (their lines are always
voice-overs), so the pictures are the maps and the historical people. The profile picture in
`characters/jake/reference.png` stays the channel avatar. His voice is `en-AU-WilliamNeural`:
natural, non-exaggerated Australian English.

The library also has the historical figures (Chamberlain, Churchill, Daladier, Hitler, Mussolini,
Roosevelt, Stalin), each with their own voice (an English stand-in for people who spoke another
language, and the profile says so), the background roles (soldiers, king, queen, peasant,
person) and a fictional example, **Alf the newspaper seller**.

**Snapshots.** When a video is made, the version of every character it uses is copied into its
storyboard (`cast`). A remake looks and sounds like the original unless you tick *Use the latest
version of each character*. The studio shows which videos used which version.

## Dialogue beats

A scene can have `beats` instead of `narration`. Each beat is one line, or one silent reaction:

```json
{
  "background": "#d9c7a4",
  "characters": [{ "who": "chamberlain", "side": "left" }, { "who": "jake", "side": "right" }],
  "beats": [
    { "speaker": "jake", "text": "Britain's Prime Minister goes on the radio.", "emotion": "curious", "shot": "two-shot" },
    { "speaker": "chamberlain", "text": "A quarrel in a far away country, between people of whom we know nothing.",
      "emotion": "concern", "shot": "close-up", "pauseBeforeMs": 200, "sourceRefs": ["s2"], "kind": "quote" },
    { "reaction": { "who": "jake", "emotion": "concern", "pose": "shrug" }, "shot": "reaction", "holdMs": 700 },
    { "speaker": "alf", "text": "Peace! No war for my boy!", "emotion": "excited",
      "isDramatized": true, "dramatizationNote": "Alf is a fictional Londoner standing in for the crowds." }
  ]
}
```

| Field | What it does |
|---|---|
| `speaker` (or `speakerCharacterId`) | A character id, or `narrator` (the story's `narrator`, e.g. Jake, else the plain voice) |
| `text` | The spoken line (300 characters at most; numbers written as said) |
| `emotion` (or `delivery`) | neutral, warm, excited, wonder, curious, suspense, concern, empathy, humour, reflective, serious, angry, proud, sad, shocked, whisper, happy: sets the face and the voice's speed, pitch and volume |
| `pauseBeforeMs`, `pauseAfterMs` | Silence around the line (0-3000). Between two speakers there is always a short breath |
| `shot` (or `shotOrCameraCue`) | establishing, wide, two-shot, medium, close-up, over-the-shoulder, reaction, insert, cutaway. `shotTarget` picks who the camera frames (default: the speaker, or the one reacting) |
| `onScreen` | `false` for a voice-over. Characters who speak on screen are added to the scene if missing (3 at most). The narrator is always a voice-over |
| `pose` | The speaker's pose for this line |
| `reaction` | `{ who, emotion, pose }`: a listener's reaction during this line, or on its own as a silent beat with `holdMs` |
| `sourceRefs`, `factRefs` | Ids from the story's `research` |
| `isDramatized`, `dramatizationNote` | A reconstruction, and what is reconstructed and why |
| `kind` | fact, inference, quote or dramatized (shown in the review) |

The story's `narrator` is the character who narrates (`"narrator": "jake"`). Plain `narration`
scenes still work exactly as before, and a story with no `narrator` uses `voice` as before.

## How a dialogue scene is made

- **Voices.** Each line is recorded in its speaker's voice, with the emotion's delivery and the
  speaker's pronunciation notes, and the lines are laid end to end with their pauses. A speaker
  with no voice of their own is read by the narrator voice (and the checks say so). A voice
  picked for a job (the studio, the Android app, `VOICE`) replaces only the narrator; characters
  keep theirs.
- **Sound.** Dialogue, effects and music are separate layers; effects and music dip under speech
  so every line stays clear.
- **Faces.** A character's mouth moves only while their own recorded words are playing: there is
  no fake lip-sync. Expressions and poses follow the line being spoken, or the reaction to it;
  the others look at whoever is talking.
- **Camera.** Each shot eases in over about a third of a second: close-ups and reactions frame one
  face, over-the-shoulder puts the listener at the edge of the frame, wide pulls back, insert and
  cutaway show only the map or backdrop.
- **On screen.** A name tag above the captions says who is speaking, and a red **DRAMATIZED** label
  is shown for every dramatized line. Captions never run two speakers together.
- **Upload.** `upload.json` lists the cast and their versions, the researched sources, and
  `dramatized: true` when any line is; the description then says that dramatized dialogue is
  labelled, and lists the sources.

## Honesty rules (checked before review)

`castReport` in `src/cast.js`, shown as automated checks on the review page:

| Check | Fails when | Warns when |
|---|---|---|
| Speakers known | A speaker, reacting character or narrator is not in the library | |
| Voices mapped | | A speaker has no voice and falls back to the narrator voice |
| Character continuity | | A character is archived, or a scene overrides their look |
| Dramatized lines labelled | A real (historical) person or a fictional character speaks a line that is neither cited as a quote (`sourceRefs`/`factRefs`) nor marked `isDramatized` | A dramatized line has no `dramatizationNote` |
| Sources attached | | A cited id is not in the research, or factual scenes cite nothing |

A video with a failed check cannot be approved.

## Research

Before Claude writes a topic, it searches the web (`researchTopic` in `src/writer.js`, Claude's web
search tool) and returns a dossier saved with the script:

```json
"research": {
  "summary": "…",
  "sources": [{ "id": "s1", "title": "…", "url": "https://…" }],
  "facts": [{ "id": "f1", "claim": "…", "sourceIds": ["s1"], "kind": "fact" }],
  "quotes": [{ "id": "q1", "who": "…", "text": "…", "when": "…", "sourceIds": ["s1"] }]
}
```

Only pages that the search actually returned are kept as sources, and facts must cite one. The
writer is told to use only this research, to cite it, to say "probably" or "historians think" for
inference, and to label every reconstruction. If research fails, the script is still written and
the review shows a warning. Turn research off in Channel Settings, or with `RESEARCH=0` on the
command line. `HOST_CHARACTER` picks the host for the command line (default `jake`).

## The example

[`stories/munich-1938.json`](stories/munich-1938.json): Jake hosts the Munich Agreement with
Chamberlain's sourced quotes (the radio broadcast of 27 September 1938 and "peace for our time"),
Churchill's "total and unmitigated defeat" in the Commons, a labelled reconstruction of the
Daladier anecdote, and Alf, a fictional Londoner, all labelled.
