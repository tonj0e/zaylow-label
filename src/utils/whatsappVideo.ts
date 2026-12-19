import { ALL_FORMATS, BlobSource, BufferTarget, Conversion, Input, Mp4OutputFormat, Output, canEncodeVideo } from 'mediabunny';

/** WhatsApp takes a video up to 16 MB; bigger ones are sent as a file by the sending service. */
const LIMIT_BYTES = 15.5 * 1024 * 1024;

/**
 * The phone records a "fragmented" MP4 (brand iso5/hlsf, full-range colour). WhatsApp refuses that
 * ("Media file scrutiny failed"). This writes a normal MP4 (H.264 + AAC, standard colour) that fits 16 MB.
 * Videos already over the limit are returned as they are: they go to the customer as a file.
 * If the conversion fails, the original is returned so sending still works.
 */
export async function prepareVideoForWhatsApp(video: Blob): Promise<Blob> {
  if (video.size > LIMIT_BYTES) return video;
  const run = async (reencode: boolean): Promise<Blob> => {
    const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(video) });
    const duration = await input.computeDuration();
    const target = new BufferTarget();
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
    let videoOpts: Record<string, unknown> = {};
    if (reencode) {
      const bitrate = Math.round(Math.min(2_500_000, Math.max(800_000, (LIMIT_BYTES * 8) / Math.max(duration, 1) - 96_000)));
      videoOpts = { codec: 'avc', bitrate, frameRate: 30, forceTranscode: true };
    }
    const conversion = await Conversion.init({ input, output, video: videoOpts });
    if (!conversion.isValid) throw new Error('not convertible');
    await conversion.execute();
    if (!target.buffer) throw new Error('empty');
    return new Blob([target.buffer], { type: 'video/mp4' });
  };
  try {
    if (await canEncodeVideo('avc')) {
      const out = await run(true);
      if (out.size <= LIMIT_BYTES) return out;
    }
  } catch { /* fall back to a plain re-wrap */ }
  try { return await run(false); } catch { return video; }
}
