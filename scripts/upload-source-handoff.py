"""Attach verified archives to a NEW private source-handoff prerelease."""
import hashlib
import http.client
import json
import os
import sys
import urllib.parse
import urllib.request
from pathlib import Path

root = Path(sys.argv[1]).resolve()
repo = os.environ["GITHUB_REPOSITORY"]
token = os.environ["GH_TOKEN"]
base = "https://api.github.com/repos/" + repo
headers = {"Authorization": "Bearer " + token, "Accept": "application/vnd.github+json",
           "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "twin-stars-source-handoff"}

def request(method, url, data=None):
    body = json.dumps(data).encode("utf-8") if data is not None else None
    req = urllib.request.Request(url, data=body, headers={**headers, "Content-Type": "application/json"}, method=method)
    with urllib.request.urlopen(req, timeout=90) as response:
        return json.load(response)

metadata = request("GET", base)
if metadata.get("private") is not True:
    raise RuntimeError("Source handoff requires the existing private repository")
validation = json.loads((root / "VALIDATION.json").read_text(encoding="utf-8"))
if validation.get("packagedApplicationSmoke") != "passed":
    raise RuntimeError("Missing passing validation")
expected = {}
for line in (root / "SHA256SUMS.txt").read_text().splitlines():
    checksum, name = line.split("  ", 1)
    if Path(name).name != name:
        raise RuntimeError("Invalid asset name")
    expected[name] = checksum
expected["SHA256SUMS.txt"] = hashlib.sha256((root / "SHA256SUMS.txt").read_bytes()).hexdigest()
if len(expected) != 6:
    raise RuntimeError("Expected exactly six handoff assets")
tag = "source-handoff-v0.1.86-" + os.environ["GITHUB_RUN_ID"] + "-" + os.environ["GITHUB_RUN_ATTEMPT"]
release = request("POST", base + "/releases", {
    "tag_name": tag, "target_commitish": os.environ["GITHUB_SHA"],
    "name": "V0.1.86 源码、构建说明与完整脱敏项目",
    "body": "私有源码交付。应用源码固定为 d46549e9b59defa50fe164d50157fd9638195c08（v0.1.86）。\n\n"
            "包含原始源码、构建说明、附 Office 运行资源的脱敏完整项目、脱敏报告、验收报告和 SHA-256。\n"
            "冻结依赖、测试、Windows 打包、源文件及许可证审计、Office 转换和打包程序验收通过后上传。\n\n"
            "这是源码交付存档，不发布新客户端，不移动原 v0.1.86 标签，不改变公开更新通道。\n"
            "原始源码包含私有内部文档；对外协作应使用脱敏工程包并遵守源码授权。",
    "draft": True, "prerelease": True, "make_latest": "false",
})
upload_base = release["upload_url"].split("{", 1)[0]
for name, expected_sha in expected.items():
    file = root / name
    h = hashlib.sha256()
    with file.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            h.update(chunk)
    if h.hexdigest() != expected_sha:
        raise RuntimeError("Local handoff checksum mismatch: " + name)
    url = urllib.parse.urlsplit(upload_base + "?name=" + urllib.parse.quote(name))
    if url.scheme != "https" or url.hostname != "uploads.github.com":
        raise RuntimeError("Unexpected GitHub upload endpoint")
    connection = http.client.HTTPSConnection(url.hostname, timeout=600)
    connection.putrequest("POST", url.path + "?" + url.query)
    for key, value in headers.items():
        connection.putheader(key, value)
    connection.putheader("Content-Type", "application/octet-stream")
    connection.putheader("Content-Length", str(file.stat().st_size))
    connection.endheaders()
    with file.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            connection.send(chunk)
    response = connection.getresponse()
    data = response.read()
    status = response.status
    connection.close()
    if status != 201:
        raise RuntimeError("GitHub asset upload failed: HTTP " + str(status) + " (" + name + ")")
    asset = json.loads(data)
    if asset.get("size") != file.stat().st_size or asset.get("digest") != "sha256:" + expected_sha:
        raise RuntimeError("GitHub asset integrity mismatch: " + name)
    print(json.dumps({"asset": name, "bytes": asset["size"], "sha256": expected_sha}))
assets = request("GET", base + "/releases/" + str(release["id"]) + "/assets")
if {a["name"] for a in assets} != set(expected):
    raise RuntimeError("Incomplete remote handoff")
published = request("PATCH", base + "/releases/" + str(release["id"]), {"draft": False, "prerelease": True, "make_latest": "false"})
print("Private handoff: " + published["html_url"])
with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as summary:
    summary.write("## V0.1.86 private source handoff\n\n" + published["html_url"] + "\n\n")
    summary.write("Six assets uploaded and their GitHub SHA-256 digests verified. Public client release unchanged.\n")
