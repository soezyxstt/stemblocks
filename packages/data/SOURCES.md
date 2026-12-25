# Sources

The exported sources list gives titles, publishers, years, URLs and terms. For live pages the year is the retrieval year.

- NIST CODATA 2022. Values with trailing dots stop at the last digit shown.
- Periodictable 2.1.0 uses CIAAW 2021 abridged weights and Cordero covalent radii. No isotope mass numbers stand in for missing standard weights.
- NIST X-ray attenuation tables 1 and 2 give model densities. These are nominal inputs, not measured ranges. Exclude the arbitrary values for At and Fr.
- Berkeley Lab Buildings supplies fixed thermal model inputs. No design strength is implied.
- EPA EPANET Table 3.2 gives new pipe roughness in thousandths of a foot. Multiply by 0.3048 for millimetres.
- NASA Glenn gives a teaching fit for the troposphere. Use its Celsius equations for pressure and density, then convert temperature to kelvin.
- JPL Planetary Physical Parameters gives equatorial radii and gravity.
- CoolProp 8.1.0 PropsSI at 101325 Pa. Sample D, V, L, C and A every 5 K in a single phase. Round to nine significant digits. The independent water check uses [NIST Chemistry WebBook](https://webbook.nist.gov/cgi/fluid.cgi?Action=Data&Wide=on&ID=C7732185&Type=IsoBar&Digits=5&P=1&THigh=305&TLow=300&TInc=5&RefState=DEF&TUnit=K&PUnit=atm&DUnit=kg%2Fm3&HUnit=kJ%2Fkg&WUnit=m%2Fs&VisUnit=uPa*s&STUnit=N%2Fm).
- The R134a coefficients in core/src/fluids.ts match the [CoolProp R134a file](https://github.com/CoolProp/CoolProp/blob/master/dev/fluids/R134a.json) for Tillner-Roth and Baehr. The water equations follow IAPWS IF97.

## OpenStax

Selected facts adapted from OpenStax University Physics, volumes 1 to 3, and Chemistry 2e, Rice University. The linked snapshots use [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The source list links to each module. Names and units were shortened. The elastic records derive Poisson’s ratio from the two approximate moduli for an isotropic model. The wet rubber record uses the midpoint of each interval. The OpenStax facts retain their attribution.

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
