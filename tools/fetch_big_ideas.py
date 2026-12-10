"""Download only the food and Dexcom CSVs, checking PhysioNet's release manifest."""
import hashlib
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.request import urlopen

BASE = "https://physionet.org/files/big-ideas-glycemic-wearable/1.1.3/"
DEST = Path("data/private/big-ideas-1.1.3")


def fetch():
    with urlopen(BASE + "SHA256SUMS.txt", timeout=90) as response:
        manifest = dict(line.decode().strip().split(maxsplit=1)[::-1] for line in response if line.strip())
    def download(name):
        expected = manifest[name]
        dest = DEST / name
        if dest.exists() and hashlib.sha256(dest.read_bytes()).hexdigest() == expected:
            return
        with urlopen(BASE + name, timeout=90) as response:
            data = response.read()
        if hashlib.sha256(data).hexdigest() != expected:
            raise ValueError(f"Checksum mismatch for {name}")
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(data)
    names = [f"{i:03}/{kind}_{i:03}.csv" for i in range(1, 17) for kind in ("Dexcom", "Food_Log")]
    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(download, names))
    print("Verified 32 files")


if __name__ == "__main__":
    fetch()
