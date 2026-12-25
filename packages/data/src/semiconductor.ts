import type { Entry } from "./index.ts";

const rows: Entry[] = [
  {"id": "semiconductor/si", "name": "Si", "source": "m58599", "condition": "Band gap at 300 K", "properties": {"Eg": {"value": 1.14, "unit": "eV"}}},
  {"id": "semiconductor/ge", "name": "Ge", "source": "m58599", "condition": "Band gap at 300 K", "properties": {"Eg": {"value": 0.67, "unit": "eV"}}},
  {"id": "semiconductor/gaas", "name": "GaAs", "source": "m58599", "condition": "Band gap at 300 K", "properties": {"Eg": {"value": 1.43, "unit": "eV"}}},
  {"id": "semiconductor/gap", "name": "GaP", "source": "m58599", "condition": "Band gap at 300 K", "properties": {"Eg": {"value": 2.26, "unit": "eV"}}},
  {"id": "semiconductor/gasb", "name": "GaSb", "source": "m58599", "condition": "Band gap at 300 K", "properties": {"Eg": {"value": 0.69, "unit": "eV"}}},
  {"id": "semiconductor/inas", "name": "InAs", "source": "m58599", "condition": "Band gap at 300 K", "properties": {"Eg": {"value": 0.35, "unit": "eV"}}},
  {"id": "semiconductor/inp", "name": "InP", "source": "m58599", "condition": "Band gap at 300 K", "properties": {"Eg": {"value": 1.35, "unit": "eV"}}},
  {"id": "semiconductor/insb", "name": "InSb", "source": "m58599", "condition": "Band gap at 300 K", "properties": {"Eg": {"value": 0.16, "unit": "eV"}}},
];
export default rows;
