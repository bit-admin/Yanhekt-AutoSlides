import type { LegalDoc } from "./types";

// Drafted to describe what this app actually does. Each claim maps to code:
//   - localStorage keys           -> stores/authStore.ts, stores/configStore.ts
//   - slides in IndexedDB         -> lib/slideStore.ts, lib/idb.ts
//   - password / SMS              -> src/routes/login.ts, src/lib/campusSso.ts,
//                                    src/lib/resumeSeal.ts, stores/authStore.ts
//   - Keep Me Signed In           -> src/lib/rememberedSignIn.ts, stores/rememberedSignIn.ts
//   - WebVPN sign-in (3.8)        -> lib/webvpn/sso.ts, stores/webvpnSignIn.ts, src/routes/webvpnLogin.ts
//   - API proxy (incl. notes)     -> src/routes/yanhektProxy.ts -> cbiz.yanhekt.cn
//   - recorded video relay        -> lib/streamUrls.ts, src/routes/recordedMedia.ts
//                                    (same-origin /hls/), progress heartbeat
//                                    -> composables/video/useWatchProgress.ts
//   - Notes and image sharing    -> lib/notes/notesClient.ts, lib/notes/noteImageShare.ts
//   - AI filtering                -> lib/ai/aiFilteringClient.ts, lib/ai/llmClient.ts
//                                    (/api/ai/classify / custom; src/routes/aiProxy.ts)
//   - GitHub fetch on /apps, /docs -> lib/github.ts
//   - registry lookup on /connection -> lib/connection/rdap.ts (APNIC, rdap.org)
// If any of those change, this document has to change with them.
//
// Cross-reads with terms.ts (Notes / Platform storage). Claims about no server-side user archive describe the Service's
// design: credentials and extracted slides are not retained in a Developer
// database after the request that needs them completes.

export const privacyDoc: LegalDoc = {
  id: "privacy",
  title: { en: "Privacy Policy", zh: "私隱政策" },
  updated: "2026-12-28",
  intro: [
    {
      en: 'This Privacy Policy ("Policy") explains how information is handled when you use the AutoSlides web service at www.yanhekt.org (the "Service"), provided by the Developer of AutoSlides. It forms part of, and should be read together with, the Terms and Conditions and the Copyright & Intellectual Property Notice.',
      zh: "本《私隱政策》（下稱「本政策」）說明閣下使用位於 www.yanhekt.org 的 AutoSlides 網頁服務（下稱「本服務」，由 AutoSlides 開發者提供）時，資料的處理方式。本政策構成《條款及細則》及《版權及知識產權聲明》的一部分，並應與其一併閱讀。",
    },
    {
      en: 'In this Policy, "Developer" means the creator and operator of the Service (contact: info@yanhekt.org); "Platform" means the Yanhe Classroom (Yanhekt) systems of the Beijing Institute of Technology; and "User" means you. Capitalised terms not defined here have the meaning given in the Terms where applicable.',
      zh: "在本政策中，「開發者」指本服務的創作者及營運者（聯絡：info@yanhekt.org）；「平台」指北京理工大學的延河課堂（Yanhekt）系統；「用戶」指閣下。本政策未定義的大寫用語，在適用情況下具有《條款及細則》所賦予的涵義。",
    },
    {
      en: "**In short:** the Service has no user accounts of its own and no database of User profiles. Your sign-in token, your settings, and the slides you extract are stored in your own browser by default. AI filtering (changeable in Settings) can send slide images to the AI provider you choose. Notes are saved on the Platform, where images you add to notes are publicly accessible. The Service itself does not keep a server-side archive of your extracted slides or your school password after the login request that needs them completes. If you choose Keep Me Signed In, a sealed copy of your school sign-in is kept in your browser instead (section 3.2).",
      zh: "**簡而言之：** 本服務並無自設的用戶帳戶，亦無用戶檔案資料庫。閣下的登入權杖、設定，以及所提取的幻燈片，預設均儲存在閣下自己的瀏覽器內。AI 篩選（可在設定中更改）可把幻燈片圖像傳送至閣下所選的 AI 服務。筆記儲存於平台，閣下加入筆記的圖像可被公開存取。本服務本身不會在伺服器端歸檔閣下提取的幻燈片，亦不會在完成所需的登入請求後保留閣下的學校密碼。如閣下選擇「保持登錄」，學校登入資料的密封副本會改為保存在閣下的瀏覽器內（見第 3.2 段）。",
    },
  ],
  sections: [
    {
      id: "scope",
      heading: { en: "1. Scope and role of the Developer", zh: "範圍及開發者的角色" },
      summary: {
        en: "This Policy covers the web Service; the Platform and school systems have their own policies.",
        zh: "本政策涵蓋網頁服務；平台及學校系統另有其自身政策。",
      },
      paragraphs: [
        {
          en: "**1.1 Scope.** This Policy applies to the AutoSlides web Service at www.yanhekt.org, including its sign-in proxy, Platform API proxy, and related pages published by the Developer as part of that Service. It does not, by itself, govern third-party sites you open from links (for example the Platform, GitHub, or a custom AI endpoint you configure).",
          zh: "**範圍。** 本政策適用於位於 www.yanhekt.org 的 AutoSlides 網頁服務，包括其登入代理、平台 API 代理，以及開發者作為該服務一部分刊出的相關頁面。本政策本身並不管轄閣下從連結開啟的第三方網站（例如平台、GitHub，或閣下設定的自訂 AI 端點）。",
        },
        {
          en: "**1.2 Desktop application.** The AutoSlides desktop application is a separate client that may store data on your computer under its own local configuration. Where that application opens this Policy or the Terms in a browser, the documents describe the web Service and the shared product principles; local desktop file storage remains on your device under your control.",
          zh: "**桌面應用程式。** AutoSlides 桌面應用程式為獨立的客戶端，或會按其本機配置將資料儲存在閣下的電腦上。當該應用程式在瀏覽器中開啟本政策或《條款及細則》時，該等文件描述的是網頁服務及共同的產品原則；桌面本機檔案儲存仍由閣下在其裝置上控制。",
        },
        {
          en: "**1.3 Not the Platform operator.** The Developer is not BIT and does not operate the Platform. Course Content, Platform notes, and Platform object storage are controlled by the Platform under its own terms and policies.",
          zh: "**並非平台營運者。** 開發者並非 BIT，亦不營運平台。課程內容、平台筆記及平台物件儲存均由平台按其自身條款及政策控制。",
        },
        {
          en: "**1.4 Design principle.** The Service is designed as a **stateless technical intermediary**: it forwards requests you initiate, returns responses, and does not build a Developer-side profile database of Users. The detailed flows below describe where information is held (your browser, the Platform, or a third party you choose) and for what purpose.",
          zh: "**設計原則。** 本服務設計為**無狀態的技術中介**：轉送閣下發起的請求、回傳回應，並不建立開發者端的用戶檔案資料庫。以下各節詳細說明資料存放於何處（閣下的瀏覽器、平台，或閣下選擇的第三方）以及其目的。",
        },
      ],
    },
    {
      id: "on-your-device",
      heading: { en: "2. What stays on your device", zh: "儲存於閣下裝置上的資料" },
      summary: {
        en: "By default your token, settings, and extracted slides live only in this browser.",
        zh: "預設情況下，閣下的權杖、設定及所提取的幻燈片僅保存在此瀏覽器內。",
      },
      paragraphs: [
        {
          en: "**2.1 Sign-in token.** After you sign in, the Platform's access token is kept in your browser's local storage, together with your account identifier, your name as the Platform shows it, and the time you signed in, so that you stay signed in between visits. It is not copied into any user-profile database operated by the Service.",
          zh: "**登入權杖。** 閣下登入後，平台的存取權杖會連同閣下的帳戶識別碼、平台顯示的姓名及登入時間，一併保存在瀏覽器的本機儲存空間（local storage），使閣下在下次到訪時仍保持登入狀態。該權杖不會被寫入本服務營運的任何用戶檔案資料庫。",
        },
        {
          en: "**2.2 Settings and app data.** Your preferences, any credentials you enter for optional features (for example a key for an AI service), and information the Service saves for your later visits (for example your course lists and details already obtained from the Platform or Yanhe 2.0) are kept in local storage on your device. Some of it is also kept in step with your accounts so that the AutoSlides app and your other browsers show the same thing: for example, your course lists are matched with your Platform subscriptions, with your Yanhe 2.0 bookmarks when you are signed in to Yanhe 2.0, and with notes under your Platform account that name each course.",
          zh: "**設定及應用程式資料。** 閣下的偏好設定、閣下為選用功能輸入的任何憑證（例如 AI 服務的金鑰），以及本服務為閣下日後瀏覽而保存的資訊（例如閣下的課程清單，以及已從平台或延河 2.0 取得的資料），均保存在閣下裝置的本機儲存空間內。其中部分資料亦與閣下的帳戶保持一致，使 AutoSlides 應用程式及閣下的其他瀏覽器顯示相同內容：例如閣下的課程清單會與閣下在平台上的訂閱、登入延河 2.0 時與延河 2.0 的收藏，以及閣下平台帳戶下標示各課程的筆記保持一致。",
        },
        {
          en: "**2.3 Extracted slides.** Slides captured during playback are written to your browser's IndexedDB storage on your own device. Exporting to PDF or ZIP is performed locally in your browser. By default the slides are not uploaded anywhere; the optional cases in which a slide image leaves the browser are described in section 5.",
          zh: "**已提取的幻燈片。** 播放期間所擷取的幻燈片會寫入閣下裝置上瀏覽器的 IndexedDB 儲存空間。匯出 PDF 或 ZIP 均在閣下的瀏覽器本機完成。預設不會上傳幻燈片；幻燈片圖像離開瀏覽器的可選情況見第 5 節。",
        },
        {
          en: "**2.4 Cookies.** The Service sets no cookies of its own for advertising, analytics, or cross-site tracking. The Service is protected by Cloudflare, which may set strictly necessary cookies in your browser — for example when a verification check is used to distinguish real visitors from automated traffic. Such cookies exist for security and delivery of the Service and are not used by the Developer to build a marketing profile of you.",
          zh: "**Cookie。** 本服務不會為廣告、分析或跨網站追蹤而設定任何自身的 Cookie。本服務由 Cloudflare 保護，其可能在閣下的瀏覽器中設定必要的 Cookie——例如在使用驗證檢查以區分真實訪客與自動化流量時。該等 Cookie 僅為保安及提供本服務而存在，開發者不會用以建立閣下的營銷剖析檔案。",
        },
        {
          en: "**2.5 Retention on device.** Data in local storage and IndexedDB remains until you clear it, sign out (for the token), uninstall the browser profile, or the browser purges site data under its own policies. The Developer cannot remotely wipe your browser storage.",
          zh: "**裝置上的保留。** 本機儲存空間及 IndexedDB 中的資料會一直保留，直至閣下清除、登出（就權杖而言）、刪除瀏覽器設定檔，或瀏覽器按其自身政策清除網站資料為止。開發者無法遠端抹除閣下瀏覽器的儲存空間。",
        },
      ],
    },
    {
      id: "signing-in",
      heading: { en: "3. Signing in", zh: "登入" },
      summary: {
        en: "Your password is passed to the school's own sign-in system and is not retained by the Service after that request. Keep Me Signed In keeps a sealed copy in your browser, never on the Service.",
        zh: "閣下的密碼會轉交學校自身的登入系統，本服務在該請求完成後不予保留。「保持登錄」只會把密封副本保存在閣下的瀏覽器內，絕不保存在本服務。",
      },
      paragraphs: [
        {
          en: "**3.1 Password sign-in.** If you sign in with your school account, your username and password are sent over an encrypted connection to the Service, which uses them once to authenticate against the school's own single sign-on system (sso.bit.edu.cn) and obtain an access token. **Your school password is not stored, logged, or retained by the Service after that authentication request completes.** If you tick Keep Me Signed In, see section 3.2.",
          zh: "**密碼登入。** 如閣下以學校帳戶登入，閣下的用戶名稱及密碼會經加密連線傳送至本服務；本服務僅使用一次，向學校自身的統一身份認證系統（sso.bit.edu.cn）進行認證並取得存取權杖。**該認證請求完成後，本服務不會儲存、記錄或保留閣下的學校密碼。** 如閣下勾選「保持登錄」，請參閱第 3.2 段。",
        },
        {
          en: "**3.2 Keep Me Signed In.** This box is off unless you tick it. If you tick it, the Service encrypts (seals) your school username and password with a key held only by the Service, and returns the sealed copy to your browser, which keeps it in local storage for up to 30 days. Your browser cannot read it, and the Service does not keep its own copy. To sign you in again without asking for your password, your browser sends the sealed copy back; the Service opens it only for that sign-in request, signs in to the school's system exactly as in section 3.1, and returns a fresh sealed copy valid for another 30 days. Anyone who obtains the sealed copy from this browser could use the Service to sign in as you until it expires, so do not tick the box on a shared or public computer. If it can only be used again with an SMS code, your browser moves it from local storage to the session storage of that tab until you continue, sign in another way, or close the tab. Signing out, or signing in again without the box ticked, deletes it from this browser; the Developer can also invalidate every sealed copy at once by changing the key.",
          zh: "**保持登錄。** 此選項預設不勾選。如閣下勾選，本服務會以只有本服務持有的金鑰加密（密封）閣下的學校用戶名稱及密碼，並把密封副本回傳至閣下的瀏覽器，保存在本機儲存空間最長 30 日。閣下的瀏覽器無法讀取其內容，本服務亦不會自行保留副本。如需在毋須再次輸入密碼的情況下重新為閣下登入，閣下的瀏覽器會把密封副本送回；本服務僅在該次登入請求中開啟副本，按第 3.1 段的相同方式登入學校系統，並回傳一份新的密封副本，有效期再延長 30 日。任何從此瀏覽器取得該密封副本的人，在其失效前均可透過本服務以閣下身分登入，因此請勿在共用或公用電腦上勾選此選項。如該副本須輸入短訊驗證碼方可再次使用，閣下的瀏覽器會把它由本機儲存空間移至該分頁的工作階段儲存空間，直至閣下繼續、以其他方式登入或關閉該分頁為止。登出，或在不勾選此選項的情況下再次登入，均會從此瀏覽器刪除該副本；開發者亦可透過更換金鑰，一次令所有密封副本失效。",
        },
        {
          en: "**3.3 SMS second factor.** If the school requires a one-time SMS code, the Service returns a sealed resume token that holds only the mid-login state needed to finish the flow (cookies and form context for the school system), plus the sealed copy described in section 3.2 if you ticked Keep Me Signed In. That resume token is kept by your browser for up to five minutes, in memory and in the session storage of that browser tab (so reloading the page does not send another code), never in local storage; it is deleted when it is used, when you cancel, when it expires, or when you close the tab. When your browser renews a sign-in on its own and the school asks for a code, no code is sent until you choose to continue; the Service returns the same kind of sealed token for the paused sign-in, kept in the same way, so that continuing only needs the code to be sent. You send the sealed token back with the SMS code; the Service unseals it for that request only, completes the school sign-in, and discards the transient credentials. The Service does not store SMS codes.",
          zh: "**短訊雙重驗證。** 如學校要求一次性短訊驗證碼，本服務會回傳一個經密封的續期權杖，僅載有完成登入流程所需的中途狀態（學校系統的 Cookie 及表單上下文），以及閣下勾選「保持登錄」時第 3.2 段所述的密封副本。該續期權杖最多由閣下的瀏覽器保留五分鐘，存放於記憶體及該瀏覽器分頁的工作階段儲存空間（因此重新載入頁面不會再次發送驗證碼），絕不會寫入本機儲存空間；權杖一經使用、閣下取消、到期或關閉該分頁即會刪除。如閣下的瀏覽器自行續期登入而學校要求驗證碼，在閣下選擇繼續之前不會發送任何驗證碼；本服務會就暫停的登入回傳同類密封權杖，並以相同方式保存，使繼續時只需發送驗證碼。閣下將密封權杖連同短訊驗證碼一併送回；本服務僅在該次請求中解密、完成學校登入，並丟棄短暫憑證。本服務不會儲存短訊驗證碼。",
        },
        {
          en: "**3.4 Token sign-in.** Alternatively you may supply sign-in tokens that already exist in your own browser: the Platform token and, optionally, your Yanhe 2.0 session token (the optional bookmarklet reads them from the Platform's local storage and from the cookie Yanhe 2.0 sets for yanhekt.cn). The Service passes each token to the platform that issued it, to check that it is valid and that both belong to the same account; if either check fails, nothing is signed in. Your password and SMS code are never sent to the Service in this case. A Yanhe 2.0 session is then stored as described in section 3.6.",
          zh: "**權杖登入。** 閣下亦可改為提供已存在於閣下瀏覽器中的登入權杖：平台權杖，以及可選的延河 2.0 工作階段權杖（可選的書籤小工具會從平台的本機儲存空間，以及延河 2.0 為 yanhekt.cn 設定的 Cookie 中讀取）。本服務會把每個權杖轉交簽發它的平台，以核實其有效並屬於同一帳戶；任何一項核實失敗，均不會登入。在此情況下，閣下的密碼及短訊驗證碼絕不會傳送至本服務。延河 2.0 工作階段其後按第 3.6 段所述儲存。",
        },
        {
          en: "**3.5 Signing out.** Signing out deletes the stored Platform token and any Keep Me Signed In copy from your browser immediately and asks the Platform to revoke that token. It does not by itself delete your extracted slides or settings on this browser.",
          zh: "**登出。** 登出會立即從閣下的瀏覽器中刪除已儲存的平台權杖及任何「保持登錄」副本，並請求平台撤銷該權杖。登出本身不會刪除此瀏覽器上已提取的幻燈片或設定。",
        },
        {
          en: "**3.6 Yanhe 2.0.** After a successful campus sign-in, the Service can use the same campus session to request a separate sign-in for Yanhe 2.0. Your password and SMS code are not sent to Yanhe 2.0. If it accepts the session, this browser stores the Yanhe 2.0 session token, together with your account identifier, your name as Yanhe 2.0 shows it, your Yanhe 2.0 user and school identifiers, the phone number Yanhe 2.0 uses to sign video addresses, the session's expiry time and the time it was issued. The Service does not keep a copy; when this browser asks Yanhe 2.0 for something (for example, to check on each visit that the session is still valid), the Service passes the token to Yanhe 2.0 for that request only. Signing out removes the session from this browser; it does not sign you out of the school's sites.",
          zh: "**延河 2.0。** 校園登入成功後，本服務可透過同一校園工作階段向延河 2.0 申請獨立登入，不會向延河 2.0 傳送閣下的密碼或短訊驗證碼。若登入成功，此瀏覽器會儲存延河 2.0 工作階段權杖，以及閣下的帳戶識別碼、延河 2.0 顯示的姓名、延河 2.0 使用者及學校識別碼、延河 2.0 用於簽署影片地址的電話號碼、工作階段的到期時間及簽發時間。本服務不會保留副本；此瀏覽器向延河 2.0 提出請求時（例如每次造訪時核實工作階段是否仍然有效），本服務僅為該次請求把權杖轉交延河 2.0。登出會移除此瀏覽器中的工作階段，但不會使閣下登出學校網站。",
        },
        {
          en: "**3.7 Purpose.** Sign-in data is processed solely to authenticate you to the Platform (or to complete a token you already hold) so that the Service can act as your client. It is not used for advertising or sale of personal information.",
          zh: "**目的。** 登入資料僅為向平台認證閣下身分（或完成閣下已持有的權杖）而處理，使本服務能作為閣下的客戶端運作。該等資料不用於廣告或出售個人資料。",
        },
        {
          en: "**3.8 Sign-in through the school's WebVPN.** When you use the Service through the school's WebVPN, you can choose to continue with the campus sign-in you already have there. Your browser then uses that sign-in to request a single-use ticket for the Platform, which the Service exchanges for a Platform token, and to sign in to Yanhe 2.0, whose session is checked and stored as described in sections 3.4 and 3.6. The Service does not receive your password, an SMS code, or the campus sign-in itself. If you tick Keep Me Signed In beside this option, your browser stores only your account identifier and that choice, and signs you in again in the same way when needed; signing out deletes it.",
          zh: "**經學校 WebVPN 登入。** 閣下經學校 WebVPN 使用本服務時，可選擇沿用閣下在該處已有的校園登入。閣下的瀏覽器會以該登入申請一張僅供平台使用的一次性票據，由本服務換取平台權杖，並登入延河 2.0，其工作階段按第 3.4 及 3.6 段所述核實及儲存。本服務不會取得閣下的密碼、短訊驗證碼或該校園登入本身。如閣下勾選此選項旁的「保持登錄」，閣下的瀏覽器只會儲存閣下的帳戶識別碼及該選擇，並在需要時以相同方式重新為閣下登入；登出即會刪除。",
        },
      ],
    },
    {
      id: "through-the-service",
      heading: { en: "4. Requests that pass through the Service", zh: "經由本服務傳送的請求" },
      summary: {
        en: "The Service relays your Platform requests; it keeps no server-side user archive of them.",
        zh: "本服務將閣下對平台的請求轉送出去，並不會在伺服器端為其建立用戶歸檔。",
      },
      paragraphs: [
        {
          en: "**4.1 Why a relay is needed.** A browser cannot call the Platform's API directly (cross-origin and signature requirements), so course listings, playback details, notes, and image uploads you initiate are requested through the Service, which forwards them to the Platform (cbiz.yanhekt.cn) and returns the response to you. Your token travels with those requests because the Platform requires it to identify you. When you open the Service through the school's WebVPN, everything your browser exchanges with the Service, including slide images sent for built-in AI filtering, also passes through that WebVPN, which the school operates under its own policies.",
          zh: "**為何需要轉送。** 瀏覽器無法直接呼叫平台的 API（跨來源及簽署要求），因此課程列表、播放資訊，以及閣下發起的筆記與圖像上傳，均經由本服務請求；本服務將其轉送至平台（cbiz.yanhekt.cn），再把回應傳回閣下。由於平台需要藉此識別閣下身分，閣下的權杖會隨該等請求一併傳送。閣下經學校 WebVPN 使用本服務時，閣下的瀏覽器與本服務之間傳送的所有內容（包括為內建 AI 篩選而傳送的幻燈片圖像）亦會經過該 WebVPN；該 WebVPN 由學校按其自身政策營運。",
        },
        {
          en: "**4.2 Video.** Recorded lectures are streamed through the Service, which signs each Platform request. When the Service is opened through the school's WebVPN, recorded lectures may instead be fetched by your browser from the Platform through that WebVPN. Access to the Service, including this relay, may be limited to certain networks. Live streams are fetched by your browser directly from the Platform's content network where the Platform permits it.",
          zh: "**影片。** 錄播課程經由本服務串流，由本服務為每個平台請求簽署。閣下經學校 WebVPN 使用本服務時，錄播課程或改由閣下的瀏覽器經該 WebVPN 直接向平台獲取。本服務（包括此中轉）的存取或僅限於特定網絡。在平台允許的情況下，直播由閣下的瀏覽器直接向平台的內容網絡獲取。",
        },
        {
          en: "**4.3 No server-side user archive.** The Service is designed as a **stateless relay**: it does not operate a Developer database of your account, your viewing history, or the Content you access, and it does not retain school passwords after the login request completes (section 3; a Keep Me Signed In copy is held sealed by your browser, not by the Service). Mid-login state for SMS is sealed and held only by your browser for a few minutes. Ordinary request handling may involve ephemeral processing in memory on the edge in order to forward traffic; that is not a persistent archive of your activity for the Developer to browse later.",
          zh: "**並無伺服器端用戶歸檔。** 本服務設計為**無狀態中轉**：並不營運載有閣下帳戶、觀看記錄或所存取內容的開發者資料庫，亦不會在登入請求完成後保留學校密碼（見第 3 節；「保持登錄」副本經密封後由閣下的瀏覽器持有，而非本服務）。短訊登入的中途狀態經密封後僅由閣下的瀏覽器持有數分鐘。一般請求處理或會在邊緣以記憶體進行短暫處理以便轉送流量；此並非供開發者其後瀏覽的持久活動歸檔。",
        },
        {
          en: "**4.4 Hosting and network infrastructure.** Requests are carried over the Developer's hosting and edge provider (Cloudflare). That provider processes network-level data (for example IP address, timestamps, and security signals) as needed to deliver, protect, and operate the Service, under its own terms and infrastructure policies. The Developer does not use that infrastructure to sell your personal information or to serve third-party advertising.",
          zh: "**託管及網絡基礎設施。** 請求經由開發者的託管及邊緣供應商（Cloudflare）傳送。該供應商按提供、保護及營運本服務所需，處理網絡層資料（例如 IP 位址、時間戳及保安訊號），並受其自身條款及基礎設施政策約束。開發者不會利用該基礎設施出售閣下的個人資料或投放第三方廣告。",
        },
      ],
    },
    {
      id: "when-slides-leave",
      heading: {
        en: "5. When slide images leave your browser",
        zh: "幻燈片圖像何時離開閣下的瀏覽器",
      },
      summary: {
        en: "Only when you use AI filtering or Notes features that send images outward.",
        zh: "僅在閣下使用會向外傳送圖像的 AI 篩選或筆記功能時。",
      },
      paragraphs: [
        {
          en: "**5.1 Default.** If you only watch, extract, review, and export slides, those images stay in IndexedDB on your device. Nothing in that path uploads a slide to the Developer as a permanent store or to a third party.",
          zh: "**預設。** 如閣下僅觀看、提取、審閱及匯出幻燈片，該等圖像會留在閣下裝置的 IndexedDB 內。該路徑不會把幻燈片作為永久儲存上傳至開發者，亦不會上傳至第三方。",
        },
        {
          en: "**5.2 AI filtering.** When AI filtering is enabled (it can be turned on or off in Settings), candidate slide images are sent from your browser as base64 PNG frames to the AI provider you have selected, solely so that provider can return a classification (for example slide / not a slide / possible edit). The Service does not use those images to train a model on your behalf. You choose one of the options in sections 5.3–5.4.",
          zh: "**AI 篩選。** 當 AI 篩選已啟用（可在設定中開關）時，候選幻燈片圖像會以 base64 PNG 形式由閣下的瀏覽器直接傳送至閣下所選的 AI 服務，僅供其回傳分類結果（例如：幻燈片／非幻燈片／可能為編輯畫面）。本服務不會用該等圖像代閣下訓練任何模型。閣下可選擇第 5.3 至 5.4 節所述其中一項。",
        },
        {
          en: "**5.3 Built-in AI.** Requests go through the Service to the Developer's AI backend and are accepted only while you are signed in. The image is used to produce the classification response for that request and is not retained by the Service as a slide library.",
          zh: "**內建 AI。** 請求經由本服務送往開發者的 AI 後端，僅在閣下已登入時受理。圖像僅用於產生該次請求的分類回應，本服務不會將其作為幻燈片庫保留。",
        },
        {
          en: "**5.4 Custom endpoint.** If you configure an OpenAI-compatible base URL, API key, and model, images and that key are sent from your browser directly to the endpoint you named. That provider's own policies then apply; the Service never sees the key or the image on a server of its own.",
          zh: "**自訂端點。** 如閣下設定 OpenAI 相容的基底網址、API 金鑰及模型，圖像及該金鑰會由閣下的瀏覽器直接送往閣下指定的端點。其後適用該服務供應商自身的政策；本服務的伺服器不會看到該金鑰或圖像。",
        },
        {
          en: "**5.5 Notes and image sharing.** When you read or edit notes in the Service, it uses the notes under your Platform account. Images you add from your device are uploaded to the Platform’s own storage (Yanhekt MinIO at coss.yanhekt.cn). Anyone who has an image’s address can open it there without signing in. Creating an image share link does not upload anything or include your note text, but the link names each image, so anyone you give it to can open those images. Do not upload private or sensitive images.",
          zh: "**筆記及圖像分享。** 閣下透過本服務閱讀或編輯筆記時，使用的是閣下平台帳戶下的筆記。閣下從裝置加入的圖像會上傳至平台自身的儲存（延河課堂位於 coss.yanhekt.cn 的 MinIO）。任何持有圖像網址的人均可在未登入的情況下開啟該圖像。建立圖像分享連結不會上傳任何資料，亦不包含筆記文字，但連結會指明每一張圖像，因此任何獲閣下提供連結的人均可開啟該等圖像。請勿上傳私人或敏感圖像。",
        },
      ],
    },
    {
      id: "third-parties",
      heading: { en: "6. Third parties", zh: "第三方" },
      summary: {
        en: "The Platform, the school, AI providers you choose, and infrastructure providers each see what they must to perform their role.",
        zh: "平台、學校、閣下選擇的 AI 服務及基礎設施供應商，均會看到履行其角色所需的資料。",
      },
      paragraphs: [
        {
          en: "**6.1 The Platform and the school.** Everything you do through the Service is, from the Platform's perspective, an ordinary use of your own account — including notes you create and images you upload when Notes is on. The Platform and the school's sign-in system receive and handle that activity under their own policies. The Developer has no control over, and no general visibility into, what they record on their systems.",
          zh: "**平台及學校。** 從平台的角度而言，閣下透過本服務所作的一切，均屬對閣下自身帳戶的一般使用——包括啟用筆記時所建立的筆記及上傳的圖像。平台及學校的登入系統會依其自身政策接收及處理該等活動。開發者對其系統上所記錄的內容既無控制權，亦無一般可見性。",
        },
        {
          en: "**6.2 AI providers.** When AI filtering is enabled, the provider you selected (built-in or custom) receives the slide images you submit for classification, as described in section 5. Their handling of those requests is governed by their own terms and policies.",
          zh: "**AI 服務供應商。** 啟用 AI 篩選時，閣下所選的服務（內建或自訂）會收到閣下提交以供分類的幻燈片圖像，詳見第 5 節。其對該等請求的處理受其自身條款及政策管轄。",
        },
        {
          en: "**6.3 GitHub.** The Desktop Apps page fetches release information and documentation from GitHub, and the Documentation pages fetch the app guides and developer documentation from GitHub (in either case, if GitHub is unreachable, from a mirror such as gh-proxy.org). Opening those pages reveals your IP address to those services in the ordinary course of making a request. No other page of the Service contacts them for unrelated purposes.",
          zh: "**GitHub。** 「桌面應用」頁面會從 GitHub 獲取發佈資訊及文檔，「文檔」頁面亦會從 GitHub 獲取各應用的使用指南及開發者文檔（兩者如無法連接 GitHub，均改用例如 gh-proxy.org 的鏡像）。開啟該等頁面時，會如一般網絡請求般向該等服務透露閣下的 IP 位址。本服務的其他頁面不會為無關目的與其聯絡。",
        },
        {
          en: "**6.4 Video relay.** Outside the school's WebVPN, recorded video is signed and proxied by the Service through this site. Live streams do not use that path by default.",
          zh: "**影片中轉。** 在學校 WebVPN 以外，錄播影片由本服務經由本網站簽署及代理。直播預設不使用該路徑。",
        },
        {
          en: "**6.5 Infrastructure.** Cloudflare and any other infrastructure providers used to host or protect the Service process technical traffic data as described in section 4.4.",
          zh: "**基礎設施。** Cloudflare 及用於託管或保護本服務的任何其他基礎設施供應商，會按第 4.4 節所述處理技術流量資料。",
        },
        {
          en: "**6.6 Connection page.** The Connection page looks up the public registry record for your IP address directly from APNIC (and, if APNIC does not answer, from rdap.org). Opening that page reveals your IP address to those services in the ordinary course of making the request. No other page of the Service contacts them.",
          zh: "**連接頁面。** 「連接」頁面會直接向 APNIC（如 APNIC 無回應，則改向 rdap.org）查詢閣下 IP 位址的公開註冊記錄。開啟該頁面時，會如一般網絡請求般向該等服務透露閣下的 IP 位址。本服務的其他頁面不會與其聯絡。",
        },
        {
          en: "**6.7 Contact Support.** When you send a message through Contact Support, the Service checks your sign-in with the Platform and emails your message to the Developer, together with your name, your account number and basic details about the app you are writing about. The Developer's reply goes to your school email address. Nothing is sent until you choose to send it, and the Service keeps no copy.",
          zh: "**聯絡支援。** 閣下透過「聯絡支援」發送訊息時，本服務會向平台核實閣下的登入狀態，並以電郵將閣下的訊息，連同閣下的姓名、帳戶編號及所涉應用的基本資料，發送予開發者。開發者的回覆會寄往閣下的學校電郵地址。在閣下選擇發送前，不會傳送任何內容；本服務亦不會保留副本。",
        },
      ],
    },
    {
      id: "not-done",
      heading: { en: "7. What the Service does not do", zh: "本服務不會做的事" },
      summary: {
        en: "No advertising, no marketing analytics, no sale of personal information, no training a Developer model on your slides.",
        zh: "沒有廣告、營銷分析、出售個人資料，亦不會用閣下的幻燈片訓練開發者模型。",
      },
      paragraphs: [
        {
          en: "**7.1 No advertising or sale of data.** The Service contains no advertising, no third-party advertising pixels, and no sale of personal information. The Developer does not sell or rent your school credentials, tokens, or extracted slides.",
          zh: "**無廣告或出售資料。** 本服務不含廣告、不含第三方廣告像素，亦不出售個人資料。開發者不會出售或出租閣下的學校憑證、權杖或已提取的幻燈片。",
        },
        {
          en: "**7.2 No marketing profile.** The Service does not build a marketing or behavioural advertising profile of you. It does not use your Content to train a foundation model of the Developer's own on the basis of your extracted slides.",
          zh: "**無營銷剖析。** 本服務不會建立閣下的營銷或行為廣告剖析檔案。亦不會基於閣下提取的幻燈片，使用閣下的內容訓練開發者自身的基礎模型。",
        },
        {
          en: "**7.3 Images leave only when a feature requires it.** Slide images leave your browser only when a feature you use requires it (section 5) — AI filtering you enable, or Notes / note image upload you use. Local watch, extract, review, and export do not upload slides to the Developer as a library.",
          zh: "**圖像僅在功能需要時離開。** 幻燈片圖像僅在閣下所使用的功能有此需要時才會離開瀏覽器（見第 5 節）——即閣下啟用的 AI 篩選，或閣下使用的筆記／筆記圖像上傳。本機觀看、提取、審閱及匯出不會把幻燈片作為資料庫上傳至開發者。",
        },
      ],
    },
    {
      id: "security",
      heading: { en: "8. Security", zh: "保安" },
      summary: {
        en: "Encryption in transit and design choices that limit what the Developer holds; no method is perfect.",
        zh: "傳輸加密及限制開發者持有範圍的設計；但任何方法均非完美。",
      },
      paragraphs: [
        {
          en: "**8.1 Measures.** The Service is delivered over HTTPS. School passwords are used only for the authentication request described in section 3 and are not retained by the Service afterwards; a Keep Me Signed In copy is sealed and held in your browser. SMS mid-login state is sealed for a short period and held in your browser. Platform tokens and AI keys that you store stay in your browser's local storage under your control.",
          zh: "**措施。** 本服務經 HTTPS 提供。學校密碼僅用於第 3 節所述的認證請求，其後本服務不予保留；「保持登錄」副本經密封後保存在閣下的瀏覽器中。短訊登入中途狀態經密封並短暫保存在閣下的瀏覽器中。閣下儲存的平台權杖及 AI 金鑰留在閣下控制下的瀏覽器本機儲存空間。",
        },
        {
          en: "**8.2 No perfect security.** No method of transmission or storage is completely secure. The User remains responsible for the physical and account security of their own device, for not sharing tokens or passwords, and for what they choose to upload to the Platform (including note images, which anyone who has their address can open).",
          zh: "**並無完美保安。** 任何傳輸或儲存方法均非完全安全。用戶仍須對其自身裝置的實體及帳戶保安負責，不得分享權杖或密碼，並須對其選擇上傳至平台的內容負責（包括任何持有其網址的人均可開啟的筆記圖像）。",
        },
      ],
    },
    {
      id: "deleting",
      heading: { en: "9. Accessing and deleting your data", zh: "查閱及刪除閣下的資料" },
      summary: {
        en: "Browser data is yours to clear; notes and images on the Platform follow Platform tools.",
        zh: "瀏覽器資料可由閣下自行清除；平台上的筆記與圖像則依平台工具處理。",
      },
      paragraphs: [
        {
          en: "**9.1 Data on your device.** Because the Service keeps its copy of your token, settings, and local slides only in your browser, you can remove that copy yourself: sign out to delete the token (and ask the Platform to revoke it), and clear this site's data in your browser settings to erase settings and every slide stored in IndexedDB. The Service holds no separate server-side archive of those items for the Developer to delete on your behalf.",
          zh: "**裝置上的資料。** 由於本服務對閣下權杖、設定及本機幻燈片的保存僅存在於閣下的瀏覽器內，閣下可自行將其移除：登出即可刪除權杖（並請求平台撤銷該權杖）；在瀏覽器設定中清除本網站的資料，即可抹除設定及 IndexedDB 中所有已儲存的幻燈片。本服務並無另存伺服器端歸檔可供開發者代閣下刪除。",
        },
        {
          en: "**9.2 Data on the Platform.** Deleting local browser data does not remove notes, uploaded images, or other material that already sits in your Platform account. Use the Platform's own note tools — or contact the Platform — to manage or delete that material. It also does not close or alter your school account.",
          zh: "**平台上的資料。** 刪除本機瀏覽器資料，不會移除已存在於閣下平台帳戶中的筆記、已上傳圖像或其他資料。請使用平台自身的筆記工具——或聯絡平台——以管理或刪除該等資料。此舉亦不會關閉或更改閣下的學校帳戶。",
        },
        {
          en: "**9.3 Third-party providers.** Data you sent to an AI provider, GitHub, or a custom endpoint you configured must be managed under that provider's own tools and policies. The Developer cannot delete data from systems it does not control.",
          zh: "**第三方服務供應商。** 閣下傳送至 AI 服務、GitHub 或閣下設定的自訂端點的資料，須按該供應商自身的工具及政策管理。開發者無法從其不控制的系統中刪除資料。",
        },
        {
          en: "**9.4 Questions.** For questions about this Policy or about data the Service processes, contact the Developer at the address in section 11. Requests that concern only Platform-held data should be directed to the Platform or your institution.",
          zh: "**查詢。** 如對本政策或本服務所處理的資料有疑問，請按第 11 節的地址聯絡開發者。僅涉及平台所持資料的請求，應向平台或閣下所屬機構提出。",
        },
      ],
    },
    {
      id: "children",
      heading: { en: "10. Children and institutional use", zh: "未成年人及機構使用" },
      summary: {
        en: "Intended for authorised Platform users; not directed at young children.",
        zh: "供獲授權的平台用戶使用；並非以幼兒為對象。",
      },
      paragraphs: [
        {
          en: "**10.1 Intended audience.** The Service is intended for persons who already have lawful access to the Platform (for example students or staff under institutional rules). It is not directed at children who lack capacity to agree to the Terms or to use the Platform.",
          zh: "**預定對象。** 本服務供已合法存取平台的人士使用（例如按機構規則的學生或教職員）。本服務並非以欠缺同意本條款或使用平台之行為能力的兒童為對象。",
        },
        {
          en: "**10.2 Institutional rules.** Where your institution imposes additional rules on access to course materials, recording, or notes, those rules continue to apply. This Policy does not grant permission that the Platform or your institution has not granted.",
          zh: "**機構規則。** 如閣下所屬機構就課程資料存取、錄製或筆記另有規定，該等規定仍然適用。本政策並不授予平台或閣下所屬機構未授予的權限。",
        },
      ],
    },
    {
      id: "changes",
      heading: { en: "11. Changes, language, and contact", zh: "變更、語言及聯絡" },
      summary: {
        en: "Material changes update the date above; English prevails; contact the Developer with questions.",
        zh: "重大變更會更新上方日期；以英文為準；查詢請聯絡開發者。",
      },
      paragraphs: [
        {
          en: "**11.1 Changes.** If this Policy changes materially, the date shown at the top of this page will be updated. Where practicable, the Developer may also provide an in-product notice. Continuing to use the Service after a change becomes effective indicates acceptance of the revised Policy. If you do not agree, you must stop using the Service and may clear site data as described in section 9.",
          zh: "**變更。** 如本政策有重大變更，本頁頂部所示的日期將會更新。在可行情況下，開發者亦可提供產品內通知。變更生效後繼續使用本服務，即表示接受經修訂的政策。如閣下不同意，則必須停止使用本服務，並可按第 9 節所述清除網站資料。",
        },
        {
          en: "**11.2 Language.** In the event of any discrepancy between the English and Chinese versions of this Policy, the English version shall prevail.",
          zh: "**語言。** 本政策的中英版本如有任何歧義，概以英文版本為準。",
        },
        {
          en: "**11.3 Contact.** For questions about this Policy or about personal data processed by the Service, please contact info@yanhekt.org. For Platform storage configuration, takedown of Platform-hosted objects, or institutional data-protection processes, contact the Platform or your institution; the Developer cannot delete or reconfigure Platform buckets.",
          zh: "**聯絡。** 如對本政策或本服務所處理的個人資料有任何疑問，請聯絡 info@yanhekt.org。有關平台儲存配置、平台託管物件的下架，或機構資料保護程序，請聯絡平台或閣下所屬機構；開發者無法刪除或重新配置平台儲存桶。",
        },
      ],
    },
  ],
};
