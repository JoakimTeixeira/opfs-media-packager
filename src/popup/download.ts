

export async function sendOpenDownload(
  downloadPayload: Record<string, unknown>,
  button: HTMLButtonElement,
  failureMessage: string,
  announce: (message: string) => void,
): Promise<void> {
  const result = (await chrome.runtime
    .sendMessage({
      type: "open-download",
      download: downloadPayload,
    })
    .catch(() => ({ ok: false }))) as
    { ok?: boolean; error?: string } | undefined;

  if (!result?.ok) {
    button.disabled = false;
    announce(failureMessage);

    return;
  }

  window.close();
}
