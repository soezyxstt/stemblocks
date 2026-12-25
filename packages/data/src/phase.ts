import type { Entry } from "./index.ts";

const rows: Entry[] = [
  {"id": "phase/hydrogen", "name": "Hydrogen", "source": "m58388", "condition": "Approximate transitions at 1 atm", "properties": {"melting": {"value": 13.9, "unit": "K"}, "boiling": {"value": 20.2, "unit": "K"}}},
  {"id": "phase/nitrogen", "name": "Nitrogen", "source": "m58388", "condition": "Approximate transitions at 1 atm", "properties": {"melting": {"value": 63.2, "unit": "K"}, "boiling": {"value": 77.4, "unit": "K"}}},
  {"id": "phase/oxygen", "name": "Oxygen", "source": "m58388", "condition": "Approximate transitions at 1 atm", "properties": {"melting": {"value": 54.4, "unit": "K"}, "boiling": {"value": 90.2, "unit": "K"}}},
  {"id": "phase/mercury", "name": "Mercury", "source": "m58388", "condition": "Approximate transitions at 1 atm", "properties": {"melting": {"value": 234.25, "unit": "K"}, "boiling": {"value": 630.15, "unit": "K"}}},
];
export default rows;
