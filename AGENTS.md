<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Project

`folio` — a local-first homework helper. Next.js (app router) + React +
Tailwind v4. Chats live in `localStorage`; the only network call is
`/api/chat`, which proxies the NVIDIA API with a server-side key.

## Commands

```bash
npm run dev            # dev server
npm run build          # production build (also typechecks)
npx tsc --noEmit       # types only
npx eslint src --max-warnings=0
npm run start -- -p 12000
```

## Conventions

- **Design tokens live in `src/app/globals.css`.** Light is the default; the
  `.dark` class on `<html>` flips the ramp. The ramp runs dark-on-light in
  light mode and light-on-dark in dark mode, so component classes
  (`text-ink-900`, `bg-ink-100`, `border-stroke`) stay identical across themes.
  Do not branch on theme in components; add a token instead.
- `--solid-bg` / `--solid-fg` invert per theme — use `bg-solid text-solid-fg`
  for filled buttons, never `bg-ink-900 text-ink-0`.
- Theme is applied before paint by `THEME_SCRIPT` (`src/lib/theme.ts`) inlined
  in the layout head, so there is no flash. `ThemeToggle` reads the DOM class
  through `useSyncExternalStore` rather than mirroring it in state.
- The key never reaches the browser: `NVIDIA_API_KEY` has no `NEXT_PUBLIC_`
  prefix. `.env*` is gitignored; only `.env.example` (placeholder) is tracked.
- Model choice is automatic (`routeFor` in `src/lib/models.ts`). The API
  route rejects any model outside the allow-list.
- **The shell is one rail plus one column** (`.app-shell` in `globals.css`).
  The rail is icon-only; chat history lives in `.rail-panel`, which slides over
  the page and is toggled from the rail. Do not reintroduce a permanent second
  column. The composer is a single `.composer-card` rendered once by `Chat` and
  placed either inside `EmptyState` (empty chat) or in `.chat-dock` — two
  instances would fork the textarea state. Layout rules that beat a Tailwind
  utility (`.icon-button` vs `md:hidden`) need their own class; see
  `.topbar-menu`.

## Credentials

Two separate credentials, stored in two different places. Do not mix them up.

- **`NVIDIA_API_KEY`** — powers the app. Lives in `.env.local` (gitignored),
  read server-side only. This is what makes chat, vision and YouTube work.
  Get one at <https://build.nvidia.com>. `.env.example` holds the placeholder
  shape; never put a real key there or in any other tracked file.
- **GitHub access** — for pushing this repo. Two paths exist, and only one of
  them can write. **Use SSH.**
  - **SSH deploy key (works, use this).** Keypair at `~/.ssh/folio_deploy`
    (private) and `~/.ssh/folio_deploy.pub` (public); `~/.ssh/config` maps the
    host alias `github-folio` to it. The remote is
    `git@github-folio:bluntedknives/Folio.git`. Verify with
    `ssh -T git@github-folio`, which should greet `bluntedknives/Folio!`.
    `~/.ssh` is on the ephemeral overlay, so after a container reset the key
    must be regenerated and its public half re-registered on GitHub.
  - **Brokered HTTPS token (read-only for this repo).** It is *not* a
    `GITHUB_TOKEN` environment variable. The account token sits in
    `~/.openhands/git-credentials/github.token`, and git calls
    `~/.openhands/git-credential-helper`, which exchanges it for a short-lived
    installation token via `https://app.all-hands.dev/api/v1/webhooks/secrets`.
    That token authenticates correctly as `bluntedknives` and `git ls-remote`
    works, so it looks healthy — but it is a GitHub App installation token whose
    grant does not cover this repo, so **every write fails** with
    `403 Resource not accessible by integration`. Its `x-oauth-scopes` header is
    empty, which is the tell. Do not spend time on it; switch the remote to SSH.
    Exporting `GITHUB_TOKEN` does not affect `git push`; only `gh` reads that.
  - The remote is kept as SSH with an `origin-https` fallback. If a push 403s,
    check the remote before assuming the credential is bad: `git remote -v`.

**Persisting a credential across sessions.** Environment variables set in a
shell do not survive into the next conversation. To make one available every
time, save it as a workspace secret in the OpenHands UI — `Settings > Secrets >
Add a new secret`, name it exactly as the variable should appear (e.g.
`NVIDIA_API_KEY`), and it is exported into the shell for conversations started
after the save. The same panel is where an expired key gets replaced. Secrets
are matched by name anywhere in a bash command and their values are masked in
output, so reference them as `$NVIDIA_API_KEY` rather than pasting the literal.
Note this does not help the brokered GitHub credential above, which is
authorized through the GitHub connection rather than a secret.

**If a push is denied with `403 ... Permission to <owner>/<repo>.git denied`.**
Read access working while write fails means the GitHub connection was authorized
without write permission. `git ls-remote` succeeding is the tell. The brokered
integration token cannot administer the repo either, so registering a deploy key
through it fails with `403 Resource not accessible by integration`.

The working fix is an SSH **deploy key** with write access, which bypasses the
brokered connection entirely:

- The keypair lives at `~/.ssh/folio_deploy` with `~/.ssh/config` defining the
  `github-folio` alias. It is outside the repo, so it can never be committed.
  Regenerate with `ssh-keygen -t ed25519 -N "" -f ~/.ssh/folio_deploy` after a
  container reset, then re-register the public half.
- The remote is `git@github-folio:bluntedknives/Folio.git`.
- The public key must be added on GitHub as a deploy key **with "Allow write
  access" enabled**, otherwise the push still fails while reads succeed.
- `Permission denied (publickey)` means the key is offered correctly but is not
  authorized on GitHub yet. `ssh -v -T git@github-folio` shows the fingerprint
  being offered.

**Commit authorship must be the repo owner.** Vercel only deploys commits it can
attribute to a GitHub account. Commits authored as `openhands
<openhands@all-hands.dev>` are unlinked, so a deploy of such a commit is
skipped. Commit as:

```
bluntedknives <256161244+bluntedknives@users.noreply.github.com>
```

`~/.gitconfig` is on the ephemeral overlay, so set this per checkout with
`git config user.name/user.email` (persists on `/workspace`) and let
`setup-ssh.sh` restore the global copy after a reset. To fix history that is
already pushed, rewrite authorship over the unpushed range and force-push:

```
git filter-branch -f --env-filter 'export GIT_AUTHOR_NAME=...; ...' <base>..HEAD
git push --force-with-lease origin <branch>
```

Verify with `git log --format="%h %an"` and confirm the GitHub API reports a
linked author. The tree hash is unchanged by an authorship rewrite, so the code
itself is untouched.

**Never commit a credential.** `.env*` is gitignored and only `.env.example` is
tracked; keep it that way. Before pushing, confirm with
`git grep -nE "(nvapi-[A-Za-z0-9_-]{15,}|gh[pous]_[A-Za-z0-9]{20,}|github_pat_)"`
that nothing leaked into a tracked file.

## Deploying (Vercel)

Vercel builds **`main`**. A feature that exists only on a side branch is not
live, however green the preview is: video support was once complete and tested
on `feat/desmos-graphing` while `main` had no `youtube*.ts` at all, so the
deployed app answered a video question with an improvised monologue. Before
reporting a feature broken, confirm the code is on `main`:

```
git ls-tree -r --name-only origin/main | grep -iE "youtube"
```

**Vercel needs `NVIDIA_API_KEY` set in the project's environment variables.**
`.env.local` is gitignored and does not travel with the repo, so a fresh
deployment answers every request with `Server is missing NVIDIA_API_KEY`. Set
it under Project -> Settings -> Environment Variables for Production, Preview
and Development, then redeploy. This step is manual: it cannot be done from
here.

`main` has been a clean fast-forward of the feature branch (`git push origin
HEAD:main`); keep it that way rather than merging, so the two stay identical.

## Gotchas

- `next dev` rewrites the block at the top of this file. Commit it with your
  work so the tree stays clean.
- eslint rejects `setState` called synchronously in an effect
  (`react-hooks/set-state-in-effect`). Use `useSyncExternalStore` for external
  state such as the DOM.
- Graph curve colours come from `PALETTE` in `src/lib/graph/spec.ts`, which
  resolves `var(--g1..--g6)` so the same spec renders on both canvases.
- Graphs are drawn locally into SVG by `Graph.tsx` — no script, no API key, no
  network. The renderer imitates Desmos: minor and major gridlines, axes pinned
  to the origin or the nearest edge, arrowheads, italic axis names, and Desmos'
  own curve palette (`--g1..--g7`, reordered in `PALETTE`). Colours, paper and
  grid all resolve through CSS variables (`--graph-paper`, `--graph-grid`,
  `--graph-grid-minor`, `--graph-axis`) so both themes work from one code path.
  The Desmos API was removed deliberately: it cannot be embedded without a key
  (every script version 403s without one), so a "Desmos" button would have been
  either broken or dependent on a trial key.
- The `graph` fence tag is matched three ways in `Markdown.tsx`: as a normal
  language tag, nested inside another fence (`unwrapFence`), and on a line of
  its own (`detectTaglessSpec`). The last case needs the body to parse before
  it draws, so a plain snippet that starts with the word "graph" stays code.
  Keep that guard: without it, ordinary code renders as an empty plot.
- A user's question and their attachments are separate wire fields. In
  `toUpstream` the question is unshifted as its own text part even when the
  attachment notes already added one, so the model never sees an image with no
  question attached.
- Decks reuse the `graph` fence pattern. `src/lib/slides/spec.ts` parses a
  ```slides block (a forgiving line language, not JSON), `Deck.tsx` renders it
  with an editor, a presenter and exports, and `SlideView.tsx` draws one slide
  for both the canvas and the thumbnails. The `slides`/`deck` tags are matched
  the same three ways as `graph` in `Markdown.tsx`.
- Deck themes are fixed palettes set on `data-theme` and resolved to `--d-*`
  variables in `globals.css`. They are deliberately not app tokens: a slide is
  exported and projected, so its colours must not follow the reader's theme.
  The same five palettes are duplicated in `src/lib/slides/export.ts` for the
  PPTX and HTML exports, because those files have no CSS variables.
- Deck export is entirely client-side. PDF goes through the browser's print
  dialog (`printDeck`), HTML is one self-contained file, and PPTX is a real
  Office package built by a from-scratch ZIP writer in `export.ts` — text is
  written as editable text boxes, so it opens in PowerPoint, Keynote and Google
  Slides. There is no Office or ZIP dependency.
- The `pre` renderer in `Markdown.tsx` must stay a module-level component
  (`PreBlock`). React remounts a subtree whose element type changes identity, so
  a `pre` built inside the `Markdown` render would reset a deck's edits on every
  parent re-render. The deck's follow-up handler therefore travels through
  `AskContext` rather than a prop.
- Study mode (`StudyMode.tsx`) captures the screen with `getDisplayMedia` and
  floats the panel using Document Picture-in-Picture, which is what keeps it
  visible over another tab or app. The panel is rendered with `createPortal`
  into the PiP window's `document.body`, so React state stays in the main
  document while the DOM lives in the floating window. `copyStyles` clones the
  stylesheets across and a `MutationObserver` on `<html>` keeps the theme class
  in step, otherwise the floating window renders unstyled and light.
- Study mode is built as a media player, because that is the mental model the
  user asked for. The live screen sits on a 16:9 stage as the video, the answer
  plays out beneath it, revealed a character at a time, and the transport has a
  single Answer button, elapsed time and full screen. There is no pause: reading
  is driven by the button, so the answer never advances on its own. The stage
  shows the same frame the model is given, so what is on screen is exactly what
  is read. Nothing is written to storage, so the transcript is gone when the
  panel closes.
- Pause holds both halves: the reader stops sampling and the reveal stops
  advancing. Resuming reads the screen immediately if it moved while paused,
  rather than waiting for the next sample, so unpausing captures whatever is on
  screen at that moment.
- Study mode reads on demand, not automatically: sharing a screen shows the
  live picture, and the Answer button captures whatever is on screen and sends
  it. The ask box is the same path with a typed question, and passes `explicit`
  so it runs even while another answer streams and never falls back to the
  default prompt. Without that flag the ask box silently sent "Read this and
  solve the question on screen." instead of what was typed.
- Expanded study mode bounds the stage by height (`46vh`), not just width. A
  16:9 box sized by width is taller than a wide viewport, so the transport and
  the answer were pushed below the fold and the expanded player looked like a
  black screen with only the header showing.
- Chat persistence has two rules that are easy to regress. A sent message is
  written immediately, not on the debounce: reloading within the first second
  after sending used to lose the question entirely. And hydrate must not
  overwrite a conversation the user has already started, or typing before the
  store is ready is silently replaced by the most recent stored chat.
- In-flight requests are tracked in a `Set` rather than a single ref. One ref
  means a second request clears the first one's handle, so aborting on close
  leaves the other stream running and the busy flag is cleared too early.
- The panel is a `position: fixed` card, so it sits on top of the shared screen
  and the model can read the card instead of the assignment. Two escapes: the
  minimize control collapses it to a header-only pill, and "Float on top" moves
  it into a Document Picture-in-Picture window, which is a separate OS window
  and so never appears in a screen capture of the page.
- Captured frames are geometrically complete. Verified by painting marker blocks
  in all four corners of a 1440x1200 source and sampling the corners of the
  bytes actually sent upstream: all four arrive, full size, correct aspect. If a
  capture ever looks cropped, check the thumbnail: `object-fit: cover` on a
  4:3 box crops the sides of a wide frame. It uses `contain` for that reason.
- A PiP window's document is separate: anything the panel renders must be inside
  the portal, and a stylesheet copy plus a MutationObserver on `<html>` keeps the
  theme class in step. In headless Chromium the PiP window opens but is not
  composited.
- History lives in IndexedDB, not localStorage, because a browser extension's
  content script shares the page's localStorage and can read it. The object
  store is keyed by `id`, so the payload rides in a `data` field: putting the
  encoded string in directly fails with a DataError, since a string has no `id`
  property. Legacy localStorage records are always swept on hydrate and moved
  across, and a record already in IndexedDB wins so a re-run cannot clobber it.
- **Reasoning is off unless the model is the deep one.** `thinkingFor` in
  `src/lib/models.ts` decides from the model's `tier`, and the API route passes
  it as `chat_template_kwargs.enable_thinking`. Leaving it on for every call is
  the main cause of "it takes too long to think": on this account it took a
  conceptual question from 1.2s to 5.3s and a calculus problem from 2.1s to
  7.0s, for the same answer. The decision hangs off the model, not the route, so
  the vision override in the route keeps the right setting too.
- **YouTube is described, not watched.** `src/lib/youtube-server.ts` reads what
  answers a plain request: oEmbed for the title and channel, the watch page's
  `ytInitialData` for description/duration/publish date, and four distinct
  stills (`maxresdefault`, `hq1..hq3`). The transcript is not available: every
  caption route (`timedtext`, InnerTube `get_transcript`, the player's
  `captionTracks`) is refused for a datacenter IP, and the public mirrors are
  blocked or need a token. So the model is told plainly that it has no audio and
  no transcript, and the prompt requires it to say so rather than invent spoken
  content. Do not add a "transcript" field without verifying one is reachable —
  a fabricated transcript is worse than an honest "I can only see the frames".
- `ytInitialData` must be extracted with the brace matcher in
  `youtube-server.ts`, not a regex. The blob has nested objects and escaped
  quotes, so a regex grabs a truncated prefix and `JSON.parse` throws.
- The video id is the only thing that travels with a conversation. The client
  sends it (from the newest user turn, `latestVideoId`), and the server re-reads
  the video per turn, so no metadata is stored and a title cannot go stale. A
  follow-up that does not repeat the link still finds the video. Frames are
  attached to the last user turn only.
- A video carries images, so the route must be corrected to the vision model
  when the text-based choice cannot see. The check is
  `getModel(...)?.vision` in `src/app/api/chat/route.ts`; without it the image
  parts go to a text-only model and the whole request is rejected.
- **An attached clip is watched; a YouTube link is only described.** These are
  two different paths and must not be conflated. A clip the student attaches
  goes to the API as a `video_url` data URL and the model sees the motion and
  hears the soundtrack. A YouTube link has no such path (see above). Only the
  omni and vision models accept a `video_url`; the other two answer a
  multimodal request with "multimodal processing is not enabled", so
  `ModelInfo.video` gates it in `src/lib/validation.ts` and `routeFor` picks
  `media` for any turn with a clip.
- **The API accepts one video per request and refuses video plus audio.** The
  client sends one, and `toUpstream` keeps the video on the newest turn that
  carries one and strips it from older turns, so a chat with two clips does not
  fail every later turn. A turn that carries its own audio clip drops the video
  instead, since that turn is about the recording. Both rules are enforced in
  the route, not just the client, so a crafted request cannot trip them.
- **Clip metadata is blanked in place, not re-encoded.** `src/lib/video.ts`
  renames MP4/MOV `udta`/`meta`/`uuid`/`ilst` to `free` and zeroes the payload,
  and replaces WebM `Tags` and the `Title`/`MuxingApp`/`WritingApp` children of
  `Info` with same-length `Void` elements. Length is preserved so `stco`/`co64`
  and `Cues` offsets stay valid and the file still decodes. Do not "clean this
  up" with a re-encode: browser transcoding was measured and rejected, because
  MediaRecorder's streaming output (no duration, no cue table) is refused by
  the API's content screen with a 422.
- A `video_url` part is a data URL of the whole file, so it is large. The
  attachment is only written to IndexedDB on send, never on attach, and the
  cap is 16 MB (`MAX_VIDEO_BYTES`) because base64 adds a third on top. A
  follow-up question about a clip still sends the clip, so `hasVideo` in the
  route is read from the messages rather than from the newest-turn flag, and
  search is skipped for any turn whose conversation carries a clip.
- The system prompt's length contract is load-bearing. "Be shorter than you
  think you should" did not stop a one-line question getting an essay; naming
  the bands (one-liner, normal, explicit essay) and adding a final
  delete-anything-that-is-not-the-answer pass did. Keep the concrete examples.
- Reading a linked page reuses the video path's shape: the URL is the only
  thing that travels, the server fetches it per turn, and nothing is stored.
  Search is skipped when a page is linked, because the page is the source.
- A search result's `host` and `site` are derived from the result URL in
  `domain.ts`, never copied from the engine's display string. DuckDuckGo's HTML
  endpoint returns redirect links, so the parser unwraps `uddg=` to the real
  destination first and drops a result that does not unwrap (its host would be
  the engine itself). The display string is only a cross-check, because a label
  that disagrees with its link is worse than no label. Results are capped at two
  per registrable domain, falling back to the uncapped list when that leaves
  fewer than four, so one site cannot fill the panel.
- A citation in an answer becomes an inline chip in `Markdown.tsx`, which
  handles all three ways a model cites: a bare `[n]` marker (rewritten to a
  sentinel code span), a Markdown link, and a pasted URL (GFM autolinks it). The
  chip scrolls to its row in the sources panel instead of opening the site, so
  the title and snippet are read first. The badge is a monogram, never a
  favicon: fetching one would tell the site's server that this chat happened,
  which is what the app promises not to do.
- `page-server.ts` refuses a URL unless it is http(s) on port 80/443, resolves
  to public addresses only, and every redirect hop is re-checked. The private
  and link-local ranges are refused in both IP versions; the link-local block
  is what stops a fetch from reaching the cloud metadata address. Redirects are
  followed by hand, so a public URL cannot bounce the fetch inward. There is a
  residual DNS-rebinding window between the address check and the request; it
  is noted in the module rather than pretended away.
- Study mode's stage went black when floated on top because portalling the
  panel into the picture-in-picture document adopts the `<video>` into that
  document, which detaches its stream: the element returns paused with a
  zero-sized frame, and `grabFrame` then reads a `videoWidth` of 0. Any panel
  that moves between documents must re-attach the stream afterwards. Do not
  portal a live `<video>` without this.
- Screen-change detection compares a 64x64 greyscale fingerprint and counts
  changed cells, not the mean difference. On ink on white the mean is useless:
  two different questions measured 0.0024 apart at 16x16, under a 0.06
  threshold, so nothing would ever have triggered. The count separates a moving
  cursor (0.0020) from replaced questions (0.0088). Calibrate with
  `signatureDistance` against a real page before changing `SIGNATURE_EDGE` or
  the thresholds in `StudyMode.tsx`; the numbers are measurements, not guesses.
- Study mode's audio is the shared surface's track, recorded per question and
  sent as a clip. `getDisplayMedia` only offers it for a tab or the whole
  screen, and only Chromium, so a missing track is normal and is surfaced in
  the UI rather than treated as an error.
- Image generation is not available on this account. All 33 models are text,
  vision or audio, and `/v1/images/generations` returns 404. Do not build a
  feature that assumes it; re-check before promising it.
- The legal pages (`/terms`, `/privacy`) are statically prerendered and carry
  no scripts. Their wording lives in `src/lib/legal.ts` so it can be reviewed
  apart from its presentation, and it deliberately describes what the code
  actually does: history in IndexedDB only, images re-encoded to drop EXIF, the
  API key server-side, content forwarded to the model provider. Do not edit the
  policies into stronger privacy claims than the code supports, and do not
  describe them as legal advice. `LEGAL.operator`, `LEGAL.jurisdiction` and
  `LEGAL.contact` are placeholders that must be replaced before launch.
- The legal pages are the only routes that scroll; the chat screen still does
  not. They reuse the app's tokens so following a link does not feel like
  leaving the product. `app/not-found.tsx` shares their shell.
- Web search is three engines asked in parallel, then the pages are read.
  DuckDuckGo's HTML endpoint is challenged from a datacenter address often
  enough that it is not dependable; the lite endpoint is challenged separately,
  so it is tried second. Bing's RSS endpoint is not challenged but weights the
  first query word so heavily that it is only useful for a keyword query, which
  is why `engineQuery` strips the interrogative before asking it. Wikipedia's
  `list=search` (full text) beats `generator=search` (titles) by a wide margin:
  the generator returned the election in Maine for "who won the 2024 election".
  Results are gated on covering at least half the question's words, because an
  engine that half-understood the question answers with junk that reads as
  confidently as the real thing. `passages.ts` then picks the paragraphs that
  match the question; the model is told which results were read and which are
  only snippets. Verify search changes with `?q=` against a throwaway route or
  by decoding the `X-Folio-Sources` header, not by reading the answer text.
- Images ride alongside web search and are found in three places: the lead
  image of the top Wikipedia articles, a Commons file search (`filetype:bitmap|
  drawing`, because a diagram is almost always an SVG and its thumbnail is a
  PNG), and Openverse for CC-licensed photographs. The lead image is what makes
  "who won the 2024 election" show the election rather than a file called
  `DSC_0042.jpg`, so it goes first. Every hit carries author and licence: an
  openly licensed image without credit cannot be reused, which is the whole
  point of using licensed sources. The images travel on `X-Folio-Images`, not in
  the body, because the body is the model's SSE stream; the payload is kept lean
  (no pixel sizes) since it shares a header budget with `X-Folio-Sources`.
  The model is told the titles and that it cannot see them, because a model that
  knows images exist will otherwise describe them.
- Money and maths share the dollar sign, and remark-math pairs any two on a
  line: a paragraph of prices became one formula, KaTeX refused it, and the
  sentence disappeared into a red error ("$7,000/month. Option 1 uses a $600k"
  rendered as "7,000/month.Option1uses60700k"). `protectCurrency` in
  `Markdown.tsx` escapes a `$` that introduces an amount unless what follows the
  number carries on like maths, so `$5x + 3$` and `$2^{10}$` still render while
  `$7,000/month` stays prose. Anything added to the render pipeline goes after
  that guard, not before it.
- `engineQuery` in `search.ts` strips the shape a student asked for as well as
  the interrogative: "compare mitosis and meiosis in a table" was matching
  compare.com and gsmarena, because "compare" was the only word the engine
  weighted. It becomes "mitosis vs meiosis", which is how those pages are
  titled.
- Two live complaints traced to the provider and to routing, not to the UI.
  NVIDIA's media safety screen fails closed: while it is down, every request
  carrying a picture answers `503 content safety screening is temporarily
  unavailable` and text is untouched, so the failure looks like a bad request.
  The route retries a media request once and then says the picture could not be
  read rather than "server error", because the student's photo is fine.
- Routing to `nvidia/nemotron-3-ultra-550b-a55b` was the "it thinks too long"
  bug: 22s on a question the 120B answers in 3.4s. `DEEP_MODEL_ID` is the 120B
  now, Ultra stays in the catalogue but is never routed to, and
  `thinkingFor()` is false everywhere (chain-of-thought added ~50% to every
  answer and repeated what the answer already said).
- The Folio deploy key lives in `/workspace/.secrets/folio_deploy` and survives
  container resets; `~/.ssh` and the `ssh` binary do not. After a reset run
  `sh /workspace/.secrets/setup-ssh.sh` instead of generating a new key: the
  one on the repo is the one that is authorised.
- Pictures now have a way through the provider outage. No model on this
  account can take an image while the media safety screen is down (tested
  gemma-3-12b/4b and cosmos-reason2: 404 for this account; inkling and minimax:
  the same 503), so the route OCRs the attachment itself with tesseract.js and
  re-asks a text model. `src/lib/ocr.ts` keeps one worker per instance, caches
  the 5MB trained data in `/tmp` (the project dir is read-only on Vercel), and
  is imported lazily so text turns never load it. OCR gets words only, so the
  prompt tells the model it has no diagram and to say it read the text.
