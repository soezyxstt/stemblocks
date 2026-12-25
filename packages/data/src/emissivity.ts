import type { Entry } from "./index.ts";

const rows: Entry[] = [
  {"id": "emissivity/tungsten-lamp-filament", "name": "Tungsten lamp filament", "source": "cezairliyan71", "condition": "Total hemispherical emittance of tungsten at 2800 K (2300 to 3000 K range)", "properties": {"emissivity": {"value": 0.34, "unit": "1", "typical": true, "range": [0.326, 0.346]}}},
  {"id": "emissivity/carbon-black", "name": "Carbon black", "source": "m58389", "condition": "Approximate radiation model input", "properties": {"emissivity": {"value": 0.95, "unit": "1"}}},
  {"id": "emissivity/human-skin-infrared", "name": "Human skin infrared", "source": "m58389", "condition": "Approximate radiation model input", "properties": {"emissivity": {"value": 0.97, "unit": "1"}}},
];
export default rows;
