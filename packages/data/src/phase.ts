import type { Entry } from "./index.ts";

const rows: Entry[] = [
  {"id": "phase/water", "name": "Water", "also": "H2O ice steam", "source": "m58388", "condition": "Normal phase transitions at 1 atm", "properties": {"melting": {"value": 273.15, "unit": "K"}, "boiling": {"value": 373.15, "unit": "K"}, "fusion": {"value": 334, "unit": "kJ/kg"}, "vaporization": {"value": 2256, "unit": "kJ/kg"}}},
  {"id": "phase/ethanol", "name": "Ethanol", "also": "C2H5OH ethyl alcohol", "source": "m58388", "condition": "Normal phase transitions at 1 atm", "properties": {"melting": {"value": 159.15, "unit": "K"}, "boiling": {"value": 351.45, "unit": "K"}, "fusion": {"value": 104, "unit": "kJ/kg"}, "vaporization": {"value": 854, "unit": "kJ/kg"}}},
  {"id": "phase/ammonia", "name": "Ammonia", "also": "NH3", "source": "m58388", "condition": "Normal phase transitions at 1 atm", "properties": {"melting": {"value": 195.49, "unit": "K", "source": "webbook", "condition": "Triple point"}, "boiling": {"value": 239.75, "unit": "K"}, "fusion": {"value": 332, "unit": "kJ/kg"}, "vaporization": {"value": 1370, "unit": "kJ/kg"}}},
];
export default rows;
