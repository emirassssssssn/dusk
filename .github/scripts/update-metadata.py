"""Writes update.json, which tells the launcher what the latest release is and how to verify it.

Usage: update-metadata.py <dist> <versionName> <versionCode> <launcher versionName> <launcher versionCode>
                          <certificate SHA-256> <download URL>

See docs/launcher.md for the format.
"""

import hashlib
import json
import re
import sys
import tomllib
import zipfile
from pathlib import Path

APK = "app-release.apk"
LAUNCHER = "duskcord-launcher.apk"
PATCHES = "duskcord.reseam"
FILES = (APK, LAUNCHER, PATCHES)
ENGINE = b"Lapp/duskcord/xposed/network/engine/NetworkEngine;"
ABIS = ("arm64-v8a", "armeabi-v7a", "x86_64")
CHANGELOG = Path(__file__).resolve().parents[2] / "bundle" / "src" / "updates" / "changelog.json"
# Every launcher reads at most this much of update.json, and takes a longer file as broken
MAX_BYTES = 64 * 1024


def check_module(path: Path) -> None:
    with zipfile.ZipFile(path) as apk:
        names = apk.namelist()
        if not any(name.startswith("classes") and ENGINE in apk.read(name) for name in names):
            sys.exit("The APK doesn't have the network engine")
        if "assets/duskcord.bundle" not in names:
            sys.exit("The APK doesn't have the bundle")


def check_launcher(path: Path, parts: dict[str, Path]) -> None:
    with zipfile.ZipFile(path) as apk:
        names = apk.namelist()
        for abi in ABIS:
            if f"lib/{abi}/libreseam-sdk-native.so" not in names:
                sys.exit(f"The launcher doesn't have the patch engine for {abi}")
        for name, part in parts.items():
            if f"assets/{name}" not in names or apk.read(f"assets/{name}") != part.read_bytes():
                sys.exit(f"The launcher doesn't have this release's {name}")


def target_of(patches: Path) -> dict[str, str | int]:
    """The Discord version that the patches are for. The launcher downloads exactly that one."""
    with zipfile.ZipFile(patches) as bundle:
        manifest = tomllib.loads(bundle.read("manifest.toml").decode())
    targets = {
        (package["package"], *package["versions"], *package["version_codes"])
        for patch in manifest["patches"]
        for package in patch["compatibility"]["packages"]
    }
    match list(targets):
        case [("com.discord", str(name), int(code))]:
            return {"versionName": name, "versionCode": code}
    sys.exit(f"The patches have to be for one version of Discord, not for {targets}")


def notes_of(version_name: str) -> dict[str, object]:
    """What is new in this release, from the changelog that the app is built with. The app shows it on its Updates page."""
    releases = json.loads(CHANGELOG.read_text(encoding="utf-8"))["releases"]
    for release in releases:
        if release["version"] == version_name:
            return {"date": release["date"], "changes": release["changes"]}
    # The release still installs, and the app says that it came without a list of changes
    print(f"warning: {CHANGELOG.name} has no entry for {version_name}", file=sys.stderr)
    return {}


def main(
    dist: Path,
    version_name: str,
    version_code: str,
    launcher_version_name: str,
    launcher_version_code: str,
    certificate: str,
    url: str,
) -> None:
    certificate = certificate.replace(":", "").lower()
    if not re.fullmatch(r"[0-9a-f]{64}", certificate):
        sys.exit("The certificate digest isn't a SHA-256 digest. Is the APK signed?")

    check_module(dist / APK)
    check_launcher(dist / LAUNCHER, {"duskcord.apk": dist / APK, PATCHES: dist / PATCHES})

    files = {}
    for name in FILES:
        data = (dist / name).read_bytes()
        files[name] = {
            "url": f"{url}/{name}",
            "size": len(data),
            "sha256": hashlib.sha256(data).hexdigest(),
        }

    metadata = {
        "format": 1,
        "package": "app.duskcord.xposed",
        "versionName": version_name,
        "versionCode": int(version_code),
        **notes_of(version_name),
        "certificateSha256": certificate,
        "discord": target_of(dist / PATCHES),
        "launcher": {
            "versionName": launcher_version_name,
            "versionCode": int(launcher_version_code),
        },
        "files": files,
    }
    text = json.dumps(metadata, indent=2) + "\n"
    if len(text.encode("utf-8")) > MAX_BYTES:
        sys.exit(f"update.json would have more than {MAX_BYTES} bytes, which no launcher reads. Shorten the changelog entry.")
    (dist / "update.json").write_text(text, encoding="utf-8")


if __name__ == "__main__":
    if len(sys.argv) != 8:
        sys.exit(__doc__)
    main(Path(sys.argv[1]), *sys.argv[2:])
