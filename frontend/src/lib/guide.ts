// E28 (issue #26): the Monetization guide's copy, English and Hindi. Guidance only: never a promise of monetization.
// The same links as the backend's GUIDE_LINKS (lib/safety.ts); YouTube's own pages are the authority.

export const GUIDE_LINKS = {
  ypp: "https://support.google.com/youtube/answer/1311392",
  disclosure: "https://support.google.com/youtube/answer/14328491",
  guidelines: "https://www.youtube.com/howyoutubeworks/policies/community-guidelines/",
} as const;

export type GuideLang = "en" | "hi";
interface Guide {
  title: string;
  lede: string;
  note: string;
  sections: { id: string; title: string; points: string[] }[];
  linksTitle: string;
  links: Record<keyof typeof GUIDE_LINKS, string>;
}

export const GUIDE: Record<GuideLang, Guide> = {
  en: {
    title: "Monetization guide",
    lede: "How to make AI-assisted Shorts that are original and worth watching: the kind YouTube's Partner Program is meant for.",
    note: "Guidance only. YouTube reviews channels and decides monetization; following this guide can't guarantee it. Read YouTube's own pages below.",
    sections: [
      {
        id: "original",
        title: "Make it yours",
        points: [
          "Add your angle on Create: your opinion, an example from your life, or what most videos get wrong.",
          "Watch the finished video before you approve it, and ask for an edit where it doesn't sound like you.",
          "Each video should teach or show something a viewer didn't have before: a clear idea, not a list of filler.",
        ],
      },
      {
        id: "repeat",
        title: "Avoid repetitive content",
        points: [
          "Don't post many videos that look and sound the same: vary the topic, the hook, the template and the music.",
          "Fewer, better videos beat many similar ones. Channel health on Analytics shows how similar your recent videos are.",
          "Never re-upload or lightly change other creators' videos, scripts or audio.",
        ],
      },
      {
        id: "honest",
        title: "Be honest",
        points: [
          "Every claim is fact-checked; keep it that way. Don't add numbers you can't back up.",
          "Titles and thumbnails must match the video: no clickbait or promises the video doesn't keep.",
          "Videos with an AI voice are marked as altered or synthetic content when uploaded. Keep it on.",
        ],
      },
      {
        id: "sensitive",
        title: "Sensitive topics",
        points: [
          "Money, health, news and real estate need extra care: explain, don't advise; never promise results.",
          "These videos get a short “for information only, not professional advice” line in the description.",
          "Avoid shocking or graphic details; tell disturbing stories with care.",
        ],
      },
    ],
    linksTitle: "YouTube's own pages",
    links: {
      ypp: "YouTube Partner Program overview and eligibility",
      disclosure: "Disclosing altered or synthetic content",
      guidelines: "Community Guidelines",
    },
  },
  hi: {
    title: "मॉनेटाइज़ेशन गाइड",
    lede: "AI की मदद से ऐसे Shorts कैसे बनाएँ जो मौलिक हों और देखने लायक हों: जिनके लिए YouTube Partner Program बना है।",
    note: "यह सिर्फ़ मार्गदर्शन है। चैनल की समीक्षा और मॉनेटाइज़ेशन का फ़ैसला YouTube करता है; इस गाइड को मानने से इसकी गारंटी नहीं मिलती। नीचे YouTube के अपने पेज पढ़ें।",
    sections: [
      {
        id: "original",
        title: "वीडियो को अपना बनाइए",
        points: [
          "Create पर अपना नज़रिया लिखें: आपकी राय, आपकी ज़िंदगी का कोई उदाहरण, या वह बात जो ज़्यादातर वीडियो ग़लत बताते हैं।",
          "मंज़ूरी देने से पहले तैयार वीडियो देखें, और जो आपके जैसा न लगे उसमें बदलाव माँगें।",
          "हर वीडियो दर्शक को कुछ नया सिखाए या दिखाए: एक साफ़ बात, भराव नहीं।",
        ],
      },
      {
        id: "repeat",
        title: "दोहराव से बचें",
        points: [
          "एक जैसे दिखने और सुनाई देने वाले बहुत सारे वीडियो न डालें: विषय, हुक, टेम्पलेट और संगीत बदलते रहें।",
          "कम लेकिन बेहतर वीडियो, बहुत सारे एक जैसे वीडियो से अच्छे हैं। Analytics पर चैनल हेल्थ दिखाता है कि हाल के वीडियो कितने मिलते-जुलते हैं।",
          "दूसरे क्रिएटर्स के वीडियो, स्क्रिप्ट या ऑडियो कभी दोबारा अपलोड या थोड़ा बदलकर न डालें।",
        ],
      },
      {
        id: "honest",
        title: "ईमानदार रहें",
        points: [
          "हर दावे की तथ्य-जाँच होती है; इसे ऐसे ही रखें। ऐसे आँकड़े न जोड़ें जिनका आधार न हो।",
          "टाइटल और थंबनेल वीडियो से मेल खाएँ: कोई क्लिकबेट या झूठा वादा नहीं।",
          "AI आवाज़ वाले वीडियो अपलोड होते समय बदली हुई या सिंथेटिक सामग्री के रूप में चिह्नित होते हैं। इसे चालू रखें।",
        ],
      },
      {
        id: "sensitive",
        title: "संवेदनशील विषय",
        points: [
          "पैसा, स्वास्थ्य, समाचार और रियल एस्टेट में ज़्यादा सावधानी चाहिए: समझाइए, सलाह मत दीजिए; नतीजों का वादा कभी नहीं।",
          "ऐसे वीडियो के विवरण में “सिर्फ़ जानकारी के लिए, पेशेवर सलाह नहीं” की एक पंक्ति जुड़ती है।",
          "चौंकाने वाले या भयानक ब्योरों से बचें; परेशान करने वाली कहानियाँ सावधानी से सुनाएँ।",
        ],
      },
    ],
    linksTitle: "YouTube के अपने पेज",
    links: {
      ypp: "YouTube Partner Program: जानकारी और पात्रता",
      disclosure: "बदली हुई या सिंथेटिक सामग्री बताना",
      guidelines: "कम्युनिटी दिशानिर्देश",
    },
  },
};
