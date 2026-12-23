import { createRequire } from "node:module";
import { resolve } from "node:path";
import { Worker } from "node:worker_threads";

type Decoded = { width: number; height: number; data: Uint8ClampedArray };
type DecodeResult = { image?: Decoded; error?: string };

// The text is fixed by the application. File bytes and policy limits pass
// through structured clone, never into the code or a shell command.
const workerProgram = `
const { parentPort, workerData } = require("node:worker_threads");
(async () => {
  const decode = require(workerData.decoder);
  const images = await decode.all({ buffer: workerData.source });
  try {
    const first = images[0];
    if (images.length !== 1 || !first || first.width < 16 || first.height < 16 ||
        first.width * first.height > workerData.maxPixels) {
      parentPort.postMessage({ error: "Image dimensions or number of frames are unsupported." });
      return;
    }
    const image = await first.decode();
    parentPort.postMessage({ image }, [image.data.buffer]);
  } finally {
    images.dispose();
  }
})().catch(() => parentPort.postMessage({ error: "HEIC/HEIF image content could not be decoded." }));
`;

export function decodeHeicInWorker(source: Buffer, maxPixels: number, timeoutMs: number) {
  const decoder = createRequire(resolve("package.json")).resolve("heic-decode");
  return new Promise<Decoded>((resolveResult, reject) => {
    const worker = new Worker(workerProgram, {
      eval: true,
      execArgv: [],
      workerData: { decoder, source, maxPixels },
      resourceLimits: { maxOldGenerationSizeMb: 128, maxYoungGenerationSizeMb: 32 },
    });
    const timer = setTimeout(() => {
      void worker.terminate();
      reject(new Error("HEIC decoding timed out. Try a smaller photo."));
    }, timeoutMs);
    worker.once("message", (result: DecodeResult) => {
      clearTimeout(timer);
      if (result.image) resolveResult(result.image);
      else reject(new Error(result.error || "HEIC/HEIF image content could not be decoded."));
    });
    worker.once("error", () => {
      clearTimeout(timer);
      reject(new Error("The HEIC decoder could not complete this photo."));
    });
    worker.once("exit", () => {
      clearTimeout(timer);
      reject(new Error("The HEIC decoder stopped unexpectedly."));
    });
  });
}
