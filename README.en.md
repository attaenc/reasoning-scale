# Reasoning Scale · 推理刻度

[简体中文](README.md) · **English** · [Detailed guide in Chinese](docs/guide.zh-CN.md)

Reasoning Scale is an independent Windows companion for Codex. It estimates how much reasoning a task needs from the prompt, relevant project structure, and the impact of a mistake. A label change can stay on Light, while a duplicate charge across services calls for deeper investigation. **The default classifier runs locally and makes no model request.**

![The compact status bar shows the current project and the High setting](dist/原生状态条.png)

## Choose an entry point

| Goal | Download or source | How it works |
| --- | --- | --- |
| Keep using the native Codex composer | [Native Assistant 3.0](dist/推理刻度-原生助手.exe) | Adjusts the native menu through Windows UI Automation. You send the message. |
| Set effort explicitly on each turn | [Codex Popup 2.2](dist/推理刻度-Codex自动版.exe) | Starts a separate conversation and passes `effort` when submitting a turn. |
| Evaluate a prompt or project offline | [Standalone HTML](dist/推理刻度.html) · [Windows launcher](dist/推理刻度.exe) | Shows a recommendation and a prompt you can copy. |
| Integrate with a script | [CLI](cli.cjs) | Prints text or JSON without submitting a request. |

On GitHub, open a file and select **Download raw file**, or download the repository and look in `dist/`. The Windows executables are unsigned. The standalone HTML runs in a browser without an account. The app UI and explanatory text are primarily in Chinese.

## Use the native composer

1. Open Codex desktop on Windows x64 and sign in. Run `推理刻度-原生助手.exe`. A draggable status bar appears near the top right.
2. Type in the native composer and pause for about a second. The assistant reads the draft and briefly opens the effort menu if a change is needed.
3. Wait for the green status, check the setting in Codex, then press **Enter**. An amber `建议` means the change is unconfirmed. Sending immediately can apply the previous setting.
4. Right-click the bar for automatic switching, recommendations only (`只推荐`), pause (`暂停`), or exit (`退出`). Select recommendations only before choosing an effort you want to keep.

The assistant leaves sending and permission approvals to you. It only adjusts upcoming turns and caps automatic selection at `xhigh`. The last setting may persist after exit. Menu layouts, focus changes, display scaling, and app updates can affect detection. Check the native control if the displays disagree.

### Local answers and usage

![The local answer for 1.5 kilograms in grams is 1500 grams](dist/本地即时答案.png)

The assistant can answer simple arithmetic, percentages, selected unit conversions, and calendar questions directly below the bar. **If the local answer is enough, clear the draft.** Pressing Enter still sends it to Codex.

Light can count toward usage. The assistant reports Instant only when it reads that label from a compatible native menu. The Instant path has only been tested with simulated controls. Actual usage depends on your client and account. The tool cannot guarantee savings or prevent hallucinations.

## Separate popup

![The standalone composer following a project and estimating High effort](dist/浮窗预览.png)

The popup follows local projects registered in the desktop app. Press **Ctrl + K** to pin the conversation to a project. It protects drafts when the target changes and keeps the working directory fixed during a task. File access starts read-only. You can enable editing before the first submission.

Local classification is the default. The optional short-prompt mode makes one extra `low` request and accepts a single digit from 1 to 4. The classifier sees the beginning and end of long prompts. The main request receives the entire original prompt at the selected effort. Invalid results and timeouts fall back to local rules. The extra request can add latency and count toward usage. [Prompt templates in Chinese](dist/低开销推理提示词.txt)

## Offline CLI

Use Node.js 20 or newer. No third-party runtime packages are required. Run these examples from the repository root.

```bash
node cli.cjs "Investigate duplicate charges across the order and payment services" --json
node cli.cjs "Add tests for the CSV merge script" --project . --priority balanced --json
```

The first example returns `"effort": "high"` and `"status": "verify"`. Check payment records and retry logs before drawing a conclusion. Integrations should read `status` before applying `effort`.

| `effort` | Typical task |
| --- | --- |
| `low` | Short answers, translation, rewriting, progress updates |
| `medium` | Routine scripts, comparing options |
| `high` | Careful derivations, cross-module debugging |
| `xhigh` | High-impact migrations or designs with interacting constraints |

`clarify` flags missing requirements, `verify` calls for an evidence check, and `ready` means neither condition triggered. These are heuristic recommendations. Validate the work against tests and evidence.

## Privacy and compatibility

- The native assistant reads a draft only while the recognized Codex window is in the foreground and its composer has focus. It processes text in memory over local process pipes. It does not log keystrokes, read the clipboard, or save draft files.
- The sidebar is the primary source of project information. Stored desktop metadata can lag behind the UI. When the local directory is identifiable, the app samples source files to estimate project size. It cannot follow ChatGPT browser tabs.
- The separate popup uses a loopback service and Codex App Server. Submitted tasks use your account and may include project context. Read-only mode limits file operations.
- This project is unaffiliated with OpenAI. The native integration depends on the desktop app's control layout and metadata format. App updates can require compatibility fixes.

## Build and test

Use WSL 2, Bash, Python 3.10+, the Windows .NET Framework C# compiler, and Codex desktop with its bundled runtime. Keep the checkout on a Windows drive accessible from WSL. Run the following in the project root.

```bash
# Native assistant
python3 tools/bundle-codex.py
bash tools/build-native.sh
bash tools/build-native.sh --test

# Separate popup and offline edition
bash tools/build-codex.sh
python3 tools/build.py
bash tools/build-launcher.sh tools/logo.ico

# Unit tests and isolated local Codex integration tests
node.exe --test tests/*.test.cjs tests/codex-offline.cjs tests/classifier-offline.cjs

# UI tests and verified ZIP
node.exe tests/codex-ui.cjs
node.exe tests/projects-ui.cjs
node.exe tests/ui.cjs
python3 tools/package.py
```

The full test suite uses Windows Node.js 24 and a local `codex.exe`. Integration tests use isolated configuration and a local mock model. UI tests also require Edge and Playwright. The popup requires WebView2. Its first build downloads a pinned SDK from NuGet and verifies its checksum. Packaging writes `dist/推理刻度-完整包.zip` and verifies each entry.
