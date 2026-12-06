/**
 * Writes src/tables.ts: the names of the airlines and aircraft types most
 * seen over Spain and Europe, so the widgets say "Ryanair · Boeing 737-800"
 * rather than "RYR · B738". Bounded on purpose: anything else is shown by
 * its code.
 *
 * - Airlines: names from Virtual Radar Server's standing data
 *   (https://github.com/vradarserver/standing-data, airlines/schema-01,
 *   CC0 1.0), for the ICAO designators listed here, with a few shortened or
 *   filled in by hand (NAMES).
 * - Aircraft types: written here by hand from the ICAO designators
 *   (Doc 8643), as manufacturers market them.
 *
 *   git clone --depth 1 https://github.com/vradarserver/standing-data /tmp/sd
 *   node scripts/tables.ts /tmp/sd
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2];
if (!dir) throw new Error('usage: node scripts/tables.ts <standing-data checkout>');

const AIRLINES = `IBE IBS VLG AEA ANE IBB EVE PLM SWT VOE NOS CFG RYR RUK EZY EJU EZS WZZ WMT WUK TRA TVF TVS JAF TUI TOM BAW
VIR EXS LOG DLH EWG GEC AFR HOP KLM MPH SAS NSZ NAX NOZ FIN SWR EDW AUA BEL ITY DLA LOT TAP CSA AEE ROT TAR RAM MAC DAH
AAL DAL UAL ACA UAE QTR ETD THY PGT SXS ETH MSR SVA RJA ELY CTN WIF ICE LGL BCS DHK UPS FDX GTI ABR CLX MSC BOX
NJE VJT GAC TAY SVW AIZ AME CNF SAT BBT MNB SIA CPA JAL KAL CCA CES CSN AVA LAN TAM GLO AZU AIC KQA SAA LBT AMX OMA
KAC GFA ICV NPT CXI BTI AHY QQE HFY AEU AMB`.split(/\s+/);

/** Shorter or missing names. */
const NAMES: Record<string, string> = {
  IBE: 'Iberia',
  VLG: 'Vueling',
  AME: 'Spanish Air Force',
  NAX: 'Norwegian',
  NSZ: 'Norwegian',
  NOZ: 'Norwegian',
  EXS: 'Jet2',
  TUI: 'TUI fly',
  TOM: 'TUI',
  JAF: 'TUI fly Belgium',
  RUK: 'Ryanair UK',
  BCS: 'DHL',
  DHK: 'DHL',
  UPS: 'UPS',
  FDX: 'FedEx',
  ELY: 'El Al',
  TAM: 'LATAM Brasil',
  LAN: 'LATAM',
  GLO: 'Gol',
  AZU: 'Azul',
  IBB: 'Binter',
  EVE: 'Iberojet',
  CXI: 'Corendon',
  SVW: 'Global Jet',
  QQE: 'Qatar Executive',
  HFY: 'Hi Fly',
  AEU: 'Astra Airlines',
  AMB: 'DRF Luftrettung',
  SAT: 'Azores Airlines',
  MAC: 'Air Arabia Maroc',
  ICV: 'Cargolux Italia',
  NPT: 'West Atlantic',
  TAY: 'ASL Airlines',
  ABR: 'ASL Airlines',
  BOX: 'AeroLogic',
};

const TYPES: Record<string, string> = {
  A318: 'Airbus A318', A319: 'Airbus A319', A320: 'Airbus A320', A321: 'Airbus A321',
  A19N: 'Airbus A319neo', A20N: 'Airbus A320neo', A21N: 'Airbus A321neo',
  A306: 'Airbus A300-600', A310: 'Airbus A310',
  A332: 'Airbus A330-200', A333: 'Airbus A330-300', A338: 'Airbus A330-800neo', A339: 'Airbus A330-900neo',
  A343: 'Airbus A340-300', A346: 'Airbus A340-600', A359: 'Airbus A350-900', A35K: 'Airbus A350-1000', A388: 'Airbus A380',
  BCS1: 'Airbus A220-100', BCS3: 'Airbus A220-300',
  B712: 'Boeing 717', B733: 'Boeing 737-300', B734: 'Boeing 737-400', B735: 'Boeing 737-500', B736: 'Boeing 737-600',
  B737: 'Boeing 737-700', B738: 'Boeing 737-800', B739: 'Boeing 737-900',
  B37M: 'Boeing 737 MAX 7', B38M: 'Boeing 737 MAX 8', B39M: 'Boeing 737 MAX 9', B3XM: 'Boeing 737 MAX 10',
  B752: 'Boeing 757-200', B753: 'Boeing 757-300', B762: 'Boeing 767-200', B763: 'Boeing 767-300', B764: 'Boeing 767-400',
  B772: 'Boeing 777-200', B773: 'Boeing 777-300', B77L: 'Boeing 777-200LR', B77W: 'Boeing 777-300ER', B779: 'Boeing 777-9',
  B788: 'Boeing 787-8', B789: 'Boeing 787-9', B78X: 'Boeing 787-10', B744: 'Boeing 747-400', B748: 'Boeing 747-8',
  E170: 'Embraer 170', E175: 'Embraer 175', E190: 'Embraer 190', E195: 'Embraer 195', E290: 'Embraer E190-E2', E295: 'Embraer E195-E2',
  E145: 'Embraer ERJ-145', E135: 'Embraer ERJ-135', E35L: 'Embraer Legacy 600', E55P: 'Embraer Phenom 300', E50P: 'Embraer Phenom 100',
  CRJ2: 'Bombardier CRJ200', CRJ7: 'Bombardier CRJ700', CRJ9: 'Bombardier CRJ900', CRJX: 'Bombardier CRJ1000',
  AT43: 'ATR 42-300', AT45: 'ATR 42-500', AT46: 'ATR 42-600', AT72: 'ATR 72', AT75: 'ATR 72-500', AT76: 'ATR 72-600',
  DH8D: 'De Havilland Dash 8-400', SB20: 'Saab 2000', SF34: 'Saab 340', F100: 'Fokker 100', RJ85: 'Avro RJ85', SU95: 'Sukhoi Superjet 100',
  C130: 'Lockheed C-130 Hercules', C30J: 'Lockheed Martin C-130J', A400: 'Airbus A400M', C295: 'Airbus C295', CN35: 'Airbus CN235',
  A3ST: 'Airbus Beluga', A337: 'Airbus BelugaXL', MRTT: 'Airbus A330 MRTT', K35R: 'Boeing KC-135',
  EUFI: 'Eurofighter Typhoon', F18H: 'Boeing F/A-18 Hornet', HAWK: 'BAE Hawk', PC21: 'Pilatus PC-21', C101: 'CASA C-101',
  CL2T: 'Canadair CL-415', CL4T: 'DHC-515 Firefighter',
  C25A: 'Cessna Citation CJ2', C25B: 'Cessna Citation CJ3', C25C: 'Cessna Citation CJ4', C510: 'Cessna Citation Mustang',
  C525: 'Cessna Citation CJ1', C560: 'Cessna Citation V', C56X: 'Cessna Citation Excel', C680: 'Cessna Citation Sovereign',
  C68A: 'Cessna Citation Latitude', C700: 'Cessna Citation Longitude', C750: 'Cessna Citation X',
  CL30: 'Bombardier Challenger 300', CL35: 'Bombardier Challenger 350', CL60: 'Bombardier Challenger 600',
  GLEX: 'Bombardier Global Express', GL5T: 'Bombardier Global 5000', GL7T: 'Bombardier Global 7500',
  GLF4: 'Gulfstream IV', GLF5: 'Gulfstream V', GLF6: 'Gulfstream G650', G280: 'Gulfstream G280',
  F2TH: 'Dassault Falcon 2000', F900: 'Dassault Falcon 900', FA7X: 'Dassault Falcon 7X', FA8X: 'Dassault Falcon 8X',
  LJ45: 'Learjet 45', LJ60: 'Learjet 60', LJ75: 'Learjet 75', PC12: 'Pilatus PC-12', PC24: 'Pilatus PC-24',
  BE20: 'Beechcraft King Air 200', B350: 'Beechcraft King Air 350', BE9L: 'Beechcraft King Air 90',
  C152: 'Cessna 152', C172: 'Cessna 172', C182: 'Cessna 182', C208: 'Cessna Caravan', P28A: 'Piper Cherokee',
  DA40: 'Diamond DA40', DA42: 'Diamond DA42', DA62: 'Diamond DA62', SR22: 'Cirrus SR22', TBM9: 'Daher TBM 900', TBM8: 'Daher TBM 850',
  EC35: 'Airbus H135', EC45: 'Airbus H145', EC30: 'Airbus H130', EC55: 'Airbus H155', EC75: 'Airbus H175', H160: 'Airbus H160',
  AS32: 'Airbus Super Puma', AS50: 'Airbus H125', AS65: 'Airbus Dauphin', A139: 'Leonardo AW139', A169: 'Leonardo AW169',
  A109: 'Leonardo A109', S76: 'Sikorsky S-76', S92: 'Sikorsky S-92', B412: 'Bell 412', NH90: 'NH90', EH10: 'Leonardo AW101',
};

// The standing data's airlines.csv: Code,Name,ICAO,IATA,…; quoted strings may hold commas.
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  for (const line of text.replace(/^﻿/, '').split(/\r?\n/)) {
    if (!line) continue;
    const cells: string[] = [];
    let cur = '';
    let q = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i]!;
      if (q) {
        if (c === '"' && line[i + 1] === '"') (cur += '"'), i++;
        else if (c === '"') q = false;
        else cur += c;
      } else if (c === '"') q = true;
      else if (c === ',') cells.push(cur), (cur = '');
      else cur += c;
    }
    cells.push(cur);
    rows.push(cells);
  }
  return rows;
}

const byIcao = new Map<string, string>();
for (const [, name, icao] of parseCsv(readFileSync(join(dir, 'airlines/schema-01/airlines.csv'), 'utf8')).slice(1)) {
  if (icao && name && !byIcao.has(icao)) byIcao.set(icao, name);
}
const airlines: Record<string, string> = {};
const missing: string[] = [];
for (const code of [...new Set(AIRLINES)].sort()) {
  const name = NAMES[code] ?? byIcao.get(code);
  if (name) airlines[code] = name;
  else missing.push(code);
}
if (missing.length) console.warn(`no name for: ${missing.join(' ')}`);

const out = `/**
 * Written by scripts/tables.ts: do not edit by hand.
 *
 * Airline names: Virtual Radar Server's standing data
 * (https://github.com/vradarserver/standing-data), CC0 1.0, a few shortened.
 * Aircraft type names: written for this plugin from ICAO Doc 8643's
 * designators. Only the ones most seen over Spain and Europe: the rest are
 * shown by their code.
 */

/** ICAO airline designator → name. */
export const AIRLINES: Record<string, string> = ${JSON.stringify(airlines, null, 1).replace(/\n\s*/g, ' ')};

/** ICAO aircraft type designator → name. */
export const TYPES: Record<string, string> = ${JSON.stringify(Object.fromEntries(Object.entries(TYPES).sort()), null, 1).replace(/\n\s*/g, ' ')};
`;
writeFileSync(new URL('../src/tables.ts', import.meta.url), out);
console.log(`src/tables.ts: ${Object.keys(airlines).length} airlines, ${Object.keys(TYPES).length} types`);
