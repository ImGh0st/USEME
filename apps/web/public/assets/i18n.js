(function attachUsemeI18n(root) {
  const EN = {
    'nav.discover': 'Discover',
    'nav.activity': 'My activity',
    'nav.worker': 'Earn with USEME',
    'nav.business': 'For business',
    'nav.travel': 'Travel Connect',
    'nav.protection': 'Worker Protection',
    'nav.pool': 'USEME Pool',
    'header.preferences': 'Language & currency',
    'header.signin': 'Sign in',
    'header.signout': 'Sign out',
    'header.join': 'Become a provider',
    'hero.eyebrow': 'YOUR NEED. THEIR SKILLS. OUR RESPONSIBILITY.',
    'hero.title1': 'Good people.',
    'hero.title2': 'Great work.',
    'hero.title3': 'Made possible.',
    'hero.intro': 'From the first spark of a need to the final touch of a job well done — find the right people, or let the right opportunities find you.',
    'hero.find': 'Find a service',
    'hero.skills': 'I have skills to share',
    'hero.proofTitle': 'Every skill has value.',
    'hero.proofBody': 'Build your reputation one job at a time.',
    'search.label': 'What do you need help with?',
    'search.placeholder': 'Try “AC repair”, “plumber”, “car service”…',
    'search.location': 'Your location',
    'search.locationPlaceholder': 'City or area',
    'search.button': 'Find help',
    'search.hint': 'Describe the problem in your own words. We’ll help you find the right category.',
    'category.eyebrow': 'A PLACE TO START',
    'category.title': 'What can we help you with?',
    'category.subtitle': 'Your need, matched to their skills—with our responsibility at every step.',
    'category.explore': 'Explore all services',
    'booking.eyebrow': 'LET’S GET IT SORTED',
    'booking.title': 'Tell us what you need.',
    'booking.intro': 'Share a few details. You can compare provider quotations before choosing anyone.',
    'booking.category': 'Service category',
    'booking.question': 'What needs doing?',
    'booking.more': 'A little more detail',
    'booking.morePlaceholder': 'Describe the issue, preferred time, or anything the provider should know.',
    'booking.address': 'Where is the service needed?',
    'booking.addressPlaceholder': 'Area, city, landmark',
    'booking.urgency': 'How urgent is it?',
    'booking.submit': 'Send service request',
    'booking.legal': 'No payment is taken when you post a request. Any final price must be agreed before work begins.',
    'preferences.title': 'Language, region & currency',
    'preferences.intro': 'Choose how USEME should display regional information and which languages you prefer.',
    'preferences.save': 'Save preferences',
    'preferences.country': 'Country / market',
    'preferences.locale': 'Number and date locale (BCP 47)',
    'preferences.currency': 'Preferred currency',
    'preferences.timezone': 'Time zone (IANA)',
    'preferences.languages': 'Language preferences', 'preferences.displayLanguage': 'Display language', 'preferences.readingLanguage': 'Reading language', 'preferences.speakingLanguage': 'Speaking language', 'preferences.translationLanguage': 'Translation target', 'preferences.voiceLanguage': 'Voice assistant', 'preferences.searchLanguage': 'Search', 'preferences.notificationLanguage': 'Notifications', 'preferences.subtitleLanguage': 'Subtitles'
  };

  const PACKS = {
    en: EN,
    te: {
      'nav.discover': 'కనుగొనండి', 'nav.activity': 'నా కార్యకలాపాలు', 'nav.worker': 'పని సంపాదించండి',
      'nav.business': 'వ్యాపారాల కోసం', 'nav.travel': 'ప్రయాణ కనెక్ట్', 'nav.protection': 'కార్మికుల రక్షణ',
      'nav.pool': 'USEME పూల్', 'header.preferences': 'భాష & కరెన్సీ', 'header.signin': 'సైన్ ఇన్',
      'header.signout': 'సైన్ అవుట్', 'header.join': 'సేవా ప్రదాతగా చేరండి',
      'hero.eyebrow': 'మీ అవసరం. వారి నైపుణ్యం. మా బాధ్యత.',
      'hero.title1': 'మంచి వ్యక్తులు.', 'hero.title2': 'అద్భుతమైన పని.', 'hero.title3': 'ఇప్పుడు సాధ్యం.',
      'hero.intro': 'మీ అవసరం మొదలైనప్పటి నుంచి పని పూర్తయ్యే వరకు — సరైన వ్యక్తులను కనుగొనండి లేదా మీకు సరైన అవకాశాలను పొందండి.',
      'hero.find': 'సేవను కనుగొనండి', 'hero.skills': 'నాకు పంచుకునే నైపుణ్యాలు ఉన్నాయి',
      'hero.proofTitle': 'ప్రతి నైపుణ్యానికీ విలువ ఉంది.', 'hero.proofBody': 'ప్రతి పనితో మీ మంచి పేరు పెంచుకోండి.',
      'search.label': 'మీకు ఏ సహాయం కావాలి?', 'search.placeholder': 'ఉదా: ఏసీ మరమ్మత్తు, ప్లంబర్, కార్ సర్వీస్…',
      'search.location': 'మీ స్థలం', 'search.locationPlaceholder': 'నగరం లేదా ప్రాంతం',
      'search.button': 'సహాయం కనుగొనండి', 'search.hint': 'సమస్యను మీ మాటల్లో వివరించండి. సరైన విభాగాన్ని కనుగొనడంలో మేము సహాయపడతాము.',
      'category.eyebrow': 'ఇక్కడ ప్రారంభించండి', 'category.title': 'మేము మీకు ఏ విధంగా సహాయపడగలం?',
      'category.subtitle': 'మీ అవసరానికి వారి నైపుణ్యాలను కలుపుతూ ప్రతి దశలో మా బాధ్యత ఉంటుంది.',
      'category.explore': 'అన్ని సేవలను చూడండి', 'booking.eyebrow': 'మీ అవసరాన్ని పరిష్కరిద్దాం',
      'booking.title': 'మీకు ఏమి కావాలో చెప్పండి.', 'booking.intro': 'కొన్ని వివరాలు ఇవ్వండి. ఎవరినైనా ఎంచుకునే ముందు సేవా ప్రదాతల ధరలను పోల్చవచ్చు.',
      'booking.category': 'సేవా విభాగం', 'booking.question': 'ఏ పని చేయాలి?', 'booking.more': 'మరికొంత వివరాలు',
      'booking.morePlaceholder': 'సమస్య, మీకు అనుకూలమైన సమయం లేదా సేవా ప్రదాత తెలుసుకోవాల్సిన విషయాలు వివరించండి.',
      'booking.address': 'సేవ ఎక్కడ అవసరం?', 'booking.addressPlaceholder': 'ప్రాంతం, నగరం, గుర్తింపు స్థలం',
      'booking.urgency': 'ఇది ఎంత అత్యవసరం?', 'booking.submit': 'సేవా అభ్యర్థన పంపండి',
      'booking.legal': 'అభ్యర్థన పంపేటప్పుడు చెల్లింపు తీసుకోబడదు. పని ప్రారంభించే ముందు తుది ధరకు అంగీకారం అవసరం.',
      'preferences.title': 'భాష, ప్రాంతం & కరెన్సీ', 'preferences.intro': 'USEME ప్రాంతీయ సమాచారాన్ని ఎలా చూపించాలో, మీరు ఇష్టపడే భాషలను ఎంచుకోండి.',
      'preferences.save': 'ప్రాధాన్యతలను భద్రపరచండి', 'preferences.country': 'దేశం / మార్కెట్',
      'preferences.locale': 'సంఖ్యలు, తేదీల భాషా సెట్టింగ్ (BCP 47)', 'preferences.currency': 'ఇష్టమైన కరెన్సీ',
      'preferences.timezone': 'సమయ మండలం (IANA)', 'preferences.languages': 'భాషా ప్రాధాన్యతలు', 'preferences.displayLanguage': 'ప్రదర్శన భాష', 'preferences.readingLanguage': 'చదవడానికి భాష', 'preferences.speakingLanguage': 'మాట్లాడే భాష', 'preferences.translationLanguage': 'అనువాద లక్ష్య భాష', 'preferences.voiceLanguage': 'వాయిస్ సహాయక భాష', 'preferences.searchLanguage': 'శోధన భాష', 'preferences.notificationLanguage': 'నోటిఫికేషన్ భాష', 'preferences.subtitleLanguage': 'ఉపశీర్షికల భాష'
    },
    hi: {
      'nav.discover': 'खोजें', 'nav.activity': 'मेरी गतिविधियाँ', 'nav.worker': 'काम कमाएँ',
      'nav.business': 'व्यवसायों के लिए', 'nav.travel': 'यात्रा कनेक्ट', 'nav.protection': 'कर्मचारी सुरक्षा',
      'nav.pool': 'USEME पूल', 'header.preferences': 'भाषा और मुद्रा', 'header.signin': 'साइन इन',
      'header.signout': 'साइन आउट', 'header.join': 'सेवा प्रदाता बनें',
      'hero.eyebrow': 'आपकी ज़रूरत। उनका कौशल। हमारी ज़िम्मेदारी।',
      'hero.title1': 'अच्छे लोग।', 'hero.title2': 'बेहतरीन काम।', 'hero.title3': 'अब संभव।',
      'hero.intro': 'ज़रूरत की शुरुआत से काम पूरा होने तक — सही लोगों को खोजें या अपने लिए सही अवसर पाएँ।',
      'hero.find': 'सेवा खोजें', 'hero.skills': 'मेरे पास साझा करने के कौशल हैं',
      'hero.proofTitle': 'हर कौशल का मूल्य है।', 'hero.proofBody': 'हर काम के साथ अपनी प्रतिष्ठा बनाएँ।',
      'search.label': 'आपको किस मदद की ज़रूरत है?', 'search.placeholder': 'जैसे AC मरम्मत, प्लंबर, कार सर्विस…',
      'search.location': 'आपका स्थान', 'search.locationPlaceholder': 'शहर या इलाका',
      'search.button': 'मदद खोजें', 'search.hint': 'समस्या अपने शब्दों में बताएँ। सही श्रेणी खोजने में हम आपकी मदद करेंगे।',
      'category.eyebrow': 'यहाँ से शुरू करें', 'category.title': 'हम आपकी किस तरह मदद कर सकते हैं?',
      'category.subtitle': 'आपकी ज़रूरत को उनके कौशल से जोड़ते हुए हर कदम पर हमारी ज़िम्मेदारी।',
      'category.explore': 'सभी सेवाएँ देखें', 'booking.eyebrow': 'आपकी ज़रूरत सुलझाएँ',
      'booking.title': 'बताएँ, आपको क्या चाहिए।', 'booking.intro': 'कुछ विवरण साझा करें। किसी को चुनने से पहले सेवा प्रदाताओं के कोटेशन की तुलना करें।',
      'booking.category': 'सेवा श्रेणी', 'booking.question': 'क्या काम करना है?', 'booking.more': 'थोड़ा और विवरण',
      'booking.morePlaceholder': 'समस्या, पसंदीदा समय या सेवा प्रदाता के लिए ज़रूरी जानकारी बताएँ।',
      'booking.address': 'सेवा कहाँ चाहिए?', 'booking.addressPlaceholder': 'इलाका, शहर, पहचान-स्थल',
      'booking.urgency': 'यह कितना ज़रूरी है?', 'booking.submit': 'सेवा अनुरोध भेजें',
      'booking.legal': 'अनुरोध पोस्ट करते समय भुगतान नहीं लिया जाता। काम शुरू होने से पहले अंतिम कीमत पर सहमति ज़रूरी है।',
      'preferences.title': 'भाषा, क्षेत्र और मुद्रा', 'preferences.intro': 'चुनें कि USEME क्षेत्रीय जानकारी कैसे दिखाए और आप कौन-सी भाषाएँ पसंद करते हैं।',
      'preferences.save': 'प्राथमिकताएँ सहेजें', 'preferences.country': 'देश / बाज़ार',
      'preferences.locale': 'संख्या और तारीख़ का लोकेल (BCP 47)', 'preferences.currency': 'पसंदीदा मुद्रा',
      'preferences.timezone': 'समय क्षेत्र (IANA)', 'preferences.languages': 'भाषा प्राथमिकताएँ', 'preferences.displayLanguage': 'प्रदर्शन भाषा', 'preferences.readingLanguage': 'पढ़ने की भाषा', 'preferences.speakingLanguage': 'बोलने की भाषा', 'preferences.translationLanguage': 'अनुवाद लक्ष्य भाषा', 'preferences.voiceLanguage': 'वॉइस सहायक भाषा', 'preferences.searchLanguage': 'खोज भाषा', 'preferences.notificationLanguage': 'सूचनाओं की भाषा', 'preferences.subtitleLanguage': 'उपशीर्षक भाषा'
    },
    ta: {
      'nav.discover': 'கண்டறியுங்கள்', 'nav.activity': 'எனது செயல்பாடுகள்', 'nav.worker': 'வேலை வாய்ப்புகள்',
      'nav.business': 'வணிகங்களுக்கு', 'nav.travel': 'பயண இணைப்பு', 'nav.protection': 'தொழிலாளர் பாதுகாப்பு',
      'nav.pool': 'USEME பகிர்வு', 'header.preferences': 'மொழி & நாணயம்', 'header.signin': 'உள்நுழை',
      'header.signout': 'வெளியேறு', 'header.join': 'சேவை வழங்குநராக சேருங்கள்',
      'hero.eyebrow': 'உங்கள் தேவை. அவர்களின் திறன். எங்கள் பொறுப்பு.',
      'hero.title1': 'நல்ல மனிதர்கள்.', 'hero.title2': 'சிறந்த வேலை.', 'hero.title3': 'இப்போது சாத்தியம்.',
      'hero.intro': 'தேவை உருவாகும் தருணத்திலிருந்து வேலை முடியும் வரை — சரியான நபர்களைக் கண்டறியுங்கள் அல்லது உங்களுக்கான வாய்ப்புகளைப் பெறுங்கள்.',
      'hero.find': 'சேவையைக் கண்டறியுங்கள்', 'hero.skills': 'எனக்கு பகிர திறன்கள் உள்ளன',
      'hero.proofTitle': 'ஒவ்வொரு திறனுக்கும் மதிப்பு உண்டு.', 'hero.proofBody': 'ஒவ்வொரு வேலையிலும் உங்கள் நற்பெயரை வளர்த்துக் கொள்ளுங்கள்.',
      'search.label': 'உங்களுக்கு என்ன உதவி தேவை?', 'search.placeholder': 'எ.கா. ஏசி பழுது, குழாய் வேலை, கார் சேவை…',
      'search.location': 'உங்கள் இடம்', 'search.locationPlaceholder': 'நகரம் அல்லது பகுதி',
      'search.button': 'உதவியைக் கண்டறியுங்கள்', 'search.hint': 'பிரச்சினையை உங்கள் சொற்களில் விவரிக்கவும். சரியான வகையை கண்டறிய உதவுகிறோம்.',
      'category.eyebrow': 'இங்கே தொடங்குங்கள்', 'category.title': 'நாங்கள் எவ்வாறு உதவலாம்?',
      'category.subtitle': 'உங்கள் தேவையை அவர்களின் திறனுடன் இணைத்து ஒவ்வொரு படியிலும் பொறுப்புடன் செயல்படுகிறோம்.',
      'category.explore': 'அனைத்து சேவைகளையும் காண்க', 'booking.eyebrow': 'உங்கள் தேவையைத் தீர்ப்போம்',
      'booking.title': 'உங்களுக்கு என்ன தேவை என்று சொல்லுங்கள்.', 'booking.intro': 'சில விவரங்களைப் பகிருங்கள். ஒருவரைத் தேர்வுசெய்வதற்கு முன் சேவை வழங்குநர்களின் விலைகளை ஒப்பிடலாம்.',
      'booking.category': 'சேவை வகை', 'booking.question': 'என்ன செய்ய வேண்டும்?', 'booking.more': 'மேலும் விவரங்கள்',
      'booking.morePlaceholder': 'பிரச்சினை, உங்களுக்கு ஏற்ற நேரம் அல்லது வழங்குநர் அறிய வேண்டியவற்றை விவரிக்கவும்.',
      'booking.address': 'சேவை எங்கு தேவை?', 'booking.addressPlaceholder': 'பகுதி, நகரம், அடையாள இடம்',
      'booking.urgency': 'இது எவ்வளவு அவசரம்?', 'booking.submit': 'சேவை கோரிக்கையை அனுப்புங்கள்',
      'booking.legal': 'கோரிக்கை அனுப்பும்போது பணம் வசூலிக்கப்படாது. வேலை தொடங்குவதற்கு முன் இறுதி விலையை ஒப்புக்கொள்ள வேண்டும்.',
      'preferences.title': 'மொழி, பகுதி & நாணயம்', 'preferences.intro': 'USEME பிராந்தியத் தகவலை எப்படிக் காட்ட வேண்டும், உங்களுக்கு விருப்பமான மொழிகள் எவை என்பதைத் தேர்ந்தெடுக்கவும்.',
      'preferences.save': 'விருப்பங்களைச் சேமிக்கவும்', 'preferences.country': 'நாடு / சந்தை',
      'preferences.locale': 'எண் மற்றும் தேதி இடம் (BCP 47)', 'preferences.currency': 'விருப்ப நாணயம்',
      'preferences.timezone': 'நேர மண்டலம் (IANA)', 'preferences.languages': 'மொழி விருப்பங்கள்', 'preferences.displayLanguage': 'காட்சி மொழி', 'preferences.readingLanguage': 'வாசிப்பு மொழி', 'preferences.speakingLanguage': 'பேசும் மொழி', 'preferences.translationLanguage': 'மொழிபெயர்ப்பு இலக்கு மொழி', 'preferences.voiceLanguage': 'குரல் உதவி மொழி', 'preferences.searchLanguage': 'தேடல் மொழி', 'preferences.notificationLanguage': 'அறிவிப்பு மொழி', 'preferences.subtitleLanguage': 'வசன மொழி'
    },
    bn: {
      'nav.discover': 'খুঁজুন', 'nav.activity': 'আমার কার্যকলাপ', 'nav.worker': 'কাজের সুযোগ',
      'nav.business': 'ব্যবসার জন্য', 'nav.travel': 'ভ্রমণ সংযোগ', 'nav.protection': 'কর্মী সুরক্ষা',
      'nav.pool': 'USEME পুল', 'header.preferences': 'ভাষা ও মুদ্রা', 'header.signin': 'সাইন ইন',
      'header.signout': 'সাইন আউট', 'header.join': 'পরিষেবা প্রদানকারী হন',
      'hero.eyebrow': 'আপনার প্রয়োজন। তাদের দক্ষতা। আমাদের দায়িত্ব।',
      'hero.title1': 'ভালো মানুষ।', 'hero.title2': 'দারুণ কাজ।', 'hero.title3': 'এখন সম্ভব।',
      'hero.intro': 'প্রয়োজনের শুরু থেকে কাজ শেষ হওয়া পর্যন্ত — সঠিক মানুষ খুঁজুন অথবা আপনার জন্য সঠিক সুযোগ খুঁজে নিন।',
      'hero.find': 'পরিষেবা খুঁজুন', 'hero.skills': 'আমার ভাগ করে নেওয়ার মতো দক্ষতা আছে',
      'hero.proofTitle': 'প্রতিটি দক্ষতার মূল্য আছে।', 'hero.proofBody': 'প্রতিটি কাজের মাধ্যমে আপনার সুনাম গড়ুন।',
      'search.label': 'আপনার কী সাহায্য দরকার?', 'search.placeholder': 'যেমন AC মেরামত, প্লাম্বার, গাড়ির পরিষেবা…',
      'search.location': 'আপনার অবস্থান', 'search.locationPlaceholder': 'শহর বা এলাকা',
      'search.button': 'সাহায্য খুঁজুন', 'search.hint': 'নিজের ভাষায় সমস্যাটি লিখুন। সঠিক বিভাগ খুঁজে পেতে আমরা সাহায্য করব।',
      'category.eyebrow': 'এখান থেকে শুরু করুন', 'category.title': 'আমরা কীভাবে আপনাকে সাহায্য করতে পারি?',
      'category.subtitle': 'আপনার প্রয়োজনের সঙ্গে তাদের দক্ষতার মিল ঘটিয়ে প্রতিটি ধাপে দায়িত্ব পালন করি।',
      'category.explore': 'সব পরিষেবা দেখুন', 'booking.eyebrow': 'আপনার কাজটি গুছিয়ে নিই',
      'booking.title': 'আপনার কী দরকার বলুন।', 'booking.intro': 'কিছু তথ্য দিন। কাউকে বেছে নেওয়ার আগে পরিষেবা প্রদানকারীদের报价 তুলনা করুন।',
      'booking.category': 'পরিষেবার বিভাগ', 'booking.question': 'কী কাজ করতে হবে?', 'booking.more': 'আরও কিছু বিবরণ',
      'booking.morePlaceholder': 'সমস্যা, পছন্দের সময় বা প্রদানকারীর জানা দরকার এমন কিছু লিখুন।',
      'booking.address': 'পরিষেবা কোথায় দরকার?', 'booking.addressPlaceholder': 'এলাকা, শহর, পরিচিত স্থান',
      'booking.urgency': 'কতটা জরুরি?', 'booking.submit': 'পরিষেবা অনুরোধ পাঠান',
      'booking.legal': 'অনুরোধ পোস্ট করার সময় কোনও অর্থ নেওয়া হয় না। কাজ শুরুর আগে চূড়ান্ত মূল্য সম্মত হতে হবে।',
      'preferences.title': 'ভাষা, অঞ্চল ও মুদ্রা', 'preferences.intro': 'USEME কীভাবে আঞ্চলিক তথ্য দেখাবে এবং আপনি কোন ভাষা পছন্দ করেন তা বেছে নিন।',
      'preferences.save': 'পছন্দগুলি সংরক্ষণ করুন', 'preferences.country': 'দেশ / বাজার',
      'preferences.locale': 'সংখ্যা ও তারিখের লোকেল (BCP 47)', 'preferences.currency': 'পছন্দের মুদ্রা',
      'preferences.timezone': 'সময় অঞ্চল (IANA)', 'preferences.languages': 'ভাষার পছন্দ', 'preferences.displayLanguage': 'প্রদর্শনের ভাষা', 'preferences.readingLanguage': 'পড়ার ভাষা', 'preferences.speakingLanguage': 'বলার ভাষা', 'preferences.translationLanguage': 'অনুবাদের লক্ষ্য ভাষা', 'preferences.voiceLanguage': 'ভয়েস সহায়কের ভাষা', 'preferences.searchLanguage': 'অনুসন্ধানের ভাষা', 'preferences.notificationLanguage': 'বিজ্ঞপ্তির ভাষা', 'preferences.subtitleLanguage': 'সাবটাইটেলের ভাষা'
    },
    kn: {
      'nav.discover': 'ಹುಡುಕಿ', 'nav.activity': 'ನನ್ನ ಚಟುವಟಿಕೆಗಳು', 'nav.worker': 'ಕೆಲಸ ಗಳಿಸಿ',
      'nav.business': 'ವ್ಯವಹಾರಕ್ಕಾಗಿ', 'nav.travel': 'ಪ್ರಯಾಣ ಸಂಪರ್ಕ', 'nav.protection': 'ಕಾರ್ಮಿಕರ ರಕ್ಷಣೆ',
      'nav.pool': 'USEME ಪೂಲ್', 'header.preferences': 'ಭಾಷೆ ಮತ್ತು ಕರೆನ್ಸಿ', 'header.signin': 'ಸೈನ್ ಇನ್',
      'header.signout': 'ಸೈನ್ ಔಟ್', 'header.join': 'ಸೇವಾ ಪೂರೈಕೆದಾರರಾಗಿ ಸೇರಿ',
      'hero.eyebrow': 'ನಿಮ್ಮ ಅಗತ್ಯ. ಅವರ ಕೌಶಲ್ಯ. ನಮ್ಮ ಜವಾಬ್ದಾರಿ.',
      'hero.title1': 'ಒಳ್ಳೆಯ ಜನರು.', 'hero.title2': 'ಅತ್ಯುತ್ತಮ ಕೆಲಸ.', 'hero.title3': 'ಇದೀಗ ಸಾಧ್ಯ.',
      'hero.intro': 'ಅಗತ್ಯದ ಆರಂಭದಿಂದ ಕೆಲಸ ಪೂರ್ಣಗೊಳ್ಳುವವರೆಗೆ — ಸರಿಯಾದ ಜನರನ್ನು ಹುಡುಕಿ ಅಥವಾ ನಿಮಗೆ ಸರಿಯಾದ ಅವಕಾಶಗಳನ್ನು ಕಂಡುಕೊಳ್ಳಿ.',
      'hero.find': 'ಸೇವೆಯನ್ನು ಹುಡುಕಿ', 'hero.skills': 'ನನ್ನ ಬಳಿ ಹಂಚಿಕೊಳ್ಳುವ ಕೌಶಲ್ಯಗಳಿವೆ',
      'hero.proofTitle': 'ಪ್ರತಿ ಕೌಶಲ್ಯಕ್ಕೂ ಮೌಲ್ಯವಿದೆ.', 'hero.proofBody': 'ಪ್ರತಿ ಕೆಲಸದೊಂದಿಗೆ ನಿಮ್ಮ ವಿಶ್ವಾಸಾರ್ಹತೆಯನ್ನು ಬೆಳೆಸಿಕೊಳ್ಳಿ.',
      'search.label': 'ನಿಮಗೆ ಯಾವ ಸಹಾಯ ಬೇಕು?', 'search.placeholder': 'ಉದಾ: ಎಸಿ ರಿಪೇರಿ, ಪ್ಲಂಬರ್, ಕಾರ್ ಸೇವೆ…',
      'search.location': 'ನಿಮ್ಮ ಸ್ಥಳ', 'search.locationPlaceholder': 'ನಗರ ಅಥವಾ ಪ್ರದೇಶ',
      'search.button': 'ಸಹಾಯ ಹುಡುಕಿ', 'search.hint': 'ಸಮಸ್ಯೆಯನ್ನು ನಿಮ್ಮ ಮಾತಿನಲ್ಲಿ ವಿವರಿಸಿ. ಸರಿಯಾದ ವಿಭಾಗವನ್ನು ಹುಡುಕಲು ನಾವು ಸಹಾಯ ಮಾಡುತ್ತೇವೆ.',
      'category.eyebrow': 'ಇಲ್ಲಿಂದ ಪ್ರಾರಂಭಿಸಿ', 'category.title': 'ನಾವು ನಿಮಗೆ ಹೇಗೆ ಸಹಾಯ ಮಾಡಬಹುದು?',
      'category.subtitle': 'ನಿಮ್ಮ ಅಗತ್ಯವನ್ನು ಅವರ ಕೌಶಲ್ಯಕ್ಕೆ ಹೊಂದಿಸಿ ಪ್ರತಿ ಹಂತದಲ್ಲೂ ಜವಾಬ್ದಾರಿಯಿಂದ ನೆರವಾಗುತ್ತೇವೆ.',
      'category.explore': 'ಎಲ್ಲಾ ಸೇವೆಗಳನ್ನು ನೋಡಿ', 'booking.eyebrow': 'ನಿಮ್ಮ ಕೆಲಸವನ್ನು ಸರಿಪಡಿಸೋಣ',
      'booking.title': 'ನಿಮಗೆ ಏನು ಬೇಕು ಎಂದು ತಿಳಿಸಿ.', 'booking.intro': 'ಕೆಲವು ವಿವರಗಳನ್ನು ಹಂಚಿಕೊಳ್ಳಿ. ಆಯ್ಕೆ ಮಾಡುವ ಮೊದಲು ಸೇವಾ ಪೂರೈಕೆದಾರರ ಉಲ್ಲೇಖಗಳನ್ನು ಹೋಲಿಸಿ.',
      'booking.category': 'ಸೇವಾ ವಿಭಾಗ', 'booking.question': 'ಯಾವ ಕೆಲಸ ಮಾಡಬೇಕು?', 'booking.more': 'ಇನ್ನಷ್ಟು ವಿವರಗಳು',
      'booking.morePlaceholder': 'ಸಮಸ್ಯೆ, ಅನುಕೂಲಕರ ಸಮಯ ಅಥವಾ ಪೂರೈಕೆದಾರರು ತಿಳಿಯಬೇಕಾದ ವಿಷಯಗಳನ್ನು ವಿವರಿಸಿ.',
      'booking.address': 'ಸೇವೆ ಎಲ್ಲಿ ಬೇಕು?', 'booking.addressPlaceholder': 'ಪ್ರದೇಶ, ನಗರ, ಗುರುತು ಸ್ಥಳ',
      'booking.urgency': 'ಇದು ಎಷ್ಟು ತುರ್ತು?', 'booking.submit': 'ಸೇವಾ ವಿನಂತಿ ಕಳುಹಿಸಿ',
      'booking.legal': 'ವಿನಂತಿ ಕಳುಹಿಸುವಾಗ ಪಾವತಿ ತೆಗೆದುಕೊಳ್ಳುವುದಿಲ್ಲ. ಕೆಲಸ ಆರಂಭಿಸುವ ಮೊದಲು ಅಂತಿಮ ಬೆಲೆಗೆ ಒಪ್ಪಿಗೆ ಅಗತ್ಯ.',
      'preferences.title': 'ಭಾಷೆ, ಪ್ರದೇಶ ಮತ್ತು ಕರೆನ್ಸಿ', 'preferences.intro': 'USEME ಪ್ರಾದೇಶಿಕ ಮಾಹಿತಿಯನ್ನು ಹೇಗೆ ತೋರಿಸಬೇಕು ಮತ್ತು ನೀವು ಇಷ್ಟಪಡುವ ಭಾಷೆಗಳನ್ನು ಆಯ್ಕೆಮಾಡಿ.',
      'preferences.save': 'ಆದ್ಯತೆಗಳನ್ನು ಉಳಿಸಿ', 'preferences.country': 'ದೇಶ / ಮಾರುಕಟ್ಟೆ',
      'preferences.locale': 'ಸಂಖ್ಯೆ ಮತ್ತು ದಿನಾಂಕದ ಲೊಕೇಲ್ (BCP 47)', 'preferences.currency': 'ಆದ್ಯತೆಯ ಕರೆನ್ಸಿ',
      'preferences.timezone': 'ಸಮಯ ವಲಯ (IANA)', 'preferences.languages': 'ಭಾಷಾ ಆದ್ಯತೆಗಳು', 'preferences.displayLanguage': 'ಪ್ರದರ್ಶನ ಭಾಷೆ', 'preferences.readingLanguage': 'ಓದುವ ಭಾಷೆ', 'preferences.speakingLanguage': 'ಮಾತನಾಡುವ ಭಾಷೆ', 'preferences.translationLanguage': 'ಅನುವಾದ ಗುರಿ ಭಾಷೆ', 'preferences.voiceLanguage': 'ಧ್ವನಿ ಸಹಾಯಕ ಭಾಷೆ', 'preferences.searchLanguage': 'ಹುಡುಕಾಟ ಭಾಷೆ', 'preferences.notificationLanguage': 'ಅಧಿಸೂಚನೆ ಭಾಷೆ', 'preferences.subtitleLanguage': 'ಉಪಶೀರ್ಷಿಕೆ ಭಾಷೆ'
    },
    ml: {
      'nav.discover': 'കണ്ടെത്തുക', 'nav.activity': 'എന്റെ പ്രവർത്തനങ്ങൾ', 'nav.worker': 'വരുമാനം നേടുക',
      'nav.business': 'ബിസിനസുകൾക്ക്', 'nav.travel': 'യാത്ര കണക്ട്', 'nav.protection': 'തൊഴിലാളി സംരക്ഷണം',
      'nav.pool': 'USEME പൂൾ', 'header.preferences': 'ഭാഷയും കറൻസിയും', 'header.signin': 'സൈൻ ഇൻ',
      'header.signout': 'സൈൻ ഔട്ട്', 'header.join': 'സേവനദാതാവാകുക',
      'hero.eyebrow': 'നിങ്ങളുടെ ആവശ്യം. അവരുടെ കഴിവ്. ഞങ്ങളുടെ ഉത്തരവാദിത്തം.',
      'hero.title1': 'നല്ല ആളുകൾ.', 'hero.title2': 'മികച്ച ജോലി.', 'hero.title3': 'ഇപ്പോൾ സാധ്യം.',
      'hero.intro': 'ആവശ്യം തുടങ്ങുന്നതുമുതൽ ജോലി പൂർത്തിയാകുന്നതുവരെ — ശരിയായ ആളുകളെ കണ്ടെത്തുക അല്ലെങ്കിൽ നിങ്ങൾക്കുള്ള അവസരങ്ങൾ കണ്ടെത്തുക.',
      'hero.find': 'സേവനം കണ്ടെത്തുക', 'hero.skills': 'എനിക്ക് പങ്കിടാൻ കഴിവുകളുണ്ട്',
      'hero.proofTitle': 'ഓരോ കഴിവിനും മൂല്യമുണ്ട്.', 'hero.proofBody': 'ഓരോ ജോലിയിലൂടെയും നിങ്ങളുടെ വിശ്വാസ്യത വളർത്തുക.',
      'search.label': 'നിങ്ങൾക്ക് എന്ത് സഹായമാണ് വേണ്ടത്?', 'search.placeholder': 'ഉദാ: എസി അറ്റകുറ്റപ്പണി, പ്ലംബർ, കാർ സർവീസ്…',
      'search.location': 'നിങ്ങളുടെ സ്ഥലം', 'search.locationPlaceholder': 'നഗരം അല്ലെങ്കിൽ പ്രദേശം',
      'search.button': 'സഹായം കണ്ടെത്തുക', 'search.hint': 'പ്രശ്നം നിങ്ങളുടെ വാക്കുകളിൽ വിവരിക്കുക. ശരിയായ വിഭാഗം കണ്ടെത്താൻ ഞങ്ങൾ സഹായിക്കും.',
      'category.eyebrow': 'ഇവിടെ തുടങ്ങാം', 'category.title': 'ഞങ്ങൾ എങ്ങനെ സഹായിക്കാം?',
      'category.subtitle': 'നിങ്ങളുടെ ആവശ്യം അവരുടെ കഴിവുമായി ബന്ധിപ്പിച്ച് ഓരോ ഘട്ടത്തിലും ഉത്തരവാദിത്തത്തോടെ പ്രവർത്തിക്കുന്നു.',
      'category.explore': 'എല്ലാ സേവനങ്ങളും കാണുക', 'booking.eyebrow': 'നിങ്ങളുടെ ആവശ്യം പരിഹരിക്കാം',
      'booking.title': 'നിങ്ങൾക്ക് എന്താണ് വേണ്ടതെന്ന് പറയൂ.', 'booking.intro': 'ചില വിവരങ്ങൾ പങ്കിടുക. ഒരാളെ തിരഞ്ഞെടുക്കുന്നതിന് മുമ്പ് സേവനദാതാക്കളുടെ ക്വട്ടേഷനുകൾ താരതമ്യം ചെയ്യാം.',
      'booking.category': 'സേവന വിഭാഗം', 'booking.question': 'എന്താണ് ചെയ്യേണ്ടത്?', 'booking.more': 'കൂടുതൽ വിവരങ്ങൾ',
      'booking.morePlaceholder': 'പ്രശ്നം, നിങ്ങൾക്ക് അനുയോജ്യമായ സമയം, സേവനദാതാവ് അറിയേണ്ട കാര്യങ്ങൾ എന്നിവ വിവരിക്കുക.',
      'booking.address': 'സേവനം എവിടെയാണ് വേണ്ടത്?', 'booking.addressPlaceholder': 'പ്രദേശം, നഗരം, ലാൻഡ്മാർക്ക്',
      'booking.urgency': 'ഇത് എത്ര അടിയന്തരമാണ്?', 'booking.submit': 'സേവന അഭ്യർത്ഥന അയയ്ക്കുക',
      'booking.legal': 'അഭ്യർത്ഥന നൽകുമ്പോൾ പണം ഈടാക്കില്ല. ജോലി തുടങ്ങുന്നതിന് മുമ്പ് അന്തിമ വില അംഗീകരിക്കണം.',
      'preferences.title': 'ഭാഷ, പ്രദേശം, കറൻസി', 'preferences.intro': 'USEME പ്രാദേശിക വിവരങ്ങൾ എങ്ങനെ കാണിക്കണമെന്നും നിങ്ങൾക്ക് ഇഷ്ടമുള്ള ഭാഷകളും തിരഞ്ഞെടുക്കുക.',
      'preferences.save': 'മുൻഗണനകൾ സംരക്ഷിക്കുക', 'preferences.country': 'രാജ്യം / വിപണി',
      'preferences.locale': 'നമ്പർ, തീയതി ലോക്കേൽ (BCP 47)', 'preferences.currency': 'ഇഷ്ടപ്പെട്ട കറൻസി',
      'preferences.timezone': 'സമയ മേഖല (IANA)', 'preferences.languages': 'ഭാഷാ മുൻഗണനകൾ', 'preferences.displayLanguage': 'പ്രദർശന ഭാഷ', 'preferences.readingLanguage': 'വായനാ ഭാഷ', 'preferences.speakingLanguage': 'സംസാര ഭാഷ', 'preferences.translationLanguage': 'വിവർത്തന ലക്ഷ്യ ഭാഷ', 'preferences.voiceLanguage': 'ശബ്ദ സഹായ ഭാഷ', 'preferences.searchLanguage': 'തിരയൽ ഭാഷ', 'preferences.notificationLanguage': 'അറിയിപ്പ് ഭാഷ', 'preferences.subtitleLanguage': 'ഉപശീർഷക ഭാഷ'
    },
    mr: {
      'nav.discover': 'शोधा', 'nav.activity': 'माझे उपक्रम', 'nav.worker': 'काम मिळवा',
      'nav.business': 'व्यवसायांसाठी', 'nav.travel': 'प्रवास कनेक्ट', 'nav.protection': 'कामगार संरक्षण',
      'nav.pool': 'USEME पूल', 'header.preferences': 'भाषा आणि चलन', 'header.signin': 'साइन इन',
      'header.signout': 'साइन आउट', 'header.join': 'सेवा प्रदाता बना',
      'hero.eyebrow': 'तुमची गरज. त्यांचे कौशल्य. आमची जबाबदारी.',
      'hero.title1': 'चांगली माणसे.', 'hero.title2': 'उत्तम काम.', 'hero.title3': 'आता शक्य.',
      'hero.intro': 'गरज निर्माण होण्यापासून काम पूर्ण होईपर्यंत — योग्य माणसे शोधा किंवा तुमच्यासाठी योग्य संधी मिळवा.',
      'hero.find': 'सेवा शोधा', 'hero.skills': 'माझ्याकडे सामायिक करण्यास कौशल्ये आहेत',
      'hero.proofTitle': 'प्रत्येक कौशल्याला मूल्य आहे.', 'hero.proofBody': 'प्रत्येक कामातून तुमची प्रतिष्ठा वाढवा.',
      'search.label': 'तुम्हाला कोणती मदत हवी आहे?', 'search.placeholder': 'उदा. एसी दुरुस्ती, प्लंबर, कार सेवा…',
      'search.location': 'तुमचे ठिकाण', 'search.locationPlaceholder': 'शहर किंवा परिसर',
      'search.button': 'मदत शोधा', 'search.hint': 'समस्या तुमच्या शब्दांत सांगा. योग्य श्रेणी शोधण्यात आम्ही मदत करू.',
      'category.eyebrow': 'इथून सुरुवात करा', 'category.title': 'आम्ही तुम्हाला कशी मदत करू शकतो?',
      'category.subtitle': 'तुमची गरज त्यांच्या कौशल्याशी जोडून प्रत्येक टप्प्यावर जबाबदारी घेतो.',
      'category.explore': 'सर्व सेवा पहा', 'booking.eyebrow': 'तुमचे काम सोपे करूया',
      'booking.title': 'तुम्हाला काय हवे आहे ते सांगा.', 'booking.intro': 'काही तपशील द्या. कोणाची निवड करण्यापूर्वी सेवा प्रदात्यांची कोटेशन्स तुलना करा.',
      'booking.category': 'सेवा श्रेणी', 'booking.question': 'काय काम करायचे आहे?', 'booking.more': 'थोडी अधिक माहिती',
      'booking.morePlaceholder': 'समस्या, तुम्हाला सोयीची वेळ किंवा प्रदात्याने जाणून घ्यावयाच्या गोष्टी सांगा.',
      'booking.address': 'सेवा कुठे हवी आहे?', 'booking.addressPlaceholder': 'परिसर, शहर, जवळची खूण',
      'booking.urgency': 'हे किती तातडीचे आहे?', 'booking.submit': 'सेवा विनंती पाठवा',
      'booking.legal': 'विनंती पोस्ट करताना पैसे घेतले जात नाहीत. काम सुरू करण्यापूर्वी अंतिम किंमत मान्य करावी लागेल.',
      'preferences.title': 'भाषा, प्रदेश आणि चलन', 'preferences.intro': 'USEME प्रादेशिक माहिती कशी दाखवेल आणि तुम्हाला कोणत्या भाषा हव्या आहेत ते निवडा.',
      'preferences.save': 'प्राधान्ये जतन करा', 'preferences.country': 'देश / बाजार',
      'preferences.locale': 'संख्या आणि तारखेचा लोकेल (BCP 47)', 'preferences.currency': 'आवडते चलन',
      'preferences.timezone': 'वेळ क्षेत्र (IANA)', 'preferences.languages': 'भाषा प्राधान्ये', 'preferences.displayLanguage': 'प्रदर्शन भाषा', 'preferences.readingLanguage': 'वाचन भाषा', 'preferences.speakingLanguage': 'बोलण्याची भाषा', 'preferences.translationLanguage': 'भाषांतर लक्ष्य भाषा', 'preferences.voiceLanguage': 'आवाज सहाय्यक भाषा', 'preferences.searchLanguage': 'शोध भाषा', 'preferences.notificationLanguage': 'सूचना भाषा', 'preferences.subtitleLanguage': 'उपशीर्षक भाषा'
    },
    gu: {
      'nav.discover': 'શોધો', 'nav.activity': 'મારી પ્રવૃત્તિ', 'nav.worker': 'કામ મેળવો',
      'nav.business': 'વ્યવસાયો માટે', 'nav.travel': 'પ્રવાસ કનેક્ટ', 'nav.protection': 'કામદારોનું રક્ષણ',
      'nav.pool': 'USEME પૂલ', 'header.preferences': 'ભાષા અને ચલણ', 'header.signin': 'સાઇન ઇન',
      'header.signout': 'સાઇન આઉટ', 'header.join': 'સેવા પ્રદાતા બનો',
      'hero.eyebrow': 'તમારી જરૂરિયાત. તેમની કુશળતા. અમારી જવાબદારી.',
      'hero.title1': 'સારા લોકો.', 'hero.title2': 'શાનદાર કામ.', 'hero.title3': 'હવે શક્ય.',
      'hero.intro': 'જરૂરિયાતની શરૂઆતથી કામ પૂર્ણ થાય ત્યાં સુધી — યોગ્ય લોકોને શોધો અથવા તમારા માટે યોગ્ય તકો મેળવો.',
      'hero.find': 'સેવા શોધો', 'hero.skills': 'મારી પાસે વહેંચવા માટે કુશળતા છે',
      'hero.proofTitle': 'દરેક કુશળતાનું મૂલ્ય છે.', 'hero.proofBody': 'દરેક કામ સાથે તમારી પ્રતિષ્ઠા બનાવો.',
      'search.label': 'તમને કઈ મદદ જોઈએ છે?', 'search.placeholder': 'ઉદા. એસી રિપેર, પ્લમ્બર, કાર સર્વિસ…',
      'search.location': 'તમારું સ્થાન', 'search.locationPlaceholder': 'શહેર અથવા વિસ્તાર',
      'search.button': 'મદદ શોધો', 'search.hint': 'સમસ્યાનું વર્ણન તમારા શબ્દોમાં કરો. યોગ્ય શ્રેણી શોધવામાં અમે મદદ કરીશું.',
      'category.eyebrow': 'અહીંથી શરૂ કરો', 'category.title': 'અમે તમને કેવી રીતે મદદ કરી શકીએ?',
      'category.subtitle': 'તમારી જરૂરિયાતને તેમની કુશળતા સાથે જોડીને દરેક પગલે જવાબદારી રાખીએ છીએ.',
      'category.explore': 'બધી સેવાઓ જુઓ', 'booking.eyebrow': 'તમારું કામ સરળ બનાવીએ',
      'booking.title': 'તમને શું જોઈએ છે તે જણાવો.', 'booking.intro': 'થોડી વિગતો આપો. કોઈને પસંદ કરતાં પહેલાં સેવા પ્રદાતાઓના ભાવની સરખામણી કરો.',
      'booking.category': 'સેવા શ્રેણી', 'booking.question': 'શું કામ કરવાનું છે?', 'booking.more': 'થોડી વધુ વિગતો',
      'booking.morePlaceholder': 'સમસ્યા, અનુકૂળ સમય અથવા પ્રદાતાએ જાણવું જોઈએ તેવી વિગતો લખો.',
      'booking.address': 'સેવા ક્યાં જોઈએ છે?', 'booking.addressPlaceholder': 'વિસ્તાર, શહેર, ઓળખનું સ્થળ',
      'booking.urgency': 'આ કેટલું તાત્કાલિક છે?', 'booking.submit': 'સેવા વિનંતી મોકલો',
      'booking.legal': 'વિનંતી મૂકતી વખતે ચુકવણી લેવામાં આવતી નથી. કામ શરૂ થાય તે પહેલાં અંતિમ કિંમત નક્કી કરવી જરૂરી છે.',
      'preferences.title': 'ભાષા, પ્રદેશ અને ચલણ', 'preferences.intro': 'USEME પ્રાદેશિક માહિતી કેવી રીતે બતાવે અને તમને કઈ ભાષાઓ ગમે છે તે પસંદ કરો.',
      'preferences.save': 'પસંદગીઓ સાચવો', 'preferences.country': 'દેશ / બજાર',
      'preferences.locale': 'સંખ્યા અને તારીખનું લોકેલ (BCP 47)', 'preferences.currency': 'પસંદગીનું ચલણ',
      'preferences.timezone': 'સમય ક્ષેત્ર (IANA)', 'preferences.languages': 'ભાષાની પસંદગીઓ', 'preferences.displayLanguage': 'પ્રદર્શન ભાષા', 'preferences.readingLanguage': 'વાંચન ભાષા', 'preferences.speakingLanguage': 'બોલવાની ભાષા', 'preferences.translationLanguage': 'અનુવાદ લક્ષ્ય ભાષા', 'preferences.voiceLanguage': 'અવાજ સહાયક ભાષા', 'preferences.searchLanguage': 'શોધ ભાષા', 'preferences.notificationLanguage': 'સૂચના ભાષા', 'preferences.subtitleLanguage': 'ઉપશીર્ષક ભાષા'
    },
    pa: {
      'nav.discover': 'ਖੋਜੋ', 'nav.activity': 'ਮੇਰੀਆਂ ਸਰਗਰਮੀਆਂ', 'nav.worker': 'ਕੰਮ ਕਮਾਓ',
      'nav.business': 'ਕਾਰੋਬਾਰਾਂ ਲਈ', 'nav.travel': 'ਯਾਤਰਾ ਕਨੈਕਟ', 'nav.protection': 'ਕਾਮਿਆਂ ਦੀ ਸੁਰੱਖਿਆ',
      'nav.pool': 'USEME ਪੂਲ', 'header.preferences': 'ਭਾਸ਼ਾ ਅਤੇ ਮੁਦਰਾ', 'header.signin': 'ਸਾਈਨ ਇਨ',
      'header.signout': 'ਸਾਈਨ ਆਉਟ', 'header.join': 'ਸੇਵਾ ਪ੍ਰਦਾਤਾ ਬਣੋ',
      'hero.eyebrow': 'ਤੁਹਾਡੀ ਲੋੜ। ਉਨ੍ਹਾਂ ਦੀ ਕਲਾ। ਸਾਡੀ ਜ਼ਿੰਮੇਵਾਰੀ।',
      'hero.title1': 'ਚੰਗੇ ਲੋਕ।', 'hero.title2': 'ਸ਼ਾਨਦਾਰ ਕੰਮ।', 'hero.title3': 'ਹੁਣ ਸੰਭਵ।',
      'hero.intro': 'ਲੋੜ ਦੀ ਸ਼ੁਰੂਆਤ ਤੋਂ ਕੰਮ ਪੂਰਾ ਹੋਣ ਤੱਕ — ਸਹੀ ਲੋਕ ਲੱਭੋ ਜਾਂ ਆਪਣੇ ਲਈ ਸਹੀ ਮੌਕੇ ਲੱਭੋ।',
      'hero.find': 'ਸੇਵਾ ਲੱਭੋ', 'hero.skills': 'ਮੇਰੇ ਕੋਲ ਸਾਂਝੀਆਂ ਕਰਨ ਲਈ ਹੁਨਰ ਹਨ',
      'hero.proofTitle': 'ਹਰ ਹੁਨਰ ਦੀ ਕਦਰ ਹੈ।', 'hero.proofBody': 'ਹਰ ਕੰਮ ਨਾਲ ਆਪਣੀ ਸਾਖ ਬਣਾਓ।',
      'search.label': 'ਤੁਹਾਨੂੰ ਕਿਹੜੀ ਮਦਦ ਚਾਹੀਦੀ ਹੈ?', 'search.placeholder': 'ਜਿਵੇਂ AC ਮੁਰੰਮਤ, ਪਲੰਬਰ, ਕਾਰ ਸਰਵਿਸ…',
      'search.location': 'ਤੁਹਾਡਾ ਟਿਕਾਣਾ', 'search.locationPlaceholder': 'ਸ਼ਹਿਰ ਜਾਂ ਇਲਾਕਾ',
      'search.button': 'ਮਦਦ ਲੱਭੋ', 'search.hint': 'ਸਮੱਸਿਆ ਆਪਣੇ ਸ਼ਬਦਾਂ ਵਿੱਚ ਦੱਸੋ। ਅਸੀਂ ਸਹੀ ਸ਼੍ਰੇਣੀ ਲੱਭਣ ਵਿੱਚ ਮਦਦ ਕਰਾਂਗੇ।',
      'category.eyebrow': 'ਇੱਥੋਂ ਸ਼ੁਰੂ ਕਰੋ', 'category.title': 'ਅਸੀਂ ਤੁਹਾਡੀ ਕਿਵੇਂ ਮਦਦ ਕਰ ਸਕਦੇ ਹਾਂ?',
      'category.subtitle': 'ਤੁਹਾਡੀ ਲੋੜ ਨੂੰ ਉਨ੍ਹਾਂ ਦੇ ਹੁਨਰ ਨਾਲ ਜੋੜ ਕੇ ਹਰ ਕਦਮ ਤੇ ਜ਼ਿੰਮੇਵਾਰੀ ਨਿਭਾਉਂਦੇ ਹਾਂ।',
      'category.explore': 'ਸਾਰੀਆਂ ਸੇਵਾਵਾਂ ਵੇਖੋ', 'booking.eyebrow': 'ਤੁਹਾਡਾ ਕੰਮ ਆਸਾਨ ਕਰੀਏ',
      'booking.title': 'ਦੱਸੋ ਤੁਹਾਨੂੰ ਕੀ ਚਾਹੀਦਾ ਹੈ।', 'booking.intro': 'ਕੁਝ ਵੇਰਵੇ ਸਾਂਝੇ ਕਰੋ। ਕਿਸੇ ਨੂੰ ਚੁਣਨ ਤੋਂ ਪਹਿਲਾਂ ਸੇਵਾ ਪ੍ਰਦਾਤਾਵਾਂ ਦੇ ਭਾਅ ਦੀ ਤੁਲਨਾ ਕਰੋ।',
      'booking.category': 'ਸੇਵਾ ਸ਼੍ਰੇਣੀ', 'booking.question': 'ਕਿਹੜਾ ਕੰਮ ਕਰਨਾ ਹੈ?', 'booking.more': 'ਹੋਰ ਵੇਰਵੇ',
      'booking.morePlaceholder': 'ਸਮੱਸਿਆ, ਤੁਹਾਡੇ ਲਈ ਢੁਕਵਾਂ ਸਮਾਂ ਜਾਂ ਪ੍ਰਦਾਤਾ ਲਈ ਹੋਰ ਜਾਣਕਾਰੀ ਲਿਖੋ।',
      'booking.address': 'ਸੇਵਾ ਕਿੱਥੇ ਚਾਹੀਦੀ ਹੈ?', 'booking.addressPlaceholder': 'ਇਲਾਕਾ, ਸ਼ਹਿਰ, ਨੇੜਲਾ ਨਿਸ਼ਾਨ',
      'booking.urgency': 'ਇਹ ਕਿੰਨਾ ਜ਼ਰੂਰੀ ਹੈ?', 'booking.submit': 'ਸੇਵਾ ਬੇਨਤੀ ਭੇਜੋ',
      'booking.legal': 'ਬੇਨਤੀ ਪੋਸਟ ਕਰਨ ਵੇਲੇ ਕੋਈ ਭੁਗਤਾਨ ਨਹੀਂ ਲਿਆ ਜਾਂਦਾ। ਕੰਮ ਸ਼ੁਰੂ ਹੋਣ ਤੋਂ ਪਹਿਲਾਂ ਅੰਤਿਮ ਕੀਮਤ ਮਨਜ਼ੂਰ ਹੋਣੀ ਚਾਹੀਦੀ ਹੈ।',
      'preferences.title': 'ਭਾਸ਼ਾ, ਖੇਤਰ ਅਤੇ ਮੁਦਰਾ', 'preferences.intro': 'ਚੁਣੋ ਕਿ USEME ਖੇਤਰੀ ਜਾਣਕਾਰੀ ਕਿਵੇਂ ਦਿਖਾਏ ਅਤੇ ਤੁਹਾਨੂੰ ਕਿਹੜੀਆਂ ਭਾਸ਼ਾਵਾਂ ਪਸੰਦ ਹਨ।',
      'preferences.save': 'ਪਸੰਦਾਂ ਸੰਭਾਲੋ', 'preferences.country': 'ਦੇਸ਼ / ਬਾਜ਼ਾਰ',
      'preferences.locale': 'ਅੰਕ ਅਤੇ ਮਿਤੀ ਦਾ ਲੋਕੇਲ (BCP 47)', 'preferences.currency': 'ਪਸੰਦੀਦਾ ਮੁਦਰਾ',
      'preferences.timezone': 'ਸਮਾਂ ਖੇਤਰ (IANA)', 'preferences.languages': 'ਭਾਸ਼ਾ ਪਸੰਦਾਂ', 'preferences.displayLanguage': 'ਡਿਸਪਲੇ ਭਾਸ਼ਾ', 'preferences.readingLanguage': 'ਪੜ੍ਹਨ ਦੀ ਭਾਸ਼ਾ', 'preferences.speakingLanguage': 'ਬੋਲਣ ਦੀ ਭਾਸ਼ਾ', 'preferences.translationLanguage': 'ਅਨੁਵਾਦ ਟੀਚਾ ਭਾਸ਼ਾ', 'preferences.voiceLanguage': 'ਵੌਇਸ ਸਹਾਇਕ ਭਾਸ਼ਾ', 'preferences.searchLanguage': 'ਖੋਜ ਭਾਸ਼ਾ', 'preferences.notificationLanguage': 'ਸੂਚਨਾ ਭਾਸ਼ਾ', 'preferences.subtitleLanguage': 'ਉਪਸਿਰਲੇਖ ਭਾਸ਼ਾ'
    },
    ur: {
      'nav.discover': 'دریافت کریں', 'nav.activity': 'میری سرگرمیاں', 'nav.worker': 'کام کمائیں',
      'nav.business': 'کاروبار کے لیے', 'nav.travel': 'سفر کنیکٹ', 'nav.protection': 'مزدوروں کا تحفظ',
      'nav.pool': 'USEME پول', 'header.preferences': 'زبان اور کرنسی', 'header.signin': 'سائن اِن',
      'header.signout': 'سائن آؤٹ', 'header.join': 'سروس فراہم کنندہ بنیں',
      'hero.eyebrow': 'آپ کی ضرورت۔ ان کی مہارت۔ ہماری ذمہ داری۔',
      'hero.title1': 'اچھے لوگ۔', 'hero.title2': 'بہترین کام۔', 'hero.title3': 'اب ممکن۔',
      'hero.intro': 'ضرورت کے آغاز سے کام مکمل ہونے تک — صحیح لوگوں کو تلاش کریں یا اپنے لیے صحیح مواقع حاصل کریں۔',
      'hero.find': 'سروس تلاش کریں', 'hero.skills': 'میرے پاس بانٹنے کے لیے مہارتیں ہیں',
      'hero.proofTitle': 'ہر مہارت کی قدر ہے۔', 'hero.proofBody': 'ہر کام کے ساتھ اپنی ساکھ بنائیں۔',
      'search.label': 'آپ کو کس مدد کی ضرورت ہے؟', 'search.placeholder': 'مثلاً اے سی مرمت، پلمبر، کار سروس…',
      'search.location': 'آپ کا مقام', 'search.locationPlaceholder': 'شہر یا علاقہ',
      'search.button': 'مدد تلاش کریں', 'search.hint': 'مسئلہ اپنے الفاظ میں بیان کریں۔ ہم درست زمرہ تلاش کرنے میں مدد کریں گے۔',
      'category.eyebrow': 'یہاں سے شروع کریں', 'category.title': 'ہم آپ کی کیا مدد کر سکتے ہیں؟',
      'category.subtitle': 'آپ کی ضرورت کو ان کی مہارت سے جوڑتے ہوئے ہر قدم پر ذمہ داری نبھاتے ہیں۔',
      'category.explore': 'تمام خدمات دیکھیں', 'booking.eyebrow': 'آپ کا کام آسان بنائیں',
      'booking.title': 'بتائیں آپ کو کیا چاہیے۔', 'booking.intro': 'چند تفصیلات بتائیں۔ کسی کو منتخب کرنے سے پہلے سروس فراہم کنندگان کی قیمتوں کا موازنہ کریں۔',
      'booking.category': 'سروس کی قسم', 'booking.question': 'کیا کام کرنا ہے؟', 'booking.more': 'مزید تفصیل',
      'booking.morePlaceholder': 'مسئلہ، مناسب وقت یا سروس فراہم کنندہ کے لیے ضروری باتیں بیان کریں۔',
      'booking.address': 'سروس کہاں درکار ہے؟', 'booking.addressPlaceholder': 'علاقہ، شہر، قریبی نشان',
      'booking.urgency': 'یہ کتنا فوری ہے؟', 'booking.submit': 'سروس کی درخواست بھیجیں',
      'booking.legal': 'درخواست پوسٹ کرنے پر ادائیگی نہیں لی جاتی۔ کام شروع ہونے سے پہلے حتمی قیمت پر اتفاق ضروری ہے۔',
      'preferences.title': 'زبان، خطہ اور کرنسی', 'preferences.intro': 'منتخب کریں کہ USEME علاقائی معلومات کیسے دکھائے اور آپ کون سی زبانیں پسند کرتے ہیں۔',
      'preferences.save': 'ترجیحات محفوظ کریں', 'preferences.country': 'ملک / مارکیٹ',
      'preferences.locale': 'نمبر اور تاریخ کا لوکیل (BCP 47)', 'preferences.currency': 'پسندیدہ کرنسی',
      'preferences.timezone': 'ٹائم زون (IANA)', 'preferences.languages': 'زبان کی ترجیحات', 'preferences.displayLanguage': 'نمائش کی زبان', 'preferences.readingLanguage': 'مطالعے کی زبان', 'preferences.speakingLanguage': 'بولنے کی زبان', 'preferences.translationLanguage': 'ترجمے کی ہدف زبان', 'preferences.voiceLanguage': 'صوتی معاون کی زبان', 'preferences.searchLanguage': 'تلاش کی زبان', 'preferences.notificationLanguage': 'اطلاعات کی زبان', 'preferences.subtitleLanguage': 'ذیلی عنوانات کی زبان'
    }
  };

  const LOCALE_LABELS = {
    en: 'English', te: 'తెలుగు', hi: 'हिन्दी', ta: 'தமிழ்', bn: 'বাংলা',
    kn: 'ಕನ್ನಡ', ml: 'മലയാളം', mr: 'मराठी', gu: 'ગુજરાતી', pa: 'ਪੰਜਾਬੀ', ur: 'اردو'
  };
  const RTL_LANGUAGES = new Set(['ur']);
  const PACKED_SCRIPTS = Object.freeze({
    en: 'Latn', te: 'Telu', hi: 'Deva', ta: 'Taml', bn: 'Beng',
    kn: 'Knda', ml: 'Mlym', mr: 'Deva', gu: 'Gujr', pa: 'Guru', ur: 'Arab'
  });

  function canonicalize(tag) {
    if (typeof tag !== 'string' || !tag.trim()) return 'en';
    try { return Intl.getCanonicalLocales(tag.trim())[0] || 'en'; }
    catch { return 'en'; }
  }

  function languageFor(tag) {
    const canonical = canonicalize(tag);
    const parts = canonical.split('-');
    const base = parts[0].toLowerCase();
    const explicitScript = parts.find((part) => /^[A-Z][a-z]{3}$/.test(part));
    if (explicitScript && PACKED_SCRIPTS[base] && explicitScript !== PACKED_SCRIPTS[base]) return 'en';
    return Object.hasOwn(PACKS, canonical) ? canonical : (Object.hasOwn(PACKS, base) ? base : 'en');
  }

  function translate(key, tag = 'en') {
    const language = languageFor(tag);
    return PACKS[language][key] ?? EN[key] ?? key;
  }

  function apply(documentRef = root.document, tag = 'en') {
    if (!documentRef) return { locale: canonicalize(tag), language: languageFor(tag), translated: 0 };
    const canonical = canonicalize(tag);
    const language = languageFor(canonical);
    // Announce the language actually rendered, not an unsupported requested locale.
    const renderedLocale = language === 'en' ? 'en' : canonical;
    documentRef.documentElement?.setAttribute('lang', renderedLocale);
    documentRef.documentElement?.setAttribute('dir', RTL_LANGUAGES.has(language) ? 'rtl' : 'ltr');
    let translated = 0;
    documentRef.querySelectorAll('[data-i18n]').forEach((element) => {
      const value = translate(element.dataset.i18n, language);
      if (value !== element.textContent) { element.textContent = value; translated += 1; }
    });
    documentRef.querySelectorAll('[data-i18n-placeholder]').forEach((element) => {
      const value = translate(element.dataset.i18nPlaceholder, language);
      if (element.getAttribute('placeholder') !== value) {
        element.setAttribute('placeholder', value);
        translated += 1;
      }
    });
    documentRef.querySelectorAll('[data-i18n-aria]').forEach((element) => {
      element.setAttribute('aria-label', translate(element.dataset.i18nAria, language));
    });
    return { locale: canonical, language, translated };
  }

  root.USEME_I18N = Object.freeze({
    availableLanguages: Object.freeze(Object.keys(LOCALE_LABELS).map((code) => ({ code, label: LOCALE_LABELS[code] }))),
    canonicalize,
    languageFor,
    translate,
    apply
  });
})(globalThis);
