// Cleans up your mic before it's sent: strong noise suppression (RNNoise, a small neural network that
// runs on your computer) and an input volume. Plugged into LiveKit as an audio "processor".
import { RnnoiseWorkletNode, loadRnnoise } from '@sapphi-red/web-noise-suppressor';
import rnnoiseWorkletUrl from '@sapphi-red/web-noise-suppressor/rnnoiseWorklet.js?url';
import rnnoiseWasmUrl from '@sapphi-red/web-noise-suppressor/rnnoise.wasm?url';
import rnnoiseSimdWasmUrl from '@sapphi-red/web-noise-suppressor/rnnoise_simd.wasm?url';
import type { AudioProcessorOptions, Track, TrackProcessor } from 'livekit-client';

export interface MicChainOptions {
  /** RNNoise on/off */
  strongNoise: boolean;
  /** 0..2, 1 = unchanged */
  gain: number;
}

let wasm: Promise<ArrayBuffer> | null = null;
const loadedWorklets = new WeakMap<BaseAudioContext, Promise<void>>();

async function loadRnnoiseInto(ctx: AudioContext): Promise<ArrayBuffer> {
  let p = loadedWorklets.get(ctx);
  if (!p) {
    p = ctx.audioWorklet.addModule(rnnoiseWorkletUrl);
    loadedWorklets.set(ctx, p);
  }
  if (!wasm) wasm = loadRnnoise({ url: rnnoiseWasmUrl, simdUrl: rnnoiseSimdWasmUrl });
  try {
    const [, bin] = await Promise.all([p, wasm]);
    return bin;
  } catch (err) {
    // let the next try start fresh
    loadedWorklets.delete(ctx);
    wasm = null;
    throw err;
  }
}

/**
 * Build source -> [RNNoise] -> gain -> output. Returns the cleaned track and a way to tear it down.
 * Also used by the mic test in settings, so what you hear there is what your friends hear.
 */
export async function buildMicChain(ctx: AudioContext, input: MediaStreamTrack, opts: MicChainOptions) {
  const bin = opts.strongNoise ? await loadRnnoiseInto(ctx) : null;
  const source = ctx.createMediaStreamSource(new MediaStream([input]));
  const nodes: AudioNode[] = [];
  let rnnoise: RnnoiseWorkletNode | null = null;
  if (opts.strongNoise && bin) {
    rnnoise = new RnnoiseWorkletNode(ctx, { maxChannels: 1, wasmBinary: bin });
    nodes.push(rnnoise);
  }
  const gain = ctx.createGain();
  gain.gain.value = Math.max(0, Math.min(2, opts.gain));
  nodes.push(gain);
  const dest = ctx.createMediaStreamDestination();
  let prev: AudioNode = source;
  for (const n of nodes) {
    prev.connect(n);
    prev = n;
  }
  prev.connect(dest);
  const output = dest.stream.getAudioTracks()[0];
  return {
    output,
    /** the last node before the output, for level meters */
    tail: prev,
    destroy() {
      try {
        source.disconnect();
        for (const n of nodes) n.disconnect();
      } catch {
        /* already gone */
      }
      rnnoise?.destroy();
      output.stop();
    },
  };
}

/** Does the chain do anything at all? If not we skip it and send the mic as-is. */
export function chainNeeded(o: MicChainOptions) {
  return o.strongNoise || Math.abs(o.gain - 1) > 0.01;
}

export class MicProcessor implements TrackProcessor<Track.Kind.Audio, AudioProcessorOptions> {
  name = 'themoon-mic';
  processedTrack?: MediaStreamTrack;
  /** the raw mic going in (for the level meter) */
  inputTrack?: MediaStreamTrack;
  private chain: Awaited<ReturnType<typeof buildMicChain>> | null = null;

  constructor(private readonly opts: MicChainOptions) {}

  async init(o: AudioProcessorOptions) {
    this.inputTrack = o.track;
    this.chain = await buildMicChain(o.audioContext, o.track, this.opts);
    this.processedTrack = this.chain.output;
  }

  async restart(o: AudioProcessorOptions) {
    this.chain?.destroy();
    await this.init(o);
  }

  async destroy() {
    this.chain?.destroy();
    this.chain = null;
    this.processedTrack = undefined;
  }
}
