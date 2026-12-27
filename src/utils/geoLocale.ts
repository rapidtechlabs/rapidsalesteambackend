import type { ComplianceRegime, SupportedLanguage } from "../types/domain";

export interface GeoLocaleProfile {
  country: string;
  countryCode: string;
  timezone: string;
  language: SupportedLanguage;
  culturalTone: string;
  complianceRegime: ComplianceRegime;
  localeConfidence: number;
}

interface CountryDefaults {
  country: string;
  timezone: string;
  language: SupportedLanguage;
  culturalTone: string;
  complianceRegime: ComplianceRegime;
}

const COUNTRY_NAME_TO_CODE: Record<string, string> = {
  india: "IN",
  in: "IN",
  "united states": "US",
  "united states of america": "US",
  usa: "US",
  us: "US",
  "united kingdom": "GB",
  uk: "GB",
  britain: "GB",
  england: "GB",
  gb: "GB",
  "united arab emirates": "AE",
  uae: "AE",
  dubai: "AE",
  "abu dhabi": "AE",
  ae: "AE",
  "saudi arabia": "SA",
  ksa: "SA",
  sa: "SA",
  qatar: "QA",
  qa: "QA",
  kuwait: "KW",
  kw: "KW",
  bahrain: "BH",
  bh: "BH",
  oman: "OM",
  om: "OM",
  germany: "DE",
  deutschland: "DE",
  de: "DE",
  france: "FR",
  fr: "FR",
  spain: "ES",
  espana: "ES",
  es: "ES",
  italy: "IT",
  it: "IT",
  netherlands: "NL",
  nl: "NL",
  belgium: "BE",
  be: "BE",
  sweden: "SE",
  se: "SE",
  norway: "NO",
  no: "NO",
  denmark: "DK",
  dk: "DK",
  switzerland: "CH",
  ch: "CH",
  austria: "AT",
  at: "AT",
  poland: "PL",
  pl: "PL",
  ireland: "IE",
  ie: "IE",
  portugal: "PT",
  pt: "PT",
  australia: "AU",
  au: "AU",
  "new zealand": "NZ",
  nz: "NZ",
  canada: "CA",
  ca: "CA",
  singapore: "SG",
  sg: "SG",
  brazil: "BR",
  br: "BR",
  mexico: "MX",
  mx: "MX",
};

const COUNTRY_DEFAULTS: Record<string, CountryDefaults> = {
  IN: {
    country: "India",
    timezone: "Asia/Kolkata",
    language: "en",
    culturalTone: "Respectful, value-driven, pragmatic B2B tone emphasizing ROI and fast bi-weekly delivery",
    complianceRegime: "DPDP_IN",
  },
  US: {
    country: "United States",
    timezone: "America/New_York",
    language: "en",
    culturalTone: "Concise, direct, outcome-focused executive B2B tone; lead with measurable value",
    complianceRegime: "CAN_SPAM",
  },
  CA: {
    country: "Canada",
    timezone: "America/Toronto",
    language: "en",
    culturalTone: "Polite, concise, professional B2B tone focused on reliability and IP ownership",
    complianceRegime: "CAN_SPAM",
  },
  GB: {
    country: "United Kingdom",
    timezone: "Europe/London",
    language: "en",
    culturalTone: "Understated, polite, evidence-based British B2B tone; avoid hype",
    complianceRegime: "GDPR",
  },
  IE: {
    country: "Ireland",
    timezone: "Europe/Dublin",
    language: "en",
    culturalTone: "Direct yet warm, professional European B2B tone",
    complianceRegime: "GDPR",
  },
  AE: {
    country: "United Arab Emirates",
    timezone: "Asia/Dubai",
    language: "en",
    culturalTone: "Courteous, relationship-first, high-trust GCC executive tone",
    complianceRegime: "UAE_PDPL",
  },
  SA: {
    country: "Saudi Arabia",
    timezone: "Asia/Riyadh",
    language: "ar",
    culturalTone: "Formal, respectful Arabic B2B tone emphasizing trust, SLA, and partnership",
    complianceRegime: "UAE_PDPL",
  },
  QA: {
    country: "Qatar",
    timezone: "Asia/Qatar",
    language: "ar",
    culturalTone: "Formal, respectful Arabic B2B tone emphasizing quality and SLA reliability",
    complianceRegime: "UAE_PDPL",
  },
  KW: {
    country: "Kuwait",
    timezone: "Asia/Kuwait",
    language: "ar",
    culturalTone: "Formal, courteous Arabic B2B tone",
    complianceRegime: "UAE_PDPL",
  },
  BH: {
    country: "Bahrain",
    timezone: "Asia/Bahrain",
    language: "ar",
    culturalTone: "Formal, courteous Arabic B2B tone",
    complianceRegime: "UAE_PDPL",
  },
  OM: {
    country: "Oman",
    timezone: "Asia/Muscat",
    language: "ar",
    culturalTone: "Formal, courteous Arabic B2B tone",
    complianceRegime: "UAE_PDPL",
  },
  DE: {
    country: "Germany",
    timezone: "Europe/Berlin",
    language: "de",
    culturalTone: "Formal (Sie), structured, technically precise German B2B tone with GDPR clarity",
    complianceRegime: "GDPR",
  },
  AT: {
    country: "Austria",
    timezone: "Europe/Vienna",
    language: "de",
    culturalTone: "Formal (Sie), structured, polite DACH B2B tone",
    complianceRegime: "GDPR",
  },
  CH: {
    country: "Switzerland",
    timezone: "Europe/Zurich",
    language: "de",
    culturalTone: "Formal, precise, understated Swiss B2B tone",
    complianceRegime: "GDPR",
  },
  FR: {
    country: "France",
    timezone: "Europe/Paris",
    language: "fr",
    culturalTone: "Formal (vous), articulate, consultative French B2B tone",
    complianceRegime: "GDPR",
  },
  ES: {
    country: "Spain",
    timezone: "Europe/Madrid",
    language: "es",
    culturalTone: "Warm yet professional Spanish (usted) B2B tone",
    complianceRegime: "GDPR",
  },
  MX: {
    country: "Mexico",
    timezone: "America/Mexico_City",
    language: "es",
    culturalTone: "Cordial, relationship-oriented Spanish B2B tone",
    complianceRegime: "GENERAL",
  },
  PT: {
    country: "Portugal",
    timezone: "Europe/Lisbon",
    language: "pt",
    culturalTone: "Polite, professional Portuguese B2B tone",
    complianceRegime: "GDPR",
  },
  BR: {
    country: "Brazil",
    timezone: "America/Sao_Paulo",
    language: "pt",
    culturalTone: "Friendly, consultative, energetic Brazilian B2B tone",
    complianceRegime: "GENERAL",
  },
  IT: {
    country: "Italy",
    timezone: "Europe/Rome",
    language: "en",
    culturalTone: "Polite, relationship-oriented European B2B tone",
    complianceRegime: "GDPR",
  },
  NL: {
    country: "Netherlands",
    timezone: "Europe/Amsterdam",
    language: "en",
    culturalTone: "Direct, transparent, no-nonsense Dutch B2B tone",
    complianceRegime: "GDPR",
  },
  BE: {
    country: "Belgium",
    timezone: "Europe/Brussels",
    language: "fr",
    culturalTone: "Polite, formal European B2B tone",
    complianceRegime: "GDPR",
  },
  SE: {
    country: "Sweden",
    timezone: "Europe/Stockholm",
    language: "en",
    culturalTone: "Concise, egalitarian, pragmatic Nordic B2B tone",
    complianceRegime: "GDPR",
  },
  NO: {
    country: "Norway",
    timezone: "Europe/Oslo",
    language: "en",
    culturalTone: "Direct, respectful Nordic B2B tone",
    complianceRegime: "GDPR",
  },
  DK: {
    country: "Denmark",
    timezone: "Europe/Copenhagen",
    language: "en",
    culturalTone: "Pragmatic, transparent Nordic B2B tone",
    complianceRegime: "GDPR",
  },
  PL: {
    country: "Poland",
    timezone: "Europe/Warsaw",
    language: "en",
    culturalTone: "Direct, respectful European B2B tone",
    complianceRegime: "GDPR",
  },
  AU: {
    country: "Australia",
    timezone: "Australia/Sydney",
    language: "en",
    culturalTone: "Friendly, straightforward, practical Australian B2B tone; no corporate fluff",
    complianceRegime: "AU_PRIVACY",
  },
  NZ: {
    country: "New Zealand",
    timezone: "Pacific/Auckland",
    language: "en",
    culturalTone: "Warm, straightforward, practical ANZ B2B tone",
    complianceRegime: "AU_PRIVACY",
  },
  SG: {
    country: "Singapore",
    timezone: "Asia/Singapore",
    language: "en",
    culturalTone: "Crisp, efficient, metrics-oriented APAC executive tone",
    complianceRegime: "GENERAL",
  },
};

const CITY_TIMEZONE_OVERRIDES: Record<string, string> = {
  // United States
  "new york": "America/New_York",
  nyc: "America/New_York",
  boston: "America/New_York",
  miami: "America/New_York",
  atlanta: "America/New_York",
  washington: "America/New_York",
  chicago: "America/Chicago",
  austin: "America/Chicago",
  dallas: "America/Chicago",
  houston: "America/Chicago",
  denver: "America/Denver",
  phoenix: "America/Phoenix",
  "los angeles": "America/Los_Angeles",
  "san francisco": "America/Los_Angeles",
  "san diego": "America/Los_Angeles",
  seattle: "America/Los_Angeles",
  "san jose": "America/Los_Angeles",
  // Australia
  sydney: "Australia/Sydney",
  melbourne: "Australia/Melbourne",
  brisbane: "Australia/Brisbane",
  perth: "Australia/Perth",
  adelaide: "Australia/Adelaide",
  // Canada
  toronto: "America/Toronto",
  vancouver: "America/Vancouver",
  montreal: "America/Toronto",
  calgary: "America/Edmonton",
};

const MAHARASHTRA_CITIES = new Set([
  "pune",
  "mumbai",
  "nagpur",
  "nashik",
  "thane",
  "aurangabad",
  "chhatrapati sambhajinagar",
  "kolhapur",
  "solapur",
]);

const HINDI_BELT_CITIES = new Set([
  "delhi",
  "new delhi",
  "noida",
  "gurgaon",
  "gurugram",
  "jaipur",
  "lucknow",
  "indore",
  "bhopal",
  "kanpur",
  "patna",
  "varanasi",
  "agra",
  "dehradun",
  "kota",
]);

const CALLING_CODE_TO_ISO: Record<string, string> = {
  "91": "IN",
  "1": "US",
  "44": "GB",
  "971": "AE",
  "966": "SA",
  "974": "QA",
  "965": "KW",
  "973": "BH",
  "968": "OM",
  "49": "DE",
  "33": "FR",
  "34": "ES",
  "39": "IT",
  "31": "NL",
  "32": "BE",
  "46": "SE",
  "47": "NO",
  "45": "DK",
  "41": "CH",
  "43": "AT",
  "48": "PL",
  "353": "IE",
  "351": "PT",
  "61": "AU",
  "64": "NZ",
  "65": "SG",
  "55": "BR",
  "52": "MX",
};

export function resolveCountryCode(
  countryInput?: string,
  phoneE164?: string
): string | undefined {
  if (countryInput) {
    const normalized = countryInput.trim().toLowerCase();
    if (COUNTRY_NAME_TO_CODE[normalized]) {
      return COUNTRY_NAME_TO_CODE[normalized];
    }
    if (/^[a-z]{2}$/.test(normalized)) {
      return normalized.toUpperCase();
    }
  }

  if (phoneE164 && phoneE164.startsWith("+")) {
    const digits = phoneE164.slice(1);
    for (const len of [3, 2, 1]) {
      const prefix = digits.slice(0, len);
      if (CALLING_CODE_TO_ISO[prefix]) {
        return CALLING_CODE_TO_ISO[prefix];
      }
    }
  }

  return undefined;
}

/**
 * Infers country, IANA timezone, preferred B2B outreach language, cultural tone,
 * and regulatory compliance regime from lead location & phone signals.
 */
export function detectGeoLocale(input: {
  country?: string;
  city?: string;
  state?: string;
  phoneE164?: string;
  hintIndustry?: string;
}): GeoLocaleProfile {
  const countryCode = resolveCountryCode(input.country, input.phoneE164);
  const cityKey = input.city?.trim().toLowerCase();
  const stateKey = input.state?.trim().toLowerCase();
  const industryKey = input.hintIndustry?.trim().toLowerCase() ?? "";

  const defaults = countryCode ? COUNTRY_DEFAULTS[countryCode] : undefined;
  if (!defaults) {
    return {
      country: input.country?.trim() || "Unknown",
      countryCode: countryCode ?? "",
      timezone: (cityKey && CITY_TIMEZONE_OVERRIDES[cityKey]) || "UTC",
      language: "en",
      culturalTone: "Professional, concise, value-driven international B2B tone",
      complianceRegime: "GENERAL",
      localeConfidence: countryCode ? 0.6 : 0.3,
    };
  }

  let timezone = defaults.timezone;
  let language: SupportedLanguage = defaults.language;
  let confidence = 0.85;

  if (cityKey && CITY_TIMEZONE_OVERRIDES[cityKey]) {
    timezone = CITY_TIMEZONE_OVERRIDES[cityKey];
    confidence = 0.95;
  }

  // Regional B2B language adaptation inside India for local clinics/coaching institutes
  if (countryCode === "IN") {
    const isLocalBusiness =
      /coaching|institute|academy|school|clinic|hospital|dental|diagnostic/.test(
        industryKey
      );
    if (isLocalBusiness) {
      if (
        (cityKey && MAHARASHTRA_CITIES.has(cityKey)) ||
        stateKey === "maharashtra"
      ) {
        // Marathi-friendly note kept optional; default English for broad executive readability,
        // or Marathi when explicitly targeting local coaching/clinics in Maharashtra
        language = "mr";
      } else if (cityKey && HINDI_BELT_CITIES.has(cityKey)) {
        language = "hi";
      }
    }
  }

  return {
    country: defaults.country,
    countryCode,
    timezone,
    language,
    culturalTone: defaults.culturalTone,
    complianceRegime: defaults.complianceRegime,
    localeConfidence: confidence,
  };
}
