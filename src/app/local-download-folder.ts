import { normalizeDownloadPath } from "../lib/downloads/existing-downloads.ts";

interface LocalFileHandle {
  readonly kind: "file";
  readonly name: string;
  getFile(): Promise<File>;
}

export interface LocalDownloadFolder {
  readonly kind: "directory";
  readonly name: string;
  values(): AsyncIterable<LocalDownloadFolder | LocalFileHandle>;
}

interface FolderPickerWindow {
  showDirectoryPicker?: (options: {
    readonly mode: "read";
  }) => Promise<LocalDownloadFolder>;
}

async function chooseLocalDownloadFolder(): Promise<LocalDownloadFolder | null> {
  const picker = (globalThis as FolderPickerWindow).showDirectoryPicker;

  if (!picker) {
    throw new Error("This browser does not support local folder access.");
  }

  try {
    return await picker.call(globalThis, { mode: "read" });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      return null;
    }

    throw error;
  }
}

export async function indexLocalDownloadFolder(
  folder: LocalDownloadFolder,
  relativeFolder: string,
): Promise<Set<string>> {
  const paths = new Set<string>();

  async function visit(
    directory: LocalDownloadFolder,
    prefix: string,
  ): Promise<void> {
    for await (const entry of directory.values()) {
      const path = `${prefix}/${entry.name}`;

      if (entry.kind === "directory") {
        await visit(entry, path);
        continue;
      }

      const file = await entry.getFile();

      if (file.size > 0) {
        paths.add(normalizeDownloadPath(path));
      }
    }
  }

  await visit(folder, relativeFolder);

  return paths;
}

interface LocalFolderState {
  downloadSubfolder: string;
  trackExistingDownloads: Set<string> | null;
}

export function createLocalDownloadFolderIndex(state: LocalFolderState) {
  const folder: {
    handle: LocalDownloadFolder | null;
    path: string;
    paths: Set<string>;
  } = {
    handle: null,
    path: "",
    paths: new Set(),
  };

  function cachedPaths(): ReadonlySet<string> {
    return folder.path === state.downloadSubfolder ? folder.paths : new Set();
  }

  async function select(): Promise<string | null> {
    const handle = await chooseLocalDownloadFolder();

    if (!handle) {
      return null;
    }

    const path = state.downloadSubfolder;

    if (handle.name.toLowerCase() !== path.split("/").at(-1)?.toLowerCase()) {
      throw new Error(`Select the Downloads / ${path} folder.`);
    }

    const paths = await indexLocalDownloadFolder(handle, path);

    folder.handle = handle;
    folder.path = path;
    folder.paths = paths;
    state.trackExistingDownloads ??= new Set();

    for (const entry of paths) {
      state.trackExistingDownloads.add(entry);
    }

    return `${paths.size} local files found in Downloads / ${path}.`;
  }

  async function refresh(): Promise<ReadonlySet<string>> {
    if (!folder.handle || folder.path !== state.downloadSubfolder) {
      return new Set();
    }

    folder.paths = await indexLocalDownloadFolder(folder.handle, folder.path);

    return folder.paths;
  }

  return { select, refresh, cachedPaths };
}

export function bindLocalDownloadFolderButton(
  select: () => Promise<string | null>,
  formatError: (error: unknown) => string,
): void {
  const button = document.querySelector<HTMLButtonElement>(
    "#check-local-folder",
  );

  const status = document.querySelector<HTMLElement>("#local-folder-status");

  if (!button || !status) {
    return;
  }

  button.addEventListener("click", async () => {
    button.disabled = true;

    try {
      status.textContent = (await select()) || status.textContent;
    } catch (error) {
      status.textContent = formatError(error);
    } finally {
      button.disabled = false;
    }
  });
}
