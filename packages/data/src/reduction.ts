import type { Entry } from "./index.ts";

const rows: Entry[] = [
  {"id": "reduction/ag-to-ag", "name": "Ag+ to Ag", "source": "m68870", "condition": "Standard reduction relative to hydrogen electrode", "properties": {"E0": {"value": 0.7996, "unit": "V"}}},
  {"id": "reduction/cu2-to-cu", "name": "Cu2+ to Cu", "source": "m68870", "condition": "Standard reduction relative to hydrogen electrode", "properties": {"E0": {"value": 0.34, "unit": "V"}}},
  {"id": "reduction/fe2-to-fe", "name": "Fe2+ to Fe", "source": "m68870", "condition": "Standard reduction relative to hydrogen electrode", "properties": {"E0": {"value": -0.447, "unit": "V"}}},
  {"id": "reduction/fe3-to-fe2", "name": "Fe3+ to Fe2+", "source": "m68870", "condition": "Standard reduction relative to hydrogen electrode", "properties": {"E0": {"value": 0.771, "unit": "V"}}},
  {"id": "reduction/zn2-to-zn", "name": "Zn2+ to Zn", "source": "m68870", "condition": "Standard reduction relative to hydrogen electrode", "properties": {"E0": {"value": -0.7618, "unit": "V"}}},
  {"id": "reduction/o2-to-h2o", "name": "O2 + 4H+ to 2H2O", "also": "oxygen water fuel cell", "source": "m68870", "condition": "Standard reduction relative to hydrogen electrode", "properties": {"E0": {"value": 1.229, "unit": "V"}}},
  {"id": "reduction/li-to-li", "name": "Li+ to Li", "also": "lithium battery", "source": "m68870", "condition": "Standard reduction relative to hydrogen electrode", "properties": {"E0": {"value": -3.04, "unit": "V"}}},
];
export default rows;
