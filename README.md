# tuval. — seninle şekillenen sayfa

> YZM301 · Yazılım Gerçekleme ve Test · Bonus ödev, Kısım 2: **AI-native tuval web sayfası**

Kullanıcı giriş yapar ve **bomboş bir tuvalle** karşılaşır. Ne istediğini yazar ya da söyler (*"Final sınavıma 15 Ocak saat 9'da geri sayım koy"*). Claude bu niyeti bir **kutu tanımına (JSON)** çevirir, kutu tuvalde **önizleme** olarak belirir ve sistem sorar: **"Saklayayım mı?"** Evet dersen kutu sabitlenir. Konuştukça yeni kutular gelir; var olanları iyileştirir, taşır, büyütür, küçültür ya da silersin. Boş sayfa zamanla sana özel bir sayfaya dönüşür.

| | |
|---|---|
| **Canlı link** | https://okanaliihsan.github.io/ai-tuval/ |
| **Demo videosu** | `https://youtu.be/VIDEO_ID` ← *YouTube (Liste dışı) linkini ekle* |
| **LLM** | Claude API (`claude-haiku-5-5`, `temperature: 0`, araç çağrısıyla JSON) + anahtarsız yerel mod |
| **Yayın** | GitHub Pages (statik, sunucu yok) |

![Dolu tuval](docs/screenshots/05-vitrin.png)

| Boş tuval (ilk giriş) | Önizleme: "Saklayayım mı?" |
|---|---|
| ![Boş tuval](docs/screenshots/02-bos-tuval.png) | ![Önizleme](docs/screenshots/03-onizleme.png) |

---

## Zorunlu özellikler nasıl karşılanıyor?

| # | Özellik | Uygulamada |
|---|---|---|
| Z1 | Giriş | Kullanıcı adı + parola ile **yerel oturum**. Parola tuzlu SHA-256 özetiyle saklanır (`js/auth.js`). Her kullanıcının tuvali `tuval.canvas.<kullanıcı>` anahtarında; başka kullanıcı göremez (E2E testinde doğrulanıyor). |
| Z2 | Boş tuval | İlk girişte hiç kutu yok; yalnızca "Tuvalin bomboş." yazısı ve örnek istek çipleri. |
| Z3 | Niyetten kutu | Yazılı istek + **sesli giriş** (Web Speech API, `tr-TR`, Chrome/Edge/Safari). Claude, `canvas_action` aracını JSON ile çağırır. |
| Z4 | "Saklayayım mı?" | Kutu önce kesik çizgili **önizleme** olarak gelir. Evet → kaydedilir; Hayır (ya da Esc) → kaybolur, hiçbir şey kaydedilmez. |
| Z5 | Pin, taşı, boyutlandır | 12 sütunlu ızgara. Başlıktan **sürükle-bırak**, sağ alt köşeden **boyutlandır**, `+`/`−` butonları, klavyeyle ok tuşları (Shift+ok = boyut). Çakışan kutular aşağı itilir. |
| Z6 | Düzenle ve sil | ✦ butonuyla kutuyu seç ve yeni istek yaz (*"ilerleme çubuğu ekle"*) ya da doğrudan *"hava durumu kutusunu sil"* de. Güncelleme de silme de önce onay ister. |
| Z7 | Kalıcılık | `localStorage`. Yenileme/yeniden girişte kutular aynı konum ve boyutta. Bozuk kayıtlar şemadan geçirilir, çökme olmaz. |
| Z8 | Canlı yayın | GitHub Pages (aşağıdaki adımlar). Derleme adımı yok, doğrudan statik dosyalar. |
| Z9 | Güvenli hata yönetimi | 25 sn zaman aşımı (AbortController), 401/429/5xx/529 için Türkçe mesajlar, bozuk JSON, şemaya uymayan çıktı, ağ hatası → anlaşılır uyarı + **"Yerel modla dene"** butonu. Her kutu ayrı `try/catch` içinde çizilir; global `error`/`unhandledrejection` yakalanır. |

## Mimari

```mermaid
flowchart LR
    U[Kullanıcı<br/>yazı / ses] --> A[app.js<br/>niyet akışı]
    A -->|anahtar var| C[llm.js<br/>Claude API<br/>temperature 0<br/>tool_choice: canvas_action]
    A -->|anahtar yok / hata| L[localIntent.js<br/>kural tabanlı Türkçe çözücü]
    C --> V{schema.js<br/>validateAction}
    L --> V
    V -->|geçersiz| E[Anlaşılır hata mesajı<br/>Z9]
    V -->|geçerli JSON| P[Önizleme<br/>Saklayayım mı?]
    P -->|Evet| G[Izgara: pin / taşı / boyutlandır]
    P -->|Hayır| X[Atılır]
    G --> W[widgets.js<br/>hazır bileşenler]
    G --> S[(localStorage<br/>kullanıcı başına)]
```

**"Decision, not generate":** Claude hiçbir zaman HTML/JS üretmez. Katalogdaki 7 bileşenden (`note`, `todo`, `countdown`, `link`, `clock`, `weather`, `chart`) birini **seçer** ve parametrelerini doldurur. Örnek çıktı:

```json
{
  "action": "create",
  "message": "Final sınavın için geri sayımı hazırladım.",
  "widget": { "type": "countdown", "title": "Final sınavı", "w": 4, "h": 2,
              "props": { "target": "2027-01-15T09:00", "showProgress": false } }
}
```

Bu tanımı **benim yazdığım bileşenler** çizer. Tüm metinler `textContent` ile basılır (hiç `innerHTML` yok), bağlantılarda yalnızca `http/https` kabul edilir; `javascript:` ve `data:` adresleri şemada reddedilir. Böylece LLM'e enjekte edilen bir `<img onerror=…>` bile düz metin olarak görünür (E2E testinde doğrulanıyor).

Claude'a her istekte şunlar gider: o anki tarih/saat ve saat dilimi (göreli tarihler için), tuvaldeki kutuların JSON özeti (güncelleme/silme için hedef `id`), seçili hedef kutu. Henüz kaydedilmemiş önizleme de `__preview__` kimliğiyle gönderilir, yani *"daha büyük yap"* diyerek önizlemeyi onaylamadan iyileştirebilirsin.

### Dosyalar

```
index.html            giriş + uygulama iskeleti
css/style.css         tasarım
js/app.js             ızgara, sürükle-bırak, önizleme/onay, niyet akışı, ayarlar
js/schema.js          kutu ve eylem şeması + doğrulayıcı (tarayıcı ve Node ortak)
js/llm.js             Claude API istemcisi, sistem istemi, araç şeması
js/localIntent.js     anahtarsız yerel mod (Türkçe kural tabanlı çözücü)
js/widgets.js         7 hazır bileşen
js/auth.js            yerel oturum (tuzlu SHA-256)
js/storage.js         güvenli localStorage sarmalayıcıları
golden.json           10 niyet + 2 düzenleme senaryosu, beklenen kutu tanımları
tests/                şema, golden ve uçtan uca (Playwright) testler
docs/screenshots/     ekran görüntüleri (testler üretir)
```

## Kullanılan teknolojiler

- Saf HTML/CSS/JavaScript (ES modülleri), **derleme adımı ve bağımlılık yok**
- **Claude API** (`/v1/messages`, araç çağrısı + `tool_choice`), tarayıcıdan doğrudan erişim
- Open-Meteo (anahtarsız hava durumu ve şehir arama)
- Web Speech API (sesli giriş), Web Crypto API (parola özeti)
- Testler: Node.js `node:test`, Playwright (Python), Pillow (piksel karşılaştırma)

## API anahtarı güvenliği

GitHub Pages statik bir site; koda gömülen anahtarı herkes görür. Bu yüzden **repoda hiç anahtar yok**. Ödevdeki ikinci seçenek uygulandı: kullanıcı kendi Claude anahtarını **Ayarlar** penceresinden girer, anahtar yalnızca o tarayıcının `localStorage`'ında durur ve doğrudan `api.anthropic.com`'a gider (`anthropic-dangerous-direct-browser-access` başlığı). `.env` dosyaları `.gitignore`'da.

Anahtarı olmayan biri (örneğin değerlendiren hoca) canlı linki **yerel modda** sorunsuz kullanabilir: aynı JSON biçimini üreten kural tabanlı bir Türkçe çözücü devreye girer.

## Kurulum ve çalıştırma

```bash
git clone https://github.com/okanaliihsan/ai-tuval.git
cd ai-tuval
python3 -m http.server 8080        # ya da: npx serve .
# tarayıcıda http://localhost:8080
```

ES modülleri `file://` üzerinden çalışmaz; mutlaka bir yerel sunucu kullan.

### GitHub Pages'te yayınlama (Z8)

1. GitHub'da `ai-tuval` adında **public** bir repo aç ve dosyaları gönder:
   ```bash
   git init && git add . && git commit -m "AI-native tuval"
   git branch -M main
   git remote add origin https://github.com/okanaliihsan/ai-tuval.git
   git push -u origin main
   ```
2. Repo → **Settings → Pages** → *Source: Deploy from a branch* → `main` / `(root)` → **Save**.
3. 1-2 dakika sonra site `https://okanaliihsan.github.io/ai-tuval/` adresinde yayında. Linki gizli sekmede açıp dene.

## Testler

```bash
npm test               # şema + golden set (yerel çözücü). Claude testi anahtar yoksa atlanır.
ANTHROPIC_API_KEY=sk-ant-... npm run test:llm   # golden seti gerçek Claude ile dener
pip install playwright pillow && python3 -m playwright install chromium
npm run test:e2e       # uçtan uca tarayıcı testi + ekran görüntüleri + görsel snapshot
python3 tests/record_demo.py   # demo videosunu otomatik çeker (test-results/demo.webm)
```

### Determinizm

- `temperature: 0`, model sabit (`claude-haiku-5-5`), sistem istemi ve araç şeması sabit.
- `tool_choice` ile Claude **her zaman** `canvas_action` aracını çağırmak zorunda; serbest metin cevabı gelmez.
- Aynı girdiyle iki kez kurulan isteğin birebir aynı olduğu test ediliyor.
- Testlerde "şimdi" sabit: `2026-12-19T12:00` (golden.json), E2E'de tarayıcı saati dondurulur.

### Sonuçlar (19 Aralık 2026)

| Test | Sonuç |
|---|---|
| Şema testleri (`tests/schema.test.mjs`): golden kutular geçerli; bilinmeyen tür, `javascript:` link, bozuk tarih/saat dilimi/grafik verisi reddi; ızgara sınırları; olmayan kutuya update/delete reddi; istek determinizmi | **8/8 geçti** |
| Golden set, yerel çözücü (`tests/golden.test.mjs`): 10 niyet → doğru `type` ve kritik alanlar (tarih, şehir, saat dilimi, madde sayısı, grafik değerleri) + 2 düzenleme senaryosu (update, delete) | **12/12 geçti** |
| Golden set, Claude | Anahtarla `npm run test:llm` çalıştırılınca doldurulacak: **__/12** |
| Uçtan uca (`tests/e2e_test.py`, Playwright + Chrome): Z1-Z9, demo videosundaki akışın tamamı, kullanıcı izolasyonu, 5 farklı API hata senaryosu (500, 401, bozuk JSON, şemaya uymayan çıktı, ağ hatası), Claude isteğinin `temperature: 0` ve zorunlu araçla gittiği, HTML enjeksiyonunun düz metin kaldığı | **15/15 adım geçti** |
| Görsel snapshot: sabit tuval durumunun ekran görüntüsü `tests/__snapshots__/canvas.png` ile piksel karşılaştırması (eşik %1) | **Fark %0.000** |

E2E testinde dış bağımlılıklar sabitlenir: Claude API ve Open-Meteo yanıtları taklit edilir, fontlar engellenir, saat dondurulur. Bu yüzden testler anahtarsız ve internetsiz tekrarlanabilir.

## Maliyet

`claude-haiku-5-5` fiyatı: girdi **$0.10 / milyon token**, çıktı **$0.50 / milyon token** (100K token altındaki istemler için).

Bir istek yaklaşık **2.000 girdi tokenı** (sistem istemi + araç şeması + tuval özeti) ve **~150 çıktı tokenı**:
`2000 × 0.10/1M + 150 × 0.50/1M ≈ $0.0003` → **sorgu başına yaklaşık 0,03 sent**, yani 1 dolara ~3.500 sorgu. Tuval kalabalıklaştıkça girdi büyür; 15 kutuda bile sorgu başına ~$0.0005 civarındadır. Gerçek token sayıları tarayıcı konsolunda `[tuval] token kullanımı` satırında görünür. Yerel mod ücretsizdir.

## Sınırlamalar ve sonraki adımlar

- Giriş **yerel oturumdur**: aynı tarayıcıdaki kullanıcıları ayırır ama cihazlar arası senkron yoktur. Sonraki adım Supabase Auth + Postgres (satır düzeyi güvenlik ile `user_id = auth.uid()`).
- Anahtar tarayıcıda durduğu için kullanıcı kendi anahtarını getirmeli. Herkese açık bir ürün için anahtarı Vercel serverless fonksiyonuna taşıyıp hız sınırı koymak gerekir.
- Yerel mod kural tabanlıdır; Claude'un anladığı serbest cümlelerin hepsini anlamaz.

### İş modeli fikri (isteğe bağlı)

*The Million Dollar Homepage*'in tersine çevrilmiş hali: tuvalin kendisi ücretsiz, **kutu kataloğu** genişletilebilir bir pazar. Geliştiriciler doğrulanmış şemaya uyan yeni bileşenler (ders programı, Spotify, borsa, Trendyol kargo takibi) yayınlar; kullanıcı niyetini söylediğinde Claude bu bileşenler arasından seçer. Ücretli bileşenlerden gelir paylaşılır. Şema doğrulaması, pazara üçüncü taraf bileşen kabul etmenin güvenlik temelini oluşturur.
