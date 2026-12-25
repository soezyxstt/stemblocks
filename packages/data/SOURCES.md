# Sources

The exported sources list gives titles, publishers, years, URLs and terms. For live pages the year is the retrieval year.

- NIST CODATA 2022. Values with trailing dots stop at the last digit shown. The Coulomb constant follows from the permittivity. The tests recompute the constants that depend on others.
- NIST SP 811, Appendix B.8, for the units. Factors come from the exact definitions, and the tests compare them with the seven digits of the guide. The acre uses the international foot.
- JPL Astrodynamic Parameters for the astronomical unit, the year and the products GM. Masses are GM over G of CODATA, to five digits, because G is not known better.
- Periodictable 2.1.0 uses CIAAW 2021 abridged weights and Cordero covalent radii. No isotope mass numbers stand in for missing standard weights.
- NIST X-ray attenuation tables 1 and 2 give model densities (including ICRU-44 whole blood, porous graphite and red phosphorus). These are nominal inputs, not measured ranges. Exclude the arbitrary values for At and Fr.
- Berkeley Lab Buildings supplies fixed thermal model inputs. No design strength is implied.
- EPA EPANET Table 3.2 gives new pipe roughness in thousandths of a foot. Multiply by 0.3048 for millimetres.
- U.S. Standard Atmosphere, 1976 (NOAA-S/T 76-1562, public domain) defines temperature, pressure and density from 0 to 11000 m geopotential altitude using its defining constants (T0 = 288.15 K, P0 = 101325 Pa, g0 = 9.80665 m/s^2, M0 = 28.9644 kg/kmol, R* = 8314.32 J/(kmol*K), L = -0.0065 K/m).
- JPL Planetary Physical Parameters gives equatorial radii and equatorial gravitational acceleration (GM/R^2, without rotation). NASA NSSDCA Planetary Fact Sheets (public domain) give the Moon and Sun.
- NIST Chemistry WebBook (public domain) supplies the 1 atm fluid property curves for carbon monoxide gas (200 to 500 K) and liquid R134a (170 to 246 K), selected so linear interpolation stays within 0.5 %, plus the ammonia triple point.
- NIST Technical Note 2312 (2025, public domain) gives the ITS-90 freezing point of aluminum (933.473 K) and the atmospheric sublimation point of arsenic (887 K; 1090 K is the triple point at 37 atm), and confirms that carbon has no melting point at 1 atm.
- NBS/NIST NSRDS-NBS 8 (1966, public domain), Table 2b, gives the recommended thermal conductivities of pure aluminum (237 W/m/K at 300 K) and pure copper (401 W/m/K at 273 K).
- NBS/NIST Ledbetter and Naimon, J. Phys. Chem. Ref. Data 3, 897 (1974, public domain), Table 10, gives polycrystalline room-temperature elastic moduli and Poisson's ratio of pure copper.
- NBS/NIST Cezairliyan and McClure, J. Res. NBS 75A, 283 (1971, public domain), Table 2, gives the total hemispherical emittance of tungsten at incandescent temperatures (2300 to 3000 K).
- Special Metals Corporation INCONEL alloy 600 Technical Bulletin, Table 4 (individual published facts), gives consistent room-temperature elastic constants (E, G, nu) for Inconel 600 at 22 C.
- Ioffe Institute NSM Archive (individual published facts) gives the 300 K band gap of silicon (1.12 eV).
- NIST GCR 14-917-30 (2014, public domain), Table 2-7 and Appendix A, gives specified minimum yield and tensile strengths and elastic modulus of ASTM A615 Grade 60 reinforcing steel (converted from 60 ksi, 90 ksi and 29,000 ksi).
- CoolProp 8.1.0 PropsSI at 101325 Pa, D, V, L, C and A in a single phase. Gases go from 200 K, or just above boiling, to 1000 K or the limit of the equation of state. Liquids go from near freezing to near boiling. The temperatures are chosen so that a straight line between two of them stays within 0.5 % of CoolProp. `test/coolprop.json` holds points between them, and the tests compare. Seawater is INCOMP::MITSW at 35 g/kg. The independent water check uses [NIST Chemistry WebBook](https://webbook.nist.gov/cgi/fluid.cgi?Action=Data&Wide=on&ID=C7732185&Type=IsoBar&Digits=5&P=1&THigh=305&TLow=300&TInc=5&RefState=DEF&TUnit=K&PUnit=atm&DUnit=kg%2Fm3&HUnit=kJ%2Fkg&WUnit=m%2Fs&VisUnit=uPa*s&STUnit=N%2Fm).
- NIST IR 8263 measures a turbine engine oil, MIL-PRF-23699. A smooth fit goes through its tables from 300 to 400 K. It deviates by at most 2.8 % in viscosity, 0.6 % in conductivity and 0.4 % in heat capacity.
- Two ThermoML files give the measured viscosity and density of glycerol. The viscosity is a Vogel fit to 12 points. It deviates by at most 3.3 %. The measurements have an uncertainty of 3 %.
- PubChem Periodic Table gives electronegativity, first ionization energy, melting and boiling point and density of the elements. PubChem is a service of the US National Library of Medicine. [NCBI policy](https://www.ncbi.nlm.nih.gov/home/about/policies/) says that US government content is in the public domain and that NCBI sets no limits of its own. Contributors of single records may claim rights. Boiling points of metals that melt above 3000 K differ by some hundred kelvin between references.
- MIL-HDBK-5H gives strength, moduli and density of alloys. Strength is the A or S basis of one form, thickness and temper, longitudinal. The condition gives the page of the PDF. Values in ksi and lb/in^3 were converted. The handbook is approved for public release with unlimited distribution.
- NIST Cryogenic Material Properties gives curve fits for 304, 316, 6061-T6 and OFHC copper, taken at 293 K. On NIST's 316 page, the thermal conductivity polynomial uses the same shared austenitic 304/316 coefficients as 304; the condition notes this. The 6061-T6 specific heat polynomial is omitted at 293 K because the cryogenic fit overshoots room-temperature values by ~5 % near its 300 K endpoint.
- USDA Wood Handbook, 1999, Table 4-3a gives clear wood at 12 % moisture. Density follows from the specific gravity and 12 % water.
- FHWA-NHI-06-088 gives compacted soils (Table 5-15), typical moduli of soils (Table 5-16) and intact rock (Tables 5-21 and 5-22). FHWA-HIF-16-002 gives bridge steels. FP-14 gives minimum strengths of concrete classes.
- Rosetta 1.2 gives the mean hydraulic parameters of the USDA texture classes.

## Not included

- No open source was found for the viscosity and conductivity of mercury, neon, krypton, nitrous oxide and acetone. Nitrous oxide and acetone have no record. The others have a record without these properties.
- SAE motor oils, gasoline density, and the dynamic viscosities of olive oil and non-Newtonian whole blood are omitted where OpenStax tables contain known errors or blend variation and no single open primary value exists. Glycerol has no conductivity curve.
- Generic aluminum and CP-1 titanium omit inconsistent shear moduli; 6061-T6 omits the cryogenic-edge `cp` fit; copper has no strength, because it depends on the temper. Concrete has minimum strengths and no mean values.
- Duplicate element densities and phase points are not repeated across `solid/*`, `liquid/*`, `gas/*`, `phase/*` and `element/*` unless the name states a distinct allotrope or phase (for example porous graphite vs crystalline carbon, red vs white phosphorus, R134a vapor vs liquid).

- The R134a coefficients in core/src/fluids.ts match the [CoolProp R134a file](https://github.com/CoolProp/CoolProp/blob/master/dev/fluids/R134a.json) for Tillner-Roth and Baehr. The water equations follow IAPWS IF97.

## OpenStax

Selected facts adapted from OpenStax University Physics, volumes 1 to 3, and Chemistry 2e, Rice University. The linked snapshots use [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The source list links to each module. Names and units were shortened. Generic metals have no Poisson’s ratio, because the rounded moduli give a wrong one. The wet rubber record uses the midpoint of each interval. Solid and liquid specific heats from `m58387` are recorded as `cp` (1 atm) rather than `cv` (correcting a footnote typo in the textbook). Latent heats of fusion and vaporization come from `m58388` for common substances where the table agrees with standard thermochemical references, and temperature coefficients of resistivity come from `m58731`. The OpenStax facts retain their attribution.

## CoolProp

MIT License

Copyright (c) 2012-2018 Ian H. Bell and other CoolProp developers

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Buildings

Modelica Buildings Library. Copyright (c) 1998-2026
Modelica Association,
International Building Performance Simulation Association (IBPSA),
The Regents of the University of California, through Lawrence Berkeley National Laboratory
(subject to receipt of any required approvals from the U.S. Dept. of Energy) and
contributors.
All rights reserved.


NOTICE.  This Software was developed under funding from the U.S. Department of Energy and
the U.S. Government consequently retains certain rights.
As such, the U.S. Government has been granted for itself and others acting on its behalf
a paid-up, nonexclusive, irrevocable, worldwide license in the Software
to reproduce, distribute copies to the public, prepare derivative works, and
perform publicly and display publicly, and to permit other to do so.


Redistribution and use in source and binary forms, with or without modification,
are permitted provided that the following conditions are met:



Redistributions of source code must retain the above copyright notice,
this list of conditions and the following disclaimer.


Redistributions in binary form must reproduce the above copyright notice,
this list of conditions and the following disclaimer
in the documentation and/or other materials provided with the distribution.


Neither the names of the Modelica Association,
International Building Performance Simulation Association (IBPSA),
the University of California,
Lawrence Berkeley National Laboratory,
U.S. Dept. of Energy,
nor the names of its contributors
may be used to endorse or promote products derived from this software
without specific prior written permission.



THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO,
THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED.
IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS
BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION)
HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT,
STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING
IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.


You are under no obligation whatsoever to provide any bug fixes, patches,
or upgrades to the features, functionality or performance of the source code
("Enhancements") to anyone; however, if you choose to make your Enhancements
available either publicly, or directly to Lawrence Berkeley National
Laboratory, without imposing a separate written license agreement for such
Enhancements, then you hereby grant the following license: a non-exclusive,
royalty-free perpetual license to install, use, modify, prepare derivative
works, incorporate into other computer software, distribute, and sublicense
such enhancements or derivative works thereof, in binary and source code form.
