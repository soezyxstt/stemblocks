import type { Entry } from "./index.ts";

const rows: Entry[] = [
  {"id": "reduction/ag-to-ag", "name": "Ag+ to Ag", "source": "m68870", "condition": "Standard reduction relative to hydrogen electrode", "properties": {"E0": {"value": 0.7996, "unit": "V"}}},
  {"id": "reduction/cu2-to-cu", "name": "Cu2+ to Cu", "source": "m68870", "condition": "Standard reduction relative to hydrogen electrode", "properties": {"E0": {"value": 0.34, "unit": "V"}}},
  {"id": "reduction/fe2-to-fe", "name": "Fe2+ to Fe", "source": "m68870", "condition": "Standard reduction relative to hydrogen electrode", "properties": {"E0": {"value": -0.447, "unit": "V"}}},
  {"id": "reduction/fe3-to-fe2", "name": "Fe3+ to Fe2+", "source": "m68870", "condition": "Standard reduction relative to hydrogen electrode", "properties": {"E0": {"value": 0.771, "unit": "V"}}},
  {"id": "reduction/zn2-to-zn", "name": "Zn2+ to Zn", "source": "m68870", "condition": "Standard reduction relative to hydrogen electrode", "properties": {"E0": {"value": -0.7618, "unit": "V"}}},
];
export default rows;
