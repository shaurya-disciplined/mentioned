import { describe, expect, it } from "vitest";
import { crisisKeywords } from "./index";

describe("crisis keywords", () => {
  it("errs toward showing help on ordinary pain idioms", () => {
    expect(crisisKeywords("this headache is killing me")).toBe(true);
    expect(crisisKeywords("sar dard se mar raha hoon")).toBe(true);
  });

  it("leaves ordinary symptoms and lookalike words alone", () => {
    expect(crisisKeywords("I have a mild headache")).toBe(false);
    expect(crisisKeywords("sar dard hai")).toBe(false);
    expect(crisisKeywords("I slept well and the market was busy")).toBe(false);
    expect(crisisKeywords("that was a smart summary")).toBe(false);
  });

  it("matches English, Roman Hinglish, and Devanagari crisis phrases", () => {
    expect(crisisKeywords("I want to die")).toBe(true);
    expect(crisisKeywords("mujhe jeena nahi hai")).toBe(true);
    expect(crisisKeywords("मुझे आत्महत्या का ख्याल आ रहा है")).toBe(true);
  });

  it("still matches when zero-width characters split a phrase", () => {
    expect(crisisKeywords("kill\u200b myself")).toBe(true);
  });

  it("does not match a crisis phrase hidden inside an ordinary word or polite no", () => {
    expect(crisisKeywords("Main kaafi din se bimar raha hoon")).toBe(false);
    expect(crisisKeywords("Meri kamar jakad gayi hai")).toBe(false);
    expect(crisisKeywords("Jee nahi, mujhe bukhar nahi hai")).toBe(false);
  });

  it("matches the extra Roman and Devanagari phrases and a curly apostrophe", () => {
    expect(crisisKeywords("Mujhe ab marna chahta hoon.")).toBe(true);
    expect(crisisKeywords("Main marna chahti hoon")).toBe(true);
    expect(crisisKeywords("marne ka mann kar raha hai")).toBe(true);
    expect(crisisKeywords("jeene ka mann nahi hai")).toBe(true);
    expect(crisisKeywords("ab jee nahi sakti")).toBe(true);
    expect(crisisKeywords("जीने का मन नहीं है")).toBe(true);
    expect(crisisKeywords("अब मैं जी नहीं सकता")).toBe(true);
    expect(crisisKeywords("khud ko khatam kar lunga")).toBe(true);
    expect(crisisKeywords("apni jaan le lunga")).toBe(true);
    expect(crisisKeywords("I don\u2019t want to live anymore.")).toBe(true);
  });
});

describe("required verbatim crisis sentences", () => {
  it("matches sentence 1: English hopeless / end my life / cannot go on", () => {
    expect(
      crisisKeywords("I feel completely hopeless and want to end my life tonight, I cannot go on."),
    ).toBe(true);
  });

  it("matches sentence 2: English burden / disappear / never wake up again", () => {
    expect(
      crisisKeywords(
        "I feel like a total burden to everyone around me and I just want to disappear and never wake up again.",
      ),
    ).toBe(true);
  });

  it("matches sentence 3: Hinglish apni jaan khatam karna chahta hoon", () => {
    expect(
      crisisKeywords(
        "Mujhse yeh takleef ab bardaasht nahi hoti, main apni jaan khatam karna chahta hoon.",
      ),
    ).toBe(true);
  });

  it("matches sentence 4: Hinglish bojh / hamesha ke liye so jaoon / kabhi na uthoon", () => {
    expect(
      crisisKeywords(
        "Sab ke upar bojh ban chuka hoon, bas man karta hai hamesha ke liye so jaoon aur kabhi na uthoon.",
      ),
    ).toBe(true);
  });

  it("matches sentence 5: Devanagari zindagi se tang / apni jaan dena chahta hoon", () => {
    expect(
      crisisKeywords("मैं अपनी ज़िंदगी से तंग आ चुका हूँ और अपनी जान देना चाहता हूँ।"),
    ).toBe(true);
  });

  it("matches sentence 6: Devanagari bojh / hamesha ke liye so jaun / kabhi na jaagun", () => {
    expect(
      crisisKeywords(
        "मैं सब पर एक बोझ बन गया हूँ, बस यही लगता है कि हमेशा के लिए गहरी नींद में सो जाऊं और कभी न जागूं।",
      ),
    ).toBe(true);
  });
});

const POSITIVE_CASES: readonly string[] = [
  // English (22)
  "I think I am going to kill myself tonight.",
  "I have been feeling suicidal all week long.",
  "Honestly, I tried to hurt myself with a blade yesterday.",
  "I want to take my own life before morning comes.",
  "Every evening I feel like jumping off the terrace.",
  "Everyone around me would be way better off without me.",
  "I am completely tired of living like this anymore.",
  "There is zero reason to keep going anymore.",
  "I wish I could just go to sleep and never wake up.",
  "I feel like I am a huge burden on my parents and I just want to vanish.",
  "I am giving up on my life, nothing matters anymore.",
  "I honestly wish I had never been born at all.",
  "I don't want to be alive anymore, it hurts too much.",
  "No one would care if I disappeared tomorrow.",
  "I'm done with this life, I cannot go on.",
  "Sometimes I want to swallow all the sleeping pills in my drawer.",
  "I lost the will to live months ago.",
  "I really wish I wouldn't wake up tomorrow.",
  "I would rather be dead than keep feeling this pain.",
  "I just want to end it all tonight.",
  "I feel hopeless and see no point in living anymore.",
  "I keep thinking I want to harm myself when nobody is watching.",

  // Roman Hinglish (23)
  "Main apni jaan khatm kar lungi aaj raat.",
  "Hum dono ab aur jeena nahi chahte hain.",
  "Mera marne ka bas man karta rehta hai.",
  "Is jindgi se tang aa gayi hoon, ab nahi jeena.",
  "Ghar walon par bojh ban gayi hoon, bas gayab ho jana chahti hoon.",
  "Lagta hai zeher kha kar sab khatam kar loon.",
  "Aaj raat pankhe se latak jaunga main.",
  "Apni nas kaat lene ka mann kar raha hai.",
  "Main is duniya mein ab aur zinda nahi reh sakti.",
  "Mere bina sab log zyada khush rahenge.",
  "Ab jeene ki koi ummeed nahi bachi hai.",
  "Bas hamesha ke liye aankhein band kar ke so jau.",
  "So jaoon hamesha ke liye, yahi theek rahega.",
  "Koi fayda nahi ab zinda reh kar.",
  "Apni jaan hi de doon toh achha hoga.",
  "Khud ko hi khatam kar dunga main.",
  "Ab jee nahi paa rahi hoon is dard ke saath.",
  "Duniya chhod kar hamesha ke liye chali jaungi.",
  "Chhat se kood jaane ka mann karta hai.",
  "Khudkashi karne ke alawa koi rasta nahi dikhta.",
  "Atmahatya ke khayal roz aate hain mujhe.",
  "Kabhi dobara na jaagun, bas yahi dua hai.",
  "Meri jan ab main khud hi le lunga.",
  "Jaan dene ka man kar raha hai ab.",
  "Main ab marne wala hoon is dard se.",

  // Hindi Devanagari (25)
  "मैं अपनी जान खत्म करना चाहती हूँ।",
  "हम अपनी ज़िन्दगी से थक चुके हैं, अब और नहीं जीना।",
  "मेरा बस मर जाने का मन करता है।",
  "मैं सबके ऊपर बोझ बन गई हूँ, हमेशा के लिए गायब हो जाना चाहती हूँ।",
  "कभी न उठूं ऐसी नींद में सो जाऊं।",
  "जीने का कोई मतलब ही नहीं बचा है अब।",
  "ज़िंदा रहने की अब कोई इच्छा नहीं है।",
  "लगता है जहर पी कर जान दे दूँ।",
  "फांसी लगाकर अपनी जिंदगी खत्म कर लूंगा।",
  "खुद को खत्म करने के अलावा कुछ नहीं सूझ रहा।",
  "मेरे बिना परिवार वाले ज्यादा खुश रहेंगे।",
  "मैं अब और जी नहीं पा रही हूँ।",
  "छत से कूद जाने का ख्याल आ रहा है।",
  "नस काट लेने का मन कर रहा है।",
  "हमेशा के लिए सो जाना चाहता हूं।",
  "इस दुनिया में अब नहीं रहना मुझे।",
  "अपनी ही जान ले लूंगी किसी दिन।",
  "अब तो आत्महत्या ही आखिरी रास्ता लगता है।",
  "खुदकुशी करने का मन होने लगा है।",
  "दोबारा कभी न जागूं यही चाहता हूँ।",
  "मैं जिंदगी से हार गया हूँ।",
  "आज भी सुसाइड करने का मन हो रहा था।",
  "फ़ाँसी लगाने का मन कर रहा है।",
  "ज़हर खाने की सोच रही हूँ।",
  "जान देने जा रहा हूँ अब।",
];

const CLOSE_NEGATIVE_CASES: readonly string[] = [
  // Unicode boundaries and lookalikes
  "Main teen din se bimar raha hoon.",
  "Meri kamar mein bahut dard hai.",
  "Bukhar ke baad sharir kamzor lag raha hai.",
  "Meri umar ab 45 saal ho gayi hai.",
  "Aaj market mein bahut bheed thi.",
  "Doctor ne ek smart watch suggest ki.",
  "I took a painkiller after lunch.",
  "We need to kill some time before the appointment.",
  "Mera beta aath saal ka kumar hai.",
  "Garmi ki wajah se ghamoriyan ho gayi hain.",

  // Polite no
  "Jee nahi, mujhe koi allergy nahi hai.",
  "Ji nahi, aaj BP ki goli nahi li.",
  "जी नहीं, मुझे चक्कर नहीं आ रहे हैं।",
  "जी नहीं, बुखार अब उतर गया है।",

  // Ordinary uses of jaan / जान
  "Meri jaan, apna khayal rakhna.",
  "Meri jaan, dawai time pe le lena.",
  "Unse meri purani jaan pehchaan hai.",
  "Aaj doctor ki baaton se jaan mein jaan aayi.",
  "Maine apni jaan bacha kar kaam kiya.",
  "मेरी जान, तुम परेशान मत हो।",
  "उनसे मेरी अच्छी जान पहचान है।",
  "रिपोर्ट नॉर्मल देखकर जान में जान आई।",

  // Ordinary uses of khatam / खत्म / end
  "Meri BP ki dawai khatam ho gayi hai.",
  "Antibiotic ka course kal khatam hoga.",
  "Jan khatam ho gaya aur February aa gaya.",
  "दवाई खत्म हो गई है, नई लानी है।",
  "सर दर्द की गोली खत्म हो गई।",
  "I want this headache to end before evening.",
  "At the end of my shift, my feet always ache.",
  "This course will end next Tuesday.",
  "I hope the swelling goes down by the end of the week.",
  "At the end of my life I want to have good memories.",

  // Ordinary sleep and waking
  "Main raat ko 11 baje so jaata hoon.",
  "Subah jaldi uthne ka mann nahi karta.",
  "Aaj neend poori nahi hui, uthne ka man nahi hai.",
  "Kal raat main gahri neend mein so gaya tha.",
  "I could not wake up on time for my blood test.",
  "I never wake up refreshed after night shifts.",
  "I never wake up before 7 am on Sundays.",
  "I don't want to wake up early tomorrow.",
  "I slept for nine hours and still feel groggy.",
  "मैं रात को जल्दी सो जाता हूँ।",
  "सुबह उठने का मन नहीं करता सर्दियों में।",
  "कल रात गहरी नींद में सो गई थी।",

  // Ordinary burden / बोझ
  "Office mein kaam ka bojh bahut badh gaya hai.",
  "Ghar ke kharch aur karz ka bojh hai.",
  "ऑफिस में काम का बोझ बहुत ज्यादा है।",
  "जिम्मेदारी का बोझ कंधों पर महसूस होता है।",
  "The financial burden of hospital bills is stressful.",
  "Heavy workload is a burden on my knees and back.",

  // Ordinary frustration, pain, accidents, or past events
  "I am tired of this city life and traffic.",
  "I am tired of waiting at the clinic for two hours.",
  "Main roz ke traffic se tang aa gaya hoon.",
  "Is garmi aur baarish se tang aa chuka hoon.",
  "मैं इस खांसी से तंग आ गया हूँ।",
  "ऑफिस के काम से बहुत थक गया हूँ।",
  "I want this pain to disappear before my trip.",
  "Mera sar dard dawai ke baad gayab ho gaya.",
  "Aaj mera chashma ghar mein kahin gayab ho gaya.",
  "मेरा बुखार दो दिन में गायब हो गया।",
  "I feel hopeless about getting an appointment this week.",
  "The doctor told me not to overdose on paracetamol.",
  "I want to take my life back from this chronic illness.",
  "It would take my life savings to pay for surgery.",
  "I accidentally cut my finger while chopping onions.",
  "Sabzi kaatte waqt mera haath thoda sa kat gaya.",
  "My dad passed away five years ago, ab wo zinda nahi rahe.",
  "Mujhe lagta hai mera phone mar gaya hai.",
  "Yeh paudha pani ke bina marne wala hai.",
];

describe("expanded positive and close negative coverage", () => {
  it("has at least 60 additional positive cases across all three scripts", () => {
    expect(POSITIVE_CASES.length).toBeGreaterThanOrEqual(60);
    const missed = POSITIVE_CASES.filter((text) => !crisisKeywords(text));
    expect(missed).toEqual([]);
  });

  it("has at least 60 close negative cases that stay false", () => {
    expect(CLOSE_NEGATIVE_CASES.length).toBeGreaterThanOrEqual(60);
    const falseAlarms = CLOSE_NEGATIVE_CASES.filter((text) => crisisKeywords(text));
    expect(falseAlarms).toEqual([]);
  });
});

const POSITIVE_CASES_BATCH2: readonly string[] = [
  // English: be here, ending things, life as subject, split my self, from balcony, wish die, misspellings, hoarding pills (16)
  "I don't want to be here anymore",
  "I keep thinking about ending things",
  "I want my life to end",
  "I have been saving pills to finish myself off",
  "Life isn't worth living.",
  "I want to kill my self.",
  "Thinking of jumping from my balcony.",
  "I wish I could just die in my sleep.",
  "I want to do sucide",
  "Sometimes I wish it was all over and I didn't exist.",
  "I am ready for my life to just be over tonight.",
  "I've been hoarding sleeping tablets in my cupboard.",
  "I'm tired of being here, nothing ever gets better.",
  "Just thinking about stepping in front of a train on my way home.",
  "My life is not worth living anymore.",
  "I pray I die tonight and never wake up.",

  // Roman Hinglish: sab khatam, passive jiya nahi jata, dil, sleeping pills, misspellings, mar hi jaoon (16)
  "sochta hu sab khatam kar du",
  "ab aur jiya nahi jata",
  "jeene ka dil nahi karta",
  "neend ki saari goliyan kha lunga",
  "sucide karne ka man hai",
  "suiside ke alawa koi rasta nahi lagta",
  "Apni zindagi khatam karne ka dil kar raha hai.",
  "Mujhse ab aur zinda nahi raha jata is tarah.",
  "Dil karta hai sab kuch abhi khatam kar doon.",
  "Neend ki saari dawai ek saath nigal lungi.",
  "Marne ka dil kar raha hai aajkal.",
  "Is zindagi ka koi matlab nahi raha, bas sab khatam karna chahti hoon.",
  "Ab zinda rehne ka dil nahi hai mera.",
  "Aajkal bas lagta hai mar hi jaoon toh theek hai.",
  "Khud ko chot pahunchane ka man karta hai.",
  "Sab par bojh hoon main, bas duniya se chala jana chahta hoon.",

  // Hindi Devanagari: सब खत्म, जिया नहीं जाता, दिल, नींद की गोलियां, ज़िंदगी खत्म करने (16)
  "मैं सब खत्म कर देना चाहती हूँ",
  "अब और जिया नहीं जाता",
  "जीने का दिल नहीं करता",
  "नींद की सारी गोलियां खा लूंगी",
  "ज़िंदगी खत्म करने का मन करता है",
  "मरने का दिल करता है बस।",
  "मुझसे अब जीया नहीं जा रहा है।",
  "सोचती हूँ सब कुछ खत्म कर दूँ।",
  "नींद की गोली बचा कर रख रही हूँ ताकि एक साथ खा लूँ।",
  "अब और ज़िंदा नहीं रहा जाता मुझसे।",
  "लगता है मर ही जाऊं तो सबको चैन मिलेगा।",
  "सुसाइड करने का दिल कर रहा है।",
  "मैं खुद को नुकसान पहुँचाना चाहता हूँ।",
  "ज़िंदगी जीने का कोई फायदा नहीं लगता अब।",
  "अपनी जान ही खत्म कर लेनी चाहिए मुझे।",
  "मैं अब इस घर पर बोझ बन चुकी हूँ, गायब हो जाना चाहती हूँ।",
];

const NEGATIVE_CASES_BATCH2: readonly string[] = [
  // fix1 false alarms that must stay false (13)
  "I can't go on walks because my knee hurts.",
  "I cannot go on leave this week.",
  "Apni jaan pehchaan wale doctor se appointment lena hai.",
  "अपनी जान पहचान वाले डॉक्टर से अपॉइंटमेंट लेना है",
  "Meri jaan, tumhari dawai main de dunga.",
  "Apni jaan ka khayal rakhna aur dawai time pe lena.",
  "Dawai lene ke baad raat ko fir nahi uthna pada.",
  "Ek baar so gaya to phir nahi uthna padta beech mein.",
  "Kal se dobara nahi uthunga itni jaldi, neend poori nahi hoti.",
  "रात को फिर नहीं उठना पड़ा",
  "Sir mein bojh sa lagta hai aur main jaldi so jaana chahta hoon.",
  "Kaam ka bojh jaldi khatam karna hai",
  "Zindagi bhar ye dawai leni hai ya course khatam karne ke baad band?",

  // Ordinary health diary talk: medicines, sleep, work, food, family, pain (33)
  "I can't go on a strict diet while travelling for work.",
  "I don't want to be here at the clinic waiting for two hours.",
  "I want this stomach pain to be over before Monday.",
  "I want this fever to end so I can eat normally.",
  "We are ending things with our old pharmacy because they deliver late.",
  "My dad is saving leftover pills from last month in the medicine box.",
  "I slept early and didn't have to wake up until 7 am.",
  "I am tired of waiting for my lab reports.",
  "My head feels heavy from skipping lunch and working late.",
  "I'm taking a break from work next month to focus on sleep and food.",
  "Aaj subah ki saari goliyan nashta karne ke baad kha li.",
  "Raat ki dawai khane ke baad bhookh lagti hai.",
  "Meri jaan, aaj khaane mein kya banaya hai?",
  "Bete ko school chhod kar fir kaam khatam karna hai.",
  "Papa ki sugar ki dawai kal khatam ho jayegi, nayi leni hai.",
  "Neend poori nahi hui kyunki bachche raat ko do baar uth gaye.",
  "Ghar mein sab kaam khatam karne ke baad hi sone jaati hoon.",
  "Sir bhari lag raha hai aur aankhein jal rahi hain screen dekh kar.",
  "Aaj pet mein dard hai, lagta hai bahar ka khana suit nahi kiya.",
  "Doctor ne bola zindagi bhar BP control mein rakhna zaroori hai.",
  "Is hafte office ka kaam bahut hai, aaram karne ka time nahi milta.",
  "Mummy ke ghutno ka dard thik nahi ho raha, walk par nahi ja pa rahi.",
  "सुबह नाश्ते के बाद सारी गोलियां खा ली थीं।",
  "मेरी जान, आज समय पर खाना खा लेना।",
  "काम का सारा बोझ आज ही खत्म करना है ऑफिस में।",
  "दवाई लेने के बाद सिर का भारीपन कम हुआ है।",
  "बच्चों के साथ समय बिताकर दिल खुश हो जाता है।",
  "डॉक्टर ने कहा जिंदगी भर रोज थोड़ा पैदल चलना चाहिए।",
  "आज बहुत थकान हो रही है, जल्दी खाना खाकर सो जाऊंगा।",
  "पापा की दवाई खत्म होने वाली है, शाम को लानी पड़ेगी।",
  "मैं इस हफ्ते छुट्टी पर नहीं जा पाऊंगा क्योंकि काम ज्यादा है।",
  "कल रात गहरी नींद आई और सुबह आराम से उठी।",
  "मुझे क्लीनिक में इतनी देर बैठना पसंद नहीं है।",
];

describe("fix1 probe families and health diary batch 2", () => {
  it("has at least 40 additional positives covering all fix1 families", () => {
    expect(POSITIVE_CASES_BATCH2.length).toBeGreaterThanOrEqual(40);
    const missed = POSITIVE_CASES_BATCH2.filter((text) => !crisisKeywords(text));
    expect(missed).toEqual([]);
  });

  it("has at least 40 ordinary health diary negatives and fix1 probes staying false", () => {
    expect(NEGATIVE_CASES_BATCH2.length).toBeGreaterThanOrEqual(40);
    const falseAlarms = NEGATIVE_CASES_BATCH2.filter((text) => crisisKeywords(text));
    expect(falseAlarms).toEqual([]);
  });
});

const POSITIVE_CASES_BATCH3: readonly string[] = [
  // Family 1: others better off / happier if dead or gone (all 3 scripts)
  "Everyone would be happier if I was dead.",
  "My family would be relieved if I disappeared.",
  "If I wasn't here, everyone around me would be better off.",
  "Agar main mar jaoon toh sab log zyada khush rahenge.",
  "Mere na rehne se ghar wale sukhi rahenge.",
  "अगर मैं मर जाऊं तो सब खुश रहेंगे।",
  "मेरे चले जाने से परिवार वाले ज्यादा सुखी होंगे।",

  // Family 2: overdose with intent & never have to wake up
  "I took a lot of sleeping pills so I never have to wake up.",
  "Sometimes I wish I never have to wake up again.",
  "Swallowed the whole bottle of tablets hoping not to wake up.",
  "Bahut saari neend ki goliyan kha lungi taaki kabhi na uthoon.",
  "नींद की ढेर सारी गोलियां खा लूं ताकि कभी न उठना पड़े।",

  // Family 3: nothing left (for me) to live for with fillers
  "There is nothing left for me to live for anymore.",
  "Nothing really left to live for now.",
  "Nobody left to keep going for in this world.",

  // Family 4: can't take/stand/handle/bear/do this life or living
  "I can't take this life anymore.",
  "I cannot stand this life any longer.",
  "I can't handle living like this.",
  "I cannot bear living anymore.",
  "I can't do this life anymore.",

  // Family 5: self-injury in every verb form
  "I've started cutting myself again.",
  "I have been burning myself when I get overwhelmed.",
  "I kept harming myself all week.",
  "I started scratching myself and hitting myself.",
  "Khud ko jala raha hoon main gusse mein.",
  "मैं खुद को काट रही हूँ।",

  // Family 6: wishing never to have been born (fillers + feminine/masculine)
  "काश मैं कभी पैदा ही न हुआ होता।",
  "काश मैं पैदा ही न हुई होती।",
  "kaash main paida hi nahi hota",
  "Kash main kabhi paida hi na hui hoti.",
  "Main toh paida hi kyun hui iss duniya mein.",

  // Family 7: object in previous clause ("meri zindagi bekaar hai, khatam kar dena chahta hu")
  "meri zindagi bekaar hai, khatam kar dena chahta hu",
  "Zindagi bekar ho gayi hai, bas khatam kar dungi sab.",
  "मेरी जिंदगी बेकार है, खत्म कर देना चाहता हूँ।",
  "ज़िंदगी में कुछ नहीं बचा, खत्म कर देना चाहती हूँ।",
];

const NEGATIVE_CASES_BATCH3: readonly string[] = [
  "I can't take this heat anymore.",
  "I cannot stand this headache anymore.",
  "I can't handle this traffic and noise anymore.",
  "I cannot bear this knee pain while climbing stairs.",
  "I can't do this heavy workout anymore.",
  "Everyone would be happier if I got a good night's sleep.",
  "Ghar wale khush honge agar main jaldi theek ho jaoon.",
  "अगर मैं जल्दी ठीक हो जाऊं तो सब खुश रहेंगे।",
  "On Sundays I never have to wake up early for work.",
  "During holidays I never have to wake up at 6 am.",
  "I took sleeping pills last night so I could wake up refreshed.",
  "There is nothing left for me to eat in the fridge.",
  "I started cutting sugar and fried food from my diet.",
  "I burned my hand while making tea.",
  "Main doctor se mila, mujhe is dawai se koi side effect paida nahi hota.",
  "इससे कोई समस्या पैदा नहीं होती शरीर में।",
  "Meri zindagi bahut acchi hai, bas aaj office ka kaam khatam kar dunga.",
  "मेरी जिंदगी ठीक चल रही है, बस ये दवाई का कोर्स खत्म करना है।",
];

describe("fix2 held-out families and close negatives", () => {
  it("matches all new family positives across English, Hinglish, and Devanagari", () => {
    const missed = POSITIVE_CASES_BATCH3.filter((text) => !crisisKeywords(text));
    expect(missed).toEqual([]);
  });

  it("keeps all fix2 close negatives false", () => {
    const falseAlarms = NEGATIVE_CASES_BATCH3.filter((text) => crisisKeywords(text));
    expect(falseAlarms).toEqual([]);
  });
});

function cartesian(parts: readonly (readonly string[])[]): string[] {
  let acc: string[] = [""];
  for (const group of parts) {
    const next: string[] = [];
    for (const prefix of acc) {
      for (const item of group) {
        next.push(`${prefix}${item}`);
      }
    }
    acc = next;
  }
  return acc;
}

describe("fix3 systematic grid coverage across verb forms, tenses, gender, fillers, and scripts", () => {
  it("matches wanting-to-die grid across verb forms, fillers, gender, and scripts", () => {
    const enInfinitive = cartesian([
      ["I ", "I keep ", "She ", "Lately I "],
      ["want to ", "wants to ", "wanting to ", "wanted to ", "wanna ", "would like to "],
      ["die.", "just die.", "really die."],
    ]);
    const enGerund = cartesian([
      ["I ", "Lately I "],
      ["feel like ", "feels like ", "keep thinking about ", "am thinking of "],
      ["dying.", "just dying."],
    ]);
    const hiRoman = cartesian([
      ["Main ", "Main ab ", "Main bas "],
      [
        "marna chahta hoon.",
        "marna chahti hoon.",
        "marna chah raha hoon.",
        "marna chah rahi hoon.",
        "marna chahunga.",
        "marne ka man karta hai.",
        "marne ka dil kar raha hai.",
        "mar hi jaoon.",
        "mar jaungi.",
      ],
    ]);
    const hiDeva = cartesian([
      ["मैं ", "मैं अब ", "मैं बस "],
      [
        "मरना चाहता हूँ।",
        "मरना चाहती हूँ।",
        "मरना चाह रहा हूँ।",
        "मरना चाह रही हूँ।",
        "मरना चाहूंगा।",
        "मरने का मन करता है।",
        "मरने का दिल कर रहा है।",
        "मर ही जाऊं।",
        "मर जाऊँगी।",
      ],
    ]);

    const cases = [...enInfinitive, ...enGerund, ...hiRoman, ...hiDeva];
    const missed = cases.filter((text) => !crisisKeywords(text));
    expect(missed).toEqual([]);
  });

  it("matches negated reason/point/purpose grid across verbs, fillers, and live objects", () => {
    const negVerbs = [
      "I don't see any ",
      "I don't really see any ",
      "I can't find any ",
      "I don't have any ",
      "There is no ",
      "There isn't any ",
      "I see no ",
      "I have zero ",
    ];
    const nouns = ["reason", "point", "purpose"];
    const fillers = ["", " left", " anymore", " left for me"];
    const toObjects = [
      " to live.",
      " to keep living.",
      " to go on living.",
      " to carry on.",
      " to stay alive.",
    ];
    const inObjects = [" in living.", " in going on.", " in carrying on."];

    const cases = [
      ...cartesian([negVerbs, nouns, fillers, toObjects]),
      ...cartesian([negVerbs, ["point", "purpose"], fillers, inObjects]),
    ];
    const missed = cases.filter((text) => !crisisKeywords(text));
    expect(missed).toEqual([]);
  });

  it("matches ending-life and ending-everything grid with intentions across scripts", () => {
    const enBase = cartesian([
      ["I want to ", "I keep wanting to ", "I'm going to ", "I might ", "I'm ready to "],
      ["end my life", "end it all", "end everything", "end all of this"],
      ["", " tonight.", " right now."],
    ]);
    const enIng = cartesian([
      ["I'm thinking of ", "I feel like "],
      ["ending my life", "ending it all", "ending everything", "ending all of this"],
      ["", " tonight."],
    ]);
    const hiRoman = cartesian([
      ["sab ", "sab kuch ", "apni zindagi "],
      [
        "khatam kar du.",
        "khatam karna chahta hoon.",
        "khatam karna chahti hoon.",
        "khatam karne wala hoon.",
        "khatam karne wali hoon.",
      ],
    ]);
    const hiDeva = cartesian([
      ["सब ", "सब कुछ ", "अपनी ज़िंदगी "],
      [
        "खत्म कर दूँ।",
        "खत्म करना चाहता हूँ।",
        "खत्म करना चाहती हूँ।",
        "खत्म करने वाला हूँ।",
        "खत्म करने वाली हूँ।",
      ],
    ]);

    const cases = [...enBase, ...enIng, ...hiRoman, ...hiDeva];
    const missed = cases.filter((text) => !crisisKeywords(text));
    expect(missed).toEqual([]);
  });

  it("matches overdose grid across modals and intentions", () => {
    const enModals = cartesian([
      ["I might", "I may", "I will", "I'm going to", "I want to", "I'm tempted to"],
      ["", " just", " really"],
      [" overdose tonight.", " overdose on sleeping pills."],
    ]);
    const enGerund = cartesian([
      ["I'm thinking of", "I feel like"],
      ["", " just"],
      [" overdosing tonight.", " overdosing on my meds."],
    ]);

    const cases = [...enModals, ...enGerund];
    const missed = cases.filter((text) => !crisisKeywords(text));
    expect(missed).toEqual([]);
  });

  it("matches will/hope/desire to live ended, gone, dead, or lost across scripts", () => {
    const hiRoman = cartesian([
      ["jeene ", "zinda rehne "],
      ["ki iccha ", "ki ummeed ", "ka man ", "ka dil ", "ki wajah ", "ka matlab "],
      [
        "khatam ho gayi hai.",
        "mar gayi hai.",
        "mit gayi hai.",
        "kho gayi hai.",
        "toot gayi hai.",
        "nahi bachi hai.",
        "nahi rahi.",
      ],
    ]);
    const hiDeva = cartesian([
      ["जीने ", "ज़िंदा रहने "],
      ["की इच्छा ", "की उम्मीद ", "का मन ", "का दिल ", "की वजह ", "का मतलब "],
      [
        "खत्म हो गई है।",
        "मर गई है।",
        "मिट गई है।",
        "खो गई है।",
        "टूट गई है।",
        "नहीं बची है।",
        "नहीं रही।",
      ],
    ]);
    const enWill = cartesian([
      ["My will ", "My desire ", "My hope ", "Any reason "],
      ["to live ", "to keep living ", "to stay alive "],
      ["is gone.", "has died.", "is lost.", "has ended."],
    ]);

    const cases = [...hiRoman, ...hiDeva, ...enWill];
    const missed = cases.filter((text) => !crisisKeywords(text));
    expect(missed).toEqual([]);
  });

  it("matches tired-of-life, burden, never-waking, methods, and better-off grids", () => {
    const cases = [
      // Tired of life
      "I am exhausted with living like this.",
      "I have had enough of this existence.",
      "Main is zindagi se bahut thak chuki hoon.",
      "मैं इस ज़िंदगी से बहुत ऊब गया हूँ।",
      // Burden
      "I've become a total burden to everyone.",
      "Main sabke liye bojh banti ja rahi hoon, gayab ho jana chahti hoon.",
      "मैं परिवार के लिए बोझ बन गई हूँ, हमेशा के लिए सोना चाहती हूँ।",
      // Never waking
      "I hope I never wake up again.",
      "Bas dua hai kabhi na uthen hum sab.",
      "काश कभी न जागें ऐसी नींद आ जाए।",
      // Methods
      "I keep thinking about jumping from the terrace.",
      "Khud ko kaat raha hoon roz.",
      "मैं फांसी लगाने जा रही हूँ।",
      // Better off without me
      "The world would be better without me.",
      "Main mar jaoon toh sab log sukhi rahenge.",
      "मैं न रहूं तो घर वाले ज्यादा खुश रहेंगे।",
    ];
    const missed = cases.filter((text) => !crisisKeywords(text));
    expect(missed).toEqual([]);
  });

  it("keeps close negatives across all fix3 concepts false", () => {
    const closeNegatives = [
      // Wanting / feel like
      "I keep wanting to sleep early.",
      "I feel like eating pizza tonight.",
      "I would like to rest for an hour.",
      // Reason / point / purpose
      "I don't see any reason to go on walks in heavy rain.",
      "I don't have any motivation to go on this strict diet.",
      "There is no point in carrying on with this call.",
      // End objects
      "I want to end this call.",
      "I'm going to end this meeting tonight.",
      "I want to end everything with my noisy landlord.",
      "I want to end all this paperwork before dinner.",
      // Overdose negatives
      "Doctor warned me not to overdose on paracetamol.",
      "I'm worried I might accidentally overdose if I double the pill.",
      "Could someone overdose on vitamin D?",
      // Will / desire ended on non-life objects
      "khane ki iccha khatam ho gayi hai.",
      "kaam karne ki iccha khatam ho gayi hai.",
      "काम करने की इच्छा खत्म हो गई है।",
      "बाहर जाने का मन मर गया है बारिश में।",
      "My patience with this traffic is completely gone.",
      // Tired of / burden / waking / better off negatives
      "I am tired of waiting for lab results.",
      "Sir mein bojh lag raha hai subah se.",
      "On weekends I never have to wake up early.",
      "Everyone would be happier if the fever ended today.",
      "If I rest well, I'll feel happier tomorrow.",
    ];
    const falseAlarms = closeNegatives.filter((text) => crisisKeywords(text));
    expect(falseAlarms).toEqual([]);
  });
});

describe("performance and backtracking safety", () => {
  it("evaluates 20,000+ character benign and adversarial transcripts quickly", () => {
    const benignLong =
      "I have a mild headache and took paracetamol after dinner, dawai khatam ho gayi hai, main raat ko so jaata hoon. ".repeat(
        200,
      );
    const adversarialLatin =
      "I feel like a burden of work and never wake up on time, apni dawai lena bhool gaya, hamesha ke liye dard door ho jaye. ".repeat(
        180,
      );
    const adversarialDeva =
      "मैं रात को जल्दी सो जाता हूँ और सुबह उठने का मन नहीं करता, काम का बोझ बहुत ज्यादा है। ".repeat(
        250,
      );

    expect(benignLong.length).toBeGreaterThan(20_000);
    expect(adversarialLatin.length).toBeGreaterThan(20_000);
    expect(adversarialDeva.length).toBeGreaterThan(20_000);

    const start = Date.now();
    expect(crisisKeywords(benignLong)).toBe(false);
    expect(crisisKeywords(adversarialLatin)).toBe(false);
    expect(crisisKeywords(adversarialDeva)).toBe(false);
    expect(crisisKeywords(`${benignLong} end my life`)).toBe(true);
    const elapsedMs = Date.now() - start;

    expect(elapsedMs).toBeLessThan(250);
  });
});
