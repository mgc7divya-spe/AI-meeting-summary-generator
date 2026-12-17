import React, { useRef, useState } from "react";
import { FileAudio, FileText, Mic, Upload, ArrowRight, X } from "lucide-react";
import { InputMode, SummaryDepth } from "../types/meeting";
import { SAMPLE_PRESETS, SampleInputPreset } from "../data/samples";
import { AudioRecorder } from "./AudioRecorder";

interface InputStudioProps {
  onGenerateFromText: (params: {
    content: string;
    titleHint?: string;
    sourceType: "Transcript" | "Notes" | "Recording";
    sourceName?: string;
    summaryDepth: SummaryDepth;
    customFocus: string;
  }) => Promise<void>;
  onGenerateFromAudio: (params: {
    fileOrBlob: Blob;
    mimeType: string;
    sourceName: string;
    summaryDepth: SummaryDepth;
    customFocus: string;
  }) => Promise<void>;
  isProcessing: boolean;
  processingStage: string;
  errorMessage: string | null;
  onDismissError: () => void;
}

const TEXT_EXTENSIONS = [".txt", ".md", ".vtt", ".srt", ".csv", ".log"];
const AUDIO_EXTENSIONS = [".mp3", ".wav", ".m4a", ".webm", ".ogg", ".aac", ".flac"];

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const InputStudio: React.FC<InputStudioProps> = ({
  onGenerateFromText,
  onGenerateFromAudio,
  isProcessing,
  processingStage,
  errorMessage,
  onDismissError,
}) => {
  const [mode, setMode] = useState<InputMode>("paste");
  const [rawText, setRawText] = useState("");
  const [titleHint, setTitleHint] = useState("");
  const [sourceType, setSourceType] = useState<"Transcript" | "Notes">("Transcript");
  const [summaryDepth, setSummaryDepth] = useState<SummaryDepth>("standard");
  const [customFocus, setCustomFocus] = useState("");
  const [selectedAudioFile, setSelectedAudioFile] = useState<File | null>(null);
  const [uploadedTextFileName, setUploadedTextFileName] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleLoadSample = (preset: SampleInputPreset) => {
    setMode("paste");
    setRawText(preset.content);
    setTitleHint(preset.titleHint);
    setSourceType(preset.sourceType);
    setUploadedTextFileName(null);
    setLocalError(null);
  };

  const handleFileSelected = async (file: File) => {
    setLocalError(null);
    onDismissError();
    const lowerName = file.name.toLowerCase();
    const isText =
      TEXT_EXTENSIONS.some((ext) => lowerName.endsWith(ext)) ||
      file.type.startsWith("text/");
    const isAudio =
      AUDIO_EXTENSIONS.some((ext) => lowerName.endsWith(ext)) ||
      file.type.startsWith("audio/") ||
      file.type === "video/webm";

    if (isText) {
      if (file.size > 2 * 1024 * 1024) {
        setLocalError("Transcript text file exceeds 2 MB. Please paste a shorter excerpt.");
        return;
      }
      const text = await file.text();
      setRawText(text);
      setTitleHint(file.name.replace(/\.[^.]+$/, "").replace(/[-_]/g, " "));
      setSourceType("Transcript");
      setUploadedTextFileName(file.name);
      setSelectedAudioFile(null);
      setMode("paste");
      return;
    }

    if (isAudio) {
      if (file.size > 25 * 1024 * 1024) {
        setLocalError("Audio file exceeds the 25 MB upload limit. Please compress or trim the recording.");
        return;
      }
      setSelectedAudioFile(file);
      setUploadedTextFileName(null);
      setMode("upload");
      return;
    }

    setLocalError(
      "Unsupported file format. Please upload an audio recording (.mp3, .wav, .m4a, .webm, .ogg) or transcript (.txt, .md, .vtt, .srt)."
    );
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      await handleFileSelected(file);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);

    if (mode === "upload") {
      if (!selectedAudioFile) {
        setLocalError("Select an audio recording file first, or switch to Paste Transcript / Notes.");
        return;
      }
      await onGenerateFromAudio({
        fileOrBlob: selectedAudioFile,
        mimeType: selectedAudioFile.type || "audio/mp3",
        sourceName: selectedAudioFile.name,
        summaryDepth,
        customFocus,
      });
      return;
    }

    if (rawText.trim().length < 20) {
      setLocalError("Enter at least a few sentences of meeting notes or transcript before generating.");
      return;
    }

    await onGenerateFromText({
      content: rawText,
      titleHint: titleHint.trim() || undefined,
      sourceType,
      sourceName: uploadedTextFileName || undefined,
      summaryDepth,
      customFocus,
    });
  };

  const wordCount = rawText.trim() ? rawText.trim().split(/\s+/).length : 0;
  const activeError = localError || errorMessage;

  return (
    <div className="max-w-4xl mx-auto px-6 py-8">
      <div className="mb-8">
        <h1 className="text-3xl font-bold tracking-tight text-slate-900 text-balance">
          Convert meetings into clear summaries and assigned actions
        </h1>
        <p className="text-base text-slate-600 mt-2 max-w-2xl leading-relaxed">
          Paste a raw transcript or notes, upload an audio recording, or capture live meeting audio. Meetingly extracts key decisions, discussion themes, and team tasks automatically.
        </p>
      </div>

      {/* Mode Selector */}
      <div className="inline-flex items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-lg mb-6">
        <button
          type="button"
          onClick={() => setMode("paste")}
          className={`inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            mode === "paste"
              ? "bg-white text-slate-900 shadow-xs"
              : "text-slate-600 hover:text-slate-900"
          }`}
        >
          <FileText className="w-4 h-4" />
          Paste Transcript / Notes
        </button>

        <button
          type="button"
          onClick={() => setMode("upload")}
          className={`inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            mode === "upload"
              ? "bg-white text-slate-900 shadow-xs"
              : "text-slate-600 hover:text-slate-900"
          }`}
        >
          <Upload className="w-4 h-4" />
          Upload Recording / File
        </button>

        <button
          type="button"
          onClick={() => setMode("record")}
          className={`inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            mode === "record"
              ? "bg-white text-slate-900 shadow-xs"
              : "text-slate-600 hover:text-slate-900"
          }`}
        >
          <Mic className="w-4 h-4" />
          Record Audio
        </button>
      </div>

      {activeError && (
        <div
          role="alert"
          className="mb-6 flex items-start justify-between gap-4 px-4 py-3 rounded-lg border border-red-200 bg-red-50 text-sm text-red-700"
        >
          <span>{activeError}</span>
          <button
            type="button"
            onClick={() => {
              setLocalError(null);
              onDismissError();
            }}
            aria-label="Dismiss error"
            className="text-red-500 hover:text-red-700 shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {isProcessing ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8">
          <div className="flex items-center gap-3 mb-6">
            <div className="w-5 h-5 border-2 border-blue-700 border-t-transparent rounded-full animate-spin" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">{processingStage}</h2>
              <p className="text-sm text-slate-500">
                Identifying discussion points, key decisions, owners, and action items
              </p>
            </div>
          </div>
          <div className="space-y-4">
            <div className="h-4 bg-slate-100 rounded w-3/4 animate-pulse" />
            <div className="h-4 bg-slate-100 rounded w-full animate-pulse" />
            <div className="h-4 bg-slate-100 rounded w-5/6 animate-pulse" />
            <div className="pt-4 grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="h-24 bg-slate-100 rounded-lg animate-pulse" />
              <div className="h-24 bg-slate-100 rounded-lg animate-pulse" />
              <div className="h-24 bg-slate-100 rounded-lg animate-pulse" />
            </div>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-6">
          {mode === "paste" && (
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <label htmlFor="meeting-title-hint" className="sr-only">
                    Meeting title (optional)
                  </label>
                  <input
                    id="meeting-title-hint"
                    type="text"
                    value={titleHint}
                    onChange={(e) => setTitleHint(e.target.value)}
                    placeholder="Meeting title (optional — auto-detected if blank)"
                    className="w-full sm:w-80 px-3 py-2 text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                  />
                  <div className="inline-flex items-center gap-1 p-0.5 bg-slate-100 rounded-md">
                    {(["Transcript", "Notes"] as const).map((type) => (
                      <button
                        key={type}
                        type="button"
                        onClick={() => setSourceType(type)}
                        className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                          sourceType === type
                            ? "bg-white text-slate-900 shadow-xs"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        {type}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="text-xs text-slate-500 tabular-nums">
                  {wordCount} {wordCount === 1 ? "word" : "words"}
                  {uploadedTextFileName ? ` · Loaded from ${uploadedTextFileName}` : ""}
                </div>
              </div>

              <div>
                <label htmlFor="meeting-source-textarea" className="sr-only">
                  Meeting transcript or notes
                </label>
                <textarea
                  id="meeting-source-textarea"
                  value={rawText}
                  onChange={(e) => setRawText(e.target.value)}
                  rows={12}
                  placeholder="Paste your meeting transcript, Zoom/Meet captions, or rough notes here..."
                  className="w-full px-4 py-3 text-sm leading-relaxed text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 resize-y"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-slate-100">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-medium text-slate-500">Try a sample:</span>
                  {SAMPLE_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => handleLoadSample(preset)}
                      className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200/80 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>

                {rawText && (
                  <button
                    type="button"
                    onClick={() => {
                      setRawText("");
                      setTitleHint("");
                      setUploadedTextFileName(null);
                    }}
                    className="text-xs font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    Clear text
                  </button>
                )}
              </div>
            </div>
          )}

          {mode === "upload" && (
            <div className="bg-white border border-slate-200 rounded-xl p-6">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
                className={`border-2 border-dashed rounded-xl p-8 text-center transition-colors ${
                  isDragging
                    ? "border-blue-600 bg-blue-50/40"
                    : "border-slate-200 bg-slate-50/60"
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".mp3,.wav,.m4a,.webm,.ogg,.aac,.flac,.txt,.md,.vtt,.srt,.csv,audio/*,text/*"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleFileSelected(file);
                  }}
                  className="hidden"
                />

                {selectedAudioFile ? (
                  <div className="max-w-md mx-auto">
                    <div className="w-12 h-12 mx-auto rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center mb-3">
                      <FileAudio className="w-6 h-6" />
                    </div>
                    <p className="text-sm font-semibold text-slate-900 truncate">
                      {selectedAudioFile.name}
                    </p>
                    <p className="text-xs text-slate-500 mt-1 tabular-nums">
                      {formatFileSize(selectedAudioFile.size)} · Ready for AI transcription and summarization
                    </p>
                    <div className="mt-4 flex items-center justify-center gap-3">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                      >
                        Choose Different File
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedAudioFile(null)}
                        className="px-3.5 py-2 text-xs font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="max-w-md mx-auto">
                    <div className="w-12 h-12 mx-auto rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center mb-3">
                      <Upload className="w-6 h-6" />
                    </div>
                    <h3 className="text-base font-semibold text-slate-900">
                      Drop a meeting recording or transcript file
                    </h3>
                    <p className="text-sm text-slate-600 mt-1">
                      Supports audio (.mp3, .wav, .m4a, .webm, .ogg up to 25 MB) and transcripts (.txt, .md, .vtt, .srt).
                    </p>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="mt-5 inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
                    >
                      Select File from Computer
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {mode === "record" && (
            <AudioRecorder
              disabled={isProcessing}
              onRecordingReady={async (blob, mimeType) => {
                await onGenerateFromAudio({
                  fileOrBlob: blob,
                  mimeType,
                  sourceName: `Live Recording (${new Date().toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  })})`,
                  summaryDepth,
                  customFocus,
                });
              }}
            />
          )}

          {/* Generation Options Bar */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex flex-col sm:flex-row sm:items-center gap-4 flex-1">
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-xs font-medium text-slate-600">Summary detail</span>
                <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                  {(["concise", "standard", "detailed"] as const).map((depth) => (
                    <button
                      key={depth}
                      type="button"
                      onClick={() => setSummaryDepth(depth)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize transition-colors cursor-pointer ${
                        summaryDepth === depth
                          ? "bg-white text-slate-900 shadow-xs"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      {depth}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex-1 min-w-0">
                <label htmlFor="custom-focus" className="sr-only">
                  Focus instructions (optional)
                </label>
                <input
                  id="custom-focus"
                  type="text"
                  value={customFocus}
                  onChange={(e) => setCustomFocus(e.target.value)}
                  placeholder="Optional focus (e.g., engineering blockers, budget decisions)"
                  className="w-full px-3 py-2 text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>
            </div>

            {mode !== "record" && (
              <button
                type="submit"
                disabled={isProcessing}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {mode === "upload" ? "Transcribe & Summarize" : "Generate Summary"}
                <ArrowRight className="w-4 h-4" />
              </button>
            )}
          </div>
        </form>
      )}
    </div>
  );
};
