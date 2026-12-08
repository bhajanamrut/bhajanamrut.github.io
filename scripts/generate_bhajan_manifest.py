import hashlib
import json
from pathlib import Path


ROOT = Path(__file__).resolve().parent.parent
BHAJANS_DIR = ROOT / "bhajans"
MANIFEST_PATH = ROOT / "bhajan-manifest.json"


def main():
    files = {}
    for path in sorted(BHAJANS_DIR.glob("[1-3]/*.txt")):
        relative_path = path.relative_to(ROOT).as_posix()
        files[relative_path] = hashlib.sha256(path.read_bytes()).hexdigest()

    MANIFEST_PATH.write_text(
        json.dumps({"files": files}, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print("Generated {} hashes in {}".format(len(files), MANIFEST_PATH))


if __name__ == "__main__":
    main()
