/**
 * @file Latin for names on the maps, as on maps of the Moon: "Mare Persei", the Sea of Perseus.
 */

/** Genitives of the constellations, as astronomers use them in names of stars. */
const GENITIVES = Object.freeze({
  Andromeda: 'Andromedae', Antlia: 'Antliae', Apus: 'Apodis', Aquarius: 'Aquarii', Aquila: 'Aquilae', Ara: 'Arae',
  Aries: 'Arietis', Auriga: 'Aurigae', Boötes: 'Boötis', Caelum: 'Caeli', Camelopardalis: 'Camelopardalis',
  Cancer: 'Cancri', 'Canes Venatici': 'Canum Venaticorum', 'Canis Major': 'Canis Majoris', 'Canis Minor': 'Canis Minoris',
  Capricornus: 'Capricorni', Carina: 'Carinae', Cassiopeia: 'Cassiopeiae', Centaurus: 'Centauri', Cepheus: 'Cephei',
  Cetus: 'Ceti', Chamaeleon: 'Chamaeleontis', Circinus: 'Circini', Columba: 'Columbae', 'Coma Berenices': 'Comae Berenices',
  'Corona Australis': 'Coronae Australis', 'Corona Borealis': 'Coronae Borealis', Corvus: 'Corvi', Crater: 'Crateris',
  Crux: 'Crucis', Cygnus: 'Cygni', Delphinus: 'Delphini', Dorado: 'Doradus', Draco: 'Draconis', Equuleus: 'Equulei',
  Eridanus: 'Eridani', Fornax: 'Fornacis', Gemini: 'Geminorum', Grus: 'Gruis', Hercules: 'Herculis',
  Horologium: 'Horologii', Hydra: 'Hydrae', Hydrus: 'Hydri', Indus: 'Indi', Lacerta: 'Lacertae', Leo: 'Leonis',
  'Leo Minor': 'Leonis Minoris', Lepus: 'Leporis', Libra: 'Librae', Lupus: 'Lupi', Lynx: 'Lyncis', Lyra: 'Lyrae',
  Mensa: 'Mensae', Microscopium: 'Microscopii', Monoceros: 'Monocerotis', Musca: 'Muscae', Norma: 'Normae',
  Octans: 'Octantis', Ophiuchus: 'Ophiuchi', Orion: 'Orionis', Pavo: 'Pavonis', Pegasus: 'Pegasi', Perseus: 'Persei',
  Phoenix: 'Phoenicis', Pictor: 'Pictoris', Pisces: 'Piscium', 'Piscis Austrinus': 'Piscis Austrini', Puppis: 'Puppis',
  Pyxis: 'Pyxidis', Reticulum: 'Reticuli', Sagitta: 'Sagittae', Sagittarius: 'Sagittarii', Scorpius: 'Scorpii',
  Sculptor: 'Sculptoris', Scutum: 'Scuti', Serpens: 'Serpentis', Sextans: 'Sextantis', Taurus: 'Tauri',
  Telescopium: 'Telescopii', Triangulum: 'Trianguli', 'Triangulum Australe': 'Trianguli Australis', Tucana: 'Tucanae',
  'Ursa Major': 'Ursae Majoris', 'Ursa Minor': 'Ursae Minoris', Vela: 'Velorum', Virgo: 'Virginis', Volans: 'Volantis',
  Vulpecula: 'Vulpeculae',
  // Stars with a Latin name. "Tau Ceti" and "61 Cygni" are genitives already, and names of catalogues do not change.
  Sol: 'Solis', Sirius: 'Sirii', Procyon: 'Procyonis', Vega: 'Vegae', Capella: 'Capellae', Arcturus: 'Arcturi', Regulus: 'Reguli'
});

/** "Persei" for Perseus. Names without a genitive stay as they are, like "Mons Hadley" on the Moon. */
export const getGenitive = name => GENITIVES[name] ?? name;
