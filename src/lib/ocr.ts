import type { Worker } from "tesseract.js";

/**
 * Reads the text out of a picture on the server.
 *
 * This exists for one failure: the vision model is the only thing that can look
 * at a picture, and the provider's media safety screen fails closed, so while
 * it is down every request carrying an image is rejected and text is fine. OCR
 * is the way through — the words on a worksheet are the part the model needs,
 * and they can be read without the picture ever reaching the vision model.
 *
 * It is deliberately not on the normal path: OCR costs seconds and cannot see
 * a diagram, a graph or a hand-drawn structure, which is what the vision model
 * is for. It runs only after the vision call has already failed.
 */

const BUDGET_MS = 25_000;
const MAX_CHARS = 12_000;

let worker: Promise<Worker> | null = null;

/**
 * One worker per instance: loading it costs more than the recognition, and the
 * module is imported lazily so a turn without a picture never pays for it.
 */
function getWorker(): Promise<Worker> {
  // The trained data is ~5MB and is written to disk on first use. The project
  // directory is read-only on a serverless host, so it goes to /tmp, where the
  // next request in the same instance finds it again.
  worker ??= import("tesseract.js")
    .then(({ OEM, createWorker }) => createWorker("eng", OEM.LSTM_ONLY, { cachePath: "/tmp" }))
    .catch((err: unknown) => {
      worker = null;
      throw err;
    });
  return worker;
}

function decode(dataUrl: string): Buffer {
  const comma = dataUrl.indexOf(",");
  return Buffer.from(comma === -1 ? dataUrl : dataUrl.slice(comma + 1), "base64");
}

/**
 * The text in one image, or "" when there is none or it could not be read.
 * Never throws: a picture the OCR cannot handle is a picture that has no text,
 * and the caller says so instead of failing the turn.
 */
export async function readText(dataUrl: string): Promise<string> {
  const recognition = (async () => {
    const active = await getWorker();
    const { data } = await active.recognize(decode(dataUrl));
    return tidy(data.text);
  })().catch(() => "");

  return Promise.race([recognition, new Promise<string>((resolve) => setTimeout(() => resolve(""), BUDGET_MS))]);
}

/**
 * OCR output keeps the page layout as runs of spaces and blank lines, which
 * reads as noise to a model. Words are all that matter here.
 */
function tidy(text: string): string {
  return text
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, MAX_CHARS);
}
