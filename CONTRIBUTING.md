# 贡献说明 / Contributing to TestKit

[中文](#中文) · [English](#english)

## 中文

### 不改代码也能参与

- **复现问题。** 复制[缺陷反馈模板](.github/ISSUE_TEMPLATE/bug_report.md)，任选一种语言填写最小虚构输入、步骤、环境、预期、实测和频次。在已有页面验证即可，无需安装开发环境。附件和提交号可选。证据只提供已脱敏的局部内容，避免分享公司原始模板、真实人员或客户数据、密钥、完整剪贴板和未检查的压缩包。
- **修正文档。** 给出文件或标题、原句、改法和核对步骤。涉及共用流程时对照另一种语言。只改文案时，按受影响的链接或步骤验收即可。
- **补充测试。** 先写下独立预期。5 KB 应正好有 5,000 字节，5 KiB 应有 5,120 字节。在「指定大小文件生成器」下载实际 TXT，用 `wc -c` 核对文件长度。用 Finder 时，读取「显示简介」的「大小」中以字节为单位的文件长度，磁盘占用是另一个指标。演练报告请标明模拟结果。

### 修改代码并准备评审

一次处理一个问题。先读[需求](docs/PRD.md)和对应的验收样例，例如[整数边界样例](examples/integer-boundaries.json)，写清原行为和预期。修复缺陷时，尽量先写出能暴露问题的测试，再修复并回归。依据需求或独立计算写预期，避免用被测函数生成预期。核心规则变化时，同步需求、验收样例和[路线图中的开发任务](docs/ROADMAP.md)。

已取得源码后，建议使用 Node.js 24。在含 `package.json` 的目录按[本地命令](#commands)安装与启动，打开终端实际输出的地址。`npm test` 跑单测，`npm run build` 做类型检查和生产构建，端到端测试用默认 Chromium 操作验证浏览器流程。端到端命令适用于 macOS/Linux 终端，需先安装与项目匹配的 Chromium。测试会自己启动开发服务，运行前确认 4173 端口空闲。若是自己的预览占用，请先停止自己的服务。若由他人占用，请协调后再运行。其他手工检查见[手工验收指南](docs/MANUAL-TEST.md)。

给评审的说明应包含目的、影响范围、验证方法和实际结果、未测项。只记录自己实测的环境。涉及生成文件时，打开实际下载件核对内容和类型，并记录结果。维护者另按[需求中的 Q03](docs/PRD.md#5-全局质量与发布门槛)在安装版 Chrome、Safari、Edge、Firefox 复验受影响路径。GitHub Actions 云端运行和 Ubuntu 系统依赖安装待验证。当前可在本地准备贡献材料。

## English

### Contribute without changing code

- **Reproduce a problem.** Copy the [bug report template](.github/ISSUE_TEMPLATE/bug_report.md) and fill it in once, in either language. Give a minimal fictional input, steps, environment, expected result, observed result, and frequency. Use the page you already have open. Attachments and commit IDs are optional. Share only sanitized excerpts. Leave out original company templates, real employee or customer data, keys, full clipboard contents, and unreviewed archives.
- **Correct the docs.** Give the file or heading, original wording, suggested wording, and how to verify it. Check the other language when a shared step changes. For wording edits, checking the affected links or steps is enough.
- **Add a test.** Write the expected values independently first. 5 KB is exactly 5,000 bytes and 5 KiB is 5,120 bytes. In **指定大小文件生成器** (File size generator), click **下载单个 TXT** (Download one TXT) and check the downloaded length with `wc -c`. In Finder’s Get Info, use the file length in bytes from Size. Space used on disk is a separate value. Mark any simulated result as such.

### Change code and prepare for review

Handle one problem at a time. Start with the [requirements (Chinese)](docs/PRD.md) and the relevant fixture, such as the [integer boundary examples](examples/integer-boundaries.json). Describe the original and expected behavior. When fixing a bug, first write a test that exposes it if possible, then fix it and run the affected checks. Derive expected results from the requirement or an independent calculation. For a core rule change, update the requirement, acceptance fixture, and [development task in the roadmap (Chinese)](docs/ROADMAP.md) together.

With the source on your computer, use Node.js 24 if possible. Run the [local commands](#commands) from the directory containing `package.json` and open the URL printed in your terminal. `npm test` runs unit tests. `npm run build` checks TypeScript and builds for production. The end-to-end tests exercise browser flows in the default Chromium. Install the project's matching Chromium first. The end-to-end commands below are for macOS and Linux terminals. The suite starts its own dev server and needs port 4173 free. Stop your own preview if it uses the port, or coordinate with its owner. See [manual checks (Chinese)](docs/MANUAL-TEST.md) for other verification steps.

For review, describe the purpose, affected behavior, checks and results, and anything you did not test. Record the environments you actually used. For generated files, open the downloads, verify the contents and types, and record what you found. Maintainers use [Q03 in the requirements (Chinese)](docs/PRD.md#5-全局质量与发布门槛) for affected paths in installed Chrome, Safari, Edge, and Firefox. Cloud runs in GitHub Actions and Ubuntu system dependency installation are pending. You can prepare contribution materials locally.

## Commands

### 启动 / Start

```sh
npm ci
npm run dev
```

### 检查 / Check

```sh
npm test
npm run build
npx playwright install chromium --only-shell
env -u TESTKIT_BROWSER_CHANNEL npm run test:e2e
```
