/**
 * The sample airport of the gallery, the editor and docs/: Munich on a
 * December night, in freezing fog, with the forecast clearing it by
 * midday and bringing light snow in the evening. Real: the airport's own
 * METAR and TAF of 7–8 December 2026, as aviationweather.gov gave them,
 * moved to the time it is shown.
 */
import type { AirportData } from './airport-source.ts';
import { stationsOf } from './metar.ts';

const OBS = 1796687400;
const METAR = {
  icaoId: 'EDDM',
  obsTime: OBS,
  temp: -3,
  dewp: -4,
  wdir: 260,
  wspd: 6,
  visib: 0.56,
  altim: 1035,
  wxString: 'FZFG',
  metarType: 'METAR',
  rawOb: 'METAR EDDM 072350Z AUTO 26006KT 210V300 0900 0750 R08L/1000N R08R/1000N FZFG OVC001 M03/M04 Q1035 NOSIG',
  lat: 48.348,
  lon: 11.813,
  elev: 445,
  name: 'Munich Intl, BY, DE',
  cover: 'OVC',
  clouds: [{ cover: 'OVC', base: 100 }],
  fltCat: 'LIFR',
};
const cl = (cover: string, base: number) => [{ cover, base, type: null }];
const TAF = {
  icaoId: 'EDDM',
  issueTime: '2026-12-07T23:33:00.000Z',
  validTimeFrom: 1796688000,
  validTimeTo: 1796796000,
  rawTAF: 'TAF COR EDDM 072333Z 0800/0906 24005KT 1500 BR OVC002 TEMPO 0800/0804 0700 FZFG OVC001 BECMG 0805/0807 4000 BR BECMG 0810/0813 9999 FEW008 BECMG 0816/0818 BKN010 TEMPO 0817/0903 4000 -SN BKN006 PROB40 TEMPO 0903/0906 BKN006',
  name: 'Munich Intl',
  fcsts: [
    { timeFrom: 1796688000, timeTo: 1796706000, wdir: 240, wspd: 5, visib: 0.93, wxString: 'BR', clouds: cl('OVC', 200) },
    { timeFrom: 1796688000, timeTo: 1796702400, fcstChange: 'TEMPO', visib: 0.43, wxString: 'FZFG', clouds: cl('OVC', 100) },
    { timeFrom: 1796706000, timeTo: 1796724000, timeBec: 1796713200, fcstChange: 'BECMG', wdir: 240, wspd: 5, visib: 2.49, wxString: 'BR', clouds: cl('OVC', 200) },
    { timeFrom: 1796724000, timeTo: 1796745600, timeBec: 1796734800, fcstChange: 'BECMG', wdir: 240, wspd: 5, visib: '6+', wxString: 'BR', clouds: cl('FEW', 800) },
    { timeFrom: 1796745600, timeTo: 1796796000, timeBec: 1796752800, fcstChange: 'BECMG', wdir: 240, wspd: 5, visib: '6+', wxString: 'BR', clouds: cl('BKN', 1000) },
    { timeFrom: 1796749200, timeTo: 1796785200, fcstChange: 'TEMPO', visib: 2.49, wxString: '-SN', clouds: cl('BKN', 600) },
    { timeFrom: 1796785200, timeTo: 1796796000, fcstChange: 'TEMPO', probability: 40, visib: '', clouds: cl('BKN', 600) },
  ],
};

/** Munich's night, moved by whole hours (its forecast's hours stay round): the report of the last hh:50 before `now`. */
export function demoAirport(now: number): AirportData {
  const shift = Math.floor((now / 1000 - 60 - OBS) / 3600) * 3600;
  const s = (v: number) => v + shift;
  const metar = { ...METAR, obsTime: s(OBS) };
  const taf = {
    ...TAF,
    issueTime: new Date((Date.parse(TAF.issueTime) / 1000 + shift) * 1000).toISOString(),
    validTimeFrom: s(TAF.validTimeFrom),
    validTimeTo: s(TAF.validTimeTo),
    fcsts: TAF.fcsts.map((f) => ({ ...f, timeFrom: s(f.timeFrom), timeTo: s(f.timeTo), ...(f.timeBec ? { timeBec: s(f.timeBec) } : {}) })),
  };
  return { stations: [...stationsOf([metar], [taf]).values()], at: now, okAt: now };
}
