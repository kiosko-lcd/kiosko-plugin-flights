/**
 * The towns of the routes in the user's language. The route data (VRS
 * standing data) names them in English only ("Rome", "Munich", "Seville"):
 * right in English, and in Spanish and German for most towns, which keep
 * their own name ("Málaga", "Bratislava"); wrong for the ones each language
 * calls its own way ("Roma", "Múnich", "Sevilla"), and foreign in Chinese.
 *
 * So: the towns flights over Spain and Europe go to and from most, and the
 * big ones beyond, in Spanish, German and Chinese (simplified and
 * traditional), written for this plugin from each language's usual
 * exonyms (MIT, with the rest of it). A town not here keeps the route
 * data's name: in Spanish and German that is almost always its own name,
 * and in Chinese a Latin name says more to a reader than an airport code.
 */
import { langOf } from './i18n.ts';

/** English name as the route data has it → [es, de, zh-Hans, zh-Hant]. */
const CITIES: Record<string, [string, string, string, string]> = {
  // Spain
  Madrid: ['Madrid', 'Madrid', '马德里', '馬德里'],
  Barcelona: ['Barcelona', 'Barcelona', '巴塞罗那', '巴塞隆納'],
  Valencia: ['Valencia', 'Valencia', '瓦伦西亚', '瓦倫西亞'],
  Malaga: ['Málaga', 'Málaga', '马拉加', '馬拉加'],
  Alicante: ['Alicante', 'Alicante', '阿利坎特', '阿利坎特'],
  Murcia: ['Murcia', 'Murcia', '穆尔西亚', '穆爾西亞'],
  Seville: ['Sevilla', 'Sevilla', '塞维利亚', '塞維亞'],
  Sevilla: ['Sevilla', 'Sevilla', '塞维利亚', '塞維亞'],
  Bilbao: ['Bilbao', 'Bilbao', '毕尔巴鄂', '畢爾包'],
  'Palma De Mallorca': ['Palma de Mallorca', 'Palma', '帕尔马', '帕爾馬'],
  Palma: ['Palma', 'Palma', '帕尔马', '帕爾馬'],
  Ibiza: ['Ibiza', 'Ibiza', '伊维萨', '伊維薩'],
  Menorca: ['Menorca', 'Menorca', '梅诺卡', '梅諾卡'],
  Mahon: ['Mahón', 'Mahón', '马翁', '馬翁'],
  Tenerife: ['Tenerife', 'Teneriffa', '特内里费', '特內里費'],
  'Gran Canaria': ['Gran Canaria', 'Gran Canaria', '大加那利', '大加納利'],
  'Las Palmas': ['Las Palmas', 'Las Palmas', '拉斯帕尔马斯', '拉斯帕爾馬斯'],
  Lanzarote: ['Lanzarote', 'Lanzarote', '兰萨罗特', '蘭薩羅特'],
  Fuerteventura: ['Fuerteventura', 'Fuerteventura', '富埃特文图拉', '富埃特文圖拉'],
  'Santiago de Compostela': ['Santiago de Compostela', 'Santiago de Compostela', '圣地亚哥-德孔波斯特拉', '聖地牙哥-德孔波斯特拉'],
  Granada: ['Granada', 'Granada', '格拉纳达', '格拉納達'],
  Zaragoza: ['Zaragoza', 'Saragossa', '萨拉戈萨', '薩拉戈薩'],
  Santander: ['Santander', 'Santander', '桑坦德', '桑坦德'],
  Vigo: ['Vigo', 'Vigo', '维戈', '維戈'],
  'A Coruna': ['A Coruña', 'A Coruña', '拉科鲁尼亚', '拉科魯尼亞'],
  Almeria: ['Almería', 'Almería', '阿尔梅里亚', '阿爾梅里亞'],
  Valladolid: ['Valladolid', 'Valladolid', '巴利亚多利德', '巴利亞多利德'],
  'San Sebastian': ['San Sebastián', 'San Sebastián', '圣塞瓦斯蒂安', '聖塞巴斯提安'],
  Girona: ['Girona', 'Girona', '赫罗纳', '赫羅納'],
  Reus: ['Reus', 'Reus', '雷乌斯', '雷烏斯'],
  // Europe
  London: ['Londres', 'London', '伦敦', '倫敦'],
  Manchester: ['Mánchester', 'Manchester', '曼彻斯特', '曼徹斯特'],
  Birmingham: ['Birmingham', 'Birmingham', '伯明翰', '伯明罕'],
  Bristol: ['Bristol', 'Bristol', '布里斯托尔', '布里斯托'],
  Liverpool: ['Liverpool', 'Liverpool', '利物浦', '利物浦'],
  Edinburgh: ['Edimburgo', 'Edinburgh', '爱丁堡', '愛丁堡'],
  Glasgow: ['Glasgow', 'Glasgow', '格拉斯哥', '格拉斯哥'],
  Dublin: ['Dublín', 'Dublin', '都柏林', '都柏林'],
  Paris: ['París', 'Paris', '巴黎', '巴黎'],
  Lyon: ['Lyon', 'Lyon', '里昂', '里昂'],
  Marseille: ['Marsella', 'Marseille', '马赛', '馬賽'],
  Nice: ['Niza', 'Nizza', '尼斯', '尼斯'],
  Toulouse: ['Toulouse', 'Toulouse', '图卢兹', '土魯斯'],
  Bordeaux: ['Burdeos', 'Bordeaux', '波尔多', '波爾多'],
  Nantes: ['Nantes', 'Nantes', '南特', '南特'],
  Brussels: ['Bruselas', 'Brüssel', '布鲁塞尔', '布魯塞爾'],
  Amsterdam: ['Ámsterdam', 'Amsterdam', '阿姆斯特丹', '阿姆斯特丹'],
  Eindhoven: ['Eindhoven', 'Eindhoven', '埃因霍温', '恩荷芬'],
  Rotterdam: ['Róterdam', 'Rotterdam', '鹿特丹', '鹿特丹'],
  Luxembourg: ['Luxemburgo', 'Luxemburg', '卢森堡', '盧森堡'],
  Frankfurt: ['Fráncfort', 'Frankfurt', '法兰克福', '法蘭克福'],
  Munich: ['Múnich', 'München', '慕尼黑', '慕尼黑'],
  Berlin: ['Berlín', 'Berlin', '柏林', '柏林'],
  Hamburg: ['Hamburgo', 'Hamburg', '汉堡', '漢堡'],
  Dusseldorf: ['Düsseldorf', 'Düsseldorf', '杜塞尔多夫', '杜塞道夫'],
  Cologne: ['Colonia', 'Köln', '科隆', '科隆'],
  Stuttgart: ['Stuttgart', 'Stuttgart', '斯图加特', '斯圖加特'],
  Nuremberg: ['Núremberg', 'Nürnberg', '纽伦堡', '紐倫堡'],
  Hanover: ['Hannover', 'Hannover', '汉诺威', '漢諾威'],
  Zurich: ['Zúrich', 'Zürich', '苏黎世', '蘇黎世'],
  Geneva: ['Ginebra', 'Genf', '日内瓦', '日內瓦'],
  Basel: ['Basilea', 'Basel', '巴塞尔', '巴塞爾'],
  Vienna: ['Viena', 'Wien', '维也纳', '維也納'],
  Prague: ['Praga', 'Prag', '布拉格', '布拉格'],
  Warsaw: ['Varsovia', 'Warschau', '华沙', '華沙'],
  Krakow: ['Cracovia', 'Krakau', '克拉科夫', '克拉科夫'],
  Budapest: ['Budapest', 'Budapest', '布达佩斯', '布達佩斯'],
  Bratislava: ['Bratislava', 'Bratislava', '布拉迪斯拉发', '布拉提斯拉瓦'],
  Bucharest: ['Bucarest', 'Bukarest', '布加勒斯特', '布加勒斯特'],
  Sofia: ['Sofía', 'Sofia', '索非亚', '索菲亞'],
  Athens: ['Atenas', 'Athen', '雅典', '雅典'],
  Rome: ['Roma', 'Rom', '罗马', '羅馬'],
  Milan: ['Milán', 'Mailand', '米兰', '米蘭'],
  Venice: ['Venecia', 'Venedig', '威尼斯', '威尼斯'],
  Naples: ['Nápoles', 'Neapel', '那不勒斯', '拿坡里'],
  Florence: ['Florencia', 'Florenz', '佛罗伦萨', '佛羅倫斯'],
  Bologna: ['Bolonia', 'Bologna', '博洛尼亚', '波隆那'],
  Turin: ['Turín', 'Turin', '都灵', '杜林'],
  Pisa: ['Pisa', 'Pisa', '比萨', '比薩'],
  Bergamo: ['Bérgamo', 'Bergamo', '贝加莫', '貝加莫'],
  Bari: ['Bari', 'Bari', '巴里', '巴里'],
  Catania: ['Catania', 'Catania', '卡塔尼亚', '卡塔尼亞'],
  Palermo: ['Palermo', 'Palermo', '巴勒莫', '巴勒莫'],
  Lisbon: ['Lisboa', 'Lissabon', '里斯本', '里斯本'],
  Porto: ['Oporto', 'Porto', '波尔图', '波爾圖'],
  Faro: ['Faro', 'Faro', '法鲁', '法魯'],
  Funchal: ['Funchal', 'Funchal', '丰沙尔', '豐沙爾'],
  Copenhagen: ['Copenhague', 'Kopenhagen', '哥本哈根', '哥本哈根'],
  Stockholm: ['Estocolmo', 'Stockholm', '斯德哥尔摩', '斯德哥爾摩'],
  Oslo: ['Oslo', 'Oslo', '奥斯陆', '奧斯陸'],
  Helsinki: ['Helsinki', 'Helsinki', '赫尔辛基', '赫爾辛基'],
  Riga: ['Riga', 'Riga', '里加', '里加'],
  Vilnius: ['Vilna', 'Vilnius', '维尔纽斯', '維爾紐斯'],
  Tallinn: ['Tallin', 'Tallinn', '塔林', '塔林'],
  Istanbul: ['Estambul', 'Istanbul', '伊斯坦布尔', '伊斯坦堡'],
  Moscow: ['Moscú', 'Moskau', '莫斯科', '莫斯科'],
  Malta: ['Malta', 'Malta', '马耳他', '馬爾他'],
  Luqa: ['Malta', 'Malta', '马耳他', '馬爾他'],
  // Africa, the Middle East, beyond
  Marrakech: ['Marrakech', 'Marrakesch', '马拉喀什', '馬拉喀什'],
  Casablanca: ['Casablanca', 'Casablanca', '卡萨布兰卡', '卡薩布蘭卡'],
  Tangier: ['Tánger', 'Tanger', '丹吉尔', '丹吉爾'],
  Algiers: ['Argel', 'Algier', '阿尔及尔', '阿爾及爾'],
  Oran: ['Orán', 'Oran', '奥兰', '奧蘭'],
  Tunis: ['Túnez', 'Tunis', '突尼斯', '突尼斯'],
  Cairo: ['El Cairo', 'Kairo', '开罗', '開羅'],
  'Tel Aviv': ['Tel Aviv', 'Tel Aviv', '特拉维夫', '特拉維夫'],
  Dubai: ['Dubái', 'Dubai', '迪拜', '杜拜'],
  Doha: ['Doha', 'Doha', '多哈', '多哈'],
  'Abu Dhabi': ['Abu Dabi', 'Abu Dhabi', '阿布扎比', '阿布達比'],
  'New York': ['Nueva York', 'New York', '纽约', '紐約'],
  Miami: ['Miami', 'Miami', '迈阿密', '邁阿密'],
  Bogota: ['Bogotá', 'Bogotá', '波哥大', '波哥大'],
  'Mexico City': ['Ciudad de México', 'Mexiko-Stadt', '墨西哥城', '墨西哥城'],
  'Buenos Aires': ['Buenos Aires', 'Buenos Aires', '布宜诺斯艾利斯', '布宜諾斯艾利斯'],
  'Sao Paulo': ['São Paulo', 'São Paulo', '圣保罗', '聖保羅'],
  Lima: ['Lima', 'Lima', '利马', '利馬'],
  Havana: ['La Habana', 'Havanna', '哈瓦那', '哈瓦那'],
  Beijing: ['Pekín', 'Peking', '北京', '北京'],
  Shanghai: ['Shanghái', 'Shanghai', '上海', '上海'],
  'Hong Kong': ['Hong Kong', 'Hongkong', '香港', '香港'],
  Taipei: ['Taipéi', 'Taipeh', '台北', '臺北'],
  Tokyo: ['Tokio', 'Tokio', '东京', '東京'],
};

/** The route data sometimes writes a town in its own language ("Nürnberg", "München"): the same row. */
const ALIASES: Record<string, string> = {
  Nurnberg: 'Nuremberg', Munchen: 'Munich', Koln: 'Cologne', Wien: 'Vienna', Praha: 'Prague', Warszawa: 'Warsaw', Krakow: 'Krakow', Krakau: 'Krakow',
  Roma: 'Rome', Milano: 'Milan', Venezia: 'Venice', Napoli: 'Naples', Firenze: 'Florence', Torino: 'Turin',
  Lisboa: 'Lisbon', Bruxelles: 'Brussels', Brussel: 'Brussels', Geneve: 'Geneva', Bucuresti: 'Bucharest', Athina: 'Athens',
  Kobenhavn: 'Copenhagen', Hannover: 'Hanover', 'Frankfurt am Main': 'Frankfurt', 'Frankfurt Main': 'Frankfurt', Moskva: 'Moscow',
};

/** Accents and case away, for matching what the route data writes ("Málaga", "Malaga", "MALAGA"). */
const keyOf = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const BY_KEY = new Map(Object.entries(CITIES).map(([en, names]) => [keyOf(en), names]));
for (const [alias, en] of Object.entries(ALIASES)) BY_KEY.set(keyOf(alias), CITIES[en]!);
const COLUMN: Record<string, number> = { es: 0, de: 1, 'zh-Hans': 2, 'zh-Hant': 3 };

/** A town of the route data in the user's language; its own name when the table hasn't it. */
export function cityName(city: string, locale: string): string {
  const col = COLUMN[langOf(locale)];
  if (col === undefined) return city;
  return BY_KEY.get(keyOf(city))?.[col] ?? city;
}
