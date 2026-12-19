import os
import re
from pathlib import Path

ROOT = Path(r"D:\Capcut\repos")
PATTERNS = {
    "appdata_env": re.compile(
        r"(APPDATA|LOCALAPPDATA|USERPROFILE|HOMEPATH|HOMEDRIVE|mklink|ShellExecute|CredRead|CredWrite|WScript|Invoke-WebRequest|curl\s|wget\s)",
        re.I,
    ),
    "eval_obf": re.compile(
        r"(\beval\s*\(|new\s+Function\s*\(|fromCharCode|\\x[0-9a-fA-F]{2}\\x[0-9a-fA-F]{2})"
    ),
    "telemetry_ads": re.compile(
        r"(posthog|mixpanel|amplitude|sentry\.io|google-analytics|googletagmanager|proxyon|jub0t|trendshift|star-history|contrib\.rocks|concatapp\.com|opencut\.app|adsense|adsterra|doubleclick|databuddy)",
        re.I,
    ),
}


def scan():
    for repo in [ROOT / "OpenCut", ROOT / "Concat"]:
        hooks_dir = repo / ".git" / "hooks"
        if hooks_dir.exists():
            non_sample = [f.name for f in hooks_dir.iterdir() if not f.name.endswith(".sample")]
            print(f"GIT HOOKS in {repo.name}: {non_sample}")

    bins = []
    hits = {}
    skip_dirs = {".git", "node_modules", "target", "dist", ".next"}
    bin_exts = {
        ".exe", ".dll", ".so", ".dylib", ".jar", ".bat", ".cmd", ".ps1",
        ".vbs", ".msi", ".appimage", ".deb", ".rpm", ".sh",
    }

    for dirpath, dirnames, filenames in os.walk(ROOT):
        dirnames[:] = [d for d in dirnames if d not in skip_dirs]
        for fn in filenames:
            p = Path(dirpath) / fn
            rel = str(p.relative_to(ROOT))
            ext = p.suffix.lower()
            if ext in bin_exts:
                bins.append(rel)
            if ext in {
                ".png", ".jpg", ".jpeg", ".webp", ".woff2", ".woff", ".ttf",
                ".ico", ".mp4", ".cube", ".bin", ".lock", ".yaml", ".exe",
                ".dll", ".jar",
            }:
                continue
            if fn == "package.json":
                txt = p.read_text(encoding="utf-8", errors="ignore")
                if any(k in txt for k in ["preinstall", "postinstall", "prepare"]):
                    print("PKG LIFECYCLE:", rel)
            try:
                txt = p.read_text(encoding="utf-8", errors="ignore")
            except Exception:
                continue
            for name, rx in PATTERNS.items():
                m = rx.findall(txt)
                if m:
                    hits.setdefault(name, []).append((rel, list(set(m))[:6]))

    print("=== BINARIES/SCRIPTS ===", len(bins))
    for b in bins:
        print(" ", b)
    for k, v in hits.items():
        print(f"\n=== {k} ({len(v)} files) ===")
        for f, m in v[:60]:
            print(f"  {f}: {m}")


if __name__ == "__main__":
    scan()
