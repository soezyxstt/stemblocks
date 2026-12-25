import type { Entry } from "./index.ts";

const rows: Entry[] = [
  {"id": "formation/co2-gas", "name": "CO2 gas", "source": "m68865", "condition": "Standard enthalpy of formation", "properties": {"Hf": {"value": -393.51, "unit": "kJ/mol"}}},
  {"id": "formation/ch4-gas", "name": "CH4 gas", "source": "m68865", "condition": "Standard enthalpy of formation", "properties": {"Hf": {"value": -74.6, "unit": "kJ/mol"}}},
  {"id": "formation/h2o-liquid", "name": "H2O liquid", "source": "m68865", "condition": "Standard enthalpy of formation", "properties": {"Hf": {"value": -285.83, "unit": "kJ/mol"}}},
  {"id": "formation/h2o-gas", "name": "H2O gas", "source": "m68865", "condition": "Standard enthalpy of formation", "properties": {"Hf": {"value": -241.82, "unit": "kJ/mol"}}},
  {"id": "formation/nh3-gas", "name": "NH3 gas", "source": "m68865", "condition": "Standard enthalpy of formation", "properties": {"Hf": {"value": -45.9, "unit": "kJ/mol"}}},
  {"id": "formation/ethanol-liquid", "name": "C2H5OH liquid", "also": "ethanol ethyl alcohol", "source": "m68865", "condition": "Standard enthalpy of formation", "properties": {"Hf": {"value": -277.6, "unit": "kJ/mol"}}},
];
export default rows;
