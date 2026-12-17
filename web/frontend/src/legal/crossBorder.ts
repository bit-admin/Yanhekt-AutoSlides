import type { LegalDoc } from "./types";

// Cross-Border Disclosure: where personal data goes across borders, region by
// region. Linked from the sidebar's fine print (after "This website is
// designed for use in <country>") and the legal pages' side menu; no other
// legal document refers to it, and it is not part of the Terms. Every claim must stay true and consistent with
// privacy.ts: it names no transfer mechanism, certification or affiliate the
// Service does not have. Each claim maps to:
//   - processing in Hong Kong SAR -> wrangler placement.region (aws:ap-east-1)
//   - answered at the nearest data centre -> Cloudflare; the country line in
//                                    components/LegalFinePrint.vue
//   - Platform, school sign-in in mainland China -> privacy.ts 3, 4, 6.1
//   - AI, GitHub, registry, email -> privacy.ts 5.3, 6.2, 6.3, 6.6, 6.7
//   - school password not retained -> privacy.ts 3.1
// If any of those change, this document has to change with them.

export const crossBorderDoc: LegalDoc = {
  id: "cross-border",
  title: { en: "Cross-Border Disclosure", zh: "跨境披露" },
  updated: "2026-12-18",
  intro: [
    {
      en: "The Service connects you to your courses wherever you are. To make that possible, personal data may be transferred to, or accessed in, countries and territories other than the one in which you are located, in connection with your use of the Service and to perform the processing described in the Privacy Policy. This Disclosure explains where that happens and on what basis. It should be read together with the Privacy Policy, which it does not extend or vary.",
      zh: "本服務讓閣下無論身處何地，均可連接閣下的課程。為此，就閣下使用本服務及為進行《私隱政策》所述的處理，個人資料可能被轉移至閣下所在國家或地區以外的其他國家及地區，或在該等地方被存取。本披露說明此等情況發生之處及其依據，並應與《私隱政策》一併閱讀；本披露並不擴大或更改該政策。",
    },
    {
      en: "**In short:** the Service is processed in Hong Kong SAR, your courses live on systems in mainland China, and requests travel between the two over a global network. What crosses a border is what each request needs.",
      zh: "**簡而言之：** 本服務於香港特別行政區處理，閣下的課程存於中國內地的系統，而請求經由全球網絡在兩地之間傳送。跨境傳送的，僅為每個請求所需的資料。",
    },
  ],
  sections: [
    {
      id: "controller",
      heading: { en: "1. Who is responsible", zh: "負責者" },
      summary: {
        en: "One Developer, wherever you live; no affiliates or local representatives.",
        zh: "無論閣下居於何處，均由同一開發者負責；並無關聯公司或當地代表。",
      },
      paragraphs: [
        {
          en: "**1.1 The Developer.** Personal data processed by the Service is processed under the responsibility of the Developer, whichever country or territory you live in. The Developer has no affiliated companies, and no other entity controls personal data for any jurisdiction on the Developer's behalf.",
          zh: "**開發者。** 無論閣下居於哪一國家或地區，本服務所處理的個人資料，均在開發者的責任下處理。開發者並無關聯公司，亦無任何其他實體代表開發者就任何司法管轄區控制個人資料。",
        },
        {
          en: "**1.2 No local representative.** The Developer has not appointed a representative in the European Economic Area, the United Kingdom, Switzerland, or any other jurisdiction. Enquiries from any jurisdiction are handled by the Developer directly (section 7).",
          zh: "**並無當地代表。** 開發者並未在歐洲經濟區、英國、瑞士或任何其他司法管轄區委任代表。來自任何司法管轄區的查詢，均由開發者直接處理（第 7 節）。",
        },
      ],
    },
    {
      id: "where",
      heading: { en: "2. Where personal data is processed", zh: "個人資料的處理地點" },
      summary: {
        en: "Hong Kong SAR, a global edge network, mainland China, and services you open or choose.",
        zh: "香港特別行政區、全球邊緣網絡、中國內地，以及閣下開啟或選用的服務。",
      },
      paragraphs: [
        {
          en: "**2.1 Hong Kong SAR.** The Service's server-side processing takes place in the Hong Kong Special Administrative Region.",
          zh: "**香港特別行政區。** 本服務的伺服器端處理於香港特別行政區進行。",
        },
        {
          en: "**2.2 Global network.** Requests reach the Service through the global network of its hosting and edge provider, and are answered at a data centre which that provider selects, usually the one nearest to you on the network. That data centre may be in a country other than your own; the country shown at the foot of the navigation panel (\"This website is designed for use in …\") is the country of the data centre that answered your visit. Being answered there does not mean that the Service is offered in that country, or that your personal data is stored there.",
          zh: "**全球網絡。** 請求經由本服務託管及邊緣供應商的全球網絡到達本服務，並由該供應商選定的數據中心（通常為網絡上距離閣下最近者）回應。該數據中心可能位於閣下所在國家以外；導覽欄底部所示的國家（「This website is designed for use in …」），即為回應閣下該次到訪的數據中心所在國家。由該處回應，並不表示本服務在該國家提供，亦不表示閣下的個人資料存於該處。",
        },
        {
          en: "**2.3 Mainland China.** The Platform, Yanhe 2.0, and the school's sign-in system are operated in mainland China by or for the school. When you sign in, watch, or use notes, the Service passes the data that the request needs to those systems, and they handle it under their own policies.",
          zh: "**中國內地。** 平台、Yanhe 2.0 及學校的登入系統，均由學校或代學校於中國內地營運。閣下登入、觀看或使用筆記時，本服務會將該請求所需的資料傳送至該等系統，並由其依自身政策處理。",
        },
        {
          en: "**2.4 Other services.** Services that you open or choose may process data elsewhere: documentation and release information come from GitHub, which is based in the United States; the Connection page consults registry services in the Asia-Pacific region and elsewhere; AI filtering sends slide images to the AI provider you select, which may be located in any country; and Contact Support messages are delivered through the Developer's email providers. Each does so under its own terms.",
          zh: "**其他服務。** 閣下開啟或選用的服務，可能在其他地方處理資料：文檔及發佈資訊來自總部位於美國的 GitHub；「連接」頁面會查詢位於亞太區及其他地區的註冊服務；AI 篩選會將幻燈片圖像傳送至閣下選擇的 AI 服務供應商，其可能位於任何國家；而「聯絡支援」的訊息則經由開發者的電郵供應商傳遞。上述各方均依其自身條款處理。",
        },
      ],
    },
    {
      id: "mainland",
      heading: { en: "3. People's Republic of China", zh: "中華人民共和國" },
      summary: {
        en: "Data from mainland China is processed in Hong Kong SAR, which is outside the mainland for this purpose.",
        zh: "來自中國內地的資料於香港特別行政區處理，而就此而言，香港位於內地以外。",
      },
      paragraphs: [
        {
          en: "**3.1 Transfer to Hong Kong SAR.** Personal data relating to individuals in mainland China — including sign-in details and the requests you make to the Platform — is processed by the Service in Hong Kong SAR, which, for the purposes of the Personal Information Protection Law, is outside mainland China. Where this occurs, the Developer seeks to do so in accordance with applicable law, including the Personal Information Protection Law.",
          zh: "**轉移至香港特別行政區。** 與中國內地個人有關的個人資料——包括登入資料及閣下向平台發出的請求——由本服務於香港特別行政區處理；就《個人信息保護法》而言，香港特別行政區位於中國內地以外。在此情況下，開發者力求依照適用法律（包括《個人信息保護法》）行事。",
        },
        {
          en: "**3.2 Limited scope.** The Service transfers only what a request you initiate needs, and does not retain your school password after the sign-in request completes. Data you keep in your browser stays on your device.",
          zh: "**範圍有限。** 本服務僅轉移閣下所發起請求的必需資料，並於登入請求完成後不保留閣下的學校密碼。閣下保存在瀏覽器中的資料，仍留於閣下的裝置。",
        },
      ],
    },
    {
      id: "hong-kong",
      heading: { en: "4. Hong Kong SAR", zh: "香港特別行政區" },
      summary: {
        en: "Handled in line with the Personal Data (Privacy) Ordinance.",
        zh: "依照《個人資料（私隱）條例》處理。",
      },
      paragraphs: [
        {
          en: "**4.1 Personal Data (Privacy) Ordinance.** The Developer seeks to handle personal data in line with the data protection principles of the Personal Data (Privacy) Ordinance (Cap. 486), including where data is passed to systems outside Hong Kong SAR as described in section 2.",
          zh: "**《個人資料（私隱）條例》。** 開發者力求依照《個人資料（私隱）條例》（第 486 章）的保障資料原則處理個人資料，包括按第 2 節所述將資料傳送至香港特別行政區以外的系統。",
        },
      ],
    },
    {
      id: "europe",
      heading: {
        en: "5. European Economic Area, United Kingdom, and Switzerland",
        zh: "歐洲經濟區、英國及瑞士",
      },
      summary: {
        en: "Not directed there; no adequacy decision or Standard Contractual Clauses; transfers only as your request needs.",
        zh: "並非以該等地區為對象；並無充分性認定或標準合同條款；僅按閣下請求所需轉移。",
      },
      paragraphs: [
        {
          en: "**5.1 Not directed.** The Service is designed for students of the school and is not directed at individuals in the European Economic Area, the United Kingdom, or Switzerland. The Developer has no establishment in any of them.",
          zh: "**並非以其為對象。** 本服務為學校學生而設計，並非以歐洲經濟區、英國或瑞士的個人為對象。開發者在上述任何地區均無營業機構。",
        },
        {
          en: "**5.2 Transfers.** Where the General Data Protection Regulation, the UK General Data Protection Regulation, or the Swiss Federal Act on Data Protection nonetheless applies, please note that personal data is transferred to Hong Kong SAR and mainland China, which are not the subject of an adequacy decision or adequacy regulations under those laws. The Developer has not entered into Standard Contractual Clauses or the UK International Data Transfer Agreement. Such transfers take place only as necessary to provide the Service you request.",
          zh: "**轉移。** 如《通用數據保障條例》、英國《通用數據保障條例》或瑞士《聯邦數據保護法》仍然適用，請注意個人資料會轉移至香港特別行政區及中國內地，而該等地方並非上述法律下充分性認定或充分性規例的對象。開發者並未訂立標準合同條款或英國國際數據轉移協議。該等轉移僅在提供閣下所請求的服務所必需時進行。",
        },
        {
          en: "**5.3 European data centres.** A visit answered at a data centre in the European Economic Area, the United Kingdom, or Switzerland, as campus networks often are, passes through that data centre in transit only; the Service's processing still takes place in Hong Kong SAR as described in section 2.",
          zh: "**歐洲數據中心。** 由位於歐洲經濟區、英國或瑞士的數據中心回應的到訪（校園網絡經常如此），僅於傳輸過程中經過該數據中心；本服務的處理仍按第 2 節所述於香港特別行政區進行。",
        },
      ],
    },
    {
      id: "other",
      heading: { en: "6. United States and other jurisdictions", zh: "美國及其他司法管轄區" },
      summary: {
        en: "Some providers are based in the United States; no participation in certification schemes.",
        zh: "部分供應商位於美國；並無參與任何認證計劃。",
      },
      paragraphs: [
        {
          en: "**6.1 United States.** The Service's hosting and edge provider and GitHub are based in the United States and may process technical data, such as your IP address, there or elsewhere under their own terms and transfer arrangements.",
          zh: "**美國。** 本服務的託管及邊緣供應商以及 GitHub 均位於美國，並可能依其自身條款及轉移安排，在美國或其他地方處理技術資料（例如閣下的 IP 位址）。",
        },
        {
          en: "**6.2 Certification.** The Developer does not participate in the Global Cross-Border Privacy Rules System, the Global Privacy Recognition for Processors System, or any other data transfer certification scheme.",
          zh: "**認證。** 開發者並無參與全球跨境私隱規則體系、全球處理者私隱認可體系或任何其他數據轉移認證計劃。",
        },
        {
          en: "**6.3 Everywhere else.** Wherever you access the Service from, your personal data is processed as described in this Disclosure and the Privacy Policy, with the same protections. You are responsible for complying with the laws of the place from which you access it.",
          zh: "**其他地方。** 無論閣下從何處存取本服務，閣下的個人資料均按本披露及《私隱政策》所述處理，並享有相同保障。閣下須自行負責遵守其存取地的法律。",
        },
      ],
    },
    {
      id: "general",
      heading: { en: "7. Rights, language, and contact", zh: "權利、語言及聯絡" },
      summary: {
        en: "Your rights are as in the Privacy Policy; informational only; English prevails.",
        zh: "閣下的權利載於《私隱政策》；僅供參考；以英文為準。",
      },
      paragraphs: [
        {
          en: "**7.1 Your rights.** The rights you have over your personal data, and how to exercise them, are described in the Privacy Policy. They are the same wherever you live, subject to any additional rights your local law gives you.",
          zh: "**閣下的權利。** 閣下對其個人資料所享有的權利及行使方式，載於《私隱政策》。無論閣下居於何處，該等權利均屬相同，惟閣下當地法律另行賦予的額外權利除外。",
        },
        {
          en: "**7.2 Status.** This Disclosure is provided for information only. It is not designated as part of the agreement between the User and the Developer and does not amend the Terms and Conditions, the Privacy Policy, or the Copyright & Intellectual Property Notice. In the event of any conflict, those documents prevail.",
          zh: "**地位。** 本披露僅供參考。本披露並未被指定為用戶與開發者之間協議的一部分，亦不修訂《條款及細則》、《私隱政策》或《版權及知識產權聲明》。如有衝突，概以該等文件為準。",
        },
        {
          en: "**7.3 Language.** In the event of any discrepancy between the English and Chinese versions of this Disclosure, the English version shall prevail.",
          zh: "**語言。** 本披露的中英版本如有任何歧義，概以英文版本為準。",
        },
        {
          en: "**7.4 Contact.** Questions about this Disclosure, or about the transfer of your personal data, may be sent to info@yanhekt.org.",
          zh: "**聯絡。** 有關本披露或閣下個人資料轉移的查詢，可發送至 info@yanhekt.org。",
        },
      ],
    },
  ],
};
