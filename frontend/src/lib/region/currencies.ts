/**
 * ISO 4217 currencies in active use, with the number of minor-unit digits (JPY 0, KWD 3) and a
 * symbol hint for lists and for devices whose `Intl` cannot supply one. Keep the codes and
 * exponents in step with `api/src/core/iso.ts`.
 */
export type Currency = {
  /** ISO 4217, upper case. */
  code: string;
  name: string;
  /** A short sign for lists ("£", "kr"); the code itself when there is no common sign. */
  symbol: string;
  /** Minor-unit digits: 2 for most, 0 for JPY, 3 for KWD. */
  exponent: number;
};

/** Code, English name, symbol hint, exponent. */
const CURRENCY_ROWS: readonly (readonly [string, string, string, number])[] = [
  ["AED", "UAE dirham", "AED", 2],
  ["AFN", "Afghan afghani", "AFN", 2],
  ["ALL", "Albanian lek", "ALL", 2],
  ["AMD", "Armenian dram", "AMD", 2],
  ["ANG", "Netherlands Antillean guilder", "ANG", 2],
  ["AOA", "Angolan kwanza", "AOA", 2],
  ["ARS", "Argentine peso", "$", 2],
  ["AUD", "Australian dollar", "A$", 2],
  ["AWG", "Aruban florin", "AWG", 2],
  ["AZN", "Azerbaijani manat", "₼", 2],
  ["BAM", "Bosnia-Herzegovina convertible mark", "KM", 2],
  ["BBD", "Barbadian dollar", "BBD", 2],
  ["BDT", "Bangladeshi taka", "৳", 2],
  ["BHD", "Bahraini dinar", "BHD", 3],
  ["BIF", "Burundian franc", "BIF", 0],
  ["BMD", "Bermudian dollar", "BMD", 2],
  ["BND", "Brunei dollar", "BND", 2],
  ["BOB", "Bolivian boliviano", "Bs", 2],
  ["BRL", "Brazilian real", "R$", 2],
  ["BSD", "Bahamian dollar", "BSD", 2],
  ["BTN", "Bhutanese ngultrum", "BTN", 2],
  ["BWP", "Botswana pula", "P", 2],
  ["BYN", "Belarusian ruble", "Br", 2],
  ["BZD", "Belize dollar", "BZD", 2],
  ["CAD", "Canadian dollar", "CA$", 2],
  ["CDF", "Congolese franc", "CDF", 2],
  ["CHF", "Swiss franc", "CHF", 2],
  ["CLP", "Chilean peso", "$", 0],
  ["CNY", "Chinese yuan", "CN¥", 2],
  ["COP", "Colombian peso", "$", 2],
  ["CRC", "Costa Rican colón", "₡", 2],
  ["CUP", "Cuban peso", "CUP", 2],
  ["CVE", "Cape Verdean escudo", "CVE", 2],
  ["CZK", "Czech koruna", "Kč", 2],
  ["DJF", "Djiboutian franc", "DJF", 0],
  ["DKK", "Danish krone", "kr", 2],
  ["DOP", "Dominican peso", "RD$", 2],
  ["DZD", "Algerian dinar", "DZD", 2],
  ["EGP", "Egyptian pound", "E£", 2],
  ["ERN", "Eritrean nakfa", "ERN", 2],
  ["ETB", "Ethiopian birr", "ETB", 2],
  ["EUR", "Euro", "€", 2],
  ["FJD", "Fijian dollar", "FJ$", 2],
  ["FKP", "Falkland Islands pound", "FKP", 2],
  ["GBP", "British pound", "£", 2],
  ["GEL", "Georgian lari", "₾", 2],
  ["GHS", "Ghanaian cedi", "GH₵", 2],
  ["GIP", "Gibraltar pound", "GIP", 2],
  ["GMD", "Gambian dalasi", "GMD", 2],
  ["GNF", "Guinean franc", "GNF", 0],
  ["GTQ", "Guatemalan quetzal", "Q", 2],
  ["GYD", "Guyanese dollar", "GYD", 2],
  ["HKD", "Hong Kong dollar", "HK$", 2],
  ["HNL", "Honduran lempira", "L", 2],
  ["HTG", "Haitian gourde", "HTG", 2],
  ["HUF", "Hungarian forint", "Ft", 2],
  ["IDR", "Indonesian rupiah", "Rp", 2],
  ["ILS", "Israeli new shekel", "₪", 2],
  ["INR", "Indian rupee", "₹", 2],
  ["IQD", "Iraqi dinar", "IQD", 3],
  ["IRR", "Iranian rial", "IRR", 2],
  ["ISK", "Icelandic króna", "kr", 0],
  ["JMD", "Jamaican dollar", "JMD", 2],
  ["JOD", "Jordanian dinar", "JOD", 3],
  ["JPY", "Japanese yen", "¥", 0],
  ["KES", "Kenyan shilling", "KSh", 2],
  ["KGS", "Kyrgyzstani som", "KGS", 2],
  ["KHR", "Cambodian riel", "៛", 2],
  ["KMF", "Comorian franc", "KMF", 0],
  ["KRW", "South Korean won", "₩", 0],
  ["KWD", "Kuwaiti dinar", "KWD", 3],
  ["KYD", "Cayman Islands dollar", "KYD", 2],
  ["KZT", "Kazakhstani tenge", "₸", 2],
  ["LAK", "Lao kip", "₭", 2],
  ["LBP", "Lebanese pound", "LBP", 2],
  ["LKR", "Sri Lankan rupee", "Rs", 2],
  ["LRD", "Liberian dollar", "LRD", 2],
  ["LSL", "Lesotho loti", "LSL", 2],
  ["LYD", "Libyan dinar", "LYD", 3],
  ["MAD", "Moroccan dirham", "MAD", 2],
  ["MDL", "Moldovan leu", "MDL", 2],
  ["MGA", "Malagasy ariary", "Ar", 2],
  ["MKD", "Macedonian denar", "MKD", 2],
  ["MMK", "Myanmar kyat", "K", 2],
  ["MNT", "Mongolian tögrög", "₮", 2],
  ["MOP", "Macanese pataca", "MOP", 2],
  ["MRU", "Mauritanian ouguiya", "MRU", 2],
  ["MUR", "Mauritian rupee", "Rs", 2],
  ["MVR", "Maldivian rufiyaa", "MVR", 2],
  ["MWK", "Malawian kwacha", "MWK", 2],
  ["MXN", "Mexican peso", "MX$", 2],
  ["MYR", "Malaysian ringgit", "RM", 2],
  ["MZN", "Mozambican metical", "MZN", 2],
  ["NAD", "Namibian dollar", "NAD", 2],
  ["NGN", "Nigerian naira", "₦", 2],
  ["NIO", "Nicaraguan córdoba", "C$", 2],
  ["NOK", "Norwegian krone", "kr", 2],
  ["NPR", "Nepalese rupee", "Rs", 2],
  ["NZD", "New Zealand dollar", "NZ$", 2],
  ["OMR", "Omani rial", "OMR", 3],
  ["PAB", "Panamanian balboa", "B/.", 2],
  ["PEN", "Peruvian sol", "S/", 2],
  ["PGK", "Papua New Guinean kina", "PGK", 2],
  ["PHP", "Philippine peso", "₱", 2],
  ["PKR", "Pakistani rupee", "Rs", 2],
  ["PLN", "Polish złoty", "zł", 2],
  ["PYG", "Paraguayan guaraní", "₲", 0],
  ["QAR", "Qatari riyal", "QAR", 2],
  ["RON", "Romanian leu", "lei", 2],
  ["RSD", "Serbian dinar", "RSD", 2],
  ["RUB", "Russian ruble", "₽", 2],
  ["RWF", "Rwandan franc", "RWF", 0],
  ["SAR", "Saudi riyal", "SAR", 2],
  ["SBD", "Solomon Islands dollar", "SBD", 2],
  ["SCR", "Seychellois rupee", "SCR", 2],
  ["SDG", "Sudanese pound", "SDG", 2],
  ["SEK", "Swedish krona", "kr", 2],
  ["SGD", "Singapore dollar", "S$", 2],
  ["SHP", "Saint Helena pound", "SHP", 2],
  ["SLE", "Sierra Leonean leone", "SLE", 2],
  ["SOS", "Somali shilling", "SOS", 2],
  ["SRD", "Surinamese dollar", "SRD", 2],
  ["SSP", "South Sudanese pound", "SSP", 2],
  ["STN", "São Tomé and Príncipe dobra", "STN", 2],
  ["SYP", "Syrian pound", "SYP", 2],
  ["SZL", "Swazi lilangeni", "SZL", 2],
  ["THB", "Thai baht", "฿", 2],
  ["TJS", "Tajikistani somoni", "TJS", 2],
  ["TMT", "Turkmenistani manat", "TMT", 2],
  ["TND", "Tunisian dinar", "TND", 3],
  ["TOP", "Tongan paʻanga", "T$", 2],
  ["TRY", "Turkish lira", "₺", 2],
  ["TTD", "Trinidad and Tobago dollar", "TT$", 2],
  ["TWD", "New Taiwan dollar", "NT$", 2],
  ["TZS", "Tanzanian shilling", "TSh", 2],
  ["UAH", "Ukrainian hryvnia", "₴", 2],
  ["UGX", "Ugandan shilling", "USh", 0],
  ["USD", "US dollar", "$", 2],
  ["UYU", "Uruguayan peso", "$U", 2],
  ["UZS", "Uzbekistani som", "UZS", 2],
  ["VES", "Venezuelan bolívar", "Bs.S", 2],
  ["VND", "Vietnamese dong", "₫", 0],
  ["VUV", "Vanuatu vatu", "VT", 0],
  ["WST", "Samoan tālā", "WS$", 2],
  ["XAF", "Central African CFA franc", "FCFA", 0],
  ["XCD", "East Caribbean dollar", "EC$", 2],
  ["XOF", "West African CFA franc", "F CFA", 0],
  ["XPF", "CFP franc", "CFPF", 0],
  ["YER", "Yemeni rial", "YER", 2],
  ["ZAR", "South African rand", "R", 2],
  ["ZMW", "Zambian kwacha", "ZK", 2],
  ["ZWG", "Zimbabwe Gold", "ZWG", 2],
];

/** Sorted by code, as people look currencies up by code. */
export const CURRENCIES: readonly Currency[] = CURRENCY_ROWS.map(
  ([code, name, symbol, exponent]) => ({ code, name, symbol, exponent }),
);

const BY_CODE: ReadonlyMap<string, Currency> = new Map(
  CURRENCIES.map((currency) => [currency.code, currency]),
);

/** The currency for an ISO code (any case), or undefined when it is not one we list. */
export function getCurrency(code: string | null | undefined): Currency | undefined {
  return code ? BY_CODE.get(code.toUpperCase()) : undefined;
}

/** Minor-unit digits of a currency; 2 for a code we do not know. */
export function currencyExponent(code: string | null | undefined): number {
  return getCurrency(code)?.exponent ?? 2;
}

/** How a list or row names a currency: "GBP · British pound". */
export function currencyLabel(currency: Currency): string {
  return `${currency.code} · ${currency.name}`;
}
