// Whisper's small model often misspells place names: Lyon as "Leon", Brno as "Bruno".
// Listening again with a few likely cities as a hint fixes most of them. The hint can
// also turn a person called Leon into Lyon, so only cities in a travel or weather
// request are taken from the second hearing.

import { HEARD } from "./heard.js";

const plain = (s) => s.normalize("NFD").replace(/\p{M}/gu, "").replace(/ł/g, "l").replace(/Ł/g, "L").replace(/ø/g, "o").toLowerCase();

// A rough phonetic spelling: similar consonants share a letter.
function soundOf(s) {
  return plain(s).replace(/[^a-z]/g, "")
    .replace(/c(?=[eiy])/g, "s").replace(/sch|sh|ch|zh|j/g, "x").replace(/ph|gh/g, "f").replace(/th/g, "t").replace(/ck|q|c/g, "k")
    .replace(/z/g, "s").replace(/w/g, "v").replace(/y/g, "i").replace(/ee|ea/g, "i").replace(/oo|ou/g, "u")
    .replace(/(.)\1+/g, "$1");
}

// City, or City=how an English speaker's version sounds when the spelling hides it.
const CITIES = `Aachen=ahken,Aarhus=orhoos,Aberdeen,Abu Dhabi,Accra,Adelaide,Agadir,Agra,Aix-en-Provence,Ajaccio=ajaksio,Albuquerque=albakerkee,Alexandria,Algiers=aljeers,Alicante,Almaty,Amman,Amsterdam,Anchorage,Ankara,Ann Arbor,Annecy=ansee,Antalya,Antwerp,Asheville,Aspen,Assisi,Athens,Atlanta,Auckland=orkland,Austin,Avignon=avinyon,Baku,Bali,Baltimore,Bangalore,Bangkok,Barcelona,Bari,Basel=bahzel,Bath,Beijing,Beirut=bayroot,Belfast,Belgrade,Bergamo,Bergen,Berlin,Bern,Biarritz,Bilbao,Birmingham,Bogotá,Boise=boysee,Bologna=bolonya,Bonn,Bordeaux=bordo,Boston,Boulder,Bournemouth,Braga,Brasov,Bratislava,Breda,Bremen,Brest,Brighton,Brisbane,Bristol,Brno=berno,Bruges=broozh,Brussels,Bucharest=bookarest,Budapest,Buenos Aires=bwaynos airays,Buffalo,Burgos,Busan,Caen=kon,Cagliari=kalyari,Cairo,Calgary,Cali,Cambridge,Canberra,Cancún,Cannes=kan,Cape Town,Caracas,Cardiff,Cartagena,Casablanca,Catania,Charleston,Charlotte,Chengdu,Chennai,Chiang Mai,Chicago,Cincinnati,Cleveland,Cluj,Cologne=kalone,Colombo,Columbus,Como,Copenhagen,Corfu,Cork,Cusco=koosko,Cádiz=kadith,Córdoba,Dakar,Dallas,Damascus,Darwin,Delft,Delhi,Denver,Derby=darby,Detroit,Dijon=deezhon,Doha,Dortmund,Dover,Dresden,Dubai,Dublin,Dubrovnik,Durban,Durham,Düsseldorf,Edinburgh=edinbura,Eindhoven,Erfurt,Essen,Exeter,Fargo,Faro,Fez,Florence,Frankfurt,Freiburg,Fukuoka,Galway,Gdańsk,Geneva,Genoa,Ghent,Gibraltar,Girona,Glasgow,Goa,Gothenburg,Granada,Graz,Grenoble,Guadalajara=gwadalahara,Guatemala City,Halifax,Hamburg,Hanoi,Hanover,Havana,Helsinki,Heraklion,Hiroshima,Ho Chi Minh City,Hong Kong,Honolulu,Houston=hyooston,Hull,Ibiza,Indianapolis,Innsbruck,Istanbul,Ithaca,Izmir,Jacksonville,Jaipur,Jakarta,Jeddah,Jerusalem,Johannesburg,Kansas City,Karachi,Kassel,Kathmandu,Katowice=katoveetsa,Key West,Kiel=keel,Kigali,Kingston,Kobe,Kolkata,Kotor,Košice=kosheetsa,Kraków,Kuala Lumpur,Kyiv=keev,Kyoto,La Paz,Lagos,Lahore,Las Palmas,Las Vegas,Lausanne=lozan,Lecce=leche,Leeds,Leicester=lester,Leiden,Leipzig=lipesig,Leuven=loovan,Lille=leel,Lima=leema,Limerick,Linz,Lisbon,Liverpool,Livorno,Liège=leeyezh,Ljubljana=lyoobleeana,London,Los Angeles,Lourdes=loord,Lucca,Lucerne=loosern,Lugano,Luxembourg,Lviv,Lyon=leeon,Madeira,Madrid,Mainz=mines,Malmö,Manchester,Manila,Marrakesh,Marseille=marsilas,Matera,Medellín=medayeen,Melbourne,Memphis,Metz,Mexico City,Miami,Milan,Milwaukee,Minneapolis,Modena,Monaco,Monterrey,Montevideo,Montpellier=monpelyay,Montreal,Moscow,Mumbai,Munich,Murcia,Mykonos,Málaga,Mérida,Nairobi,Nancy,Nantes=nont,Naples,Nara,Nashville,New Orleans,New York,Newcastle,Nice=nees,Nikko,Nottingham,Nuremberg,Nîmes=neem,Oaxaca=wahaka,Odesa,Oklahoma City,Olbia,Omaha,Oporto,Orlando,Osaka,Oslo,Ostend,Ottawa,Oxford,Palermo,Palma,Panama City,Paris,Parma,Pau=poe,Perpignan=perpinyon,Perth,Perugia=peroojia,Pescara,Philadelphia,Phoenix,Phuket=pooket,Pisa,Pittsburgh,Plovdiv,Podgorica=podgoreetsa,Portland,Porto,Poznań=pozna,Prague=prahg,Pristina,Puebla,Pula,Pune=poona,Quebec,Quito=keeto,Rabat,Raleigh=rawlee,Ravello,Ravenna,Reading=redding,Reims=rance,Rennes=ren,Reno,Reykjavik=raykyavik,Rhodes,Riga,Rimini,Rio de Janeiro,Riyadh,Rome,Rostock,Rotterdam,Rouen=rooon,Sacramento,Saigon,Salem,Salt Lake City,Salvador,Salzburg,San Antonio,San Diego,San Francisco,San José,San Juan,San Sebastián,Santiago,Santorini,Sapporo,Sarajevo=sarayevo,Savannah,Seattle,Seoul=sole,Seville,Shanghai,Sheffield,Shenzhen,Siena,Singapore,Sintra,Skopje=skopya,Sofia,Southampton,Split,St. Louis=saint loois,Stavanger,Stockholm,Strasbourg,Stuttgart,Sydney,São Paulo=sow powlo,Taipei,Tallinn,Tampa,Tangier=tanjeer,Tartu,Tbilisi,Tehran,Tel Aviv,Tenerife,The Hague=the hayg,Thessaloniki,Tirana,Tokyo,Toronto,Toulon=toolon,Toulouse=tooloose,Tours=toor,Trieste,Tromsø=tromsa,Trondheim,Tucson=tooson,Tulsa,Tulum,Tunis,Turin,Turku,Ubud,Ulm,Utrecht,Valencia,Valletta,Vancouver,Varna,Venice,Verona,Vienna,Vigo,Vilnius,Warsaw,Washington,Wellington,Winnipeg,Wrocław=rokla,York,Zadar,Zagreb,Zaragoza,Zurich,Łódź=wooj,Chester,Medina`
  .split(",").map((entry) => { const [name, sound = name] = entry.split("="); return { name, sound: soundOf(sound), spelling: soundOf(name) }; });
for (const city of CITIES) {
  city.heard = (HEARD[city.name] ?? "").split(", ").filter(Boolean).map(soundOf);
}

// More real places. They are never suggested, but stay as they are when heard, because
// the correction would take some for a city: Tauranga for Tirana.
const TOWNS = `Lismore,Leuca,Dhaka,Kota,Hyderabad,Karachi,Lahore,Nagpur,Pune,Surat,Kanpur,Lucknow,Indore,Mysore,Kandy,Colombo,Male,Medan,Bandung,Cebu,Davao,Hue,Vientiane,Yangon,Mandalay,Wuhan,Xiamen,Harbin,Dalian,Qingdao,Suzhou,Daegu,Incheon,Nagoya,Kobe,Sendai,Kanazawa,Riyadh,Medina,Mecca,Muscat,Doha,Kuwait City,Manama,Basra,Mosul,Aleppo,Tabriz,Shiraz,Isfahan,Kabul,Tashkent,Samarkand,Bishkek,Baku,Yerevan,Luanda,Harare,Lusaka,Kampala,Kigali,Abuja,Kano,Ibadan,Kumasi,Bamako,Niamey,Freetown,Monrovia,Conakry,Lomé,Cotonou,Douala,Libreville,Kinshasa,Windhoek,Gaborone,Maputo,Antananarivo,Akron,Albany,Albi,Almería,Amarillo,Amiens,Ancona,Angers,Antibes,Appleton,Arezzo,Arles,Augsburg,Badajoz,Bakersfield,Bangor,Bayonne,Beaune,Bellingham,Bendigo,Bergerac,Besançon,Béziers,Bilbao,Billings,Biloxi,Birmingham,Bismarck,Blackpool,Blois,Bloomington,Bolton,Bolzano,Bradford,Brescia,Brest,Brighton,Brindisi,Burlington,Cáceres,Cádiz,Caen,Cahors,Calais,Calgary,Cambridge,Canberra,Canterbury,Carcassonne,Cardiff,Carlisle,Caserta,Chattanooga,Chelmsford,Cheltenham,Chemnitz,Chichester,Christchurch,Cincinnati,Cleveland,Coimbra,Colchester,Colmar,Columbus,Coventry,Cremona,Cuenca,Darlington,Davenport,Daytona,Deauville,Dijon,Doncaster,Dortmund,Dunedin,Dunkirk,Durango,Eastbourne,Eindhoven,El Paso,Elche,Erfurt,Erie,Eugene,Évora,Falmouth,Faro,Fayetteville,Ferrara,Flagstaff,Flint,Foggia,Folkestone,Freiburg,Fremantle,Fresno,Galveston,Geelong,Ghent,Gijón,Gloucester,Grenoble,Greensboro,Grimsby,Groningen,Guildford,Hamilton,Hartford,Harrogate,Hastings,Hereford,Hobart,Hythe,Ipswich,Jackson,Jena,Jerez,Kassel,Keswick,Key West,Knoxville,La Rochelle,Lafayette,Lancaster,Lansing,Laredo,Launceston,Le Havre,Le Mans,Leiden,Leipzig,Lerida,Lexington,Limoges,Lincoln,Linz,Livorno,Logroño,Lorient,Lubbock,Lübeck,Lucerne,Madison,Magdeburg,Maidstone,Malden,Mannheim,Mantua,Marbella,Marfa,Margate,Mendoza,Messina,Metz,Moab,Mobile,Modesto,Monaco,Monterey,Mulhouse,Münster,Murcia,Nancy,Napier,Nelson,Newcastle,Newport,Norfolk,Northampton,Norwich,Novara,Oakland,Oban,Odense,Olympia,Omaha,Orléans,Oviedo,Oxford,Paderborn,Padua,Pamplona,Pasadena,Pau,Pensacola,Penzance,Peoria,Perpignan,Pesaro,Peterborough,Piacenza,Plymouth,Poitiers,Portsmouth,Potsdam,Preston,Providence,Quimper,Ravenna,Reading,Regensburg,Reims,Rennes,Reno,Rimini,Roanoke,Rochester,Rockford,Rostock,Rotorua,Saint-Malo,Salamanca,Salerno,Salford,Salisbury,Santander,Santa Barbara,Santa Cruz,Santa Fe,Savannah,Scarborough,Scranton,Sedona,Segovia,Shrewsbury,Southampton,Spokane,Springfield,Stavanger,Stockport,Stockton,Stratford,Sunderland,Swansea,Swindon,Syracuse,Tacoma,Tallahassee,Tampere,Taranto,Tarragona,Taunton,Tauranga,Telluride,Toledo,Topeka,Torquay,Townsville,Trento,Treviso,Trier,Trondheim,Troyes,Truro,Udine,Ulm,Uppsala,Valence,Vannes,Verdun,Vicenza,Vichy,Viterbo,Waco,Wakefield,Warwick,Wellington,Weymouth,Whistler,Whitby,Wichita,Wigan,Winchester,Wolverhampton,Worcester,Wuppertal,Würzburg,Zwolle`.split(",");

// Countries and regions are real places too: Oman is not a way to say Amman.
const REGIONS = `Alabama,Alaska,Arizona,Arkansas,California,Colorado,Connecticut,Delaware,Florida,Georgia,Hawaii,Idaho,Illinois,Indiana,Iowa,Kansas,Kentucky,Louisiana,Maine,Maryland,Massachusetts,Michigan,Minnesota,Mississippi,Missouri,Montana,Nebraska,Nevada,New Hampshire,New Jersey,New Mexico,North Carolina,North Dakota,Ohio,Oklahoma,Oregon,Pennsylvania,Rhode Island,South Carolina,South Dakota,Tennessee,Texas,Utah,Vermont,Virginia,West Virginia,Wisconsin,Wyoming,England,Scotland,Wales,Tuscany,Sicily,Provence,Bavaria,Andalusia,Brittany,Normandy,Catalonia,Crete,Corsica,Sardinia`.split(",");
const countryName = new Intl.DisplayNames(["en"], { type: "region", fallback: "none" });
const LETTERS = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];
const COUNTRIES = LETTERS.flatMap((a) => LETTERS.map((b) => countryName.of(a + b))).filter(Boolean);

// Edit distance, with vowels cheap to change, relative to the length.
const isVowel = (c) => "aeiou".includes(c);
const CLOSE = ["bd", "bp", "dt", "gk", "fv", "sx", "mn", "lr"];
const cost = (a, b) => (a === b ? 0 : isVowel(a) && isVowel(b) ? 0.4 : CLOSE.some((pair) => pair.includes(a) && pair.includes(b)) ? 0.5 : 1);
const drop = (c) => (isVowel(c) || c === "h" ? 0.5 : 1);
function distance(a, b) {
  let row = [0];
  for (const c of b) row.push(row.at(-1) + drop(c));
  for (const x of a) {
    const next = [row[0] + drop(x)];
    for (let j = 1; j <= b.length; j++) next.push(Math.min(row[j] + drop(x), next[j - 1] + drop(b[j - 1]), row[j - 1] + cost(x, b[j - 1])));
    row = next;
  }
  return row.at(-1) / Math.max(a.length, b.length, 1);
}
const howFar = (sound, city) => Math.min(distance(sound, city.sound), distance(sound, city.spelling));
// Also counts the known mishearings. Only for finding candidates: they are real words too.
const howFarHeard = (sound, city) => Math.min(howFar(sound, city), ...city.heard.map((other) => distance(sound, other)));

const TRAVEL = /\b(?:flights?|fly|flying|trains?|bus|buses|drive|driving|trip|travel|travell?ing|hotels?|hostels?|weather|forecast|temperature|restaurants?|airbnb)\b/i;
const NAMES = new Set([...CITIES.map((city) => city.name), ...TOWNS, ...REGIONS, ...COUNTRIES].map(plain));
const bare = (word) => word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$|['’]s$/gu, "");
const clausesOf = (text) => text.split(/(?<=[.!?,])\s+|\s+(?=(?:and|then)\s+(?:also\s+)?(?:text|tell|email|message|send|call|buy|ask|remind|check|find|look|book)\b)/i);
const SKIP = new Set("the a an for and me my in to from near of next this that today tomorrow tonight monday tuesday wednesday thursday friday saturday sunday weekend week month what whats is are how much find check look book hotel hotels flight flights weather like cheap trains train".split(" "));

// The cities that sound most like something said in a travel or weather request.
function likelyCities(text, count = 24) {
  const heard = unknownPlaces(text).flatMap((place) => [place, ...place.split(" ")]);
  // Without a clear place, any word of the request may be one.
  if (!heard.length) for (const clause of clausesOf(text).filter((c) => TRAVEL.test(c))) {
    const list = clause.split(/\s+/).map(bare).filter(Boolean);
    list.forEach((word, i) => {
      if (!SKIP.has(plain(word))) heard.push(word.replace(/ville$/, ""));
      if (list[i + 1]) heard.push(word + list[i + 1]);
    });
  }
  const sounds = [...new Set(heard.map(soundOf))].filter((sound) => sound.length > 1);
  if (!sounds.length) return [];
  return CITIES
    .map((city) => ({ name: city.name, score: Math.min(...sounds.map((sound) => howFarHeard(sound, city))) }))
    .sort((a, b) => a.score - b.score).slice(0, count).filter((city) => city.score < 0.6).map((city) => city.name);
}

const PLACE_WORD = /^(?:in|to|from|near|around|between)$/i;
const wordsOf = (text) => text.split(/\s+/).filter(Boolean);
const same = (a, b) => plain(bare(a)) === plain(bare(b));

// The places named in a text, and the ones that are not a known city.
const DAY_OR_MONTH = /^(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day|january|february|march|april|may|june|july|august|september|october|november|december)$/;
const placesIn = (text) => [...text.matchAll(/\b(?:in|to|from|near) (\p{Lu}[\p{L}.'-]*(?: \p{Lu}[\p{L}.'-]*)*)(?!['’]s)/gu)].filter((m) => !/['’]s$/.test(m[1])).map((m) => bare(m[1]));
const isKnown = (place) => NAMES.has(plain(place));
function citiesKnown(text) {
  const places = placesIn(text);
  return places.length > 0 && places.every(isKnown);
}
// "Email the flight details to Ben" is for Ben, but "send me flights to Bern" is not.
const SENDS = /^\W*(?:(?:please|also|and|then|can you|could you) )*(?:e-?mail|send|text|forward|message|give|show|pass|mail)\b/i;
const isReceiver = (list, i) => /^to$/i.test(list[i - 1] ?? "") && SENDS.test(list.join(" ")) && !TRAVEL.test(list[i - 2] ?? "") && !/^from$/i.test(list[i - 3] ?? "");
function placesAfterTravel(clause) {
  const list = wordsOf(clause);
  const kept = list.filter((_, i) => !isReceiver(list, i)).join(" ");
  return placesIn(kept.slice(Math.max(0, kept.search(TRAVEL))));
}
const unknownPlaces = (text) => clausesOf(text).filter((clause) => TRAVEL.test(clause))
  .flatMap(placesAfterTravel) // not "send the deck to Leon"
  .filter((place) => !isKnown(place) && !DAY_OR_MONTH.test(plain(place)));

// Where two word lists differ: [startA, endA, startB, endB].
function differences(a, b) {
  const size = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) size[i][j] = same(a[i], b[j]) ? size[i + 1][j + 1] + 1 : Math.max(size[i + 1][j], size[i][j + 1]);
  }
  const found = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    const [fromA, fromB] = [i, j];
    while ((i < a.length || j < b.length) && !(i < a.length && j < b.length && same(a[i], b[j]))) {
      if (j >= b.length || (i < a.length && size[i + 1][j] >= size[i][j + 1])) i++;
      else j++;
    }
    if (i > fromA || j > fromB) found.push([fromA, i, fromB, j]);
    i++;
    j++;
  }
  return found;
}

// The first hearing, with cities from the second where a city belongs.
function takeCities(first, second, limit = 0.39) {
  const a = wordsOf(first);
  const b = wordsOf(second);
  const clauses = clausesOf(second);
  const travel = clauses.flatMap((clause) => { const list = wordsOf(clause); const at = list.findIndex((word) => TRAVEL.test(word)); return list.map((_, i) => at >= 0 && i > at && !isReceiver(list, i)); });
  const result = [...a];
  for (const [a1, a2, b1, b2] of differences(a, b).reverse()) {
    if (a1 === a2 || b1 === b2 || a2 - a1 > 5) continue;
    const heard = soundOf(a.slice(a1, a2).join(""));
    const closeCity = [1, 2, 3].some((n) => {
      for (let j = b1; j < b2; j++) {
        const placed = j > 0 && travel[j] && !/['’]s[.,?!]*$/.test(b[j]) && (PLACE_WORD.test(bare(b[j - 1])) || (/^and$/i.test(b[j - 1]) && j > 1 && TRAVEL.test(b[j - 2])));
        const city = placed && CITIES.find(({ name }) => plain(name) === plain(b.slice(j, j + n).map(bare).join(" ")));
        // The city itself, or the changed words around it, must sound like what was heard.
        if (city && Math.min(howFar(heard, city), distance(heard, soundOf(b.slice(b1, b2).join("")))) < limit) return true;
      }
      return false;
    });
    if (closeCity) result.splice(a1, a2 - a1, ...b.slice(b1, b2));
  }
  return result.join(" ");
}

// Known mishearings, which can be several ordinary words: "a hotel in our yard show" is
// Ajaccio. A name can also swallow the "for" after it: "Aspenville next Friday".
const BY_SOUND = new Map(CITIES.flatMap((city) => city.heard.map((sound) => [sound, city.name])));
const SWALLOWED = /(?:ville|fo|ful|fil|fogh|foh|fuh|ford|full|for)$/i;
const PREPOSITION = /^(?:in|to|from|near|around|into)$/i;
const AFTER_PLACE = /^(?:for|to|on|this|next|in|near|and|today|tonight|tomorrow|before|by|with|around)$/i;
// Ordinary words that together sound like a city: "a gaddy" is Agadir. A name with a
// capital is left to a second hearing, because it may be a town.
function soundsJustLike(said) {
  const sound = soundOf(said);
  if (/\p{Lu}/u.test(said) || !/ /.test(said) || sound.length < 5) return undefined;
  const [best, next] = CITIES.map((city) => ({ name: city.name, score: howFarHeard(sound, city) })).sort((a, b) => a.score - b.score);
  return best.score < 0.17 && next.score - best.score > 0.04 ? best.name : undefined;
}
export function fixHeard(text) {
  return clausesOf(text).map((clause) => {
    const list = wordsOf(clause);
    const start = list.findIndex((word) => TRAVEL.test(word)) + 1;
    if (!start) return clause;
    // "a hotel by Jing" is a hotel in Beijing.
    const pair = /^by$/i.test(list[start] ?? "") && list[start + 1] && soundsJustLike(`${list[start]}${bare(list[start + 1])}`.toLowerCase().replace(/^by/, "by "));
    if (pair) list.splice(start, 2, "in", pair + (list[start + 1].match(/[.,?!]+$/)?.[0] ?? ""));
    // "a hotel Montpelier for Friday" lost its "in".
    if (/^hotels?$/i.test(list[start - 1]) && /^\p{Lu}/u.test(list[start] ?? "") && AFTER_PLACE.test(bare(list[start + 1] ?? "for"))
      && (NAMES.has(plain(bare(list[start]))) || BY_SOUND.has(soundOf(bare(list[start]))))) list.splice(start, 0, "in");
    for (let i = start; i < list.length; i++) {
      if (!PREPOSITION.test(list[i - 1])) continue;
      if (isReceiver(list, i) || /['’]s[.,?!]*$/.test(list[i])) continue; // nor "near Kelly's place"
      for (let n = Math.min(4, list.length - i); n > 0; n--) {
        const said = list.slice(i, i + n).map(bare).join(" ");
        if (NAMES.has(plain(said))) break;
        const end = list[i + n - 1].match(/[.,?!]+$/)?.[0] ?? "";
        const cut = /^next\b/i.test(list[i + n] ?? "") && SWALLOWED.test(said) ? said.replace(SWALLOWED, "") : "";
        const known = cut && CITIES.find((city) => plain(city.name) === plain(cut))?.name;
        const name = BY_SOUND.get(soundOf(said)) || known || (cut && BY_SOUND.get(soundOf(cut)))
          || (end || i + n === list.length || AFTER_PLACE.test(bare(list[i + n])) ? soundsJustLike(said) : "");
        if (!name) continue;
        const at = /^into$/i.test(list[i - 1]) ? "in" : list[i - 1];
        list.splice(i - 1, n + 1, at, name + end, ...(cut && !BY_SOUND.has(soundOf(said)) ? ["for"] : []));
        break;
      }
    }
    return list.join(" ");
  }).join(" ");
}

// "León, Spain" and "Paris, Texas" say exactly which place is meant.
const EXPLAINED = /^,? (?:in )?(?!(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day|January|February|March|April|May|June|July|August|September|October|November|December)\p{Lu}/u;

const consonants = (sound) => sound.replace(/[aeiou]/g, "");

// Corrects places that are one small step from a city: "Berno" is Brno. Kept strict,
// because a town missing from the list must stay as it was heard.
export function snapCities(text) {
  return clausesOf(text.replace(/\b(\p{Lu}\p{L}+)ville (?=next\b)/gu, (all, city) => (NAMES.has(plain(city)) ? `${city} for ` : all))) // "Basel for next"
    .map((clause, i, all) => (!TRAVEL.test(clause) ? clause : clause.replace(/\b((?:in|to|from|near|around|between) )(\p{Lu}[\p{L}-]+)/gu, (match, before, place, at) => {
      if (!TRAVEL.test(clause.slice(0, at))) return match; // "send the deck to Leon"
      if (/^['’]s\b/.test(clause.slice(at + match.length))) return match; // "near Kelly's place"
      const list = wordsOf(clause.slice(0, at + match.length));
      if (isReceiver(list, list.length - 1)) return match; // "email the flight details to Ben"
      const after = clause.slice(at + match.length) + (all[i + 1] ? ` ${all[i + 1]}` : "");
      if (EXPLAINED.test(after)) return match;
      const sound = soundOf(place);
      const exact = CITIES.find((city) => plain(city.name) === plain(place));
      if (exact) return before + exact.name;
      const [best] = CITIES.filter((city) => [city.sound, city.spelling].some((s) => consonants(s) === consonants(sound))).map((city) => ({ name: city.name, score: Math.min(distance(sound, city.sound), distance(sound, city.spelling)) })).sort((a, b) => a.score - b.score);
      return best?.score <= 0.1 ? before + best.name : match;
    }))).join(" ");
}

// A place that comes out differently each time is a guess, not a small town, so it may
// be further from a city than one that is always heard the same.
function settleGuess(text, others) {
  const [place, ...more] = unknownPlaces(text);
  if (!place || more.length) return text;
  const guesses = [place, ...others.flatMap(unknownPlaces)];
  const steady = guesses.filter((guess) => plain(guess) === plain(place)).length > 1;
  // The first hearing had no hint to mislead it, so it is tried on its own first.
  for (const sounds of [[place], ...(steady ? [] : [guesses])].map((list) => list.map(soundOf))) {
    const [best, next] = CITIES.map((city) => ({ name: city.name, score: Math.min(...sounds.map((sound) => howFar(sound, city))) }))
      .sort((a, b) => a.score - b.score);
    if (best.score < (steady ? 0.1 : 0.3) && next.score - best.score > 0.04) return text.replace(place, best.name);
  }
  return text;
}

// Pairs that sound alike when both are real. Offered both, Whisper tells them apart.
const TWINS = [["Austin", "Ostend"]];
const TOUR = /\b(hotels?|hostels?|restaurants?) and tours?\b/i;
async function askWhich(text, listen) {
  // Nobody asks for "the weather and tours".
  let result = text.replace(/\b(weather|forecast) (?:and tours?|into us)\b/i, "$1 in Tours")
    .replace(/\b(hotels?|hostels?|restaurants?|weather|forecast) in tours\b(?! of\b)/i, "$1 in Tours");
  if (TOUR.test(result)) {
    const inTours = async (hint) => /\bin Tours\b/.test(await listen(hint));
    // In some voices both sound the same. A hotel needs a place, so without one a stronger
    // hint may decide. "Hotel and tours" is left alone: it is said that way more often.
    const placeless = /\band tour\b/i.test(result) && !placesIn(result).length;
    if (await inTours("Find a hotel and tours. Find a hotel in Tours.") || (placeless && await inTours("Find a hotel in Tours, France. What's the weather in Tours?"))) result = result.replace(TOUR, "$1 in Tours");
  }
  for (const [common, rare] of TWINS) {
    const said = new RegExp(`\\b(in|to|from|near) ${common}\\b`);
    if (TRAVEL.test(result) && said.test(result) && new RegExp(`\\b${rare}\\b`).test(await listen(`Cities: ${common}, ${rare}.`))) result = result.replace(said, `$1 ${rare}`);
  }
  return result;
}

// Nobody tells a city something: "Tell Lyon I'm late" is for a person called Leon.
const toPeople = (text) => text.replace(/\b((?:tell|text|e-?mail|message|call|ask|remind|let|invite|thank) )Lyon\b(?! (?:office|airport|hotel|station|team|branch))/gi, "$1Leon");

// hear(hint) transcribes the same recording again with a hint. It runs only when a
// travel or weather request names a place that is not a known city. A long hint covers
// more cities, a short one is stronger, so the short one is kept for what is left.
export async function correctCities(heard, hear) {
  const text = fixHeard(await askWhich(toPeople(heard), hear));
  const cities = citiesKnown(text) ? [] : likelyCities(text);
  if (!cities.length) return snapCities(text);
  const listen = (names) => hear(`Cities: ${[...names].reverse().join(", ")}.`); // the end of a hint counts most
  const second = await listen(cities);
  const result = snapCities(takeCities(text, snapCities(second)));
  if (!unknownPlaces(result).length) return result;
  const third = await listen(likelyCities(result, 3));
  // Heard the same twice, it may be a real town: Corby must not become Corfu.
  const steady = unknownPlaces(second).some((place) => unknownPlaces(result).some((other) => same(place, other)));
  return settleGuess(snapCities(takeCities(result, snapCities(third), steady ? 0.21 : 0.35)), [second, third]);
}

// Some cities sound the same in some accents, such as Medina and Modena. Listening again
// cannot settle those, so the card offers the others. Gives [[city, [others]], ...].
export function soundsLike(text) {
  const places = clausesOf(text).filter((clause) => TRAVEL.test(clause)).flatMap(placesIn);
  return [...new Set(places)].map((place) => {
    const said = CITIES.find((city) => plain(city.name) === plain(place)) ?? { sound: soundOf(place), spelling: soundOf(place) };
    const others = CITIES.filter((city) => city.name !== said.name)
      .map((city) => ({ name: city.name, score: Math.min(distance(said.spelling, city.spelling), distance(said.sound, city.sound)) }))
      .filter((city) => city.score < 0.25).sort((a, b) => a.score - b.score).slice(0, 2);
    return [place, others.map((city) => city.name)];
  }).filter(([, others]) => others.length);
}
