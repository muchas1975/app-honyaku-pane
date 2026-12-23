"""Run with python3 -B test_hook.py. Uses a temporary local Codex home."""
import fcntl
import json
import os
from pathlib import Path
import tempfile
from unittest.mock import patch
from uuid import uuid4

import hook

with tempfile.TemporaryDirectory() as tmp:
    home = Path(tmp).resolve()
    sid = str(uuid4())
    transcript = home / "sessions" / ("rollout-" + sid + ".jsonl")
    transcript.parent.mkdir()
    payload = dict(hook_event_name="UserPromptSubmit", session_id=sid, transcript_path=str(transcript))
    with patch.dict(os.environ, CODEX_HOME=str(home), PLUGIN_DATA=str(home / "data folder")):
        for origin, allowed in [("Codex Desktop", True), ("codex_cli_rs", False)]:
            data = {"type": "session_meta", "payload": dict(id=sid, originator=origin, source="vscode")}
            transcript.write_text(json.dumps(data) + "\nnot json")
            assert hook.desktop(payload) == allowed
        assert not hook.desktop(dict(payload, hook_event_name="Stop"))
        assert not hook.desktop(dict(payload, session_id=str(uuid4())))
        dest = hook.data_directory()
        assert dest == home / "data folder"
        state = dest / "state"
        assert hook.status(dest) is None
        with state.open("w") as f:
            fcntl.flock(f, fcntl.LOCK_EX)
            f.write("ready 1234\n")
            f.flush()
            assert hook.start(dest) == "ready"
            state.write_text("paused 1234\n")
            assert hook.start(dest) == "paused"
        assert hook.status(dest) is None

print("Desktop filtering, data directory and status lock checks passed.")
