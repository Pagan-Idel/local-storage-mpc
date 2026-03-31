import { Blob } from "node:buffer";
import { FormData } from "undici";
import { type AppConfig } from "./config";

type RequestInit = Parameters<typeof fetch>[1];

export interface FileBrowserEntry {
  name: string;
  path: string;
  isDir: boolean;
  size?: number;
  modified?: string;
}

export interface DownloadedFile {
  path: string;
  encoding: "base64";
  content: string;
  contentType?: string;
}

export class FileBrowserClient {
  private token: string | undefined;

  constructor(private readonly config: AppConfig) {}

  async list(relativePath?: string): Promise<FileBrowserEntry[]> {
    const resourcePath = this.buildResourcePath(relativePath);
    const response = await this.request(`/resources/${resourcePath}`);
    const payload: any = await response.json();
    const items = Array.isArray(payload?.items)
      ? payload.items
      : Array.isArray(payload)
        ? payload
        : payload?.children ?? [];

    return (items as any[]).map((item) => this.normalizeItem(item));
  }

  async download(relativePath: string): Promise<DownloadedFile> {
    const encodedPath = this.buildResourcePath(relativePath);
    const response = await this.request(`/raw/${encodedPath}`);
    const buffer = Buffer.from(await response.arrayBuffer());
    const contentType = response.headers.get("content-type") ?? undefined;
    const result: DownloadedFile = {
      path: normalizeRelative(relativePath),
      encoding: "base64",
      content: buffer.toString("base64"),
    };
    if (contentType) {
      result.contentType = contentType;
    }
    return result;
  }

  async upload(
    relativePath: string,
    content: string,
    encoding: BufferEncoding | "base64" = "utf8",
    override = true,
  ): Promise<FileBrowserEntry> {
    const encodedPath = this.buildResourcePath(relativePath);
    const fileName = getFileName(relativePath);
    const data = decodeContent(content, encoding);
    const form = new FormData();
    const blob = new Blob([Buffer.from(data)]);
    form.append("files", blob, fileName);

    const response = await this.request(`/resources/${encodedPath}?override=${override}`, {
      method: "POST",
      body: form,
    });

    const payload: any = await response.json();
    return this.normalizeItem(payload?.items?.[0] ?? payload);
  }

  async createDirectory(relativePath: string): Promise<FileBrowserEntry> {
    const encodedPath = this.buildResourcePath(`${normalizeRelative(relativePath)}/`);
    const response = await this.request(`/resources/${encodedPath}?override=false`, {
      method: "POST",
    });
    const payload: any = await response.json();
    return this.normalizeItem(payload);
  }

  async delete(relativePath: string): Promise<{ status: string }> {
    const encodedPath = this.buildResourcePath(relativePath);
    await this.request(`/resources/${encodedPath}`, { method: "DELETE" });
    return { status: `Deleted ${normalizeRelative(relativePath)}` };
  }

  private async ensureToken(): Promise<string> {
    if (this.token) {
      return this.token;
    }

    const response = await fetch(
      `${this.config.baseUrl}${this.config.basePath}/api/login`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify({
          username: this.config.username,
          password: this.config.password,
        }),
      },
    );

    if (!response.ok) {
      throw new Error(`File Browser login failed with status ${response.status}`);
    }

    const payload: any = await response.json();
    const token = payload?.jwt ?? payload?.token;
    if (!token) {
      throw new Error("Login response did not include a JWT token");
    }

    this.token = token as string;
    return this.token;
  }

  private async request(path: string, init: RequestInit = {}, attempt = 0): Promise<Response> {
    const token = await this.ensureToken();
    const headers = new Headers(init.headers ?? {});
    headers.set("X-Auth", token);

    const response = await fetch(
      `${this.config.baseUrl}${this.config.basePath}/api${path}`,
      {
        ...init,
        headers,
      },
    );

    if (response.status === 401 && attempt < 1) {
      this.token = undefined;
      return this.request(path, init, attempt + 1);
    }

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`File Browser API ${response.status}: ${errorText}`);
    }

    return response;
  }

  private buildResourcePath(relativePath?: string): string {
    const resolvedPath = this.resolvePath(relativePath);
    const encoded = resolvedPath
      .split("/")
      .filter(Boolean)
      .map((segment) => encodeURIComponent(encodeURIComponent(segment)))
      .join("/");

    return encoded;
  }

  private resolvePath(relativePath?: string): string {
    const trimmed = normalizeRelative(relativePath);
    if (!trimmed) {
      return this.config.root;
    }
    return `${this.config.root}/${trimmed}`;
  }

  private normalizeItem(raw: any): FileBrowserEntry {
    if (!raw) {
      throw new Error("Unexpected empty response from File Browser");
    }

    const record = raw as Record<string, any>;
    const pathCandidate =
      typeof record.path === "string" && record.path.length > 0
        ? record.path
        : typeof record.Path === "string" && record.Path.length > 0
          ? record.Path
          : undefined;
    const primaryName =
      typeof record.name === "string" && record.name.length > 0
        ? record.name
        : typeof record.Name === "string" && record.Name.length > 0
          ? record.Name
          : undefined;
    const name = primaryName ?? getFileName(pathCandidate ?? "");
    const path = pathCandidate ?? `${this.config.root}/${name}`;
    const isDirSource =
      typeof record.isDir === "boolean"
        ? record.isDir
        : typeof record.IsDir === "boolean"
          ? record.IsDir
          : typeof record.type === "string"
            ? record.type === "dir"
            : typeof record.Type === "number"
              ? record.Type === 1
              : false;
    const isDir = Boolean(isDirSource);

    return {
      name,
      path,
      isDir,
      size: record.size ?? record.Size,
      modified: record.modified ?? record.Modified,
    };
  }
}

function decodeContent(content: string, encoding: BufferEncoding | "base64"): Uint8Array {
  if (encoding === "base64") {
    return Buffer.from(content, "base64");
  }
  return Buffer.from(content, encoding);
}

function getFileName(path: string): string {
  const normalized = normalizeRelative(path);
  if (!normalized) {
    return "file";
  }
  const segments = normalized.split("/").filter(Boolean);
  return segments[segments.length - 1] ?? normalized;
}

function normalizeRelative(value?: string): string {
  const safeValue = value ?? "";
  if (!safeValue) {
    return "";
  }
  return safeValue.replace(/^\/+/, "").replace(/\/+$/, "");
}
