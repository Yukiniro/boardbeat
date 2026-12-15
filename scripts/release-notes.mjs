import { existsSync, readFileSync } from "node:fs";

const installNote =
  '下载对应系统的安装包。macOS 首次打开请在 Finder 中右键点击应用并选择"打开"；Windows 如遇 SmartScreen 提示，点"更多信息 → 仍要运行"。';

function versionArgument() {
  const version = process.argv[2];
  if (process.argv.length > 3 || typeof version !== "string" || version.length === 0) {
    console.error("usage: node scripts/release-notes.mjs <version>");
    process.exit(1);
  }
  return version;
}

function changelogSection(markdown, version) {
  const lines = markdown.split("\n");
  const start = lines.indexOf(`## ${version}`);
  if (start === -1) return "";
  let end = lines.findIndex((line, index) => index > start && line.startsWith("## "));
  if (end === -1) end = lines.length;
  return lines
    .slice(start + 1, end)
    .join("\n")
    .trim();
}

const version = versionArgument();
const section = existsSync("CHANGELOG.md")
  ? changelogSection(readFileSync("CHANGELOG.md", "utf8"), version)
  : "";

process.stdout.write(section.length > 0 ? `${section}\n\n${installNote}\n` : `${installNote}\n`);
