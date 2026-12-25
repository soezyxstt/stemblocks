import type { Entry } from "./index.ts";

const rows: Entry[] = [
  {"id": "pipe/cast-iron", "name": "Cast iron", "source": "epanet", "condition": "New pipe, Darcy-Weisbach absolute roughness", "properties": {"epsilon": {"value": 0.25908, "unit": "mm"}}},
  {"id": "pipe/galvanized-iron", "name": "Galvanized iron", "source": "epanet", "condition": "New pipe, Darcy-Weisbach absolute roughness", "properties": {"epsilon": {"value": 0.1524, "unit": "mm"}}},
  {"id": "pipe/plastic", "name": "Plastic", "source": "epanet", "condition": "New pipe, Darcy-Weisbach absolute roughness", "properties": {"epsilon": {"value": 0.001524, "unit": "mm"}}},
  {"id": "pipe/steel", "name": "Steel", "source": "epanet", "condition": "New pipe, Darcy-Weisbach absolute roughness", "properties": {"epsilon": {"value": 0.04572, "unit": "mm"}}},
];
export default rows;
