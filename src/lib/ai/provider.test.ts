import { afterEach, describe, expect, it, vi } from "vitest";
import { NvidiaProvider } from "./provider";

const originalApiKey = process.env.NVIDIA_API_KEY;
const originalChatModel = process.env.NVIDIA_CHAT_MODEL;
const originalVisionModel = process.env.NVIDIA_VISION_MODEL;
const originalImageModel = process.env.NVIDIA_IMAGE_MODEL;

afterEach(() => {
  vi.unstubAllGlobals();
  for (const [name, value] of [
    ["NVIDIA_API_KEY", originalApiKey],
    ["NVIDIA_CHAT_MODEL", originalChatModel],
    ["NVIDIA_VISION_MODEL", originalVisionModel],
    ["NVIDIA_IMAGE_MODEL", originalImageModel],
  ] as const) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }

});

describe("NVIDIA provider", () => {
  it("uses the NVIDIA NIM endpoint and returns generated TSX", async () => {
    process.env.NVIDIA_API_KEY = "test-key";
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({
        choices: [{ message: { content: "```tsx\nexport default function App() { return <main />; }\n```" } }],
      })),
    );
    vi.stubGlobal("fetch", fetchMock);

    const code = await new NvidiaProvider().generate({
      instruction: "Create an app",
      currentCode: "",
      requirements: [],
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "https://integrate.api.nvidia.com/v1/chat/completions",
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: "Bearer test-key" }),
        body: expect.stringContaining('"model":"nvidia/nemotron-3.5-lightning-30b-a3b"'),
      }),
    );
    expect(code).toBe("export default function App() { return <main />; }");
  });

  it("fails explicitly when the API key is missing", async () => {
    delete process.env.NVIDIA_API_KEY;

    await expect(new NvidiaProvider().generate({
      instruction: "Create an app",
      currentCode: "",
      requirements: [],
    })).rejects.toThrow("NVIDIA_API_KEY is not configured");
  });

  it("uses the vision model for chat messages with images", async () => {
    process.env.NVIDIA_API_KEY = "test-key";
    process.env.NVIDIA_VISION_MODEL = "test/vision-model";
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({
        choices: [{ message: { content: "This image shows a cat." } }],
      })),
    );
    vi.stubGlobal("fetch", fetchMock);

    const message = await new NvidiaProvider().chat([{
      role: "user",
      content: [
        { type: "text", text: "What is in this image?" },
        { type: "image_url", image_url: { url: "data:image/png;base64,dGVzdA==" } },
      ],
    }]);

    expect(fetchMock).toHaveBeenCalledWith(
      "https://integrate.api.nvidia.com/v1/chat/completions",
      expect.objectContaining({ body: expect.stringContaining('"model":"test/vision-model"') }),
    );
    expect(message).toBe("This image shows a cat.");
  });

  it("returns an NVIDIA-generated image as a data URL", async () => {
    process.env.NVIDIA_API_KEY = "test-key";
    process.env.NVIDIA_IMAGE_MODEL = "test/image-model";
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ image: "aW1hZ2U=" })),
    );
    vi.stubGlobal("fetch", fetchMock);

    const image = await new NvidiaProvider().generateImage("A mountain landscape");

    expect(fetchMock).toHaveBeenCalledWith(
      "https://ai.api.nvidia.com/v1/genai/test/image-model",
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: "Bearer test-key" }),
        body: expect.stringContaining('"prompt":"A mountain landscape"'),
      }),
    );
    expect(image).toBe("data:image/jpeg;base64,aW1hZ2U=");
  });
  it("uses a selected app-builder model instead of the server default", async () => {
    process.env.NVIDIA_API_KEY = "test-key";
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ choices: [{ message: { content: "export default function App() { return <main />; }" } }] })),
    );
    vi.stubGlobal("fetch", fetchMock);
    await new NvidiaProvider().generate({ instruction: "Create an app", currentCode: "", requirements: [], model: "nvidia/test-builder" });
    expect(fetchMock).toHaveBeenCalledWith(
      "https://integrate.api.nvidia.com/v1/chat/completions",
      expect.objectContaining({ body: expect.stringContaining('"model":"nvidia/test-builder"') }),
    );
  });

  it("uses a selected chat model for text-only conversations", async () => {
    process.env.NVIDIA_API_KEY = "test-key";
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ choices: [{ message: { content: "Hello" } }] })));
    vi.stubGlobal("fetch", fetchMock);
    await new NvidiaProvider().chat([{ role: "user", content: "Hello" }], "nvidia/test-chat");
    expect(fetchMock).toHaveBeenCalledWith(
      "https://integrate.api.nvidia.com/v1/chat/completions",
      expect.objectContaining({ body: expect.stringContaining('"model":"nvidia/test-chat"') }),
    );
  });

  it("uses a selected vision model for messages containing images", async () => {
    process.env.NVIDIA_API_KEY = "test-key";
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ choices: [{ message: { content: "An image" } }] })));
    vi.stubGlobal("fetch", fetchMock);
    await new NvidiaProvider().chat([{
      role: "user",
      content: [{ type: "image_url", image_url: { url: "data:image/png;base64,dGVzdA==" } }],
    }], "nvidia/text-model", "nvidia/test-vision");
    expect(fetchMock).toHaveBeenCalledWith(
      "https://integrate.api.nvidia.com/v1/chat/completions",
      expect.objectContaining({ body: expect.stringContaining('"model":"nvidia/test-vision"') }),
    );
  });

  it("uses a selected image generation model", async () => {
    process.env.NVIDIA_API_KEY = "test-key";
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ image: "aW1hZ2U=" })));
    vi.stubGlobal("fetch", fetchMock);
    await new NvidiaProvider().generateImage("A landscape", "nvidia/test-image");
    expect(fetchMock).toHaveBeenCalledWith(
      "https://ai.api.nvidia.com/v1/genai/nvidia/test-image",
      expect.any(Object),
    );
  });

  it("returns NVIDIA tool calls for connected plugin actions", async () => {
    process.env.NVIDIA_API_KEY = "test-key";
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      choices: [{ message: { content: "", tool_calls: [{ id: "call_1", type: "function", function: { name: "frontier_github_list_repositories_conn1", arguments: "{}" } }] } }],
    })));
    vi.stubGlobal("fetch", fetchMock);
    const result = await new NvidiaProvider().chatWithTools([{ role: "user", content: "Show my repositories" }], [{
      type: "function", function: { name: "frontier_github_list_repositories_conn1", description: "List repositories", parameters: { type: "object", properties: {}, additionalProperties: false } },
    }]);
    expect(result.toolCalls).toHaveLength(1);
    expect(result.toolCalls[0].function.name).toContain("list_repositories");
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toMatchObject({ tool_choice: "auto" });
  });

});
