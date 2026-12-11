import { readChatRequest } from "@/lib/validation";
import { SYSTEM_PROMPT, getModel, routeFor, thinkingFor } from "@/lib/models";
import { formatSources, publicSources, search, shouldSearch } from "@/lib/search";
import { formatImages, publicImages, searchImages, wantsImages, type FoundImage } from "@/lib/images";
import { formatUnreadableVideo, formatVideo, loadVideo } from "@/lib/youtube-server";
import { formatPages, loadPages } from "@/lib/page-server";
import { latestVideoId } from "@/lib/youtube";
import { latestWebLinks } from "@/lib/urls";
import { readText } from "@/lib/ocr";
import type { Source, WireMessage, WirePart } from "@/lib/types";

export const maxDuration = 120;

const UPSTREAM_TIMEOUT_MS = 115_000;

export async function POST(request: Request) {
  const parsed = await readChatRequest(request);
  if (!parsed.ok) return parsed.response;

  const apiKey = process.env.NVIDIA_API_KEY;
  if (!apiKey) {
    return Response.json(
      { error: "Server is missing NVIDIA_API_KEY. Add it to .env.local and restart." },
      { status: 500 },
    );
  }

  // A video in the conversation is re-read here rather than stored with the
  // chat, so the prompt always carries the current title and description.
  const videoId = parsed.body.videoId ?? latestVideoId(parsed.body.messages);
  const video = videoId ? await loadVideo(videoId) : null;

  // Any other web link in the conversation is fetched and its readable text is
  // folded into the prompt, so a question about a page is answered from the
  // page rather than from memory. The links are read from the messages rather
  // than from the client, so the same validation applies to both.
  const links = videoId
    ? []
    : latestWebLinks(parsed.body.messages.map((m) => ({ role: m.role, content: m.content })));
  const pages = links.length ? await loadPages(links.map((l) => l.url)) : [];

  // The client reports media on the newest turn only, but a clip carries into
  // the follow-up turn that asks about it, so presence is read from the
  // messages that will actually be sent rather than from the newest-turn flags.
  // Routing and the search gate both depend on this being right: a follow-up
  // about a clip must not lose the clip, and must not go looking on the web.
  const latestParts = parsed.body.messages[parsed.body.messages.length - 1]?.parts ?? [];
  const anyVideo = parsed.body.messages.some((m) =>
    (m.parts ?? []).some((p) => p.type === "video_url"),
  );
  const hasVideo = anyVideo;
  const hasAudio = latestParts.some((p) => p.type === "input_audio");
  const hasImages =
    latestParts.some((p) => p.type === "image_url") || (video?.frames.length ?? 0) > 0;

  // Search runs on the server, before the model call, so the results can be
  // folded into the system prompt. A failure here just means no web context.
  // A video question is answered from the video, so search is skipped: the
  // question is usually "what is this" and the open web has nothing to add.
  // A linked page is skipped for the same reason: its own text is the source.
  // An attached clip is skipped too, for the same reason again: the student is
  // asking about the clip they handed over, not about its topic.
  const query = parsed.body.query ?? "";
  // A question that asks to be shown something is worth searching even when it
  // has none of the usual "who/what/when" markers, because the answer is the
  // picture: "show me a diagram of the water cycle".
  const lookUp = Boolean(query) && !videoId && !anyVideo && pages.length === 0;
  const searching = lookUp && (shouldSearch(query) || wantsImages(query));

  // Images are fetched alongside the results rather than after them: the two
  // sources are independent, and a turn that waits for both in sequence pays
  // for the slower one twice.
  const [sources, images] = await Promise.all([
    searching ? search(query) : Promise.resolve([] as Source[]),
    searching ? searchImages(query) : Promise.resolve([]),
  ]);

  // A linked video that could not be read still has to be acknowledged, or the
  // model answers as if no video were mentioned.
  const videoBlock = video
    ? formatVideo(video)
    : videoId
      ? formatUnreadableVideo(videoId)
      : "";

  // The same for a page: a link that could not be fetched is still a link the
  // student gave, and the model must not answer as if nothing were attached.
  const pageBlock = pages.length
    ? formatPages(pages)
    : links.length
      ? `A web page was linked but could not be read: ${links.map((l) => l.url).join(", ")}. Say in one short line that you could not read it, and offer to help if the student pastes the text.`
      : "";

  const extras = [
    sources.length ? formatSources(sources) : "",
    formatImages(images),
    videoBlock,
    pageBlock,
  ]
    .filter(Boolean)
    .join("\n\n");
  const systemPrompt = extras ? `${SYSTEM_PROMPT}\n\n${extras}` : SYSTEM_PROMPT;

  // Frames are attached to the newest turn, which is what the model is being
  // asked about. Older turns keep only their text.
  const messages = toUpstream(parsed.body.messages, video?.frames ?? []);

  // A video carries images, and only the multimodal model can see them. The
  // route was chosen from the text alone, so it is corrected here rather than
  // sending an image part to a model that will reject the whole request.
  const decision = routeFor({ hasImages, hasAudio, hasVideo, prompt: parsed.body.query });
  const routed = getModel(parsed.body.model);
  const canSee = (routed?.vision ?? false) || !hasImages;
  const canWatch = (routed?.video ?? false) || !hasVideo;
  const model = canSee && canWatch ? parsed.body.model : decision.model;

  const baseUrl = (process.env.NVIDIA_BASE_URL ?? "https://integrate.api.nvidia.com/v1").replace(
    /\/+$/,
    "",
  );

  const payload = JSON.stringify({
    model,
    messages: [{ role: "system", content: systemPrompt }, ...messages],
    stream: true,
    temperature: 0.6,
    top_p: 0.95,
    // Reasoning models spend most of the budget on chain-of-thought before
    // the answer starts, so the ceiling has to cover both.
    max_tokens: 16384,
    chat_template_kwargs: { enable_thinking: thinkingFor() },
    // A video's soundtrack is heard by default on the omni model, which is
    // what lets it answer a question that is spoken rather than written.
    ...(parsed.body.hasVideo && getModel(model)?.audio
      ? { mm_processor_kwargs: { use_audio_in_video: true } }
      : {}),
  });

  const hasMedia = hasImages || hasAudio || hasVideo;
  let upstream = await callUpstream(baseUrl, apiKey, payload, request.signal);

  // The media safety screen fails closed: while it is down, every request
  // carrying a picture answers 503 "content safety screening is temporarily
  // unavailable" and text is unaffected. "Temporarily" is worth believing once,
  // since the alternative is a student re-sending a photo that was never at
  // fault.
  if (upstream.status === 503 && hasMedia) {
    await new Promise((resolve) => setTimeout(resolve, 700));
    upstream = await callUpstream(baseUrl, apiKey, payload, request.signal);
  }

  if (!upstream.ok || !upstream.body) {
    const detail = await safeText(upstream);

    // Still down, and the picture is the only thing the screen objects to. The
    // words on it are not, so read them here and ask a text model the same
    // question: a worksheet photo is worth more than an error, even without
    // the diagram that came with it.
    if (hasImages && /content safety screening/i.test(detail)) {
      const read = await readPictures(parsed.body.messages);
      if (read) {
        const retry = await callUpstream(
          baseUrl,
          apiKey,
          JSON.stringify({
            model: routeFor({ hasImages: false, hasAudio: false, prompt: query }).model,
            messages: [
              { role: "system", content: `${systemPrompt}\n\n${ocrPrompt(read)}` },
              ...withoutImages(messages),
            ],
            stream: true,
            temperature: 0.6,
            top_p: 0.95,
            max_tokens: 16384,
            chat_template_kwargs: { enable_thinking: thinkingFor() },
          }),
          request.signal,
        );

        if (retry.ok && retry.body) return stream(retry, sources, images);
        return upstreamError(retry.status, await safeText(retry), hasMedia);
      }
    }

    return upstreamError(upstream.status, detail, hasMedia);
  }

  return stream(upstream, sources, images);
}

function stream(upstream: Response, sources: Source[], images: FoundImage[]): Response {
  return new Response(upstream.body, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
      // The client reads these to show where the answer came from.
      "X-Folio-Sources": encodeURIComponent(JSON.stringify(publicSources(sources))),
      "X-Folio-Images": encodeURIComponent(JSON.stringify(publicImages(images))),
    },
  });
}

/**
 * The pictures in the newest turn, as text. Only the newest turn: the question
 * being asked is about the picture just sent, and an older one is answered by
 * its own reply.
 */
async function readPictures(messages: WireMessage[]): Promise<string> {
  const newest = [...messages].reverse().find((m) => m.role === "user");
  const urls = (newest?.parts ?? [])
    .flatMap((p) => (p.type === "image_url" ? [p.image_url.url] : []))
    .slice(0, 3);

  const pages: string[] = [];
  for (const url of urls) {
    const text = await readText(url);
    if (text) pages.push(text);
  }
  return pages.join("\n\n").slice(0, 12_000);
}

function ocrPrompt(text: string): string {
  return `The student attached a picture. It could not be looked at right now, so the text below was read out of it by OCR instead. That text is your only view of the picture: no diagram, drawing, graph or handwriting shape survived, so do not describe one.

Start your answer with one short line saying you read the text from the picture rather than the picture itself. Then help with what is there. If the text looks cut off or garbled, say which part you could not make out rather than guessing.

Text read from the picture:
${text}`;
}

/** The same conversation with the pictures taken out, for the text-only retry. */
function withoutImages(messages: ReturnType<typeof toUpstream>) {
  return messages.map((m) => {
    if (!Array.isArray(m.content)) return m;
    const parts = m.content.filter((p) => p.type !== "image_url");
    return parts.length ? { ...m, content: parts } : { role: m.role, content: "(the attached picture)" };
  });
}

/**
 * Expands our wire format into the OpenAI-style content parts NVIDIA expects.
 * A message with parts becomes an array; one without stays a plain string.
 *
 * `frames` are appended to the last user turn only: they are what the question
 * is about, and repeating them on every turn would multiply the prompt size
 * for no gain.
 *
 * A video is kept only on the newest turn that carries one, and dropped from
 * every older turn. The API accepts at most one video per request, so a chat
 * that has had two clips attached would otherwise fail every later turn. The
 * newest one stays so a follow-up question about the clip just sent still has
 * it; the older clip's note text stays, so the model still knows it existed.
 *
 * Video and audio may not share a request either. Audio is only ever attached
 * to the newest turn, so when that turn has audio the video is dropped instead:
 * the student just handed over a recording, and that is the thing to answer.
 */
function toUpstream(messages: WireMessage[], frames: string[]) {
  let lastUser = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === "user") {
      lastUser = i;
      break;
    }
  }

  const latestHasAudio = (messages[lastUser]?.parts ?? []).some((p) => p.type === "input_audio");

  let newestVideo = -1;
  if (!latestHasAudio) {
    for (let i = messages.length - 1; i >= 0; i--) {
      if ((messages[i].parts ?? []).some((p) => p.type === "video_url")) {
        newestVideo = i;
        break;
      }
    }
  }

  return messages.map((m, i) => {
    let parts: WirePart[] = [...(m.parts ?? [])];
    if (i !== newestVideo) {
      parts = parts.filter((p) => p.type !== "video_url");
    }
    if (frames.length && i === lastUser) {
      for (const url of frames) parts.push({ type: "image_url", image_url: { url } });
    }

    if (!parts.length) return { role: m.role, content: m.content };

    // The user's own words always ride along, even when the attachment notes
    // added their own text part. Dropping them here left the model looking at
    // an image with no question.
    if (m.content.trim()) {
      parts.unshift({ type: "text", text: m.content });
    } else if (!parts.some((p) => p.type === "text")) {
      parts.unshift({ type: "text", text: "Read this and help me with the assignment." });
    }
    return { role: m.role, content: parts };
  });
}

function callUpstream(
  baseUrl: string,
  apiKey: string,
  payload: string,
  signal: AbortSignal,
): Promise<Response> {
  return fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "text/event-stream",
      Authorization: `Bearer ${apiKey}`,
    },
    body: payload,
    signal: AbortSignal.any([signal, AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)]),
  });
}

async function safeText(res: Response): Promise<string> {
  try {
    return await res.text();
  } catch {
    return "";
  }
}

function upstreamError(status: number, body: string, hasMedia: boolean): Response {
  const detail = extractDetail(body);
  // The provider's picture screen fails closed rather than open, so a downed
  // screen looks exactly like a bad request. Say which it is: the student's
  // photo is fine and re-uploading it will not help.
  const screening = /content safety screening/i.test(body) || /content safety screening/i.test(detail);
  const friendly =
    screening && hasMedia
      ? "NVIDIA cannot check pictures right now, so the image could not be read. The file is fine: try again in a few minutes, or type out what it shows and I will work from that."
      : status === 401 || status === 403
        ? "The NVIDIA API key was rejected. Check NVIDIA_API_KEY in .env.local."
        : status === 404
          ? "That model is not available on this account. Pick another model."
          : status === 429
            ? "Rate limited by NVIDIA. Wait a moment and try again."
            : status >= 500
              ? hasMedia
                ? "NVIDIA returned a server error while reading the picture. Try again in a moment."
                : "NVIDIA returned a server error. Try again in a moment."
              : detail || "The model request failed.";

  return Response.json({ error: friendly, upstream: detail || undefined }, { status });
}

function extractDetail(body: string): string {
  if (!body) return "";
  try {
    const parsed = JSON.parse(body) as { detail?: unknown; error?: unknown; message?: unknown };
    // NVIDIA nests the reason one level down: {"error":{"message":"..."}}.
    const nested =
      parsed.error && typeof parsed.error === "object"
        ? (parsed.error as { message?: unknown }).message
        : undefined;
    for (const value of [parsed.detail, nested, parsed.error, parsed.message]) {
      if (typeof value === "string" && value.trim()) return value.trim().slice(0, 300);
    }
  } catch {
    /* not JSON */
  }
  return body.slice(0, 300);
}
