"""Uçtan uca test (Playwright): demo videosundaki akışın tamamını ve Z1-Z9'u tarayıcıda dener.

Çalıştırma:  python3 tests/e2e_test.py          (Chrome/Chromium gerekir)
             CHROME=/yol/chrome python3 tests/e2e_test.py
Ekran görüntüleri docs/screenshots/ klasörüne, rapor test-results/e2e-report.json'a yazılır.
Görsel snapshot: tests/__snapshots__/canvas.png ile piksel karşılaştırması (ilk koşuda oluşturulur).
"""
import functools
import http.server
import json
import os
import shutil
import sys
import threading
import time
from pathlib import Path

from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parent.parent
SHOTS = ROOT / "docs" / "screenshots"
SNAP_DIR = ROOT / "tests" / "__snapshots__"
RESULTS = ROOT / "test-results"
PORT = 8765
URL = f"http://127.0.0.1:{PORT}/index.html"
FIXED_NOW = "2026-12-19T12:00:00+03:00"

WEATHER_GEO = {"results": [{"name": "İstanbul", "latitude": 41.01, "longitude": 28.97}]}
WEATHER_FC = {
    "current": {"temperature_2m": 9.4, "weather_code": 2, "wind_speed_10m": 14},
    "daily": {"temperature_2m_max": [11.2], "temperature_2m_min": [5.8]},
}

report = {"steps": [], "ok": False}


def step(name):
    report["steps"].append(name)
    print(f"  ✓ {name}")


def serve():
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass
    handler = functools.partial(Quiet, directory=str(ROOT))
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", PORT), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


def chrome_path():
    for p in [os.environ.get("CHROME"), shutil.which("google-chrome"), shutil.which("chromium"), shutil.which("chromium-browser")]:
        if p:
            return p
    return None


def canvas_state(page):
    return page.evaluate("""() => {
        const user = JSON.parse(localStorage.getItem('tuval.session')).username;
        return JSON.parse(localStorage.getItem('tuval.canvas.' + user) || '{"widgets":[]}').widgets;
    }""")


def ask(page, text):
    page.fill("#intent-input", text)
    page.click("#send-btn")
    expect(page.locator("#confirm-bar")).to_be_visible()


def widget(page, title):
    return page.locator("article.widget:not(.preview)", has=page.locator(".w-title", has_text=title))


def pixel_diff(a_path, b_path):
    from PIL import Image, ImageChops
    a = Image.open(a_path).convert("RGB")
    b = Image.open(b_path).convert("RGB")
    if a.size != b.size:
        return 1.0
    diff = ImageChops.difference(a, b).convert("L").point(lambda v: 255 if v > 24 else 0)
    return diff.histogram()[255] / (a.size[0] * a.size[1])


def main():
    SHOTS.mkdir(parents=True, exist_ok=True)
    SNAP_DIR.mkdir(parents=True, exist_ok=True)
    RESULTS.mkdir(parents=True, exist_ok=True)
    srv = serve()
    errors = []
    with sync_playwright() as pw:
        exe = chrome_path()
        browser = pw.chromium.launch(executable_path=exe, headless=True) if exe else pw.chromium.launch(headless=True)
        ctx = browser.new_context(viewport={"width": 1320, "height": 900}, device_scale_factor=1, locale="tr-TR", timezone_id="Europe/Istanbul")
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.clock.set_fixed_time(FIXED_NOW)
        # Dış ağı sabitle: fontlar engellenir, hava durumu sahte veriyle döner
        page.route("**/fonts.googleapis.com/**", lambda r: r.abort())
        page.route("**/fonts.gstatic.com/**", lambda r: r.abort())
        page.route("**/geocoding-api.open-meteo.com/**", lambda r: r.fulfill(json=WEATHER_GEO))
        page.route("**/api.open-meteo.com/**", lambda r: r.fulfill(json=WEATHER_FC))
        page.add_init_script("window.SpeechRecognition = undefined; window.webkitSpeechRecognition = undefined;")

        print("E2E:")
        page.goto(URL)
        page.evaluate("localStorage.clear()")
        page.reload()
        page.screenshot(path=SHOTS / "01-giris.png")

        # Z1 giriş
        page.fill("#login-user", "ali")
        page.fill("#login-pass", "1")
        page.click("#register-btn")
        expect(page.locator("#login-error")).to_contain_text("en az 4")
        page.fill("#login-pass", "test1234")
        page.click("#register-btn")
        expect(page.locator("#app-view")).to_be_visible()
        step("Z1 hesap oluşturma ve giriş")

        # Z2 boş tuval
        assert page.locator("article.widget").count() == 0
        expect(page.locator("#empty-hint")).to_be_visible()
        page.screenshot(path=SHOTS / "02-bos-tuval.png")
        step("Z2 ilk girişte tuval boş")

        # Z3 + Z4 niyetten kutu, Evet
        ask(page, "Final sınavıma 15 Ocak saat 9'da geri sayım koy")
        expect(page.locator("article.widget.preview")).to_have_count(1)
        expect(page.locator("#confirm-text")).to_contain_text("Saklayayım mı?")
        page.wait_for_timeout(600)  # giriş animasyonu bitsin
        page.screenshot(path=SHOTS / "03-onizleme.png")
        page.click("#confirm-yes")
        expect(page.locator("article.widget.preview")).to_have_count(0)
        expect(widget(page, "Final")).to_have_count(1)
        step("Z3/Z4 niyet -> önizleme -> Evet -> sabitlendi")

        for text in ["Bugünkü yapılacaklarım: rapor yaz, spor, market", "İstanbul hava durumu"]:
            ask(page, text)
            page.click("#confirm-yes")
        expect(page.locator(".wx-temp")).to_have_text("9°C")

        # Z4 Hayır
        ask(page, "Tokyo saati")
        page.click("#confirm-no")
        expect(page.locator("article.widget.preview")).to_have_count(0)
        assert len(canvas_state(page)) == 3
        assert "Tokyo" not in json.dumps(canvas_state(page), ensure_ascii=False)
        step("Z4 Hayır -> kutu kayboldu, kaydedilmedi")

        for text in ["Bu haftaki çalışma saatlerim grafiği: pzt 2, salı 3, çarşamba 1, perşembe 4", "github.com ve youtube linklerimi koy"]:
            ask(page, text)
            page.click("#confirm-yes")
        assert len(canvas_state(page)) == 5

        # Z5 taşı
        before = next(w for w in canvas_state(page) if w["type"] == "countdown")
        head = widget(page, "Final").locator(".w-head .w-title")
        box = head.bounding_box()
        page.mouse.move(box["x"] + 20, box["y"] + 8)
        page.mouse.down()
        page.mouse.move(box["x"] + 300, box["y"] + 330, steps=12)
        page.mouse.up()
        page.wait_for_timeout(250)
        after = next(w for w in canvas_state(page) if w["type"] == "countdown")
        assert (after["x"], after["y"]) != (before["x"], before["y"]), (before, after)
        step(f"Z5 sürükle-bırak: ({before['x']},{before['y']}) -> ({after['x']},{after['y']})")

        # Z5 boyutlandır (tutamaçla) + büyüt butonu
        handle = widget(page, "Final").locator(".w-resize")
        hb = handle.bounding_box()
        page.mouse.move(hb["x"] + 10, hb["y"] + 10)
        page.mouse.down()
        page.mouse.move(hb["x"] + 230, hb["y"] + 100, steps=10)
        page.mouse.up()
        page.wait_for_timeout(250)
        resized = next(w for w in canvas_state(page) if w["type"] == "countdown")
        assert resized["w"] > after["w"] and resized["h"] > after["h"], (after, resized)
        widget(page, "Bağlantı").hover()
        widget(page, "Bağlantı").get_by_role("button", name="Küçült").click()
        step(f"Z5 boyutlandırma: {after['w']}x{after['h']} -> {resized['w']}x{resized['h']}")

        # Z6 iyileştir
        widget(page, "Final").hover()
        widget(page, "Final").get_by_role("button", name="İyileştir").click()
        expect(page.locator("#target-chip")).to_be_visible()
        ask(page, "ilerleme çubuğu ekle")
        expect(page.locator("article.widget.preview .w-badge")).to_have_text("Yeni hali")
        page.click("#confirm-yes")
        expect(widget(page, "Final").locator(".cd-progress")).to_be_visible()
        assert next(w for w in canvas_state(page) if w["type"] == "countdown")["props"]["showProgress"] is True
        step("Z6 iyileştirme: geri sayıma ilerleme çubuğu")

        # Z6 sil
        widget(page, "Bağlantı").hover()
        widget(page, "Bağlantı").get_by_role("button", name="Sil", exact=True).click()
        expect(page.locator("#confirm-text")).to_contain_text("silinsin mi?")
        page.click("#confirm-yes")
        assert len(canvas_state(page)) == 4
        step("Z6 silme (onaylı)")

        # yapılacaklar kutusu içinden etkileşim
        widget(page, "yapılacak").locator("input[type=checkbox]").first.check()

        # Z7 kalıcılık
        saved = {w["id"]: (w["x"], w["y"], w["w"], w["h"]) for w in canvas_state(page)}
        styles = page.evaluate("() => [...document.querySelectorAll('article.widget')].map(e => [e.dataset.id, e.style.left, e.style.top, e.style.width, e.style.height])")
        page.reload()
        expect(page.locator("article.widget")).to_have_count(4)
        assert {w["id"]: (w["x"], w["y"], w["w"], w["h"]) for w in canvas_state(page)} == saved
        page.wait_for_timeout(300)
        styles2 = page.evaluate("() => [...document.querySelectorAll('article.widget')].map(e => [e.dataset.id, e.style.left, e.style.top, e.style.width, e.style.height])")
        assert sorted(styles) == sorted(styles2), (styles, styles2)
        assert widget(page, "yapılacak").locator("input[type=checkbox]").first.is_checked()
        step("Z7 yenilemeden sonra kutular aynı yer ve boyutta")

        # ekran görüntüsü + görsel snapshot testi
        page.evaluate("window.scrollTo(0, 0)")
        page.mouse.move(5, 5)
        page.screenshot(path=SHOTS / "04-dolu-tuval.png")
        current = RESULTS / "canvas-current.png"
        page.locator("#canvas").screenshot(path=current)
        baseline = SNAP_DIR / "canvas.png"
        if not baseline.exists() or os.environ.get("UPDATE_SNAPSHOTS"):
            shutil.copy(current, baseline)
            step("Görsel snapshot: referans görüntü oluşturuldu")
        else:
            d = pixel_diff(current, baseline)
            assert d <= 0.01, f"görsel fark %{d * 100:.2f}"
            step(f"Görsel snapshot: fark %{d * 100:.3f} (eşik %1)")

        # Z1 kullanıcı izolasyonu
        page.click("#logout-btn")
        page.fill("#login-user", "ayse")
        page.fill("#login-pass", "parola99")
        page.click("#register-btn")
        expect(page.locator("#empty-hint")).to_be_visible()
        assert page.locator("article.widget").count() == 0
        page.click("#logout-btn")
        page.fill("#login-user", "ali")
        page.fill("#login-pass", "yanlis")
        page.click("#login-btn")
        expect(page.locator("#login-error")).to_contain_text("Parola yanlış")
        page.fill("#login-pass", "test1234")
        page.click("#login-btn")
        expect(page.locator("article.widget")).to_have_count(4)
        step("Z1 her kullanıcı yalnızca kendi tuvalini görür")

        # Claude yolu + Z9 hata yönetimi (API taklit edilir)
        page.click("#settings-btn")
        page.check("input[name=mode][value=claude]")
        page.fill("#api-key", "sk-ant-test-sahte")
        page.click("#settings-save")
        expect(page.locator("#mode-pill")).to_contain_text("Claude")

        captured = {}
        scenario = {"mode": "500"}

        def anthropic(route):
            req = route.request
            captured["body"] = json.loads(req.post_data)
            captured["headers"] = req.headers
            m = scenario["mode"]
            if m == "500":
                route.fulfill(status=500, json={"type": "error", "error": {"type": "api_error", "message": "boom"}})
            elif m == "401":
                route.fulfill(status=401, json={"type": "error", "error": {"type": "authentication_error", "message": "invalid x-api-key"}})
            elif m == "garbage":
                route.fulfill(status=200, body="<html>bu json değil", content_type="text/html")
            elif m == "bad_schema":
                route.fulfill(status=200, json={"content": [{"type": "tool_use", "name": "canvas_action", "input": {"action": "create", "message": "al", "widget": {"type": "iframe", "title": "x", "props": {"src": "javascript:alert(1)"}}}}]})
            elif m == "network":
                route.abort("timedout")
            else:
                route.fulfill(status=200, json={
                    "model": "claude-haiku-5-5", "usage": {"input_tokens": 1500, "output_tokens": 120},
                    "content": [{"type": "tool_use", "id": "t1", "name": "canvas_action", "input": {
                        "action": "create", "message": "Notunu hazırladım.",
                        "widget": {"type": "note", "title": "Claude notu", "w": 3, "h": 2, "props": {"text": "<img src=x onerror=alert(1)> düz metin olarak görünmeli", "color": "blue"}}}}]})

        page.route("https://api.anthropic.com/**", anthropic)
        for mode, expected in [("500", "geçici bir hata"), ("401", "anahtarı geçersiz"), ("garbage", "okunamadı"), ("bad_schema", "kurallara uymadı"), ("network", "ulaşılamadı")]:
            scenario["mode"] = mode
            page.fill("#intent-input", "bir not ekle")
            page.click("#send-btn")
            expect(page.locator(".toast-error").last).to_contain_text(expected)
            expect(page.locator("article.widget")).to_have_count(4)
            page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")
        step("Z9 500 / 401 / bozuk JSON / şemaya uymayan çıktı / ağ hatası -> anlaşılır mesaj, sayfa çökmedi")

        scenario["mode"] = "ok"
        ask(page, "mavi bir not: düz metin")
        assert captured["body"]["temperature"] == 0
        assert captured["body"]["tool_choice"] == {"type": "tool", "name": "canvas_action"}
        assert captured["headers"]["anthropic-dangerous-direct-browser-access"] == "true"
        page.click("#confirm-yes")
        note = widget(page, "Claude notu")
        expect(note.locator("textarea")).to_have_value("<img src=x onerror=alert(1)> düz metin olarak görünmeli")
        assert page.locator("img[src=x]").count() == 0
        step("Claude yolu: temperature 0 + zorunlu araç; HTML enjeksiyonu düz metin kaldı")

        # "Yerel modla dene" düğmesi
        scenario["mode"] = "500"
        page.fill("#intent-input", "Tokyo saati")
        page.click("#send-btn")
        page.locator(".toast-action", has_text="Yerel modla dene").click()
        expect(page.locator("article.widget.preview .w-title")).to_have_text("Tokyo saati")
        page.click("#confirm-no")
        step("API hatasında yerel moda geçiş")

        # README için düzenli bir vitrin görüntüsü (kutular arayüzden oluşturulur, sonra yerleşim ayarlanır)
        page.unroute("https://api.anthropic.com/**")
        page.click("#logout-btn")
        page.fill("#login-user", "demo")
        page.fill("#login-pass", "demo1234")
        page.click("#register-btn")
        for text in ["Final sınavıma 15 Ocak saat 9'da geri sayım koy", "İstanbul hava durumu", "Tokyo saati",
                     "Bugünkü yapılacaklarım: rapor yaz, spor, market, YZM301 ödevi",
                     "Bu haftaki çalışma saatlerim grafiği: pzt 2, salı 3, çarşamba 1, perşembe 4, cuma 2.5",
                     "github.com ve youtube linklerimi koy", "Not al: FDE başvurusunu 24 Aralık'tan önce yap"]:
            ask(page, text)
            page.wait_for_timeout(150)
            page.click("#confirm-yes")
        layout = {"countdown": (0, 0, 5, 2), "weather": (5, 0, 4, 2), "clock": (9, 0, 3, 2), "todo": (0, 2, 3, 3),
                  "chart": (3, 2, 5, 3), "link": (8, 2, 4, 2), "note": (8, 4, 4, 1)}
        page.evaluate("""(layout) => {
            const key = 'tuval.canvas.demo';
            const data = JSON.parse(localStorage.getItem(key));
            for (const w of data.widgets) {
                const [x, y, ww, hh] = layout[w.type];
                Object.assign(w, { x, y, w: ww, h: hh });
                if (w.type === 'countdown') Object.assign(w.props, { showProgress: true, start: '2026-09-21T09:00' });
                if (w.type === 'todo') w.props.items[0].done = true;
            }
            localStorage.setItem(key, JSON.stringify(data));
        }""", layout)
        page.reload()
        expect(page.locator("article.widget")).to_have_count(7)
        page.wait_for_timeout(700)
        page.evaluate("window.scrollTo(0, 0)")
        page.mouse.move(5, 5)
        page.screenshot(path=SHOTS / "05-vitrin.png")
        step("Vitrin ekran görüntüsü (7 kutu)")

        assert not errors, errors
        report["ok"] = True
        browser.close()
    srv.shutdown()
    (RESULTS / "e2e-report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2))
    print(f"\nE2E: {len(report['steps'])} adım geçti.")


if __name__ == "__main__":
    try:
        main()
    except Exception as e:  # rapor yine de yazılsın
        RESULTS.mkdir(parents=True, exist_ok=True)
        report["error"] = repr(e)
        (RESULTS / "e2e-report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2))
        print("E2E BAŞARISIZ:", e)
        sys.exit(1)
