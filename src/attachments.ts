import { getDocument, GlobalWorkerOptions } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

GlobalWorkerOptions.workerSrc = workerUrl;

export const LIMIT = 8000; // characters, so a file fits in the model's context
export const TYPES =
  "pdf txt md csv json log js ts tsx jsx py rs html css bat c cpp java cs xml yml yaml toml ini".split(" ");

async function pdfText(data: ArrayBuffer) {
  const task = getDocument({ data: new Uint8Array(data) });
  try {
    const pdf = await task.promise;
    let text = "";
    // Stops reading pages once there is more than can be attached
    for (let n = 1; n <= pdf.numPages && text.length <= LIMIT; n++) {
      const content = await (await pdf.getPage(n)).getTextContent();
      text += content.items.map((i) => ("str" in i ? i.str + (i.hasEOL ? "\n" : "") : "")).join("") + "\n";
    }
    return text.trim();
  } finally {
    await task.destroy();
  }
}

export async function readAttachment(name: string, data: ArrayBuffer) {
  const type = name.split(".").pop()!.toLowerCase();
  if (!TYPES.includes(type)) throw new Error(`${name} is not a supported file type`);
  const text = type === "pdf" ? await pdfText(data) : new TextDecoder().decode(data);
  if (type === "pdf" && !text) throw new Error(`${name} has no readable text. It may be a scan or pictures only`);
  if (text.includes("\0")) throw new Error(`${name} is not a text file`);
  return {
    file: { name, text: text.slice(0, LIMIT) },
    note: text.length > LIMIT ? `${name} is long, so only the first ${LIMIT} characters are attached` : "",
  };
}
