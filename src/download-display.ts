export function errorMessageOf(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  if (typeof error === "string") {
    return error;
  }

  if ((typeof error === "number" && error !== 0) || error === true) {
    return String(error);
  }

  return "";
}

export function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException || error instanceof Error) &&
    error.name === "AbortError"
  );
}

export function userError(error: unknown): string {
  const technicalMessage = errorMessageOf(error);

  console.info("OPFS Media Packager", error);

  if (/\b(?:401|403)\b/.test(technicalMessage)) {
    return "This video host could not confirm access. Keep the source page open and signed in, refresh it, then try again.";
  }

  if (/encrypted/i.test(technicalMessage)) {
    return "This video is protected and cannot be downloaded by this extension.";
  }

  if (/live|unfinished/i.test(technicalMessage)) {
    return "Only completed, on-demand videos are supported.";
  }

  if (/quota|storage|OPFS/i.test(technicalMessage)) {
    return "Not enough free browser storage space to assemble this video. Free some disk space, then try again.";
  }

  if (
    /MP4 engine|FFmpeg|Array buffer|out of memory|OOM|WebAssembly/i.test(
      technicalMessage,
    )
  ) {
    return "The MP4 converter ran out of resources or stopped unexpectedly. Close extra heavy tabs and try again.";
  }

  if (/folder|download/i.test(technicalMessage)) {
    return "Chrome could not save this file. Check that downloads are allowed, then try again.";
  }

  return "Try refreshing the video page, then start the download again.";
}

export function formatBytes(byteCount: number): string {
  if (!byteCount) {
    return "0 B";
  }

  const units = ["B", "KB", "MB", "GB"];

  const unitIndex = Math.min(
    Math.floor(Math.log(byteCount) / Math.log(1024)),
    units.length - 1,
  );

  return `${(byteCount / 1024 ** unitIndex).toFixed(unitIndex ? 1 : 0)} ${units[unitIndex]}`;
}
