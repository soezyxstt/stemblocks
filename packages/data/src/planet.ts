import type { Entry } from "./index.ts";

const rows: Entry[] = [
  {"id": "planet/mercury", "name": "Mercury", "source": "jpl", "condition": "Equatorial surface", "properties": {"radius": {"value": 2440.53, "unit": "km"}, "g": {"value": 3.7, "unit": "m/s^2", "condition": "Equatorial surface, without rotation"}}},
  {"id": "planet/venus", "name": "Venus", "source": "jpl", "condition": "Equatorial surface", "properties": {"radius": {"value": 6051.8, "unit": "km"}, "g": {"value": 8.87, "unit": "m/s^2", "condition": "Equatorial surface, without rotation"}}},
  {"id": "planet/earth", "name": "Earth", "source": "jpl", "condition": "Equatorial surface", "properties": {"radius": {"value": 6378.1366, "unit": "km"}, "g": {"value": 9.8, "unit": "m/s^2", "condition": "Equatorial surface, without rotation"}}},
  {"id": "planet/mars", "name": "Mars", "source": "jpl", "condition": "Equatorial surface", "properties": {"radius": {"value": 3396.19, "unit": "km"}, "g": {"value": 3.71, "unit": "m/s^2", "condition": "Equatorial surface, without rotation"}}},
  {"id": "planet/jupiter", "name": "Jupiter", "source": "jpl", "condition": "Equatorial surface", "properties": {"radius": {"value": 71492.0, "unit": "km"}, "g": {"value": 24.79, "unit": "m/s^2", "condition": "Equatorial surface, without rotation"}}},
  {"id": "planet/saturn", "name": "Saturn", "source": "jpl", "condition": "Equatorial surface", "properties": {"radius": {"value": 60268.0, "unit": "km"}, "g": {"value": 10.44, "unit": "m/s^2", "condition": "Equatorial surface, without rotation"}}},
  {"id": "planet/uranus", "name": "Uranus", "source": "jpl", "condition": "Equatorial surface", "properties": {"radius": {"value": 25559.0, "unit": "km"}, "g": {"value": 8.87, "unit": "m/s^2", "condition": "Equatorial surface, without rotation"}}},
  {"id": "planet/neptune", "name": "Neptune", "source": "jpl", "condition": "Equatorial surface", "properties": {"radius": {"value": 24764.0, "unit": "km"}, "g": {"value": 11.15, "unit": "m/s^2", "condition": "Equatorial surface, without rotation"}}},
  {"id": "planet/moon", "name": "Moon", "also": "lunar", "source": "nssdca", "condition": "Equatorial surface, NASA Moon Fact Sheet", "properties": {"radius": {"value": 1738.1, "unit": "km"}, "g": {"value": 1.62, "unit": "m/s^2", "condition": "Equatorial surface, without rotation"}}},
  {"id": "planet/sun", "name": "Sun", "also": "solar star", "source": "nssdca", "condition": "Photosphere, NASA Sun Fact Sheet", "properties": {"radius": {"value": 695700, "unit": "km", "condition": "Volumetric mean radius"}, "g": {"value": 274.0, "unit": "m/s^2", "condition": "Equatorial photosphere, without rotation"}, "mass": {"value": 1.9884e+30, "unit": "kg"}}},
];
export default rows;
