# NVIDIA model configuration

The editor's **AI e modelli** panel loads model IDs from the authenticated server route `GET /api/ai/models`. The route calls NVIDIA NIM's `GET https://integrate.api.nvidia.com/v1/models` endpoint using `NVIDIA_API_KEY`; the key is never sent to the browser.

The panel supports independent model overrides for:
- app generation and code changes (`model`)
- text chat (`model`)
- vision requests with image input (`visionModel`)
- image generation endpoint ID (`NVIDIA_IMAGE_MODEL` override)

An empty selection uses the server environment defaults: `NVIDIA_MODEL`, `NVIDIA_CHAT_MODEL`, and `NVIDIA_VISION_MODEL`. Image generation uses `NVIDIA_IMAGE_MODEL` unless an image endpoint ID is entered in the panel.

The model list is refreshed on panel load and through **Aggiorna**. NVIDIA's catalogue provides model IDs, not a guarantee that every model supports every task. Select a model appropriate to the task; unsupported combinations are reported as provider errors. **Test** sends a small text-only chat completion to verify the configured NVIDIA credential and selected chat model.

The NVIDIA API key must be configured as a server-side environment secret on the hosting platform. Never add it to browser storage, source code, or repository secrets unless a workflow specifically requires it.
