const config = {
  data: {
    // Main invitation title that appears on the page
    title: "吴彦骁 & 焦芮的婚礼邀请函",
    // Opening message/description of the invitation
    description:
      "诚邀您参加吴彦骁和焦芮的婚礼", // Nanti ini dibikin random
    // Groom's name
    og_image: "https://yanxiao.me/images/og.jpg" ,
    groomName: "吴彦骁",
    // Bride's name
    brideName: "焦芮",
    // Groom's parents names
    parentGroom: "Bapak Groom & Ibu Groom",
    // Bride's parents names
    parentBride: "Bapak Bride & Ibu Bride",
    // Wedding date (format: YYYY-MM-DD)
    date: "2024-12-24",
    // Google Maps link for location (short clickable link)
    maps_url: "https://goo.gl/maps/abcdef",
    // Google Maps embed code to display map on website
    // How to get: open Google Maps → select location → Share → Embed → copy link
    maps_embed:
      "https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d3966.0000000000005!2d106.8270733147699!3d-6.175392995514422!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x2e69f4f1b6d7b1e7%3A0x2e69f4f1b6d7b1e7!2sMonumen%20Nasional!5e0!3m2!1sid!2sid!4v1633666820004!5m2!1sid!2sid",
    // Event time (free format, example: "10:00 - 12:00 WIB")
    time: "16:16 - 17:30 WIB",
    // Venue/building name
    location: "Grand Ballroom, Hotel Majesty",
    // Full address of the wedding venue
    address: "Jl. Jend. Sudirman No.1, Jakarta",
    // Image that appears when link is shared on social media
    ogImage: "/images/og-image.jpg",
    // Icon that appears in browser tab
    favicon: "/images/favicon.ico",
    // List of event agenda/schedule
    agenda: [
      {
        // First event name
        title: "Akad Nikah",
        // Event date (format: YYYY-MM-DD)
        date: "2024-12-24",
        // Start time (format: HH:MM)
        startTime: "16:16",
        // End time (format: HH:MM)
        endTime: "17:30",
        // Event venue
        location: "Grand Ballroom, Hotel Majesty",
        // Full address
        address: "Jl. Jend. Sudirman No.1, Jakarta",
      },
      {
        // Second event name
        title: "Resepsi Nikah",
        date: "2024-12-24",
        startTime: "16:16",
        endTime: "17:30",
        location: "Grand Ballroom, Hotel Majesty",
        address: "Jl. Jend. Sudirman No.1, Jakarta",
      }
      // You can add more agenda items with the same format
    ],

    // Background music settings
    audio: {
      // Music file (choose one or replace with your own file)
      src: "/audio/fulfilling-humming.mp3", // or /audio/nature-sound.mp3
      // Music title to display
      title: "Fulfilling Humming", // or Nature Sound
      // Whether music plays automatically when website opens
      autoplay: true,
      // Whether music repeats continuously
      loop: true
    },

    // List of bank accounts for digital envelope/gifts
    banks: [
      {
        // Bank name
        bank: "Bank Central Asia",
        // Account number
        accountNumber: "1234567890",
        // Account holder name (all uppercase)
        accountName: "FULAN",
      },
      {
        bank: "Bank Mandiri",
        accountNumber: "0987654321",
        accountName: "FULANA",
      }
      // You can add more banks with the same format
    ]
  }
};

export default config;
export const siteHome = {
  title: "彦骁的笔记",
  description: "记录我正在做的事情，以及做这些事情时产生的思考。",
  // Optional public note/journal route to pin as the homepage feature.
  featuredHref: undefined as string | undefined,
  selectionLimit: 4,
  projects: [
    {
      name: "yanxiao.me",
      tools: "React · Vite · OSS",
      story: "长文用 Markdown，随手拍的照片直接从网页发布。两条发布路径，最后出现在同一个首页。",
      slug: "a-year-inside-my-site",
    },
    {
      name: "站内 AI 助手",
      tools: "文章问答 · 流式输出",
      story: "读到不明白的段落，可以留在文章里提问。开发时花了不少心思决定它应该读到哪些内容，以及什么时候该承认没有答案。",
      slug: "ai-assistant-does-not-need-to-know-everything",
    },
    {
      name: "英语听读练习",
      tools: "6 Minute English · AI 批改",
      story: "围绕同一段材料做听读、问答和简答练习。想弄清楚自己到底读懂了多少，就合上原文，用自己的话再讲一遍。",
      slug: "how-ai-helps-me-study",
    },
    {
      name: "Just Write",
      tools: "英语随笔 · 草稿保存",
      story: "先用英文写下一件小事，再看逐步返回的修改建议。这个小编辑器也让我重新考虑，离开页面时该怎样保护还没写完的句子。",
      slug: "what-i-check-after-ai-codes",
    },
    {
      name: "行情研究",
      tools: "ClickHouse · TCN",
      story: "用分钟数据重建模型当时能看到的行情，比较不同时间段的预测与结果。实验还在继续。",
      slug: "direction-is-only-one-number",
    },
    {
      name: "交易复盘",
      tools: "行情快照 · 成交对账",
      story: "把信号、委托和成交放回同一条时间线上。复盘时先看当时有哪些信息，再看后面的走势。",
      slug: "direction-is-only-one-number",
    },
  ],
  now: {
    date: "2026-12-20",
    topics: [
      { title: "让 AI 读懂旧工程", description: "最近在给编程助手整理项目说明。先让它找到依赖版本的出处，读一条已有的调用链，再试着改代码。我想看看哪些约定值得写进文档，哪些交给测试来检查更省心。" },
      { title: "从预测涨跌到验证策略", description: "用过去五年的比特币分钟数据做实验。现在最想弄清楚的是，换一段行情、计入手续费和滑点以后，模型筛出来的机会还剩多少。" },
      { title: "用英语说眼前的事", description: "逛商场时，先试着用英语说出自己在做什么。哪句话卡住了，就记下来，看看还能怎么说。过几天换个场景再试一次。" },
    ],
  },
};
