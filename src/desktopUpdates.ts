export type UpdateStatus =
  | "idle"
  | "checking"
  | "available"
  | "downloading"
  | "downloaded"
  | "up-to-date"
  | "error"
  | "unsupported";
export type DesktopUpdateState = {
  status: UpdateStatus;
  version: string;
  autoCheck: boolean;
  progress: number;
  availableVersion: string;
  releaseNotes: string;
  lastChecked: string;
  error: string;
};
export type DesktopBridge = {
  services?: {
    call(action: string, input?: unknown): Promise<{ ok: boolean; data?: any; error?: string; code?: string }>;
    onEvent(listener: (event: { service: string; id: string; label?: string; error?: string; projectId?: string }) => void): () => void;
  };
  web?: {
    tool(
      id: string,
      input: Record<string, unknown>,
    ): Promise<{
      ok: boolean;
      error?: string;
      image?: string;
      [key: string]: unknown;
    }>;
    cancel(id: string): Promise<{ ok: boolean }>;
  };
  clipboard?: { writeText(text: string): Promise<{ ok: boolean }> };
  folder?: {
    choose(
      initialPath?: string,
      scope?: string,
    ): Promise<{
      ok: boolean;
      cancelled?: boolean;
      error?: string;
      folder?: import("./folderAgent").LinkedFolder;
    }>;
    manage?(
      folderId: string,
      input: Record<string, unknown>,
    ): Promise<{
      ok: boolean;
      error?: string;
      folder?: import("./folderAgent").LinkedFolder;
      [key: string]: unknown;
    }>;
    tool(
      folderId: string,
      input: Record<string, unknown>,
      scope?: string,
    ): Promise<{
      ok: boolean;
      error?: string;
      image?: string;
      [key: string]: unknown;
    }>;
  };
  materials?: {
    choose(initialPath?: string): Promise<{
      ok: boolean;
      cancelled?: boolean;
      error?: string;
      session?: string;
      name?: string;
      files?: LocalMaterialFile[];
      warnings?: string[];
    }>;
    read(
      session: string,
      id: string,
    ): Promise<{
      ok: boolean;
      error?: string;
      original?: string;
      content?: string;
      images?: LocalMaterialImage[];
      warnings?: string[];
    }>;
  };
  credentials?: {
    list(): Promise<{
      ok: boolean;
      entries?: { id: string; baseUrl: string; key: string }[];
      error?: string;
    }>;
    save(value: {
      id: string;
      baseUrl: string;
      key: string;
    }): Promise<{ ok: boolean; error?: string }>;
    remove(id: string): Promise<{ ok: boolean; error?: string }>;
  };
  images?: {
    persist?(source: string): Promise<{ source?: string; error?: string }>;
    cache?(source: string): Promise<{ source?: string; error?: string }>;
    save(input: { source: string; name: string }): Promise<{
      status: "saved" | "cancelled" | "error";
      filePath?: string;
      error?: string;
    }>;
  };
  updates: {
    getState(): Promise<DesktopUpdateState>;
    check(): Promise<DesktopUpdateState>;
    download(): Promise<DesktopUpdateState>;
    install(): Promise<boolean>;
    preferences(values: { autoCheck: boolean }): Promise<DesktopUpdateState>;
    onState(listener: (state: DesktopUpdateState) => void): () => void;
  };
};
export type LocalMaterialFile = {
  id: string;
  name: string;
  relativePath: string;
  size: number;
  supported: boolean;
  reason: string;
};
export type LocalMaterialImage = {
  name: string;
  source: string;
  width: number;
  height: number;
  originalWidth?: number;
  originalHeight?: number;
};
declare global {
  interface Window {
    studioDesktop?: DesktopBridge;
  }
}
export function updateMessage(state: DesktopUpdateState) {
  return {
    idle: "可检查最新版本",
    checking: "正在检查更新…",
    available: `发现新版本 ${state.availableVersion}`,
    downloading: `正在下载 ${state.progress}%`,
    downloaded: "更新已下载，等待重启安装",
    "up-to-date": "当前已是最新版本",
    error: state.error,
    unsupported: "请在桌面安装版中检查更新",
  }[state.status];
}
export const RELEASES_URL =
  "https://github.com/ThereisnoholidayonFriday/twin-stars-studio-releases/releases";
