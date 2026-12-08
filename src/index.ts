/**
 * Planes over your place, live: a radar with their heading, altitude and
 * trail, the one closest to you in big letters (airline, model, where it
 * comes from and goes to, where to look), a list of the nearest, and an
 * alert to look out of the window when one passes low and close. From
 * adsb.lol's open ADS-B network (ODbL), with no key, and, if you have one,
 * your own receiver. And the weather at the user's airports, decoded: their
 * reports (METAR) and forecasts (TAF), from aviationweather.gov.
 */
import { definePlugin } from '@kiosko/sdk';
import { airport } from './airport-widget.ts';
import { airportSource, AWC_HOST } from './airport-source.ts';
import { closest } from './closest.ts';
import { L, LANGUAGES } from './i18n.ts';
import { list } from './list.ts';
import { radar } from './radar.ts';
import { ROUTES_HOST } from './routes.ts';
import { ADSBLOL_HOST, skySource } from './source.ts';
import { VERSION } from './version.ts';
import { overheadSource } from './watch.ts';

export { airport } from './airport-widget.ts';
export { airportSource, AIRPORT } from './airport-source.ts';
export { closest } from './closest.ts';
export { list } from './list.ts';
export { radar } from './radar.ts';
export { skySource, SOURCE } from './source.ts';
export { overheadSource, OVERHEAD } from './watch.ts';

export default definePlugin({
  id: 'flights',
  name: L('Flights overhead', 'Aviones sobre tu casa', 'Flugzeuge über dir', '头顶航班', '頭頂航班'),
  version: VERSION,
  description: L(
    'The planes passing over your place, live: a radar with their heading, altitude and trail; the closest one in big letters with its airline, model, altitude and where it comes from and goes to; a list of the nearest; and an alert to look out of the window when one passes low and close. From adsb.lol’s open ADS-B network, with no key, and your own receiver if you have one. And the weather at your airport, decoded: its report (METAR) and forecast (TAF), with the flight category in colour, from aviationweather.gov.',
    'Los aviones que pasan sobre tu casa, en directo: un radar con su rumbo, altura y estela; el más cercano en grande con su aerolínea, modelo, altura y de dónde viene y adónde va; una lista de los más cercanos; y un aviso para mirar por la ventana cuando pasa uno bajo y cerca. De la red ADS-B abierta de adsb.lol, sin clave, y de tu propio receptor si lo tienes. Y el tiempo de tu aeropuerto descifrado: su parte (METAR) y su pronóstico (TAF), con la categoría de vuelo en color, de aviationweather.gov.',
    'Die Flugzeuge, die über deinen Ort fliegen, live: ein Radar mit Kurs, Höhe und Spur; das nächste groß mit Airline, Modell, Höhe und woher es kommt und wohin es fliegt; eine Liste der nächsten; und ein Hinweis, aus dem Fenster zu schauen, wenn eines tief und nah vorbeifliegt. Aus dem offenen ADS-B-Netz von adsb.lol, ohne Schlüssel, und von deinem eigenen Empfänger, falls vorhanden. Dazu das Wetter an deinem Flughafen, entschlüsselt: Meldung (METAR) und Vorhersage (TAF) mit der Flugkategorie in Farbe, von aviationweather.gov.',
    '实时显示飞过你家上空的飞机：带航向、高度和航迹的雷达；最近那架的大字信息，包括航空公司、机型、高度、出发地和目的地；最近飞机列表；有飞机低空近距离飞过时提醒你看窗外。数据来自 adsb.lol 的开放 ADS-B 网络，无需密钥，也可接入你自己的接收器。另有你所在机场的天气解读：实况报（METAR）和预报（TAF），飞行类别以颜色显示，数据来自 aviationweather.gov。',
    '即時顯示飛過你家上空的飛機：帶航向、高度和航跡的雷達；最近那架的大字資訊，包括航空公司、機型、高度、出發地和目的地；最近飛機列表；有飛機低空近距離飛過時提醒你看窗外。資料來自 adsb.lol 的開放 ADS-B 網路，無需金鑰，也可接入你自己的接收器。另有你所在機場的天氣解讀：實況報（METAR）和預報（TAF），飛行類別以顏色顯示，資料來自 aviationweather.gov。',
  ),
  author: 'Loksly',
  license: 'MIT',
  homepage: 'https://github.com/kiosko-lcd/kiosko-plugin-flights#readme',
  repository: 'https://github.com/kiosko-lcd/kiosko-plugin-flights',
  icon: 'plane',
  sdk: '^0.2.24',
  platforms: ['linux', 'darwin', 'win32'],
  languages: LANGUAGES,
  // The alerts' source is made from the sky's (Kiosko 0.2.17 and later).
  requires: ['source-deps'],
  // adsb.lol's API and its route files; the Aviation Weather Center's reports and forecasts; and, only if the user types one, their receiver's address.
  permissions: { network: [ADSBLOL_HOST, ROUTES_HOST, AWC_HOST, 'user'] },
  resources: {
    memoryMb: 35,
    cpu: 'low',
    note: L(
      'The radar repaints twice a second while it shows planes (its Movement option); a busy sky over a large circle holds a few hundred planes.',
      'El radar se repinta dos veces por segundo mientras muestra aviones (su opción Movimiento); un cielo concurrido en un círculo grande son unos cientos de aviones.',
      'Das Radar wird zweimal pro Sekunde neu gezeichnet, solange es Flugzeuge zeigt (Option Bewegung); ein voller Himmel in einem großen Kreis sind einige hundert Flugzeuge.',
      '雷达显示飞机时每秒重绘两次（见其“动画”选项）；在繁忙空域的大范围内会有几百架飞机。',
      '雷達顯示飛機時每秒重繪兩次（見其「動畫」選項）；在繁忙空域的大範圍內會有幾百架飛機。',
    ),
  },
  widgets: [radar, closest, list, airport],
  sources: [skySource, overheadSource, airportSource],
  templates: [
    {
      id: 'sky',
      name: L('Sky', 'Cielo', 'Himmel', '天空', '天空'),
      icon: 'plane',
      wide: [
        { x: 0, y: 0, w: 0.4, h: 1, widgets: ['radar'] },
        { x: 0.4, y: 0, w: 0.6, h: 0.45, widgets: ['closest'] },
        { x: 0.4, y: 0.45, w: 0.6, h: 0.55, widgets: ['list'] },
      ],
      square: [
        { x: 0, y: 0, w: 0.6, h: 0.65, widgets: ['radar'] },
        { x: 0.6, y: 0, w: 0.4, h: 0.65, widgets: ['list'] },
        { x: 0, y: 0.65, w: 1, h: 0.35, widgets: ['closest'] },
      ],
      tall: [
        { x: 0, y: 0, w: 1, h: 0.5, widgets: ['radar'] },
        { x: 0, y: 0.5, w: 1, h: 0.22, widgets: ['closest'] },
        { x: 0, y: 0.72, w: 1, h: 0.28, widgets: ['list'] },
      ],
    },
  ],
});
