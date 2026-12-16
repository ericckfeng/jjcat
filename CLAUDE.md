# CLAUDE.md｜飲控隨身記（jjcat）

這個檔案給 Claude Code 在這個專案工作時參考。

- 一律用**繁體中文（台灣）**回覆使用者；介面文字也用繁體中文。
- 使用者包含長輩：任何新畫面都要大字、大按鈕、一頁只做一件事，不要把功能塞回首頁。
- 不是記飲食的新功能，首頁入口要加進功能開關（`js/features.js` 的 `FEATURES`＋格子的 `data-feature`），讓只想記吃的人可以關掉（2026-11-24 使用者決定）。
- **最重要的規則：不能讓既有使用者的資料壞掉或遺失。** 改動資料格式前，先讀 `docs/DATA_FORMAT.md` 的「相容性規則」。

## 專案概要

手機飲食記錄網頁 App（PWA），給使用者和營養師討論用。純前端、沒有後端伺服器、沒有建置步驟，直接部署在 GitHub Pages：

- 網址：https://ericckfeng.github.io/jjcat/
- 個人網站「開源專案」表格有連到這裡（見文末「個人網站」）。

功能：記錄吃的（我的食物、套餐、查食物（衛福部＋自己匯入的食物資料庫）、外食點餐小幫手、拍照記（先存成待查，再選 AI 算／用手估／自己填／之後再查）、自己輸入）、三大營養素與六大類份數、體重／BMI／身體尺寸、喝水、運動、睡眠（含補眠）、心情備註、趨勢圖、餐點照片牆、營養師的叮嚀、給營養師的報告（PDF／分享檔／LINE 文字）、JSON／CSV 匯出匯入、Google 雲端硬碟同步（手機＋電腦）、鼓勵角色「小芽」「小貓」與只在做得不夠時出來提醒的「營養師」（設定裡複選）。

## 開發

```bash
npm run serve          # = python3 -m http.server 8000，然後開 http://localhost:8000
npm test               # 單元測試（Node 內建 test runner，不需安裝任何套件）
npm install && npx playwright install chromium   # 第一次跑 e2e 前
npm run test:e2e       # 瀏覽器測試：舊版備份檔匯入相容性＋主要流程
```

- 沒有打包工具：直接改 `index.html`、`css/`、`js/`。JS 是原生 ES modules。
- Tailwind 用 CDN 版（`cdn.tailwindcss.com`，執行時產生 CSS），所以可以直接在 HTML／JS 字串裡用 Tailwind class。**共用元件樣式寫在 `css/app.css`（純 CSS，用 rem）**，不要依賴 `@apply`。
- 字體大小用 rem：使用者可切「標準／大／特大」（根字級 16／18／20px），新畫面在特大、寬 375px 時不能出現水平捲軸。
- Chart.js 也是 CDN；程式要能在 `Chart` 不存在時照常運作。
- 版本固定的 CDN 檔案（Chart.js、ZXing、foodpack 工具的 xlsx）都加了檢查碼 `integrity`＋`crossorigin="anonymous"`。**換版本要一起重算檢查碼**（指令在 `sw.js` 開頭），Chart.js、ZXing 也要改 `package.json` 的 devDependencies：e2e 會用 npm 裝的同一版檔案驗證檢查碼。

## 檔案與架構

| 檔案 | 內容 |
|---|---|
| `index.html` | 所有畫面：首頁大按鈕、全螢幕輸入頁（`.screen`）、分頁（記錄／我的食物／趨勢／報告）、modal。**所有設定集中在右上 ⚙️ 設定**（`scr-settings` → 基本資料 `scr-profile`、每日目標 `scr-targets`、功能開關 `scr-features`、AI `scr-aikey`、資料與備份 `scr-data`、關於 `scr-about`）；新的設定放進這幾頁，不要再加到其他地方 |
| `js/app.js` | 進入點：依序呼叫各畫面的 `setup()`（綁事件），再啟動（讀資料、邀請碼、雲端登入、同步） |
| `js/ui/*.js` | 畫面和事件（2026-12-16 從 `app.js` 拆出來，每個檔案開頭寫了負責什麼）：`core`（小工具、`state`／`ui`、`persist`、提示訊息、新增／刪除記錄）、`today`（首頁記錄、分頁、修改記錄）、`screens`（`openScreen`、歡迎頁、捷徑）、`food-pick`（查食物、購物車、套餐、外食小幫手、掃條碼）、`my-foods`（我的食物、食物資料庫）、`library`（共用資料庫、外食圖書館、投稿）、`photo-log`（拍照記：先選怎麼記 `scr-photo` → 拍照 `scr-snap` → 這一筆怎麼算 `scr-pendcalc`；待查清單、數幾份 `scr-est`）、`label-calc`（照營養標示算）、`ai-scan`（AI 辨識）、`body-log`（體重、體脂機、喝水、運動、睡眠、血壓血糖）、`trends`（趨勢、照片牆）、`buddy`（小芽、小成就、週報）、`settings`、`report-page`（報告、叮嚀、備份）、`cloud-sync`、`beta`（邀請碼、意見回饋）。頂層只放宣告（都 `export`），綁事件寫在該檔的 `setup()`；別的檔案要改某個 `let` 變數用它的 `setXxx()`（ES module 不能改別的檔案的變數）。新檔案要加進 `app.js` 的 setup 順序和 `sw.js` 的 `CORE` |
| `js/sync.js` | **純函式**：同步的逐筆合併 `mergeData()`（有單元測試） |
| `js/body.js` | **純函式**：BMI／國健署分級、身體尺寸、睡眠時數計算 |
| `js/mascot.js` | 小芽 SVG 與鼓勵訊息（`buildMascotMessages`、決定誰說哪一句的 `castMessages` 是純函式，有單元測試） |
| `js/characters.js` | 小貓、Q 版營養師的 SVG（和小芽同一組 mood，另有 sleepy／rested／full／water／protein 姿勢）。營養師只說「提醒」（calm），一天最多 2 句 |
| `js/report.js` | 營養師報告 HTML／文字摘要 |
| `js/cloud.js` | Google OAuth（整頁跳轉、`drive.file` 權限）與 Drive API |
| `js/db.js` | 照片存 IndexedDB |
| `js/foods.js` | **純函式**：食物資料庫的克數換算、生熟重、六大類份數、搜尋、熱量密度（有單元測試） |
| `js/meals.js` | **純函式**：購物車合計 `sumNutr`、複製某一餐 `copyEntries`、修改記錄改份量（`entryPortion`、`scaleEntry`、`renamePortion`）（有單元測試） |
| `js/insights.js` | **純函式**：跨模組提醒（吃多後體重上升是水分、睡太少、連兩天沒排便），由小芽說出來；小芽關掉時改用首頁「小提醒」卡片（有單元測試） |
| `js/targets.js` | **純函式**：依體重試算目標（Mifflin-St Jeor、熱量底線、三大營養素、喝水目標、重算提醒）（有單元測試） |
| `js/highlights.js` | **純函式**：營養師報告頂端的「本週重點」（有單元測試） |
| `js/bank.js` | **純函式**：熱量銀行（一週總量控管、今天的建議熱量、營養素調整）（有單元測試） |
| `js/ai.js` | AI 辨識：呼叫 Gemini（使用者自己的 Key，存 `meta.ai`）、整理回傳資料（純函式有單元測試）。只能用 CORS 允許的 `content-type`、`x-goog-api-key` 標頭。也有「用自己的 AI App」（不用 Key，`meta.aiPaste`）的提示詞和讀回答（`mealPastePrompt`、`mealFromPaste`、`labelFromPaste`），以及小芽週報「請我的 AI 看看這週」的 `foodDiaryLines`、`weekReviewPrompt` |
| `js/party.js` | **純函式**：吃到飽速記的範本與換算。**畫面 Rev. 43 已拿掉**，只用來把舊版留在裝置上、還沒記下來的速記（`meta.party`）記成記錄（有單元測試） |
| `js/myfoods.js` | **純函式**：我的食物（`customFoods`）：新增頁表單 ↔ 每 100 g／每份、以份計的換算、搜尋、依常用排序（有單元測試） |
| `js/combos.js` | **純函式**：套餐（`combos`）：購物車 → 套餐（每樣存 `snapshot`）、選套餐時找回現在的食物（找不到用 snapshot）、合計、搜尋、排序（有單元測試） |
| `js/packs.js` | **純函式**：食物資料庫（`foodPacks`）：試算表欄位對照、份量／規格拆解、表格 → 食物、找重複、資料庫檔與標準 CSV、查食物的搜尋與「同一個品項收成一組」；自己加到資料庫的（我的食物的 `packId`）合進畫面用的資料庫 `packsWithMine`、我的食物清單 `looseMine`、分享 `packFileWithMine`（整理工具和 App 共用，有單元測試） |
| `tools/foodpack.html`、`tools/foodpack.js` | 食物資料庫整理工具（獨立頁面，不碰 App 的 localStorage）：試算表 → 資料庫檔，App「我的食物 → 匯入食物資料庫」讀進來。「🔑 管理者」區塊用發佈密碼（Apps Script `adminRows`／`adminSaveRows`／`adminPublish`）讀寫公測試算表的「外食圖書館總表」、直接發佈外食圖書館（名稱「外食圖書館」、整理者「飲控隨身記」固定） |
| `js/barcode.js` | **純函式**：條碼：號碼整理、檢查碼、UPC／EAN 比對、在我的食物和食物資料庫找條碼、Open Food Facts 回應 → 我的食物表單（有單元測試）。拍照辨識（BarcodeDetector／ZXing）在 `js/ui/food-pick.js` |
| `js/foodbook.js` | **純函式**：AI 建檔小工具的提示詞與回傳格式、整理 AI 回傳、驗算提醒（熱量／公克、三大營養素、長條圖估讀）、匯出成資料庫檔（有單元測試） |
| `tools/foodbook.html`、`tools/foodbook.js` | AI 建檔小工具（獨立頁面）：書頁照片／掃描 PDF（pdf.js）→ Gemini 讀數字，或「用你自己的 AI」（複製提示詞 → 貼回答）→ 對照照片校對 → 資料庫檔；進度存 IndexedDB `foodbook-tool` |
| `js/achievements.js` | **純函式**：小成就（連續／累計記錄、喝水、量體重、睡眠、運動、體重前進），全部從記錄算、不存；哪些已經慶祝過存 `meta.badgesSeen`（有單元測試） |
| `js/lookup.js` | **純函式**：拍照記・待查的手掌法粗估（`LOOKUP_CATS`）、大小寫法、待查表 CSV 匯出與回填、回填時存成我的食物 `lookupMyFoodForm`（有單元測試） |
| `js/eatout.js` | **純函式**：外食點餐小幫手：資料庫的店家清單、這一餐的建議熱量（一天目標照餐別分、不超過今天還剩的）、主餐＋配餐＋飲料排出 3 組點法、點了之後今天三大營養素還差多少 `macroOutlook`（只提示不限制；購物車合計下面也用）（有單元測試）。畫面 `scr-eatout` 從查食物頁進去，「就點這個」放進購物車 |
| `js/advice.js` | **純函式**：營養師的叮嚀（最上層 `advice`）：貼上的話拆成一條一條、首頁每天輪流 2 條、做到了（每日 `adviceDone`）、報告的做到幾天（有單元測試）。畫面 `scr-advice` 從報告分頁或首頁卡片進去 |
| `js/features.js` | **純函式**：功能開關（`profile.features`）：不是記飲食的功能（體重、喝水、運動、睡眠、心情、體脂機、血壓、血糖）可以各自關掉，首頁格子加 `data-feature`；小芽（`off`）、小成就（`BADGE_FEATURE`）跟著不提醒（有單元測試） |
| `js/vitals.js` | **純函式**：血壓、血糖（每日 `bp`、`glucose`，一天好幾次）：檢查數字、只提醒明顯危險的（很高的血壓、低血糖）、期間摘要、CSV 寫法（有單元測試）。畫面 `scr-bp`、`scr-glucose` |
| `js/backup.js` | **純函式**：首頁的備份提醒：沒連雲端 7 天沒備份、連了雲端但 7 天沒同步成功、登入過期、要先更新；「晚點」3 天（`meta.backupSnoozeUntil`）（有單元測試） |
| `js/invite.js`、`tools/invite/Code.gs` | **公測邀請碼**：管理者的 Google 試算表「飲控隨身記 公測邀請碼」＋綁在上面的 Apps Script（網頁應用程式，`js/config.js` 的 `INVITE_URL`；留空＝不用邀請碼）。新裝置先選「用 Google 帳號登入」或「只用這台裝置」，要輸入 JJ-4 位數字、填姓名才能用；邀請碼也存進同步資料最上層 `betaInvite`，重裝／換裝置用 Google 登入取回就自動登記、不用再輸入（雲端有記錄但沒邀請碼＝舊用戶放行）；有記錄的舊裝置直接放行（`meta.invite.legacy`；雲端有邀請碼時自動升級登記 `upgradeLegacy`，或外食圖書館卡片「我有邀請碼」自己輸入，邀請碼畫面可關）；只連了雲端不算；同號碼＋同裝置名稱＋同姓名在試算表算同一台；每天問一次，號碼改成「停用」就要重新輸入。一組最多 3 台。意見回饋（`scr-feedback`，設定 → 關於）也走同一個 Apps Script（`action: 'feedback'`，只收登記過的裝置、一天 5 則、寫到「回饋」分頁）；截圖和沒邀請碼的舊用戶用分享選單（不限 LINE）。**共用資料庫**（`action: 'packs'`／`'pack'`）：管理者把資料庫檔放自己的雲端硬碟、網址貼到「共用資料庫」分頁打勾發佈；登記過的裝置每 12 小時檢查、自動下載，存 IndexedDB `diet-tracker-shared`（不同步），畫面一律用 `allPacks()`（共用＋自己匯入，同 id 用共用的），要改、要同步的才用 `foodPacks()`；查食物、外食小幫手用 `pickedPacks()`（外食圖書館 `scr-library` 沒勾的店不列，同步資料 `libraryOff`）。改 `Code.gs` 要改 `VERSION`，部署後打開網址確認。`invite.js` 是純函式（有單元測試）；e2e 預設把 `INVITE_URL` 換成空的（`tests/e2e/helpers.mjs` 的 `stubInviteUrl`）。部署見 `docs/INVITE.md` |
| `js/macros.js`、`js/ui/macro-plan.js` | **三大營養素配比**（Rev. 83，每日目標頁）：百分比、克數都能改，調一項由使用者選的另一項補（`adjustPct`），總和 100；防呆：蛋白質不低於標準體重 × 1.2 克、`HARD` 範圍不能存、超出國健署 `SOFT` 範圍黃字提醒；標準體重可選國健署 BMI 22（預設）／Devine／Robinson（`idealWeight`）；三組建議（一般／減重保肌／常做重訓，`PRESETS`、`suggestPct`）給沒有營養師的人選；「📋 給營養師的調整參考」：體組成（骨骼肌、四肢肌肉、體脂）跟一個月前比（`bodyCompChange`）、前 30 天平均吃的、處方紀錄。**處方歷史**最上層 `targetPlans`（`upsertPlan`、`planFor`、`targetsOn`）：目標有變就從那天開始記一筆，報告和超標天數每天對照當天的處方。沒動到配比（只改喝水等）照原本克數存、不檢查。首頁每項顯示達成率和「吃的熱量來源」各佔幾 %（`intakeShare`，以三大營養素熱量為分母），比目標少 3% 以上提示可以補的食物；報告列每天配比、平均配比 vs 目標、達成率。`macros.js` 是純函式（有單元測試） |
| （鈉、糖） | Rev. 84：記錄存 `na`（mg）、`sugar`（g）：`cartEntryFor`、營養標示（`LB_FIELDS` 多糖、鈉）、改份量（`scaleEntry`）。Rev. 87：營養素欄位（`nutrFieldsHTML`，`add-`／`edit-` 的 `sugar`、`na`）看得到、可以改，`readNutrFields`／`writeNutrFields`／`scaleNutr`／`addEntry` 都帶；照營養標示算、AI 讀標示（含沒寫每份克數的）填進這兩格；AI 拆一餐（`MEAL_SCHEMA` 的 `sugar`、`sodium_mg`，貼回答的「糖(g)」「鈉(mg)」欄）照片看得到營養標示才填。**營養標示一律照克數算**（使用者：要有克數可以算，不要抽象的份數）：AI 讀標示回 `per100`（`ai.js` 的 `per100Of`：標示的「每 100 公克」那一欄，沒有就每份÷每份克數），照營養標示算的基準是每 100 克、預設吃 1 份的克數，按鈕是「1 份 30 克」「整包 180 克」（`renderLabelChips`），算出來後「半份／1 份／2 份」收起來（`showPortionByGrams`）；標示上沒有克數才照份數。存我的食物時一份＝標示的每一份量。以前沒存的由 `core.js` 的 `itemSodiumSugar` 透過 `food-pick.js` 註冊的 `sodiumSugarFrom`（`meals.js`，純函式）回頭算，衛福部的要先 `loadFoodDB()`（產生報告前會載入）。`dayTotals` 有 `na／naItems／sugar／sugarItems`，`rangeStats` 有 `avgNa／naDays／naShare` 等；報告列平均和每天的欄位，鈉超過 2400 mg 標紅 |
| `js/exfill.js`、`js/ui/ex-fill.js` | **用 AI 補六大類份數**（Rev. 85，報告分頁 `scr-exfill`）：最近 30 天沒份數的記錄（`logCandidates`）或我的食物 → 「第 1 筆、第 2 筆」編號（`numberRows`，最多 40 筆）→ 有 Key 用 Gemini（`EX_SCHEMA`），沒有的複製給自己的 AI App、貼回答（`exFromPaste`）→ 看過、勾選才寫，標 `exAi`；份數換算熱量差很多的（`exWarn`）預設不勾。「我的資料庫」（Rev. 89，`foodPacks()` 自己匯入的，不含外食圖書館）：補了份數存成自己的版本（`customFoods` 標 `packId`＋`replaces`，`packFoodFor`），資料庫本身不改。待查表（`lookup.js` 的 `CSV_HEAD`）多六大類份數欄，AI 查熱量時一起估，回填存 `ex`＋`exAi`；「AI 幫我算」放進購物車的也標 `exAi`。拍營養標示時 AI 也估一份的份數（`LABEL_PROMPT`／`LABEL_SCHEMA` 的 `exchanges`、`normalizeLabel().ex`、`label.ex`，`scaleLabel` 照吃的量換算）。**(A) 不用 AI 的換算**（Rev. 86）：`exFromMacros(p/c/f, 類別)`（`RULE_CATS`，類別照名稱猜 `guessCat`，便當、飯麵算主食），補份數畫面的「📐 不用 AI：依營養素換算」（每一筆可以改類別，標 `exRule`），自己輸入／修改記錄的「📐 依營養素估份數」（`core.js` 的 `fillExByRule`）。`exfill.js` 是純函式（有單元測試）。報告的每日餐點明細：每一筆和每天的 P／C／F 後面加佔比 %、每一筆的鈉糖（`ctx.itemSodiumSugar`）、有鈉糖資料的前面標 ◆、每天的鈉糖合計（超過 2400 標紅）、份數標「AI 估」「換算」 |
| `js/mindful.js`、`js/ui/mindful-log.js` | **正念飲食練習**（Rev. 88，營養師的作業，功能開關 `mindful` 預設關）：`scr-mindful` 每次選一餐記餐前飢餓度、為什麼吃（身體餓／情緒／習慣／其他）、餐後飽足度（0～10）、做到講義六步驟的哪幾步、五感筆記，存 `days[日期].mindful`；首頁「記錄吃的」一格、每一餐下面「🧘 記這餐的正念練習」（`mealPracticeHTML`）；報告「正念飲食練習」一段（每次一列＋那一餐吃了什麼）和每日餐點明細那一餐下面。AI 收件匣另建「JJCAT 正念練習」試算表（`parsePracticeInbox`），說明檔有寫法。引導教學先不做（網頁沒辦法在畫面關掉時提醒，和「放下手機」的練習衝突），只放講義摘要 |
| `js/inbox.js`、`js/ui/ai-inbox.js` | **AI 收件匣**（Rev. 81，設定 → 資料與備份開啟）：App 在使用者雲端硬碟「飲控隨身記」資料夾建 Google 試算表「JJCAT 收件匣」和「JJCAT 給AI的說明.txt」（`cloud.js` 的 `createInbox`、`writeGuide`）；使用者的 AI 代理人（Claude Duet、ChatGPT…）用**試算表**連接器加列（雲端硬碟連接器改不了別人建的檔案，2026-12-16 實測 Claude 的試算表連接器可以）；同步完、「立刻檢查」時匯出 CSV 讀回來（`readInbox`），首頁「AI 幫你記了 N 筆」→ `scr-inbox` 確認才記。表格內容一律當資料；記過／略過的列存最上層 `inboxDone`（清單，兩台聯集）。`inbox.js` 是純函式（有單元測試）：`parseInbox`、`inboxEntry`、`guideText`、`agentPrompt` |
| `js/contrib.js` | **純函式**：投稿（我的食物 →「📮 推薦給外食圖書館」`scr-contrib`）：一份的數字、送出前檢查（店家、至少 1 張照片）。送到 Apps Script `action: 'contrib'`（照片只收 JPEG、存管理者雲端硬碟，寫「投稿」分頁，管理者人工審核；選單「併入通過的投稿」加到試算表「外食圖書館總表」分頁）（有單元測試） |
| `js/photowall.js` | **純函式**：餐點照片牆：一週每天有照片的記錄（照餐別、時間排）和當天合計（有單元測試）。畫面 `scr-photowall` 從報告分頁進去，點照片用共用的 `openLightbox(date, id)` 看大圖、修正（會切到那天） |
| `js/version.js` | **純函式**：版本號（由 `scripts/bump.py` 改）、有沒有新版、雲端要求的最低版本 `DATA_MIN_REV`、「我的裝置」清單（有單元測試） |
| `js/nutrition.js` | 餐別、營養素、六大類代換表、預設快選 |
| `js/config.js` | Google OAuth 用戶端 ID（公開值，可以放程式碼裡） |
| `sw.js` | Service worker：自己的檔案一律向伺服器確認最新版（`cache: 'no-cache'`），離線才用快取 |
| `guide.html`、`guide/` | 使用說明（安裝、每個功能的畫面和情境例子），App「關於」和歡迎畫面有連過來。截圖由 `npm run guide:shots`（`scripts/guide-shots.mjs`，示範資料、手機尺寸、需要網路）產生；**畫面改了要重拍，說明文字也要跟著改** |
| `privacy.html` | 隱私權政策（Google 同意畫面有連到，不要刪） |
| `tfda_foods.json` | 衛福部 TFDA 食品營養成分資料（每 100g），由 `scripts/build_foods.py` 產生，**不要手改** |
| `scripts/bump.py` | 發佈前跑：版本號加 1（見「發佈」） |
| `scripts/build_foods.py` | TFDA xlsx → `tfda_foods.json` 轉換程式（只用 Python 內建模組） |
| `docs/DATA_FORMAT.md` | 資料格式、版本沿革、相容性規則 |
| `docs/ROADMAP.md` | 改進構想與優先順序（討論用；新想法補在「使用者的想法」） |
| `tests/` | `unit/`（node:test）、`e2e/`（Playwright）、`fixtures/`（各版本的備份檔樣本） |

重點機制：

- **狀態**：`state`（要同步的資料＋只存本機的 `meta`）存 `localStorage['diet_tracker_v2']`；照片另外存 IndexedDB。
- **資料庫和我的食物**：讀資料庫的食物一律用 `packsView()`（原本的＋自己加、改過的），我的食物清單用 `myLoose()`；不要直接改 `foodPacks` 裡的食物（整包合併，兩台裝置會互蓋），自己加的存在 `customFoods` 標 `packId`。
- **儲存**：改到「要同步的資料」一律呼叫 `persist()`（會標記 dirty 並排程同步）；只改本機設定用 `persistLocal()`。每日欄位用 `setDayField(field, value, date)`，它會寫入欄位時間戳 `_t`。新增／修改飲食記錄或我的食物要更新 `updatedAt`；刪除要呼叫 `tombstone('e:'+id)`、`tombstone('customFoods:'+id)`、`tombstone('combos:'+id)` 或 `tombstone('foodPacks:'+id)`。舊的「常吃的」`quickItems` 已停用：不顯示、不新增，但要原樣保留、照常同步。
- **同步**：`doSync()` 下載雲端 JSON → `mergeData(local, remote)` → 上傳照片（只傳新的）→ 下載缺的照片 → 有變才上傳合併結果。照片以 `photoKey`（編輯換照片時變成 `id-時間`）區分版本。一筆最多 3 張照片：第 2、3 張的 key 在記錄的 `morePhotos`（`x_<id>_<時間>`，不能有「-」，原因見 `DATA_FORMAT.md`），新增、刪除、複製記錄時要一起處理（`deleteEntryPhotos`、`morePhotoKeys`）。
- **睡眠**：昨晚的睡眠記在**起床那天**（`nightDate() === ui.date`），補眠也記在當天；這樣才能和當天吃多少比較。
- **提示訊息**：一般提示用 `showToast()`（停 5 秒，有「復原」這類按鈕 7 秒，點一下就關）；**錯誤、要使用者照著做的事用 `showError()`**（紅底，要按「知道了」才關，長輩才不會漏看）。確認視窗 `openConfirm()` 的按鈕文字或標題有「刪除、清空、移除…」才會是紅色。提示訊息的位置和層級寫在 `css/app.css`（`#toast`），不靠 Tailwind。
- **全螢幕輸入頁**：`openScreen(id)` 會 `history.pushState`，手機返回鍵可關閉。新增輸入頁照現有 `scr-*` 的結構做。
- **拍照記**（Rev. 79 合併「估份量」「AI 幫我認」；Rev. 80 使用者回饋改成**先選怎麼記再拍**）：`scr-photo`「這一餐怎麼記？」→ 看營養標示／我知道熱量 → `scr-manual`（看標示的把「照營養標示算」打開，食物和成分表都能拍）；AI／用手估／先拍起來 → `scr-snap` 拍照、寫一句 → **按下去就存成待查**（照片不會不見）→ 接到 AI（`startAiFor`）、用手估（`startHand`）或直接結束。拍照一律**分兩個按鈕**「📷 拍照」「🖼 選照片」（Rev. 82：只加 `capture` 不能選相簿；不加的話新版 Android 只開相簿、沒有相機），按鈕寫 `data-pick="<input id>" data-pick-mode="camera|library"`，由 `core.js` 的 `pickPhoto` 在按下時切換 `capture`／`multiple`；可以放好幾張的 input 加 `data-multi`。待查清單點一筆開 `scr-pendcalc`「這一筆怎麼算」：🤖 AI 幫我算（`scr-ai`，`aiReplace`；有 Key 自動開始）、✋ 我用手估（手比大小粗估，仍是待查；或「數幾份」`scr-est`，`estTarget` 改這一筆）、✏️ 我知道熱量（修改視窗）、⏭ 之後再查。AI 的結果放進購物車，記下來時第一樣**沿用待查那一筆的 id、照片、時間**換掉它（`cartReplace`、`saveGroup(items, replace)`），復原會放回待查那一筆。讀 AI 回答的數字一律用 `js/numtext.js` 的 `readNumber`（範圍、1.2k、全形、千卡），讀不到的品項列在 `skipped` 告訴使用者，不能悄悄丟掉。

## 發佈（push 到 main 就上線）

每次發佈前：

1. `npm test`，有改到流程就再跑 `npm run test:e2e`。
2. **`python3 scripts/bump.py`**：版本號加 1（避免使用者手機新舊檔案混用）。版本＝「發佈日期-當天第幾次（Rev. 第幾次發佈）」，例如 `2026.11.20-1（Rev. 40）`，日期用台灣時間；比較新舊只看 Rev.。它會一起改 `js/version.js`、`version.json`（App 打開時讀它，比自己新就在首頁提示「更新」）、`sw.js` 的快取名稱、`index.html` 的 `?v=`。**不要手改這幾處。**
   - 新增 JS 檔時，也要加進 `sw.js` 的 `CORE` 清單
   - 新功能會寫入舊版看不懂、會弄壞的資料時，改跑 `python3 scripts/bump.py --min-rev`，會同時把 `js/version.js` 的 `DATA_MIN_REV` 調成這次的 Rev.（見 `docs/DATA_FORMAT.md` 相容性規則 9）
3. commit（英文 conventional commits），push 到 `main`。GitHub Pages 約 1 分鐘更新；GitHub 會讓檔案快取最多 10 分鐘。

## 更新 TFDA 食品資料（TFDA 發佈新版 xlsx 時）

1. 把新的 xlsx 放進專案（例如 `docs/`）。
2. `python3 scripts/build_foods.py <xlsx>`：會列出和上一版的差異（新增／刪除／數值變更），先加 `--dry-run` 只看差異。
3. 給使用者看差異摘要，確認沒問題再繼續。
4. `npm test`（含 `tfda_foods.json` 格式檢查）、`python3 scripts/bump.py`、commit、push。

規則：
- 食物 id 就是 TFDA「整合編號」，不能改。TFDA 刪掉的品項，程式會自動保留並標記 `removed`（舊記錄、套餐還找得到），不要手動刪掉。
- 不要修改官方數字；使用者覺得不對的，存成自己的自訂食物。
- 如果 TFDA 改了欄位名稱，程式會停下來並說明缺哪一欄，改 `COLS` 對照表即可。

## 外部服務

- **Google Cloud 專案**：`diet-tracker`（ID `diet-tracker-514411`），擁有者 ericckfeng@gmail.com。只啟用 Google Drive API；OAuth 同意畫面為「外部、實際運作中」，只用非敏感權限 `drive.file`，不需送審。
  - OAuth 用戶端「飲控隨身記 網頁」：JavaScript 來源 `https://ericckfeng.github.io`，重新導向 URI `https://ericckfeng.github.io/jjcat/`（要完全一致，含結尾斜線）。本機測試真實登入的話，要另外在用戶端加上 `http://localhost:8000` 與 `http://localhost:8000/`。
  - **不要綁帳單帳戶**：沒有帳單帳戶就不可能產生費用。
  - 不要新增需要驗證的敏感權限，也不要上傳應用程式標誌（會觸發品牌驗證）。
- 使用者資料存在**每個使用者自己的** Google 雲端硬碟「飲控隨身記」資料夾，開發者看不到。不要加任何會把使用者資料傳到第三方的功能。
  - 例外：掃商品條碼在自己的資料找不到時，只把**條碼號碼**送到 Open Food Facts 查（`privacy.html` 三之一節）；iPhone／iPad 辨識條碼照片時從 jsDelivr 載入 ZXing。照片不上傳。
  - 例外：AI 辨識（使用者自己在設定開啟、貼自己的 Gemini API Key，預設關閉）只在使用者按下辨識時，把那張照片／那句話直接送到 Google。Key 只存在 `meta`，**不能**進同步檔或備份檔；`privacy.html` 第三節有說明。

## 個人網站

個人網站（https://ericckfeng.github.io/）**只在 vault 改**：`~/Brands/ericckfeng/ericckfeng_vault/01_總綱與身分/CIS/範本/個人網站/`，再雙擊 `05_個人網站/發佈個人網站.command` 發佈。不要直接改 `code/ericckfeng.github.io`。

## Git

- commit 訊息用英文 conventional commits（`feat:`、`fix:`…）。
- 只有一個分支 `main`，push 就上線；大改動先開分支，測過再合併。
