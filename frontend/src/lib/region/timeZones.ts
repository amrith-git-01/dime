/**
 * Canonical IANA time zones for the picker. Static, because `Intl.supportedValuesOf` is not
 * available on Hermes. Any zone the device reports that is not listed is still accepted (the
 * server validates with `Intl.DateTimeFormat`), it is just added to the list on the fly.
 */

const AFRICA = [
  "Abidjan", "Accra", "Addis_Ababa", "Algiers", "Bamako", "Cairo", "Casablanca", "Dakar",
  "Dar_es_Salaam", "Djibouti", "Harare", "Johannesburg", "Juba", "Kampala", "Khartoum", "Kigali",
  "Kinshasa", "Lagos", "Libreville", "Luanda", "Lusaka", "Maputo", "Mogadishu", "Monrovia",
  "Nairobi", "Ndjamena", "Niamey", "Tripoli", "Tunis", "Windhoek",
];
const AMERICA = [
  "Adak", "Anchorage", "Argentina/Buenos_Aires", "Asuncion", "Barbados", "Belize", "Bogota",
  "Boise", "Cancun", "Caracas", "Chicago", "Chihuahua", "Costa_Rica", "Denver", "Detroit",
  "Edmonton", "El_Salvador", "Guatemala", "Guayaquil", "Guyana", "Halifax", "Havana", "Hermosillo",
  "Indiana/Indianapolis", "Jamaica", "La_Paz", "Lima", "Los_Angeles", "Managua", "Manaus",
  "Mazatlan", "Mexico_City", "Miquelon", "Monterrey", "Montevideo", "Nassau", "New_York", "Noronha",
  "Panama", "Paramaribo", "Phoenix", "Port-au-Prince", "Port_of_Spain", "Puerto_Rico", "Regina",
  "Santiago", "Santo_Domingo", "Sao_Paulo", "St_Johns", "Tegucigalpa", "Tijuana", "Toronto",
  "Vancouver", "Winnipeg",
];
const ASIA = [
  "Aden", "Almaty", "Amman", "Baghdad", "Bahrain", "Baku", "Bangkok", "Beirut", "Bishkek", "Brunei",
  "Colombo", "Damascus", "Dhaka", "Dubai", "Dushanbe", "Ho_Chi_Minh", "Hong_Kong", "Irkutsk",
  "Jakarta", "Jayapura", "Jerusalem", "Kabul", "Kamchatka", "Karachi", "Kathmandu", "Kolkata",
  "Krasnoyarsk", "Kuala_Lumpur", "Kuwait", "Macau", "Makassar", "Manila", "Muscat", "Novosibirsk",
  "Phnom_Penh", "Pyongyang", "Qatar", "Riyadh", "Seoul", "Shanghai", "Singapore", "Taipei",
  "Tashkent", "Tbilisi", "Tehran", "Thimphu", "Tokyo", "Ulaanbaatar", "Vladivostok", "Yangon",
  "Yekaterinburg", "Yerevan",
];
const ATLANTIC = ["Azores", "Bermuda", "Canary", "Cape_Verde", "Faroe", "Reykjavik"];
const AUSTRALIA = ["Adelaide", "Brisbane", "Darwin", "Hobart", "Lord_Howe", "Melbourne", "Perth", "Sydney"];
const EUROPE = [
  "Amsterdam", "Andorra", "Athens", "Belgrade", "Berlin", "Bratislava", "Brussels", "Bucharest",
  "Budapest", "Chisinau", "Copenhagen", "Dublin", "Helsinki", "Istanbul", "Kaliningrad", "Kyiv",
  "Lisbon", "Ljubljana", "London", "Luxembourg", "Madrid", "Malta", "Minsk", "Monaco", "Moscow",
  "Oslo", "Paris", "Podgorica", "Prague", "Riga", "Rome", "Samara", "Sarajevo", "Skopje", "Sofia",
  "Stockholm", "Tallinn", "Tirane", "Vienna", "Vilnius", "Warsaw", "Zagreb", "Zurich",
];
const INDIAN = ["Antananarivo", "Chagos", "Comoro", "Maldives", "Mauritius", "Reunion"];
const PACIFIC = [
  "Apia", "Auckland", "Chatham", "Easter", "Fiji", "Galapagos", "Guadalcanal", "Guam", "Honolulu",
  "Kiritimati", "Noumea", "Pago_Pago", "Port_Moresby", "Rarotonga", "Tahiti", "Tongatapu",
];

function zones(area: string, cities: readonly string[]): string[] {
  return cities.map((city) => `${area}/${city}`);
}

/** Canonical zone ids, sorted by city. UTC is first, as the fallback people look for. */
export const TIME_ZONE_IDS: readonly string[] = [
  "UTC",
  ...[
    ...zones("Africa", AFRICA),
    ...zones("America", AMERICA),
    ...zones("Asia", ASIA),
    ...zones("Atlantic", ATLANTIC),
    ...zones("Australia", AUSTRALIA),
    ...zones("Europe", EUROPE),
    ...zones("Indian", INDIAN),
    ...zones("Pacific", PACIFIC),
  ].sort((a, b) => {
    const cityA = a.slice(a.lastIndexOf("/") + 1);
    const cityB = b.slice(b.lastIndexOf("/") + 1);
    return cityA < cityB ? -1 : cityA > cityB ? 1 : 0;
  }),
];

/** Older names that devices still report, mapped to the canonical id the list uses. */
const ZONE_ALIASES: Readonly<Record<string, string>> = {
  "Asia/Calcutta": "Asia/Kolkata",
  "Asia/Katmandu": "Asia/Kathmandu",
  "Asia/Rangoon": "Asia/Yangon",
  "Asia/Saigon": "Asia/Ho_Chi_Minh",
  "Asia/Macao": "Asia/Macau",
  "Asia/Dacca": "Asia/Dhaka",
  "Asia/Thimbu": "Asia/Thimphu",
  "Asia/Ulan_Bator": "Asia/Ulaanbaatar",
  "Europe/Kiev": "Europe/Kyiv",
  "Europe/Belfast": "Europe/London",
  "America/Buenos_Aires": "America/Argentina/Buenos_Aires",
  "America/Indianapolis": "America/Indiana/Indianapolis",
  "America/Godthab": "America/Nuuk",
  "Atlantic/Faeroe": "Atlantic/Faroe",
  "Pacific/Samoa": "Pacific/Pago_Pago",
  "Etc/UTC": "UTC",
  "Etc/GMT": "UTC",
  GMT: "UTC",
  UCT: "UTC",
  Zulu: "UTC",
};

/** The canonical id for a zone name a device may report (`Asia/Calcutta` -> `Asia/Kolkata`); other names are kept. */
export function canonicalTimeZone(id: string | null | undefined): string {
  const name = typeof id === "string" ? id.trim() : "";
  return ZONE_ALIASES[name] ?? name;
}

/** Whether this runtime can use the zone (the same check the server makes). */
export function isUsableTimeZone(id: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: id });
    return true;
  } catch {
    return false;
  }
}

export type TimeZoneOption = {
  /** IANA id, e.g. "Asia/Kolkata". */
  id: string;
  /** City name from the id: "Buenos Aires". */
  city: string;
  /** The part before the city: "America/Argentina". */
  area: string;
  /** "UTC+5:30" now, or "" when this runtime cannot say. */
  offset: string;
  /** "Kolkata (UTC+5:30)", or just the city without an offset. */
  label: string;
};

/** City and area from an id: "America/Argentina/Buenos_Aires" -> Buenos Aires / America/Argentina. */
export function splitTimeZoneId(id: string): { city: string; area: string } {
  const parts = id.split("/");
  const city = (parts[parts.length - 1] ?? id).replace(/_/g, " ");
  return { city, area: parts.slice(0, -1).join("/") };
}

/**
 * Offsets only move at daylight-saving changes, so one answer per zone per hour is exact enough.
 * Creating a formatter per zone is slow on low-end Android (Hermes `Intl`), and the picker needs
 * about 400 of them: this cache means each zone pays that once per hour, not on every render.
 */
const HOUR_MS = 60 * 60 * 1000;
const offsetCache = new Map<string, string>();
let offsetCacheHour = -1;

function hourOf(at: Date): number {
  return Math.floor(at.getTime() / HOUR_MS);
}

/** "UTC+5:30" for a zone right now, "UTC" for zero, "" when `Intl` cannot give an offset. */
export function timeZoneOffsetLabel(id: string, at: Date = new Date()): string {
  const hour = hourOf(at);
  if (hour !== offsetCacheHour) {
    offsetCache.clear();
    offsetCacheHour = hour;
  }
  const cached = offsetCache.get(id);
  if (cached !== undefined) {
    return cached;
  }
  const label = computeOffsetLabel(id, at);
  offsetCache.set(id, label);
  return label;
}

function computeOffsetLabel(id: string, at: Date): string {
  try {
    const part = new Intl.DateTimeFormat("en-US", {
      timeZone: id,
      timeZoneName: "shortOffset",
    })
      .formatToParts(at)
      .find((p) => p.type === "timeZoneName")?.value;
    if (!part) {
      return "";
    }
    // ICU builds differ: some say "GMT" for zero, others "GMT+0".
    const offset = part.replace(/^GMT/, "UTC").replace(/^UTC[+-]0(:00)?$/, "UTC");
    return /^UTC([+-]\d{1,2}(:\d{2})?)?$/.test(offset) ? offset : "";
  } catch {
    return "";
  }
}

export function describeTimeZone(id: string, at: Date = new Date()): TimeZoneOption {
  const { city, area } = splitTimeZoneId(id);
  const offset = timeZoneOffsetLabel(id, at);
  return {
    id,
    city,
    area,
    offset,
    // "UTC" is its own offset: no "UTC (UTC)".
    label: offset && offset !== city ? `${city} (${offset})` : city,
  };
}

/** The picker's rows. `extra` (the zone in use, if it is not in the list) is added so it can be seen and kept. */
export function timeZoneOptions(
  extra: string | null | undefined = null,
  at: Date = new Date(),
): TimeZoneOption[] {
  const ids = [...TIME_ZONE_IDS];
  if (extra && !ids.includes(extra)) {
    ids.push(extra);
  }
  return ids.map((id) => describeTimeZone(id, at));
}

/**
 * Fill the offset cache ahead of time (call when a screen with a time-zone picker has settled),
 * so opening the picker does not stall on ~400 formatters.
 */
export function prewarmTimeZoneOffsets(at: Date = new Date()): void {
  for (const id of TIME_ZONE_IDS) {
    timeZoneOffsetLabel(id, at);
  }
}
