/**
 * @file Corrections for known errors in the source star files.
 *
 * The files in `data/` stay exactly as they were collected. What is provably
 * wrong in them is listed here, with the reason, and fixed when a record is
 * normalised.
 */

/** Misspelled constellation names, mapped to the IAU name. */
const CONSTELLATION_SPELLING = Object.freeze({
  Ophiucus: 'Ophiuchus',
  'Pisces Austrinus': 'Piscis Austrinus',
  Chamaleon: 'Chamaeleon',
  Bootes: 'Boötes'
});

/**
 * Constellations that are missing or wrong in the source, worked out from each
 * star's position and the IAU boundaries in `constellation_boundaries.txt`.
 * `tests/catalogue.test.mjs` repeats that calculation for every star.
 */
const CONSTELLATION_BY_STAR = Object.freeze({
  // Missing in the source ("Unknown")
  'Gliese 3522 A': 'Cancer',
  'Gliese 829 A': 'Pegasus',
  'LHS 6167': 'Hydra',
  'Gliese 831 A': 'Capricornus',
  'Gliese 747 A': 'Lyra',
  '2MASS J18352–3123 A': 'Sagittarius',
  'Gliese 250 A': 'Monoceros',
  'HD 115953 A': 'Canes Venatici',
  'Gliese 680 A': 'Ara',
  'Gliese 22 A': 'Cassiopeia',
  'Ross 165 A': 'Vulpecula',
  'Gliese 669 A': 'Hercules',
  'HR 9038 Aa': 'Cepheus',
  'Gliese 9492 A': 'Ursa Minor',
  'HD 115404 A': 'Coma Berenices',
  'Wolf 1561 A': 'Aquarius',
  'BD+47 2112 A': 'Canes Venatici',
  '11 Leonis Minoris A': 'Leo Minor',
  'Zeta Doradus A': 'Dorado',
  'Gliese 3304 A': 'Taurus',
  'Ross 513 A': 'Serpens',
  'Gaia DR2 6411063808332359808': 'Tucana',
  // On the wrong side of a boundary in the source
  'HD 20367': 'Aries',
  'HD 187748': 'Cygnus',
  'G 203-71': 'Draco',
  // Worked out by the source from a wrong position, see below
  'HD 88955': 'Vela',
  'WISE 1614+1739': 'Hercules',
  '2MASS J0805+4812 A': 'Lynx',
  '2MASS J0805+4812 B': 'Lynx',
  'LP 593-68': 'Eridanus',
  'G 82-33': 'Eridanus',
  'HD 65277 A': 'Monoceros',
  'HD 65277 B': 'Monoceros',
  'UPM J0735-0048': 'Monoceros',
  'PM J07365-0039': 'Monoceros',
  'HD 166184': 'Serpens'
});

/**
 * Stars just south of the celestial equator. The source lost the minus sign of
 * every declination between -1° and 0° ("-00° 46'"), which moved these stars to
 * the other side: it has none there, but twice as many as usual from 0° to +1°.
 * The true side follows from the star's Gaia number, which contains its position,
 * or from the coordinates in its name. `tests/catalogue.test.mjs` checks both.
 */
const SOUTH_OF_EQUATOR = new Set([
  'HD 111631', 'EGGR 248', 'Wolf 940 A', 'Wolf 940 B', 'CFBDS J003402-005206', 'SIPS J0539-0059', '2MASS J1346-0031',
  'LP 593-68', 'LP 591-156', 'HD 214100', 'HD 152391', 'G 124-43', 'G 124-44', 'HD 65277 A', 'HD 65277 B',
  'LP 606-32', 'HD 25457', 'G 82-33', 'BD+00 3077', 'HD 192263', '2MASS J1326-0038', '2MASS J0501-0010', 'HD 72760',
  'G 64-63', 'Gaia EDR3 4265415520171267968', 'UPM J0611-0035', 'G 106-45', 'UPM J0735-0048', '84 Ceti A',
  '84 Ceti B', 'Zeta Virginis A', 'Zeta Virginis B', 'G 64-30', 'G 75-55', 'LP 606-30',
  'Gaia EDR3 4263234054691798016', 'LP 620-52', 'LP 630-52', 'LP 585-58', 'HD 119217', 'G 84-26', 'Wolf 882',
  '2MASS J20485716-0053473', 'LP 585-73', '2MASS J05523129-0002124', 'PM J08000-0015', 'PM J05472-0000', 'G 24-27',
  'PM J15169-0037', 'G 64-31', 'SDSS J094720.08-002009.5', 'HD 118036 A', 'HD 118036 B',
  'Gaia DR2 4380188694219651456', 'G 64-52 A', 'G 64-52 B', 'LP 634-24', 'Gliese 9052 A', 'GJ 9052 B',
  'PM J07365-0039', '2MASS J04235322-0006587', '2MASS J03303511-0025346', 'LP 600-8', 'Zeta Aquarii Aa',
  'Zeta Aquarii Ab', 'Zeta Aquarii B', 'LP 588-1', 'UCAC4 449-137260', 'LP 642-18', 'BD+00 2888', '* zet01 Aqr',
  'HD 166184'
]);

/** Objects that the source lists a second time under another name: second name → name that is kept. */
const LISTED_TWICE = Object.freeze({
  // Same Gaia number
  'TOI 244': 'Gliese 1018',
  // Same position, parallax and list of other names
  'WISEA J153429.75-104303.3': 'WISE 1534-1043',
  'CWISEP J181006.00–101001.1': 'WISE J1810-1010',
  // Its position lacks the "22h" and "-36°" that its own name contains
  'WISE 2220-3628': 'WISE J222055.31-362817.4',
  // One entry of the Bonner Durchmusterung, with positions from different years
  'BD+21 4747': 'BD+21 4747 A',
  // Zeta1 is the B component of the pair, with the same class and magnitude
  'Zeta1 Aquarii': 'Zeta Aquarii B'
});

/**
 * Numbers of the second Gaia list (2018) that are no stars near the Sun. Nothing but that list ever placed them here. The
 * third one (2022) has none of them at this distance: some are hundreds or thousands of light-years away, and for the
 * others it gives no distance any more.
 */
const NOT_NEARBY = new Set([
  '1160331255200399616', '1795813379365971072', '1807451911815822848', '1858619304615903360', '1940843120604424576',
  '1950146977542203392', '2929720926315293568', '2930271811710225792', '3401403164000053248', '382242610351540992',
  '388990137117346688', '3996137902634436480', '405169313282907392', '4129144660321847040', '4196294515480813056',
  '4220955977177317248', '4525372848115836288', '478823780455331968', '478978296199510912', '52952724810126208',
  '5312099874809857024', '5614338059145588608', '5614454680402273152', '5614623794729505536', '5615583844469253376',
  '5715478732169133952', '5716540143147016192', '5725759307626562688', '5769937474369358976', '5825187972369019264',
  '5870240358227856512', '6005546637062520576', '6006921297180728832', '6034204926626486784', '6095002662584979840',
  '6109281367252825216', '6312500665441926912', '6644358941430944256', '955098506408767360', '975877803000350848'
]);

/** Other names that belong to a different star. */
const FOREIGN_DESIGNATIONS = Object.freeze({
  '2MASS J0805+4812 A': ['Gaia EDR3 5698808589703862272'],
  '2MASS J0805+4812 B': ['Gaia EDR3 5698808589703862272'],
  '2MASS J0937+2931': ['Gaia DR2 1267906854386665088'],
  'CFBDS J213926+022023': ['SIMP J01365662+0933473'],
  'Chi Herculis': ['WDS J16254+1402AB'],
  'G 238-44': ['Gaia EDR3 168670805026859494'],
  'Gliese 251': ['Ross 578'],
  'PM J20502-3424': ['Gaia DR2 677982100305845312'],
  // Two of these belong to Canopus, and the first to another star
  'Procyon A': ['HD 37279', 'HIC 30438', 'HIP 30438'],
  'Procyon B': ['HD 37279', 'HIC 30438', 'HIP 30438'],
  // A star more than ten times as far away, in another part of the sky
  'Gliese 185 A': ['HIP 23455'],
  'Gliese 185 B': ['HIP 23455'],
  // Names of HR 5422, a white star 10° away
  'HD 127334 A': ['BD+32° 2482', 'HD 127304', 'HIP 70892', 'HR 5422', 'SAO 64178'],
  'HD 127334 B': ['BD+32° 2482', 'HD 127304', 'HIP 70892', 'HR 5422', 'SAO 64178'],
  // All of these are names of 29 Arietis
  'HD 178076 A': ['29 Ari', 'BD+14°419', 'FK5 2176', 'GJ 3161', 'HD 15814', 'HIP 11843', 'HR 741', 'SAO 92998', 'WDS J02329+1502'],
  'HD 178076 B': ['29 Ari', 'BD+14°419', 'FK5 2176', 'GJ 3161', 'HD 15814', 'HIP 11843', 'HR 741', 'SAO 92998', 'WDS J02329+1502']
});

/**
 * Other per-star repairs. `when` pins a repair to one exact record, so a later
 * refresh of the source data cannot be "corrected" by accident.
 */
function getPosition(raDegrees, decDegrees) {
  return {
    RA_in_degrees: raDegrees,
    DEC_in_degrees: decDegrees,
    RA_in_radian: raDegrees * Math.PI / 180,
    DEC_in_radian: decDegrees * Math.PI / 180
  };
}

const RECORD_REPAIRS = Object.freeze([
  {
    // A right ascension of 403.5° does not exist; the full name is WISE J161441.47+173935.4.
    when: record => record.Common_name_of_the_star === 'WISE 1614+1739' && record.RA_in_degrees > 360,
    set: getPosition(243.6728, 17.65983)
  },
  {
    // The position of another star; the full name is 2MASS J08053189+4812330.
    when: record => /^2MASS J0805\+4812 [AB]$/.test(record.Common_name_of_the_star) && record.DEC_in_degrees < 0,
    set: getPosition(121.38288, 48.20917)
  },
  {
    // The position of another star. This one is q Velorum, deep in the southern sky.
    when: record => record.Common_name_of_the_star === 'HD 88955' && record.DEC_in_degrees > 0,
    set: getPosition(153.68399, -42.12194)
  },
  {
    // 11.09 is Proxima's magnitude. Alpha Centauri A is one of the brightest stars in the sky.
    when: record => record.Common_name_of_the_star === 'Alpha Centauri A' && record.Apparent_magnitude === 11.09,
    set: { Apparent_magnitude: 0.01 }
  },
  {
    // Second record named "Gliese 889 A" (M3.64, magnitude 13.7) is the faint companion.
    when: record => record.Common_name_of_the_star === 'Gliese 889 A' && record.Stellar_class === 'M3.64',
    set: { Common_name_of_the_star: 'Gliese 889 B' }
  },
  {
    // Background stars listed under a neighbour's name; the catalogue link holds the real one.
    when: record => record.Common_name_of_the_star === 'G 46-30' && /gaia-dr3-3842541041679093888$/.test(record.Catalog_link),
    set: {
      Common_name_of_the_star: 'Gaia DR3 3842541041679093888',
      Common_name_of_the_star_system: 'Gaia DR3 3842541041679093888'
    }
  },
  {
    when: record => record.Common_name_of_the_star === 'Ross 1044' && /gaia-dr3-1154866579332084992$/.test(record.Catalog_link),
    set: {
      Common_name_of_the_star: 'Gaia DR3 1154866579332084992',
      Common_name_of_the_star_system: 'Gaia DR3 1154866579332084992'
    }
  }
]);

/** Stars named after a person lost their apostrophe in the source: "Kapteyns star", "Barnard star". */
const NAMED_AFTER_PERSON = /^(Argelander|Barnard|Kapteyn|Luyten|Scholz|Teegarden|Van Maanen)s? star\b/i;

/** Genitives for the abbreviations and basic forms found in star names, as in "Chi Leonis". */
const CONSTELLATION_GENITIVE = Object.freeze({
  Boötes: 'Boötis', 'Canis Ven': 'Canum Venaticorum', Columba: 'Columbae', Hydra: 'Hydrae', Phoenix: 'Phoenicis',
  Pictor: 'Pictoris',
  Aqr: 'Aquarii', Cen: 'Centauri', Cyg: 'Cygni', Eri: 'Eridani', Her: 'Herculis', Hya: 'Hydrae', Leo: 'Leonis',
  Lib: 'Librae', Lyn: 'Lyncis', Mic: 'Microscopii', Oph: 'Ophiuchi', Ps: 'Piscis Austrini', PsA: 'Piscis Austrini',
  Pup: 'Puppis', Vir: 'Virginis'
});
const GREEK_NAME = Object.freeze({ chi: 'Chi', iota: 'Iota', ksi: 'Xi', nu: 'Nu', zet: 'Zeta' });

/** Brings names into the form that the rest of the catalogue uses: "* zet01 Aqr" becomes "Zeta1 Aquarii". */
export function tidyStarName(name) {
  // Object markers of the SIMBAD database: "*" for a star, "V*" for a variable one.
  const isMarked = /^(V\*|\*) /.test(name);
  let tidy = name.replace(/^(V\*|\*) /, '').replace(NAMED_AFTER_PERSON, "$1's Star");
  // Variable stars are called "RR Lyrae" or "V401 Hydrae".
  if (isMarked || /^([A-Z]{2}|V\d+) [A-Z]/.test(tidy)) {
    tidy = tidy.replace(/ ([A-Z][a-zö]+(?: Ven)?|PsA)( [A-C])?$/, (all, constellation, component = '') => (
      ` ${CONSTELLATION_GENITIVE[constellation] ?? constellation}${component}`
    ));
  }
  return tidy.replace(/^(chi|iota|ksi|nu|zet)(?:0(\d))? /, (all, letter, number = '') => `${GREEK_NAME[letter]}${number} `);
}

export function repairSourceRecord(record) {
  const name = record.Common_name_of_the_star;
  const repair = RECORD_REPAIRS.find(({ when }) => when(record));
  const repaired = { ...record, ...repair?.set };
  if (SOUTH_OF_EQUATOR.has(name) && record.DEC_in_degrees > 0) {
    Object.assign(repaired, getPosition(record.RA_in_degrees, -record.DEC_in_degrees));
  }
  const foreign = FOREIGN_DESIGNATIONS[name];
  if (foreign && record['Other designations']) {
    repaired['Other designations'] = record['Other designations'].filter(designation => !foreign.includes(designation));
  }
  return repaired;
}

export function normalizeConstellationName(name, starName) {
  const corrected = CONSTELLATION_BY_STAR[starName];
  if (corrected) return corrected;
  const trimmed = String(name ?? '').trim();
  if (!trimmed || trimmed === 'Unknown') return '';
  return CONSTELLATION_SPELLING[trimmed] ?? trimmed;
}

/** Leaves out what is no star near the Sun, and merges records of the same object. What only the dropped one knows is kept. */
export function dropWrongStars(stars) {
  const byId = new Map();
  const byName = new Map();
  const repeated = [];
  stars.forEach(star => {
    if (byId.has(star.starId) || NOT_NEARBY.has(star.Common_name_of_the_star.replace(/^Gaia DR2 /, ''))) return;
    byId.set(star.starId, star);
    if (star.Common_name_of_the_star in LISTED_TWICE) repeated.push(star);
    else byName.set(star.Common_name_of_the_star, star);
  });
  repeated.forEach(star => {
    const name = star.Common_name_of_the_star;
    const kept = byName.get(LISTED_TWICE[name]);
    if (!kept) return;
    byId.delete(star.starId);
    byId.set(kept.starId, {
      ...star,
      ...byId.get(kept.starId),
      designations: [...new Set([...(byId.get(kept.starId).designations ?? []), name, ...(star.designations ?? [])])]
        .filter(designation => designation !== kept.Common_name_of_the_star)
    });
  });
  return Array.from(byId.values());
}
