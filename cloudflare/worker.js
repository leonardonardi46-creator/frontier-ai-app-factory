import { DurableObject } from "cloudflare:workers";

const PORT = 3000;
const HEALTH_PATH = "/api/health";
const INACTIVITY_TIMEOUT_MS = 10 * 60 * 1000;
const STARTUP_ATTEMPTS = 100;
const STARTUP_RETRY_MS = 300;

const CONTAINER_ENV_KEYS = [
  "DATABASE_URL",
  "AI_PROVIDER",
  "NVIDIA_API_KEY",
  "NVIDIA_MODEL",
  "NVIDIA_CHAT_MODEL",
  "NVIDIA_VISION_MODEL",
  "NVIDIA_IMAGE_MODEL",
  "OPENAI_API_KEY",
  "OPENAI_MODEL",
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_MODEL",
  "OLLAMA_BASE_URL",
  "OLLAMA_MODEL",
  "BLOB_READ_WRITE_TOKEN",
  "BLOB_WEBHOOK_PUBLIC_KEY",
];

export class FrontierAppContainer extends DurableObject {
  starting;
  monitoring;

  constructor(ctx, env) {
    super(ctx, env);
    if (ctx.container?.running) {
      void ctx.blockConcurrencyWhile(() =>
        ctx.container.setInactivityTimeout(INACTIVITY_TIMEOUT_MS),
      );
      this.observeExit();
    }
  }

  async fetch(request) {
    const appOrigin = new URL(request.url).origin;
    this.starting ??= this.startAndWaitForPort(appOrigin).finally(() => {
      this.starting = undefined;
    });
    await this.starting;

    const url = new URL(request.url);
    url.protocol = "http:";
    url.host = "container";
    const forwarded = new Request(url, request);
    forwarded.headers.delete("host");
    forwarded.headers.set("x-forwarded-host", new URL(request.url).host);
    forwarded.headers.set("x-forwarded-proto", new URL(request.url).protocol.slice(0, -1));
    return this.ctx.container.getTcpPort(PORT).fetch(forwarded);
  }

  async startAndWaitForPort(appOrigin) {
    const container = this.ctx.container;
    if (!container) throw new Error("FRONTIER container binding is unavailable");

    if (!container.running) {
      const env = {
        NODE_ENV: "production",
        PORT: String(PORT),
        HOSTNAME: "0.0.0.0",
        APP_URL: this.env.APP_URL || appOrigin,
      };
      for (const key of CONTAINER_ENV_KEYS) {
        const value = this.env[key];
        if (typeof value === "string" && value.length > 0) env[key] = value;
      }

      container.start({
        image: container.images.base,
        instance: "standard-1",
        enableInternet: true,
        env,
      });
    }

    this.observeExit();
    await container.setInactivityTimeout(INACTIVITY_TIMEOUT_MS);
    const port = container.getTcpPort(PORT);

    for (let attempt = 0; attempt < STARTUP_ATTEMPTS; attempt += 1) {
      try {
        const response = await port.fetch(`http://container${HEALTH_PATH}`, {
          signal: AbortSignal.timeout(1000),
        });
        await response.body?.cancel();
        if (response.ok) return;
      } catch {
        // The container may still be booting; retry the health probe.
      }
      await scheduler.wait(STARTUP_RETRY_MS);
    }

    throw new Error(`FRONTIER app container did not become ready on port ${PORT}`);
  }

  observeExit() {
    if (this.monitoring || !this.ctx.container) return;
    this.monitoring = this.ctx.container.monitor()
      .then(() => console.log("FRONTIER app container exited"))
      .catch((error) => console.error("FRONTIER app container failed", error))
      .finally(() => {
        this.monitoring = undefined;
      });
    this.ctx.waitUntil(this.monitoring);
  }
}

const worker = {
  async fetch(request, env) {
    const id = env.FRONTIER_APP.idFromName("frontier-app-singleton");
    return env.FRONTIER_APP.get(id).fetch(request);
  },
};

export default worker;
