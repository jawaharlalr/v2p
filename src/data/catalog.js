export const MATERIALS = [
  {
    id: 'PLA',
    name: 'PLA',
    fullName: 'Polylactic Acid (PLA+)',
    technology: 'FDM',
    tagline: 'Reliable dimensional accuracy and crisp surface edges for fit-checks and enclosures.',
    pricePerGram: 1.0,
    ratePerMinute: 1.6,
    densityGcm3: 1.24,
    strength: 72,
    flexibility: 35,
    heatResistance: 50,
    finish: 'Semi-matte extruded',
    leadTime: '2–3 business days',
    useCases: ['Concept models', 'Non-load enclosures', 'Assembly jigs', 'Scale mockups'],
    badge: 'Standard',
  },
  {
    id: 'PETG',
    name: 'PETG',
    fullName: 'Glycol-Modified PET (PETG)',
    technology: 'FDM',
    tagline: 'Moisture-resistant thermoplastic with strong layer bonding for mechanical housings.',
    pricePerGram: 1.5,
    ratePerMinute: 1.9,
    densityGcm3: 1.27,
    strength: 82,
    flexibility: 60,
    heatResistance: 72,
    finish: 'Semi-gloss smooth',
    leadTime: '2–3 business days',
    useCases: ['Sensor brackets', 'Outdoor mounts', 'Snap-fit covers', 'Fluid manifolds'],
    badge: 'Durable',
  },
  {
    id: 'TPU',
    name: 'TPU',
    fullName: 'Thermoplastic Polyurethane (95A)',
    technology: 'FDM',
    tagline: 'Flexible elastomer built for vibration damping, gaskets, grips, and impact bumpers.',
    pricePerGram: 2.5,
    ratePerMinute: 2.4,
    densityGcm3: 1.21,
    strength: 74,
    flexibility: 94,
    heatResistance: 68,
    finish: 'Satin flexible',
    leadTime: '3–4 business days',
    useCases: ['Vibration mounts', 'Protective boots', 'Custom gaskets', 'Flexible couplings'],
    badge: 'Flexible 95A',
  },
];

export const TECHNOLOGIES = [
  {
    id: 'FDM',
    name: 'FDM',
    fullName: 'Fused Deposition Modeling',
    rateMultiplier: 1.0,
    summary:
      'Extruded engineering thermoplastics suited for durable brackets, flexible TPU parts, and enclosures.',
    tolerance: '±0.20 mm',
    maxBuildVolume: '220 × 220 × 250 mm',
    printerModel: 'Creality Ender-3 V3 SE',
    slicerEngine: 'Creality Print',
    nozzleDiameter: '0.4 mm',
    filamentDiameter: '1.75 mm',
    minLayerHeight: '0.12 mm',
    leadTime: '2–3 Days',
    supportedMaterials: ['PLA', 'PETG', 'TPU'],
    defaultMaterial: 'PLA',
    highlights: [
      'Economical unit rates for prototypes and small-batch runs',
      'Configurable infill density from 10% to 100% solid core',
      'Supports rigid PLA, tough PETG, and 95A flexible TPU filaments',
    ],
  },
];

export const INFILL_OPTIONS = [10, 15, 20, 40, 60, 100];

export const PRINT_QUALITIES = [
  {
    id: 'fine',
    label: 'Fine Detail',
    layerHeight: '0.12',
    description: '0.12 mm layers for smooth curves and fine detail',
  },
  {
    id: 'optimal',
    label: 'Optimal Smooth',
    layerHeight: '0.16',
    description: '0.16 mm balanced cosmetic finish & strength',
  },
  {
    id: 'standard',
    label: 'Standard',
    layerHeight: '0.2',
    description: '0.20 mm balanced speed & finish',
  },
  {
    id: 'draft',
    label: 'Draft Fast',
    layerHeight: '0.28',
    description: '0.28 mm rapid prototyping layers',
  },
];

export const INFILL_PATTERNS = [
  { id: 'gyroid', name: 'Gyroid' },
  { id: 'grid', name: 'Grid' },
  { id: 'zig-zag', name: 'Zig-Zag' },
  { id: 'rectilinear', name: 'Rectilinear' },
  { id: 'cubic', name: 'Cubic' },
  { id: 'triangles', name: 'Triangles' },
  { id: 'honeycomb', name: 'Honeycomb' },
];

export const INTENDED_APPLICATIONS = [
  { id: 'functional', name: 'Functional Part' },
  { id: 'decorative', name: 'Decorative / Display' },
  { id: 'load_bearing', name: 'Load-Bearing / Structural' },
];

export const ORIENTATION_PRESETS = [
  { id: 'recommended', name: 'Recommended (Balanced)' },
  { id: 'max_strength', name: 'Maximum Strength' },
  { id: 'best_surface', name: 'Best Surface Quality' },
  { id: 'original', name: 'Original Orientation' },
];

export const LAYER_HEIGHTS = [
  {
    value: '0.12',
    label: '0.12',
    title: 'Fine Detail',
    qualityId: 'fine',
    description: 'Smooth curves & fine threads',
    timeMultiplier: 1.55,
  },
  {
    value: '0.16',
    label: '0.16',
    title: 'Optimal',
    qualityId: 'optimal',
    description: 'Fine cosmetic finish',
    timeMultiplier: 1.25,
  },
  {
    value: '0.2',
    label: '0.2',
    title: 'Standard',
    qualityId: 'standard',
    description: 'Balanced speed & finish',
    timeMultiplier: 1.0,
  },
  {
    value: '0.28',
    label: '0.28',
    title: 'Draft Fit',
    qualityId: 'draft',
    description: 'Fastest & lowest runtime',
    timeMultiplier: 0.75,
  },
];

export const WALL_LOOP_OPTIONS = [2, 3, 4];

export const COLOR_SWATCHES = [
  { id: 'pitch-black', name: 'Pitch Black', hex: '#18181B', bordered: false },
  { id: 'pure-white', name: 'Pure White', hex: '#FAFAFA', bordered: true },
  { id: 'safety-orange', name: 'Flame Orange', hex: '#FC5E00', bordered: false },
  { id: 'industrial-grey', name: 'Industrial Grey', hex: '#71717A', bordered: false },
  { id: 'cobalt-blue', name: 'Cobalt Blue', hex: '#2563EB', bordered: false },
  { id: 'forest-green', name: 'Forest Green', hex: '#059669', bordered: false },
];

export const PARAMETER_TOOLTIPS = {
  technology:
    'Fused Deposition Modeling (FDM) — extruded thermoplastics suited for functional prototypes and end-use parts.',
  material:
    'Select FDM polymer strength, flexibility, and durability alongside your filament color.',
  layerHeight:
    'Vertical slice thickness per pass. Thinner layers (0.12 mm) improve surface smoothness; thicker layers (0.28 mm) print faster at lower cost.',
  infill:
    'Internal lattice density from 10% (lightweight display) to 100% (completely solid structural part).',
  scale:
    'Uniformly scales your uploaded model dimensions (10% to 500%). Volume and pricing adjust proportionally.',
  supports:
    'Automatically generates breakaway support structures beneath steep overhangs above 45 degrees.',
  walls:
    'Number of solid outer perimeter shells surrounding the infill core. Higher wall counts increase strength and stiffness.',
};

export const ORDER_STAGES = [
  { key: 'Order Placed', label: 'Order Placed' },
  { key: 'Printing', label: 'Printing' },
  { key: 'Packed', label: 'Packed' },
  { key: 'Delivered', label: 'Delivered' },
];

export function getMaterialById(materialId) {
  return MATERIALS.find((m) => m.id === materialId) || MATERIALS[0];
}

export function getTechnologyById(techId) {
  return TECHNOLOGIES.find((t) => t.id === techId) || TECHNOLOGIES[0];
}
