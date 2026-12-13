import { createHash } from "node:crypto";
import { BufferSource, Input, MP4, WEBM } from "mediabunny";
import { InvalidEnquiry } from "./validateEnquiry.js";

export const MAX_CLIP_BYTES = 5 * 1024 * 1024;

const ALLOWED_CODECS = new Map([
  [WEBM, { codec: "opus", type: "audio/webm" }],
  [MP4, { codec: "aac", type: "audio/mp4" }],
]);

export async function inspectVoiceClip(bytes) {
  if (bytes.length === 0 || bytes.length > MAX_CLIP_BYTES) {
    throw new InvalidEnquiry({ voiceClip: "The voice clip must be smaller than 5 MB." });
  }
  const input = new Input({ formats: [...ALLOWED_CODECS.keys()], source: new BufferSource(bytes) });
  try {
    const format = ALLOWED_CODECS.get(await input.getFormat());
    const tracks = await input.getTracks();
    const track = tracks[0];
    if (!format || tracks.length !== 1 || !track.isAudioTrack() || await track.getCodec() !== format.codec) {
      throw new Error("Unsupported recording");
    }
    const start = await track.getFirstTimestampOrNull();
    const end = await track.computeDurationOrNull({ skipLiveWait: true });
    const durationMs = Math.ceil((end - Math.min(start, 0)) * 1000);
    if (start === null || end === null || !Number.isFinite(durationMs) || durationMs <= 0 || durationMs > 60_000) {
      throw new Error("Invalid recording duration");
    }
    return { durationMs, contentType: format.type, sizeBytes: bytes.length };
  } catch {
    throw new InvalidEnquiry({ voiceClip: "Record a supported voice clip of up to 60 seconds." });
  } finally {
    input.dispose();
  }
}

export async function stageVoiceClip(bucket, enquiryId, bytes) {
  const details = await inspectVoiceClip(bytes);
  const objectPath = `talk_to_us_enquiries/${enquiryId}/recording`;
  const file = bucket.file(objectPath);
  await file.save(bytes, {
    resumable: false,
    validation: "crc32c",
    preconditionOpts: { ifGenerationMatch: 0 },
    metadata: { contentType: details.contentType, cacheControl: "private, no-store" },
  });
  const [metadata] = await file.getMetadata();
  if (!metadata.generation || Number(metadata.size) !== details.sizeBytes) {
    throw new Error("Voice clip upload was not verified.");
  }
  const generation = String(metadata.generation);
  return {
    sha256: createHash("sha256").update(bytes).digest("hex"),
    reference: { objectPath, generation, ...details },
  };
}
