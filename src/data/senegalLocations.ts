/**
 * Hiérarchie géographique du Sénégal :
 * Région → Département → Commune → Quartier
 * Utilisée pour la séparation locale des marchés, l'inscription,
 * les profils, les boutiques et la recherche par proximité.
 */

export interface LocationCoords {
  lat: number;
  lng: number;
}

export interface CommuneData {
  name: string;
  quartiers: string[];
  coords?: LocationCoords;
}

export interface DepartmentData {
  name: string;
  communes: CommuneData[];
}

export interface RegionData {
  name: string;
  capital: string;
  coords: LocationCoords;
  departments: DepartmentData[];
}

export const SENEGAL_REGIONS: RegionData[] = [
  {
    name: 'Dakar',
    capital: 'Dakar',
    coords: { lat: 14.7167, lng: -17.4677 },
    departments: [
      {
        name: 'Dakar',
        communes: [
          {
            name: 'Dakar-Plateau',
            coords: { lat: 14.6694, lng: -17.438 },
            quartiers: ['Plateau', 'Sandaga', 'Rebeuss', 'Centenaire', 'Independence'],
          },
          {
            name: 'Médina',
            coords: { lat: 14.6826, lng: -17.4508 },
            quartiers: ['Médina', 'Tilène', 'Gibraltar', 'Soumbédioune', 'Fass-Médina'],
          },
          {
            name: 'Gueule Tapée-Fass-Colobane',
            coords: { lat: 14.6912, lng: -17.4545 },
            quartiers: ['Gueule Tapée', 'Fass', 'Colobane', 'HLM Fass'],
          },
          {
            name: 'Fann-Point E-Amitié',
            coords: { lat: 14.6941, lng: -17.4659 },
            quartiers: ['Point E', 'Fann Résidence', 'Amitié 1', 'Amitié 2', 'Amitié 3', 'Fann Hock'],
          },
          {
            name: 'Mermoz-Sacré-Cœur',
            coords: { lat: 14.7145, lng: -17.4728 },
            quartiers: ['Mermoz', 'Sacré-Cœur 1', 'Sacré-Cœur 2', 'Sacré-Cœur 3', 'Baobabs'],
          },
          {
            name: 'Ouakam',
            coords: { lat: 14.7244, lng: -17.4926 },
            quartiers: ['Ouakam Village', 'Cité Avion', 'Cité Assemblée', 'Mamelles', 'Comico Ouakam'],
          },
          {
            name: 'Ngor',
            coords: { lat: 14.749, lng: -17.5152 },
            quartiers: ['Ngor Village', 'Almadies', 'Virage', 'Ngor-Almadies'],
          },
          {
            name: 'Yoff',
            coords: { lat: 14.7562, lng: -17.4706 },
            quartiers: ['Yoff Village', 'Yoff Tonghor', 'Yoff Layène', 'Nord Foire', 'Sud Foire', 'Cité BCEAO'],
          },
          {
            name: 'Grand Dakar',
            coords: { lat: 14.7061, lng: -17.4534 },
            quartiers: ['Grand Dakar', 'Usine Niary Tally', 'Usine Ben Tally', 'Zone A', 'Zone B'],
          },
          {
            name: 'Sicap-Liberté',
            coords: { lat: 14.7192, lng: -17.4573 },
            quartiers: ['Liberté 1', 'Liberté 2', 'Liberté 3', 'Liberté 4', 'Liberté 5', 'Liberté 6', 'Dieuppeul', 'Derklé'],
          },
          {
            name: 'Grand Yoff',
            coords: { lat: 14.7364, lng: -17.4519 },
            quartiers: ['Grand Yoff', 'Scat Urbam', 'Arafat', 'Khar Yalla', 'Cité Millionnaire', 'HLM Grand Yoff'],
          },
          {
            name: 'Parcelles Assainies',
            coords: { lat: 14.7582, lng: -17.4419 },
            quartiers: ['Unité 1 à 6', 'Unité 7 à 12', 'Unité 13 à 18', 'Unité 19 à 26', 'Cité Soprim', 'Camberène', 'Mariste'],
          },
          {
            name: 'HLM',
            coords: { lat: 14.7118, lng: -17.4446 },
            quartiers: ['HLM 1', 'HLM 2', 'HLM 3', 'HLM 4', 'HLM 5', 'Nimzat', 'Castors'],
          },
          {
            name: 'Hann Bel-Air',
            coords: { lat: 14.7196, lng: -17.4316 },
            quartiers: ['Hann Maristes', 'Hann Plage', 'Hann Village', 'Bel-Air', 'Dalifort'],
          },
        ],
      },
      {
        name: 'Pikine',
        communes: [
          {
            name: 'Pikine',
            coords: { lat: 14.7547, lng: -17.3947 },
            quartiers: ['Pikine Est', 'Pikine Ouest', 'Pikine Nord', 'Tally Boumack', 'Tally Boubess', 'Technopole'],
          },
          {
            name: 'Thiaroye',
            coords: { lat: 14.7495, lng: -17.3679 },
            quartiers: ['Thiaroye Gare', 'Thiaroye-sur-Mer', 'Thiaroye Azur', 'Tivaouane Diacksao', 'Diamaguène'],
          },
          {
            name: 'Mbao',
            coords: { lat: 14.7364, lng: -17.3266 },
            quartiers: ['Petit Mbao', 'Grand Mbao', 'Zac Mbao', 'Kamb', 'Mbao Villeneuve'],
          },
        ],
      },
      {
        name: 'Guédiawaye',
        communes: [
          {
            name: 'Guédiawaye',
            coords: { lat: 14.7764, lng: -17.3937 },
            quartiers: ['Golf Sud', 'Sam Notaire', 'Wakhinane Nimzatt', 'Médina Gounass', 'Ndiarème Limamoulaye'],
          },
        ],
      },
      {
        name: 'Keur Massar',
        communes: [
          {
            name: 'Keur Massar',
            coords: { lat: 14.7828, lng: -17.3114 },
            quartiers: ['Keur Massar Nord', 'Keur Massar Sud', 'Malika', 'Yeumbeul Nord', 'Yeumbeul Sud', 'Jaxaay'],
          },
        ],
      },
      {
        name: 'Rufisque',
        communes: [
          {
            name: 'Rufisque',
            coords: { lat: 14.7158, lng: -17.2736 },
            quartiers: ['Rufisque Est', 'Rufisque Ouest', 'Rufisque Nord', 'Diokoul', 'Arafat Rufisque', 'Dangou'],
          },
          {
            name: 'Diamniadio',
            coords: { lat: 14.7192, lng: -17.1722 },
            quartiers: ['Diamniadio Centre', 'Pôle Urbain', 'Déni Guedj', 'Bargny'],
          },
        ],
      },
    ],
  },
  {
    name: 'Thiès',
    capital: 'Thiès',
    coords: { lat: 14.7886, lng: -16.926 },
    departments: [
      {
        name: 'Thiès',
        communes: [
          {
            name: 'Thiès',
            coords: { lat: 14.7886, lng: -16.926 },
            quartiers: ['Escale', 'Randoulène', 'Médina Fall', 'Sampathé', 'Nguinth', 'Hersent', 'Takhikao', 'Silmang', 'DIX-IÈME'],
          },
          {
            name: 'Khombole',
            coords: { lat: 14.7695, lng: -16.7016 },
            quartiers: ['Khombole Centre', 'Escale', 'Médina'],
          },
          {
            name: 'Pout',
            coords: { lat: 14.7736, lng: -17.061 },
            quartiers: ['Pout Centre', 'Ndiakhate', 'Diacksao'],
          },
        ],
      },
      {
        name: 'Mbour',
        communes: [
          {
            name: 'Mbour',
            coords: { lat: 14.4167, lng: -16.9667 },
            quartiers: ['Escale Mbour', 'Téfess', 'Oncad', 'Santessou', 'Médine', 'Liberté', 'Grand Mbour'],
          },
          {
            name: 'Saly Portudal',
            coords: { lat: 14.4445, lng: -17.0185 },
            quartiers: ['Saly Niakh Niakhal', 'Saly Tapé', 'Saly Velingara', 'Saly Joseph'],
          },
          {
            name: 'Somone',
            coords: { lat: 14.4876, lng: -17.0811 },
            quartiers: ['Somone Village', 'Somone Lagune', 'Ngaparou'],
          },
          {
            name: 'Joal-Fadiouth',
            coords: { lat: 14.1667, lng: -16.8333 },
            quartiers: ['Joal Escale', 'Fadiouth', 'Santhie'],
          },
        ],
      },
      {
        name: 'Tivaouane',
        communes: [
          {
            name: 'Tivaouane',
            coords: { lat: 14.95, lng: -16.8167 },
            quartiers: ['Keur Cheikh', 'Escale', 'Ndoutt', 'Ndiassane', 'Keur Matar'],
          },
        ],
      },
    ],
  },
  {
    name: 'Louga',
    capital: 'Louga',
    coords: { lat: 15.6167, lng: -16.2244 },
    departments: [
      {
        name: 'Louga',
        communes: [
          {
            name: 'Louga',
            coords: { lat: 15.6167, lng: -16.2244 },
            quartiers: ['Artillerie', 'Keur Serigne Louga', 'Santhiaba', 'Montagne', 'Médina Salam', 'Thiokhna', 'Ndiangue', 'HLM Louga'],
          },
          {
            name: 'Coki',
            coords: { lat: 15.502, lng: -16.012 },
            quartiers: ['Coki Centre', 'Escale', 'Gare'],
          },
        ],
      },
      {
        name: 'Kébémer',
        communes: [
          {
            name: 'Kébémer',
            coords: { lat: 15.3667, lng: -16.443 },
            quartiers: ['Escale', 'Médina', 'Santhiaba', 'Gare'],
          },
          {
            name: 'Guéoul',
            coords: { lat: 15.4833, lng: -16.35 },
            quartiers: ['Guéoul Centre', 'Marché', 'Escale'],
          },
        ],
      },
      {
        name: 'Linguère',
        communes: [
          {
            name: 'Linguère',
            coords: { lat: 15.395, lng: -15.119 },
            quartiers: ['Escale', 'Ndiaye', 'Mbéne', 'Gare'],
          },
          {
            name: 'Dahra',
            coords: { lat: 15.3494, lng: -15.4792 },
            quartiers: ['Dahra Centre', 'Santhiaba', 'Marché', 'Escale'],
          },
        ],
      },
    ],
  },
  {
    name: 'Saint-Louis',
    capital: 'Saint-Louis',
    coords: { lat: 16.0179, lng: -16.4896 },
    departments: [
      {
        name: 'Saint-Louis',
        communes: [
          {
            name: 'Saint-Louis',
            coords: { lat: 16.0179, lng: -16.4896 },
            quartiers: ['Île de Saint-Louis', 'Sor', 'Guet Ndar', 'Ndar Toute', 'Pikine Saint-Louis', 'Balacoss', 'Khor', 'Sanar'],
          },
        ],
      },
      {
        name: 'Dagana',
        communes: [
          {
            name: 'Richard-Toll',
            coords: { lat: 16.4625, lng: -15.7008 },
            quartiers: ['Escale', 'Ndiangue', 'Khouma', 'Gae'],
          },
          {
            name: 'Dagana',
            coords: { lat: 16.5167, lng: -15.5 },
            quartiers: ['Dagana Centre', 'Escale', 'Ndiare'],
          },
        ],
      },
      {
        name: 'Podor',
        communes: [
          {
            name: 'Podor',
            coords: { lat: 16.6519, lng: -14.9589 },
            quartiers: ['Escale', 'Thioffy', 'Sinthiou'],
          },
        ],
      },
    ],
  },
  {
    name: 'Diourbel',
    capital: 'Diourbel',
    coords: { lat: 14.6561, lng: -16.2314 },
    departments: [
      {
        name: 'Diourbel',
        communes: [
          {
            name: 'Diourbel',
            coords: { lat: 14.6561, lng: -16.2314 },
            quartiers: ['Escale', 'Keur Cheikh', 'Médina', 'Ndiayène', 'Grand Diourbel', 'Thierno Kandji'],
          },
        ],
      },
      {
        name: 'Mbacké',
        communes: [
          {
            name: 'Touba',
            coords: { lat: 14.8644, lng: -15.8753 },
            quartiers: ['Touba Mosquée', 'Darou Marnane', 'Darou Khoudoss', 'Keur Niang', 'Ndindy', 'Ocas', 'Héliport', 'Ndamatou', 'Touba Guédé'],
          },
          {
            name: 'Mbacké',
            coords: { lat: 14.7966, lng: -15.9081 },
            quartiers: ['Escale', 'Gawane', 'Ndoyène', 'Mbacké Khelcom'],
          },
        ],
      },
      {
        name: 'Bambey',
        communes: [
          {
            name: 'Bambey',
            coords: { lat: 14.7, lng: -16.45 },
            quartiers: ['Escale', 'Médina', 'Université', 'Walo'],
          },
        ],
      },
    ],
  },
  {
    name: 'Kaolack',
    capital: 'Kaolack',
    coords: { lat: 14.1519, lng: -16.0725 },
    departments: [
      {
        name: 'Kaolack',
        communes: [
          {
            name: 'Kaolack',
            coords: { lat: 14.1519, lng: -16.0725 },
            quartiers: ['Escale', 'Médina Baye', 'Kasnack', 'Sara', 'Sam', 'Ndangane', 'Bongré', 'Dialègne', 'Kanda'],
          },
        ],
      },
      {
        name: 'Guinguinéo',
        communes: [
          {
            name: 'Guinguinéo',
            coords: { lat: 14.2667, lng: -15.95 },
            quartiers: ['Escale', 'Médina', 'Gare'],
          },
        ],
      },
      {
        name: 'Nioro du Rip',
        communes: [
          {
            name: 'Nioro du Rip',
            coords: { lat: 13.75, lng: -15.7833 },
            quartiers: ['Escale', 'Santhiaba', 'Médina'],
          },
        ],
      },
    ],
  },
  {
    name: 'Ziguinchor',
    capital: 'Ziguinchor',
    coords: { lat: 12.5681, lng: -16.2719 },
    departments: [
      {
        name: 'Ziguinchor',
        communes: [
          {
            name: 'Ziguinchor',
            coords: { lat: 12.5681, lng: -16.2719 },
            quartiers: ['Escale', 'Boucotte', 'Kandialang', 'Néma', 'Lindiane', 'Santhiaba', 'Lyndiane', 'Djibock'],
          },
        ],
      },
      {
        name: 'Bignona',
        communes: [
          {
            name: 'Bignona',
            coords: { lat: 12.8104, lng: -16.2264 },
            quartiers: ['Escale', 'Tenghory', 'Bassène'],
          },
        ],
      },
      {
        name: 'Oussouye',
        communes: [
          {
            name: 'Oussouye',
            coords: { lat: 12.485, lng: -16.5469 },
            quartiers: ['Oussouye Centre', 'Cap Skirring', 'Cabrousse'],
          },
        ],
      },
    ],
  },
  {
    name: 'Fatick',
    capital: 'Fatick',
    coords: { lat: 14.339, lng: -16.411 },
    departments: [
      {
        name: 'Fatick',
        communes: [
          {
            name: 'Fatick',
            coords: { lat: 14.339, lng: -16.411 },
            quartiers: ['Escale', 'Ndiaye-Ndiaye', 'Darel', 'Logandir'],
          },
        ],
      },
      {
        name: 'Foundiougne',
        communes: [
          {
            name: 'Foundiougne',
            coords: { lat: 14.1333, lng: -16.4667 },
            quartiers: ['Escale', 'Médina', 'Sokone'],
          },
        ],
      },
    ],
  },
  {
    name: 'Kaffrine',
    capital: 'Kaffrine',
    coords: { lat: 14.1059, lng: -15.5508 },
    departments: [
      {
        name: 'Kaffrine',
        communes: [
          {
            name: 'Kaffrine',
            coords: { lat: 14.1059, lng: -15.5508 },
            quartiers: ['Escale', 'Diamaguène', 'Kaffrine 2', 'Médina'],
          },
        ],
      },
    ],
  },
  {
    name: 'Tambacounda',
    capital: 'Tambacounda',
    coords: { lat: 13.7707, lng: -13.6673 },
    departments: [
      {
        name: 'Tambacounda',
        communes: [
          {
            name: 'Tambacounda',
            coords: { lat: 13.7707, lng: -13.6673 },
            quartiers: ['Escale', 'Dépôt', 'Médina Coura', 'Liberté', 'Abattoirs', 'Gourel Diadié'],
          },
        ],
      },
    ],
  },
  {
    name: 'Kolda',
    capital: 'Kolda',
    coords: { lat: 12.8833, lng: -14.95 },
    departments: [
      {
        name: 'Kolda',
        communes: [
          {
            name: 'Kolda',
            coords: { lat: 12.8833, lng: -14.95 },
            quartiers: ['Escale', 'Sikilo', 'Gadapara', 'Hilèle', 'Bouna Kane'],
          },
        ],
      },
    ],
  },
  {
    name: 'Sédhiou',
    capital: 'Sédhiou',
    coords: { lat: 12.7081, lng: -15.5569 },
    departments: [
      {
        name: 'Sédhiou',
        communes: [
          {
            name: 'Sédhiou',
            coords: { lat: 12.7081, lng: -15.5569 },
            quartiers: ['Escale', 'Morikounda', 'Doumassou', 'Santassou'],
          },
        ],
      },
    ],
  },
  {
    name: 'Matam',
    capital: 'Matam',
    coords: { lat: 15.6559, lng: -13.2554 },
    departments: [
      {
        name: 'Matam',
        communes: [
          {
            name: 'Matam',
            coords: { lat: 15.6559, lng: -13.2554 },
            quartiers: ['Escale', 'Ourossogui', 'Navélane', 'Soubalo'],
          },
        ],
      },
    ],
  },
  {
    name: 'Kédougou',
    capital: 'Kédougou',
    coords: { lat: 12.5556, lng: -12.1808 },
    departments: [
      {
        name: 'Kédougou',
        communes: [
          {
            name: 'Kédougou',
            coords: { lat: 12.5556, lng: -12.1808 },
            quartiers: ['Escale', 'Dandé Mayo', 'Tripano', 'Dalaba'],
          },
        ],
      },
    ],
  },
];

export const REGION_NAMES: string[] = SENEGAL_REGIONS.map((r) => r.name);

export function getRegionData(regionName?: string): RegionData | undefined {
  if (!regionName) return undefined;
  const target = regionName.trim().toLowerCase();
  return SENEGAL_REGIONS.find(
    (r) => r.name.toLowerCase() === target || r.capital.toLowerCase() === target
  );
}

export function getDepartments(regionName?: string): string[] {
  const region = getRegionData(regionName);
  return region ? region.departments.map((d) => d.name) : [];
}

export function getCommunes(regionName?: string, departmentName?: string): string[] {
  const region = getRegionData(regionName);
  if (!region) return [];
  if (departmentName) {
    const dept = region.departments.find(
      (d) => d.name.toLowerCase() === departmentName.trim().toLowerCase()
    );
    return dept ? dept.communes.map((c) => c.name) : [];
  }
  return region.departments.flatMap((d) => d.communes.map((c) => c.name));
}

export function getQuartiers(
  regionName?: string,
  departmentName?: string,
  communeName?: string
): string[] {
  const region = getRegionData(regionName);
  if (!region) return [];
  const depts = departmentName
    ? region.departments.filter(
        (d) => d.name.toLowerCase() === departmentName.trim().toLowerCase()
      )
    : region.departments;
  const communes = depts.flatMap((d) => d.communes);
  if (communeName) {
    const commune = communes.find(
      (c) => c.name.toLowerCase() === communeName.trim().toLowerCase()
    );
    return commune ? commune.quartiers : [];
  }
  return Array.from(new Set(communes.flatMap((c) => c.quartiers)));
}

export function getAllCities(): string[] {
  const set = new Set<string>();
  SENEGAL_REGIONS.forEach((r) => {
    set.add(r.capital);
    r.departments.forEach((d) => {
      d.communes.forEach((c) => set.add(c.name));
    });
  });
  return Array.from(set).sort((a, b) => a.localeCompare(b, 'fr'));
}

export function getMajorMarketCities(): string[] {
  return [
    'Dakar',
    'Pikine',
    'Guédiawaye',
    'Keur Massar',
    'Rufisque',
    'Thiès',
    'Mbour',
    'Louga',
    'Saint-Louis',
    'Touba',
    'Diourbel',
    'Kaolack',
    'Ziguinchor',
    'Fatick',
    'Kaffrine',
    'Tambacounda',
    'Kolda',
    'Sédhiou',
    'Matam',
    'Kédougou',
  ];
}

export function normalizeCityName(value?: string): string {
  return (value || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/**
 * Résout des coordonnées approximatives à partir d'une localisation hiérarchique
 * (sans exposition de position GPS exacte si non fournie).
 */
export function getCoordsForLocation(loc: {
  region?: string;
  department?: string;
  commune?: string;
  city?: string;
}): LocationCoords | null {
  const region = getRegionData(loc.region || loc.city);
  if (region) {
    const targetCommune = normalizeCityName(loc.commune || loc.city);
    if (targetCommune) {
      for (const d of region.departments) {
        const c = d.communes.find((cm) => normalizeCityName(cm.name) === targetCommune);
        if (c?.coords) return c.coords;
      }
    }
    return region.coords;
  }

  // Recherche transverse par nom de commune ou de ville
  const target = normalizeCityName(loc.commune || loc.city);
  if (target) {
    for (const r of SENEGAL_REGIONS) {
      for (const d of r.departments) {
        const c = d.communes.find((cm) => normalizeCityName(cm.name) === target);
        if (c?.coords) return c.coords;
      }
      if (normalizeCityName(r.capital) === target || normalizeCityName(r.name) === target) {
        return r.coords;
      }
    }
  }
  return null;
}

export function inferRegionFromCity(city?: string): string | undefined {
  const target = normalizeCityName(city);
  if (!target) return undefined;
  for (const r of SENEGAL_REGIONS) {
    if (normalizeCityName(r.name) === target || normalizeCityName(r.capital) === target) {
      return r.name;
    }
    for (const d of r.departments) {
      if (normalizeCityName(d.name) === target) return r.name;
      for (const c of d.communes) {
        if (normalizeCityName(c.name) === target) return r.name;
      }
    }
  }
  return undefined;
}

export function haversineDistanceKm(a: LocationCoords, b: LocationCoords): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
