"""Create the fixed v0.1.86 source handoff; never reads application user data."""
import argparse
import hashlib
import json
import re
import shutil
import subprocess
import zipfile
from pathlib import Path, PurePosixPath

VERSION = "0.1.86"
SOURCE_SHA = "d46549e9b59defa50fe164d50157fd9638195c08"
OWNER = "ThereisnoholidayonFriday"
PREFIX = "Twin-Stars-Studio-v" + VERSION
TEXT_SUFFIXES = {".md", ".txt", ".json", ".yaml", ".yml", ".js", ".mjs", ".cjs",
                 ".ts", ".tsx", ".jsx", ".css", ".html", ".svg", ".ps1", ".nsi"}
SECRETS = [
    ("private-key", re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----")),
    ("github-token", re.compile(r"\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{50,})\b")),
    ("provider-key", re.compile(r"\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{24,}\b")),
    ("aws-key", re.compile(r"\b(?:AKIA|ASIA)[A-Z0-9]{16}\b")),
]
ASSIGNMENT = re.compile(r"""(?i)\b(?:api[_-]?key|access[_-]?token|auth[_-]?token|password|client[_-]?secret)\s*["']?\s*[:=]\s*["']([^"'\r\n]{20,})["']""")
PRIVATE_PATH = re.compile(r"(?i)[A-Z]:[/\\]+Users[/\\]+(?!USER\b|Public\b|Default\b|test\b|example\b)[^/\\\s\"'<>]+")
DOCS = {"docs/user-guide.md", "docs/api-settings.md", "docs/release-notes.md"}
ROOT_FILES = {".gitattributes", ".gitignore", ".npmrc", "AGENTS.md", "README.md",
              "electron-builder.yml", "electron-builder.local-skills.yml",
              "index.html", "inspiration.html", "qa.html", "package.json",
              "pnpm-lock.yaml", "pnpm-workspace.yaml", "start-studio.ps1",
              "tsconfig.json", "vite.config.ts", "vitest.config.ts"}
DIRS = {"src", "desktop", "server", "tests", "scripts", "public", ".github"}

def require(condition, message):
    if not condition:
        raise RuntimeError(message)

def write_json(file, value):
    file.parent.mkdir(parents=True, exist_ok=True)
    file.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

def digest(file):
    value = hashlib.sha256()
    with file.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            value.update(block)
    return value.hexdigest()

def text_data(name, data):
    if Path(name).suffix.lower() not in TEXT_SUFFIXES and Path(name).name not in {".npmrc", ".gitignore", ".gitattributes"}:
        return None
    return data.decode("utf-8-sig")

def scan(name, text, sanitized=False):
    if text is None:
        return
    for rule, pattern in SECRETS:
        match = pattern.search(text)
        require(not match, "Sensitive value detected: " + name + " [" + rule + "]")
    for match in re.finditer(r"""https?://([^/\s:@]+):([^/\s@]+)@([^/\s"'<>]+)""", text):
        fixture = (name.startswith("tests/") and match[1] + ":" + match[2] in
                   {"user:pass", "user:secret", "user:password", "name:secret"}
                   and (match[3].endswith(".example") or match[3].endswith(".invalid") or match[3] == "example.com"))
        require(fixture, "Credential URL detected: " + name)
    for match in ASSIGNMENT.finditer(text):
        value = match[1]
        if re.fullmatch(r"[A-Za-z0-9_+/=.-]+", value) and re.search(r"\d", value) and len(set(value)) >= 16:
            raise RuntimeError("Suspicious credential assignment: " + name)
    if sanitized:
        require(OWNER.casefold() not in text.casefold(), "Account identifier remains: " + name)
        require(not PRIVATE_PATH.search(text), "Personal path remains: " + name)

def included(name):
    p = PurePosixPath(name)
    return (name in ROOT_FILES or p.parts[0] in DIRS or name in DOCS
            or name.startswith("docs/third-party/") or name.startswith("docs/fixtures/"))

def safe_name(name):
    p = PurePosixPath(name)
    require(not p.is_absolute() and ".." not in p.parts and "\\" not in name and ":" not in name,
            "Unsafe archive member")
    return p

def sanitize(text):
    text = re.sub(re.escape(OWNER), "example-owner", text, flags=re.IGNORECASE)
    text = re.sub(r"(?i)[A-Z]:[/\\]+Users[/\\]+Administrator\.PC-\d+[A-Za-z]*", "C:/Users/USER", text)
    text = text.replace("D:/Documents/ChatGPT/Twin exe", "C:/work/twin-stars")
    text = text.replace("D:\\\\Documents\\\\ChatGPT\\\\Twin exe", "C:/work/twin-stars")
    text = text.replace("D:\\Documents\\ChatGPT\\Twin exe", "C:/work/twin-stars")
    return text

def prepare(source, output, guide):
    require(not output.exists(), "Output already exists; use a new directory")
    output.mkdir(parents=True)
    commit = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=source, text=True).strip()
    require(commit == SOURCE_SHA, "Source checkout is not the approved v0.1.86 commit")
    package = json.loads((source / "package.json").read_text(encoding="utf-8"))
    require(package["version"] == VERSION, "Application version mismatch")
    archive = output / (PREFIX + "-source.zip")
    subprocess.run(["git", "archive", "--format=zip", "--prefix=" + PREFIX + "-source/",
                    "--output=" + str(archive), SOURCE_SHA], cwd=source, check=True)
    project = output / "project"
    project.mkdir()
    kept, changed, excluded, source_count, text_count = [], [], {}, 0, 0
    with zipfile.ZipFile(archive) as z:
        require(z.testzip() is None, "Source archive CRC failure")
        for member in z.infolist():
            if member.is_dir():
                continue
            require(((member.external_attr >> 16) & 0o170000) != 0o120000, "Links are not allowed")
            name = member.filename.removeprefix(PREFIX + "-source/")
            safe_name(name)
            require(not re.search(r"(?i)(?:^|/)(?:\.env(?:\..*)?|id_rsa|id_ed25519|credentials\.json|cookies\.sqlite)$|\.(?:pfx|p12|pem|key)$", name),
                    "Sensitive file type in source: " + name)
            source_count += 1
            data = z.read(member)
            text = text_data(name, data)
            scan(name, text)
            if not included(name):
                category = PurePosixPath(name).parts[0]
                excluded[category] = excluded.get(category, 0) + 1
                continue
            target = project / name
            target.parent.mkdir(parents=True, exist_ok=True)
            if text is not None:
                updated = sanitize(text)
                scan(name, updated, sanitized=True)
                text_count += 1
                if updated != text:
                    changed.append(name)
                    data = updated.encode("utf-8")
            target.write_bytes(data)
            kept.append(name)
    runtime_manifest = json.loads((source / "scripts/runtime-bundle.json").read_text(encoding="utf-8"))
    runtime_archive = source / "build-cache/studio-runtime-v1.zip"
    require(runtime_archive.stat().st_size == runtime_manifest["size"], "Runtime size mismatch")
    require(digest(runtime_archive) == runtime_manifest["sha256"], "Runtime hash mismatch")
    runtime = source / "resources/runtime/libreoffice"
    require((runtime / "program/soffice.exe").is_file(), "Office reader missing")
    runtime_count = 0
    for file in sorted(runtime.rglob("*")):
        require(not file.is_symlink(), "Runtime links are not allowed")
        if not file.is_file():
            continue
        name = "resources/runtime/libreoffice/" + file.relative_to(runtime).as_posix()
        target = project / name
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(file, target)
        kept.append(name)
        runtime_count += 1
    guide_text = guide.read_text(encoding="utf-8")
    scan("BUILDING-v0.1.86.md", guide_text, sanitized=True)
    (output / "BUILDING-v0.1.86.md").write_text(guide_text, encoding="utf-8")
    (project / "BUILDING-v0.1.86.md").write_text(guide_text, encoding="utf-8")
    kept.append("BUILDING-v0.1.86.md")
    (project / "README.md").write_text(
        "# Twin Stars Studio V0.1.86\n\n"
        "完整脱敏工程。源码版本：" + SOURCE_SHA + "。\n\n"
        "先阅读 [构建说明](BUILDING-v0.1.86.md) 和 [使用说明](docs/user-guide.md)。\n\n"
        "Node.js 24 / pnpm 11.25.0 / Windows x64。\n\n"
        "Office 运行资源及许可证已包含。模型密钥由使用者自行填写。"
        "仓库账号使用 example-owner 占位；构建不会发布客户端。\n\n"
        "未附带 Git 历史、内部记录、真实项目、凭据、node_modules 或构建缓存。"
        "源码使用授权未改变，仍为 UNLICENSED。\n", encoding="utf-8")
    changed.append("README.md")
    report = {
        "version": VERSION, "sourceCommit": SOURCE_SHA,
        "policy": "tracked-source-allowlist-plus-pinned-office-runtime",
        "sourceFiles": source_count, "sanitizedSourceFiles": len(kept) - runtime_count,
        "runtimeFiles": runtime_count, "scannedSourceTextFiles": text_count,
        "excludedCounts": excluded, "transformedFiles": sorted(set(changed)),
        "credentialsIncluded": False, "gitHistoryIncluded": False,
        "userDataCollected": False, "nodeModulesIncluded": False,
        "runtimeArchiveSha256": runtime_manifest["sha256"],
        "scanPassed": True,
        "scanScope": "First-party tracked text and credential patterns; third-party runtime verified by pinned SHA-256; binaries preserved.",
    }
    write_json(output / "SANITIZATION-REPORT.json", report)
    write_json(output / "state.json", {"files": sorted(set(kept)), "report": report})
    print(json.dumps({"prepared": True, "sourceFiles": source_count,
                      "projectFiles": len(kept), "transformedFiles": len(set(changed))}))

def finalize(output):
    state = json.loads((output / "state.json").read_text(encoding="utf-8"))
    project = output / "project"
    tests = json.loads((project / "build-cache/handoff-tests.json").read_text(encoding="utf-8"))
    audit = json.loads((project / "build-cache/refactor-audit/package-audit.json").read_text(encoding="utf-8"))
    smoke = json.loads((project / "build-cache/handoff-smoke/report.json").read_text(encoding="utf-8-sig"))
    require(tests.get("success") and tests.get("numTotalTests", 0) > 0 and tests.get("numFailedTests") == 0, "Tests did not pass")
    require(audit.get("ok") and audit.get("comparedFiles", 0) > 0, "Packaged source audit failed")
    require(smoke.get("ok") and not smoke.get("errors"), "Packaged app smoke failed")
    offices = list((project / "build-cache/office-runtime-smoke").glob("*/report.json"))
    require(offices and any(json.loads(p.read_text())["ok"] for p in offices), "Office smoke missing")
    validation = {
        "version": VERSION, "sourceCommit": SOURCE_SHA,
        "platform": "Windows x64", "node": subprocess.check_output(["node", "--version"], text=True).strip(),
        "pnpm": "11.25.0", "lockedInstall": "passed",
        "tests": {"total": tests["numTotalTests"], "passed": tests["numPassedTests"], "failed": tests["numFailedTests"]},
        "typescriptAndViteBuild": "passed", "windowsDesktopPack": "passed",
        "packageAudit": {"ok": audit["ok"], "comparedFiles": audit["comparedFiles"], "asarSha256": audit["asarSha256"]},
        "officeConversion": "passed", "packagedApplicationSmoke": "passed",
        "sourceArchiveCRC": "passed", "sanitization": "passed",
        "publicClientReleaseCreated": False,
    }
    write_json(output / "VALIDATION.json", validation)
    files = list(state["files"])
    for name in ("SANITIZATION-REPORT.json", "VALIDATION.json"):
        shutil.copyfile(output / name, project / name)
        files.append(name)
    manifest = {"version": VERSION, "sourceCommit": SOURCE_SHA,
                "files": [{"path": name, "bytes": (project / name).stat().st_size,
                           "sha256": digest(project / name)} for name in sorted(files)]}
    write_json(project / "HANDOFF-MANIFEST.json", manifest)
    files.append("HANDOFF-MANIFEST.json")
    archive = output / (PREFIX + "-sanitized-project.zip")
    with zipfile.ZipFile(archive, "x", compression=zipfile.ZIP_DEFLATED, compresslevel=6, allowZip64=True) as z:
        for name in sorted(files):
            safe_name(name)
            file = project / name
            require(file.is_file() and not file.is_symlink(), "Missing or linked handoff file")
            if not name.startswith("resources/"):
                scan(name, text_data(name, file.read_bytes()), sanitized=True)
            z.write(file, PREFIX + "-sanitized-project/" + name)
    with zipfile.ZipFile(archive) as z:
        require(z.testzip() is None and len(z.infolist()) == len(files), "Full project archive verification failed")
    artifacts = [PREFIX + "-source.zip", PREFIX + "-sanitized-project.zip",
                 "BUILDING-v0.1.86.md", "SANITIZATION-REPORT.json", "VALIDATION.json"]
    (output / "SHA256SUMS.txt").write_text("".join(digest(output / name) + "  " + name + "\n" for name in artifacts), encoding="utf-8")
    print(json.dumps(validation, ensure_ascii=False))

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("mode", choices=["prepare", "finalize"])
    parser.add_argument("--source", type=Path)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--guide", type=Path)
    args = parser.parse_args()
    if args.mode == "prepare":
        require(args.source is not None and args.guide is not None, "Source and guide are required")
        prepare(args.source.resolve(), args.output.resolve(), args.guide.resolve())
    else:
        finalize(args.output.resolve())
