import { validTvAddress } from "./tvInstallController";

export const DEFAULT_TV_PORT = "5555";

export function effectiveTvPort(port: string) {
  return port.trim() || DEFAULT_TV_PORT;
}

export type NearbyTv = { ip: string; name: string };
type Discovery = {
  discover(): Promise<NearbyTv[]>;
  stop(): void;
};
interface Target {
  host: string;
  port: string;
  devices: NearbyTv[];
  expanded: boolean;
  status: "idle" | "searching" | "empty" | "failed";
}

// Some Chinese keyboards emit full-width punctuation even in URL fields.
function normalizeInput(text: string) {
  return text
    .trim()
    .replace(/[０-９]/g, (digit) => String(digit.charCodeAt(0) - 0xff10))
    .replace(/[。．]/g, ".")
    .replace(/：/g, ":");
}

/** Search can suggest an address, but a user edit always wins, even during a refresh. */
export class TvTarget {
  private request = 0;
  private state: Target = {
    host: "",
    port: DEFAULT_TV_PORT,
    devices: [],
    expanded: false,
    status: "idle",
  };
  private listeners = new Set<() => void>();
  constructor(private readonly discovery: Discovery) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  getSnapshot = () => this.state;
  private set(change: Partial<Target>) {
    this.state = { ...this.state, ...change };
    for (const listener of this.listeners) listener();
  }

  dismiss() {
    if (this.state.status === "searching") {
      this.request++;
      try {
        this.discovery.stop();
      } catch {
        // Results are already invalidated even if Android cannot stop the scan.
      }
    }
    if (this.state.expanded || this.state.status !== "idle")
      this.set({ expanded: false, status: "idle" });
  }

  editHost(text: string): "host" | "port" {
    this.dismiss();
    const host = normalizeInput(text);
    const pair = /^(\d{1,3}(?:\.\d{1,3}){3}):(\d{0,5})$/.exec(host);
    if (pair) {
      this.set({ host: pair[1], port: pair[2] || this.state.port });
      // A typed colon moves focus before the first port digit. A complete
      // pasted address fills both fields in a single change.
      return pair[2] ? "host" : "port";
    }
    this.set({ host });
    return "host";
  }
  editPort(port: string) {
    this.dismiss();
    this.set({ port: normalizeInput(port) });
  }
  restoreDefaultPort() {
    // A delayed blur may arrive after the user has started a search.
    if (!this.state.port) this.set({ port: DEFAULT_TV_PORT });
  }
  toggle() {
    if (this.state.devices.length) this.set({ expanded: !this.state.expanded });
  }

  async search() {
    if (this.state.status === "searching") return;
    const id = ++this.request;
    this.set({ status: "searching", expanded: false, devices: [] });
    try {
      const items = await this.discovery.discover();
      if (id !== this.request) return;
      const devices = items.filter((item) =>
        validTvAddress(item.ip, DEFAULT_TV_PORT),
      );
      this.set({
        host: this.state.host || devices[0]?.ip || "",
        devices,
        expanded: devices.length > 0,
        status: devices.length ? "idle" : "empty",
      });
    } catch {
      if (id === this.request) this.set({ status: "failed" });
    }
  }
}
