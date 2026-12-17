import React, { useEffect, useRef, useState } from "react";
import { Mic, Square, Pause, Play, RotateCcw, Sparkles } from "lucide-react";

interface AudioRecorderProps {
  onRecordingReady: (blob: Blob, mimeType: string, durationSeconds: number) => void;
  disabled?: boolean;
}

function formatSeconds(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export const AudioRecorder: React.FC<AudioRecorderProps> = ({
  onRecordingReady,
  disabled = false,
}) => {
  const [status, setStatus] = useState<"idle" | "recording" | "paused" | "recorded">("idle");
  const [elapsed, setElapsed] = useState(0);
  const [levels, setLevels] = useState<number[]>(Array(24).fill(8));
  const [recordedUrl, setRecordedUrl] = useState<string | null>(null);
  const [recordedBlob, setRecordedBlob] = useState<{ blob: Blob; mimeType: string } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafRef = useRef<number | null>(null);

  const cleanupMedia = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      cleanupMedia();
      if (recordedUrl) {
        URL.revokeObjectURL(recordedUrl);
      }
    };
  }, [recordedUrl]);

  const startVisualizer = (stream: MediaStream) => {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 64;
    source.connect(analyser);

    audioCtxRef.current = ctx;
    analyserRef.current = analyser;

    const dataArray = new Uint8Array(analyser.frequencyBinCount);
    const tick = () => {
      if (!analyserRef.current) return;
      analyserRef.current.getByteFrequencyData(dataArray);
      const bars = Array.from({ length: 24 }, (_, idx) => {
        const val = dataArray[idx % dataArray.length] || 0;
        return Math.max(8, Math.min(48, Math.round((val / 255) * 48)));
      });
      setLevels(bars);
      rafRef.current = window.requestAnimationFrame(tick);
    };
    rafRef.current = window.requestAnimationFrame(tick);
  };

  const handleStart = async () => {
    setErrorMsg(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setErrorMsg("Microphone recording is not supported in this browser.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const preferredTypes = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"];
      const supportedType = preferredTypes.find((type) => MediaRecorder.isTypeSupported(type));
      const recorder = supportedType ? new MediaRecorder(stream, { mimeType: supportedType }) : new MediaRecorder(stream);

      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onstop = () => {
        const mime = recorder.mimeType || "audio/webm";
        const blob = new Blob(chunksRef.current, { type: mime });
        const url = URL.createObjectURL(blob);
        setRecordedUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return url;
        });
        setRecordedBlob({ blob, mimeType: mime });
        setStatus("recorded");
        cleanupMedia();
      };

      mediaRecorderRef.current = recorder;
      recorder.start(500);
      setElapsed(0);
      setStatus("recording");
      startVisualizer(stream);

      timerRef.current = window.setInterval(() => {
        setElapsed((prev) => prev + 1);
      }, 1000);
    } catch {
      setErrorMsg("Microphone access was denied or unavailable. Check browser permissions and try again.");
      cleanupMedia();
    }
  };

  const handlePauseToggle = () => {
    const recorder = mediaRecorderRef.current;
    if (!recorder) return;

    if (status === "recording" && recorder.state === "recording") {
      recorder.pause();
      if (timerRef.current !== null) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      setLevels(Array(24).fill(8));
      setStatus("paused");
    } else if (status === "paused" && recorder.state === "paused") {
      recorder.resume();
      timerRef.current = window.setInterval(() => {
        setElapsed((prev) => prev + 1);
      }, 1000);
      setStatus("recording");
    }
  };

  const handleStop = () => {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      recorder.stop();
    }
  };

  const handleReset = () => {
    cleanupMedia();
    if (recordedUrl) {
      URL.revokeObjectURL(recordedUrl);
    }
    setRecordedUrl(null);
    setRecordedBlob(null);
    setElapsed(0);
    setLevels(Array(24).fill(8));
    setStatus("idle");
    setErrorMsg(null);
  };

  return (
    <div className="border border-slate-200 rounded-xl bg-slate-50/70 p-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="text-base font-semibold text-slate-900">Live Meeting Audio Capture</h3>
          <p className="text-sm text-slate-600 mt-1">
            Record directly from your microphone, review playback, then transcribe and summarize.
          </p>
        </div>
        <div className="font-mono text-2xl font-medium text-slate-900 tabular-nums shrink-0">
          {formatSeconds(elapsed)}
        </div>
      </div>

      {/* Live audio meter */}
      <div
        className="mt-6 h-16 flex items-center justify-center gap-1.5 px-4 bg-white border border-slate-200 rounded-lg"
        aria-label="Audio input level visualization"
      >
        {levels.map((height, idx) => (
          <div
            key={idx}
            className={`w-1.5 rounded-full transition-all duration-100 ${
              status === "recording"
                ? "bg-blue-700"
                : status === "recorded"
                  ? "bg-slate-400"
                  : "bg-slate-200"
            }`}
            style={{ height: `${height}px` }}
          />
        ))}
      </div>

      {errorMsg && (
        <div className="mt-4 px-4 py-3 rounded-lg border border-red-200 bg-red-50 text-sm text-red-700">
          {errorMsg}
        </div>
      )}

      {status === "recorded" && recordedUrl && (
        <div className="mt-5 p-4 bg-white border border-slate-200 rounded-lg">
          <p className="text-xs font-medium text-slate-600 mb-2">
            Recording captured · {formatSeconds(elapsed)}
          </p>
          <audio controls src={recordedUrl} className="w-full h-10" />
        </div>
      )}

      <div className="mt-5 flex flex-wrap items-center gap-3">
        {status === "idle" && (
          <button
            type="button"
            disabled={disabled}
            onClick={handleStart}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Mic className="w-4 h-4" />
            Start Recording
          </button>
        )}

        {(status === "recording" || status === "paused") && (
          <>
            <button
              type="button"
              onClick={handlePauseToggle}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {status === "recording" ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              {status === "recording" ? "Pause" : "Resume"}
            </button>

            <button
              type="button"
              onClick={handleStop}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-red-600 rounded-lg hover:bg-red-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Square className="w-4 h-4" />
              Stop Recording
            </button>

            <span className="text-xs font-medium text-slate-600">
              {status === "recording" ? "Recording in progress" : "Recording paused"}
            </span>
          </>
        )}

        {status === "recorded" && recordedBlob && (
          <>
            <button
              type="button"
              disabled={disabled}
              onClick={() => onRecordingReady(recordedBlob.blob, recordedBlob.mimeType, elapsed)}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Sparkles className="w-4 h-4" />
              Transcribe &amp; Summarize
            </button>

            <button
              type="button"
              disabled={disabled}
              onClick={handleReset}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              Record Again
            </button>
          </>
        )}
      </div>
    </div>
  );
};
