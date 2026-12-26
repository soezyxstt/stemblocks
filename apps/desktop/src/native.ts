/** The commands of apps/desktop/src-tauri, as the parts of a host. */
import type { AgentBridge, AgentCall, AgentEnd, AgentEvent, Files, Host, OpenFile, SetupPage } from "@stemblocks/studio/host";
import { Channel, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { speech } from "./voice.ts";

/** An event of the app as a subscription that can be ended before it has begun. */
const hear = <T>(name: string, f: (x: T) => void) => {
  const off = listen<T>(name, (e) => f(e.payload));
  return () => void off.then((end) => end());
};
const files: Files = {
  open: (folder) => invoke("file_open", { folder }),
  save: (path, name, text, folder) => invoke("file_save", { path, name, text, folder }),
  folder: (now) => invoke("folder_pick", { folder: now }),
  onOpen: (f) => {
    const off = listen<OpenFile>("file-opened", (e) => f(e.payload));
    // Asked for only once the page listens, so that no file falls between the two
    void off.then(() => invoke<OpenFile[]>("file_pending")).then((all) => all.forEach(f));
    return () => void off.then((end) => end());
  },
};
const agents: AgentBridge = {
  list: (again = false) => invoke("agents_list", { again }),
  offer: (tools) => invoke("agents_offer", { tools }),
  ask: (q, on) => {
    const channel = new Channel<AgentEvent>();
    channel.onmessage = on;
    return invoke<AgentEnd>("agents_ask", { q, on: channel }).catch((e: unknown) => ({ why: "error", message: String(e) }));
  },
  stop: (run) => invoke("agents_stop", { run }),
  onCall: (f) => {
    const waiting = new Map<string, AbortController>();
    return hear<AgentCall | { gone: string }>("agents-call", async (c) => {
      if ("gone" in c) return waiting.get(c.gone)?.abort();
      const gone = new AbortController();
      waiting.set(c.id, gone);
      const reply = await f(c, gone.signal).catch((e: unknown) => ({ text: e instanceof Error ? e.message : String(e), error: true }));
      waiting.delete(c.id);
      await invoke("agents_reply", { id: c.id, reply });
    });
  },
  setup: (q, on) => {
    const channel = new Channel<SetupPage>();
    channel.onmessage = on;
    return invoke<AgentEnd>("agents_setup", { q, on: channel });
  },
  enter: (agent, text) => invoke("agents_enter", { agent, text }),
  cancel: (agent) => invoke("agents_cancel", { agent }),
  services: () => invoke("agents_services"),
  address: () => invoke("agents_address"),
};
export const native = (): Partial<Host> => ({
  files, agents, speech,
  keys: { get: (owner) => invoke("key_get", { owner }), set: (owner, value) => invoke("key_set", { owner, value }) },
  onClose: (f) => hear<null>("closing", () => void f().catch(() => {}).then(() => invoke("close"))),
  visit: (url) => void invoke("open_url", { url }),
  fullscreen: (on) => invoke("set_fullscreen", { on }),
});
