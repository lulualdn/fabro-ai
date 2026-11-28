# Models and engines

Fabro runs open models on your computer with **llama.cpp**, the engine used by most local AI apps. You can also add online providers when you want a bigger model.

## Pick a model
At first start, Fabro measures your computer (graphics card, video memory, RAM) and suggests a model that fits. You can change it at any time in **Settings → Models**.

| Your machine | What runs well |
| --- | --- |
| 4–6 GB of video memory | small models (3–4B): quick answers, simple tasks |
| 8–12 GB (e.g. RTX 3060) | 7–14B models: everyday work, documents, code |
| 16 GB and more | 20–30B models: long tasks, harder code |
| No graphics card | small models on the processor, slower |

Not sure? The [Can my PC run it?](can-i-run.html) page answers before you download anything.

## Speed
- **Measure again** (Settings → Models) tries the engine builds for your machine (CUDA, Vulkan, Metal or CPU) and keeps the fastest.
- **Engines** (Models and engines page): besides llama.cpp, Fabro can run ik_llama.cpp (your own build), MLX (Mac with Apple Silicon), LiteRT-LM (small Gemma models, also on NPU) and Strata (very large MoE models split between graphics card, RAM and SSD, 32 GB of RAM or more).
- The **arena** tries them on your machine for each model: llama.cpp alone and with MTP, n-gram or DFlash, then each installed engine. It measures speed, first word and long-text reading, runs 6 quality checks (including two tool calls), eliminates what breaks, and keeps the fastest. If the winner fails, llama.cpp takes over at once. After an engine update, the arena runs again by itself.
- Games and video editing share the graphics card with Fabro. Close them for long tasks.

## Small model by default, big model when needed
Keep a quick model for everyday work. When an answer needs more, the **Ask the big model** button sends the same conversation to a bigger model (local or online), without starting over.

## Online providers
In Settings, add a key for OpenAI, Anthropic, Gemini, Mistral, OpenRouter, Groq or any OpenAI-compatible service. Once the key is typed, the provider's model list appears. Keys stay on your computer, and only the messages you send to that model leave it.

## Images
A model that can see reads the pictures you attach. A model that can't asks Fabro Cloud's vision model to describe them first, then answers from that description. Fabro tells you when this happens.

## Context
Each model has a context window: how much text it can keep in mind at once. Fabro builds its instructions to fit it. It reads long documents and [knowledge bases](docs-projects.html) in parts rather than all at once.
