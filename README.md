# Klang

Listens to an isolated guitar and suggests a **Line 6 HX Stomp** preset with a similar tone. Then it listens to you through the pedal and corrects itself.

Experimental: tested with real guitar through simulated amps, not yet on a real pedal.

## Use

**[Open Klang](https://jonsolberg.github.io/klang/)** in Chrome, Edge or Firefox. The sound stays on your device.

Or with [Node](https://nodejs.org) on Windows or Ubuntu:

```
node klang.js match guitar.wav --template exported.hlx
node klang.js refine klang.json guitar.wav me-through-the-pedal.wav
node klang.js serve
```

`serve` gives the page and a web service: `POST /analyse` (a WAV file), `/propose`, `/refine`, `/compare` and `/hlx` (JSON).

Play the **same part** as the recording when you correct. Other notes change the sound more than the amp does.

## In your own program

[`src/klang.js`](src/klang.js) is one file without dependencies, for browsers, WebViews, workers and Node:

```js
const target = Klang.analyse(samples, rate)
let recipe = Klang.propose(target)                 // blocks and settings as JSON
recipe = Klang.refine(recipe, target, heard)       // heard = Klang.analyse(you through the pedal)
const { recipe: safe } = Klang.check(recipe, catalog)   // only what the pedal really has
```

## Tests

`node test/loop.js <folder>` and `node test/echo.js <folder>`, with a folder of dry guitar WAV files.
`node tools/train.js <folder>` teaches it to judge distortion again.

## Credits

- [GuitarJam](https://huggingface.co/datasets/Julian-br/GuitarJam) by Julian-br (CC0): dry guitar for training and tests
- [helix-modeler](https://github.com/jasonhamilton/helix-modeler) by Jason Hamilton (MIT): plate reverb measurements, and the lessons from its tests

## Support

Klang is free, open source and has no ads. If you find it useful, you can
[support me on Ko-fi](https://ko-fi.com/jonsolberg) ❤️

[![Support me on Ko-fi](https://img.shields.io/badge/Ko--fi-support%20me-FF5E5B?logo=ko-fi&logoColor=white)](https://ko-fi.com/jonsolberg)

## License

Copyright © 2026 Jon Solberg

This program is free software: you can redistribute it and/or modify it under the terms of the
GNU General Public License as published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without
even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
[GNU General Public License](LICENSE) for more details.
