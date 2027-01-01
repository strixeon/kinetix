<img src="docs/readme/header.png" alt="Kinetix, voice to action, entirely on your computer, with the name in white letters of changing weight on black, beside a round orange Hold to Speak button" width="100%">

<h1 align="center">Kinetix</h1>

<p align="center">
  <b>Voice to action, entirely on your own computer.</b><br>
  Hold a button and say everything on your mind. Get tasks, calendar deadlines and messages ready to send.
</p>

<p align="center">
  <img alt="Gemma" src="https://img.shields.io/badge/Gemma-0A0A0A?style=for-the-badge&logo=google&logoColor=FF5A1F">
  <img alt="Ollama" src="https://img.shields.io/badge/Ollama-0A0A0A?style=for-the-badge&logo=ollama&logoColor=FF5A1F">
  <img alt="Node 22+" src="https://img.shields.io/badge/Node%2022%2B-0A0A0A?style=for-the-badge&logo=nodedotjs&logoColor=FF5A1F">
  <img alt="JavaScript" src="https://img.shields.io/badge/JavaScript-0A0A0A?style=for-the-badge&logo=javascript&logoColor=FF5A1F">
  <img alt="Zero dependencies" src="https://img.shields.io/badge/Zero%20dependencies-0A0A0A?style=for-the-badge">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/License-MIT-0A0A0A?style=for-the-badge"></a>
</p>

<p align="center">
  <a href="https://strixeon-kinetix.pages.dev"><b>Website</b></a> ·
  <a href="#getting-started"><b>Getting started</b></a> ·
  <a href="#how-it-works"><b>How it works</b></a> ·
  <a href="#performance"><b>Performance</b></a> ·
  <a href="#privacy"><b>Privacy</b></a>
</p>

---

## Welcome to Kinetix

Most to-do apps ask you to type one item at a time into the right field. Kinetix asks you to talk. Hold the button, say "send Marco the deck by Friday, book Berlin, and text Anna I'm running late", and let go.

Whisper writes down what you said and Gemma sorts it into cards, which appear one by one as they are ready. Ask it to look something up, such as "check flights from Lyon to Düsseldorf", and the live results appear on the same screen. There is no account and no key. Speech and text stay on your computer; only the search itself goes out, and only when you ask for one.

> [!NOTE]
> Built for 305 HackFiesta, "Build with Gemma".

| At a glance | |
| :-- | :-- |
| **Input** | Up to 30 seconds of speech, or 4,000 typed characters |
| **Output** | Lookups, tasks, deadlines and drafts, in a fixed JSON schema |
| **Speech** | Whisper `small.en`, or `base.en`, through `whisper-cli`. English only |
| **Extraction** | `gemma4:12b`, with `gemma3:4b` as the fallback |
| **Storage** | The browser's `localStorage`, the latest 100 captures |
| **Dependencies** | None beyond Node and Ollama. Lookups need an internet connection, everything else works offline |

## Screenshots

<table>
  <tr>
    <td align="center"><img src="docs/readme/1-capture.png" width="400" alt="Capture: the headline Say everything on your mind in white on black, with a round orange Hold to Speak button"></td>
    <td align="center"><img src="docs/readme/2-listening.png" width="400" alt="Listening: the letters of the headline turn thin and heavy with the voice, and the ticks around the button grow"></td>
  </tr>
  <tr>
    <td align="center" colspan="2"><img src="docs/readme/3-deck.png" width="820" alt="Action deck: two tasks, a deadline with its date, and a message to copy, on white, orange and dark cards"></td>
  </tr>
  <tr>
    <td align="center" colspan="2"><img src="docs/readme/4-lookup.png" width="820" alt="Look up: Lyon to Düsseldorf, with five live flights showing price, times and airline, each with a Book button"></td>
  </tr>
</table>

## Features

| Feature | What it does |
| :-- | :-- |
| **Hold to Speak** | Hold the button or the space bar, talk, let go. The headline is the level meter: your voice runs through its letters, heavy where you were loud. |
| **Stress** | Kinetix hears how you say it, not only what you say. Lean on "Berlin" and that task becomes High, marked *You stressed "Berlin"*. The transcript shows every word as heavy as you spoke it. |
| **Rewind** | Said it before you pressed anything? Turn Rewind on beforehand, and *Catch that* turns the last 30 seconds into cards. |
| **Type** | The same extraction, for quiet rooms. |
| **Look up** | Flights, hotels, prices, weather, places, jobs and general questions, with live results on screen and a button to book or open each one. |
| **Tasks** | Check them off. Urgent ones are marked High. |
| **Deadlines** | Turns "Friday at 3pm" into a date you can correct, then adds it to Calendar or downloads an `.ics` file. |
| **Drafts** | Messages and emails written out, to open in Messages or Mail or to copy. |
| **Mac apps** | On a Mac, one click adds a task to Reminders, with its date, time and High priority. Nothing is added without a click. |
| **Global shortcut** | Optional, on a Mac: start listening, or catch what you just said, from any app. |
| **Live cards** | Each card appears once it is complete, without waiting for the rest. |
| **Model switch** | Pick any installed model. If it fails, the next one takes over. The top bar shows when a model is still loading. |
| **Samples** | Three ready-made brain dumps for a live demo, run through the real model. |

## How it works

```mermaid
flowchart LR
  A["Hold<br>to speak"] --> B["Whisper<br>transcript"]
  T["Type"] --> C
  B --> C["Gemma<br>schema-locked JSON"]
  C --> D["Checks<br>schema, dates"]
  D --> E["Action deck"]
  E --> F["localStorage"]
```

Every extraction returns this shape:

```json
{
  "lookups": [{ "title": "string", "kind": "flights | hotels | places | shopping | weather | web", "topic": "string", "from": "string", "place": "string", "when": "string" }],
  "tasks": [{ "title": "string", "priority": "high | normal", "due": "string" }],
  "deadlines": [{ "event": "string", "when": "string", "iso_hint": "YYYY-MM-DD or null" }],
  "drafts": [{ "recipient": "string", "channel": "email | message", "body": "string" }]
}
```

- **The schema is enforced twice.** Ollama constrains the model to it while it writes, and `src/validate.js` checks the reply again.
- **It uses `/api/chat`, not `/v1`.** Ollama's `/v1` endpoint ignores `format` without an error. The native endpoint accepts the full schema there.
- **Routing rules are enforced in code.** The model is told to write one draft per person and to look things up only on request. `gemma3:4b` often didn't, so [rules.js](src/rules.js) joins the drafts and drops lookups nobody asked for. It also adds what the model passed over, such as "tell Ana that…", "the dentist is on January 12th" or a plain question, in your own words.
- **Speech never touches the disk.** `ffmpeg` converts the recording and `whisper-cli` transcribes it, both through pipes. Whisper is loaded when you press the button, so it is ready when you let go.
- **Stress is measured, not guessed.** Gemma only sees text, so [stress.js](src/stress.js) works on the sound: Whisper says when each word was spoken, and each word's loudness, pitch and length are compared with the rest of the sentence. It runs while Gemma sorts, so the first card doesn't wait for it. The browser's automatic volume is turned off, because it evens out exactly this.
- **Rewind is a loop in memory.** The page keeps the last 30 seconds of sound and overwrites the rest. Nothing reaches the local server until you tap.
- **Speech has two fallbacks.** Without Whisper or its model file, Gemma transcribes, still on your computer. If that is not possible either, the browser's own speech recognition does, and the status bar says so.
- **Dates are worked out in code.** `gemma3:4b` placed "by Friday" a week late in testing, so `src/dates.js` resolves spoken dates and the model's guess is only a last resort.
- **Gemma never answers a lookup itself.** A local model has no live prices or forecasts and would make them up. It works out what to search for, `src/lookup.js` fetches the results, and they are shown as they came, without passing through the model.
- **The model fits the computer.** With 8 GB of memory or less, or under 7.5 GB free, Kinetix starts with `gemma3:4b` and says so. macOS keeps memory full on purpose, so [ready.js](src/ready.js) asks for its own measure of what is available. Setting `MODELS` turns this off.
- **The model is loaded before you need it.** It is read into memory when the server starts and again when you press the button, and stays for 30 minutes after its last use. `/api/health` reports `status` (`warming_up`, `ready` or `error`), `activeModel` and `ramWarning`.
- **Live results need no key.** They come from public services:

  | Lookup | Source |
  | :-- | :-- |
  | Flights | Kiwi.com |
  | Hotels | trivago |
  | Weather | Open-Meteo |
  | Places | OpenStreetMap |
  | Jobs | Dice for jobs nearby, mostly tech and professional and mainly in the US, then [Himalayas](https://himalayas.app) for remote ones |
  | Questions | Wikipedia |
  | Product prices | Shopify's catalog: stores that run on Shopify, in US dollars. Amazon and most big chains are not in it |

- **A task with a date becomes a deadline in code.** Asked to list it twice, Gemma often forgot one, so it only notes when the task is due.
- **One message per person.** "Tell Ana X and also tell her Y" is a single draft with both points.
- **Questions get the sentence that answers them.** "Why is the sky blue" is answered in an article called *Rayleigh scattering*, which no search for "sky blue" finds. Gemma names likely articles and points at the best sentences by number, so every word shown is still Wikipedia's. If none answers it, the card says so and shows the closest article.
- **"Near me" asks where you are, once.** Type a city or let the browser share your position. Results come nearest first, and *Change* sets another place.
- **Shopify asks for a public profile.** Its product search needs no account, but every request has to link to a file that describes the app. That file is [ucp-agent.json](ucp-agent.json), served from this repository through jsDelivr.
- **No answer beats a wrong one.** A Wikipedia page that only shares a word with the question is left out, and so are jobs in another state. The card then says so, and its button searches the web.
- **Lookups have to be asked for.** Mentioning MRR or a KPI in a message never starts a search.
- **Dates have to be said.** A date in words is dropped unless one of those words is in what you said.
- **A stalled model can't hang the screen.** After 12 seconds without output, the next model takes over. If none answers, your words are kept so you can try again.

## Performance

Measured on an Apple M5 with 16 GB of memory, with `gemma4:12b` already loaded:

| Step | Time |
| :-- | :-- |
| First card, from text | 0.8 to 1.6 s |
| All cards, from text | 2.6 to 4.7 s |
| Speech to text (STT), `small.en` | about 0.5 s for a short request, 1.6 s for a longer one |
| First card, after letting go of the button | about 3 s |
| Answer to a question, from Wikipedia | 4 to 8 s, sometimes longer |
| Product prices | under 1 s |
| Jobs | 6 to 8 s |

The result screen shows both times separately: `STT ms` for Whisper and `LLM ms` for Gemma. Switching models adds 3 to 4 seconds for loading. `gemma4:12b` takes about 8 GB, so close other large apps first: with memory nearly full, the same steps took two to three times as long.

Place names are the hardest part for Whisper. When a travel or weather request names a place Kinetix doesn't know, it finds the cities that sound closest and has Whisper listen again with those as a hint, then once more with only the best three. Austin or Ostend, and "hotel in Tours" or "hotel and tours", are settled by offering Whisper both. Real towns it knows stay as they were heard, and "tell Lyon" becomes "tell Leon", because nobody messages a city. It also knows how Whisper tends to misspell about 115 of the cities, such as "loads" for Łódź or "our yard show" for Ajaccio.

To measure this, all 420 cities were spoken by six synthetic voices. On two voices whose misspellings had not been added yet, Whisper alone got 702 of 840 names right and Kinetix 801, or 95%. The clearer voice reached 99% and the harder accent 92%. That is slightly flattering, because a few rules were written after seeing their mistakes. Their misspellings were added afterwards. Real people on real microphones haven't been measured, and small towns outside the list are missed far more often. Some names can't be told apart by sound, such as Modena and Medina, so the card asks "Not Medina?" and one tap searches for the other city. In some voices "a hotel and tour" sounds just like "a hotel in Tours"; if no city is named, Kinetix may take it for Tours.

To measure stress, six synthetic voices read six sentences plainly, then with one word raised in volume, pitch and length. No plain reading was marked by mistake (0 of 36). Kinetix found 143 of 150 clearly stressed words and 126 of 150 mildly stressed ones, and in about 1 of 13 stressed readings it marked an extra word. Real voices haven't been measured. Stress needs Whisper and a sentence with at least four main words.

## Getting started

You need Node 22 or later, [Ollama](https://ollama.com), and Whisper with `ffmpeg` for speech:

```bash
brew install whisper-cpp ffmpeg
curl -L --create-dirs -o ~/.whisper/ggml-small.en.bin https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.en.bin
```

The model is 488 MB. `ggml-base.en.bin` (148 MB) also works: it is faster, but mishears more names. If the file is only a few hundred KB, it is a web page: use the `resolve` link above, not `blob`.

```bash
ollama pull gemma4:12b   # sorting, and speech without Whisper
ollama pull gemma3:4b    # optional, smaller fallback
npm start
```

Then open [localhost:3305](http://localhost:3305) and allow the microphone. There is nothing to `npm install`.

On a computer with 8 GB of memory, install both Gemma 3 and Whisper: speech without Whisper needs the big model.

### Shortcut from any app (macOS)

With Kinetix running, start this in a second terminal, also in the Kinetix folder. It needs Apple's command line tools (`xcode-select --install`).

```bash
npm run hotkey
```

- **Cmd+Shift+K** starts listening. Press it again to stop and get your cards.
- **Cmd+Shift+J** turns Rewind on. Press it again to catch the last 30 seconds.

Kinetix comes to the front, and an open tab keeps what Rewind remembers. Rewind can only catch what was said after it was turned on. macOS asks once whether the terminal may control your browser. To choose other keys, which the shortcut takes over in every app:

```bash
npm run hotkey -- --listen option+space --rewind off
```

Without the helper, `http://localhost:3305/?action=listen` and `?action=rewind` do the same from Shortcuts, Raycast or a bookmark, but always open a new page. Links on websites can't use them.

### Settings

| Variable | Used for | Default |
| :-- | :-- | :-- |
| `MODELS` | Extraction models, in order of preference | `gemma4:12b,gemma3:4b`, the other way around when memory is short |
| `WHISPER_MODEL` | Whisper model file | `~/.whisper/ggml-small.en.bin`, then `ggml-base.en.bin` |
| `WHISPER_CLI`, `FFMPEG` | The two programs, if they aren't on your `PATH` | `whisper-cli`, `ffmpeg` |
| `SPEECH_MODEL` | Transcribes without Whisper. It has to accept audio, which Gemma 3 doesn't. | `gemma4:12b` |
| `OLLAMA_URL` | Where Ollama is running | `http://localhost:11434` |
| `PORT` | The app's port | `3305` |

## Privacy

- The page only talks to the local server, and a content security policy blocks everything else.
- The server only accepts connections from this computer. It talks to Ollama, and to the lookup services when you ask for one.
- Lookups are the one exception. When you ask for one, the local server sends only that search, such as the route and date, to the service listed above. Your recording and the rest of what you said are never sent. For a question, that is the article titles and search words Gemma came up with, or the topic if none is found. Shopify also gets the address of the profile in this repository, and with it the project's name. Buttons open other sites only when you tap them.
- Your location is only used for "near me" and for weather, hotels, places or jobs without a city. It is saved in the browser, rounded to about 100 m, and sent to OpenStreetMap (hotels and weather get it too, Dice only the city, Himalayas only the country). *Use my location* relies on the browser, and Chrome may ask Google to work out the position. Typing a city avoids that.
- Recordings are held in memory for transcription and never written to disk.
- Rewind keeps the microphone open while it is on, and the button stays white to show it. The sound stays in the tab, is dropped when you tap *Stop* or close the page, and is never sent without a tap on *Catch that*. Tell the people around you before turning it on; in some places recording a conversation needs their consent.
- Adding to Reminders, Calendar, Messages or Mail happens only when you click that button, and goes to the app on this computer. What you said is passed as data, never as part of a script. From there the app does what it always does: iCloud syncs reminders and events if you have it on, and *Open in Mail* opens whichever mail app you set as default. Nothing is sent until you send it. The calendar file is deleted after a minute.
- The shortcut helper registers its own keys and can't see anything else you type.
- Browser speech recognition is only used when neither Whisper nor Gemma can transcribe. Chrome is asked to do it on the device; if it can't, **the browser may send your voice to its maker's servers**. The status bar then reads `STT: BROWSER` instead of `OFFLINE READY`.

## Project structure

```
server.js         local HTTP server: page, health, transcribe, stress, parse
src/
  task.js         prompt, schema and cleanup
  infer.js        extraction and transcription, with fallbacks
  whisper.js      ffmpeg and whisper-cli
  stress.js       which words you leaned on
  cities.js       corrects misheard city names
  heard.js        how Whisper misspells some cities
  rules.js        one draft per person, lookups only on request, nothing left out
  ollama.js       streaming client with timeouts
  ready.js        picks a model that fits in memory, and loads it early
  actions.js      Reminders, Calendar, Messages and Mail
  partial.js      finds finished items in unfinished JSON
  lookup.js       live results from public services
  dates.js        spoken dates to calendar dates
  validate.js     JSON Schema checks
public/
  app.js          capture, action deck, saved captures
  stress.js       gives cards and transcript the stress you spoke with
  memory.js       the 30-second loop behind Rewind
  audio.js        microphone, browser speech fallback
  voice.js        the headline that follows your voice
  *.woff2         the typefaces, served locally
  lookup.js       buttons that open the full site
  ics.js          calendar files
  store.js        localStorage
scripts/          the global shortcut for macOS
evals/            the test on real voices
site/             the public web page, hosted on Cloudflare Pages
test/             failure handling, memory, speech, dates, lookups, Mac apps, calendar files
```

## Testing

```bash
npm test
```

The tests run against stand-ins for Ollama, `ffmpeg` and `whisper-cli`, so no model is needed. They cover missing or crashing Whisper, silence, malformed and cut-off JSON, missing models, stalls, timeouts, short memory, spoken dates, calendar files and what may reach a Mac app.

### With real voices

```bash
npm run eval:human -- --record
```

This shows 16 sentences to read aloud: eight with one word to lean on, and the same eight read evenly. Then score them:

```bash
npm run eval:human
```

It prints a summary and writes `report.md` and `report.json` next to the clips in `evals/clips/`, which Git ignores. It measures the precision and recall of stress, false stress in the even readings, cities, dates, words, and the time spent in Whisper, Ollama and the checks. Everything runs on this computer.

To use your own recordings, put `.wav` files in a folder with a `manifest.json` and add the folder to the command. `day` is the day they count as spoken on, so that "Friday" always means the same date:

```json
{
  "voice": "human",
  "day": "2027-01-04",
  "clips": [
    { "file": "berlin.wav", "text": "Book the flight to Berlin by Friday.", "stressed": ["Berlin"], "city": ["Berlin"], "date": "2027-01-08" }
  ]
}
```

## Design rules

- **Weight is the signal.** The headline gets heavier as you get louder. High-priority tasks are set heavy, normal ones regular, finished ones thin.
- **One black, one white, one orange.** Kinetix shares its design with [Strixeon](https://strixeon.com). On the capture screen, only the button is big and orange.
- **Every kind has its own card.** Tasks are white, deadlines orange, drafts dark.
- **Readings are real.** The letters and the dial follow the microphone, and times are measured.

## License

[MIT](LICENSE) © 2026 Strixeon. The Inter, Manrope, Geist and Geist Mono typefaces are included under the [SIL Open Font License](public/font-licenses.txt).

Kinetix was started on December 29, 2026. The Git history was reset on January 1, 2027.

---

<p align="center"><sub>Built by <a href="https://strixeon.com">Strixeon</a> · Miami, FL</sub></p>
