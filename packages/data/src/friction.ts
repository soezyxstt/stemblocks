import type { Entry } from "./index.ts";

const rows: Entry[] = [
  {"id": "friction/rubber-on-dry-concrete", "name": "Rubber on dry concrete", "source": "m58304", "condition": "Approximate contact pair for classroom calculations", "properties": {"static": {"value": 1, "unit": "1"}, "kinetic": {"value": 0.7, "unit": "1"}}},
  {"id": "friction/wood-on-wood", "name": "Wood on wood", "source": "m58304", "condition": "Approximate contact pair for classroom calculations", "properties": {"static": {"value": 0.5, "unit": "1"}, "kinetic": {"value": 0.3, "unit": "1"}}},
  {"id": "friction/steel-on-steel-dry", "name": "Steel on steel dry", "source": "m58304", "condition": "Approximate contact pair for classroom calculations", "properties": {"static": {"value": 0.6, "unit": "1"}, "kinetic": {"value": 0.3, "unit": "1"}}},
  {"id": "friction/steel-on-steel-oiled", "name": "Steel on steel oiled", "source": "m58304", "condition": "Approximate contact pair for classroom calculations", "properties": {"static": {"value": 0.05, "unit": "1"}, "kinetic": {"value": 0.03, "unit": "1"}}},
  {"id": "friction/ice-on-ice", "name": "Ice on ice", "source": "m58304", "condition": "Approximate contact pair for classroom calculations", "properties": {"static": {"value": 0.1, "unit": "1"}, "kinetic": {"value": 0.03, "unit": "1"}}},
  {"id": "friction/steel-on-ice", "name": "Steel on ice", "source": "m58304", "condition": "Approximate contact pair for classroom calculations", "properties": {"static": {"value": 0.4, "unit": "1"}, "kinetic": {"value": 0.02, "unit": "1"}}},
  {"id": "friction/rubber-on-wet-concrete", "name": "Rubber on wet concrete", "source": "m58304", "condition": "Typical wet contact. Values are midpoints of the reported ranges.", "properties": {"static": {"value": 0.6, "unit": "1", "typical": true, "range": [0.5, 0.7]}, "kinetic": {"value": 0.4, "unit": "1", "typical": true, "range": [0.3, 0.5]}}},
];
export default rows;
