"""Llama al núcleo de la app (core.js) con Node para que GitHub guarde exactamente lo que la app calcula.
Si Node no está (por ejemplo en una PC), regresa None y quien llama usa su cálculo de respaldo."""
import json
import os
import shutil
import subprocess
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RUN = os.path.join(ROOT, "scripts", "core_run.js")
NBA = os.path.join(ROOT, "data", "nba.json")


def call(cmd, live, *args, log=print):
    node = shutil.which("node")
    if not node:
        log("   núcleo: no hay Node; se usa el cálculo de respaldo")
        return None
    fd, tmp = tempfile.mkstemp(suffix=".json")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(live or {}, f)
        p = subprocess.run([node, RUN, cmd, NBA, tmp, *[str(a) for a in args]], capture_output=True, text=True, timeout=120)
        if p.returncode != 0:
            log(f"   núcleo ({cmd}): error {p.stderr.strip()[:300]}")
            return None
        return json.loads(p.stdout or "null")
    except Exception as e:  # noqa: BLE001
        log(f"   núcleo ({cmd}): {e.__class__.__name__}: {e}")
        return None
    finally:
        try:
            os.remove(tmp)
        except OSError:
            pass
