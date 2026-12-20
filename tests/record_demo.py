"""Demo videosunu otomatik çeker (Playwright video kaydı).

Kullanım:  BASE=https://ai-tuval.vercel.app python3 tests/record_demo.py
           (BASE verilmezse repo yerel sunucuda açılır)
Çıktı: test-results/demo.webm  (ffmpeg ile mp4'e çevrilebilir)
Yerel modda çalışır (API anahtarı gerekmez). Ekrana adım başlıkları ve fare imleci eklenir.
"""
import functools
import http.server
import os
import shutil
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "test-results"
W, H = 1280, 760

OVERLAY = """
(() => {
  const add = () => {
    if (document.getElementById('__cursor')) return;
    const c = document.createElement('div');
    c.id = '__cursor';
    c.style.cssText = 'position:fixed;z-index:99999;width:18px;height:18px;border-radius:50%;background:rgba(255,90,31,.85);border:2px solid #fff;box-shadow:0 0 0 1px #161412;pointer-events:none;transform:translate(-50%,-50%);left:-50px;top:-50px;transition:width .1s,height .1s';
    document.body.appendChild(c);
    document.addEventListener('mousemove', e => { c.style.left = e.clientX + 'px'; c.style.top = e.clientY + 'px'; }, true);
    document.addEventListener('mousedown', () => { c.style.width = c.style.height = '12px'; }, true);
    document.addEventListener('mouseup', () => { c.style.width = c.style.height = '18px'; }, true);
    const cap = document.createElement('div');
    cap.id = '__caption';
    cap.style.cssText = 'position:fixed;z-index:99998;left:50%;top:72px;transform:translateX(-50%);background:#161412;color:#f3eee4;font:600 17px Inter,system-ui,sans-serif;padding:9px 18px;border-radius:999px;box-shadow:4px 4px 0 #ff5a1f;opacity:0;transition:opacity .25s;pointer-events:none;white-space:nowrap';
    document.body.appendChild(cap);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', add); else add();
})();
"""


def serve():
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 8766), functools.partial(Quiet, directory=str(ROOT)))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


def main():
    base = os.environ.get("BASE")
    srv = None
    if not base:
        srv = serve()
        base = "http://127.0.0.1:8766"
    OUT.mkdir(exist_ok=True)
    vid_dir = OUT / "video-tmp"
    shutil.rmtree(vid_dir, ignore_errors=True)
    with sync_playwright() as pw:
        exe = shutil.which("google-chrome") or shutil.which("chromium")
        browser = pw.chromium.launch(executable_path=exe, headless=True) if exe else pw.chromium.launch()
        ctx = browser.new_context(viewport={"width": W, "height": H}, locale="tr-TR", timezone_id="Europe/Istanbul",
                                  record_video_dir=str(vid_dir), record_video_size={"width": W, "height": H})
        page = ctx.new_page()
        page.add_init_script(OVERLAY)
        page.add_init_script("window.SpeechRecognition = undefined; window.webkitSpeechRecognition = undefined;")

        def cap(text, wait=1400):
            page.evaluate("t => { const c = document.getElementById('__caption'); if (!c) return; c.textContent = t; c.style.opacity = t ? 1 : 0; }", text)
            page.wait_for_timeout(wait)

        def click(sel_or_loc, pause=450):
            loc = page.locator(sel_or_loc) if isinstance(sel_or_loc, str) else sel_or_loc
            b = loc.bounding_box()
            page.mouse.move(b["x"] + b["width"] / 2, b["y"] + b["height"] / 2, steps=18)
            page.wait_for_timeout(pause)
            loc.click()

        def type_into(sel, text, delay=45):
            click(sel, 250)
            page.keyboard.type(text, delay=delay)
            page.wait_for_timeout(400)

        def ask(text, answer, caption_after=None):
            type_into("#intent-input", text)
            page.keyboard.press("Enter")
            expect(page.locator("#confirm-bar")).to_be_visible()
            page.wait_for_timeout(1300)
            if caption_after:
                cap(caption_after, 1500)
            click("#confirm-yes" if answer else "#confirm-no")
            page.wait_for_timeout(1000)

        def widget(title):
            return page.locator("article.widget:not(.preview)", has=page.locator(".w-title", has_text=title))

        page.goto(f"{base}/index.html" if "127.0.0.1" in base else base)
        page.evaluate("localStorage.clear()")
        page.reload()
        page.wait_for_timeout(800)

        cap("1 · Giriş: kullanıcı adı ve parolayla hesap oluştur")
        type_into("#login-user", "aliihsan")
        type_into("#login-pass", "demo1234", delay=70)
        click("#register-btn")
        page.wait_for_timeout(800)

        cap("2 · İlk giriş: tuval bomboş", 2200)

        cap("3 · Niyetten kutu: ne istediğimi yazıyorum", 900)
        ask("Final sınavıma 15 Ocak saat 9'da geri sayım koy", True, "Önce önizleme gelir: “Saklayayım mı?” → Evet")
        cap("Kutu tuvale sabitlendi", 1100)
        ask("Bugünkü yapılacaklarım: rapor yaz, spor, market", True)
        ask("Bu haftaki çalışma saatlerim grafiği: pzt 2, salı 3, çarşamba 1, perşembe 4", True)
        ask("github.com ve youtube linklerimi koy", True)

        cap("4 · “Hayır” dersem kutu kaybolur, kaydedilmez", 900)
        ask("Tokyo saati", False)
        page.wait_for_timeout(600)

        cap("5 · Taşı: başlıktan sürükle-bırak", 900)
        head = widget("Bağlantı").locator(".w-title")
        b = head.bounding_box()
        page.mouse.move(b["x"] + 30, b["y"] + 8, steps=15)
        page.mouse.down()
        page.mouse.move(b["x"] - 640, b["y"] + 300, steps=40)
        page.wait_for_timeout(300)
        page.mouse.up()
        page.wait_for_timeout(900)

        cap("6 · Boyutlandır: sağ alt köşeden büyüt", 900)
        widget("Final").hover()
        hb = widget("Final").locator(".w-resize").bounding_box()
        page.mouse.move(hb["x"] + 10, hb["y"] + 10, steps=15)
        page.mouse.down()
        page.mouse.move(hb["x"] + 120, hb["y"] + 95, steps=35)
        page.wait_for_timeout(300)
        page.mouse.up()
        page.wait_for_timeout(900)

        cap("7 · İyileştir: kutuyu seçip yeni bir istek söyle", 900)
        widget("Final").hover()
        page.wait_for_timeout(300)
        click(widget("Final").get_by_role("button", name="İyileştir"))
        page.wait_for_timeout(600)
        type_into("#intent-input", "ilerleme çubuğu ekle")
        page.keyboard.press("Enter")
        expect(page.locator("#confirm-bar")).to_be_visible()
        page.wait_for_timeout(1500)
        click("#confirm-yes")
        page.wait_for_timeout(1300)

        cap("8 · Sil: silmeden önce onay ister", 900)
        widget("yapılacak").hover()
        page.wait_for_timeout(300)
        click(widget("yapılacak").get_by_role("button", name="Sil", exact=True))
        page.wait_for_timeout(1300)
        click("#confirm-yes")
        page.wait_for_timeout(1100)

        cap("9 · Sayfayı yeniliyorum (F5)…", 1200)
        page.reload()
        page.evaluate("window.scrollTo(0, 0)")
        page.wait_for_timeout(500)
        cap("Kutular aynı yerde ve aynı boyutta duruyor ✔", 2600)

        cap("10 · Başka kullanıcı benim tuvalimi görmez", 900)
        click("#logout-btn")
        type_into("#login-user", "misafir")
        type_into("#login-pass", "misafir1", delay=70)
        click("#register-btn")
        page.wait_for_timeout(900)
        cap("Misafirin tuvali bomboş", 2000)
        cap("tuval. — niyetini söyle, sayfa seninle şekillensin", 2600)

        video_path = page.video.path()
        ctx.close()
        browser.close()
    dest = OUT / "demo.webm"
    shutil.move(video_path, dest)
    shutil.rmtree(vid_dir, ignore_errors=True)
    if srv:
        srv.shutdown()
    print(dest)


if __name__ == "__main__":
    main()
