/**
 * The user's window: which way it faces, how wide a piece of sky it shows,
 * and from what height over the horizon a plane is worth looking for. A
 * plane "is seen through the window" when the bearing from home to it falls
 * in the window's sector and it stands high enough over the horizon.
 *
 * Height over the horizon: the angle of elevation from home, with the
 * Earth's curve (and the usual allowance for refraction, a radius 4/3 of
 * the real one). A plane cruising at 11,000 m is 30° up at 19 km, 8° at
 * 80 km and 5° at 120 km; one at 1,000 m is under 5° from 12 km out. The
 * altitude is the plane's barometric one, over the sea: the height of the
 * user's home is not known, and makes little difference.
 */
import { t } from '@kiosko/sdk';
import { EARTH_KM, norm360 } from './geo.ts';
import { FT_PER_M } from './format.ts';
import { L } from './i18n.ts';

/** Where a window may face: the eight compass points, or a bearing in degrees. */
export const FACINGS = ['none', 'n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw', 'degrees'] as const;
export type Facing = (typeof FACINGS)[number];
const BEARINGS: Record<Exclude<Facing, 'none' | 'degrees'>, number> = { n: 0, ne: 45, e: 90, se: 135, s: 180, sw: 225, w: 270, nw: 315 };

export const DEFAULT_WIDTH = 100;
export const DEFAULT_ELEVATION = 5;
/** Refraction bends the line of sight a little round the Earth: as if it were a third bigger. */
const EFFECTIVE_EARTH_KM = (EARTH_KM * 4) / 3;

export interface SkyWindow {
  /** Bearing the window faces, degrees from north. */
  facing: number;
  /** Width of the sector it shows, degrees (centred on `facing`). */
  width: number;
  /** Lowest elevation over the horizon worth looking at, degrees. */
  minElevation: number;
}

export const windowOptions = {
  window: t.enum(FACINGS, {
    default: 'none',
    label: L('Your window faces', 'Tu ventana da al', 'Dein Fenster zeigt nach', '你的窗户朝向', '你的窗戶朝向'),
    help: L(
      'The planes you can see from it are highlighted, the closest one shown first, and the alerts can be only for them. None: all alike.',
      'Los aviones que se ven desde ella se destacan, el más cercano de ellos sale primero y los avisos pueden ser solo para ellos. Ninguna: todos por igual.',
      'Die Flugzeuge, die du von dort siehst, werden hervorgehoben, das nächste davon zuerst gezeigt, und die Hinweise können sich auf sie beschränken. Keins: alle gleich.',
      '从窗户能看到的飞机会被突出显示，其中最近的一架优先显示，提醒也可以只针对它们。无：一视同仁。',
      '從窗戶能看到的飛機會被突顯，其中最近的一架優先顯示，提醒也可以只針對它們。無：一視同仁。',
    ),
    labels: {
      none: L('No window', 'Ninguna', 'Kein Fenster', '不设置', '不設定'),
      n: L('North', 'Norte', 'Norden', '北', '北'),
      ne: L('Northeast', 'Noreste', 'Nordosten', '东北', '東北'),
      e: L('East', 'Este', 'Osten', '东', '東'),
      se: L('Southeast', 'Sureste', 'Südosten', '东南', '東南'),
      s: L('South', 'Sur', 'Süden', '南', '南'),
      sw: L('Southwest', 'Suroeste', 'Südwesten', '西南', '西南'),
      w: L('West', 'Oeste', 'Westen', '西', '西'),
      nw: L('Northwest', 'Noroeste', 'Nordwesten', '西北', '西北'),
      degrees: L('Other (in degrees)', 'Otra (en grados)', 'Andere (in Grad)', '其他（以度数表示）', '其他（以度數表示）'),
    },
  }),
  windowDegrees: t.integer({
    default: 90,
    min: 0,
    max: 359,
    unit: '°',
    label: L('Window direction, in degrees', 'Dirección de la ventana, en grados', 'Richtung des Fensters, in Grad', '窗户方向（度）', '窗戶方向（度）'),
    help: L(
      'Only with "Other": from north, clockwise (90° east, 180° south). A compass app on the phone, held flat against the glass, says it.',
      'Solo con «Otra»: desde el norte, en el sentido de las agujas del reloj (90° este, 180° sur). Te lo dice la brújula del móvil apoyada en el cristal.',
      'Nur mit „Andere“: von Norden im Uhrzeigersinn (90° Osten, 180° Süden). Die Kompass-App des Handys, flach an die Scheibe gehalten, zeigt es an.',
      '仅在选择“其他”时使用：从正北顺时针计（90° 为东，180° 为南）。把手机贴在玻璃上，用指南针应用即可测得。',
      '僅在選擇「其他」時使用：從正北順時針計（90° 為東，180° 為南）。把手機貼在玻璃上，用指南針 App 即可測得。',
    ),
  }),
  windowWidth: t.integer({
    default: DEFAULT_WIDTH,
    min: 20,
    max: 180,
    step: 10,
    unit: '°',
    label: L('How wide the window shows', 'Cuánto cielo abarca la ventana', 'Wie viel Himmel das Fenster zeigt', '窗户可见范围', '窗戶可見範圍'),
    help: L(
      'The angle of sky you see from where you usually stand. 100° is a wide window seen from a little inside the room.',
      'El ángulo de cielo que ves desde donde sueles estar. 100° es una ventana amplia vista desde un poco dentro de la habitación.',
      'Der Winkel des Himmels, den du von deinem üblichen Platz aus siehst. 100° ist ein breites Fenster, von etwas weiter im Zimmer gesehen.',
      '你平时所在位置能看到的天空角度。100° 相当于从房间里稍远处看一扇宽窗。',
      '你平時所在位置能看到的天空角度。100° 相當於從房間裡稍遠處看一扇寬窗。',
    ),
  }),
  windowElevation: t.integer({
    default: DEFAULT_ELEVATION,
    min: 1,
    max: 45,
    unit: '°',
    advanced: true,
    label: L('Lowest over the horizon', 'Altura mínima sobre el horizonte', 'Mindesthöhe über dem Horizont', '离地平线最低角度', '離地平線最低角度'),
    help: L(
      'Planes lower in the sky than this hide behind buildings and haze. 5°: an airliner cruising 120 km away is right on it.',
      'Los aviones más bajos en el cielo se esconden tras edificios y bruma. 5°: un avión en crucero a 120 km está justo en el límite.',
      'Tiefer stehende Flugzeuge verschwinden hinter Gebäuden und Dunst. 5°: ein Verkehrsflugzeug im Reiseflug in 120 km Entfernung liegt genau an der Grenze.',
      '低于此角度的飞机会被建筑和雾霾遮挡。5°：120 公里外巡航的客机恰好在这个界限上。',
      '低於此角度的飛機會被建築和霧霾遮擋。5°：120 公里外巡航的客機恰好在這個界限上。',
    ),
  }),
};

/** The window the options describe, if any. */
export function windowOf(o: { window?: Facing; windowDegrees?: number; windowWidth?: number; windowElevation?: number }): SkyWindow | undefined {
  if (!o.window || o.window === 'none') return undefined;
  const facing = o.window === 'degrees' ? norm360(o.windowDegrees ?? 0) : BEARINGS[o.window];
  return { facing, width: Math.max(1, Math.min(360, o.windowWidth ?? DEFAULT_WIDTH)), minElevation: o.windowElevation ?? DEFAULT_ELEVATION };
}

/** Degrees over the horizon of something `km` away (along the ground) at `altFt`. 90 right above. */
export function elevationDeg(km: number, altFt: number): number {
  const h = altFt / FT_PER_M / 1000 - (km * km) / (2 * EFFECTIVE_EARTH_KM);
  return (Math.atan2(h, Math.max(0, km)) * 180) / Math.PI;
}

/** From the window's middle to a bearing: negative to the left (looking out), positive to the right; −180 to 180. */
export function offsetDeg(bearing: number, facing: number): number {
  const d = norm360(bearing - facing);
  return d > 180 ? d - 360 : d;
}

/** Whether a bearing falls in the window's sector (one that crosses north too). */
export const inSector = (bearing: number, w: SkyWindow) => Math.abs(offsetDeg(bearing, w.facing)) <= w.width / 2 + 1e-9;

/** Whether a plane, `km` from home along the ground at `bearing`, can be seen through the window. */
export function seenThrough(p: { km: number; bearing: number; altFt?: number; ground?: boolean }, w: SkyWindow): boolean {
  if (p.ground || p.altFt === undefined) return false;
  return inSector(p.bearing, w) && elevationDeg(p.km, p.altFt) >= w.minElevation;
}
