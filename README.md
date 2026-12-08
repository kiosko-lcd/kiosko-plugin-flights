# kiosko-plugin-flights

The planes passing over your place, live, on the panel: a radar with their heading, altitude and trail; the one closest to you in big letters, with its airline, model, altitude and where it comes from and goes to; a list of the nearest; and an alert to look out of the window when one passes low and close. From [adsb.lol](https://adsb.lol)'s open ADS-B network, with no key, and from your own receiver if you have one.

And **the weather at your airport, decoded**: its latest report (METAR) and its forecast (TAF), with the flight category in colour, the wind, the visibility and the ceiling, from the [Aviation Weather Center](https://aviationweather.gov) of the US National Weather Service, which serves every airport in the world, with no key.

A plugin for [Kiosko](https://github.com/kiosko-lcd/kiosko), the widget mosaic for small USB LCD panels.

![The Sky template](docs/sky.png)

## Install

In Kiosko, **Plugins → Install from npm** → `kiosko-plugin-flights`, then restart Kiosko. Or from a terminal:

```sh
npm install --prefix ~/.config/kiosko/plugins kiosko-plugin-flights
```

(macOS: `~/Library/Application Support/Kiosko/plugins`, Windows: `%APPDATA%\Kiosko\plugins`.)

Then **New page → Sky** puts the three widgets together. It needs Kiosko 0.2.17 or later (derived sources).

## Requirements

Your place in **Settings** (or a place of its own in the source's options). Around it, in **Settings → Data sources → Planes around you**: how far (40 km by default, up to 150).

- **Nothing to sign up for.** adsb.lol answers 500 questions a day per IP address without a key; the plugin spreads them over the day (see *Data sources*) and moves the planes on by their speed and heading in between.
- **Optional: an adsb.lol key**, free at [adsb.lol](https://adsb.lol): 1,000 questions a day on request, 7,200 if you feed the network with a receiver. More questions, fresher planes. In the source's **adsb.lol key** field.
- **The airport's weather** needs nothing either: type your airports' ICAO codes (four letters: LEMD, EGLL, KJFK…) in **Settings → Data sources → Weather at the airport**, or leave it empty and it finds the one nearest to your place that issues reports. A three-letter code (IATA, as on tickets: MAD) gets no reports from the service, so the card says to type the four-letter one instead.
- **Optional: your own receiver.** The address of the `aircraft.json` of a readsb, dump1090-fa or tar1090 receiver (an RTL-SDR stick and an antenna are enough), in **Your own receiver**: read at every update (every 10 s) and combined with adsb.lol, each plane with its most recent position. With it you can turn **Planes from adsb.lol** off and ask nothing outside your network.

## What it does on your machine

- **Internet**: `api.adsb.lol` (the planes around you), `vrs-standing-data.adsb.lol` (where each flight comes from and goes to: static files, one per callsign) and `aviationweather.gov` (the airports' reports and forecasts, only while the airport widget can be shown). And your receiver's address, only if you type one. Nothing else.
- **Your place** is never sent as it is: adsb.lol is asked around it **rounded to about a kilometre** (0.01°), with the circle widened to match and a margin, and the plugin cuts the planes to your circle itself. Its name is never sent. The route files are asked by callsign only (`/routes/RY/RYR8SN.json`): the same for anyone. aviationweather.gov is asked for the airports' codes; with none typed, to find the nearest it is asked once for the stations in **a box of whole degrees** around your place (Madrid: 39–42° N, 5–2° W, about 330 × 330 km), never the place itself.
- **Files**: only in its cache folder (in RAM on Linux: no wear on the disk, empty after a reboot), nothing in its data folder, since all of it can be had again: the routes it has looked up (`routes.json`, 12 hours each, 6 for a callsign with no known route), how much of adsb.lol's quota is left (`adsblol-quota.json`, so restarting Kiosko doesn't ask more than the day allows), which planes have already alerted (`alerted.json`), and the airports with reports in the box around your place (`airports-near.json`, a month). Kept in memory and written at most once a minute each. The planes themselves are never written.
- **Your adsb.lol key** is a secret field: masked in the editor, never logged, never in an error, and the quota file keeps it apart only by a hash of it.
- **Nothing runs when nothing shows it**: the source is read only while a widget of the plugin can come on an enabled screen, once for all of them. The alerts with no widget shown are off until you turn them on (below).

## Your window

If you watch the sky from a window, tell the source where it faces: **Settings → Data sources → Planes around you → Your window faces** (north, northeast… or *Other* in degrees, which a compass app held flat against the glass gives you), and **how wide** a piece of sky it shows (100° by default). Then the planes **you can actually see from it** are picked out everywhere:

- the radar draws the window's sector as a soft wedge and dims the planes outside it;
- *Overhead now* shows the closest plane **seen through the window** first, and says so ("4 km al NE · por tu ventana"); with none in it, the closest of all, as without a window;
- the list marks them with a bar in the accent colour;
- the alerts are only for them (**Only those seen from your window**, on by default) and say where to look from it: "por tu ventana, a la izquierda (NE)", or "justo enfrente de tu ventana".

*Seen* means the bearing from your place falls in the sector **and** the plane stands high enough over the horizon: at least **5°** by default (an advanced option), counting the curve of the Earth. An airliner cruising at 11,000 m is 30° up at 19 km, 8° at 80 km and right on 5° at 120 km; a light plane at 1,000 m drops under it 12 km away. Lower than that, buildings and haze hide them. The altitude is the plane's over the sea; your own height isn't counted.

Without a window (the default) nothing changes.

## Widgets

### Radar — `flights/radar`

North up, your place in the middle, up to four rings at a round step (5, 10, 20, 50 km…, or miles by the units), and each plane as a small silhouette pointing where it flies (a helicopter as a rotor), with its trail of the last minutes and, room allowing, its callsign and altitude. With a window, its sector is a soft wedge and the planes outside it step back. The colour says how high it is, from the theme: the accent at 1,500 m and below, fading to the ink colour by 7,500 m, dimmer above. The planes move smoothly between answers by their speed and heading (dead reckoning along the great circle), and glide to their real place when a new one comes. On a touch screen, **a tap on a plane** shows its callsign, airline, model, route and altitude at the foot for a minute. *Clear skies* when there is none.

**Movement**: *Smooth* (twice a second, the default), *Calm* (every two seconds: fewer frames for a slow panel) or *Still* (only when new positions come). And **Show callsign and altitude**, **Show trails**, **Units**.

![Radar](docs/radar.png) ![Radar, small](docs/radar-small.png)

### Overhead now — `flights/closest`

The plane closest to you, big: airline and callsign, model, altitude (in metres and feet, or as the units say) with an arrow when it climbs or descends, speed, **where it comes from and goes to** ("Barcelona → Madrid", in your language: "Roma", "Rom", "罗马"; on a narrow tile the airports' codes), and **where to look** ("6 km al NE"). Closest means nearest in a straight line, altitude counted: a plane low and a few kilometres away comes before one right above at 11,000 m. On a touch screen, **a tap brings the next one**.

![Overhead now](docs/closest.png) ![Small](docs/closest-small.png)

### Planes nearby — `flights/list`

The nearest planes, one a line: what (airline and flight, or the registration), altitude with its arrow, and how far and which way. **Detailed** adds the model and the route on a second line. Rows as many as fit.

![Planes nearby](docs/list.png) ![Small, in German](docs/list-small.png)

### Weather at the airport — `flights/airport`

An airport's latest report (METAR), decoded and big enough to read from across the room:

- **Its flight category**, in colour and in words: **VFR** (visual, the theme's green), **MVFR** (marginal, blue), **IFR** (instruments, red), **LIFR** (low instruments, magenta: red and blue blended). As the US National Weather Service draws them: by the ceiling (the lowest broken or overcast layer, or a hidden sky) and the visibility (LIFR under 500 ft or 1 mile, IFR under 1,000 ft or 3 miles, MVFR up to 3,000 ft or 5 miles). The API gives each report's; the forecast's are worked out with the same rule, which the tests check gives the API's on all 57 recorded reports that have one. On e-ink it is a grey from light (VFR) to black (LIFR), and the word is always there.
- **The weather in words**, in your language: "Freezing fog", "Chubascos débiles", "Leichte Regenschauer", "雷暴伴小雨" (every coded group: intensity, showers, thunderstorms, freezing, fog patches, drifting and blowing snow, haze, dust, sand, squalls, funnel clouds…).
- **Wind** with an arrow pointing where it blows ("W 11 km/h, gusts 20"; in aviation units "260° 6 kt", "310° 25G36 kt"), and by its label the directions it swings between, when the report gives them and there is room ("Wind · SW to NW", "Wind · 210V300"), **visibility** ("900 m", "10 km+", "½ mi", "10+ SM"), **ceiling** ("Overcast 100 ft", "Sky obscured", "vertical visibility 100 ft") or the clouds there are ("Few 1,700 ft cumulonimbus", "No clouds (CAVOK)"), **temperature and dew point**, and **pressure** ("QNH 1035 hPa", "29.92 inHg").
- **How old the report is** at the top right ("14 min"; SPECI when it is a special one); after three hours, in the warning colour.

Below it, **the forecast (TAF)** as a line of time for the next 30 hours: the prevailing weather coloured by category (while a BECMG is on its way, the worse of before and after), and over it a thinner band where a temporary (TEMPO) or possible (PROB30/40, fainter) change would make it worse. Room allowing, **the changes in words**: "01:00–05:00 · LIFR · Temporarily: 700 m · Overcast 30 m · Freezing fog", "Becoming: 4 km", "From 03:00: 290° 16G24 kt · 6+ SM · No clouds", "40 % chance: …". A BECMG says what it changes; an FM, all of it.

Wide bars put the forecast at the side; low bars (1920×140) the category and everything in a line, with the forecast's line at the right; small tiles the category, wind, visibility and ceiling.

| Option | |
|---|---|
| Airport | One of the source's (the editor offers them). Empty: the first. On a touch screen, **a tap brings the next**. |
| Units | By language (km/h and metres; mph and feet in English), or **Feet and knots (aviation)**: knots, feet, and visibility and pressure the way the station itself gives them (miles and inches in the US, metres and hectopascals elsewhere). |
| Times in UTC | Off: your local time. On: as pilots read them, "14Z". |
| Show the coded report | The METAR and the TAF as sent, at the foot, room allowing. |

**Not for flight planning.** It decodes what aviationweather.gov publishes and may lag it or be wrong; for a flight, use an official briefing.

![Weather at the airport, aviation units](docs/airport.png) ![Small, in Spanish](docs/airport-small.png)

![A bar, in Spanish](docs/airport-bar.png)

![On a Kindle, in German](docs/airport-kindle.png)

When a source fails, each widget says so discreetly at the foot, with how old its planes are ("planes from 4 min ago") or that the day's quota is used, and goes on with what it has.

## Alerts

From **Planes overhead (alerts)**, a source of its own made from the planes the widgets show:

- **Look out of the window: one at 3,000 m** ("Mira por la ventana: pasa uno a 3000 m") (info, with a chime): a plane **closer than** 6 km on the map and **lower than** 4,000 m, with its airline, model, which way to look and its route. Once per plane, and not again for an hour (**Once per plane every**). Not during **quiet hours** if you set them (*Quiet from* / *Quiet until*). Never one on the ground.
- **Emergencies** (warn, with a siren icon): a plane anywhere in your circle squawking **7700** (emergency), **7600** (radio failure) or **7500** (unlawful interference). They come in the same answer as the rest, so they cost nothing; quiet hours don't silence them; **Also emergencies** turns them off.

**The alerts are off until you turn them on**: in **Settings → Data sources → Planes overhead (alerts)**, turn on **Watch for alerts without a widget**. Then the planes are watched even with no widget shown, at the same pace and with the same single question as the widgets (both read the one `flights/sky`). Without it nothing alerts, so that a plugin installed only for its radar never asks adsb.lol from a page nobody sees.

## Data sources

`flights/sky` (**Planes around you**), read every 10 seconds; the receiver at every read, **adsb.lol only when its quota allows**:

- Each answer says how many questions are left (`x-ratelimit-remaining`) and when the 24-hour window starts again (`x-ratelimit-reset`). The plugin spreads what is left (minus ten kept back) over what is left of the window, never more often than every 10 s. **Shown all day without a key, that is one question every three minutes or so (0.34 a minute)**; shown only part of the day, more often (with 487 left and four hours to go, one every 30 s); with a feeder's key, one every 12 s. Before the first answer, one a minute.
- **One question per read at most**, however many screens and widgets show it, and none while nothing does.
- A refusal (429) waits for the time it gives (`Retry-After`) and says the day's quota is used at the foot; a failure waits 30 s, then twice as long each time, up to 10 minutes, showing the last planes meanwhile (moved on for up to 6 minutes, then dropped).
- **Routes**: once per new callsign (up to six a read), from adsb.lol's copy of the [Virtual Radar Server standing data](https://github.com/vradarserver/standing-data): static files, not counted in the quota. Callsigns are reused, so a route is shown only if the plane is where that route would have it: near the line between the two airports (within 12 % of its length, 60 to 250 km), between them, and heading to the destination (or within 40 km of either airport). adsb.lol's own route lookup (`/api/0/routeset`) answers empty these days, so it isn't used.
- Airline names and aircraft models: the airlines from the standing data, the models (151 types: airliners, business jets, light aircraft, helicopters) written for the plugin.

| Option | |
|---|---|
| How far around your place | 40 km; 5 to 150. |
| Planes from adsb.lol | On. Off: only your receiver. |
| adsb.lol key | Optional, secret. |
| Your own receiver | Optional: the URL of its `aircraft.json`. |
| Place | Kiosko's, or one of its own. |
| Your window faces, how wide, lowest over the horizon | None; 100°; 5° (advanced). See *Your window*. |

`flights/airport` (**Weather at the airport**), read every 10 minutes while its widget can be shown, from the [Aviation Weather Center's Data API](https://aviationweather.gov/data/api/):

- **Two questions a read**, however many airports (up to four) and widgets: `metar?ids=LEMD,EDDM&format=json` and `taf?ids=…`. Most airports report once an hour (some every half hour, and a SPECI when the weather changes) and forecast every six hours, so most reads are answered **304, not changed** (it asks with the last answer's ETag; checked against the live API).
- With no code typed, the **nearest airport with reports**: the station list of the box of whole degrees around your place (`stationinfo?bbox=…`; if it has none, a box three degrees wider; next to the 180th meridian, a box each side of it), kept a month (a file that makes no sense is asked again). The nearest wins, but a main airport (the list's own `priority`) a little further beats a small one, and one with forecasts one without: in the centre of Madrid, Barajas (14 km) rather than Cuatro Vientos (7 km).
- Polite: the API asks for a User-Agent of one's own (`kiosko-plugin-flights/0.2.0 Kiosko (+https://kioskolcd.dev)`) and at most 100 questions a minute (this is six an hour). A refusal (429) or an unavailable answer (503) is left alone until the time it gives; a failed read shows the last answer for up to three hours (the reports say how old they are), with "No answer from aviationweather.gov" at the foot after half an hour.
- A code with no reports (the API answers 204) is said so: "No recent reports from ZZZZ".
- The API's quirks, found on the recorded answers: visibility in statute miles ("6+" for 9999 m and CAVOK, "10+" for 10 SM), turned back into the metres the report gave (900 m, 4 km) by rounding to the steps reports use; `vertVis` in hundreds of feet, where the documentation says feet (the cloud layer `OVX` has it in feet, and is what is read); cumulonimbus and towering cumulus missing from the layers (read from the report's own groups); in a forecast, TEMPO and PROB carry only what changes, BECMG all of it.

| Option | |
|---|---|
| Airports | ICAO codes, up to four. Empty: the nearest to your place with reports. |
| Place | Kiosko's, or one of its own (only for finding the nearest). |

## Tested against

- **adsb.lol's real API** on 6 December 2026 around Molina de Segura (Murcia): three answers 20 s apart, 60 NM around (`scripts/capture.ts`, three requests), recorded in `src/fixtures` with the route files of their callsigns. The tests read them: parsing, the cut to your circle, dead reckoning checked against the next real answer, the quota headers, the routes accepted and refused (5 of 9 plausible), the alerts.
- **A Kiosko 0.2.29 sandbox** with live data around Molina de Segura: see *End to end* below.
- **A receiver: not a real one.** Its tests read an `aircraft.json` in readsb's format made from the third adsb.lol answer (`aircraft`, `now` in seconds), and the merge of both feeds; there was no receiver to record one from. The first time it runs with yours, check that the planes it alone sees show up.

### End to end

`scripts/e2e-sandbox.sh`, on 6 December 2026 at 21:00 around Molina de Segura: the plugin linked into a Kiosko 0.2.29 sandbox, a virtual 1280×480 screen with the three widgets, a 120 km circle, and the alerts' source on with wide thresholds (50 km, 15,000 m) so that a real plane would raise one. Live from adsb.lol, with no key:

- Eight or nine planes at a time (Wizz Air, Ryanair, easyJet, a Phenom 300…), their routes from the route files where plausible ("Rome → Málaga", "Tenerife → Bergamo") and none where not; the radar moving them between answers and gliding them to each new one; planes leaving Alicante climbing, with their arrows.
- Three *Look out of the window* alerts raised from the background source, each once.
- With 487 questions left in the window and four hours to go, it asked every 30 s, as planned; one question per read, whatever the three widgets.
- **CPU, the whole Kiosko process (painting the 1280×480 page, encoding its frames, the plugin's own process)**: 12.9 % of one core with the radar on *Smooth* (twice a second), 2.5 % on *Still*, each over four minutes. Kiosko's own measure, with the sample data: 28 MB settled for the three widgets, 0.1 % of a core to paint them.

With a window (0.1.1, the same evening): facing east, nothing to the east stood 5° over the horizon (the arrivals to Alicante 45 km off at 1,250 m are under 2°), so everything stepped back and *Overhead now* showed the closest of all; facing northwest, the two airliners cruising 66 and 72 km off (8°) were picked out on the radar, first in *Overhead now* ("66 km al NO · por tu ventana") and marked in the list.

Only near Molina, and only one evening: a busy sky (a few hundred planes in 150 km) wasn't tried live.

### The airport's weather (0.2.0)

- **aviationweather.gov's real API** on 8 December 2026 around midnight UTC, recorded in `src/fixtures/awc`: the METARs of 40 airports round the world (Madrid in CAVOK, Munich and Amsterdam in fog, New York with gusts, Zurich with a variable wind…), 22 odd ones of Europe and Southeast Asia from two boxes (fog with the sky hidden, `VV///` and `VV001`, sensors out, cumulonimbus, a thunderstorm in Malaysia), the TAFs of 12 (FM, BECMG, TEMPO, PROB30/40 alone and with TEMPO, NSW, an amended one, a corrected one) and the stations around Madrid. The tests read them: every report's category worked out as the API gives it, the units, the words, the forecast's stretches and spells, the nearest airport.
- **A Kiosko 0.2.29 sandbox** with live data the same night: four airports (Madrid, Munich, Paris-CDG, New York-JFK) on four screens (two cards of 800×480, one in aviation units and UTC; a 1920×462 bar; a 1920×140 low bar; a 600×800 Kindle in grey with the coded report): Madrid VFR in CAVOK with a 30 % chance of mist and a low ceiling in the morning, Munich and Paris LIFR in freezing fog with the forecast lifting them, New York VFR with gusts in miles and inches. A tap on a card brought the next airport. With no code typed and Madrid as the place, it found Barajas.

Not tried live: an airport whose forecast is missing on purpose (the tests use a Malaysian one without), and the US-style visibility in fractions of a mile (none was under 3 miles that night; the tests cover the words).

## Credits and licences

- **ADS-B data**: [adsb.lol](https://adsb.lol), under the [Open Database License (ODbL) 1.0](https://opendatacommons.org/licenses/odbl/1-0/). The widgets credit it as "ADS-B: adsb.lol (ODbL)" ("adsb.lol" on a small tile).
- **Routes and airline names**: the [Virtual Radar Server standing data](https://github.com/vradarserver/standing-data), [CC0](https://creativecommons.org/publicdomain/zero/1.0/), served by adsb.lol.
- **Airports' reports and forecasts**: the [Aviation Weather Center](https://aviationweather.gov) of the US National Weather Service (NOAA). Information on NWS web pages is in the public domain unless noted otherwise ([NWS disclaimer](https://www.weather.gov/disclaimer)); the plugin decodes it and is not NOAA/NWS material, nor endorsed by them.
- **Aircraft model names**, and **towns in each language** (the route data names them in English only; a table of the usual ones in Spanish, German and Chinese, the rest keep the route data's name): written for the plugin.

See NOTICE.

## Development

```sh
npm test                                          # the tests, on the recorded answers
npm run check                                     # types
node --conditions=source scripts/screenshots.ts   # docs/*.png from the sample data (made-up flights over Madrid; Munich's real night for the airport)
SHOTS=airport node --conditions=source scripts/screenshots.ts   # only the airport's
node --conditions=source scripts/capture.ts       # record adsb.lol's answers again (three requests and the routes; don't loop it)
node --conditions=source scripts/tables.ts <standing-data checkout>   # src/tables.ts
scripts/e2e-sandbox.sh <kiosko checkout> <port> <lat> <lon> [minutes]  # live, in a Kiosko sandbox
```

## License

MIT. The recorded answers in `src/fixtures` are adsb.lol's data, ODbL, and, in `src/fixtures/awc`, aviationweather.gov's, public domain (see NOTICE).
