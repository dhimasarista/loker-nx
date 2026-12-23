#!/usr/bin/env python3
"""Bangun PDF dokumentasi klien SIMAS LOKER dari dokumen-klien.html.

Satu perintah dari root repo:

    python docs/klien/build.py

Hasil: dist-klien/SIMAS-LOKER-Dokumentasi-Klien.pdf (folder ini tidak di-commit).

Syarat: Google Chrome atau Microsoft Edge (versi 131 ke atas, untuk header dan
nomor halaman lewat CSS) dan Python 3 dengan paket pypdf (pip install pypdf).
Bila browser tidak ditemukan, isi variabel lingkungan CHROME dengan path-nya.

Build berjalan dua putaran: putaran pertama untuk mengetahui halaman tiap bab,
putaran kedua mengisi nomor halaman di daftar isi.
"""
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

from pypdf import PdfReader

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
SRC = HERE / "dokumen-klien.html"
OUT_DIR = ROOT / "dist-klien"
OUT_PDF = OUT_DIR / "SIMAS-LOKER-Dokumentasi-Klien.pdf"

BROWSERS = [
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
    r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
]


def find_browser() -> str:
    env = os.environ.get("CHROME")
    if env and Path(env).exists():
        return env
    for path in BROWSERS:
        if Path(path).exists():
            return path
    sys.exit("Browser tidak ditemukan. Isi variabel lingkungan CHROME dengan path chrome.exe atau msedge.exe.")


def render(browser: str, html: Path, pdf: Path) -> None:
    pdf.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as profile:
        cmd = [
            browser,
            "--headless=new",
            "--disable-gpu",
            "--no-sandbox",
            f"--user-data-dir={profile}",
            "--no-pdf-header-footer",
            "--virtual-time-budget=20000",
            f"--print-to-pdf={pdf}",
            html.as_uri(),
        ]
        subprocess.run(cmd, check=True, capture_output=True, timeout=180)
    if not pdf.exists() or pdf.stat().st_size == 0:
        sys.exit("PDF tidak terbentuk.")


def chapters(html: str):
    return re.findall(r'<h1 id="(bab\d+)"><span class="no">(\d+)</span>([^<]+)</h1>', html)


def find_pages(pdf: Path, found) -> dict:
    reader = PdfReader(str(pdf))
    texts = [re.sub(r"\s+", " ", (p.extract_text() or "")) for p in reader.pages]
    pages = {}
    for bab, no, title in found:
        needle = f"{no} {title}".strip()
        for idx in range(2, len(texts)):  # lewati halaman judul dan daftar isi
            if needle in texts[idx]:
                pages[bab] = idx + 1
                break
        else:
            sys.exit(f"Judul bab tidak ditemukan di PDF: {needle}")
    return pages


def fill_toc(html: str, pages: dict) -> str:
    def repl(match):
        return f'<span class="pg" data-bab="{match.group(1)}">{pages.get(match.group(1), "-")}</span>'

    return re.sub(r'<span class="pg" data-bab="(bab\d+)">[^<]*</span>', repl, html)


def main() -> None:
    browser = find_browser()
    html = SRC.read_text(encoding="utf-8")
    found = chapters(html)
    base = f'<base href="{HERE.as_uri()}/">'
    OUT_DIR.mkdir(exist_ok=True)
    tmp_html = OUT_DIR / "_build.html"
    tmp_pdf = OUT_DIR / "_pass1.pdf"

    pass1 = html.replace("<head>", "<head>" + base, 1)
    tmp_html.write_text(pass1, encoding="utf-8")
    render(browser, tmp_html, tmp_pdf)
    pages = find_pages(tmp_pdf, found)

    pass2 = fill_toc(pass1, pages)
    tmp_html.write_text(pass2, encoding="utf-8")
    render(browser, tmp_html, OUT_PDF)

    # Daftar isi tidak mengubah panjang halaman, tetapi periksa sekali lagi.
    check = find_pages(OUT_PDF, found)
    if check != pages:
        sys.exit(f"Nomor halaman bergeser antara dua putaran: {pages} dan {check}")

    tmp_html.unlink(missing_ok=True)
    tmp_pdf.unlink(missing_ok=True)
    total = len(PdfReader(str(OUT_PDF)).pages)
    print(f"OK {OUT_PDF} ({total} halaman, {OUT_PDF.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main()
