import workletUrl from "./capture-worklet.ts?worker&url";

export async function startCapture(
  context: AudioContext,
  onFrame: (pcm: ArrayBuffer) => void,
  onLevel: (rms: number) => void,
  signal?: AbortSignal,
): Promise<() => void> {
  if (!navigator.mediaDevices || !context.audioWorklet)
    throw new Error("Hands-free needs microphone access over HTTPS.");
  const candidate =
    "audioSession" in navigator ? navigator.audioSession : undefined;
  const session =
    candidate && typeof candidate === "object" && "type" in candidate
      ? candidate
      : undefined;
  const previous = session?.type;
  let stream: MediaStream | undefined;
  let input: MediaStreamAudioSourceNode | undefined;
  let worklet: AudioWorkletNode | undefined;
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    signal?.removeEventListener("abort", stop);
    for (const track of stream?.getTracks() ?? []) track.stop();
    input?.disconnect();
    if (worklet) {
      worklet.port.onmessage = null;
      worklet.port.close();
      worklet.disconnect();
    }
    if (session && typeof previous === "string") session.type = previous;
  };
  signal?.throwIfAborted();
  signal?.addEventListener("abort", stop, { once: true });
  try {
    if (session) session.type = "play-and-record";
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
      },
    });
    if (stopped) {
      for (const track of stream.getTracks()) track.stop();
      signal?.throwIfAborted();
    }
    await context.audioWorklet.addModule(workletUrl);
    signal?.throwIfAborted();
    input = context.createMediaStreamSource(stream);
    worklet = new AudioWorkletNode(context, "alex-capture", {
      channelCount: 1,
      channelCountMode: "explicit",
      outputChannelCount: [1],
    });
    worklet.port.onmessage = ({ data }: MessageEvent<unknown>) => {
      if (
        !data ||
        typeof data !== "object" ||
        !("pcm" in data) ||
        !("rms" in data) ||
        !(data.pcm instanceof ArrayBuffer) ||
        typeof data.rms !== "number"
      )
        return;
      onFrame(data.pcm);
      onLevel(data.rms);
    };
    // The processor writes silence to its output; connecting keeps it scheduled in Safari.
    input.connect(worklet).connect(context.destination);
    return stop;
  } catch (error) {
    stop();
    throw error;
  }
}
