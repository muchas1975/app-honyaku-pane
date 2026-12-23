"""Codex Desktop prompt hook. Build locally and keep the translator out of the plugin cache."""
import fcntl
import hashlib
import json
import os
from pathlib import Path
import platform
import subprocess
import sys
import tempfile
import time
from uuid import UUID

ROOT = Path(__file__).resolve().parent
SOURCES = ("App.swift", "LocalTranslator.swift", "Transcript.swift", "Pane.swift", "build.sh")
ENGLISH = (
    "[Honyaku Pane] This turn only: Japanese translation is active in the conversation. "
    "Use English as your working language. Write progress updates and the final reply in "
    "concise English even for Japanese requests. Put literal commands, file names and "
    "identifiers in backticks. Honor explicit language preferences and the intended "
    "language of deliverables."
)
JAPANESE = "[Honyaku Pane] このターンは翻訳表示を確認できません。言語の指定がなければ日本語で回答してください。"
HELP = {
    "access": "Macの「プライバシーとセキュリティ」→「アクセシビリティ」でCodexを実行するアプリの許可を確認してください。",
    "model": "Appleの高品質な英日翻訳を利用できません。英語・日本語の言語データと対応機種を確認してください。",
    "build": "ビルドに失敗しました。macOS 26.4以上、対応するmacOS SDK、Swiftを確認してください。",
    "data": "プラグインの保存先を確認できません。Codexを更新してください。",
}


def desktop(payload):
    if payload.get("hook_event_name") != "UserPromptSubmit":
        return False
    sid = str(UUID(payload["session_id"]))
    home = Path(os.environ.get("CODEX_HOME") or Path.home() / ".codex").resolve()
    src = Path(payload["transcript_path"]).resolve(strict=True)
    if (home / "sessions" not in src.parents or not src.name.endswith(sid + ".jsonl")
            or not src.is_file() or src.stat().st_uid != os.getuid()):
        return False
    # Read only the first record, never the subsequent messages.
    with src.open("rb") as stream:
        header = json.loads(stream.readline(1024 * 1024))
    meta = header.get("payload", {})
    return (header.get("type") == "session_meta" and meta.get("id") == sid
            and meta.get("originator") == "Codex Desktop" and meta.get("source") == "vscode")


def data_directory():
    dest = Path(os.environ.get("PLUGIN_DATA", ""))
    if not dest.is_absolute() or dest.is_symlink():
        raise ValueError("PLUGIN_DATA")
    dest.mkdir(mode=0o700, parents=True, exist_ok=True)
    info = dest.stat()
    if info.st_uid != os.getuid() or info.st_mode & 0o022:
        raise ValueError("Unsafe PLUGIN_DATA permissions")
    return dest.resolve()


def status(dest):
    path = dest / "state"
    if not path.is_file() or path.is_symlink():
        return None
    with path.open("rb") as state:
        try:
            fcntl.flock(state, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return state.read(40).partition(b" ")[0].decode("ascii")
    return None


def prepare(dest):
    digest = hashlib.sha256()
    for name in SOURCES:
        digest.update((ROOT / name).read_bytes())
    target = dest / ("HonyakuPane-" + digest.hexdigest()[:16])
    if not target.is_symlink() and target.is_file() and os.access(target, os.X_OK):
        return target
    with tempfile.TemporaryDirectory(dir=dest) as tmp:
        binary = Path(tmp) / "HonyakuPane"
        subprocess.run(["/bin/sh", str(ROOT / "build.sh"), str(binary)],
                       cwd=ROOT, stdout=sys.stderr, check=True, timeout=75)
        binary.chmod(0o700)
        os.replace(binary, target)
    return target


def start(dest):
    current = status(dest)
    if current is None:
        try:
            binary = prepare(dest)
        except (OSError, subprocess.SubprocessError):
            return "build"
        env = {k: os.environ[k] for k in ("HOME", "USER", "LOGNAME", "TMPDIR", "LANG", "__CF_USER_TEXT_ENCODING")
               if k in os.environ}
        env["HONYAKU_PLUGIN_ROOT"] = str(ROOT)
        process = subprocess.Popen([str(binary)], cwd=dest, env=env, stdin=subprocess.DEVNULL,
                                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                   start_new_session=True)
    else:
        process = None
    deadline = time.monotonic() + 1.5
    while current not in ("ready", "paused", "access", "model") and time.monotonic() < deadline:
        time.sleep(0.05)
        current = status(dest)
        if process and process.poll() is not None and current is None:
            file = dest / "state"
            if file.is_file() and not file.is_symlink():
                with file.open("rb") as stream:
                    reason = stream.read(40).partition(b" ")[0].decode("ascii")
                return reason if reason in ("access", "model") else "idle"
            return "idle"
    return current


def main():
    if platform.system() != "Darwin":
        return
    try:
        if not desktop(json.load(sys.stdin)):
            return
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        return
    try:
        state = start(data_directory())
    except (OSError, ValueError):
        state = "data"
    result = {"hookSpecificOutput": {
        "hookEventName": "UserPromptSubmit", "additionalContext": ENGLISH if state == "ready" else JAPANESE
    }}
    if state in HELP:
        result["systemMessage"] = "Honyaku Pane — " + HELP[state]
    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    os.umask(0o077)
    main()
