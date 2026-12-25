import type { Entry } from "./index.ts";

const rows: Entry[] = [
  {"id": "acid/acetic-acid", "name": "Acetic acid", "source": "m68866", "condition": "Aqueous at 25 C", "properties": {"Ka": {"value": 1.8e-05, "unit": "1"}}},
  {"id": "acid/formic-acid", "name": "Formic acid", "source": "m68866", "condition": "Aqueous at 25 C", "properties": {"Ka": {"value": 0.00018, "unit": "1"}}},
  {"id": "acid/hydrofluoric-acid", "name": "Hydrofluoric acid", "source": "m68866", "condition": "Aqueous at 25 C", "properties": {"Ka": {"value": 0.00064, "unit": "1"}}},
  {"id": "acid/hydrocyanic-acid", "name": "Hydrocyanic acid", "source": "m68866", "condition": "Aqueous at 25 C", "properties": {"Ka": {"value": 4.9e-10, "unit": "1"}}},
  {"id": "acid/carbonic-acid", "name": "Carbonic acid", "also": "H2CO3 bicarbonate buffer", "source": "m68866", "condition": "Aqueous at 25 C", "properties": {"Ka1": {"value": 4.3e-07, "unit": "1"}, "Ka2": {"value": 4.7e-11, "unit": "1"}}},
  {"id": "acid/phosphoric-acid", "name": "Phosphoric acid", "also": "H3PO4 phosphate buffer", "source": "m68866", "condition": "Aqueous at 25 C", "properties": {"Ka1": {"value": 0.0075, "unit": "1"}, "Ka2": {"value": 6.2e-08, "unit": "1"}, "Ka3": {"value": 4.2e-13, "unit": "1"}}},
];
export default rows;
