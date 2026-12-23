#!/usr/bin/env python3
"""Build data/encyclopedia.json and data/lexicon.json for the Shruti study PWA.

Sources:
  * Encyclopedia articles: Wikipedia, The Free Encyclopedia (en.wikipedia.org),
    intro extracts, CC BY-SA 4.0.
  * Lexicon meanings: Monier-Williams, A Sanskrit-English Dictionary (1899),
    digital text from the Cologne Digital Sanskrit Dictionaries project
    (github.com/sanskrit-lexicon/csl-orig), CC BY-SA 4.0.
  * Short glosses and the list of headwords are written for Shruti.
  * Verse occurrences are found in data/library.json (Bhagavad Gita
    transliteration), so every term links to the verses where it is chanted.

Run from the repo root:  python3 scripts/build_reference.py
"""
import html
import json
import re
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
CACHE = Path(tempfile.gettempdir()) / "shruti-reference"
MW_URL = "https://raw.githubusercontent.com/sanskrit-lexicon/csl-orig/main/v02/mw/mw.txt"
WIKI_API = "https://en.wikipedia.org/w/api.php"
UA = "ShrutiStudyBuilder/1.0 (offline PWA reference data build; rf-cayea)"

ENCYCLOPEDIA = [
    # (id, Wikipedia title, category)
    ("hinduism", "Hinduism", "Overview"),
    ("bhagavad-gita", "Bhagavad Gita", "Scriptures"),
    ("upanishads", "Upanishads", "Scriptures"),
    ("vedas", "Vedas", "Scriptures"),
    ("rigveda", "Rigveda", "Scriptures"),
    ("samaveda", "Samaveda", "Scriptures"),
    ("yajurveda", "Yajurveda", "Scriptures"),
    ("atharvaveda", "Atharvaveda", "Scriptures"),
    ("brahmana", "Brahmana", "Scriptures"),
    ("aranyaka", "Aranyaka", "Scriptures"),
    ("shruti", "Shruti", "Scriptures"),
    ("smriti", "Smriti", "Scriptures"),
    ("puranas", "Puranas", "Scriptures"),
    ("mahabharata", "Mahabharata", "Scriptures"),
    ("ramayana", "Ramayana", "Scriptures"),
    ("vedanta", "Vedanta", "Schools & traditions"),
    ("samkhya", "Samkhya", "Schools & traditions"),
    ("yoga-philosophy", "Yoga (philosophy)", "Schools & traditions"),
    ("nyaya", "Nyaya", "Schools & traditions"),
    ("vaisheshika", "Vaisheshika", "Schools & traditions"),
    ("mimamsa", "Mimamsa", "Schools & traditions"),
    ("vaishnavism", "Vaishnavism", "Schools & traditions"),
    ("shaivism", "Shaivism", "Schools & traditions"),
    ("shaktism", "Shaktism", "Schools & traditions"),
    ("smartism", "Smartism", "Schools & traditions"),
    ("brahman", "Brahman", "Core concepts"),
    ("atman", "Atman (Hinduism)", "Core concepts"),
    ("ishvara", "Ishvara", "Core concepts"),
    ("dharma", "Dharma", "Core concepts"),
    ("karma", "Karma", "Core concepts"),
    ("samsara", "Saṃsāra", "Core concepts"),
    ("moksha", "Moksha", "Core concepts"),
    ("maya", "Maya (religion)", "Core concepts"),
    ("purushartha", "Puruṣārtha", "Core concepts"),
    ("guna", "Guṇa", "Core concepts"),
    ("prakriti", "Prakṛti", "Core concepts"),
    ("purusha", "Puruṣa", "Core concepts"),
    ("om", "Om", "Core concepts"),
    ("satya", "Satya", "Core concepts"),
    ("rta", "Ṛta", "Core concepts"),
    ("yajna", "Yajna", "Core concepts"),
    ("tapas", "Tapas (Indian religions)", "Core concepts"),
    ("kosha", "Kosha", "Core concepts"),
    ("mahavakyas", "Mahāvākyas", "Core concepts"),
    ("tat-tvam-asi", "Tat Tvam Asi", "Core concepts"),
    ("neti-neti", "Neti neti", "Core concepts"),
    ("avidya", "Avidya (Hinduism)", "Core concepts"),
    ("satchitananda", "Satchitananda", "Core concepts"),
    ("turiya", "Turiya", "Core concepts"),
    ("prana", "Prana", "Core concepts"),
    ("kama", "Kama", "Core concepts"),
    ("ahimsa", "Ahimsa", "Core concepts"),
    ("yoga", "Yoga", "Practices & paths"),
    ("bhakti", "Bhakti", "Practices & paths"),
    ("jnana", "Jnana", "Practices & paths"),
    ("karma-yoga", "Karma yoga", "Practices & paths"),
    ("bhakti-yoga", "Bhakti yoga", "Practices & paths"),
    ("jnana-yoga", "Jnana yoga", "Practices & paths"),
    ("raja-yoga", "Raja yoga", "Practices & paths"),
    ("dhyana", "Dhyana in Hinduism", "Practices & paths"),
    ("samadhi", "Samadhi", "Practices & paths"),
    ("mantra", "Mantra", "Practices & paths"),
    ("shloka", "Shloka", "Practices & paths"),
    ("guru", "Guru", "Practices & paths"),
    ("sannyasa", "Sannyasa", "Practices & paths"),
    ("ashrama", "Ashrama (stage)", "Practices & paths"),
    ("brahmacharya", "Brahmacharya", "Practices & paths"),
    ("grihastha", "Grihastha", "Practices & paths"),
    ("vanaprastha", "Vanaprastha", "Practices & paths"),
    ("varna", "Varna (Hinduism)", "Practices & paths"),
    ("puja", "Puja (Hinduism)", "Practices & paths"),
    ("yamas", "Yamas", "Practices & paths"),
    ("niyama", "Niyama", "Practices & paths"),
    ("dharana", "Dharana", "Practices & paths"),
    ("pranayama", "Pranayama", "Practices & paths"),
    ("asana", "Asana", "Practices & paths"),
    ("krishna", "Krishna", "Figures"),
    ("arjuna", "Arjuna", "Figures"),
    ("vyasa", "Vyasa", "Figures"),
    ("yajnavalkya", "Yajnavalkya", "Figures"),
    ("adi-shankara", "Adi Shankara", "Figures"),
    ("ramanuja", "Ramanuja", "Figures"),
    ("madhvacharya", "Madhvacharya", "Figures"),
    ("nachiketa", "Nachiketa", "Figures"),
    ("rishi", "Rishi", "Figures"),
    ("brahma", "Brahma", "Deities"),
    ("vishnu", "Vishnu", "Deities"),
    ("shiva", "Shiva", "Deities"),
    ("devi", "Devi", "Deities"),
    ("lakshmi", "Lakshmi", "Deities"),
    ("saraswati", "Saraswati", "Deities"),
    ("durga", "Durga", "Deities"),
    ("kali", "Kali", "Deities"),
    ("ganesha", "Ganesha", "Deities"),
    ("hanuman", "Hanuman", "Deities"),
    ("indra", "Indra", "Deities"),
    ("agni", "Agni", "Deities"),
    ("vayu", "Vayu", "Deities"),
    ("varuna", "Varuna", "Deities"),
    ("surya", "Surya", "Deities"),
    ("yama", "Yama", "Deities"),
    # --- Terms found across the repository scriptures ---
    ("itihasa", "Itihasa", "Scriptures"),
    ("samhita", "Samhita", "Scriptures"),
    ("sutra", "Sutra", "Scriptures"),
    ("gayatri", "Gayatri", "Scriptures"),
    ("bhagavata-purana", "Bhagavata Purana", "Scriptures"),
    ("loka", "Loka", "Core concepts"),
    ("yuga", "Yuga", "Core concepts"),
    ("kalpa", "Kalpa (time)", "Core concepts"),
    ("brahmaloka", "Brahmaloka", "Core concepts"),
    ("patala", "Patala", "Core concepts"),
    ("soma", "Soma (drink)", "Core concepts"),
    ("hiranyagarbha", "Hiranyagarbha", "Core concepts"),
    ("indriya", "Indriya", "Core concepts"),
    ("tanmatra", "Tanmatra", "Core concepts"),
    ("vishaya", "Vishaya", "Core concepts"),
    ("jiva", "Jiva", "Core concepts"),
    ("punarjanma", "Punarjanma", "Core concepts"),
    ("vijnana", "Vijnana", "Core concepts"),
    ("ananda", "Ananda (Hindu philosophy)", "Core concepts"),
    ("vasana", "Vāsanā", "Core concepts"),
    ("samskara", "Samskara (rite of passage)", "Practices & paths"),
    ("klesha", "Kleshas (Hinduism)", "Core concepts"),
    ("vritti", "Vritti", "Core concepts"),
    ("vikalpa", "Vikalpa", "Core concepts"),
    ("chakra", "Chakra", "Core concepts"),
    ("nadi", "Nadi (yoga)", "Core concepts"),
    ("punya", "Punya (Hinduism)", "Core concepts"),
    ("siddhi", "Siddhi", "Core concepts"),
    ("bhagavan", "Bhagavan", "Core concepts"),
    ("paramatman", "Paramatman", "Core concepts"),
    ("nakshatra", "Nakshatra", "Core concepts"),
    ("graha", "Navagraha", "Core concepts"),
    ("manvantara", "Manvantara", "Core concepts"),
    ("pralaya", "Pralaya", "Core concepts"),
    ("brahmin", "Brahmin", "Core concepts"),
    ("kshatriya", "Kshatriya", "Core concepts"),
    ("vaishya", "Vaishya", "Core concepts"),
    ("shudra", "Shudra", "Core concepts"),
    ("chandala", "Chandala", "Core concepts"),
    ("dvija", "Dvija", "Core concepts"),
    ("deva", "Deva (Hinduism)", "Deities"),
    ("prajapati", "Prajapati", "Deities"),
    ("narayana", "Narayana", "Deities"),
    ("vasudeva", "Vasudeva", "Deities"),
    ("govinda", "Govinda", "Deities"),
    ("hari", "Hari", "Deities"),
    ("rudra", "Rudra", "Deities"),
    ("chandra", "Chandra", "Deities"),
    ("kubera", "Kubera", "Deities"),
    ("vach", "Vāc", "Deities"),
    ("asura", "Asura", "Beings"),
    ("rakshasa", "Rakshasa", "Beings"),
    ("yaksha", "Yaksha", "Beings"),
    ("gandharva", "Gandharva", "Beings"),
    ("apsara", "Apsara", "Beings"),
    ("naga", "Naga (mythology)", "Beings"),
    ("vanara", "Vanara", "Beings"),
    ("pitri", "Pitrs", "Beings"),
    ("preta", "Preta", "Beings"),
    ("pishacha", "Pishacha", "Beings"),
    ("siddha", "Siddha", "Beings"),
    ("dana", "Dāna", "Practices & paths"),
    ("tirtha", "Tirtha (Hinduism)", "Practices & paths"),
    ("prasada", "Prasada", "Practices & paths"),
    ("japa", "Japa", "Practices & paths"),
    ("homa", "Homa (ritual)", "Practices & paths"),
    ("kirtana", "Kirtan", "Practices & paths"),
    ("stotra", "Stotra", "Practices & paths"),
    ("pratyahara", "Pratyahara", "Practices & paths"),
    ("kriya", "Kriyā", "Practices & paths"),
    ("kundalini", "Kundalini", "Practices & paths"),
    ("mudra", "Mudra", "Practices & paths"),
    ("bandha", "Bandha (yoga)", "Practices & paths"),
    ("upasana", "Upasana", "Practices & paths"),
    ("muni", "Muni (Hinduism)", "Figures"),
    ("rama", "Rama", "Figures"),
    ("sita", "Sita", "Figures"),
    ("ravana", "Ravana", "Figures"),
    ("lakshmana", "Lakshmana", "Figures"),
    ("bharata", "Bharata (Ramayana)", "Figures"),
    ("dasharatha", "Dasharatha", "Figures"),
    ("sugriva", "Sugriva", "Figures"),
    ("valmiki", "Valmiki", "Figures"),
    ("vasishtha", "Vasishtha", "Figures"),
    ("vishvamitra", "Vishvamitra", "Figures"),
    ("agastya", "Agastya", "Figures"),
    ("narada", "Narada", "Figures"),
    ("bhishma", "Bhishma", "Figures"),
    ("drona", "Drona", "Figures"),
    ("karna", "Karna", "Figures"),
    ("yudhishthira", "Yudhishthira", "Figures"),
    ("bhima", "Bhima", "Figures"),
    ("draupadi", "Draupadi", "Figures"),
    ("duryodhana", "Duryodhana", "Figures"),
    ("kunti", "Kunti", "Figures"),
    ("ayodhya", "Ayodhya", "Places"),
    ("lanka", "Lanka", "Places"),
    ("ganga", "Ganges", "Places"),
    ("yamuna", "Yamuna", "Places"),
    ("varanasi", "Varanasi", "Places"),
    ("mathura", "Mathura", "Places"),
    ("dwarka", "Dwarka", "Places"),
    ("kailash", "Mount Kailash", "Places"),
    ("himalayas", "Himalayas", "Places"),
    ("vrindavan", "Vrindavan", "Places"),
]

# Curated Sanskrit headwords shown in the lexicon.
# fields: id, term (IAST), deva, gloss, category, mw key (SLP1 stem, "" = no entry),
#         mode ("starts" | "contains"), stems (IAST, lowercase), encyclopedia id, hints (MW sense keywords)
TERMS = [
    # --- Core concepts ---
    ("dharma", "dharma", "धर्म", "Duty, righteousness, and the moral law that upholds the world.",
     "Core concepts", "Darma", "contains", ["dharm"], "dharma", []),
    ("karma", "karma", "कर्म", "Action and its result; the law that every act bears fruit.",
     "Core concepts", "karman", "starts", ["karm"], "karma", ["fate", "result"]),
    ("samsara", "saṃsāra", "संसार", "The cycle of birth, death, and rebirth.",
     "Core concepts", "saMsAra", "starts", ["saṃsār"], "samsara", ["transmigration", "world"]),
    ("moksha", "mokṣa", "मोक्ष", "Liberation from the cycle of birth and death.",
     "Core concepts", "mokza", "starts", ["mokṣ"], "moksha",
     ["final", "eternal", "transmigration"]),
    ("atman", "ātman", "आत्मन्", "The Self; the inner witness beyond body and mind.",
     "Core concepts", "Atman", "starts", ["ātm"], "atman", ["self", "soul", "supreme"]),
    ("brahman", "brahman", "ब्रह्मन्", "The Absolute; the one ultimate reality.",
     "Core concepts", "brahman", "starts", ["brahm"], "brahman", ["supreme", "spirit", "absolute"]),
    ("ishvara", "īśvara", "ईश्वर", "The Lord; God as the ruler and source of the world.",
     "Core concepts", "ISvara", "starts", ["īśvar"], "ishvara", ["lord", "god", "ruler"]),
    ("maya", "māyā", "माया", "Illusion; the power that makes the unreal seem real.",
     "Core concepts", "mAyA", "starts", ["māy"], "maya", ["illusion"]),
    ("avidya", "avidyā", "अविद्या", "Ignorance; not knowing the Self or Brahman.",
     "Core concepts", "avidyA", "starts", ["avidy"], "avidya", []),
    ("prakriti", "prakṛti", "प्रकृति", "Nature; the primal material of body and world.",
     "Core concepts", "prakfti", "starts", ["prakṛt"], "prakriti", ["nature", "material"]),
    ("purusha", "puruṣa", "पुरुष", "The Person; pure consciousness, the witness.",
     "Core concepts", "puruza", "starts", ["puruṣ"], "purusha", ["spirit", "soul", "supreme"]),
    ("purushottama", "puruṣottama", "पुरुषोत्तम", "The Supreme Person; the highest Self.",
     "Core concepts", "puruzottama", "starts", ["puruṣottam"], "purusha", []),
    ("guna", "guṇa", "गुण", "A quality of nature: sattva, rajas, or tamas.",
     "Core concepts", "guRa", "starts", ["guṇ"], "guna", ["quality", "attribute"]),
    ("sattva", "sattva", "सत्त्व", "The quality of purity, light, and harmony.",
     "Core concepts", "sattva", "starts", ["sattv"], "guna", ["purity", "goodness"]),
    ("rajas", "rajas", "रजस्", "The quality of passion, activity, and restlessness.",
     "Core concepts", "rajas", "starts", ["rajas", "rajo"], "guna", ["passion"]),
    ("tamas", "tamas", "तमस्", "The quality of darkness, dullness, and inertia.",
     "Core concepts", "tamas", "starts", ["tamas", "tamo"], "guna", ["darkness"]),
    ("satya", "satya", "सत्य", "Truth; being true in word, deed, and thought.",
     "Core concepts", "satya", "starts", ["saty"], "satya", []),
    ("yajna", "yajña", "यज्ञ", "Sacrifice, offering, and worship.",
     "Core concepts", "yajYa", "starts", ["yajñ"], "yajna", ["sacrifice"]),
    ("tapas", "tapas", "तपस्", "Austerity; disciplined effort and inner heat.",
     "Core concepts", "tapas", "starts", ["tapas", "tapo"], "tapas", ["austerity", "penance"]),
    ("shraddha", "śraddhā", "श्रद्धा", "Faith, trust, and confidence.",
     "Core concepts", "SradDA", "starts", ["śradd"], None, ["faith"]),
    ("kama", "kāma", "काम", "Desire, pleasure, and longing.",
     "Core concepts", "kAma", "starts", ["kām"], "kama", ["desire", "love", "wish"]),
    ("krodha", "krodha", "क्रोध", "Anger.",
     "Core concepts", "kroDa", "starts", ["krodh"], None, []),
    ("lobha", "lobha", "लोभ", "Greed.",
     "Core concepts", "loBa", "starts", ["lobh"], None, []),
    ("moha", "moha", "मोह", "Delusion; confusion of the mind.",
     "Core concepts", "moha", "starts", ["moh"], None, []),
    ("ahamkara", "ahaṃkāra", "अहंकार", "The sense of 'I' and 'mine'; egoism.",
     "Core concepts", "ahaMkAra", "starts", ["ahaṃkār"], None, []),
    ("ahimsa", "ahiṃsā", "अहिंसा", "Non-violence; not harming any living being.",
     "Core concepts", "ahiMsA", "starts", ["ahiṃs"], "ahimsa", []),
    ("svadharma", "svadharma", "स्वधर्म", "One's own duty; work that fits your nature.",
     "Core concepts", "svaDarma", "starts", ["svadharm"], "dharma", []),
    ("svabhava", "svabhāva", "स्वभाव", "One's own nature, character, or temperament.",
     "Core concepts", "svaBAva", "starts", ["svabhāv"], None, []),
    ("phala", "phala", "फल", "Fruit; the result of action.",
     "Core concepts", "Pala", "contains", ["phal"], None, ["fruit", "result"]),
    ("nishkama", "niṣkāma", "निष्काम", "Free from desire; acting without selfish longing.",
     "Core concepts", "nizkAma", "starts", ["niṣkām"], "karma-yoga", []),
    ("vairagya", "vairāgya", "वैराग्य", "Dispassion; freedom from craving.",
     "Core concepts", "vErAgya", "starts", ["vairāgy"], None, []),
    ("viveka", "viveka", "विवेक", "Discernment; telling the real from the unreal.",
     "Core concepts", "viveka", "starts", ["vivek"], None, []),
    ("antahkarana", "antaḥkaraṇa", "अन्तःकरण", "The inner instrument: mind, intellect, ego, and memory.",
     "Core concepts", "antaHkaraRa", "starts", ["antaḥkaraṇ"], None, []),
    ("manas", "manas", "मनस्", "Mind; the faculty of thought and feeling.",
     "Core concepts", "manas", "starts", ["manaḥ", "mano", "manas"], None, []),
    ("buddhi", "buddhi", "बुद्धि", "Intellect; the faculty of discernment.",
     "Core concepts", "budDi", "starts", ["buddh"], None, []),
    ("citta", "citta", "चित्त", "Mind-stuff; the heart and attention in yoga.",
     "Core concepts", "citta", "starts", ["citt"], None, []),
    ("prana", "prāṇa", "प्राण", "Life-breath; vital energy.",
     "Core concepts", "prARa", "starts", ["prāṇ"], "prana", []),
    ("amrita", "amṛta", "अमृत", "Immortality; the deathless nectar.",
     "Core concepts", "amfta", "starts", ["amṛt"], None, ["immortal", "nectar"]),
    ("akshara", "akṣara", "अक्षर", "The imperishable; the unchanging Brahman.",
     "Core concepts", "akzara", "starts", ["akṣar"], None, ["imperishable", "syllable"]),
    ("purushartha", "puruṣārtha", "पुरुषार्थ", "The aims of life: dharma, artha, kāma, and mokṣa.",
     "Core concepts", "puruzArTa", "none", [], "purushartha", []),
    ("mahavakya", "mahāvākya", "महावाक्य", "A 'great saying' of the Upanishads.",
     "Core concepts", "mahAvAkya", "none", [], "mahavakyas", []),
    ("tat-tvam-asi", "tat tvam asi", "तत् त्वम् असि", "That thou art; the great saying of the Chāndogya Upanishad.",
     "Great sayings", "", "none", [], "tat-tvam-asi", []),
    ("aham-brahmasmi", "ahaṃ brahmāsmi", "अहं ब्रह्मास्मि", "I am Brahman; the great saying of the Bṛhadāraṇyaka Upanishad.",
     "Great sayings", "", "none", [], "mahavakyas", []),
    ("prajnanam-brahma", "prajñānaṃ brahma", "प्रज्ञानं ब्रह्म", "Consciousness is Brahman; the great saying of the Aitareya Upanishad.",
     "Great sayings", "", "none", [], "mahavakyas", []),
    ("neti-neti", "neti neti", "नेति नेति", "Not this, not this; the way of negation in the Bṛhadāraṇyaka Upanishad.",
     "Great sayings", "", "none", [], "neti-neti", []),
    ("sat-chit-ananda", "sat-cit-ānanda", "सच्चिदानन्द", "Being, consciousness, bliss; the nature of Brahman.",
     "Great sayings", "saccidAnanda", "none", [], "satchitananda", []),
    ("turiya", "turīya", "तुरीय", "The fourth; the pure state beyond waking, dream, and deep sleep.",
     "Core concepts", "turIya", "starts", ["turīy"], "turiya", []),
    # --- Practices & paths ---
    ("yoga", "yoga", "योग", "Union; a path or discipline that joins the self to the Divine.",
     "Practices & paths", "yoga", "contains", ["yog"], "yoga",
     ["meditation", "devotion", "concentration", "union"]),
    ("jnana", "jñāna", "ज्ञान", "Knowledge, above all the direct knowledge of the Self.",
     "Practices & paths", "jYAna", "starts", ["jñān"], "jnana", ["knowledge"]),
    ("bhakti", "bhakti", "भक्ति", "Loving devotion and surrender to God.",
     "Practices & paths", "Bakti", "starts", ["bhakt"], "bhakti", ["devotion"]),
    ("dhyana", "dhyāna", "ध्यान", "Meditation; steady attention on God or the Self.",
     "Practices & paths", "DyAna", "starts", ["dhyān"], "dhyana", ["meditation", "thought"]),
    ("dharana", "dhāraṇā", "धारणा", "Concentration; holding the mind on one point.",
     "Practices & paths", "DAraRA", "starts", ["dhāraṇ"], "dharana", []),
    ("samadhi", "samādhi", "समाधि", "Deep absorption; the mind settled and still.",
     "Practices & paths", "samADi", "starts", ["samādh"], "samadhi",
     ["absorption", "concentration", "meditation"]),
    ("niyama", "niyama", "नियम", "Observance; the second limb of yoga.",
     "Practices & paths", "niyama", "starts", ["niyam"], "niyama", []),
    ("asana", "āsana", "आसन", "Seat; a steady and comfortable posture.",
     "Practices & paths", "Asana", "starts", ["āsan"], "asana", ["posture", "seat"]),
    ("pranayama", "prāṇāyāma", "प्राणायाम", "Breath control; regulating the flow of prāṇa.",
     "Practices & paths", "prARAyAma", "starts", ["prāṇāyām"], "pranayama", ["breath"]),
    ("karma-yoga", "karma-yoga", "कर्मयोग", "The path of selfless action.",
     "Practices & paths", "karmayoga", "starts", ["karmayog"], "karma-yoga", []),
    ("bhakti-yoga", "bhakti-yoga", "भक्तियोग", "The path of devotion.",
     "Practices & paths", "Baktiyoga", "starts", ["bhaktiyog"], "bhakti-yoga", []),
    ("jnana-yoga", "jñāna-yoga", "ज्ञानयोग", "The path of knowledge.",
     "Practices & paths", "jYAnayoga", "starts", ["jñānayog"], "jnana-yoga", []),
    ("raja-yoga", "rāja-yoga", "राजयोग", "The royal path of meditation.",
     "Practices & paths", "rAjayoga", "starts", ["rājayog"], "raja-yoga", []),
    ("guru", "guru", "गुरु", "Teacher; one who removes darkness.",
     "Practices & paths", "guru", "starts", ["guru"], "guru", ["teacher", "venerable"]),
    ("shishya", "śiṣya", "शिष्य", "Student; a disciple.",
     "Practices & paths", "Sizya", "starts", ["śiṣy"], "guru", ["pupil", "learner"]),
    ("sadhu", "sādhu", "साधु", "A good or holy person; a saint.",
     "Practices & paths", "sADu", "starts", ["sādh"], None, ["holy", "good"]),
    ("sannyasa", "sannyāsa", "संन्यास", "Renunciation; the life of letting go.",
     "Practices & paths", "saMnyAsa", "starts", ["sannyās", "saṃnyās"], "sannyasa",
     ["renunciation", "laying down"]),
    ("tyaga", "tyāga", "त्याग", "Renunciation; giving up attachment to results.",
     "Practices & paths", "tyAga", "starts", ["tyāg"], None, ["abandonment", "relinquishment"]),
    ("vrata", "vrata", "व्रत", "A vow or religious observance.",
     "Practices & paths", "vrata", "starts", ["vrat"], None, []),
    ("puja", "pūjā", "पूजा", "Worship; honouring God with offerings.",
     "Practices & paths", "pUjA", "starts", ["pūj"], "puja", ["worship", "honour", "honor"]),
    ("mantra", "mantra", "मन्त्र", "Sacred sound, prayer, or formula.",
     "Practices & paths", "mantra", "starts", ["mantr"], "mantra", ["sacred", "prayer", "formula"]),
    ("shloka", "śloka", "श्लोक", "A verse; a stanza of scripture.",
     "Practices & paths", "Sloka", "starts", ["ślok"], "shloka", ["verse", "sound"]),
    ("shastra", "śāstra", "शास्त्र", "Scripture; an authoritative text or teaching.",
     "Practices & paths", "SAstra", "starts", ["śāstr"], None, ["precept", "instruction", "book"]),
    ("shruti", "śruti", "श्रुति", "That which is heard; the Vedas.",
     "Scriptures", "Sruti", "starts", ["śruti", "śrutī"], "shruti", ["hearing", "Veda", "revealed"]),
    ("smriti", "smṛti", "स्मृति", "That which is remembered; secondary scriptures.",
     "Scriptures", "smfti", "starts", ["smṛti", "smṛtī"], "smriti", ["remembrance", "memory", "tradition"]),
    ("veda", "veda", "वेद", "Knowledge; the four Vedas.",
     "Scriptures", "veda", "starts", ["veda", "vede", "vedam", "vedān", "vedā", "vedas"], "vedas",
     ["knowledge", "Veda"]),
    ("vedanta", "vedānta", "वेदान्त", "The 'end of the Vedas'; the philosophy of the Upanishads.",
     "Scriptures", "vedAnta", "starts", ["vedānt"], "vedanta", []),
    ("upanishad", "upaniṣad", "उपनिषद्", "Secret teaching; the philosophical close of the Vedas.",
     "Scriptures", "upanizad", "starts", ["upaniṣad"], "upanishads", []),
    ("brahmacharya", "brahmacarya", "ब्रह्मचर्य", "Celibate discipline; the student stage of life.",
     "Practices & paths", "brahmacarya", "starts", ["brahmacary"], "brahmacharya", []),
    ("grihastha", "gṛhastha", "गृहस्थ", "The householder stage of life.",
     "Practices & paths", "gfhasTa", "starts", ["gṛhasth"], "grihastha", ["householder"]),
    ("vanaprastha", "vānaprastha", "वानप्रस्थ", "The forest-dweller stage of life.",
     "Practices & paths", "vAnaprasTa", "starts", ["vānaprasth"], "vanaprastha", []),
    ("varna", "varṇa", "वर्ण", "Class or order; the four social divisions.",
     "Core concepts", "varRa", "contains", ["varṇ"], "varna", ["colour", "color", "class", "order"]),
    ("svarga", "svarga", "स्वर्ग", "Heaven; the bright world of the gods.",
     "Core concepts", "svarga", "starts", ["svarg"], None, ["heaven"]),
    ("naraka", "naraka", "नरक", "Hell; a world of suffering after death.",
     "Core concepts", "naraka", "starts", ["narak"], None, ["hell"]),
    ("om", "oṃ", "ॐ", "The sacred syllable; the sound of Brahman.",
     "Core concepts", "om", "contains", ["oṃ", "oṁ"], "om", ["sacred syllable", "assent", "om"]),
    ("pranava", "praṇava", "प्रणव", "The syllable Om.",
     "Core concepts", "praRava", "starts", ["praṇav"], "om", []),
    ("shanti", "śānti", "शान्ति", "Peace; calm of mind.",
     "Core concepts", "SAnti", "starts", ["śānt"], None, ["peace", "quiet"]),
    # --- Figures ---
    ("krishna", "kṛṣṇa", "कृष्ण", "The Lord who teaches the Bhagavad Gita.",
     "Figures", "kfzRa", "starts", ["kṛṣṇ"], "krishna", ["hero", "god", "Viṣṇu", "Yādava"]),
    ("arjuna", "arjuna", "अर्जुन", "The Pandava prince and disciple of Krishna.",
     "Figures", "arjuna", "starts", ["arjun"], "arjuna", ["Pāṇḍu", "hero", "prince"]),
    ("vyasa", "vyāsa", "व्यास", "The sage who is said to have compiled the Vedas and the Mahabharata.",
     "Figures", "vyAsa", "none", [], "vyasa", []),
    ("pandava", "pāṇḍava", "पाण्डव", "A son of Pandu; one of the five brothers.",
     "Figures", "pARqava", "starts", ["pāṇḍav"], "arjuna", []),
    ("kaurava", "kaurava", "कौरव", "A descendant of Kuru; the Kuru clan.",
     "Figures", "kOrava", "starts", ["kaurav"], None, []),
    ("kurukshetra", "kurukṣetra", "कुरुक्षेत्र", "The sacred plain where the Gita was taught.",
     "Figures", "kurukzetra", "starts", ["kurukṣetr"], None, []),
    # --- Deities ---
    ("indra", "indra", "इन्द्र", "King of the gods; god of rain and thunder.",
     "Deities", "indra", "starts", ["indra"], "indra", []),
    ("agni", "agni", "अग्नि", "Fire; the messenger of the gods in sacrifice.",
     "Deities", "agni", "starts", ["agni"], "agni", ["fire"]),
    ("varuna", "varuṇa", "वरुण", "God of the waters and guardian of moral order.",
     "Deities", "varuRa", "starts", ["varuṇ"], "varuna", ["ocean", "water"]),
    ("vayu", "vāyu", "वायु", "Wind; the wind god and vital air.",
     "Deities", "vAyu", "starts", ["vāyu"], "vayu", ["wind", "air"]),
    ("surya", "sūrya", "सूर्य", "The Sun; the sun god.",
     "Deities", "sUrya", "starts", ["sūry"], "surya", ["sun"]),
    ("vishnu", "viṣṇu", "विष्णु", "The preserver; the Lord who sustains the world.",
     "Deities", "vizRu", "starts", ["viṣṇ"], "vishnu", []),
    ("shiva", "śiva", "शिव", "The auspicious one; the great yogi and destroyer.",
     "Deities", "Siva", "starts", ["śiv"], "shiva", ["auspicious", "friendly", "kind"]),
    ("brahma", "brahmā", "ब्रह्मा", "The creator god.",
     "Deities", "", "starts", ["brahmā"], "brahma", []),
    # --- Words and terms gathered from the repository scriptures ---
    # Beings
    ("deva", "deva", "देव", "A god; a shining divine being.",
     "Deities", "deva", "starts", ["deva", "devo", "deve", "devā"], "deva", ["deity", "god"]),
    ("devi", "devī", "देवी", "A goddess; the divine feminine.",
     "Deities", "devI", "starts", ["devī", "devy"], "devi", ["goddess"]),
    ("prajapati", "prajāpati", "प्रजापति", "Lord of creatures; a creator god.",
     "Deities", "prajApati", "starts", ["prajāpat"], "prajapati", ["lord of creatures", "creator"]),
    ("narayana", "nārāyaṇa", "नारायण", "Vishnu; the Lord who rests on the waters.",
     "Deities", "nArAyaRa", "starts", ["nārāyaṇ"], "narayana", ["viṣṇu", "god"]),
    ("vasudeva", "vāsudeva", "वासुदेव", "Krishna, the son of Vasudeva.",
     "Deities", "vAsudeva", "starts", ["vāsudev"], "vasudeva", ["kṛṣṇa", "viṣṇu"]),
    ("govinda", "govinda", "गोविन्द", "Krishna; the lord of cows.",
     "Deities", "govinda", "starts", ["govind"], "govinda", ["kṛṣṇa", "viṣṇu"]),
    ("hari", "hari", "हरि", "Vishnu; the Lord who removes evil.",
     "Deities", "hari", "starts", ["hari", "harir", "harim", "hare", "harer"], "hari", ["viṣṇu", "kṛṣṇa"]),
    ("rudra", "rudra", "रुद्र", "The howler; a fierce form of Shiva.",
     "Deities", "rudra", "starts", ["rudr"], "rudra", ["howler", "god of tempests", "shiva"]),
    ("chandra", "chandra", "चन्द्र", "The moon; the moon god.",
     "Deities", "candra", "starts", ["candr"], "chandra", ["moon"]),
    ("kubera", "kubera", "कुबेर", "The god of wealth and treasure.",
     "Deities", "kubera", "starts", ["kuber"], "kubera", ["riches", "wealth", "treasure"]),
    ("asura", "asura", "असुर", "A demon; an enemy of the gods.",
     "Beings", "asura", "starts", ["asur"], "asura", ["demon", "evil spirit"]),
    ("rakshasa", "rākṣasa", "राक्षस", "A demon; a night-roaming ogre.",
     "Beings", "rAkzasa", "starts", ["rākṣas"], "rakshasa", ["demon"]),
    ("yaksha", "yakṣa", "यक्ष", "A nature spirit; a guardian of treasure.",
     "Beings", "yakza", "starts", ["yakṣ"], "yaksha", ["spirit", "semi-divine"]),
    ("gandharva", "gandharva", "गन्धर्व", "A celestial musician.",
     "Beings", "ganDarva", "starts", ["gandharv"], "gandharva", ["celestial", "musician"]),
    ("apsaras", "apsaras", "अप्सरस्", "A celestial dancer and nymph.",
     "Beings", "apsaras", "starts", ["apsar"], "apsara", ["nymph", "celestial"]),
    ("naga", "nāga", "नाग", "A serpent being; a snake.",
     "Beings", "nAga", "starts", ["nāg"], "naga", ["snake", "serpent"]),
    ("vanara", "vānara", "वानर", "A monkey; a monkey warrior of the Ramayana.",
     "Beings", "vAnara", "starts", ["vānar"], "vanara", ["monkey", "forest"]),
    ("pitri", "pitṛ", "पितृ", "An ancestor; the fathers honored in ritual.",
     "Beings", "pitf", "starts", ["pitṛ", "pitṝ", "pitr"], "pitri", ["father", "ancestor"]),
    ("preta", "preta", "प्रेत", "A ghost; a departed spirit.",
     "Beings", "preta", "starts", ["pret"], "preta", ["ghost", "departed", "dead"]),
    ("bhuta", "bhūta", "भूत", "A being; a ghost; an element.",
     "Beings", "BUta", "starts", ["bhūt"], "", ["being", "creature", "ghost", "element"]),
    ("pishacha", "piśāca", "पिशाच", "A flesh-eating demon.",
     "Beings", "piSAca", "starts", ["piśāc"], "pishacha", ["demon"]),
    ("siddha", "siddha", "सिद्ध", "A perfected being; an accomplished sage.",
     "Beings", "sidDa", "starts", ["siddh"], "siddha", ["perfected", "sage", "saint"]),
    # Core concepts
    ("rta", "ṛta", "ऋत", "Cosmic order; the right order of the world.",
     "Core concepts", "fta", "starts", ["ṛta", "ṛte", "ṛtaṃ"], "rta", ["order", "law", "truth", "righteousness"]),
    ("vach", "vāc", "वाच्", "Speech; the Vedic goddess of speech.",
     "Core concepts", "vAc", "starts", ["vāc", "vāk"], "vach", ["speech", "voice", "language"]),
    ("anna", "anna", "अन्न", "Food; the stuff of the body.",
     "Core concepts", "anna", "starts", ["ann"], "", ["food", "rice"]),
    ("prajna", "prajñā", "प्रज्ञा", "Wisdom; direct consciousness.",
     "Core concepts", "prajYA", "starts", ["prajñ"], "", ["wisdom", "knowledge", "consciousness"]),
    ("loka", "loka", "लोक", "A world or realm of existence.",
     "Core concepts", "loka", "starts", ["lok"], "loka", ["world", "realm"]),
    ("yuga", "yuga", "युग", "An age of the world.",
     "Core concepts", "yuga", "starts", ["yug"], "yuga", ["age", "period"]),
    ("kalpa", "kalpa", "कल्प", "An eon; one day of Brahma.",
     "Core concepts", "kalpa", "starts", ["kalp"], "kalpa", ["period of time", "day of brahmā", "age"]),
    ("brahmaloka", "brahmaloka", "ब्रह्मलोक", "The world of Brahma.",
     "Core concepts", "brahmaloka", "starts", ["brahmalok"], "brahmaloka", ["world", "heaven of brahmā"]),
    ("patala", "pātāla", "पाताल", "The underworld; the nether regions.",
     "Core concepts", "pAtAla", "starts", ["pātāl"], "patala", ["lower world", "under world", "hell"]),
    ("soma", "soma", "सोम", "The ritual drink; the moon.",
     "Core concepts", "soma", "starts", ["som"], "soma", ["juice", "plant", "moon"]),
    ("hiranyagarbha", "hiraṇyagarbha", "हिरण्यगर्भ", "The golden womb; the cosmic creator.",
     "Core concepts", "hiraRyagarBa", "starts", ["hiraṇyagarbh"], "hiranyagarbha", ["brahmā", "creator", "golden"]),
    ("indriya", "indriya", "इन्द्रिय", "A sense faculty; an organ of sense.",
     "Core concepts", "indriya", "starts", ["indriy"], "indriya", ["sense", "organ", "bodily power"]),
    ("tanmatra", "tanmātra", "तन्मात्र", "A subtle element of sense.",
     "Core concepts", "tanmAtra", "starts", ["tanmātr"], "tanmatra", ["subtle element", "rudimentary"]),
    ("vishaya", "viṣaya", "विषय", "A sense object; an object of experience.",
     "Core concepts", "vizaya", "starts", ["viṣay"], "vishaya", ["object", "sense", "sphere"]),
    ("jiva", "jīva", "जीव", "The individual living soul.",
     "Core concepts", "jIva", "starts", ["jīv"], "jiva", ["soul", "living being", "vital breath"]),
    ("punarjanma", "punarjanma", "पुनर्जन्म", "Rebirth; being born again.",
     "Core concepts", "punarjanman", "starts", ["punarjanm"], "punarjanma", ["birth", "transmigration"]),
    ("jivanmukti", "jīvanmukti", "जीवन्मुक्ति", "Liberation while still living.",
     "Core concepts", "jIvanmukti", "starts", ["jīvanmukt"], "moksha", ["emancipation"]),
    ("vijnana", "vijñāna", "विज्ञान", "Discernment; understanding.",
     "Core concepts", "vijYAna", "starts", ["vijñān"], "vijnana", ["knowledge", "understanding", "discernment"]),
    ("ajnana", "ajñāna", "अज्ञान", "Ignorance; lack of knowledge of the Self.",
     "Core concepts", "ajYAna", "starts", ["ajñān"], "avidya", ["ignorance"]),
    ("ananda", "ānanda", "आनन्द", "Bliss; joy.",
     "Core concepts", "Ananda", "starts", ["ānand"], "ananda", ["bliss", "happiness", "joy"]),
    ("vasana", "vāsanā", "वासना", "A latent tendency; a habitual impression.",
     "Core concepts", "vAsanA", "starts", ["vāsan"], "vasana", ["impression", "desire", "longing"]),
    ("samskara", "saṃskāra", "संस्कार", "A mental impression; a rite of passage.",
     "Core concepts", "saMskAra", "starts", ["saṃskār", "saṅskār"], "samskara", ["impression", "sacrament", "memory"]),
    ("klesha", "kleśa", "क्लेश", "Affliction; a cause of suffering.",
     "Core concepts", "kleSa", "starts", ["kleś"], "klesha", ["pain", "affliction", "distress"]),
    ("vritti", "vṛtti", "वृत्ति", "A mental change; a turn of the mind.",
     "Core concepts", "vftti", "starts", ["vṛtt"], "vritti", ["mental", "mode", "conduct", "behaviour"]),
    ("vikalpa", "vikalpa", "विकल्प", "Mental construction; an alternative thought.",
     "Core concepts", "vikalpa", "starts", ["vikalp"], "vikalpa", ["imagination", "option", "doubt"]),
    ("chakra", "cakra", "चक्र", "A wheel; a center of energy in the body.",
     "Core concepts", "cakra", "starts", ["cakr"], "chakra", ["wheel", "circle"]),
    ("nadi", "nāḍī", "नाडी", "A channel or tube of the body.",
     "Core concepts", "nAqI", "starts", ["nāḍ"], "nadi", ["tube", "channel", "vein", "nerve"]),
    ("punya", "puṇya", "पुण्य", "Merit; good action and its result.",
     "Core concepts", "puRya", "starts", ["puṇy"], "punya", ["merit", "holy", "auspicious", "virtue"]),
    ("papa", "pāpa", "पाप", "Sin; evil action and its result.",
     "Core concepts", "pApa", "starts", ["pāp"], "karma", ["sin", "evil", "wicked"]),
    ("bhagavan", "bhagavān", "भगवान्", "The Blessed Lord; a title of God.",
     "Core concepts", "Bagavat", "starts", ["bhagavan", "bhagavān", "bhagavat", "bhagavo"], "bhagavan", ["divine", "adorable", "viṣṇu", "kṛṣṇa"]),
    ("paramatman", "paramātman", "परमात्मन्", "The Supreme Self.",
     "Core concepts", "paramAtman", "starts", ["paramātman", "paramātm"], "paramatman", ["supreme spirit", "supreme self"]),
    ("nakshatra", "nakṣatra", "नक्षत्र", "A lunar mansion; a star.",
     "Core concepts", "nakzatra", "starts", ["nakṣatr"], "nakshatra", ["star", "lunar"]),
    ("graha", "graha", "ग्रह", "A planet; a seizing spirit.",
     "Core concepts", "graha", "starts", ["grah"], "graha", ["planet", "seizing"]),
    ("manvantara", "manvantara", "मन्वन्तर", "The reign of one Manu.",
     "Core concepts", "manvantara", "starts", ["manvantar"], "manvantara", ["age of a manu"]),
    ("pralaya", "pralaya", "प्रलय", "Dissolution; the end of a world age.",
     "Core concepts", "pralaya", "starts", ["pralay"], "pralaya", ["dissolution", "destruction"]),
    ("brahmin", "brāhmaṇa", "ब्राह्मण", "A member of the priest class.",
     "Core concepts", "brAhmaRa", "starts", ["brāhmaṇ"], "brahmin", ["brāhman", "priest", "first"]),
    ("kshatriya", "kṣatriya", "क्षत्रिय", "A member of the warrior class.",
     "Core concepts", "kzatriya", "starts", ["kṣatriy"], "kshatriya", ["military", "reigning"]),
    ("vaishya", "vaiśya", "वैश्य", "A member of the merchant and farmer class.",
     "Core concepts", "vESya", "starts", ["vaiśy"], "vaishya", ["peasant", "agriculturist"]),
    ("shudra", "śūdra", "शूद्र", "A member of the servant class.",
     "Core concepts", "SUdra", "starts", ["śūdr"], "shudra", ["lowest", "fourth"]),
    ("chandala", "caṇḍāla", "चण्डाल", "An outcaste; one outside the four classes.",
     "Core concepts", "cARqAla", "starts", ["cāṇḍāl", "caṇḍāl"], "chandala", ["outcaste"]),
    ("dvija", "dvija", "द्विज", "Twice-born; a member of the first three classes.",
     "Core concepts", "dvija", "starts", ["dvij"], "dvija", ["twice-born"]),
    ("mukti", "mukti", "मुक्ति", "Liberation; release from the cycle of birth.",
     "Core concepts", "mukti", "starts", ["mukti"], "moksha", ["liberation", "release"]),
    ("siddhi", "siddhi", "सिद्धि", "Accomplishment; a yogic power.",
     "Core concepts", "sidDi", "starts", ["siddhi", "siddhī", "siddhim", "siddhy"], "siddhi", ["accomplishment", "perfection", "emancipation"]),
    # Practices & paths
    ("dana", "dāna", "दान", "Giving; a gift.",
     "Practices & paths", "dAna", "starts", ["dān"], "dana", ["giving", "gift"]),
    ("tirtha", "tīrtha", "तीर्थ", "A ford; a holy place of pilgrimage.",
     "Practices & paths", "tIrTa", "starts", ["tīrth"], "tirtha", ["ford", "pilgrimage", "sacred"]),
    ("prasada", "prasāda", "प्रसाद", "Grace; food offered to God.",
     "Practices & paths", "prasAda", "starts", ["prasād"], "prasada", ["graciousness", "favour", "food offered", "kindness"]),
    ("japa", "japa", "जप", "Repetition of a sacred name or mantra.",
     "Practices & paths", "japa", "starts", ["jap"], "japa", ["muttering", "prayer", "repeating"]),
    ("homa", "homa", "होम", "A fire offering.",
     "Practices & paths", "homa", "starts", ["hom"], "homa", ["oblation", "fire"]),
    ("kirtana", "kīrtana", "कीर्तन", "Singing the praises of God.",
     "Practices & paths", "kIrtana", "starts", ["kīrtan"], "kirtana", ["praise", "mentioning", "reciting"]),
    ("stotra", "stotra", "स्तोत्र", "A hymn of praise.",
     "Practices & paths", "stotra", "starts", ["stotr"], "stotra", ["praise", "hymn"]),
    ("pratyahara", "pratyāhāra", "प्रत्याहार", "Withdrawal of the senses.",
     "Practices & paths", "pratyAhAra", "starts", ["pratyāhār"], "pratyahara", ["withdrawal", "senses", "abstraction"]),
    ("kriya", "kriyā", "क्रिया", "Action; a rite or practice.",
     "Practices & paths", "kriyA", "starts", ["kriy"], "kriya", ["action", "rite", "doing"]),
    ("sankalpa", "saṅkalpa", "सङ्कल्प", "Intention; a resolve.",
     "Practices & paths", "saMkalpa", "starts", ["saṅkalp", "saṃkalp"], "", ["will", "intention", "resolve", "desire"]),
    ("kundalini", "kuṇḍalinī", "कुण्डलिनी", "The coiled energy said to rise in yoga.",
     "Practices & paths", "", "starts", ["kuṇḍalin"], "kundalini", []),
    ("mudra", "mudrā", "मुद्रा", "A seal; a hand gesture.",
     "Practices & paths", "mudrA", "starts", ["mudr"], "mudra", ["seal", "gesture", "sign"]),
    ("bandha", "bandha", "बन्ध", "A bond; a lock in yoga.",
     "Practices & paths", "banDa", "starts", ["bandh"], "bandha", ["bond", "fetter", "binding"]),
    ("upasana", "upāsanā", "उपासना", "Devoted worship; meditation on God.",
     "Practices & paths", "upAsana", "starts", ["upāsan"], "upasana", ["homage", "adoration", "worship", "meditation"]),
    ("gayatri", "gāyatrī", "गायत्री", "A Vedic meter; the verse to Savitr.",
     "Practices & paths", "gAyatrI", "starts", ["gāyatr"], "gayatri", ["verse", "metre"]),
    # Scriptures
    ("purana", "purāṇa", "पुराण", "Ancient lore; a class of sacred texts.",
     "Scriptures", "purARa", "starts", ["purāṇ"], "puranas", ["purāṇa", "sacred", "legend", "vyāsa"]),
    ("itihasa", "itihāsa", "इतिहास", "History; traditional accounts of the past, the epics.",
     "Scriptures", "itihAsa", "starts", ["itihās"], "itihasa", ["history", "legend"]),
    ("samhita", "saṃhitā", "संहिता", "A collection; the hymn collections of the Vedas.",
     "Scriptures", "saMhitA", "starts", ["saṃhit", "saṅhit"], "samhita", ["collection", "texts", "verses"]),
    ("sutra", "sūtra", "सूत्र", "A thread; an aphorism or rule.",
     "Scriptures", "sUtra", "starts", ["sūtr"], "sutra", ["thread", "aphorism", "rule"]),
    ("bhagavata", "bhāgavata", "भागवत", "A devotee of the Lord; the Bhagavata Purana.",
     "Scriptures", "BAgavata", "starts", ["bhāgavat"], "bhagavata-purana", ["viṣṇu", "kṛṣṇa", "purāṇa", "worshipper"]),
    # Figures
    ("muni", "muni", "मुनि", "A sage; a silent ascetic.",
     "Figures", "muni", "starts", ["muni", "munay", "munī"], "muni", ["sage", "ascetic"]),
    ("rishi", "ṛṣi", "ऋषि", "A seer; a composer of hymns.",
     "Figures", "fzi", "starts", ["ṛṣi", "ṛṣī", "ṛṣay"], "rishi", ["seer", "sage"]),
    ("rama", "rāma", "राम", "The hero of the Ramayana; an avatar of Vishnu.",
     "Figures", "rAma", "starts", ["rām"], "rama", ["daśaratha", "rāma", "raghu", "hero"]),
    ("sita", "sītā", "सीता", "The wife of Rama; the heroine of the Ramayana.",
     "Figures", "sItA", "starts", ["sīt"], "sita", ["rāma", "wife", "janaka", "furrow"]),
    ("hanuman", "hanumān", "हनुमान्", "The monkey god; a devoted servant of Rama.",
     "Figures", "hanumat", "starts", ["hanum", "hanūm"], "hanuman", ["monkey"]),
    ("ravana", "rāvaṇa", "रावण", "The demon king of Lanka who fought Rama.",
     "Figures", "rAvaRa", "starts", ["rāvaṇ"], "ravana", ["laṅkā", "demon"]),
    ("lakshmana", "lakṣmaṇa", "लक्ष्मण", "The brother and companion of Rama.",
     "Figures", "lakzmaRa", "starts", ["lakṣmaṇ"], "lakshmana", ["rāma", "brother", "daśaratha", "saumitri"]),
    ("valmiki", "vālmīki", "वाल्मीकि", "The sage said to have composed the Ramayana.",
     "Figures", "vAlmIki", "starts", ["vālmīk"], "valmiki", ["rāmāyaṇa"]),
    ("narada", "nārada", "नारद", "A divine sage and messenger among the gods.",
     "Figures", "nArada", "starts", ["nārad"], "narada", ["ṛṣi"]),
]


def fetch(url, timeout=120, retries=8):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    for attempt in range(retries):
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code not in (429, 502, 503) or attempt == retries - 1:
                raise
            wait = e.headers.get("Retry-After")
            try:
                wait = float(wait)
            except (TypeError, ValueError):
                wait = 0
            time.sleep(max(wait, 5 * (attempt + 1)))


def fold(s):
    """Fold IAST for search: strip diacritics and common English spellings."""
    import unicodedata
    s = unicodedata.normalize("NFD", s.lower())
    s = "".join(ch for ch in s if unicodedata.category(ch) != "Mn")
    for a, b in (("sh", "s"), ("ch", "c"), ("kh", "k"), ("gh", "g"), ("th", "t"), ("dh", "d"),
                 ("bh", "b"), ("ph", "p"), ("aa", "a"), ("ee", "i"), ("oo", "u")):
        s = s.replace(a, b)
    return s


# --------------------------------------------------------------------------- Wikipedia

def fetch_wikipedia(titles):
    out, missing = {}, []
    for i in range(0, len(titles), 20):
        batch = titles[i:i + 20]
        params = {
            "action": "query", "prop": "extracts|info", "exintro": "1", "explaintext": "1",
            "inprop": "url", "redirects": "1", "format": "json", "formatversion": "2",
            "titles": "|".join(batch),
        }
        data = json.loads(fetch(WIKI_API + "?" + urllib.parse.urlencode(params)))
        q = data.get("query", {})
        alias = {}
        for n in q.get("normalized", []):
            alias[n["from"]] = n["to"]
        for r in q.get("redirects", []):
            alias[r["from"]] = r["to"]
        pages = {p["title"]: p for p in q.get("pages", [])}
        for t in batch:
            t2 = t
            for _ in range(4):
                t2 = alias.get(t2, t2)
            p = pages.get(t2) or pages.get(t)
            if not p or p.get("missing") or not p.get("extract"):
                missing.append(t)
                continue
            out[t] = {
                "title": p["title"],
                "url": p.get("fullurl") or "https://en.wikipedia.org/wiki/" + urllib.parse.quote(p["title"].replace(" ", "_")),
                "extract": p["extract"],
            }
        time.sleep(1.0)
    return out, missing


def cut_text(text, limit):
    if len(text) <= limit:
        return text
    chunk = text[:limit]
    idx = max(chunk.rfind(". "), chunk.rfind("! "), chunk.rfind("? "))
    if idx > limit * 0.45:
        return chunk[:idx + 1]
    idx = chunk.rfind(" ")
    return chunk[:idx].rstrip(",;: ") + "\u2026"


def clean_extract(text, limit=1900):
    paras = [re.sub(r"\s+", " ", p).strip() for p in re.split(r"\n+", text) if p.strip()]
    out, total = [], 0
    for p in paras:
        room = limit - total
        if room < 120:
            break
        if len(p) <= room:
            out.append(p)
            total += len(p) + 2
        else:
            piece = cut_text(p, room)
            if piece:
                out.append(piece)
            break
    return "\n\n".join(out)


# --------------------------------------------------------------------------- Monier-Williams

SLP1 = {
    "a": "a", "A": "ā", "i": "i", "I": "ī", "u": "u", "U": "ū", "f": "ṛ", "F": "ṝ", "x": "ḷ", "X": "ḹ",
    "e": "e", "E": "ai", "o": "o", "O": "au", "M": "ṃ", "H": "ḥ",
    "k": "k", "K": "kh", "g": "g", "G": "gh", "N": "ṅ",
    "c": "c", "C": "ch", "j": "j", "J": "jh", "Y": "ñ",
    "w": "ṭ", "W": "ṭh", "q": "ḍ", "Q": "ḍh", "R": "ṇ",
    "t": "t", "T": "th", "d": "d", "D": "dh", "n": "n",
    "p": "p", "P": "ph", "b": "b", "B": "bh", "m": "m",
    "y": "y", "r": "r", "l": "l", "v": "v", "S": "ś", "z": "ṣ", "s": "s", "h": "h",
}


def slp1_to_iast(s):
    return "".join(SLP1.get(ch, ch) for ch in s if ch not in "/\\~")


def clean_mw_text(body):
    """Convert SLP1 in <s> tags, strip all other markup, keep IAST text as is."""
    parts, pos = [], 0
    for m in re.finditer(r"<s>(.*?)</s>", body, re.S):
        parts.append(("t", body[pos:m.start()]))
        parts.append(("s", m.group(1)))
        pos = m.end()
    parts.append(("t", body[pos:]))
    out = []
    for kind, txt in parts:
        if kind == "s":
            txt = re.sub(r"<[^>]+>", "", txt)
            out.append(re.sub(r"\s+", " ", slp1_to_iast(html.unescape(txt))).strip())
        else:
            txt = re.sub(r"<(pb|lb|lbinfo|info|srs|listinfo|hom)[^>]*>", " ", txt)
            txt = re.sub(r"<[^>]+>", "", txt)
            txt = html.unescape(txt)
            out.append(re.sub(r"\s+", " ", txt))
    res = "".join(out)
    res = re.sub(r"\s+", " ", res).strip()
    return res


def parse_mw():
    CACHE.mkdir(parents=True, exist_ok=True)
    path = CACHE / "mw.txt"
    if not path.exists() or path.stat().st_size < 10_000_000:
        print("Downloading Monier-Williams text (50 MB) ...")
        path.write_bytes(fetch(MW_URL, timeout=300))
    data = path.read_text(encoding="utf-8")
    recs = {}
    for m in re.finditer(r"<L>([^<]+)<pc>([^<]*)<k1>([^<]*)<k2>([^<]*)(.*?)<LEND>", data, re.S):
        lnum, pc, k1, k2, rest = m.groups()
        em = re.search(r"<e>([^\s<]+)", rest)
        hm = re.search(r"<h>([^\s<]+)", rest)
        e = em.group(1) if em else ""
        body = re.sub(r"^<h>[^\s<]+\s*", "", rest)
        body = re.sub(r"^<e>[^\s<]+\s*", "", body)
        recs.setdefault(k1, []).append({"lnum": lnum, "e": e, "h": hm.group(1) if hm else "", "body": body})
    return recs


def mw_lookup(recs, key):
    """Return cleaned senses for the main homonym group of a headword."""
    rows = recs.get(key)
    if not rows:
        return None
    groups, cur = [], None
    for r in rows:
        if re.fullmatch(r"\d+", r["e"]):
            cur = {"e": r["e"], "rows": [r]}
            groups.append(cur)
        elif cur is not None and re.fullmatch(re.escape(cur["e"]) + r"[A-Z]*", r["e"]):
            cur["rows"].append(r)
    if not groups:
        # headword whose main record is filed under another spelling (e.g. avidyA -> 1B)
        groups = [{"e": "", "rows": rows}]
    best, best_score = None, 0
    for g in groups:
        main_raw = g["rows"][0]["body"]
        if "<lex" not in main_raw:
            continue
        senses = []
        for r in g["rows"]:
            txt = clean_mw_text(r["body"])
            if "\u00a6" in txt:
                txt = txt.split("\u00a6", 1)[1].strip()
            txt = re.sub(r"^\d+\.\s*", "", txt).strip()
            if txt:
                senses.append(txt)
        if not senses:
            continue
        score = sum(len(s) for s in senses)
        if score > best_score:
            best, best_score = senses, score
    return best


def trim_sense(txt, limit=300):
    if len(txt) <= limit:
        return txt
    chunk = txt[:limit]
    idx = max(chunk.rfind(". "), chunk.rfind("; "), chunk.rfind(", "))
    if idx < limit * 0.5:
        idx = chunk.rfind(" ")
    return chunk[:idx].rstrip(" ,;:") + "\u2026"


def pick_senses(senses, hints, max_senses=4):
    chosen = []

    def add(s):
        s = re.sub(r"\s+", " ", s).strip()
        s = trim_sense(s)
        if s and s not in chosen:
            chosen.append(s)

    add(senses[0])
    if hints:
        for s in senses[1:]:
            if len(chosen) >= max_senses:
                break
            low = s.lower()
            if any(h.lower() in low for h in hints):
                add(s)
    for s in senses[1:]:
        if len(chosen) >= min(3, max_senses):
            break
        add(s)
    return chosen[:max_senses]


# --------------------------------------------------------------------------- occurrences

TOKEN_RE = re.compile(r"[a-zāīūṛṝḷḹṃḥṅñṭḍṇśṣ]+")


def gita_occurrences(terms):
    """Find Gita verses whose transliteration contains each term."""
    library = json.loads((DATA / "library.json").read_text(encoding="utf-8"))
    gita = next(t for t in library["texts"] if t["id"] == "bhagavad-gita")
    verses = []
    for sec in gita["sections"]:
        for p in sec["passages"]:
            if p.get("kind") == "heading" or not p.get("transliteration"):
                continue
            tokens = TOKEN_RE.findall(p["transliteration"].lower())
            label = p.get("label") or p["id"]
            try:
                ch, vs = label.split(".")
                order = (int(ch), int(vs))
            except Exception:
                order = (999, 0)
            verses.append({"s": sec["id"], "p": p["id"], "l": label, "o": order, "tokens": tokens})
    verses.sort(key=lambda v: v["o"])

    result = {}
    for t in terms:
        tid, mode, stems = t[0], t[6], t[7]
        if mode == "none" or not stems:
            result[tid] = (0, [])
            continue
        hits = []
        for v in verses:
            found = False
            for tok in v["tokens"]:
                for st in stems:
                    if tok.startswith(st) if mode == "starts" else st in tok:
                        found = True
                        break
                if found:
                    break
            if found:
                hits.append([v["s"], v["p"], v["l"]])
        result[tid] = (len(hits), hits[:40])
    return result


# --------------------------------------------------------------------------- main

def main():
    warnings = []

    # Encyclopedia
    wiki, missing = fetch_wikipedia([t[1] for t in ENCYCLOPEDIA])
    if missing:
        warnings.append("Wikipedia pages not found: " + ", ".join(missing))
    articles, enc_ids = [], set()
    for aid, wtitle, cat in ENCYCLOPEDIA:
        w = wiki.get(wtitle)
        if not w:
            continue
        text = clean_extract(w["extract"])
        if not text:
            continue
        enc_ids.add(aid)
        articles.append({
            "id": aid, "title": w["title"], "category": cat,
            "text": text, "url": w["url"],
        })
    encyclopedia = {
        "source": "Wikipedia, The Free Encyclopedia (en.wikipedia.org). Article introductions, trimmed; text available under CC BY-SA 4.0.",
        "license": "CC BY-SA 4.0",
        "licenseUrl": "https://creativecommons.org/licenses/by-sa/4.0/",
        "articles": articles,
    }

    # Lexicon
    recs = parse_mw()
    occ = gita_occurrences(TERMS)
    mw_missing, enc_missing, out_terms = [], [], []
    for t in TERMS:
        tid, term, deva, gloss, cat, mwkey, mode, stems, enc, hints = t
        senses = mw_lookup(recs, mwkey) if mwkey else None
        if mwkey and not senses:
            mw_missing.append("%s (%s)" % (tid, mwkey))
        if enc and enc not in enc_ids:
            enc_missing.append("%s -> %s" % (tid, enc))
            enc = None
        total, hits = occ.get(tid, (0, []))
        item = {
            "id": tid, "term": term, "deva": deva, "gloss": gloss, "cat": cat,
            "senses": pick_senses(senses, hints) if senses else [],
            "enc": enc or "",
            "occTotal": total,
            "occ": hits,
            "search": fold(term + " " + gloss + " " + deva),
        }
        out_terms.append(item)
    out_terms.sort(key=lambda x: fold(x["term"]).replace(" ", "").replace("-", ""))
    lexicon = {
        "source": "Meanings from Monier-Williams, A Sanskrit-English Dictionary (1899), digital text by Cologne Digital Sanskrit Dictionaries (CC BY-SA 4.0). Glosses written for Shruti.",
        "license": "CC BY-SA 4.0 (digital dictionary text); original dictionary public domain",
        "licenseUrl": "https://creativecommons.org/licenses/by-sa/4.0/",
        "terms": out_terms,
    }

    DATA.mkdir(parents=True, exist_ok=True)
    (DATA / "encyclopedia.json").write_text(
        json.dumps(encyclopedia, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    (DATA / "lexicon.json").write_text(
        json.dumps(lexicon, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    print("articles=%d  terms=%d" % (len(articles), len(out_terms)))
    print("encyclopedia.json: %.0f KB" % ((DATA / "encyclopedia.json").stat().st_size / 1024))
    print("lexicon.json: %.0f KB" % ((DATA / "lexicon.json").stat().st_size / 1024))
    with_senses = sum(1 for t in out_terms if t["senses"])
    with_occ = sum(1 for t in out_terms if t["occTotal"])
    print("terms with MW senses=%d, with Gita occurrences=%d" % (with_senses, with_occ))
    if mw_missing:
        warnings.append("MW headwords not found: " + ", ".join(mw_missing))
    if enc_missing:
        warnings.append("Lexicon links to missing articles: " + ", ".join(enc_missing))
    for w in warnings:
        print("WARN:", w)
    return 0


if __name__ == "__main__":
    sys.exit(main())
