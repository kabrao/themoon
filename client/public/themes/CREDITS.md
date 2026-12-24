# What the living themes are made of

Black hole, From orbit, Moon landing and Moonhouse are drawn live (`client/src/components/sky/scene`), on home only.

- moon-ground.avif, moon-lander.webp: Apollo 14's landing site, all the way round, February 1971
  (jsc2007e045377). Credit: NASA. Made by `client/scripts/theme-photos/panorama.py`: skyline straightened,
  the part around the sun left out, the photo's two ends joined, darkened.
  The astronauts and the rover are our own 3D shapes, after the Apollo suits and the Lunar Roving Vehicle
  (which flew on Apollo 15 to 17, so it's not a picture of Apollo 14's real day).
- earth-day.avif: the Blue Marble. Credit: NASA. With the clouds below laid over it.
- earth-lights.avif, clouds.avif: the Earth's city lights and clouds, by Solar System Scope
  (https://www.solarsystemscope.com/textures/), from NASA data, under CC BY 4.0
  (https://creativecommons.org/licenses/by/4.0/). Changed: made smaller, only the lights' brightness kept.
- earth.webp: "The Blue Marble", Apollo 17's AS17-148-22727. Credit: NASA. Cut out and made smaller.
- moonhouse-*.avif, moonhouse-mask.webp: a picture kabra had ChatGPT make (December 2026), its moon and house made
  sharper with Real-ESRGAN by `client/scripts/theme-photos/moonhouse.py`. The mask says what sways, glows and drifts.
  The petals, wind and lanterns are our own, drawn live.
- *-1920.avif and *-thumb.webp: stills of the scenes themselves, shown while a scene loads, where there's no
  WebGL, and in Settings.
- The black hole and the spacecraft are our own, computed in the app. Nothing in them comes from a film.

NASA says its images generally aren't subject to copyright in the US and asks to be named as the source
(https://www.nasa.gov/nasa-brand-center/images-and-media/). The credits are under the theme picker in
Settings and must stay there. Don't suggest that NASA endorses the app.
