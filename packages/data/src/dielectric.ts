import type { Entry } from "./index.ts";

const rows: Entry[] = [
  {"id": "dielectric/dry-air-1-atm", "name": "Dry air 1 atm", "source": "m58452", "condition": "Room temperature textbook approximation", "properties": {"epsilonR": {"value": 1.00059, "unit": "1"}}},
  {"id": "dielectric/nylon", "name": "Nylon", "source": "m58452", "condition": "Room temperature textbook approximation", "properties": {"epsilonR": {"value": 3.4, "unit": "1"}}},
  {"id": "dielectric/paper", "name": "Paper", "source": "m58452", "condition": "Room temperature textbook approximation", "properties": {"epsilonR": {"value": 3.7, "unit": "1"}}},
  {"id": "dielectric/fused-quartz", "name": "Fused quartz", "source": "m58452", "condition": "Room temperature textbook approximation", "properties": {"epsilonR": {"value": 3.78, "unit": "1"}}},
  {"id": "dielectric/diamond", "name": "Diamond", "source": "m58452", "condition": "Room temperature textbook approximation", "properties": {"epsilonR": {"value": 5.5, "unit": "1"}}},
  {"id": "dielectric/water", "name": "Water", "source": "m58452", "condition": "Room temperature textbook approximation", "properties": {"epsilonR": {"value": 80, "unit": "1"}}},
];
export default rows;
