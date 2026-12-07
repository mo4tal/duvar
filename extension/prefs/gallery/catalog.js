// Curated, metadata-based 200-topic catalogue (100 General + 100 Sensitive).
// Never infers image safety from pixels.

export const GENERAL_GROUPS = [
    'Doğa',
    'Yeryüzü',
    'Mevsimler ve gökyüzü',
    'Uzay',
    'Canlılar',
    'Şehir ve mimari',
    'Ulaşım ve teknoloji',
    'Soyut ve tasarım',
    'Sanat',
    'Kültür ve yaşam',
];

export const SENSITIVE_GROUPS = [
    'Portre ve kompozisyon',
    'İç giyim',
    'Kıyafet',
    'Renk ve malzeme',
    'Poz',
    'Kadraj',
    'Mekân',
    'Işık',
    'Sanat biçimi',
    'Saç',
];

const GENERAL_RAW = `Manzara|landscape,landscapes,scenery
Dağlar|mountain,mountains,alps
Ormanlar|forest,forests,woodland
Göller|lake,lakes
Nehirler|river,rivers,stream
Şelaleler|waterfall,waterfalls
Denizler|sea,ocean,seascape
Plajlar|beach,beaches,coast
Adalar|island,islands
Çöller|desert,dunes
Kanyonlar|canyon,canyons
Mağaralar|cave,caves
Volkanlar|volcano,volcanoes
Buzullar|glacier,glaciers,iceberg
Kar manzaraları|snow,snowy,winter
Yağmurlu manzaralar|rain,rainy
Sisli manzaralar|fog,mist,foggy
Tropik doğa|tropical,jungle,rainforest
Çayırlar|meadow,grassland,grass
Tarlalar|field,fields,farmland
İlkbahar|spring,blossom
Yaz|summer
Sonbahar|autumn,fall foliage
Kış|winter,frost
Gün doğumu|sunrise,dawn
Gün batımı|sunset,dusk
Gece|night,nightscape
Yıldızlı gökyüzü|starry sky,night sky
Bulutlar|cloud,clouds,cloudscape
Fırtınalar|storm,lightning,thunderstorm
Uzay|space,astronomy
Bulutsular|nebula,nebulae
Galaksiler|galaxy,galaxies
Gezegenler|planet,planets
Ay|moon,lunar
Güneş|sun,solar
Dünya|earth,earth observation
Samanyolu|milky way
Uzay araçları|spacecraft,spaceship,rocket
Aurora|aurora,northern lights
Kuşlar|bird,birds
Kedigiller|cat,cats,feline
Köpekler|dog,dogs,canine
Yaban hayatı|wildlife,wild animals
Deniz canlıları|marine life,fish,underwater
Böcekler|insect,insects,butterfly
Çiçekler|flower,flowers,floral
Ağaçlar|tree,trees
Botanik|plant,plants,botanical
Makro fotoğraf|macro,close up
Şehir silüeti|cityscape,skyline
Gökdelenler|skyscraper,skyscrapers
Tarihi şehirler|old town,historic city
Mimari|architecture,building,buildings
Kaleler|castle,castles
Köprüler|bridge,bridges
Sokaklar|street,streets
İç mekânlar|interior,interiors
Tapınaklar|temple,temples
Endüstriyel yapılar|industrial,factory
Otomobiller|car,cars,automobile
Motosikletler|motorcycle,motorbike
Trenler|train,railway,railroad
Uçaklar|aircraft,airplane,aviation
Gemiler|ship,ships,sailboat
Bisikletler|bicycle,cycling
Uzay teknolojisi|space technology,satellite
Bilgisayarlar|computer,computers
Robotlar|robot,robots
Mekanik ayrıntılar|mechanical,machinery
Soyut|abstract,abstraction
Minimalizm|minimalism,minimalist,minimal
Geometri|geometric,geometry
Fraktallar|fractal,fractals
Dokular|texture,textures
Desenler|pattern,patterns
Tipografi|typography,lettering
Siyah beyaz|black and white,monochrome
Neon|neon,cyberpunk
Koyu palet|dark,low key
Yağlı boya|oil painting,oil on canvas
Suluboya|watercolor,watercolour
Empresyonizm|impressionism,impressionist
Japon baskıları|ukiyo e,japanese print,woodblock
Dijital sanat|digital art,digital painting
İllüstrasyon|illustration,illustrations
Fantastik sanat|fantasy,fantasy art
Bilimkurgu|science fiction,sci fi
Anime manzaraları|anime scenery,anime landscape
Piksel sanatı|pixel art
Sürrealizm|surrealism,surreal
Retro|retro,vintage
Sinema|cinema,movie,film
Oyunlar|game,gaming,video game
Müzik|music,instrument
Portreler|portrait,portraits
Natürmort|still life
Yiyecekler|food,fruit
Spor|sport,sports
Sualtı manzarası|underwater,coral reef`;

const SENSITIVE_RAW = `Sanatsal nü|artistic nude,nude art,nude,fine art nude
Yetişkin kadın portresi|woman,female portrait,mature female,adult woman,model
Yetişkin erkek portresi|male portrait,mature male,adult man
Glamour|glamour,glamor,model,fashion model
Boudoir|boudoir,intimate portrait
Yetişkin çift portresi|couple,adult couple
Tek kişi|solo
İki kişi|duo,2girls,2boys
Grup kompozisyonu|group,multiple girls,multiple boys
Olgun yetişkinler|mature,mature female,mature male
İç çamaşırı|lingerie,underwear
Dantelli kıyafet|lace,lace trim
Korse|corset,corset lingerie
Jartiyer|garter,garter belt
Çoraplar|stockings,thighhighs
File çorap|fishnet stockings,fishnets
Bodysuit|bodysuit
Babydoll|babydoll,negligee
Saten gecelik|nightgown,satin
İpek kıyafet|silk,silk robe
Bikini|bikini,swimwear
Tek parça mayo|one piece swimsuit,swimsuit
Plaj kıyafeti|beachwear,sarong
Spor sütyeni|sports bra
Crop üst|crop top
Açık omuz|off shoulder,bare shoulders
Sırtı açık kıyafet|backless outfit,backless dress
Dekolteli kıyafet|cleavage,low cut
Transparan kıyafet|see through,transparent clothing
Bol gömlek|oversized shirt,open shirt
Siyah kıyafet|black lingerie,black underwear,black dress
Beyaz kıyafet|white lingerie,white underwear,white dress
Kırmızı kıyafet|red lingerie,red underwear,red dress
Mor kıyafet|purple lingerie,purple underwear
Mavi kıyafet|blue lingerie,blue underwear
Pembe kıyafet|pink lingerie,pink underwear
Deri kıyafet|leather,leather outfit
Lateks kıyafet|latex,latex bodysuit
Kadife kıyafet|velvet
Islak kıyafet|wet clothes,wet shirt
Ayakta poz|standing
Oturarak poz|sitting
Uzanarak poz|lying,reclining
Yandan görünüm|profile,from side
Arkadan görünüm|from behind,back view
Önden görünüm|front view,from front
Omuz üzerinden bakış|looking back,over shoulder
Kameraya bakış|looking at viewer
Gözleri kapalı|closed eyes
Dans pozu|dancing,dance
Tam boy|full body
Belden yukarı|upper body
Yakın portre|close up,portrait
Dikey kompozisyon|portrait orientation,vertical
Yatay kompozisyon|landscape orientation,horizontal
Simetrik kompozisyon|symmetry,symmetrical
Silüet|silhouette
Yansıma|reflection,mirror
Detay kompozisyonu|detail,closeup
Geniş kadraj|wide shot
Stüdyo|studio,studio lighting
Yatak odası|bedroom
Pencere kenarı|window,by window
Balkon|balcony
Terasta|terrace,rooftop
Bahçe|garden
Plaj ortamı|beach
Havuz|pool,swimming pool
Hamam ve spa|bath,spa
Duş ortamı|shower
Doğal ışık|natural light,daylight
Gün batımı ışığı|sunset,golden hour
Loş ışık|dim lighting,low light
Mum ışığı|candlelight,candle
Neon ışık|neon,neon lights
Karşı ışık|backlighting,backlit
Yumuşak ışık|soft lighting,soft light
Sert ışık|hard lighting,dramatic lighting
Renkli ışık|colored lighting,colored light
Siyah beyaz çekim|monochrome,black and white
Fotoğraf|photography,photo,realistic,photorealistic,real
Dijital resim|digital art,digital painting
Anime çizimi|anime,anime style
Yağlı boya stili|oil painting,oil on canvas
Suluboya stili|watercolor,watercolour
Eskiz|sketch,pencil drawing
Çizgi sanatı|lineart,line art
3B render|3d,3d render
Retro pin-up|pinup,pin up
Gotik stil|gothic,goth
Uzun saç|long hair
Kısa saç|short hair
Kıvırcık saç|curly hair
Örgülü saç|braid,braided hair
At kuyruğu|ponytail
Sarı saç|blonde hair
Siyah saç|black hair
Kızıl saç|red hair
Kahverengi saç|brown hair
Beyaz ve gümüş saç|white hair,silver hair`;

function words(s) {
    return String(s ?? '')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim()
        .replace(/\s+/g, ' ');
}

function buildTopics(sensitive) {
    const raw = sensitive ? SENSITIVE_RAW : GENERAL_RAW;
    const prefix = sensitive ? 's' : 'g';
    return raw.split('\n').map((line, i) => {
        const sep = line.indexOf('|');
        const title = line.slice(0, sep);
        const aliases = line.slice(sep + 1).split(',');
        return {
            id: `${prefix}${String(i).padStart(3, '0')}`,
            title,
            aliases,
            matchKeys: aliases.map(a => ` ${words(a)} `),
            sensitive,
            group: Math.floor(i / 10),
        };
    });
}

const GENERAL_TOPICS = buildTopics(false);
const SENSITIVE_TOPICS = buildTopics(true);
const GENERAL_IDS = new Set(GENERAL_TOPICS.map(t => t.id));
const SENSITIVE_IDS = new Set(SENSITIVE_TOPICS.map(t => t.id));
const TOPIC_BY_ID = new Map([...GENERAL_TOPICS, ...SENSITIVE_TOPICS].map(t => [t.id, t]));

export function allTopics(sensitive) {
    return sensitive ? SENSITIVE_TOPICS : GENERAL_TOPICS;
}

export function topicById(id) {
    return TOPIC_BY_ID.get(id) ?? null;
}

export function isValidTopicId(id, sensitive) {
    return sensitive ? SENSITIVE_IDS.has(id) : GENERAL_IDS.has(id);
}

export function topicSearchKey(value) {
    return String(value ?? '')
        .toLowerCase()
        .replace(/\u0307/g, '')
        .replace(/[ıİ]/g, 'i')
        .replace(/ğ/g, 'g')
        .replace(/ü/g, 'u')
        .replace(/ş/g, 's')
        .replace(/ö/g, 'o')
        .replace(/ç/g, 'c')
        .replace(/_/g, ' ')
        .trim()
        .replace(/\s+/g, ' ');
}

/**
 * Extracts primary English server-query terms from selected topics so remote APIs
 * receive actual topic search terms instead of fetching unrelated pages and dropping them.
 */
export function selectedTopicQueryTerms(policy, maxTerms = 3) {
    if (!policy) return [];
    const wantSensitive = Boolean(policy.adult || policy.sketchy);
    const wantGeneral = Boolean(policy.safe || policy.unknown);
    const ids = [];
    if (wantSensitive && Array.isArray(policy.sensitive_topics))
        ids.push(...policy.sensitive_topics);
    if (wantGeneral && Array.isArray(policy.general_topics))
        ids.push(...policy.general_topics);
    const out = [];
    const seen = new Set();
    for (const id of ids) {
        const tp = TOPIC_BY_ID.get(id);
        const primary = tp?.aliases?.[0]?.trim();
        if (primary && !seen.has(primary)) {
            seen.add(primary);
            out.push(primary);
            if (out.length >= maxTerms) break;
        }
    }
    return out;
}

function itemSearchHaystack(item) {
    const parts = [item.title || ''];
    if (Array.isArray(item.tags))
        parts.push(...item.tags);
    // Include semantic/bilingual inferred tokens for SFW & local files (never bypasses sensitive verification)
    const adult = item.rating === 'adult' || item.rating === 'sketchy';
    if (!adult && Array.isArray(item._meta?.tokenList))
        parts.push(...item._meta.tokenList);
    return ` ${words(parts.join(' '))} `;
}

export function matchedTopics(item) {
    const adult = item.rating === 'adult' || item.rating === 'sketchy';
    const text = itemSearchHaystack(item);
    return allTopics(adult).filter(t => t.matchKeys.some(k => text.includes(k)));
}

export function catalogAccepts(generalSelected, sensitiveSelected, item) {
    const adult = item.rating === 'adult' || item.rating === 'sketchy';
    const selected = adult ? sensitiveSelected : generalSelected;
    if (!selected || selected.length === 0)
        return true;
    const selSet = new Set(selected);
    const text = itemSearchHaystack(item);
    return allTopics(adult).some(t => selSet.has(t.id) && t.matchKeys.some(k => text.includes(k)));
}
