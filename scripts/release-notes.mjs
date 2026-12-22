import { existsSync, readFileSync } from "node:fs";

const installNote =
  "<!-- boardbeat-install -->\n从 0.3.1 或更早版本升级，请退出 BoardBeat，下载对应系统的安装包并覆盖原有副本。后续可从设置中的「关于」检查更新。macOS 使用临时签名，升级后可能需要重新授权输入监控。在「系统设置 → 隐私与安全性 → 输入监控」移除旧副本，添加当前应用并重新启动 BoardBeat。Windows 安装包未做系统代码签名，系统策略可能阻止运行。";

function versionArgument() {
  const version = process.argv[2];
  if (process.argv.length > 3 || typeof version !== "string" || version.length === 0) {
    console.error("usage: node scripts/release-notes.mjs <version>");
    process.exit(1);
  }
  return version;
}

function changelogSection(markdown, version) {
  const lines = markdown.split(/\r?\n/);
  const start = lines.indexOf(`## ${version}`);
  if (start === -1) return "";
  let end = lines.findIndex((line, index) => index > start && line.startsWith("## "));
  if (end === -1) end = lines.length;
  return lines
    .slice(start + 1, end)
    .filter((line) => !/^### (Major|Minor|Patch) Changes$/.test(line))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const version = versionArgument();
const section = existsSync("CHANGELOG.md")
  ? changelogSection(readFileSync("CHANGELOG.md", "utf8"), version)
  : "";

process.stdout.write(section.length > 0 ? `${section}\n\n${installNote}\n` : `${installNote}\n`);
