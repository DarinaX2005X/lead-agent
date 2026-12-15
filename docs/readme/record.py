"""Refresh the public comparison loop from the repository root.
Requires FFmpeg with libwebp_anim and Playwright for Python (Chromium).
Use only the public showcase. Does not send an owner reply or create a lead.
"""
import math
from pathlib import Path
import shutil
import subprocess
import tempfile

OUT = Path(__file__).resolve().parent
URL = "https://lead-agent-mu.vercel.app/p/woV17CtJxMUU"

def encode(steps):
    with tempfile.TemporaryDirectory() as folder:
        for i, source in enumerate(steps):
            shutil.copyfile(source, Path(folder, f"{i:03}.jpg"))
        subprocess.run([
            "ffmpeg", "-loglevel", "error", "-y", "-framerate", "12",
            "-i", str(Path(folder, "%03d.jpg")), "-vf",
            "crop=1248:712:0:0,scale=832:-2:flags=lanczos",
            "-an", "-c:v", "libwebp_anim", "-quality", "82",
            "-compression_level", "6", "-loop", "0", str(OUT / "compare.webp")
        ], check=True)

def record():
    from playwright.sync_api import sync_playwright
    with tempfile.TemporaryDirectory() as folder, sync_playwright() as pw:
        browser = pw.chromium.launch()
        page = browser.new_page(viewport={"width": 1265, "height": 712})
        page.goto(URL, wait_until="load")
        controls = page.get_by_role("group", name="Which screen to compare on")
        page.mouse.move(160, 240)
        page.mouse.wheel(0, round(controls.bounding_box()["y"]) - 12)
        shots = []
        def capture(count=1):
            path = Path(folder, f"{len(shots)}.jpg")
            page.screenshot(path=path, type="jpeg", quality=93)
            shots.extend([path] * count)
        def device(name):
            controls.get_by_text(name, exact=True).click()
            page.frame_locator(".ft-stage iframe").first.get_by_text("520.745.1220", exact=True).first.wait_for()
            page.wait_for_timeout(1500)  # Let the type and photos finish painting.
        device("Desktop")
        capture(21)
        device("Phone")
        capture(16)
        page.mouse.move(780, 512)
        for sign in (1, -1):
            for i in range(19):
                page.mouse.wheel(0, sign * round(712 * (.005 + .054 * math.sin(math.pi * i / 18)**2)))
                page.wait_for_timeout(83)
                capture()
            capture(12)
        device("Desktop")
        capture(5)
        browser.close()
        encode(shots)

if __name__ == "__main__":
    record()
